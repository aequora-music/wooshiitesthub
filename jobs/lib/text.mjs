// Text helpers: HTML to plain text, name normalizing.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', bull: '•', middot: '·' };

export function decodeEntities(s) {
  return String(s ?? '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
}

// Greenhouse content is HTML that is itself entity-escaped, so decode, strip, decode.
export function htmlToText(html) {
  let s = decodeEntities(html);
  s = s
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, ' ')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '\n• ')
    .replace(/<\/\s*(p|div|li|ul|ol|h[1-6]|tr|section)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  return s
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function normCompany(name) {
  return String(name ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // Ōura -> Oura
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(inc|llc|l\.l\.c|ltd|corp|corporation|co|company|holdings|group|technologies|technology|usa|us|international|global|worldwide)\b\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normTitle(title) {
  return String(title ?? '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\s[-–|,]\s.*$/, (m) => (/(analyst|scien|engineer|intelligence|analytics)/.test(m) ? m : ' '))
    .replace(/\bsr\b\.?/g, 'senior')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function slugify(s, max = 60) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/, '');
}

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function csvRow(values) {
  return values
    .map((v) => {
      const s = v == null ? '' : String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    })
    .join(',');
}

// Minimal RFC 4180 parser (quotes, embedded commas and newlines).
export function parseCSV(text) {
  const rows = [];
  let row = [], field = '', q = false;
  const t = String(text ?? '').replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const [head, ...rest] = rows.filter((r) => r.length > 1 || r[0] !== '');
  if (!head) return [];
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
