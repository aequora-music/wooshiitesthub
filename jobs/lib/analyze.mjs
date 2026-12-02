// Filter and score. Every drop keeps its reasons; every point keeps its source.
import { makeLocator } from './location.mjs';

const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const N = String.raw`(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)`;
const YEARS_RE = new RegExp(String.raw`\b${N}\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*${N}\s*)?\+?\s*(?:years?|yrs?)(?:'|’)?`, 'gi');
const PREF_RE = /\b(prefer\w*|nice[- ]to[- ]have|bonus|ideal\w*|a plus|desired|desirable|advantage)\b/i;
const toN = (s) => (s == null ? null : WORDNUM[s.toLowerCase()] ?? Number(s));

export function sentences(text) {
  return String(text || '').split(/(?<=[.;!?])\s+|\n+|•/).map((s) => s.trim()).filter(Boolean);
}

// Required years: within a sentence take the smallest (alternatives like "2-4 years" or
// "BA + 5 or MA + 3"); across sentences take the largest (separate requirements).
// A years phrase is "preferred" when it sits under a Preferred / Nice-to-have heading, or the
// preference word comes before it or within 40 characters after it ("5+ years preferred"),
// not when it qualifies something later in the sentence ("5+ years in a data role, preferably in SaaS").
export function parseYears(text) {
  const req = [], pref = [];
  let prefSection = false;
  for (const line of String(text || '').split('\n')) {
    const l = line.trim();
    if (l.length <= 70 && !/\d\s*\+?\s*(years|yrs)/i.test(l)) {
      if (PREF_RE.test(l)) prefSection = true;
      else if (/requirement|qualification|must|minimum|basic|what you|you have|you bring|about you|who you are/i.test(l)) prefSection = false;
    }
    for (const s of sentences(l)) {
      const r = [], p = [];
      for (const m of s.matchAll(YEARS_RE)) {
        const end = m.index + m[0].length;
        const after = s.slice(end, end + 90);
        const before = s.slice(Math.max(0, m.index - 60), m.index);
        if (!/experience|exp\b|working|work in|in (a|an|the)? ?(data|analytics|analyst|business|role|similar|related|bi\b|sql|tableau|python|professional|industry|production)/i.test(after) && !/experience/i.test(before)) continue;
        if (/\b(ago|old|service|tenure|anniversary|history|founded)\b/i.test(after.slice(0, 25))) continue;
        const lo = toN(m[1]);
        if (lo == null || lo > 15) continue;
        const isPref = prefSection || PREF_RE.test(s.slice(0, m.index)) || PREF_RE.test(s.slice(end, end + 40));
        (isPref ? p : r).push(lo);
      }
      if (r.length) req.push(Math.min(...r));
      if (p.length) pref.push(Math.min(...p));
    }
  }
  return { min: req.length ? Math.max(...req) : null, preferred: pref.length ? Math.max(...pref) : null };
}

// Master's degree required (not "or Bachelor's", not preferred, not "MS Excel").
const MASTERS = /\bmaster'?s\b|\bm\.s\.|\bmba\b|\bms\b(?=\s+(degree|in)\b)/i;
export function parseMasters(text) {
  let prefSection = false;
  for (const line of String(text || '').split('\n')) {
    const l = line.trim();
    if (l.length <= 70 && !MASTERS.test(l)) {
      if (PREF_RE.test(l)) prefSection = true;
      else if (/requirement|qualification|must|minimum|basic|what you|you have|about you/i.test(l)) prefSection = false;
    }
    for (const s of sentences(l)) {
      if (!MASTERS.test(s) || prefSection || PREF_RE.test(s)) continue;
      if (/\b(bachelor'?s?|b\.?s\.?|b\.?a\.?|undergraduate|equivalent)\b/i.test(s)) continue;
      return true;
    }
  }
  return false;
}

export function parsePhD(text) {
  let out = null;
  for (const s of sentences(text)) {
    if (!/\bph\.?\s?d\b|doctorate|doctoral/i.test(s)) continue;
    if (PREF_RE.test(s)) { out ??= 'preferred'; continue; }
    if (/\b(master'?s?|m\.?s\.?|ms|mba|bachelor'?s?|b\.?s\.?|b\.?a\.?|equivalent)\b/i.test(s) && /\b(or|and\/or)\b/i.test(s)) { out ??= 'preferred'; continue; }
    return 'required';
  }
  return out;
}

const REQ_HEAD = /^(#+\s*)?(requirements|qualifications|minimum qualifications|basic qualifications|preferred qualifications|what you('| wi)?ll (bring|need)|what you bring|what we('re| are) looking for|who you are|you have|you might be|about you|skills( and experience)?|must[- ]haves?|nice[- ]to[- ]haves?|experience|your background|you bring|you('ll)? have)\b/i;
const END_HEAD = /^(#+\s*)?(benefits|perks|compensation|pay (range|transparency)|salary|base pay|the (base|annual|hiring)|about (us|the company|[A-Z])|equal (employment|opportunity)|what we offer|why (join|work)|our (benefits|commitment)|we offer|life at)\b/i;

// Requirement section text if found (else the whole text).
export function requirementsText(text) {
  const lines = String(text || '').split('\n');
  let start = -1;
  for (let i = 0; i < lines.length; i++) if (REQ_HEAD.test(lines[i].trim()) && lines[i].trim().length < 90) { start = i; break; }
  if (start < 0) return { text: String(text || ''), found: false };
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (END_HEAD.test(lines[i].trim()) && lines[i].trim().length < 90) { end = i; break; }
  return { text: lines.slice(start, end).join('\n'), found: true };
}

// Points each reach costs when settings don't say (settings saved before Dec 2 lack these keys).
export const REACH = { senior: 4, yearsFive: 4, phdPreferred: 4, mastersRequired: 8, modelingScience: 8, clearance: 10 };
// Reaches adding up to this many points put a role in the Stretch section (tiers.stretchReachMin).
export const REACH_STRETCH_MIN = 8;

export function makeAnalyzer(cfg) {
  const re = (p, f = 'i') => new RegExp(p, f);
  // Switched-off title groups and title-out reasons (disabled: true) are skipped.
  const groups = cfg.titleGroups.filter((g) => !g.disabled).map((g) => ({ ...g, re: re(g.pattern) }));
  const outs = cfg.titleOut.filter((o) => !o.disabled).map((o) => ({ ...o, re: re(o.pattern) }));
  const descOuts = (cfg.descriptionOut || []).map((o) => ({ ...o, re: re(o.pattern) }));
  const skills = cfg.skills.map((s) => ({ ...s, re: re(s.pattern, s.caseSensitive ? '' : 'i') }));
  const senior = re(cfg.seniorPattern);
  const junior = re(cfg.juniorPattern);
  const staffing = re(cfg.staffingAgencies);
  const gig = re(cfg.gigPlatforms);
  const ghost = re(cfg.ghostPatterns);
  const phdRole = re(cfg.phdRolePattern);
  const ties = (cfg.pastTies || []).map((t) => ({ ...t, re: re(t.pattern) }));
  const prefInd = new Set((cfg.preferredIndustries || []).map((s) => s.toLowerCase()));
  const modelingTerms = (cfg.modelingTerms || []).map((p) => re(p));
  const clearance = cfg.clearancePattern ? re(cfg.clearancePattern) : null;
  const loc = makeLocator(cfg.places);
  // Years limits (defaults match the original hardcoded rules: drop 6+, stretch 4-5, senior titles up to 4).
  const Y = { dropFrom: 6, stretchFrom: 4, seniorMax: 4, ...(cfg.yearsLimits || {}) };
  const pen = (key) => cfg.penalties?.[key] ?? REACH[key] ?? 0;
  const AREA = { la: 'la', 'la-remote': 'la', sd: 'sd', oc: 'oc', 'remote-us': 'remote', 'remote-unclear': 'remote' };
  const AREA_OFF = { la: 'LA switched off', sd: 'San Diego switched off', oc: 'Orange County switched off', remote: 'remote switched off' };

  const titleGroup = (title) => groups.find((g) => g.re.test(title)) || null;

  function skillMatch(text, reqText) {
    const matched = [], adjacent = [], gaps = [];
    for (const s of skills) {
      if (s.has === true && s.re.test(text)) matched.push(s.key);
      else if (s.has === 'adjacent' && s.re.test(text)) adjacent.push(s.key);
      else if (s.has === false && s.re.test(reqText)) gaps.push(s.key);
    }
    return { matched, adjacent, gaps };
  }

  // Returns the analysis object; `drop` holds reasons (empty = kept).
  function analyze(job, now = Date.now()) {
    const title = job.title || '';
    const text = job.text || '';
    const both = `${title}\n${text}`;
    const drop = [], tags = [];
    const a = { drop, tags };

    if (gig.test(job.company)) drop.push('AI training gig platform');
    for (const o of outs) if (o.re.test(title)) drop.push(o.reason);
    a.group = titleGroup(title);
    if (!a.group) drop.push('title not a target');
    a.titleMatched = !!a.group && !drop.some((r) => r === 'AI training gig platform');

    if (job.employment === 'intern') drop.push('fellowship, internship or program');
    if (job.employment === 'part-time') drop.push('part-time or volunteer');
    if (job.employment === 'contract' || /\bcontract(or)?\b|\btemp(orary)?\b/i.test(title)) tags.push('contract');

    a.loc = loc.classify(job.locations || [], job.workplace, text);
    if (!a.loc) drop.push('outside LA, OC and remote-US');
    if (a.loc && cfg.areas && cfg.areas[AREA[a.loc]] === false) drop.push(AREA_OFF[AREA[a.loc]]);
    if (a.loc === 'remote-unclear') tags.push('remote, US eligibility unstated');

    const posted = job.postedAt ? Date.parse(job.postedAt) : null;
    const seen = job.firstSeen ? Date.parse(job.firstSeen) : now;
    a.ageBasis = posted ? 'posted' : 'first seen';
    a.ageHours = Math.max(0, (now - (posted ?? seen)) / 3.6e6);
    if (a.ageHours > cfg.maxAgeDays * 24) drop.push(`older than ${cfg.maxAgeDays} days`);

    const pay = job.pay;
    // Adzuna gives a 500-character snippet; rules that need the full posting soften for it.
    a.snippet = !!job.truncated && text.length < 1500;
    if (a.snippet) tags.push('snippet only: read the full posting');
    // How much of the posting the score rests on: 'snippet' = fit unverified (tier "check"), 'full' = the whole posting.
    a.evidence = a.snippet ? 'snippet' : 'full';
    a.textFrom = job.textFrom || null; // 'pasted' when she pasted the full posting for a snippet role
    if (pay?.annualMax && pay.annualMax < cfg.payFloorAnnual) {
      if (pay.predicted) tags.push(`estimated pay under $${Math.round(cfg.payFloorAnnual / 1000)}k`);
      else drop.push(`pay max under $${Math.round(cfg.payFloorAnnual / 1000)}k`);
    }
    if (tags.includes('contract') && cfg.contractRoles === 'drop') drop.push('contract role');
    if (tags.includes('contract') && pay?.period === 'hour' && pay.max < cfg.contractMinHourly) drop.push(`contract under $${cfg.contractMinHourly}/h`);

    // Reaches are graded (Alex, Dec 2: "senior" alone sank good matches). Each one costs its own points
    // (penalties.<key>, defaults in REACH); only a large total moves a role to the Stretch section.
    // The "stretch: …" tag texts stay as they were: the screens and Grow read them.
    a.reach = [];
    const reach = (tag, label, key) => { tags.push(tag); a.reach.push({ label, points: pen(key) }); };
    const yrs = parseYears(text);
    a.years = yrs.min;
    a.yearsPreferred = yrs.preferred;
    a.senior = senior.test(title);
    if (yrs.min != null && yrs.min >= Y.dropFrom) drop.push(`asks ${yrs.min}+ years`);
    else {
      if (a.senior) {
        if (yrs.min == null && cfg.seniorUnknownYears === 'drop' && !a.snippet) drop.push('senior or lead title, years not stated');
        else if (yrs.min != null && yrs.min > Y.seniorMax) drop.push(`senior or lead title asking ${yrs.min}+ years`);
        else reach(yrs.min == null ? 'stretch: senior or lead title, years unknown' : 'stretch: senior or lead title', 'senior or lead title', 'senior');
      }
      if (yrs.min != null && yrs.min >= Y.stretchFrom) {
        // 4 years: the years points already drop from +10 to +2. 5 years: a reach of its own on top.
        if (yrs.min > Y.stretchFrom) reach(`stretch: asks ${yrs.min}+ years`, `asks ${yrs.min}+ years`, 'yearsFive');
        else tags.push(`stretch: asks ${yrs.min}+ years`);
      }
    }

    a.phd = parsePhD(text);
    if (a.phd === 'required' && phdRole.test(title)) drop.push('PhD required');
    if (a.phd === 'preferred' && phdRole.test(title)) reach('stretch: PhD preferred', 'PhD preferred', 'phdPreferred');
    a.masters = parseMasters(text);
    if (a.masters) reach("stretch: master's required", "master's required", 'mastersRequired');

    const req = requirementsText(text);
    a.reqFound = req.found;
    a.skills = skillMatch(both, `${title}\n${req.text}`);
    // Modeling-heavy: several distinct ML / experimentation methods in the requirements.
    a.modeling = modelingTerms.filter((m) => m.test(req.found ? req.text : text)).length;
    a.modelingHeavy = a.modeling >= cfg.modelingHeavyMin;
    a.modelingScience = a.modelingHeavy && phdRole.test(title);
    if (a.modelingScience) reach('stretch: modeling-heavy science role', 'modeling-heavy science role', 'modelingScience');
    else if (a.modelingHeavy) tags.push('modeling-heavy');
    a.noCoreTool = !a.snippet && !a.skills.matched.some((k) => ['SQL', 'Tableau', 'Power BI', 'BigQuery', 'Python', 'R'].includes(k));
    if (a.noCoreTool) tags.push('no SQL, BI tool or Python named');
    if (a.group?.needsBI) {
      const m = new Set(a.skills.matched);
      const bi = ['Tableau', 'Power BI', 'BigQuery', 'Python', 'dashboards'].some((k) => m.has(k)) || a.skills.gaps.includes('Looker / LookML');
      if (!(m.has('SQL') && bi)) {
        // A 500-character snippet can't show the tools; keep analytics-titled ones and say so.
        if (a.snippet && /analytic|insight|data|reporting|intelligence/i.test(title)) tags.push('check: SQL and BI not confirmed');
        else drop.push('business or ops analyst without SQL plus BI');
      }
    }
    if (clearance && clearance.test(both)) reach('stretch: security clearance required', 'security clearance required', 'clearance');
    for (const o of descOuts) if (o.re.test(text)) drop.push(o.reason);

    a.staffing = staffing.test(job.company) || /\b(on behalf of our client|our client is (seeking|looking)|our client,)\b/i.test(text);
    if (a.staffing) tags.push('staffing agency');
    a.ghost = ghost.test(both);
    if (a.ghost) tags.push('pipeline or evergreen wording');
    a.tie = ties.find((t) => t.re.test(`${job.company} ${text}`))?.name || null;
    if (a.tie) tags.push(`past tie: ${a.tie}`);
    if (job.repost) tags.push('repost');
    if (pay?.predicted) tags.push('pay is Adzuna estimate');
    if (!pay && (a.loc === 'la' || a.loc === 'la-remote' || a.loc === 'sd' || a.loc === 'oc')) tags.push('no pay range listed');

    a.reachPoints = a.reach.reduce((t, r) => t + r.points, 0);
    a.stretch = a.reach.length > 0 && a.reachPoints >= (cfg.tiers.stretchReachMin ?? REACH_STRETCH_MIN);
    a.score = score(job, a);
    // A snippet (Adzuna's first 500 characters, mostly "About us") can't show the requirements, so the
    // score rests on title, pay, place and freshness. Say which fit checks couldn't run.
    a.unchecked = a.snippet ? uncheckedOnSnippet(a) : [];
    if (a.snippet) a.score.parts.push({ label: `fit unverified: only ${text.length} characters of the posting, so ${a.unchecked.join(', ')} unknown`, points: 0 });
    return a;
  }

  function uncheckedOnSnippet(a) {
    const out = [];
    if (a.years == null) out.push('years asked');
    out.push('tools asked', 'skill gaps');
    if (!a.phd && !a.masters) out.push('degree asked');
    if (a.group?.needsBI) out.push('SQL plus a BI tool');
    return out;
  }

  function score(job, a) {
    const parts = [];
    const add = (label, points) => { if (points) parts.push({ label, points: Math.round(points * 10) / 10 }); };
    if (a.group) add(`title: ${a.group.name}`, a.group.points);
    if (junior.test(job.title || '')) add('title: entry or associate level', cfg.juniorBonus);

    const sw = Object.fromEntries(cfg.skills.map((s) => [s.key, s.weight]));
    let sp = a.skills.matched.reduce((t, k) => t + (sw[k] || 0), 0) + a.skills.adjacent.reduce((t, k) => t + (sw[k] || 0) / 2, 0);
    sp = Math.min(cfg.skillsPointsMax, sp);
    add(`skills: ${a.skills.matched.slice(0, 6).join(', ')}${a.skills.matched.length > 6 ? '…' : ''}`, sp);
    if (a.skills.gaps.length) add(`gaps: ${a.skills.gaps.join(', ')}`, -Math.min(cfg.gapPenaltyMax, a.skills.gaps.length * cfg.gapPenaltyEach));

    const p = job.pay;
    if (p?.annualMax) {
      const mid = p.annualMin ? (p.annualMin + p.annualMax) / 2 : p.annualMax;
      const f = Math.max(0, Math.min(1, (mid - cfg.payZeroScoreAnnual) / (cfg.payFullScoreAnnual - cfg.payZeroScoreAnnual)));
      add(`pay: midpoint $${Math.round(mid / 1000)}k${p.predicted ? ' (estimate)' : ''}`, f * cfg.payPointsMax * (p.predicted ? 0.5 : 1));
    }
    if (a.loc) add(`location: ${a.loc}`, cfg.locationPoints[a.loc] || 0);
    const fr = cfg.freshness.find((f) => a.ageHours <= f.maxHours);
    if (fr) add(`fresh: ${fr.label} (${a.ageBasis})`, fr.points);
    // "Not stated" earns points only when the whole posting was read; on a snippet the years are unseen.
    // A senior title that states no years likely wants more than she has: no points either way.
    if (a.years == null) { if (!a.snippet && !a.senior) add('years: not stated', cfg.yearsPoints.unknown); }
    else if (a.years < Y.stretchFrom) add(`years: asks ${a.years}+`, cfg.yearsPoints.le3);
    else if (a.years < Y.dropFrom) add(`years: asks ${a.years}+ (stretch)`, cfg.yearsPoints.stretch);

    const pen = cfg.penalties;
    for (const r of a.reach) add(`reach: ${r.label}`, -r.points);
    if (a.staffing) add('staffing agency', -pen.staffing);
    if (a.ghost) add('pipeline or evergreen wording', -pen.ghost);
    if (job.repost) add('repost of an older listing', -pen.repost);
    if (a.tags.includes('contract')) add('contract', -pen.contract);
    if (a.modelingHeavy && !a.modelingScience) add(`modeling-heavy (${a.modeling} methods asked)`, -pen.modelingHeavy);
    if (a.noCoreTool) add('no SQL, BI tool or Python named', -pen.noCoreTool);
    if (a.tags.some((t) => t.startsWith('estimated pay under'))) add('Adzuna pay estimate under the floor', -(pen.payEstimateUnderFloor || 0));
    if (a.tags.includes('no pay range listed')) add('no pay range (CA requires one)', -pen.noPayInCA);
    if (a.tie) add(`past tie: ${a.tie}`, cfg.bonuses.pastTie);
    if (job.industry && prefInd.has(String(job.industry).toLowerCase())) add(`preferred industry: ${job.industry}`, cfg.bonuses.preferredIndustry);

    const total = Math.round(parts.reduce((t, x) => t + x.points, 0));
    return { total, parts };
  }

  function tier(a, status) {
    const t = cfg.tiers;
    // Snippet roles are never "apply" or "strong": their fit is unverified until the full posting is read.
    if (a.snippet) return a.score.total >= (t.checkMinScore ?? t.stretchMinScore) ? 'check' : 'more';
    if (a.stretch) return a.score.total >= t.stretchMinScore ? 'stretch' : 'more';
    if (a.score.total >= t.applyTodayMinScore && a.ageHours <= t.applyTodayMaxAgeHours) return 'apply';
    if (a.score.total >= t.strongMinScore) return 'strong';
    return 'more';
  }

  return { analyze, tier, titleGroup, skillMatch, loc };
}
