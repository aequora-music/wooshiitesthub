// Resume import: turns an uploaded .docx / .txt / .md / .json (or pasted text) into the app's editable resume "doc".
// No node: imports, so the same code runs in Node (lib/resume-import.mjs passes zlib) and in the browser
// (importResumeAsync unzips with DecompressionStream). Everything runs locally; nothing is sent anywhere.
// Doc shape: { v:1, name, role, tools[], contact[{id,text,href?}], summary, experience[{id,title,org,when,bullets[{id,text}]}],
//              projects[{id,text,link?}], skills[{id,text}], education[{id,head,when,note?}], extras[{id,text}] }
// Text in **double stars** is bold.

export const MAX_BYTES = 5 * 1024 * 1024;
const PDF_MESSAGE = 'PDF files cannot be read reliably here. Open the PDF, select all text (Ctrl+A), copy it (Ctrl+C), then use "Paste text" in the app instead.';

// ---------------------------------------------------------------- bytes

const toBytes = (b) => (b instanceof Uint8Array ? b : typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b ?? 0));
const utf8 = (b) => (b ? new TextDecoder().decode(b) : undefined);
const extname = (name) => { const m = /\.[^./\\]*$/.exec(name); return m ? m[0].toLowerCase() : ''; };
let CRC_TABLE;
export function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------- ZIP

const zipError = (why) => new Error(`This is not a readable ZIP/.docx file (${why}).`);

/** The entries of a ZIP (central directory): [{ name, method, crc, usize, raw }], raw still compressed. */
export function zipEntries(buf) {
  buf = toBytes(buf);
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const u32 = (i) => v.getUint32(i, true), u16 = (i) => v.getUint16(i, true);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (u32(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw zipError('no end-of-archive record');
  const count = u16(eocd + 10);
  let p = u32(eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new Error('ZIP64 archives are not supported.');
  const out = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || u32(p) !== 0x02014b50) throw zipError('damaged directory');
    const flags = u16(p + 8), method = u16(p + 10), crc = u32(p + 16);
    const csize = u32(p + 20), usize = u32(p + 24);
    const nLen = u16(p + 28), eLen = u16(p + 30), cLen = u16(p + 32);
    const local = u32(p + 42);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nLen));
    p += 46 + nLen + eLen + cLen;
    if (name.endsWith('/')) continue; // folder entry
    if (flags & 1) throw new Error(`"${name}" is encrypted, which is not supported.`);
    if (local + 30 > buf.length || u32(local) !== 0x04034b50) throw zipError(`bad entry "${name}"`);
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (start + csize > buf.length) throw zipError(`"${name}" is cut off`);
    if (method !== 0 && method !== 8) throw new Error(`Unsupported ZIP compression method ${method} in "${name}" (only stored and deflate).`);
    out.push({ name, method, crc, usize, raw: buf.subarray(start, start + csize) });
  }
  return out;
}
function checked(e, data) {
  if (data.length !== e.usize) throw zipError(`"${e.name}" has the wrong size`);
  if (crc32(data) !== e.crc) throw zipError(`"${e.name}" failed its checksum`);
  return data;
}
/** Minimal ZIP reader (stored and deflate entries). inflateRawSync(raw) -> bytes. Returns Map<name, Uint8Array>. */
export function unzip(buf, inflateRawSync) {
  const files = new Map();
  for (const e of zipEntries(buf)) {
    let data;
    if (e.method === 0) data = e.raw.slice();
    else {
      if (!inflateRawSync) throw new Error('No inflater given for compressed ZIP entries.');
      try { data = toBytes(inflateRawSync(e.raw)); } catch { throw zipError(`"${e.name}" would not decompress`); }
    }
    files.set(e.name, checked(e, data));
  }
  return files;
}
// The browser's (and Node 18+'s) built-in raw-deflate decompressor.
export async function inflateRawStream(raw) {
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
export async function unzipAsync(buf, inflateRaw = inflateRawStream) {
  const files = new Map();
  for (const e of zipEntries(buf)) {
    let data;
    if (e.method === 0) data = e.raw.slice();
    else { try { data = await inflateRaw(e.raw); } catch { throw zipError(`"${e.name}" would not decompress`); } }
    files.set(e.name, checked(e, data));
  }
  return files;
}

// ---------------------------------------------------------------- DOCX

const unescapeXml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  e = e.toLowerCase();
  if (e[0] === '#') { const c = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(c); } catch { return ''; } }
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e];
});
const attr = (tag, name) => new RegExp(`(?<=\\s)${name}="([^"]*)"`).exec(tag)?.[1];

// Join runs into one string: adjacent bold runs merge into one **...**; whitespace stays outside the stars.
function compose(pieces) {
  const merge = (list) => list.reduce((acc, p) => {
    const l = acc.at(-1);
    if (l && l.b === p.b) l.t += p.t; else acc.push({ ...p });
    return acc;
  }, []);
  const merged = merge(pieces.filter((p) => p.t));
  for (const m of merged) if (m.b && !m.t.trim()) m.b = false; // never wrap whitespace-only runs
  return merge(merged).map((m) => (m.b ? m.t.replace(/^(\s*)([\s\S]*?)(\s*)$/, '$1**$2**$3') : m.t)).join('');
}

/**
 * Paragraphs of a .docx: [{ text, list, bold, links:[{text,href}] }].
 * Empty paragraphs are KEPT as { text:'' } (they separate roles); parseResumeLines ignores them.
 * Tables, text boxes and headers/footers are not read.
 */
export function readDocx(buf, inflateRawSync) {
  return readDocxFiles(buf instanceof Map ? buf : unzip(buf, inflateRawSync));
}
export function readDocxFiles(files) {
  const xml = utf8(files.get('word/document.xml'));
  if (!xml) throw new Error('This does not look like a Word .docx file (no document text inside).');
  const rels = new Map();
  for (const m of (utf8(files.get('word/_rels/document.xml.rels')) ?? '').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id'), target = attr(m[0], 'Target');
    if (id && target) rels.set(id, unescapeXml(target));
  }
  const out = [];
  for (const pm of xml.matchAll(/<w:p(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/w:p>)/g)) {
    const inner = pm[1] ?? '';
    const ppr = /<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(inner)?.[1] ?? '';
    const numPr = /<w:numPr>[\s\S]*?<\/w:numPr>/.exec(ppr)?.[0];
    const list = (!!numPr && attr(numPr.match(/<w:numId\b[^>]*>/)?.[0] ?? '', 'w:val') !== '0') || /<w:pStyle\b[^>]*w:val="[^"]*list[^"]*"/i.test(ppr);
    const pieces = [], links = [];
    let link = null;
    for (const t of inner.matchAll(/<w:hyperlink\b([^>]*)>|<\/w:hyperlink>|<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g)) {
      if (t[0].startsWith('<w:hyperlink')) { const rid = attr(t[1], 'r:id'); link = { text: '', href: rid ? rels.get(rid) : undefined }; continue; }
      if (t[0] === '</w:hyperlink>') { if (link?.href && link.text.trim()) links.push({ text: link.text.trim(), href: link.href }); link = null; continue; }
      const rpr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(t[2])?.[1] ?? '';
      const bm = /<w:b(?:\s+w:val="([^"]*)")?\s*\/?>/.exec(rpr);
      const b = !!bm && !['0', 'false', 'off'].includes((bm[1] ?? '').toLowerCase());
      let s = '';
      for (const x of t[2].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\b[^>]*>|<w:noBreakHyphen\s*\/>/g)) {
        s += x[1] !== undefined ? unescapeXml(x[1]) : x[0].startsWith('<w:tab') ? '\t' : x[0].startsWith('<w:br') ? '\n' : '-';
      }
      if (link) link.text += s;
      pieces.push({ t: s, b });
    }
    const real = pieces.filter((p) => p.t.trim());
    out.push({ text: compose(pieces).trim(), list, bold: real.length > 0 && real.every((p) => p.b), links });
  }
  return out;
}

// ---------------------------------------------------------------- parsing helpers

const LIST_MARK = /^\s*[•\-*▪●◦–·■▸►‣⁃]\s+/;
const MON = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?';
const PT = `(?:(?:Expected|Anticipated)\\s+)?(?:(?:${MON}\\s+)?\\b(?:19|20)\\d{2}\\b|\\b\\d{1,2}\\/(?:19|20)\\d{2}\\b|\\b(?:Present|Current|Now)\\b)`;
const RANGE = `${PT}(?:(?:\\s*[–—-]\\s*|\\s+to\\s+)(?:${PT}|\\d{2}\\b))?`;
const RANGE_FULL = new RegExp(`^${RANGE}$`, 'i');
const TRAIL = new RegExp(`(?:^|[\\s,|(])\\(?(${RANGE})\\)?(?:\\*\\*)?\\s*$`, 'i');
const DATEISH = new RegExp(`\\b(?:19|20)\\d{2}\\b|\\b(?:Present|Current)\\b|\\b${MON}\\s+\\d`, 'i');

const SECTIONS = {
  summary: ['summary', 'profile', 'about', 'about me', 'professional summary', 'objective', 'career objective', 'professional profile'],
  experience: ['experience', 'work experience', 'professional experience', 'employment', 'work history', 'employment history', 'relevant experience', 'professional background'],
  projects: ['projects', 'selected projects', 'personal projects', 'key projects', 'academic projects'],
  skills: ['skills', 'technical skills', 'core skills', 'key skills', 'skills & tools', 'tools & technologies', 'technical proficiencies'],
  education: ['education', 'education & training', 'academic background', 'academic history'],
  extras: ['certifications', 'certificates', 'certifications & awards', 'awards', 'honors', 'awards & honors', 'other', 'additional', 'additional information',
    'activities', 'volunteer', 'volunteering', 'languages', 'publications', 'interests', 'hobbies', 'leadership', 'training', 'courses', 'patents', 'references', 'memberships', 'affiliations'],
};
const titleCase = (s) => (/[a-z]/.test(s) ? s : s.toLowerCase().replace(/(^|[\s&/-])([a-z])/g, (m, a, c) => a + c.toUpperCase()));
const strip = (s) => s.replace(/\*\*/g, '').trim();

/** Is this line a section heading? Returns { sec, label } or null. Unknown ALL-CAPS two-word lines become Extras sections. */
function headingOf(text, allowUnknown) {
  const t = strip(text).replace(/[:：]\s*$/, '');
  if (!t || t.length > 40) return null;
  const k = t.toLowerCase().replace(/\s+/g, ' ').replace(/ and /g, ' & ');
  for (const [sec, names] of Object.entries(SECTIONS)) if (names.includes(k)) return { sec, label: titleCase(t) };
  if (allowUnknown && /^[A-Z][A-Z&/,-]+(?: [A-Z&/,-]+)+$/.test(t)) return { sec: 'extras', label: titleCase(t) };
  return null;
}

/** Normalise one paragraph: non-breaking spaces, list markers typed as characters ("• ", "- "), whole-line bold. */
function normPara(p) {
  let text = (p.text ?? '').replace(/ /g, ' ').trim();
  let list = !!p.list;
  const m = LIST_MARK.exec(text);
  if (m) { list = true; text = text.slice(m[0].length).trim(); }
  return { text, list, bold: !!p.bold || /^\*\*[^*]+\*\*$/.test(text), links: p.links ?? [] };
}

// --- date handling for role heads and education heads
const balance = (s) => ((s.match(/\*\*/g) ?? []).length % 2 ? `${s}**` : s);
const cleanEnd = (s) => s.replace(/[\s,|(–—-]+$/, '');

/** Split a trailing date off a line: via a tab, a "|" part, or a trailing date range. Returns { rest, when, via } or null. */
function splitWhen(line) {
  if (line.includes('\t')) {
    const parts = line.split('\t');
    const when = strip(parts.pop());
    if (when && DATEISH.test(when)) return { rest: balance(cleanEnd(parts.join(' ').trim())), when, via: 'tab' };
    line = line.replace(/\t+/g, ' ');
  }
  const bars = line.split(/\s+\|\s+/);
  if (bars.length > 1) {
    const i = bars.findIndex((b) => RANGE_FULL.test(strip(b)));
    if (i >= 0) return { rest: bars.filter((_, j) => j !== i).join(' | '), when: strip(bars[i]), via: 'pipe' };
  }
  const m = TRAIL.exec(line);
  if (!m) return null;
  const rest = balance(cleanEnd(line.slice(0, m.index).trim()));
  // "Built dashboards in 2023" is a sentence, not a head: reject when the text before the date ends in a preposition.
  if (/\b(?:in|since|from|during|by|until|of|on|to|and|for|the|at)$/i.test(strip(rest))) return null;
  return { rest, when: m[1].trim(), via: 'trail' };
}

/** "Title, Org" / "Title | Org" / "Title at Org" / "Title — Org": split at the earliest separator. */
function splitTitleOrg(rest) {
  const s = strip(rest).replace(/[\s,|–—-]+$/, '');
  const m = /,\s|\s\|\s|\sat\s|\s[—–-]\s/.exec(s);
  return m ? { title: s.slice(0, m.index).trim(), org: s.slice(m.index + m[0].length).trim() } : { title: s, org: '' };
}

/** A non-list line that carries a date is a role head. */
function roleHead(text) {
  if (text.length > 220) return null;
  const w = splitWhen(text);
  if (!w || !strip(w.rest) || strip(w.rest).length > 160) return null;
  return { ...splitTitleOrg(w.rest), when: w.when };
}

// --- contact detection
const EMAIL = /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/;
const URLISH = /^(?:https?:\/\/|www\.)\S+$|^(?:[\w-]+\.)+(?:com|io|dev|org|net|me|co|ai|app|us|edu|info)(?:\/\S*)?$/i;
const LOCATION = /^[A-Z][A-Za-z.' -]+,\s*[A-Z]{2}(?:\s+\d{5})?$|^Remote$/;
const LABEL = /^(?:e-?mail|phone|tel|mobile|cell|linkedin|github|website|portfolio|location|address)\s*:\s*/i;
const isPhone = (s) => /^\+?[\d\s().-]+$/.test(s) && (s.match(/\d/g) ?? []).length >= 10 && (s.match(/\d/g) ?? []).length <= 15;
const contactKind = (s) => (EMAIL.test(s) ? 'email' : URLISH.test(s) ? 'url' : isPhone(s) ? 'phone' : LOCATION.test(s) ? 'place' : null);
const SEP = /\s*[·•|]\s*/;

function contactParts(text) {
  const parts = strip(text).split(SEP).map((s) => s.replace(LABEL, '').trim()).filter(Boolean);
  return parts.length && parts.length <= 8 && parts.every((s) => s.length <= 80) && parts.some(contactKind) ? parts : null;
}

/** "Data Analyst · SQL · Tableau" right under the name. Returns { role, tools } or null. */
function roleLine(text, first) {
  const parts = strip(text).split(SEP).map((s) => s.trim()).filter(Boolean);
  if (parts.some(contactKind) || text.length > 200) return null;
  if (parts.length === 1) { // a lone short line directly under the name
    const s = parts[0];
    return first && s.length <= 40 && s.split(/\s+/).length <= 5 && !/[\d.,:;]/.test(s) ? { role: s, tools: [] } : null;
  }
  if (parts[0].length > 60 || /\d/.test(parts[0]) || parts.slice(1).some((s) => s.length > 40)) return null;
  const tools = parts.slice(1).flatMap((s) => (parts.length === 2 && s.includes(',') ? s.split(/\s*,\s*/) : [s]));
  return { role: parts[0], tools };
}

const hrefFor = (text, kind, links) => {
  const l = links.find((x) => strip(x.text) === text || text.includes(strip(x.text)));
  if (l) return l.href;
  if (kind === 'email') return `mailto:${text}`;
  if (kind === 'url') return /^https?:/i.test(text) ? text : `https://${text.replace(/^www\./i, 'www.')}`;
  return undefined;
};

/** A hyperlink (or bare URL) at the very end of a project paragraph becomes `link` and leaves the text. */
function splitProjectLink(p) {
  const text = p.text;
  for (const l of [...p.links].reverse()) {
    const lt = l.text.replace(/\*\*/g, '');
    if (text.endsWith(lt)) return { text: text.slice(0, -lt.length).trim(), link: { text: lt, href: l.href } };
  }
  const m = /\s((?:https?:\/\/)\S+|(?:[\w-]+\.)+[a-z]{2,}\/\S*)$/i.exec(text);
  if (m) return { text: text.slice(0, m.index).trim(), link: { text: m[1], href: /^https?:/i.test(m[1]) ? m[1] : `https://${m[1]}` } };
  return { text };
}

// "Languages: SQL, Python" -> "**Languages:** SQL, Python" (only when the line has no bold of its own)
const labelBold = (s) => (s.includes('**') ? s : s.replace(/^([A-Z][\w &/+.'-]{1,40}):\s+(?=\S)/, '**$1:** '));

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const describe = (d) => `Read ${plural(d.experience.length, 'role')} with ${plural(d.experience.reduce((a, r) => a + r.bullets.length, 0), 'bullet')}, `
  + `${plural(d.projects.length, 'project')}, ${plural(d.skills.length, 'skills line')}, ${plural(d.education.length, 'education entry', 'education entries')} `
  + `and ${plural(d.extras.length, 'extra line')}.`;

function assignIds(d) {
  d.contact.forEach((c, i) => (c.id = `c${i}`));
  d.experience.forEach((x, i) => { x.id = `x${i}`; x.bullets = x.bullets.map((b, j) => ({ id: `x${i}b${j}`, text: typeof b === 'string' ? b : b.text })); });
  d.projects.forEach((p, i) => (p.id = `p${i}`));
  d.skills.forEach((s, i) => (s.id = `s${i}`));
  d.education.forEach((e, i) => (e.id = `e${i}`));
  d.extras.forEach((z, i) => (z.id = `z${i}`));
  return d;
}

// ---------------------------------------------------------------- the parser

/** paras: [{ text, list, bold?, links? }] (readDocx output, or lines of plain text). Returns { doc, notes }. */
export function parseResumeLines(paras) {
  const lines = paras.map(normPara).filter((p) => p.text);
  const d = { v: 1, name: '', role: '', tools: [], contact: [], summary: '', experience: [], projects: [], skills: [], education: [], extras: [] };
  const notes = [];
  const summary = [];
  let sec = 'header', label = '', first = true, headerLines = 0;
  let role = null, grp = null, eduExtras = false, usesTabs = false, unplaced = 0, contactSeen = false, roleSeen = false;

  const flushGroup = () => { // lines under an Extras-type heading -> bold label prefix + one entry (or one per line if long)
    if (!grp?.lines.length) { grp = null; return; }
    const { label: lab, lines: ls } = grp;
    const withLabel = (t) => (/^\*\*[^*]+\*\*/.test(t) ? t : `**${lab}:** ${t}`);
    const joined = ls.length > 1 && !ls.some((t) => /^\*\*[^*]+\*\*/.test(t)) ? `**${lab}:** ${ls.join('; ')}` : '';
    if (joined && joined.length <= 1800) d.extras.push({ text: joined });
    else ls.forEach((t) => d.extras.push({ text: withLabel(t) }));
    grp = null;
  };
  const unplace = (t) => { d.extras.push({ text: t }); unplaced++; };

  for (const p of lines) {
    const { text } = p;
    // Section headings (unknown ALL-CAPS headings only count after the header block, so a caps role line is not mistaken for one)
    const h = p.list ? null : headingOf(text, sec !== 'header');
    if (h) {
      flushGroup();
      sec = h.sec; label = h.label; role = null; eduExtras = false;
      if (sec === 'extras') grp = { label, lines: [] };
      continue;
    }
    switch (sec) {
      case 'header': {
        headerLines++;
        if (first) { // first non-empty line = name (unless it is clearly contact info)
          first = false;
          if (!contactParts(text)) { const n = strip(text); d.name = /[a-z]/.test(n) ? n : titleCase(n); continue; }
        }
        const rl = !roleSeen && !contactSeen && !summary.length ? roleLine(text, headerLines <= 2) : null;
        if (rl) { d.role = rl.role; d.tools = rl.tools; roleSeen = true; break; }
        const cp = contactParts(text);
        if (cp) {
          contactSeen = true;
          for (const part of cp) { const kind = contactKind(part); const href = hrefFor(part, kind, p.links); d.contact.push(href && kind ? { text: part, href } : { text: part }); }
          break;
        }
        summary.push(text);
        break;
      }
      case 'summary': summary.push(text); break;
      case 'experience': {
        const head = p.list ? null : roleHead(text);
        if (head) { role = { title: head.title, org: head.org, when: head.when, bullets: [] }; d.experience.push(role); }
        else if (role) role.bullets.push(text);
        else unplace(text);
        break;
      }
      case 'projects': {
        const { text: t, link } = splitProjectLink(p);
        d.projects.push(link ? { text: t, link } : { text: t });
        break;
      }
      case 'skills': d.skills.push({ text: labelBold(text) }); break;
      case 'education': {
        if (eduExtras) { d.extras.push({ text }); break; }
        const last = d.education.at(-1);
        const w = p.list ? null : splitWhen(text);
        const bold = text.startsWith('**');
        // A bold line without a tab, after earlier tabbed heads or with a "Label:" start, is an extra line (certifications etc.), not a degree.
        const looksExtra = bold && w?.via !== 'tab' && (usesTabs || /^\*\*[^*]+:\*\*/.test(text) || !w);
        if (w && !looksExtra) {
          if (w.via === 'tab') usesTabs = true;
          d.education.push({ head: w.rest, when: w.when });
        } else if (bold && last) { eduExtras = true; d.extras.push({ text }); }
        else if (last && !last.note && !bold) last.note = text;
        else if (last && p.list && last.note) last.note += `; ${text}`;
        else d.education.push({ head: text, when: '' });
        break;
      }
      case 'extras': grp.lines.push(text); break;
    }
  }
  flushGroup();
  d.summary = summary.join(' ');
  assignIds(d);

  notes.push(describe(d));
  if (!d.name) notes.push('No name found at the top. Add it in the editor.');
  if (!d.experience.length) notes.push('No Experience section with dated roles was found. Check that your headings and date ranges are there.');
  if (!d.contact.length) notes.push('No contact details found near the top.');
  if (unplaced) notes.push(`${plural(unplaced, 'line')} didn't fit a section and went to Extras.`);
  return { doc: d, notes };
}

/** Plain text / Markdown / pasted text. */
export function parseResumeText(text) {
  const paras = String(text).replace(/^﻿/, '').split(/\r\n|\r|\n/).map((raw) => {
    const links = [];
    let s = raw.replace(/ /g, ' ').replace(/\s+$/, '')
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+|mailto:[^)\s]+)\)/g, (m, t, u) => { links.push({ text: t, href: u }); return t; })
      .replace(/^\s*#{1,6}\s*/, '');
    return { text: s, list: false, links }; // normPara turns "- " / "• " prefixes into list lines
  });
  return parseResumeLines(paras);
}

// ---------------------------------------------------------------- validation

const SHORT = 300, LONG = 2000, MAX_ITEMS = 40, MAX_BULLETS = 12;

/** Returns a clean doc (known fields only, trimmed, capped) or throws an Error with a plain-English reason. */
export function validateDoc(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('That is not a resume (expected an object with resume fields).');
  if (doc.v !== undefined && doc.v !== 1) throw new Error('That resume file is from an unknown version.');
  const seen = new Set();
  const id = (given, canon) => {
    let x = typeof given === 'string' && /^[A-Za-z0-9_-]{1,24}$/.test(given) && !seen.has(given) ? given : canon;
    while (seen.has(x)) x += '_';
    seen.add(x);
    return x;
  };
  const str = (v, max, field) => {
    if (v === undefined || v === null) return '';
    if (typeof v !== 'string') throw new Error(`"${field}" should be text.`);
    return v.replace(/\r/g, '').trim().slice(0, max);
  };
  const arr = (v, field, max = MAX_ITEMS) => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v)) throw new Error(`"${field}" should be a list.`);
    return v.slice(0, max);
  };
  const obj = (v, field) => {
    if (typeof v === 'string') return { text: v };
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`An item in "${field}" is not valid.`);
    return v;
  };
  const hid = (x) => (x.hidden === true ? { hidden: true } : {}); // hidden in this version, kept for later
  const href = (h) => (typeof h === 'string' && /^(?:https?:\/\/|mailto:)\S+$/i.test(h.trim()) ? h.trim().slice(0, 500) : '');
  const out = { v: 1, name: str(doc.name, SHORT, 'name'), role: str(doc.role, SHORT, 'role'), tools: [], contact: [], summary: str(doc.summary, LONG, 'summary'),
    experience: [], projects: [], skills: [], education: [], extras: [] };
  out.tools = arr(doc.tools, 'tools').map((t) => str(t, 80, 'tools')).filter(Boolean);
  arr(doc.contact, 'contact').forEach((c) => {
    c = obj(c, 'contact');
    const text = str(c.text, SHORT, 'contact'), h = href(c.href);
    if (text) out.contact.push({ id: id(c.id, `c${out.contact.length}`), text, ...(h ? { href: h } : {}), ...hid(c) });
  });
  arr(doc.experience, 'experience').forEach((x) => {
    x = obj(x, 'experience');
    const i = out.experience.length, xid = id(x.id, `x${i}`);
    const bullets = [];
    arr(x.bullets, 'bullets', MAX_BULLETS).forEach((b) => {
      b = obj(b, 'bullets');
      const text = str(b.text, LONG, 'bullet');
      if (text) bullets.push({ id: id(b.id, `x${i}b${bullets.length}`), text, ...hid(b) });
    });
    const role = { id: xid, title: str(x.title, SHORT, 'title'), org: str(x.org, SHORT, 'org'), when: str(x.when, 80, 'when'), bullets, ...hid(x) };
    if (role.title || role.org || bullets.length) out.experience.push(role);
  });
  arr(doc.projects, 'projects').forEach((p) => {
    p = obj(p, 'projects');
    const text = str(p.text, LONG, 'project');
    if (!text) return;
    const lt = p.link && typeof p.link === 'object' ? str(p.link.text, SHORT, 'link') : '', lh = p.link && typeof p.link === 'object' ? href(p.link.href) : '';
    out.projects.push({ id: id(p.id, `p${out.projects.length}`), text, ...(lt && lh ? { link: { text: lt, href: lh } } : {}), ...hid(p) });
  });
  arr(doc.skills, 'skills').forEach((s) => { s = obj(s, 'skills'); const text = str(s.text, LONG, 'skills'); if (text) out.skills.push({ id: id(s.id, `s${out.skills.length}`), text, ...hid(s) }); });
  arr(doc.education, 'education').forEach((e) => {
    e = obj(e, 'education');
    const head = str(e.head ?? e.text, LONG, 'education'), note = str(e.note, LONG, 'note');
    if (head) out.education.push({ id: id(e.id, `e${out.education.length}`), head, when: str(e.when, 80, 'when'), ...(note ? { note } : {}), ...hid(e) });
  });
  arr(doc.extras, 'extras').forEach((z) => { z = obj(z, 'extras'); const text = str(z.text, LONG, 'extras'); if (text) out.extras.push({ id: id(z.id, `z${out.extras.length}`), text, ...hid(z) }); });
  if (!out.name && !out.summary && !out.experience.length && !out.projects.length && !out.skills.length && !out.education.length && !out.extras.length) {
    throw new Error('That file has no resume content in it.');
  }
  return out;
}

// ---------------------------------------------------------------- entry point

// total characters of text in a doc (ids and key order ignored): detects trimming by validateDoc
const textSize = (d) => {
  let n = 0;
  JSON.stringify(d, (k, v) => { if (typeof v === 'string' && k !== 'id') n += v.length; return v; });
  return n;
};

function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf).replace(/^\uFEFF/, '');
  return new TextDecoder().decode(buf).replace(/^\uFEFF/, '');
}

/** importResume(fileName, bytes, { inflateRawSync | files }) -> { doc, notes, kind } where kind is 'docx' | 'text' | 'json'.
 *  Node passes zlib's inflateRawSync; the browser unzips first (importResumeAsync) and passes the files. Throws friendly Errors. */
export function importResume(fileName, buffer, { inflateRawSync, files } = {}) {
  buffer = toBytes(buffer);
  if (buffer.length > MAX_BYTES) throw new Error('That file is bigger than 5 MB. Please use a smaller resume file.');
  if (!buffer.length) throw new Error('That file is empty.');
  const ext = extname(String(fileName ?? ''));
  if (ext === '.pdf' || String.fromCharCode(...buffer.subarray(0, 5)) === '%PDF-') throw new Error(PDF_MESSAGE);
  if (ext === '.doc') throw new Error('Old .doc files are not supported. In Word choose Save As and pick .docx, then upload that. Supported: .docx, .txt, .md, .json.');
  if (!['.docx', '.txt', '.md', '.markdown', '.text', '.json'].includes(ext)) {
    throw new Error(`Unsupported file type${ext ? ` "${ext}"` : ''}. Upload a .docx, .txt, .md or .json file, or use "Paste text".`);
  }
  let kind, parsed, notes;
  if (ext === '.json') {
    kind = 'json';
    let j;
    try { j = JSON.parse(decodeText(buffer)); } catch { throw new Error('That JSON file could not be read. Use a file exported from this app.'); }
    const doc = j && typeof j === 'object' && !Array.isArray(j) && j.doc && typeof j.doc === 'object' ? j.doc : j;
    if (!doc || doc.v !== 1) throw new Error('That JSON file is not a resume exported from this app (it is missing "v": 1).');
    parsed = doc;
    notes = [];
  } else if (ext === '.docx') {
    kind = 'docx';
    let paras;
    try { paras = files ? readDocxFiles(files) : readDocx(buffer, inflateRawSync); } catch (e) { throw new Error(`Could not open that Word file: ${e.message}`); }
    if (!paras.some((p) => p.text)) throw new Error('No text was found in that Word file.');
    ({ doc: parsed, notes } = parseResumeLines(paras));
  } else {
    kind = 'text';
    const text = decodeText(buffer);
    if (!text.trim()) throw new Error('No text was found in that file.');
    ({ doc: parsed, notes } = parseResumeText(text));
  }
  const doc = validateDoc(parsed);
  if (kind === 'json') notes = [describe(doc)];
  else if (textSize(doc) !== textSize(parsed)) notes.push('Some text or lists were longer than the editor allows and were shortened.');
  return { doc, notes, kind };
}

/** The browser's door: unzips a .docx with DecompressionStream first, then reads it like importResume. */
export async function importResumeAsync(fileName, buffer) {
  const bytes = toBytes(buffer);
  let files;
  if (extname(String(fileName ?? '')) === '.docx' && bytes.length <= MAX_BYTES && String.fromCharCode(...bytes.subarray(0, 2)) === 'PK') {
    try { files = await unzipAsync(bytes); } catch (e) { throw new Error(`Could not open that Word file: ${e.message}`); }
  }
  return importResume(fileName, bytes, { files });
}
