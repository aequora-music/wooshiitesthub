// Pure parts of the report (no node: imports), shared by Node and the browser build:
// pay and age text, location labels, and the job record the app shows.

export function payText(p) {
  if (!p) return '';
  const k = (v) => (v >= 1000 ? `$${Math.round(v / 1000)}k` : `$${Math.round(v * 100) / 100}`);
  const range = p.min && p.max && p.min !== p.max ? `${k(p.min)}–${k(p.max)}` : k(p.max || p.min);
  const per = p.period === 'hour' ? '/h' : p.period === 'month' ? '/mo' : '/yr';
  const ann = p.period !== 'year' ? ` (≈${k(p.annualMax)}/yr)` : '';
  return `${range}${per}${ann}${p.predicted ? ' (Adzuna estimate)' : ''}`;
}

export function ageText(h) {
  if (h < 1) return 'under 1 h';
  if (h < 48) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} d`;
}

export const LOC_LABEL = { la: 'LA', 'la-remote': 'LA / remote', sd: 'San Diego', oc: 'Orange County', 'remote-us': 'Remote (US)', 'remote-unclear': 'Remote (US unclear)' };

// The card fields the report shows; the app's data file adds the full posting on top.
export function cardData(j) {
  return {
    id: j.id, tier: j.tier, score: j.score.total, parts: j.score.parts, title: j.title, company: j.company, industry: j.industry,
    loc: j.a.loc, locLabel: LOC_LABEL[j.a.loc] || '', locText: j.locText, workplace: j.workplace, pay: j.payText, payMax: j.pay?.annualMax || 0,
    age: j.a.ageHours, ageText: ageText(j.a.ageHours), ageBasis: j.a.ageBasis, years: j.a.years, matched: j.a.skills.matched, adjacent: j.a.skills.adjacent,
    gaps: j.a.skills.gaps, tags: j.a.tags, url: j.url, apply: j.applyUrl, prep: j.prepHref || '', status: j.status || 'new', isNew: !!j.isNew, source: j.source,
    evidence: j.a.evidence || 'full', unchecked: j.a.unchecked || [], textFrom: j.a.textFrom || null,
    ...hireFields(j),
  };
}

// Hire model (Dec 2): Chance and Worth with every factor line ({ side, key, label, x, gap?, sev?, tree? }), what the
// posting asks vs what she has (shown, never scored), each gap's class and the title family. Points runs: scoreModel only.
function hireFields(j) {
  const s = j.score || {};
  // Fit model (Dec 3): the score is the fit (null when it can't be measured); factors hold the fit items
  // ({ side: 'fit', key, label, req, w, met }) and the pay / place facts ({ side: 'worth' }) Grow reads.
  // fitEstimated (Dec 4): a snippet role's fit estimated from Adzuna's search; fitProbe says what the search found.
  if (s.model === 'fit') {
    return {
      scoreModel: 'fit', fit: s.total, fitMet: s.met, fitOf: s.of, fitGate: s.gate || [], fitThin: !!s.thin, fitNote: s.note || '', payMid: s.payMid ?? null,
      ...(s.estimated ? { fitEstimated: true, fitFrom: s.from || 'adzuna-search', fitProbe: s.probe || null } : {}),
      factors: s.factors || [], coverage: j.a.coverage || null, gapSev: j.a.gapSev || {}, family: j.a.family || null, gateNote: j.a.gateNote || null,
    };
  }
  if (s.model !== 'hire') return { scoreModel: 'points' };
  return {
    scoreModel: 'hire', chance: s.chance, worth: s.worth, chanceAtMost: !!s.chanceAtMost, factors: s.factors || [],
    coverage: j.a.coverage || null, gapSev: j.a.gapSev || {}, family: j.a.family || null, gateNote: j.a.gateNote || null,
  };
}

// One role as the app stores it (reports/<run>/app-data.json, and Firestore runs/{stamp}/jobs/{id}):
// the card fields plus the full posting text.
export const appJob = (j) => ({
  ...cardData(j), key: j.key, firstThisRun: !!j.firstThisRun, prepPath: j.prepPath || '', text: j.text || '', postedAt: j.postedAt || null, firstSeen: j.firstSeen || null,
  locations: j.locations, employment: j.employment, payMin: j.pay?.annualMin || 0, companySlug: j.companySlug, alsoListed: j.alsoListed || [],
  yearsPreferred: j.a.yearsPreferred, snippet: !!j.a.snippet, reqFound: !!j.a.reqFound, phd: j.a.phd || null, masters: !!j.a.masters, modeling: j.a.modeling || 0,
  ...(j.foundBy ? { foundBy: j.foundBy } : {}),
});
