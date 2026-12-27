// Polite HTTP: timeouts, retries with backoff, a small concurrency pool. No node: imports (the browser build uses it too).
// Generic User-Agent on purpose (no personal data). USAJobs passes its own headers.
// Browsers may not set User-Agent (and a custom header would trigger a CORS preflight), so the browser
// build makes its own getJSON with makeGetJSON({ headers: { Accept }, perHost: 4 }).

export const UA = 'Mozilla/5.0 (compatible; job-search-script/1.0)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A per-host gate: at most `limit` requests in flight to one host at a time.
function hostGate(limit) {
  const hosts = new Map();
  return async (url, fn) => {
    if (!limit) return fn();
    let host;
    try { host = new URL(url).host; } catch { return fn(); }
    const h = hosts.get(host) || hosts.set(host, { busy: 0, wait: [] }).get(host);
    if (h.busy >= limit) await new Promise((r) => h.wait.push(r));
    h.busy++;
    try { return await fn(); } finally { h.busy--; h.wait.shift()?.(); }
  };
}

export function makeGetJSON({ headers: base = {}, perHost = 0, fetchImpl } = {}) {
  const gate = hostGate(perHost);
  // `body` (an object) makes it a JSON POST: Workday's job search is a POST (lib/sources/workday.mjs).
  return async function getJSON(url, { headers = {}, timeoutMs = 20000, retries = 2, body } = {}) {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const out = await gate(url, async () => {
          const init = body === undefined ? { headers: { ...base, ...headers }, signal: ctrl.signal }
            : { method: 'POST', headers: { ...base, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctrl.signal };
          const res = await (fetchImpl || fetch)(url, init);
          if (res.status === 404) return { status: 404, data: null };
          // Cloudflare's bot check (header "cf-mitigated: challenge", an HTML page, status 403 or 429) is not a rate
          // limit: the site asks scripts to prove they are a browser. Reported at once and never retried or worked around
          // (found Dec 8, 2026: every Workday "429" since Dec 4 was this check; a browser on the same PC got 200).
          if (res.headers?.get?.('cf-mitigated') === 'challenge') return { status: res.status, data: null, error: `HTTP ${res.status} bot check (Cloudflare)`, challenge: true };
          if (res.status === 429 || res.status >= 500) return { retry: true, status: res.status };
          if (!res.ok) return { status: res.status, data: null };
          const text = await res.text();
          try { return { status: res.status, data: JSON.parse(text) }; } catch { return { status: res.status, data: null, error: 'not JSON' }; }
        });
        clearTimeout(t);
        if (out.retry) {
          lastErr = new Error(`HTTP ${out.status}`);
          await sleep(1000 * 2 ** attempt + Math.random() * 500);
          continue;
        }
        return out;
      } catch (e) {
        clearTimeout(t);
        lastErr = e;
        await sleep(800 * 2 ** attempt);
      }
    }
    return { status: 0, data: null, error: String(lastErr?.message || lastErr) };
  };
}

export const getJSON = makeGetJSON({ headers: { 'User-Agent': UA, Accept: 'application/json' } });

// A server error (5xx) or timeout that outlasted getJSON's own retries: worth one more try later in the run. A rate
// limit (429), a bot check or any other answer is not, and is never tried again.
export const serverHiccup = (r) => !!r && !r.data && r.status === 0 && !r.challenge && !/HTTP 429/.test(r.error || '');
export const SECOND_TRY_MS = 15000;
// Search terms that hit one: wait once, then run each again from the page that failed. `run(term, page, true)` reads on.
export async function secondTry(later, run, { waitMs = SECOND_TRY_MS } = {}) {
  if (!later.length) return;
  await sleep(waitMs);
  for (const { term, page } of later.splice(0)) await run(term, page, true);
}

// Run fn over items with at most `limit` in flight.
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}
