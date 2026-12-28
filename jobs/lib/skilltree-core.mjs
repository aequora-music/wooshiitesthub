// Grow (the skill tree): which gaps to fill first, measured on her own latest run. Browser-safe (no node: imports),
// so the desktop server, the web door (cloud-api.mjs) and the page all run the same arithmetic.
// The model in one paragraph (full write-up with the evidence: docs/skill-tree.md):
//   1. Each posting's niceness N (0-100) is its Worth from the job score (pay x place x contract; the lens reweights pay
//      and place). Runs scored before Dec 2 (points model) fall back to reading pay, title, place and years from the
//      score lines.
//   2. Its odds start from the job score's Chance without the gaps Grow can plan (title, years, degree, freshness,
//      remote, staffing… and gaps outside the tree such as SAP or CPA all stay in). Each tree gap then keeps part of
//      them, the same factors as the job score: required 0.70, preferred 0.92, listed next to a tool she has 0.97,
//      mentioned outside the requirements 1.00. Plain product, no cap: one gap model explains both (Dec 2).
//   3. A proof level restores part of the lost odds: credibility c by level and kind of skill (Built is worth nearly as
//      much as a certificate, on purpose: no study shows certificates beat projects for analyst hiring).
//   4. Value of a set of levels = sum over postings of N/100 x reach, where reach = base odds x the product of the kept odds.
//      Summing per posting (not per skill) means stacks that come together (dbt + Snowflake) are never counted twice.
//   5. Hours: quests (learn, build, prove) with author-estimated hours, shrunk by her closest existing skill (at most
//      halved). Quests shared by two skills count once, prerequisites are pulled in.
//   6. The planner picks, step by step, the single skill level or pair of levels with the most value per (hours + 4
//      per skill). Pairs win only on real synergy: a shared project, or roles that open only when both are filled.
//   7. Every parameter is a prior. sensitivity() redraws them all at +/-50% and reports how often the top picks hold.
import { itemLine, splitRunOn, requirementsText } from './analyze.mjs';
import { NODES, QUESTS, BRANCHES, CLASSES, PROFILES, PROFILE_LABEL, LEVEL_NAMES } from './skilltree-catalog.mjs';

export { NODES, QUESTS, BRANCHES, CLASSES, PROFILES, PROFILE_LABEL, LEVEL_NAMES };

export const MODEL = {
  // The job score's gap factors (lib/analyze.mjs HIRE.gap). No soft cap and no trust or knockout factors of Grow's
  // own since Dec 2: those live in the role's Chance, so nothing counts twice.
  keep: { R: 0.70, P: 0.92, A: 0.97, M: 1.00 },
  transferFloor: 0.5,
  overheadHours: 4,
  builtLevel: 2,
  payZero: 70000, // old runs only (points model): pay scale for the fallback niceness
  payTop: 180000,
  // worth: exponents on the job's pay and place factors (hire runs); pay/fit/place/level: weights for old runs.
  lenses: {
    balanced: { label: 'Balanced', hint: "the role's Worth: pay and place as the job score weighs them", worth: { pay: 1, place: 1 }, pay: 0.4, fit: 0.25, place: 0.2, level: 0.15 },
    pay: { label: 'Pay first', hint: 'the best-paid roles count most', worth: { pay: 1.5, place: 0.5 }, pay: 0.7, fit: 0.1, place: 0.1, level: 0.1 },
    count: { label: 'Most roles', hint: 'every role counts the same', flat: true },
    near: { label: 'Close to home', hint: 'LA and San Diego roles count most', worth: { pay: 0.5, place: 3 }, pay: 0.25, fit: 0.2, place: 0.45, level: 0.1 },
  },
};
export const SEV_LABEL = { R: 'required', P: 'preferred', A: 'listed next to a tool you have', M: 'mentioned, not in the requirements' };
const SEV_RANK = { R: 4, P: 3, A: 2, M: 1 };

// ---------- reading postings ----------
const PREF_HEAD = /\b(prefer\w*|nice if you have|great if you|great to have|nice[- ]to[- ]haves?|bonus|desired|desirable|ideal(ly)?|pluses|a plus|extra credit|stand out)\b/i;
const REQ_HEAD = /\b(requirements?|required|minimum|basic qualifications|must[- ]haves?|what you(['’]ll)? (need|bring)|what we(['’]re| are) looking for|you have|qualifications|you bring|about you)\b/i;
const PREF_LINE = /\b(prefer\w*|a (big |huge |major )?plus|nice[- ]to[- ]have|bonus|ideally|desirable|familiarity (with|in)|exposure to|helpful|advantageous|not required|is an asset|or (actively |currently )?pursuing|or working towards?)\b/i;
const ALT_JOIN = /\bor\b|such as|e\.g\.|\blike\b|similar|equivalent|comparable|\bany\b|\betc\b|\//i;

// A line can ask for one thing and prefer another ("CPA required; active status preferred", Dine Brands, Dec 27, 2026).
// True when a short clause names the tool and then says "required", and nothing in that clause softens it. Not a degree
// clause ("a degree in …, Machine Learning, … is required" names a field of study), and not a posting run into one line.
const CLAUSE = /;|\.\s+|\s[–—]\s|,?\s+but\s+|(?<=\brequired\b)\s*,\s*/i;
const requiredHere = (line, n) => line.split(CLAUSE).some((c) => {
  if (c.length > 200 || PREF_LINE.test(c) || n.skipRe?.test(c) || /\b(degree|bachelor\S*|master\S*|diploma)\b/i.test(c)) return false;
  const at = c.search(n.re);
  return at >= 0 && /\brequired\b/i.test(c.slice(at));
});

export const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const safeRe = (p) => { try { return new RegExp(p, 'i'); } catch { return /$^/; } };

// Her skills ("on your resume" in Preferences): the ones that can stand in for a gap in an "X or Y" list.
export const haveSkills = (cfgSkills = []) => cfgSkills.filter((s) => s.has === true).map((s) => ({ key: s.key, re: safeRe(s.pattern) }));

// Catalog nodes plus her own, each with its regex, and whether her resume already has it. A skill her degree covers
// ('adjacent': statistics) counts as met, never a gap (Alex, Dec 2, #18); the Grow page can still offer going deeper.
export function compileNodes(grow, cfgSkills = []) {
  const has = new Map(cfgSkills.map((s) => [s.key, s.has]));
  return [...NODES, ...(grow?.custom || []).map(customNode)].map((n) => ({
    ...n, re: safeRe(n.pattern), skipRe: n.skip ? safeRe(n.skip) : null, owned: !!n.cfgKey && (has.get(n.cfgKey) === true || has.get(n.cfgKey) === 'adjacent'), baseLevel: n.cfgKey && has.get(n.cfgKey) === 'adjacent' ? 1 : 0,
  }));
}

// Which gaps a posting names and how: { nodeId: 'R'|'P'|'A'|'M' }. Title and requirements lines are read one by one:
// a "Preferred" / "Nice to have" heading or a "...is a plus" line makes it P, unless the tool's own clause in that line
// says required; a line that offers a tool she has as the
// alternative ("Tableau, Looker or Power BI") makes it A; a mention outside the requirements is M. Strongest wins.
export function jobNeeds(job, nodes, have) {
  const text = splitRunOn(job?.text);
  if (!text) return null;
  const out = {};
  const put = (id, s) => { if (!out[id] || SEV_RANK[s] > SEV_RANK[out[id]]) out[id] = s; };
  const gaps = nodes.filter((n) => !n.owned);
  const req = requirementsText(text);
  const lines = [String(job.title || ''), ...(req.found ? req.text : text).split('\n')];
  let pref = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const hits = gaps.filter((n) => n.re.test(line) && !n.skipRe?.test(line));
    const heading = i > 0 && !hits.length && !itemLine(line) && (line.endsWith(':') || line.split(/\s+/).length <= 5);
    if (heading) {
      if (PREF_HEAD.test(line)) pref = true;
      else if (REQ_HEAD.test(line)) pref = false;
      continue;
    }
    for (const n of hits) {
      if (i === 0) { put(n.id, 'R'); continue; }
      const alt = n.altKeys?.length && ALT_JOIN.test(line) && have.some((h) => n.altKeys.includes(h.key) && h.re.test(line));
      put(n.id, alt ? 'A' : pref || (PREF_LINE.test(line) && !requiredHere(line, n)) ? 'P' : 'R');
    }
  }
  if (req.found) {
    // Outside the requirements section a tool is a mention, unless its own bullet or sentence ends in "required"
    // ("Proficiency with QNXT and Microsoft Office Suite … required."; Dec 8, 2026: some postings run every bullet into
    // one line, so the section reader misses it). "Not required", "preferred" and "X or Y" bullets stay mentions.
    const segs = text.split(/\n|•|(?<=[.;])\s+/);
    const reqSeg = (l) => /\brequired[.!]?\s*$/i.test(l.trim()) && !/\b(?:as|when|if|where|than|unless) required\b/i.test(l) && !PREF_LINE.test(l) && !ALT_JOIN.test(l);
    for (const n of gaps) {
      if (out[n.id]) continue;
      const hits = segs.filter((l) => n.re.test(l) && !n.skipRe?.test(l));
      if (hits.length) put(n.id, hits.some(reqSeg) ? 'R' : 'M');
    }
  }
  return out;
}

// One closure per request: the server calls it for every role before it drops the posting text.
export function makeNeeds(cfgSkills, grow) {
  const nodes = compileNodes(grow, cfgSkills), have = haveSkills(cfgSkills);
  return (job) => jobNeeds(job, nodes, have);
}

// ---------- niceness ----------
const partPts = (job, re) => (job.parts || []).filter((p) => re.test(p.label)).reduce((t, p) => t + (Number(p.points) || 0), 0);
export const classOf = (title) => (CLASSES.find((c) => c.re.test(String(title || ''))) || CLASSES[CLASSES.length - 1]).id;
const median = (xs) => { const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };

export function payOf(job) {
  // Hire runs: the pay factor line carries the midpoint (posted or Adzuna estimate), or the run's estimate.
  const pf = (job.factors || []).find((x) => x.key === 'pay');
  if (pf?.mid) return { mid: pf.mid, kind: pf.payKind === 'estimate' ? 'estimate' : 'posted' };
  if (pf) return { mid: null, kind: 'none' };
  const p = (job.parts || []).find((x) => /^pay: midpoint \$\d+k/.test(x.label));
  if (p) return { mid: Number(p.label.match(/\$(\d+)k/)[1]) * 1000, kind: /estimate/.test(p.label) ? 'estimate' : 'posted' };
  if (job.payMax) return { mid: job.payMax, kind: 'posted' };
  return { mid: null, kind: 'none' };
}

// ctx: { groupMax, locMax, payByClass, overallPay } from the run; cfg is the slim settings the server sends.
export function runContext(jobs, cfg = {}) {
  const groupMax = Math.max(1, ...(cfg.titleGroups || []).filter((g) => !g.disabled).map((g) => Number(g.points) || 0)) + (Number(cfg.juniorBonus) || 0);
  const locMax = Math.max(1, ...Object.values(cfg.locationPoints || { la: 15 }).map(Number));
  const byClass = {};
  for (const j of jobs) { const p = payOf(j); if (p.mid) (byClass[classOf(j.title)] ||= []).push(p.mid); }
  const payByClass = Object.fromEntries(Object.entries(byClass).map(([k, v]) => [k, median(v)]));
  return { groupMax, locMax, payByClass, overallPay: median(jobs.map((j) => payOf(j).mid)), payZero: cfg.payZeroScoreAnnual || MODEL.payZero };
}

// A role scored by the hire model (Dec 2): its factor lines.
// Fit runs (Dec 3) carry the same shape: fit items ({ side: 'fit', gap?, sev?, tree? }) and the worth lines.
export const isHireRole = (job) => (job?.scoreModel === 'hire' || job?.scoreModel === 'fit') && Array.isArray(job.factors) && job.factors.length > 0;
// Grow's base for a role. Hire runs: its Chance without the gaps Grow can plan (tree gaps); gaps outside the tree (SAP,
// CPA, a required language…), title, years, degree and the rest stay in. Fit runs: the fit she'd have with every tree
// gap filled (years, degree, clearance and gaps outside the tree stay), as a share; a fit that can't be measured
// (snippet) is 1, as on old runs. Old runs: 1.
export function baseOdds(job) {
  if (!isHireRole(job)) return 1;
  if (job.scoreModel === 'fit') {
    const items = job.factors.filter((f) => f.side === 'fit');
    const w = items.reduce((t, f) => t + (Number(f.w) || 0), 0);
    if (!w || job.fit == null) return 1;
    return items.reduce((t, f) => t + (Number(f.w) || 0) * (f.gap && f.tree ? 1 : Number(f.met) || 0), 0) / w;
  }
  return job.factors.filter((f) => f.side === 'chance' && !(f.gap && f.tree)).reduce((t, f) => t * (Number(f.x) || 0), 1);
}
// Required gaps the analyzer found that no Grow skill covers: such a role can't be cleared here.
export const outsideGaps = (job) => (isHireRole(job) ? job.factors.filter((f) => f.gap && !f.tree && f.sev === 'R').map((f) => f.label.replace(/^missing /, '').replace(/ \(required\)$/, '')) : []);

export function niceness(job, ctx, lensKey = 'balanced', model = MODEL) {
  const lens = model.lenses[lensKey] || model.lenses.balanced;
  if (isHireRole(job)) {
    // The role's Worth, with the lens reweighting its pay and place factors.
    const wf = job.factors.filter((f) => f.side === 'worth');
    const payF = wf.find((f) => f.key === 'pay'), placeF = wf.find((f) => f.key === 'place');
    const rest = wf.filter((f) => f !== payF && f !== placeF).reduce((t, f) => t * f.x, 1);
    const e = lens.worth || { pay: 1, place: 1 };
    const fp = payF ? payF.x : 0.5, fl = placeF ? placeF.x : 1;
    const n = lens.flat ? 100 : 100 * fp ** e.pay * fl ** e.place * rest;
    const pay = payF?.mid ? { mid: payF.mid, kind: payF.payKind === 'estimate' ? 'estimate' : 'posted' } : { mid: payF?.estMid || null, kind: payF?.estMid ? 'imputed' : 'none' };
    return { n: Math.round(n * 10) / 10, f: { pay: fp, place: fl }, pay, base: baseOdds(job) };
  }
  let pay = payOf(job);
  if (!pay.mid) { const v = ctx.payByClass[classOf(job.title)] ?? ctx.overallPay; pay = { mid: v, kind: v ? 'imputed' : 'none' }; }
  const f = {
    pay: pay.mid ? Math.max(0, Math.min(1, (pay.mid - (ctx.payZero || model.payZero)) / (model.payTop - (ctx.payZero || model.payZero)))) : 0.3,
    fit: Math.max(0, Math.min(1, partPts(job, /^title: /) / ctx.groupMax)),
    place: Math.max(0, Math.min(1, partPts(job, /^location:/) / ctx.locMax)),
    level: job.years == null ? 0.7 : job.years < 4 ? 1 : 0.35,
  };
  // Old runs (points model): the label parser, without trust or knockout factors (Dec 2: one model, nothing twice).
  const base = lens.flat ? 1 : lens.pay * f.pay + lens.fit * f.fit + lens.place * f.place + lens.level * f.level;
  return { n: Math.round(100 * base * 10) / 10, f, pay, base: 1 };
}

// ---------- progress ----------
export function emptyGrow() { return { v: 1, done: {}, plans: {}, notes: {}, custom: [], prefs: { lens: 'balanced', hoursPerWeek: 5, freeOnly: false }, updatedAt: null }; }

export function questMap(grow) {
  const m = new Map(Object.entries(QUESTS).map(([id, q]) => [id, { id, ...q }]));
  for (const c of grow?.custom || []) for (const [li, l] of (c.levels || []).entries()) for (const [qi, q] of (l.quests || []).entries()) {
    const id = q.id || `${c.id}-${li + 1}-${qi + 1}`;
    m.set(id, { id, kind: 'learn', cost: 0, hours: 1, ...q });
  }
  return m;
}

// A level counts once every step in it (and below it) is done; a step that lists options needs any one of them.
// A level her resume already covers counts as done.
export const stepDone = (item, done) => [].concat(item).some((id) => done[id]);
export function levelOf(node, done) {
  let k = node.baseLevel || 0;
  for (let L = k + 1; L <= node.levels.length; L++) {
    const qs = node.levels[L - 1].quests || [];
    if (qs.length && qs.every((item) => stepDone(item, done))) k = L; else break;
  }
  return k;
}

export function customNode(c) {
  const words = (c.words || []).map((w) => String(w).trim()).filter(Boolean);
  return {
    id: c.id, name: c.name, icon: c.icon || '⭐', branch: 'mine', custom: true, profile: PROFILES[c.profile] ? c.profile : 'tool',
    pattern: words.length ? words.map((w) => `\\b${escapeRe(w)}\\b`).join('|') : '$^', altKeys: [], transfer: {}, prereqs: [],
    summary: c.summary || '', levels: (c.levels || []).map((l, li) => ({ quests: (l.quests || []).map((q, qi) => q.id || `${c.id}-${li + 1}-${qi + 1}`) })),
  };
}

// ---------- the model ----------
// Runs made before Dec 2 have no `evidence`; their Adzuna roles carry `snippet`.
export const isSnippetRole = (j) => (j?.evidence ? j.evidence === 'snippet' : !!j?.snippet);
// jobs: run roles (each with .grow = jobNeeds output from the server); cfg: slim settings; grow: her progress doc.
export function buildModel({ jobs: allJobs = [], cfg = {}, grow = null, lens = null, model = MODEL } = {}) {
  // Roles read only from a snippet (Adzuna's 500 characters, mostly "About us") name no tools, so they would
  // look gap-free. They are left out of every count and shown as "not checked" until she pastes the posting.
  const unverified = allJobs.filter(isSnippetRole);
  const jobs = unverified.length ? allJobs.filter((j) => !isSnippetRole(j)) : allJobs;
  const g = grow || emptyGrow();
  const nodes = compileNodes(g, cfg.skills || []);
  const idx = new Map(nodes.map((n, i) => [n.id, i]));
  const quests = questMap(g);
  const done = g.done || {};
  const lensKey = lens || g.prefs?.lens || 'balanced';
  const ctx = runContext(jobs, cfg);
  const ownedKeys = new Set((cfg.skills || []).filter((s) => s.has === true).map((s) => s.key));
  const adjKeys = new Set((cfg.skills || []).filter((s) => s.has === 'adjacent').map((s) => s.key));
  const cur = nodes.map((n) => levelOf(n, done));
  const maxL = nodes.map((n) => n.levels.length);
  const cred = nodes.map((n) => PROFILES[n.profile] || PROFILES.tool);

  // Transfer: her closest existing skill shrinks a node's hours (author estimates; at most halves them).
  const mult = nodes.map((n) => {
    let t = 0;
    for (const [k, v] of Object.entries(n.transfer || {})) {
      if (ownedKeys.has(k)) t = Math.max(t, v);
      else if (adjKeys.has(k)) t = Math.max(t, v / 2);
      else if (idx.has(k) && cur[idx.get(k)] >= model.builtLevel) t = Math.max(t, v);
    }
    return Math.max(model.transferFloor, 1 - t);
  });

  const roles = jobs.map((j) => {
    const needs = j.grow || fromGaps(j, nodes);
    const nice = niceness(j, ctx, lensKey, model);
    const list = Object.entries(needs || {}).filter(([id]) => idx.has(id) && !nodes[idx.get(id)].owned).map(([id, s]) => [idx.get(id), s]);
    return { job: j, id: j.id, nice: nice.n / 100, niceInfo: nice, base: nice.base ?? 1, outside: outsideGaps(j), cls: classOf(j.title), needs: list };
  });

  // Odds = the role's base odds x, per gap, the part a level wins back: a plain product, the job score's own.
  const reachOf = (r, lv, M = model) => {
    let k = r.base ?? 1;
    for (const [i, s] of r.needs) k *= 1 - (1 - M.keep[s]) * (1 - cred[i][lv[i]]);
    return k;
  };
  // Clear = every required tree gap at Built, and no required gap outside the tree (the job score agrees).
  const isClear = (r, lv) => !r.outside.length && r.needs.every(([i, s]) => s !== 'R' || lv[i] >= model.builtLevel);
  const value = (lv, set = roles, M = model) => set.reduce((t, r) => t + r.nice * reachOf(r, lv, M), 0);
  const totalNice = roles.reduce((t, r) => t + r.nice, 0) || 1;

  // Hours and money to lift some nodes to target levels from lv, skipping quests done or already planned.
  // Steps with options are resolved like a small set cover: the option with the fewest hours per open step it
  // satisfies wins, so one shared project serving two skills beats two separate ones. free: skip paid options;
  // `blocked` says a level can't be reached for free.
  function effort(targets, lv = cur, planned = null, hoursF = null, free = false) {
    const next = lv.slice(), groups = [];
    const lift = (i, to, depth = 0) => {
      if (depth > 6) return;
      const n = nodes[i];
      for (const p of n.prereqs || []) if (to >= (p.forLevel || 1) && idx.has(p.id) && next[idx.get(p.id)] < p.level) lift(idx.get(p.id), p.level, depth + 1);
      for (let L = next[i] + 1; L <= Math.min(to, maxL[i]); L++) for (const item of n.levels[L - 1].quests || []) groups.push({ opts: [].concat(item), i });
      next[i] = Math.max(next[i], Math.min(to, maxL[i]));
    };
    for (const [i, to] of targets) lift(i, to);
    const chosen = new Set(), list = [];
    const have = (id) => !!done[id] || !!planned?.has(id) || chosen.has(id);
    const hOf = (id, i) => quests.get(id).hours * mult[i] * (hoursF ? hoursF[i] : 1);
    let hours = 0, cost = 0, blocked = false;
    let open = groups.filter((g) => !g.opts.some(have));
    while (open.length) {
      let best = null;
      for (const g of open) for (const id of g.opts) {
        const q = quests.get(id);
        if (!q || (free && Number(q.cost) > 0)) continue;
        const s = hOf(id, g.i) / open.filter((x) => x.opts.includes(id)).length;
        if (!best || s < best.s) best = { id, i: g.i, s };
      }
      if (!best) { blocked = true; break; }
      chosen.add(best.id);
      const h = hOf(best.id, best.i);
      hours += h; cost += Number(quests.get(best.id).cost) || 0;
      list.push({ id: best.id, node: nodes[best.i].id, hours: h });
      open = open.filter((g) => !g.opts.some(have));
    }
    return { hours, cost, quests: list, levels: next, blocked };
  }

  // Per node: every next level's hours, money and value; the best value per hour; the quadrant.
  function table(M = model, hoursF = null, free = false) {
    const v0 = value(cur, roles, M);
    const rows = nodes.map((n, i) => {
      const steps = [];
      for (let to = cur[i] + 1; to <= maxL[i]; to++) {
        const e = effort([[i, to]], cur, null, hoursF, free);
        if (e.blocked) break;
        const dv = value(e.levels, roles, M) - v0;
        steps.push({ to, hours: e.hours, cost: e.cost, dv, ratio: dv / (e.hours + M.overheadHours), quests: e.quests, levels: e.levels });
      }
      const best = steps.reduce((b, s) => (!b || s.ratio > b.ratio ? s : b), null);
      const built = steps.find((s) => s.to === Math.max(cur[i] + 1, Math.min(model.builtLevel, maxL[i]))) || best;
      return { id: n.id, i, level: cur[i], max: maxL[i], steps, best, built, ratio: best ? best.ratio : 0 };
    });
    const live = rows.filter((r) => r.built && r.built.dv > 1e-9);
    const mh = median(live.map((r) => r.built.hours)), mv = median(live.map((r) => r.built.dv));
    for (const r of rows) {
      if (!r.built) r.quad = 'done';
      else if (r.built.dv <= 1e-9) r.quad = 'skip';
      else r.quad = r.built.dv >= mv ? (r.built.hours <= mh ? 'quick' : 'bet') : (r.built.hours <= mh ? 'easy' : 'skip');
    }
    return rows.sort((a, b) => b.ratio - a.ratio);
  }

  // Greedy path: each step is the single level or pair of levels with the most value per (hours + overhead).
  function plan({ steps = 8, freeOnly = g.prefs?.freeOnly, only = null } = {}) {
    let lv = cur.slice();
    const planned = new Set();
    const out = [];
    let v = value(lv);
    const allowed = (i) => !only || only.includes(nodes[i].id);
    for (let s = 0; s < steps; s++) {
      const cands = [];
      for (let i = 0; i < nodes.length; i++) if (allowed(i) && lv[i] < maxL[i]) cands.push([[i, lv[i] + 1]]);
      const scored = [];
      for (const t of cands) {
        const e = effort(t, lv, planned, null, freeOnly);
        if (e.blocked) continue;
        const dv = value(e.levels) - v;
        scored.push({ t, e, dv, ratio: dv / (e.hours + model.overheadHours * t.length) });
      }
      scored.sort((a, b) => b.ratio - a.ratio);
      const top = scored.slice(0, 10);
      for (let a = 0; a < top.length; a++) for (let b = a + 1; b < top.length; b++) {
        const t = [...top[a].t, ...top[b].t];
        const e = effort(t, lv, planned, null, freeOnly);
        if (e.blocked) continue;
        const dv = value(e.levels) - v;
        scored.push({ t, e, dv, ratio: dv / (e.hours + model.overheadHours * t.length), pair: true });
      }
      const best = scored.filter((x) => x.dv > 1e-6).sort((a, b) => b.ratio - a.ratio)[0];
      if (!best) break;
      const before = lv;
      lv = best.e.levels;
      for (const q of best.e.quests) planned.add(q.id);
      v += best.dv;
      const clearNow = roles.filter((r) => isClear(r, lv));
      out.push({
        lifts: nodes.map((n, i) => (lv[i] > before[i] ? { id: n.id, from: before[i], to: lv[i] } : null)).filter(Boolean),
        hours: best.e.hours, cost: best.e.cost, dv: best.dv, pair: !!best.pair, quests: best.e.quests,
        reach: v / totalNice, clear: clearNow.length, newlyClear: clearNow.filter((r) => !isClear(r, before)).map((r) => r.id),
      });
    }
    return out;
  }

  // Redraw every prior at +/-50% (seeded, so the page shows the same answer each time) and count how often each
  // node stays in the top 3 by value per hour.
  function sensitivity({ draws = 160, seed = 7 } = {}) {
    let x = seed >>> 0;
    const rnd = () => { x = (x + 0x6d2b79f5) >>> 0; let t = x; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const f = () => 0.5 + rnd();
    const base = table().filter((r) => r.ratio > 0).slice(0, 3).map((r) => r.id);
    const top3 = Object.fromEntries(nodes.map((n) => [n.id, 0]));
    let same = 0;
    const credSave = cred.map((c) => c.slice());
    for (let d = 0; d < draws; d++) {
      const keep = Object.fromEntries(Object.entries(model.keep).map(([k, v]) => [k, Math.max(0.3, 1 - (1 - v) * f())]));
      const M = { ...model, keep, overheadHours: model.overheadHours * f() };
      for (let i = 0; i < cred.length; i++) { const s = f(); cred[i] = credSave[i].map((c, L) => (L ? Math.min(0.95, c * s) : 0)); }
      const hoursF = nodes.map(() => f());
      const ids = table(M, hoursF).filter((r) => r.ratio > 0).slice(0, 3).map((r) => r.id);
      for (const id of ids) top3[id]++;
      if (ids.length === base.length && ids.every((id) => base.includes(id))) same++;
    }
    for (let i = 0; i < cred.length; i++) cred[i] = credSave[i];
    return { draws, base, sameTop3: same / draws, top3: Object.fromEntries(Object.entries(top3).map(([k, n]) => [k, n / draws])) };
  }

  // Market facts per node from this run: how postings name it, a 95% range on its share, pay, and what it comes with.
  function stats() {
    const n = roles.length || 1;
    const out = {};
    for (const [i, node] of nodes.entries()) {
      const named = roles.filter((r) => r.needs.some(([k]) => k === i));
      const sev = { R: 0, P: 0, A: 0, M: 0 };
      for (const r of named) sev[r.needs.find(([k]) => k === i)[1]]++;
      const hard = named.filter((r) => r.needs.some(([k, s]) => k === i && (s === 'R' || s === 'P')));
      const pays = hard.map((r) => r.niceInfo.pay.kind === 'posted' || r.niceInfo.pay.kind === 'estimate' ? r.niceInfo.pay.mid : null).filter(Boolean);
      const lastPiece = roles.filter((r) => { const req = r.needs.filter(([, s]) => s === 'R'); return req.length === 1 && req[0][0] === i; });
      const partners = [];
      for (const [k, other] of nodes.entries()) {
        if (k === i || !hard.length) continue;
        const both = hard.filter((r) => r.needs.some(([kk, s]) => kk === k && (s === 'R' || s === 'P'))).length;
        if (both >= 3) partners.push({ id: other.id, share: both / hard.length, both });
      }
      out[node.id] = {
        named: named.length, sev, hard: hard.length, share: hard.length / n, ci: wilson(hard.length, n),
        medianPay: median(pays), payN: pays.length, lastPiece: lastPiece.map((r) => r.id),
        partners: partners.sort((a, b) => b.share - a.share).slice(0, 3), roles: hard.map((r) => r.id),
      };
    }
    return out;
  }

  // Career classes: roles, pay, her reach, and the nodes that move that class the most.
  function classes() {
    return CLASSES.map((c) => {
      const set = roles.filter((r) => r.cls === c.id);
      if (!set.length) return null;
      const v0 = value(cur, set);
      const tot = set.reduce((t, r) => t + r.nice, 0) || 1;
      const moves = nodes.map((n, i) => {
        if (cur[i] >= maxL[i]) return null;
        const e = effort([[i, Math.max(cur[i] + 1, Math.min(model.builtLevel, maxL[i]))]]);
        const dv = value(e.levels, set) - v0;
        return dv > 1e-6 ? { id: n.id, dv: dv / tot, hours: e.hours } : null;
      }).filter(Boolean).sort((a, b) => b.dv - a.dv).slice(0, 3);
      return { ...c, re: undefined, roles: set.length, medianPay: median(set.map((r) => r.niceInfo.pay.kind === 'imputed' ? null : r.niceInfo.pay.mid)), reach: v0 / tot, clear: set.filter((r) => isClear(r, cur)).length, moves, ids: set.map((r) => r.id) };
    }).filter(Boolean);
  }

  // The My jobs filter: what filling the chosen gaps (to Built) does for one role.
  function payoff(jobId, chosen) {
    const r = roles.find((x) => x.id === jobId);
    if (!r) return null;
    const sel = chosen.map((id) => idx.get(id)).filter((i) => i != null);
    const touched = r.needs.filter(([i]) => sel.includes(i));
    if (!touched.length) return { touched: [] };
    const lv = cur.slice();
    for (const i of sel) lv[i] = Math.max(lv[i], Math.min(model.builtLevel, maxL[i]));
    const now = reachOf(r, cur), after = reachOf(r, lv);
    return {
      touched: touched.map(([i, s]) => ({ id: nodes[i].id, sev: s })), nice: r.nice, reachNow: now, reachAfter: after,
      gain: r.nice * (after - now), clearsAll: isClear(r, lv) && !isClear(r, cur),
      remaining: r.needs.filter(([i, s]) => s === 'R' && lv[i] < model.builtLevel).map(([i]) => nodes[i].id), outside: r.outside,
    };
  }

  return {
    nodes, idx, quests, roles, cur, maxL, mult, cred, lens: lensKey, ctx, model, unverified,
    outsideRoles: roles.filter((r) => r.outside.length).length,
    reach: () => value(cur) / totalNice, clear: () => roles.filter((r) => isClear(r, cur)).length,
    value, effort, table, plan, sensitivity, stats, classes, payoff, reachOf, isClear,
  };
}

// Roles without posting text (added by hand): fall back to the analyzer's own gap list, as required.
function fromGaps(job, nodes) {
  const out = {};
  for (const k of job.gaps || []) { const n = nodes.find((x) => x.cfgKey === k); if (n) out[n.id] = 'R'; }
  return out;
}

// Wilson 95% interval for a share k/n (the sample here is one run, so the range matters).
export function wilson(k, n, z = 1.96) {
  if (!n) return [0, 0];
  const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}

// ---------- checking what the page or another device sends ----------
const DATE = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+Z?)?$/;
const ID = /^[a-z0-9][a-z0-9-]{0,60}$/;
const str = (v, max) => typeof v === 'string' && v.length <= max;
export function validateGrow(doc) {
  const errors = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, errors: ['progress must be an object'] };
  const v = { ...emptyGrow(), ...doc, prefs: { ...emptyGrow().prefs, ...(doc.prefs || {}) } };
  const doneKeys = Object.keys(v.done || {});
  if (doneKeys.length > 3000) errors.push('too many finished steps');
  for (const k of doneKeys) if (!str(k, 120) || !(v.done[k] === true || (str(v.done[k], 40) && DATE.test(v.done[k])))) { errors.push(`step ${k.slice(0, 40)}: bad date`); break; }
  for (const key of ['plans', 'notes']) {
    const m = v[key] || {};
    if (typeof m !== 'object' || Array.isArray(m) || Object.keys(m).length > 200) errors.push(`${key}: too many`);
    else for (const [k, t] of Object.entries(m)) if (!str(k, 80) || !str(t, 600)) { errors.push(`${key}: too long`); break; }
  }
  if (!Array.isArray(v.custom) || v.custom.length > 30) errors.push('at most 30 skills of your own');
  else for (const c of v.custom) {
    if (!c || !ID.test(c.id || '') || !c.id.startsWith('c-')) { errors.push('own skill: bad id'); break; }
    if (!str(c.name, 60) || !c.name.trim()) errors.push(`${c.id}: needs a name`);
    if (!Array.isArray(c.words) || !c.words.length || c.words.length > 12 || c.words.some((w) => !str(w, 40) || !String(w).trim())) errors.push(`${c.id}: 1 to 12 words to look for`);
    if (c.profile && !PROFILES[c.profile]) errors.push(`${c.id}: unknown kind`);
    if (!Array.isArray(c.levels) || !c.levels.length || c.levels.length > 3) errors.push(`${c.id}: 1 to 3 levels`);
    else for (const l of c.levels) {
      if (!Array.isArray(l.quests) || l.quests.length > 8) { errors.push(`${c.id}: at most 8 steps a level`); break; }
      for (const q of l.quests) {
        if (!str(q.title, 140) || !q.title.trim()) errors.push(`${c.id}: a step needs a title`);
        if (q.url && (!str(q.url, 300) || !/^https?:\/\//.test(q.url))) errors.push(`${c.id}: links must start with http`);
        if (!(Number(q.hours) >= 0 && Number(q.hours) <= 500)) errors.push(`${c.id}: hours 0 to 500`);
        if (q.cost != null && !(Number(q.cost) >= 0 && Number(q.cost) <= 5000)) errors.push(`${c.id}: cost 0 to 5000`);
      }
    }
  }
  if (!MODEL.lenses[v.prefs.lens]) errors.push('unknown lens');
  if (!(Number(v.prefs.hoursPerWeek) >= 1 && Number(v.prefs.hoursPerWeek) <= 60)) errors.push('hours a week: 1 to 60');
  if (typeof v.prefs.freeOnly !== 'boolean') errors.push('free only: yes or no');
  return { ok: !errors.length, errors, value: v };
}

// The slim settings the Grow page needs (both doors send the same shape).
export const growSettings = (cfg) => ({
  skills: (cfg.skills || []).map((s) => ({ key: s.key, has: s.has, pattern: s.pattern })),
  titleGroups: (cfg.titleGroups || []).map((g) => ({ name: g.name, points: g.points, disabled: !!g.disabled })),
  juniorBonus: cfg.juniorBonus || 0, locationPoints: cfg.locationPoints || {}, payZeroScoreAnnual: cfg.payZeroScoreAnnual,
});
