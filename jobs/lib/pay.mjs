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

const NUM = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?([kK])?`;
const RANGE = new RegExp(String.raw`(?:USD\s*)?\$\s?${NUM}\s*(?:USD)?\s*(?:-|–|—|to|and)\s*(?:USD\s*)?\$?\s?${NUM}`, 'g');

const toNum = (n, k) => {
  const v = parseFloat(n.replace(/,/g, ''));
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
    let period = null;
    if (/(per|an|\/|a)\s*(hour|hr)\b|hourly/.test(after) || /hourly/.test(before)) period = 'hour';
    else if (/(per|a|\/)\s*(month|mo)\b|monthly/.test(after)) period = 'month';
    else if (/(per|a|\/)\s*(year|yr|annum)|annual|salary|base/.test(after + before)) period = 'year';
    if (!period) period = hi < 300 ? 'hour' : hi >= 20000 ? 'year' : null;
    if (!period) continue;
    if (period === 'year' && (hi < 20000 || hi > 1000000)) continue;
    if (period === 'hour' && (hi < 10 || hi > 400)) continue;
    if (lo > hi || hi > lo * 4) continue; // not a pay range (or nonsense)
    found.push(makePay(lo, hi, period, { from: 'text' }));
  }
  if (!found.length) return null;
  found.sort((a, b) => b.annualMax - a.annualMax);
  return found[0];
}
