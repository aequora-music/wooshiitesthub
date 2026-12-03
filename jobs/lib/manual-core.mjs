// Roles she found elsewhere (LinkedIn, Indeed, a referral…), added by hand. No node: imports.
// The link she pastes is never fetched, except a Greenhouse, Lever or Ashby job link, which is read through
// that board's official JSON API (the same documented feeds the hunt uses). LinkedIn and other job pages: never.
import { greenhouse, lever, ashby } from './sources/ats.mjs';
import { makeAnalyzer } from './analyze.mjs';
import { jobKey } from './store-core.mjs';
import { payText, appJob } from './report-core.mjs';
import { parsePayFromText } from './pay.mjs';
import { workplaceFrom } from './location.mjs';

export const PLACES = { la: 'Los Angeles, CA', sd: 'San Diego, CA', oc: 'Orange County, CA', remote: 'Remote (US)', other: '' };
export const SOURCES = ['LinkedIn', 'Indeed', 'referral', 'company site', 'other'];
const pad = (n) => String(n).padStart(2, '0');
const stampOf = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// A job link on one of the three boards -> { ats, slug, id }; anything else -> null (and is never fetched).
export function boardLink(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const p = u.pathname.split('/').filter(Boolean);
  if (/^(boards|job-boards)\.greenhouse\.io$/.test(u.hostname) && p[1] === 'jobs' && /^\d+$/.test(p[2] || '')) return { ats: 'greenhouse', slug: p[0], id: p[2] };
  if (u.hostname === 'jobs.lever.co' && p[0] && /^[0-9a-f-]{36}$/i.test(p[1] || '')) return { ats: 'lever', slug: p[0], id: p[1] };
  if (u.hostname === 'jobs.ashbyhq.com' && p[0] && /^[0-9a-f-]{36}$/i.test(p[1] || '')) return { ats: 'ashby', slug: p[0], id: p[1] };
  return null;
}

// The posting behind a board link, through the board's official JSON, normalized like the hunt's roles.
export async function fetchBoardPosting(url, getJSON, company = '') {
  const b = boardLink(url);
  if (!b) return null;
  const co = { name: company || b.slug, slug: b.slug, industry: '' };
  const enc = encodeURIComponent;
  if (b.ats === 'greenhouse') {
    const r = await getJSON(`https://boards-api.greenhouse.io/v1/boards/${enc(b.slug)}/jobs/${enc(b.id)}?pay_transparency=true`);
    return r.data ? greenhouse.normalize({ jobs: [r.data] }, co)[0] || null : null;
  }
  if (b.ats === 'lever') {
    const r = await getJSON(`https://api.lever.co/v0/postings/${enc(b.slug)}/${enc(b.id)}?mode=json`);
    return r.data ? lever.normalize([r.data], co)[0] || null : null;
  }
  const r = await getJSON(`https://api.ashbyhq.com/posting-api/job-board/${enc(b.slug)}?includeCompensation=true`);
  const job = (r.data?.jobs || []).find((j) => j.id === b.id);
  return job ? ashby.normalize({ jobs: [job] }, co)[0] || null : null;
}

export function checkInput(input) {
  const errors = [];
  if (!clean(input?.title, 200)) errors.push({ path: 'title', message: 'needs the job title' });
  if (!clean(input?.company, 120)) errors.push({ path: 'company', message: 'needs the company' });
  if (input?.link && !/^https?:\/\/\S+$/i.test(String(input.link).trim())) errors.push({ path: 'link', message: 'should start with https://' });
  if (String(input?.text || '').length > 60000) errors.push({ path: 'text', message: 'is longer than 60,000 characters' });
  return errors;
}

// One added role, in the same shape as the hunt's roles (lib/report-core.mjs appJob), plus who added it from where.
// With posting text (pasted, or read from a board link) it is scored by the usual rules; the finder's
// leave-out reasons show as a note instead of hiding it, because she chose it. Without text it isn't scored.
export function manualRole(input, cfg, { now = new Date(), posting = null } = {}) {
  const at = now.toISOString();
  const pasted = String(input.text || '').trim();
  const place = PLACES[input.place] ?? '';
  const j = posting ? { ...posting } : {
    source: 'manual', companySlug: 'manual', industry: '', locations: place ? [place] : [], employment: 'unknown',
    pay: null, postedAt: null, text: '',
  };
  j.id = `manual:${stampOf(now)}-${Math.random().toString(36).slice(2, 6).padEnd(4, '0')}`; // unique even for two adds in one second
  j.source = 'manual';
  j.company = clean(input.company, 120) || j.company;
  j.title = clean(input.title, 200) || j.title;
  j.url = String(input.link || '').trim() || j.url || '';
  j.applyUrl = j.applyUrl || j.url;
  if (pasted) j.text = pasted;
  if (!j.locations?.length && place) j.locations = [place];
  j.locations ||= [];
  j.workplace = j.workplace && j.workplace !== 'unknown' ? j.workplace : input.place === 'remote' ? 'remote' : workplaceFrom(j.locations, j.title, j.text);
  j.pay = j.pay || parsePayFromText(input.pay ? `$${String(input.pay).replace(/^\$/, '')}` : '') || parsePayFromText(j.text);
  const an = makeAnalyzer(cfg);
  j.key = jobKey(j);
  j.firstSeen = at;
  j.a = an.analyze(j, now.getTime());
  const scored = !!j.text;
  const leftOut = j.a.drop.slice();
  j.a.drop = [];
  if (leftOut.length && scored) j.a.tags = [...j.a.tags, `the finder would leave it out: ${leftOut[0]}`];
  an.imputePay([j], {}); // hire model: no run to take a pay median from, so an unlisted pay counts at the middle (x0.5)
  j.score = scored ? j.a.score : { total: 0, parts: [] };
  j.tier = scored ? (leftOut.length ? 'more' : an.tier(j.a)) : 'manual';
  j.payText = payText(j.pay);
  j.locText = j.locations.slice(0, 3).join(' · ');
  j.firstThisRun = false;
  return {
    ...appJob(j), manual: true, scored, textFrom: pasted ? 'pasted' : posting ? 'board' : null,
    from: SOURCES.includes(input.source) ? input.source : 'other', addedAt: at, updatedAt: at,
  };
}

// "Added by you: 5 (LinkedIn 3, referral 2)".
export function addedCounts(roles) {
  const by = new Map();
  for (const r of roles) by.set(r.from || 'other', (by.get(r.from || 'other') || 0) + 1);
  return { total: roles.length, bySource: [...by.entries()].sort((a, b) => b[1] - a[1]) };
}
