// Fold duplicates: the same company + title listed per location, or on both an ATS board and Adzuna.
import { jobKey } from './store-core.mjs';
import { TIER_RANK } from './location.mjs';

const SRC_RANK = { greenhouse: 3, lever: 3, ashby: 3, smartrecruiters: 3, usajobs: 2, himalayas: 2, adzuna: 1 };
const AGGREGATORS = new Set(['adzuna', 'himalayas']); // a copy from these folds into an employer-board copy

// classify(locations, workplace, text) -> tier; the representative is the employer-board copy
// in the best location tier (ties broken by id, so the choice is stable between runs).
export function foldDuplicates(jobs, classify) {
  const groups = new Map();
  for (const j of jobs) {
    j.key = jobKey(j);
    j._tier = classify(j.locations, j.workplace, j.text);
    if (!groups.has(j.key)) groups.set(j.key, []);
    groups.get(j.key).push(j);
  }
  const reps = [];
  for (const g of groups.values()) {
    g.sort((a, b) => (SRC_RANK[b.source] - SRC_RANK[a.source]) || ((TIER_RANK[b._tier] || 0) - (TIER_RANK[a._tier] || 0)) || a.id.localeCompare(b.id));
    const rep = g[0];
    if (g.length > 1) {
      rep.locations = [...new Set(g.flatMap((x) => x.locations))];
      rep.alsoListed = g.slice(1).map((x) => ({ id: x.id, source: x.source, url: x.url }));
      if (!rep.pay) rep.pay = g.find((x) => x.pay && !x.pay.predicted)?.pay || g.find((x) => x.pay)?.pay || null;
      if (rep.truncated) {
        const full = g.find((x) => !x.truncated && x.text);
        if (full) rep.text = full.text;
      }
    }
    reps.push(rep);
  }
  // Second pass for Adzuna, whose company names vary ("Envista Dentistry" vs "Envista Holdings"):
  // same first company word + same title + same first location = the same job.
  const k2 = (j) => `${j.key.split('|')[0].split(' ')[0]}|${j.key.split('|')[1]}|${String(j.locations[0] || '').toLowerCase().split(',')[0]}`;
  const seen = new Map();
  const out = [];
  for (const r of reps.sort((a, b) => (SRC_RANK[b.source] - SRC_RANK[a.source]) || a.id.localeCompare(b.id))) {
    const k = k2(r);
    const prev = seen.get(k);
    if (prev && AGGREGATORS.has(r.source)) {
      (prev.alsoListed ||= []).push({ id: r.id, source: r.source, url: r.url });
      if (!prev.pay && r.pay) prev.pay = r.pay;
      continue;
    }
    if (!prev) seen.set(k, r);
    out.push(r);
  }
  return out;
}
