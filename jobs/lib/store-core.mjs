// Pure parts of the store (no node: imports), shared by Node and the browser build:
// statuses, the company|title key, the seen-before bookkeeping (observe) and the tracker status lookup.
import { normCompany, normTitle } from './text.mjs';

export const STATUSES = ['new', 'interested', 'applied', 'interview', 'offer', 'skip'];
export const jobKey = (j) => `${normCompany(j.company)}|${normTitle(j.title)}`;

// Record this run's title-matched jobs. Sets job.firstSeen and job.repost; returns ids new this run.
export function observe(store, jobs, runAt, okBoards) {
  const byKey = {};
  for (const r of Object.values(store.jobs)) (byKey[r.key] ||= []).push(r);
  const seenNow = new Set();
  const isNew = new Set();
  for (const j of jobs) {
    const key = jobKey(j);
    seenNow.add(j.id);
    let r = store.jobs[j.id];
    if (!r) {
      const older = (byKey[key] || []).filter((o) => o.id !== j.id && Date.parse(o.firstSeen) < Date.parse(runAt) - 3 * 864e5);
      r = store.jobs[j.id] = { id: j.id, key, company: j.company, title: j.title, source: j.source, board: j.companySlug, url: j.url, firstSeen: runAt };
      if (older.length) r.repostOf = older[0].id;
      // Same company + title already seen under another id (e.g. Adzuna first, then the employer's board): not new.
      const sameRole = (byKey[key] || []).filter((o) => o.id !== j.id);
      if (sameRole.length) r.firstSeen = sameRole.map((o) => o.firstSeen).sort()[0];
      else isNew.add(j.id);
    }
    r.lastSeen = runAt;
    r.url = j.url;
    r.postedAt = j.postedAt || r.postedAt || null;
    delete r.closedAt;
    j.firstSeen = r.firstSeen;
    j.repost = !!r.repostOf;
    j.key = key;
  }
  // Close jobs that vanished from a board that answered this run.
  for (const r of Object.values(store.jobs)) {
    if (!seenNow.has(r.id) && !r.closedAt && okBoards.has(`${r.source}:${r.board}`)) r.closedAt = runAt;
  }
  return isNew;
}

// Status lookup by id, then by company|title so reposts inherit "skip" or "applied".
export function trackerIndex(rows) {
  const byId = new Map(), byKey = new Map();
  for (const r of rows) {
    const st = STATUSES.includes(String(r.status).trim().toLowerCase()) ? String(r.status).trim().toLowerCase() : 'new';
    byId.set(r.job_id, st);
    const k = `${normCompany(r.company)}|${normTitle(r.title)}`;
    if (st !== 'new' || !byKey.has(k)) byKey.set(k, st);
  }
  return (job) => byId.get(job.id) ?? (byKey.get(job.key) && byKey.get(job.key) !== 'new' ? byKey.get(job.key) : null);
}
