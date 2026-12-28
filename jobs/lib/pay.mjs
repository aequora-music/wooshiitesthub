// Pay: structured fields from the APIs, or ranges parsed from posting text.
// Everything is annualized at 2080 hours a year (40 h x 52 weeks).

export const HOURS_PER_YEAR = 2080;

export function makePay(min, max, period, { predicted = false, from = 'api', currency = 'USD' } = {}) {
  min = Number(min) || null;
  max = Number(max) || null;
  if (!min && !max) return null;
  if (currency && currency !== 'USD') return null;
  if (min && max && min > max) [min, max] = [max, min];
  const mult = period === 'hour' ? HOURS_PER_YEAR : period === 'month' ? 12 : period === 'week' ? 52 : 1;
  return {
    min, max, period,
    annualMin: min ? Math.round(min * mult) : null,
    annualMax: max ? Math.round(max * mult) : Math.round(min * mult),
    predicted, from,
  };
}

// "$88, 000", "$26.00hr to $29.00hr", "$80,000.00/Yr. - USD $120,000.00/Yr." and "$45/hr to 48.5/hr" count too (Dec 27, 2026).
const NUM = String.raw`(\d{1,3}(?:,\d{3}|,\s000\b)+(?:\.\d+)?|\d+(?:\.\d+)?)\s?([kK])?`;
const UNIT = String.raw`(?:\s*(?:\/|per\s+|an?\s+)?\s*(?:hours?|hrs?|years?|yrs?|annum)\b\.?)?`;
const RANGE = new RegExp(String.raw`(?:USD\s*)?\$\s?${NUM}${UNIT}\s*(?:USD)?\s*(?:-|–|—|to|and)\s*(?:USD\s*)?\$?\s?${NUM}`, 'gi');
// One stated hourly rate ("Pay Rate: $71.50/hr W2"), read only next to a pay word. A starting rate says nothing about
// the most it pays, and overtime or shift extras aren't the pay.
const RATE = /\b(?:pay|rate|compensation|wage|salary)\b([^$\n.]{0,40})\$\s?(\d{2,3}(?:\.\d+)?)(\+?)\s*(?:\/|per\s+|an?\s+)?\s*(?:hours?|hrs?)\b(\+?)/gi;
// "Hourly salary range: 35.50 - 53.80" (UCLA Health, Dec 27, 2026): no dollar signs, so only right after those words.
const BARE = /\bhourly\s+(?:(?:salary|pay|wage|rate|base)\s+)*(?:range|rate)s?\s*:?\s*(\d{2,3}(?:\.\d{1,2})?)\s*(?:-|–|—|to)\s*(\d{2,3}(?:\.\d{1,2})?)(?![\d,%])/gi;
// "USA, CA, Santa Monica - 70,400.00 - 97,400.00 USD annually" (every Amazon posting, Dec 27, 2026): the currency comes after.
// Several places can be listed; the California line wins, else the highest.
const USD_AFTER = /([^\n]{0,60}?)(\d{2,3}(?:,\d{3})?(?:\.\d{1,2})?)\s*(?:-|–|—|to)\s*(\d{2,3}(?:,\d{3})?(?:\.\d{1,2})?)\s*USD\s*(annually|per year|a year|yearly|hourly|per hour|an hour)/gi;
const NOT_THE_RATE = /start|from|minimum|at least|overtime|shift|differential|bonus|stipend|bill/i;

const toNum = (n, k) => {
  const v = parseFloat(n.replace(/,\s?/g, ''));
  return k ? v * 1000 : v;
};

// Returns the best (highest-max) plausible range found in the text, or null.
export function parsePayFromText(text) {
  if (!text) return null;
  const found = [];
  for (const m of text.matchAll(RANGE)) {
    let lo = toNum(m[1], m[2]);
    let hi = toNum(m[3], m[4]);
    if (m[2] && !m[4] && hi < 1000) hi *= 1000; // "$90K-120" style
    if (!m[2] && m[4] && lo < 1000) lo *= 1000;
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 60).toLowerCase();
    const before = text.slice(Math.max(0, m.index - 80), m.index).toLowerCase();
    const inside = m[0].toLowerCase();
    let period = null;
    // Under 1,000 only: "$67,830 to $88,266. The base salary range/hourly rate listed…" is a yearly range.
    if (hi < 1000 && (/(per|an|\/|a)\s*(hour|hr)\b|hourly|^\s*hrs?\b/.test(after) || /hourly/.test(before) || /(?:\/|per\s|an?\s|\d)\s*(?:hour|hr)s?\b/.test(inside))) period = 'hour';
    else if (/(per|a|\/)\s*(month|mo)\b|monthly/.test(after)) period = 'month';
    else if (/(per|a|\/)\s*(year|yr|annum)|annual|salary|base/.test(after + before) || /\/\s*yr|per year/.test(inside)) period = 'year';
    if (!period) period = hi < 300 ? 'hour' : hi >= 20000 ? 'year' : null;
    if (!period) continue;
    if (period === 'year' && (hi < 20000 || hi > 1000000)) continue;
    if (period === 'hour' && (hi < 10 || hi > 400)) continue;
    if (lo > hi || hi > lo * 4) continue; // not a pay range (or nonsense)
    found.push(makePay(lo, hi, period, { from: 'text' }));
  }
  if (!found.length) {
    const rows = [...text.matchAll(USD_AFTER)].map((m) => ({ ca: /\bCA\b|California/.test(m[1]), lo: toNum(m[2]), hi: toNum(m[3]), period: /hour/i.test(m[4]) ? 'hour' : 'year' }))
      .filter((x) => x.lo <= x.hi && x.hi <= x.lo * 4 && (x.period === 'hour' ? x.hi >= 10 && x.hi <= 400 : x.hi >= 20000 && x.hi <= 1000000));
    const use = rows.some((x) => x.ca) ? rows.filter((x) => x.ca) : rows;
    for (const x of use) found.push(makePay(x.lo, x.hi, x.period, { from: 'text' }));
  }
  if (!found.length) for (const m of text.matchAll(BARE)) {
    const lo = Number(m[1]), hi = Number(m[2]);
    if (lo >= 10 && hi <= 400 && lo <= hi && hi <= lo * 4) found.push(makePay(lo, hi, 'hour', { from: 'text' }));
  }
  if (!found.length) for (const m of text.matchAll(RATE)) {
    const v = Number(m[2]);
    if (v < 10 || v > 400 || m[3] || m[4] || NOT_THE_RATE.test(m[1])) continue;
    found.push(makePay(v, v, 'hour', { from: 'text' }));
  }
  if (!found.length) return null;
  found.sort((a, b) => b.annualMax - a.annualMax);
  return found[0];
}
