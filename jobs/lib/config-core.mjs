// Pure parts of the settings code (no node: imports), shared by Node and the browser build:
// validation of search settings and the resume flags a save keeps.
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
export const ATS_NAMES = ['greenhouse', 'lever', 'ashby', 'smartrecruiters'];

// Returns { ok, errors: [{ path, message }], warnings: [{ path, message }] }. Errors block a save.
export function validateSearch(c) {
  const errors = [], warnings = [];
  const err = (path, message) => errors.push({ path, message });
  if (!isObj(c)) return { ok: false, errors: [{ path: '', message: 'settings must be an object' }], warnings };
  const num = (path, v, min, max) => {
    if (!isNum(v)) err(path, 'must be a number');
    else if (v < min || v > max) err(path, `must be between ${min} and ${max}`);
  };
  const rx = (path, p, flags = 'i') => {
    if (typeof p !== 'string' || !p.trim()) return err(path, 'must be a pattern (it is empty)');
    try { new RegExp(p, flags); } catch (e) { return err(path, `is not a valid pattern: ${e.message.replace(/^Invalid regular expression: /, '')}`); }
    // JSON "\b" is a backspace character, not a word boundary; a few shipped patterns have it.
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(p)) warnings.push({ path, message: 'contains a hidden control character (a "\\b" probably lost its backslash), so that part never matches' });
  };
  const strList = (path, v, { min = 0, max = 500, re, label = 'entry' } = {}) => {
    if (!Array.isArray(v)) return err(path, 'must be a list');
    if (v.length < min) err(path, `needs at least ${min} ${label}${min > 1 ? 's' : ''}`);
    v.forEach((s, i) => {
      if (typeof s !== 'string' || !s.trim() || s.length > 120) err(`${path}[${i}]`, 'must be short, non-empty text');
      else if (re && !re.test(s)) err(`${path}[${i}]`, `"${s}" is not in the right form`);
    });
    if (v.length > max) err(path, `has more than ${max} entries`);
  };
  // One place as text (settings before Dec 1, 2026) or a list of places.
  const places = (path, v) => {
    if (typeof v === 'string') { if (!v.trim()) err(path, 'needs a place'); return; }
    strList(path, v, { min: 1, max: 10, label: 'place' });
  };
  const numMap = (path, o, keys, min, max) => {
    if (!isObj(o)) return err(path, 'is missing');
    for (const k of keys) num(`${path}.${k}`, o[k], min, max);
  };

  num('payFloorAnnual', c.payFloorAnnual, 0, 1000000);
  num('payFullScoreAnnual', c.payFullScoreAnnual, 1, 1000000);
  num('payZeroScoreAnnual', c.payZeroScoreAnnual, 0, 1000000);
  if (isNum(c.payFullScoreAnnual) && isNum(c.payZeroScoreAnnual) && c.payFullScoreAnnual <= c.payZeroScoreAnnual) err('payFullScoreAnnual', 'must be above the zero-points pay');
  num('contractMinHourly', c.contractMinHourly, 0, 1000);
  if (c.contractRoles != null && !['keep', 'drop'].includes(c.contractRoles)) err('contractRoles', 'must be "keep" or "drop"');
  num('maxAgeDays', c.maxAgeDays, 1, 365);
  num('topN', c.topN, 0, 100);
  num('concurrency', c.concurrency, 1, 16);
  if (!['drop', 'keep'].includes(c.seniorUnknownYears)) err('seniorUnknownYears', 'must be "drop" or "keep"');
  if (c.yearsLimits != null) {
    numMap('yearsLimits', c.yearsLimits, ['dropFrom', 'stretchFrom', 'seniorMax'], 1, 20);
    if (isObj(c.yearsLimits) && c.yearsLimits.stretchFrom > c.yearsLimits.dropFrom) err('yearsLimits.stretchFrom', 'must not be above the drop limit');
  }
  if (c.areas != null) {
    if (!isObj(c.areas)) err('areas', 'is missing');
    else {
      for (const k of ['la', 'oc', 'remote']) if (typeof c.areas[k] !== 'boolean') err(`areas.${k}`, 'must be on or off');
      // San Diego came later (Dec 1, 2026); settings saved before then have no sd switch, which counts as on.
      if (c.areas.sd != null && typeof c.areas.sd !== 'boolean') err('areas.sd', 'must be on or off');
      if (!c.areas.la && !c.areas.oc && !c.areas.remote && c.areas.sd === false) err('areas', 'switch on at least one place');
    }
  }

  if (!Array.isArray(c.titleGroups) || !c.titleGroups.length) err('titleGroups', 'needs at least one title group');
  else {
    c.titleGroups.forEach((g, i) => {
      if (typeof g?.name !== 'string' || !g.name.trim()) err(`titleGroups[${i}].name`, 'needs a name');
      num(`titleGroups[${i}].points`, g?.points, -50, 100);
      rx(`titleGroups[${i}].pattern`, g?.pattern);
      if (g?.family != null && !['data', 'pm', 'adjacent'].includes(g.family)) err(`titleGroups[${i}].family`, 'must be data, pm or adjacent');
    });
    if (c.titleGroups.every((g) => g?.disabled)) err('titleGroups', 'switch on at least one title group');
  }
  for (const key of ['titleOut', 'descriptionOut']) {
    if (c[key] == null && key === 'descriptionOut') continue;
    if (!Array.isArray(c[key])) { err(key, 'must be a list'); continue; }
    c[key].forEach((o, i) => {
      if (typeof o?.reason !== 'string' || !o.reason.trim()) err(`${key}[${i}].reason`, 'needs a reason');
      rx(`${key}[${i}].pattern`, o?.pattern);
    });
  }
  for (const key of ['seniorPattern', 'juniorPattern', 'ghostPatterns', 'staffingAgencies', 'gigPlatforms', 'phdRolePattern']) rx(key, c[key]);
  if (c.clearancePattern != null) rx('clearancePattern', c.clearancePattern);
  num('juniorBonus', c.juniorBonus, -50, 50);

  if (!isObj(c.places)) err('places', 'is missing');
  else {
    for (const k of ['la', 'oc', 'ambiguous']) strList(`places.${k}`, c.places[k], { min: k === 'ambiguous' ? 0 : 1, label: 'place' });
    if (c.places.sd != null) strList('places.sd', c.places.sd, { min: 1, label: 'place' });
  }
  numMap('locationPoints', c.locationPoints, ['la', 'la-remote', 'oc', 'remote-us', 'remote-unclear'], -50, 100);
  if (isObj(c.locationPoints) && c.locationPoints.sd != null) num('locationPoints.sd', c.locationPoints.sd, -50, 100);
  if (isObj(c.places) && c.places.sd && isObj(c.locationPoints) && c.locationPoints.sd == null) err('locationPoints.sd', 'must be a number (San Diego places are set)');
  if (!Array.isArray(c.freshness) || !c.freshness.length) err('freshness', 'needs at least one step');
  else c.freshness.forEach((f, i) => {
    num(`freshness[${i}].maxHours`, f?.maxHours, 1, 10000);
    num(`freshness[${i}].points`, f?.points, -50, 100);
    if (i && isNum(f?.maxHours) && f.maxHours <= c.freshness[i - 1]?.maxHours) err(`freshness[${i}].maxHours`, 'must be longer than the step before');
  });
  numMap('yearsPoints', c.yearsPoints, ['le3', 'unknown', 'stretch'], -50, 100);
  for (const k of ['payPointsMax', 'skillsPointsMax', 'gapPenaltyEach', 'gapPenaltyMax']) num(k, c[k], 0, 100);
  num('modelingHeavyMin', c.modelingHeavyMin, 1, 20);
  if (!Array.isArray(c.modelingTerms)) err('modelingTerms', 'must be a list');
  else c.modelingTerms.forEach((p, i) => rx(`modelingTerms[${i}]`, p));
  if (!isObj(c.penalties)) err('penalties', 'is missing');
  else for (const [k, v] of Object.entries(c.penalties)) num(`penalties.${k}`, v, 0, 100);
  if (!isObj(c.bonuses)) err('bonuses', 'is missing');
  else for (const [k, v] of Object.entries(c.bonuses)) num(`bonuses.${k}`, v, 0, 100);
  strList('industries', c.industries, { min: 1, label: 'industry' });
  // Project roles in a trade she has no background in (Dec 27, 2026). Optional.
  if (c.pmOut != null) {
    if (!Array.isArray(c.pmOut)) err('pmOut', 'must be a list');
    else c.pmOut.forEach((o, i) => { if (typeof o?.reason !== 'string' || !o.reason.trim()) err(`pmOut[${i}].reason`, 'needs a reason'); rx(`pmOut[${i}].title`, o?.title); rx(`pmOut[${i}].text`, o?.text); if (o?.min != null) num(`pmOut[${i}].min`, o.min, 1, 20); });
  }
  strList('preferredIndustries', c.preferredIndustries || []);
  if (!Array.isArray(c.pastTies)) err('pastTies', 'must be a list');
  else c.pastTies.forEach((t, i) => rx(`pastTies[${i}].pattern`, t?.pattern));

  if (!Array.isArray(c.skills) || !c.skills.length) err('skills', 'needs at least one skill');
  else c.skills.forEach((s, i) => {
    if (typeof s?.key !== 'string' || !s.key.trim()) err(`skills[${i}].key`, 'needs a name');
    rx(`skills[${i}].pattern`, s?.pattern, s?.caseSensitive ? '' : 'i');
    num(`skills[${i}].weight`, s?.weight, 0, 20);
    if (![true, false, 'adjacent'].includes(s?.has)) err(`skills[${i}].has`, 'must be true, false or "adjacent"');
    if (s?.track != null && !['pm', 'data'].includes(s.track)) err(`skills[${i}].track`, 'must be pm or data, or left out');
  });

  numMap('tiers', c.tiers, ['applyTodayMinScore', 'applyTodayMaxAgeHours', 'strongMinScore', 'stretchMinScore'], 0, 10000);
  // Added Dec 2 (snippet roles, graded reaches); optional, so settings saved before then stay valid.
  for (const k of ['checkMinScore', 'stretchReachMin']) if (isObj(c.tiers) && c.tiers[k] != null) num(`tiers.${k}`, c.tiers[k], 0, 10000);
  if (isObj(c.tiers) && c.tiers.strongMinScore > c.tiers.applyTodayMinScore) err('tiers.strongMinScore', 'must not be above the "apply today" score');

  // The hire model (Dec 2, 2026). Every key is optional: settings saved before then have no `hire` block and
  // no `scoreModel`, and the code defaults (lib/analyze.mjs HIRE) fill in.
  if (c.scoreModel != null && !['fit', 'hire', 'points'].includes(c.scoreModel)) err('scoreModel', 'must be "fit", "hire" or "points"');
  // The fit model (Dec 3, 2026): every key optional; lib/analyze.mjs FIT fills in.
  if (c.fit != null) {
    const ft = c.fit;
    if (!isObj(ft)) err('fit', 'must be a settings block');
    else {
      if (ft.herYears != null) num('fit.herYears', ft.herYears, 0, 40);
      if (ft.pm != null) { if (!isObj(ft.pm)) err('fit.pm', 'must be a settings block'); else { if (ft.pm.herYears != null) num('fit.pm.herYears', ft.pm.herYears, 0, 40); if (ft.pm.minItems != null) num('fit.pm.minItems', ft.pm.minItems, 0, 20); } }
      if (ft.trackOrder != null) { if (!isObj(ft.trackOrder)) err('fit.trackOrder', 'must be a settings block'); else for (const [k, v] of Object.entries(ft.trackOrder)) num(`fit.trackOrder.${k}`, v, 0, 9); }
      if (ft.seniorAssumedYears != null) num('fit.seniorAssumedYears', ft.seniorAssumedYears, 1, 40);
      for (const k of ['best', 'good', 'qualified']) if (ft[k] != null) num(`fit.${k}`, ft[k], 0, 100);
      if (ft.best != null && ft.good != null && ft.good > ft.best) err('fit.good', 'must not be above "best"');
      if (ft.reachPayMin != null) num('fit.reachPayMin', ft.reachPayMin, 0, 10000000);
      if (ft.minSkillItems != null) num('fit.minSkillItems', ft.minSkillItems, 0, 50);
      if (ft.payStep != null) num('fit.payStep', ft.payStep, 0, 1000000);
      if (ft.applyTodayDays != null) num('fit.applyTodayDays', ft.applyTodayDays, 0, 60);
      if (ft.weight != null) {
        if (!isObj(ft.weight)) err('fit.weight', 'must be a settings block');
        else for (const k of ['required', 'preferred']) if (ft.weight[k] != null) num(`fit.weight.${k}`, ft.weight[k], 0, 10);
      }
      for (const k of ['credentials', 'notItems']) if (ft[k] != null && !Array.isArray(ft[k])) err(`fit.${k}`, 'must be a list');
    }
  }
  for (const key of ['titleGroups', 'titleOut', 'skills']) if (Array.isArray(c[key])) c[key].forEach((x, i) => { if (x?.model != null && !['hire', 'points'].includes(x.model)) err(`${key}[${i}].model`, 'must be "hire" or "points"'); });
  if (c.hire != null) {
    const h = c.hire;
    if (!isObj(h)) err('hire', 'must be a settings block');
    else {
      const fac = (path, v) => num(path, v, 0, 2);
      for (const k of ['senior', 'lead', 'manager', 'clearance', 'remote', 'staffing', 'ghost', 'repost', 'noCoreTool', 'noPayInCA', 'contract', 'yearsPreferredOver']) if (h[k] != null) fac(`hire.${k}`, h[k]);
      if (h.herYears != null) num('hire.herYears', h.herYears, 0, 40);
      for (const k of ['gap', 'masters', 'phd', 'titleFactor', 'place']) {
        if (h[k] == null) continue;
        if (!isObj(h[k])) err(`hire.${k}`, 'must be a settings block');
        else for (const [kk, v] of Object.entries(h[k])) fac(`hire.${k}.${kk}`, v);
      }
      if (h.yearsOver != null) { if (!Array.isArray(h.yearsOver) || !h.yearsOver.length) err('hire.yearsOver', 'must be a list of factors'); else h.yearsOver.forEach((v, i) => fac(`hire.yearsOver[${i}]`, v)); }
      if (h.freshness != null) {
        if (!Array.isArray(h.freshness) || !h.freshness.length) err('hire.freshness', 'needs at least one step');
        else h.freshness.forEach((f, i) => {
          num(`hire.freshness[${i}].maxHours`, f?.maxHours, 1, 10000);
          fac(`hire.freshness[${i}].x`, f?.x);
          if (i && isNum(f?.maxHours) && f.maxHours <= h.freshness[i - 1]?.maxHours) err(`hire.freshness[${i}].maxHours`, 'must be longer than the step before');
        });
      }
      if (h.pay != null) {
        if (!isObj(h.pay)) err('hire.pay', 'must be a settings block');
        else {
          for (const k of ['zero', 'full']) if (h.pay[k] != null) num(`hire.pay.${k}`, h.pay[k], 0, 1000000);
          for (const k of ['min', 'unknown']) if (h.pay[k] != null) fac(`hire.pay.${k}`, h.pay[k]);
          if (isNum(h.pay.zero) && isNum(h.pay.full) && h.pay.full <= h.pay.zero) err('hire.pay.full', 'must be above the zero-worth pay');
        }
      }
      for (const k of ['applyMinScore', 'strongMinScore', 'checkMinScore', 'stretchChanceBelow', 'stretchWorthMin']) if (h[k] != null) num(`hire.${k}`, h[k], 0, 100);
      if (isNum(h.strongMinScore) && isNum(h.applyMinScore) && h.strongMinScore > h.applyMinScore) err('hire.strongMinScore', 'must not be above the "apply today" score');
      for (const k of ['gateMinSkills', 'gateMinWithout']) if (h[k] != null) num(`hire.${k}`, h[k], 1, 10);
      if (h.gateRequire != null && h.gateRequire !== '' && typeof h.gateRequire !== 'string') err('hire.gateRequire', 'must be a skill name or empty');
      for (const k of ['leadPattern', 'managerPattern', 'analyticsTitle']) if (h[k] != null) rx(`hire.${k}`, h[k]);
      if (h.gateSkills != null) {
        if (!Array.isArray(h.gateSkills) || !h.gateSkills.length) err('hire.gateSkills', 'needs at least one skill');
        else h.gateSkills.forEach((s, i) => { if (typeof s?.key !== 'string' || !s.key.trim()) err(`hire.gateSkills[${i}].key`, 'needs a name'); rx(`hire.gateSkills[${i}].pattern`, s?.pattern, s?.caseSensitive ? '' : 'i'); });
      }
    }
  }

  if (!isObj(c.adzuna)) err('adzuna', 'is missing');
  else {
    strList('adzuna.what', c.adzuna.what, { min: 1, max: 40, label: 'search term' });
    if (Array.isArray(c.adzuna.what) && c.adzuna.what.length > 25) warnings.push({ path: 'adzuna.what', message: `${c.adzuna.what.length} terms use ${c.adzuna.what.length}+ Adzuna calls a run (the plan allows 500 a day)` });
    places('adzuna.where', c.adzuna.where);
    num('adzuna.distanceKm', c.adzuna.distanceKm, 1, 200);
    num('adzuna.pages', c.adzuna.pages, 1, 5);
    num('adzuna.resultsPerPage', c.adzuna.resultsPerPage, 1, 50);
    if (!['title_only', 'what', 'what_phrase', 'what_and', 'what_or'].includes(c.adzuna.param)) err('adzuna.param', 'must be title_only, what, what_phrase, what_and or what_or');
    // Full-text skills searches (hire model; added Dec 2, 2026). Optional.
    if (c.adzuna.fullText != null) {
      if (!isObj(c.adzuna.fullText)) err('adzuna.fullText', 'must be a settings block');
      else {
        strList('adzuna.fullText.what', c.adzuna.fullText.what, { max: 10, label: 'search term' });
        if (c.adzuna.fullText.pages != null) num('adzuna.fullText.pages', c.adzuna.fullText.pages, 1, 5);
      }
    }
    // Skills searches by title word (Dec 4, 2026; DECISIONS #24). Optional.
    const ss = c.adzuna.skillSearch;
    if (ss != null) {
      if (!isObj(ss)) err('adzuna.skillSearch', 'must be a settings block');
      else {
        if (ss.enabled != null && typeof ss.enabled !== 'boolean') err('adzuna.skillSearch.enabled', 'must be true or false');
        strList('adzuna.skillSearch.titles', ss.titles, { max: 20, label: 'title word' });
        if (typeof ss.skillsAny !== 'string' || !ss.skillsAny.trim()) err('adzuna.skillSearch.skillsAny', 'must be the skill words, separated by spaces');
        if (ss.pages != null) num('adzuna.skillSearch.pages', ss.pages, 1, 10);
      }
    }
    // Workday employer sites (Dec 4, 2026; DECISIONS #26). Optional; employers live in config/workday.json.
    const wd = c.workday;
    if (wd != null) {
      if (!isObj(wd)) err('workday', 'must be a settings block');
      else {
        for (const k of ['enabled', 'remote']) if (wd[k] != null && typeof wd[k] !== 'boolean') err(`workday.${k}`, 'must be true or false');
        if (wd.terms != null) strList('workday.terms', wd.terms, { min: 1, max: 10, label: 'search word' });
        if (wd.pages != null) num('workday.pages', wd.pages, 1, 5);
        if (wd.paceMs != null) num('workday.paceMs', wd.paceMs, 1000, 10000);
        if (wd.maxDetails != null) num('workday.maxDetails', wd.maxDetails, 1, 100);
        if (wd.cooldownHours != null) num('workday.cooldownHours', wd.cooldownHours, 0, 168);
      }
    }
    // The search probe for snippet roles (Dec 4, 2026; lib/adzuna-probe-core.mjs PROBE fills in). Optional.
    const pr = c.adzuna.probe;
    if (pr != null) {
      if (!isObj(pr)) err('adzuna.probe', 'must be a settings block');
      else {
        for (const k of ['enabled', 'placeInSections', 'dropOnYears']) if (pr[k] != null && typeof pr[k] !== 'boolean') err(`adzuna.probe.${k}`, 'must be true or false');
        if (pr.perRunCap != null) num('adzuna.probe.perRunCap', pr.perRunCap, 0, 2000);
        if (pr.dailyCap != null) num('adzuna.probe.dailyCap', pr.dailyCap, 0, 5000);
        if (pr.roleReserve != null) num('adzuna.probe.roleReserve', pr.roleReserve, 1, 200);
        if (pr.distanceKm != null) num('adzuna.probe.distanceKm', pr.distanceKm, 1, 200);
        if (pr.maxDaysOld != null) num('adzuna.probe.maxDaysOld', pr.maxDaysOld, 1, 60);
        if (pr.maxDaysOldCap != null) num('adzuna.probe.maxDaysOldCap', pr.maxDaysOldCap, 1, 60);
        if (pr.basePages != null) num('adzuna.probe.basePages', pr.basePages, 1, 5);
        if (pr.years != null && (!Array.isArray(pr.years) || pr.years.some((n) => !Number.isInteger(n) || n < 1 || n > 20))) err('adzuna.probe.years', 'must be a list of whole numbers from 1 to 20');
        if (pr.weight != null) {
          if (!isObj(pr.weight)) err('adzuna.probe.weight', 'must be a settings block');
          else for (const k of ['found', 'masters']) if (pr.weight[k] != null) num(`adzuna.probe.weight.${k}`, pr.weight[k], 0, 10);
        }
        if (pr.terms != null) {
          if (!isObj(pr.terms)) err('adzuna.probe.terms', 'must be a settings block');
          else for (const [k, t] of Object.entries(pr.terms)) {
            if (t === false) continue;
            if (!isObj(t)) { err(`adzuna.probe.terms.${k}`, 'must be { words, phrases } or false'); continue; }
            if (t.words != null) strList(`adzuna.probe.terms.${k}.words`, t.words, { max: 20, re: /^[^s]{1,40}$/, label: 'search word (one word, no spaces)' });
            if (t.phrases != null && (!Array.isArray(t.phrases) || t.phrases.some((x) => !(typeof x === 'string' || (Array.isArray(x) && typeof x[0] === 'string'))))) err(`adzuna.probe.terms.${k}.phrases`, 'must be a list of phrases, or [phrase, screen word] pairs');
            if (t.single != null && (typeof t.single !== 'string' || !t.single.trim())) err(`adzuna.probe.terms.${k}.single`, 'must be a phrase');
          }
        }
        if ((pr.perRunCap ?? 250) > (pr.dailyCap ?? 300)) warnings.push({ path: 'adzuna.probe.perRunCap', message: 'is above the daily cap, so the daily cap decides' });
      }
    }
  }
  if (!isObj(c.usajobs)) err('usajobs', 'is missing');
  else {
    strList('usajobs.jobCategoryCodes', c.usajobs.jobCategoryCodes, { re: /^\d{4}$/, label: 'series' });
    num('usajobs.radiusMiles', c.usajobs.radiusMiles, 1, 200);
    places('usajobs.location', c.usajobs.location);
  }
  // Himalayas (remote jobs, keyless; added Dec 1, 2026). Optional: settings saved before then have none.
  if (c.himalayas != null) {
    if (!isObj(c.himalayas)) err('himalayas', 'must be a settings block');
    else {
      strList('himalayas.what', c.himalayas.what, { min: 1, max: 20, label: 'search term' });
      num('himalayas.pages', c.himalayas.pages, 1, 5);
    }
  }
  if (!Array.isArray(c.manualSearches)) err('manualSearches', 'must be a list');
  else c.manualSearches.forEach((m, i) => { if (!/^https:\/\//.test(m?.url || '')) err(`manualSearches[${i}].url`, 'must start with https://'); });
  return { ok: !errors.length, errors, warnings };
}

// The "she has it" flags follow her resume, so a save keeps the flags already on file for known skills.
export function keepResumeFlags(next, current) {
  const has = new Map((current?.skills || []).map((s) => [s.key, s.has]));
  for (const s of next.skills || []) if (has.has(s.key)) s.has = has.get(s.key);
  return next;
}

