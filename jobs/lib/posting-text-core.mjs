// Full postings pasted by hand for roles that arrived as a snippet (Adzuna gives only 500 characters,
// mostly "About us"). No node: imports, so both doors use it.
// Store shape (desktop data/posting-text.json; cloud: one doc per role):
//   { version: 1, byId: { "<job id>": { id, key, company, title, text, pastedAt, from } } }
// A role that comes back under another id (a repost, or Adzuna's id changing) finds its text by company|title key.
import { makeAnalyzer } from './analyze.mjs';
import { jobKey } from './store-core.mjs';
import { payText, appJob } from './report-core.mjs';
import { parsePayFromText } from './pay.mjs';

export const PASTE_MIN = 400;
export const PASTE_MAX = 60000;

export const emptyPasted = () => ({ version: 1, byId: {} });

// Errors in the app's { path, message } shape; empty = fine. `snippet` = the role's current text, to catch
// a paste of the snippet itself.
export function validatePaste(text, snippet = '') {
  const t = String(text ?? '').trim();
  if (!t) return [{ path: 'text', message: 'paste the posting text first' }];
  if (t.length > PASTE_MAX) return [{ path: 'text', message: `is longer than ${PASTE_MAX.toLocaleString('en-US')} characters` }];
  if (t.length < PASTE_MIN) return [{ path: 'text', message: `is only ${t.length} characters; copy the whole posting (at least ${PASTE_MIN})` }];
  const s = String(snippet || '').replace(/…$/, '').trim();
  if (s && t.length <= s.length + 50 && t.startsWith(s.slice(0, 200))) return [{ path: 'text', message: 'looks like the same snippet; open the posting and copy all of it' }];
  return [];
}

// One store entry for a role (app job or hunt job; both carry id, company, title).
export function pasteEntry(job, text, { now = new Date(), from = 'desktop' } = {}) {
  return {
    id: job.id, key: job.key || jobKey(job), company: job.company, title: job.title,
    text: String(text).trim().replace(/\r\n?/g, '\n'), pastedAt: now.toISOString(), from,
  };
}

// Swap pasted text into this run's roles before they are analyzed. Only roles whose own text is a
// snippet (or empty) take it: a full posting from the employer's board wins over a paste.
// Returns how many roles took a pasted text.
export function applyPasted(jobs, store) {
  const entries = Object.values(store?.byId || {}).filter((e) => e && e.text);
  if (!entries.length) return 0;
  const byKey = new Map();
  for (const e of entries.sort((a, b) => String(a.pastedAt).localeCompare(String(b.pastedAt)))) byKey.set(e.key, e); // newest wins
  let n = 0;
  for (const j of jobs) {
    if (!(j.truncated || !j.text)) continue;
    const e = store.byId[j.id] || byKey.get(j.key || jobKey(j));
    if (!e?.text) continue;
    takeText(j, e);
    n++;
  }
  return n;
}

function takeText(j, e) {
  j.text = e.text;
  j.truncated = false;
  j.textFrom = 'pasted';
  j.pastedAt = e.pastedAt;
  // A posted range in the full text beats Adzuna's estimate.
  if (!j.pay || j.pay.predicted) j.pay = parsePayFromText(e.text) || j.pay;
}

// Re-score one role from the app (lib/report-core.mjs appJob shape) with a pasted posting, at once,
// without a new run. Leave-out reasons show as a note, like roles added by hand: she chose to look at it.
// Returns the role in the same appJob shape, keeping her status, prep and run fields.
// The role is re-scored with its run's own model (appRole.scoreModel; roles saved before Dec 2 have none, which
// means points), so a run never mixes scales; payByClass = that run's pay medians for an unlisted pay (hire model).
export function rescoreWithText(appRole, text, cfgIn, { now = new Date(), scoreModel = null, payByClass = null } = {}) {
  const cfg = { ...cfgIn, scoreModel: scoreModel || appRole.scoreModel || 'points' };
  const tags = appRole.tags || [];
  const predicted = tags.includes('pay is Adzuna estimate');
  const j = {
    id: appRole.id, source: appRole.source, company: appRole.company, companySlug: appRole.companySlug, industry: appRole.industry,
    title: appRole.title, locations: appRole.locations || [], workplace: appRole.workplace, employment: appRole.employment || 'unknown',
    pay: appRole.payMax ? { annualMin: appRole.payMin || null, annualMax: appRole.payMax, min: appRole.payMin || null, max: appRole.payMax, period: 'year', predicted } : null,
    postedAt: appRole.postedAt, firstSeen: appRole.firstSeen, url: appRole.url, applyUrl: appRole.apply, key: appRole.key,
    repost: tags.includes('repost'), text: '', truncated: true, alsoListed: appRole.alsoListed,
  };
  takeText(j, { text: String(text).trim(), pastedAt: now.toISOString() });
  const an = makeAnalyzer(cfg);
  j.a = an.analyze(j, now.getTime());
  const leftOut = j.a.drop.slice();
  j.a.drop = [];
  if (leftOut.length) j.a.tags = [...j.a.tags, `the finder would leave it out: ${leftOut.join('; ')}`];
  an.imputePay([j], payByClass || {});
  j.score = j.a.score;
  j.tier = leftOut.length ? 'more' : an.tier(j.a);
  j.payText = j.pay ? payText(j.pay) : appRole.pay;
  j.locText = appRole.locText;
  j.status = appRole.status;
  j.isNew = appRole.isNew;
  j.firstThisRun = appRole.firstThisRun;
  j.prepHref = appRole.prep;
  j.prepPath = appRole.prepPath;
  // A fit estimated from Adzuna's search (fitEstimated, fitFrom, fitProbe) gives way to the pasted posting's exact fit.
  const { fitEstimated, fitFrom, fitProbe, ...base } = appRole;
  return { ...base, ...appJob(j), textFrom: 'pasted', pastedAt: j.pastedAt, leftOut };
}

// The app's view of a saved run (both doors): a snippet role whose posting she pasted after the run, or a role
// scored from an older paste, is re-scored from the newest paste. `runAt` times it like the rest of the run, so
// freshness points match; `payByClass` is the run's (hire model). Each role keeps its run's score model.
// Roles she added by hand keep their own text.
export function withPastedText(jobs, store, cfg, { runAt, payByClass = null } = {}) {
  const byId = store?.byId || {};
  const entries = Object.values(byId).filter((e) => e && e.text);
  if (!entries.length) return jobs;
  const byKey = new Map();
  for (const e of entries.slice().sort((a, b) => String(a.pastedAt).localeCompare(String(b.pastedAt)))) byKey.set(e.key, e); // newest wins
  const at = runAt ? new Date(runAt) : new Date();
  return jobs.map((j) => {
    if (j.manual) return j;
    const snippet = j.evidence ? j.evidence === 'snippet' : !!j.snippet;
    if (!snippet && j.textFrom !== 'pasted') return j;
    const e = byId[j.id] || byKey.get(j.key || jobKey(j));
    if (!e?.text) return j;
    // pastedFrom: 'desktop' / 'web' (she pasted it) or 'adzuna-page' (Claude read Adzuna's own posting page, Alex's yes Dec 4).
    if (j.textFrom === 'pasted' && j.text === e.text) return e.from && !j.pastedFrom ? { ...j, pastedFrom: e.from } : j;
    return { ...rescoreWithText(j, e.text, cfg, { now: at, payByClass }), pastedAt: e.pastedAt, pastedFrom: e.from || null };
  });
}
