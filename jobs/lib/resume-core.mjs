// Pure parts of the resume code (no node: imports), shared by Node and the browser build.
// A version is an editable "doc": the same fields as content.mjs, with an id and a hidden flag on each item.
// It renders to the same HTML/PDF design and the same Word layout as her own build.mjs
// (the template below is a copy of build.mjs from Nov 30, 2026; keep it in step if her design changes).

const ACCENT = 'A4472A';

// ---------- her resume <-> doc ----------
export function toDoc(r) {
  const s = (x) => String(x ?? '');
  return {
    v: 1,
    name: s(r.name), role: s(r.role), tools: (r.tools || []).map(s),
    contact: (r.contact || []).map((c, i) => ({ id: `c${i}`, text: s(c.text), ...(c.href ? { href: s(c.href) } : {}) })),
    summary: s(r.summary),
    experience: (r.experience || []).map((x, i) => ({ id: `x${i}`, title: s(x.title), org: s(x.org), when: s(x.when), bullets: (x.bullets || []).map((b, k) => ({ id: `x${i}b${k}`, text: s(b) })) })),
    projects: (r.projects || []).map((p, i) => ({ id: `p${i}`, text: s(p.text), ...(p.link ? { link: { text: s(p.link.text), href: s(p.link.href) } } : {}) })),
    skills: (r.skills || []).map((x, i) => ({ id: `s${i}`, text: s(x) })),
    education: (r.education || []).map((e, i) => ({ id: `e${i}`, head: s(e.head), when: s(e.when), ...(e.note ? { note: s(e.note) } : {}) })),
    extras: (r.extras || []).map((x, i) => ({ id: `z${i}`, text: s(x) })),
  };
}

// Back to content.mjs's shape, leaving out hidden items.
export function fromDoc(d) {
  const on = (x) => !x.hidden;
  return {
    name: d.name, role: d.role, tools: (d.tools || []).filter(Boolean),
    contact: d.contact.filter(on).map((c) => ({ text: c.text, ...(c.href ? { href: c.href } : {}) })),
    summary: d.summary,
    experience: d.experience.filter(on).map((x) => ({ title: x.title, org: x.org, when: x.when, bullets: x.bullets.filter(on).map((b) => b.text) })),
    projects: d.projects.filter(on).map((p) => ({ text: p.text, ...(p.link?.href ? { link: p.link } : {}) })),
    skills: d.skills.filter(on).map((x) => x.text),
    education: d.education.filter(on).map((e) => ({ head: e.head, when: e.when, ...(e.note ? { note: e.note } : {}) })),
    extras: d.extras.filter(on).map((x) => x.text),
  };
}

// Every item of a doc with its id, section and text (for suggestions and the fact check).
export function itemsOf(d) {
  const out = [];
  d.experience.forEach((x) => x.bullets.forEach((b) => out.push({ id: b.id, section: 'experience', role: x.id, where: `${x.title}, ${x.org.split(',')[0]} (${x.when})`, text: b.text, hidden: !!(b.hidden || x.hidden) })));
  d.projects.forEach((p) => out.push({ id: p.id, section: 'projects', where: 'Project', text: p.text, hidden: !!p.hidden }));
  d.skills.forEach((s) => out.push({ id: s.id, section: 'skills', where: 'Skills', text: s.text, hidden: !!s.hidden }));
  d.education.forEach((e) => out.push({ id: e.id, section: 'education', where: 'Education', text: `${e.head}${e.note ? ` ${e.note}` : ''}`, hidden: !!e.hidden }));
  d.extras.forEach((x) => out.push({ id: x.id, section: 'extras', where: 'Extras', text: x.text, hidden: !!x.hidden }));
  return out;
}

// Evidence list in the shape lib/prep.mjs uses, built from a doc instead of content.mjs.
export function evidenceOf(d) {
  const plain = (s) => String(s).replace(/\*\*/g, '');
  return itemsOf(d).filter((i) => !i.hidden).map((i) => ({ id: i.id, where: i.where, text: i.section === 'experience' ? i.text : plain(i.text) }));
}

// All the words and numbers of a doc, for "is this new?" checks.
export function docText(d) {
  return [d.name, d.role, ...(d.tools || []), ...d.contact.map((c) => c.text), d.summary,
    ...d.experience.flatMap((x) => [x.title, x.org, x.when, ...x.bullets.map((b) => b.text)]),
    ...d.projects.map((p) => `${p.text} ${p.link?.text || ''}`), ...d.skills.map((s) => s.text),
    ...d.education.map((e) => `${e.head} ${e.when} ${e.note || ''}`), ...d.extras.map((x) => x.text)].join('\n');
}

// ---------- fact check ----------
// Flags what a version says that her source resume doesn't: numbers, all-caps terms, and tools from the
// skills list (above all ones marked as not on her resume). It can't judge truth; it asks her to check.
export function factsCheck(doc, sourceText, skills = []) {
  const src = String(sourceText).replace(/\*\*/g, '');
  const srcLow = src.toLowerCase();
  const nums = new Set(src.match(/\d[\d.,]*%?\+?/g) || []);
  const out = [];
  const seen = new Set();
  const add = (where, kind, token, msg) => { const k = token.toLowerCase(); if (seen.has(k)) return; seen.add(k); out.push({ where, kind, token, message: msg }); };
  const skillRes = skills.map((s) => ({ ...s, re: new RegExp(s.pattern, s.caseSensitive ? '' : 'i') }));
  const visit = (where, text) => {
    const t = String(text || '').replace(/\*\*/g, '');
    // Skills first, so a tool marked as not on her resume gets that message rather than the generic one.
    for (const s of skillRes) {
      if (s.re.test(t) && !s.re.test(src)) {
        add(where, s.has === false ? 'gap' : 'term', s.key, s.has === false
          ? `${s.key} is listed as not on your resume. Only add it if you've really used it.`
          : `${s.key} isn't in your original resume. Keep it only if it's true.`);
      }
    }
    for (const n of t.match(/\d[\d.,]*%?\+?/g) || []) {
      const core = n.replace(/[.,]+$/, '');
      if (!nums.has(core) && !nums.has(n) && !srcLow.includes(core.toLowerCase())) add(where, 'number', core, `"${core}" isn't in your original resume. Only keep it if it's true and you can explain it.`);
    }
    for (const a of t.match(/\b[A-Z][A-Z0-9&/+.-]{1,}\b/g) || []) {
      if (!src.includes(a)) add(where, 'term', a, `"${a}" isn't in your original resume. Keep it only if you've really used it.`);
    }
  };
  visit('Header', `${doc.role} ${(doc.tools || []).join(' ')}`);
  visit('Summary', doc.summary);
  for (const x of doc.experience) {
    if (x.hidden) continue;
    visit(x.title, `${x.title} ${x.org} ${x.when}`);
    for (const b of x.bullets) if (!b.hidden) visit(x.title, b.text);
  }
  for (const p of doc.projects) if (!p.hidden) visit('Projects', p.text);
  for (const s of doc.skills) if (!s.hidden) visit('Skills', s.text);
  for (const e of doc.education) if (!e.hidden) visit('Education', `${e.head} ${e.when} ${e.note || ''}`);
  for (const z of doc.extras) if (!z.hidden) visit('Extras', z.text);
  return out;
}

// ---------- names ----------
const part = (s, max) => {
  let t = String(s || '').replace(/\([^)]*\)/g, ' ').replace(/&/g, 'and').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (t.length > max) t = t.slice(0, max).replace(/-[^-]*$/, '') || t.slice(0, max);
  return t;
};
// <First>_<Last>_Resume_AEG-Worldwide_Data-Analyst: her own file name plus the employer and the role.
export function fileBase(name, company, title) {
  const who = String(name || 'Resume').trim().replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return [`${who}_Resume`, part(company, 30), part(title, 40)].filter(Boolean).join('_');
}
export function safeFileName(s, ext) {
  const base = String(s || '').replace(/\.(pdf|docx|txt)$/i, '').replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 120) || 'Resume';
  return `${base}.${ext}`;
}

// ---------- HTML (same design as her build.mjs) ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const link = (l) => (l.href ? `<a href="${esc(l.href)}">${esc(l.text)}</a>` : esc(l.text));
const STYLE = `
  @page { size: Letter; margin: 0.55in 0.6in 0.5in; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font: 10.5pt/1.32 Calibri, "Segoe UI", Arial, sans-serif; color: #1c1a18; }
  a { color: inherit; text-decoration: none; }
  header { border-bottom: 1.5pt solid #${ACCENT}; padding-bottom: 6pt; margin-bottom: 7pt; }
  h1 { font: 600 22pt/1.05 Georgia, "Palatino Linotype", serif; margin: 0 0 3pt; }
  .role { font-size: 11pt; margin: 0 0 3pt; }
  .role b { color: #${ACCENT}; }
  .contact { margin: 0; color: #3d3935; }
  .summary { margin: 0 0 4pt; }
  h2 { font: 700 9.5pt/1.2 Calibri, "Segoe UI", Arial, sans-serif; text-transform: uppercase; color: #${ACCENT}; margin: 9pt 0 4pt; padding-bottom: 2pt; border-bottom: 0.6pt solid #d9d2c8; }
  .item { margin: 0 0 5pt; }
  .head { display: flex; justify-content: space-between; gap: 12pt; align-items: baseline; }
  .head .when { white-space: nowrap; color: #3d3935; }
  .org { color: #3d3935; }
  ul { margin: 2pt 0 0; padding-left: 13pt; }
  li { margin: 0 0 1.5pt; }
  li::marker { color: #${ACCENT}; }
  p { margin: 0 0 2.5pt; }
  .skills p { margin: 0 0 1.5pt; }
`;
// screen: true adds a paper look and a line where the first page ends (preview only, never in the PDF).
export function renderHTML(r, { screen = false } = {}) {
  const roleLine = [r.role ? `<b>${esc(r.role)}</b>` : '', ...r.tools.map(esc)].filter(Boolean).join(' &middot; ');
  const sec = (title, body) => (body ? `<h2>${title}</h2>\n${body}` : '');
  const screenCss = screen ? `
  @media screen {
    html { background: #efe9e4; }
    body { width: 8.5in; min-height: 11in; margin: 16px auto; padding: 0.55in 0.6in 0.5in; background: #fff; box-shadow: 0 2px 14px rgba(80,40,50,.18); position: relative; }
    #pagebreak { position: absolute; left: 0; right: 0; top: calc(0.55in + 9.95in); border-top: 2px dashed #e86a9a; }
    #pagebreak span { position: absolute; right: 8px; top: -18px; font: 11px/1 "Segoe UI", sans-serif; color: #c23d72; background: #fff; padding: 2px 6px; border-radius: 6px; }
    .flash { background: #ffe3ef; transition: background 1.2s; }
  }` : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(r.name)} - Resume</title>
<style>${STYLE}${screenCss}</style></head>
<body>${screen ? '<div id="content">' : ''}
<header>
  <h1>${esc(r.name)}</h1>
  ${roleLine ? `<p class="role">${roleLine}</p>` : ''}
  <p class="contact">${r.contact.map(link).join(' &middot; ')}</p>
</header>
${r.summary ? `<p class="summary">${md(r.summary)}</p>` : ''}
${sec('Experience', r.experience.map((j) => `<div class="item">
  <div class="head"><span><b>${esc(j.title)}</b>${j.org ? `, <span class="org">${esc(j.org)}</span>` : ''}</span><span class="when">${esc(j.when)}</span></div>
  ${j.bullets.length ? `<ul>${j.bullets.map((b) => `<li>${md(b)}</li>`).join('')}</ul>` : ''}
</div>`).join('\n'))}
${sec('Projects', r.projects.length ? `<ul>${r.projects.map((p) => `<li>${md(p.text)}${p.link ? ` <a href="${esc(p.link.href)}"><u>${esc(p.link.text)}</u></a>` : ''}</li>`).join('')}</ul>` : '')}
${sec('Skills', r.skills.length ? `<div class="skills">${r.skills.map((s) => `<p>${md(s)}</p>`).join('')}</div>` : '')}
${sec('Education', r.education.map((e) => `<div class="item">
  <div class="head"><span>${md(e.head)}</span><span class="when">${esc(e.when)}</span></div>${e.note ? `\n  <p>${md(e.note)}</p>` : ''}
</div>`).join('\n'))}
${r.extras.map((x) => `<p>${md(x)}</p>`).join('\n')}
${screen ? '</div><div id="pagebreak"><span>page 1 ends here</span></div>' : ''}</body></html>
`;
}

// ---------- plain text (for application forms with a text box) ----------
export function renderText(r) {
  const p = (s) => String(s).replace(/\*\*/g, '');
  const L = [r.name, [r.role, ...r.tools].filter(Boolean).join(' · '), r.contact.map((c) => c.text).join(' · '), ''];
  if (r.summary) L.push(p(r.summary), '');
  if (r.experience.length) {
    L.push('EXPERIENCE');
    for (const j of r.experience) { L.push(`${j.title}${j.org ? `, ${j.org}` : ''} | ${j.when}`); for (const b of j.bullets) L.push(`• ${p(b)}`); L.push(''); }
  }
  if (r.projects.length) { L.push('PROJECTS'); for (const x of r.projects) L.push(`• ${p(x.text)}${x.link ? ` ${x.link.text}` : ''}`); L.push(''); }
  if (r.skills.length) { L.push('SKILLS'); for (const s of r.skills) L.push(p(s).replace(/\s{2,}·\s{2,}/g, ' · ')); L.push(''); }
  if (r.education.length) { L.push('EDUCATION'); for (const e of r.education) { L.push(`${p(e.head)} | ${e.when}`); if (e.note) L.push(p(e.note)); } L.push(''); }
  for (const x of r.extras) L.push(p(x));
  return `${L.join('\n').trim()}\n`;
}

// ---------- Word (same layout as build.mjs) ----------
// docx: the "docx" package (Node: her resume folder's copy; browser: the vendored build of the same version).
// Returns a docx Document; Node packs it with Packer.toBuffer, the browser with Packer.toBlob.
export function buildDocx(docx, r) {
  const { Document, Paragraph, TextRun, ExternalHyperlink, AlignmentType, LevelFormat, BorderStyle, TabStopType } = docx;
  const FONT = 'Calibri';
  const SIZE = 21;
  const runs = (s, extra = {}) => String(s).split(/(\*\*.+?\*\*)/).filter(Boolean).map((t) => (t.startsWith('**')
    ? new TextRun({ text: t.slice(2, -2), bold: true, font: FONT, size: SIZE, ...extra }) : new TextRun({ text: t, font: FONT, size: SIZE, ...extra })));
  const hyper = (l, extra = {}) => new ExternalHyperlink({ link: l.href, children: [new TextRun({ text: l.text, font: FONT, size: SIZE, ...extra })] });
  const RIGHT_TAB = [{ type: TabStopType.RIGHT, position: 10512 }];
  const heading = (text) => new Paragraph({
    spacing: { before: 180, after: 80 }, keepNext: true,
    border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D9D2C8', space: 2 } },
    children: [new TextRun({ text: text.toUpperCase(), bold: true, font: FONT, size: 19, color: ACCENT })],
  });
  const bullet = (children) => new Paragraph({ numbering: { reference: 'dots', level: 0 }, spacing: { after: 30 }, children });
  const headLine = (left, when) => new Paragraph({ tabStops: RIGHT_TAB, spacing: { after: 30 }, keepNext: true, children: [...left, new TextRun({ text: `\t${when}`, font: FONT, size: SIZE, color: '3D3935' })] });
  const contactRuns = [];
  r.contact.forEach((c, i) => {
    if (i) contactRuns.push(new TextRun({ text: ' · ', font: FONT, size: SIZE, color: '3D3935' }));
    contactRuns.push(c.href ? hyper(c, { color: '3D3935' }) : new TextRun({ text: c.text, font: FONT, size: SIZE, color: '3D3935' }));
  });
  const body = [
    new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text: r.name, font: 'Georgia', size: 44, bold: true })] }),
    new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text: r.role, bold: true, color: ACCENT, font: FONT, size: 22 }), new TextRun({ text: r.tools.length ? `${r.role ? ' · ' : ''}${r.tools.join(' · ')}` : '', font: FONT, size: 22 })] }),
    new Paragraph({ spacing: { after: 100 }, border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: ACCENT, space: 6 } }, children: contactRuns }),
    ...(r.summary ? [new Paragraph({ spacing: { after: 60 }, children: runs(r.summary) })] : []),
    ...(r.experience.length ? [heading('Experience')] : []),
    ...r.experience.flatMap((j) => [
      headLine([new TextRun({ text: j.title, bold: true, font: FONT, size: SIZE }), new TextRun({ text: j.org ? `, ${j.org}` : '', font: FONT, size: SIZE, color: '3D3935' })], j.when),
      ...j.bullets.map((b) => bullet(runs(b))),
      new Paragraph({ spacing: { after: 40 }, children: [] }),
    ]),
    ...(r.projects.length ? [heading('Projects')] : []),
    ...r.projects.map((p) => bullet([...runs(p.text), ...(p.link ? [new TextRun({ text: ' ', font: FONT, size: SIZE }), hyper(p.link, { underline: {} })] : [])])),
    ...(r.skills.length ? [heading('Skills')] : []),
    ...r.skills.map((s) => new Paragraph({ spacing: { after: 20 }, children: runs(s) })),
    ...(r.education.length ? [heading('Education')] : []),
    ...r.education.flatMap((e) => [headLine(runs(e.head), e.when), ...(e.note ? [new Paragraph({ spacing: { after: 40 }, children: runs(e.note) })] : [])]),
    ...r.extras.map((x) => new Paragraph({ spacing: { after: 30 }, children: runs(x) })),
  ];
  const doc = new Document({
    creator: r.name, title: `${r.name} Resume`,
    styles: { default: { document: { run: { font: FONT, size: SIZE } } } },
    numbering: { config: [{ reference: 'dots', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 260, hanging: 200 } }, run: { color: ACCENT } } }] }] },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 792, bottom: 720, left: 864, right: 864 } } }, children: body }],
  });
  return doc;
}

// ---------- cover letter (Dec 15, 2026: asked for by the job seeker) ----------
// The letter text is plain paragraphs (blank line between them) from the prep packet's "Cover letter" section, edited
// by her and saved with the job's tailor draft. The files add her name and contact line from the job's resume version
// and today's date; nothing else is added.
export const letterParas = (text) => String(text || '').replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
export const letterDate = (d = new Date()) => d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
export function letterFileBase(name, company) {
  const n = String(name || 'Cover').trim().replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const c = String(company || '').replace(/\([^)]*\)/g, ' ').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return `${n}_Cover_Letter${c ? `_${c}` : ''}`;
}
// Numbers, capitalized terms and tools in the letter that her resume doesn't show; the company and job title count
// as known (the letter names them).
export function letterCheck(text, sourceText, skills = [], known = '') {
  const doc = { role: '', tools: [], summary: String(text || ''), experience: [], projects: [], skills: [], education: [], extras: [] };
  return factsCheck(doc, `${sourceText}\n${known}`, skills).map((f) => ({ ...f, where: 'Cover letter' }));
}
export function renderLetterHTML(r, text, { date = letterDate() } = {}) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(r.name)} - Cover letter</title>
<style>${STYLE}
  .letter p { margin: 0 0 11pt; line-height: 1.45; }
  .letter .date { margin: 14pt 0 16pt; }
</style></head>
<body>
<header>
  <h1>${esc(r.name)}</h1>
  <p class="contact">${r.contact.map(link).join(' &middot; ')}</p>
</header>
<div class="letter">
<p class="date">${esc(date)}</p>
${letterParas(text).map((p) => `<p>${md(p).replace(/\n/g, '<br>')}</p>`).join('\n')}
</div>
</body></html>`;
}
export function renderLetterText(r, text, { date = letterDate() } = {}) {
  return `${r.name}\n${r.contact.map((c) => c.text).join(' · ')}\n\n${date}\n\n${letterParas(text).join('\n\n')}\n`;
}
export function buildLetterDocx(docx, r, text, { date = letterDate() } = {}) {
  const { Document, Paragraph, TextRun, ExternalHyperlink, BorderStyle } = docx;
  const FONT = 'Calibri';
  const SIZE = 22;
  const contactRuns = [];
  r.contact.forEach((c, i) => {
    if (i) contactRuns.push(new TextRun({ text: ' · ', font: FONT, size: 21, color: '3D3935' }));
    contactRuns.push(c.href ? new ExternalHyperlink({ link: c.href, children: [new TextRun({ text: c.text, font: FONT, size: 21, color: '3D3935' })] })
      : new TextRun({ text: c.text, font: FONT, size: 21, color: '3D3935' }));
  });
  const para = (p) => new Paragraph({ spacing: { after: 200, line: 300 },
    children: p.split('\n').flatMap((line, i) => [...(i ? [new TextRun({ break: 1 })] : []),
      ...line.split(/(\*\*.+?\*\*)/).filter(Boolean).map((t) => new TextRun({ text: t.replace(/^\*\*|\*\*$/g, ''), bold: t.startsWith('**'), font: FONT, size: SIZE }))]) });
  return new Document({
    creator: r.name, title: `${r.name} Cover letter`,
    styles: { default: { document: { run: { font: FONT, size: SIZE } } } },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1080, bottom: 1080, left: 1224, right: 1224 } } }, children: [
      new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text: r.name, font: 'Georgia', size: 44, bold: true })] }),
      new Paragraph({ spacing: { after: 240 }, border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: ACCENT, space: 6 } }, children: contactRuns }),
      new Paragraph({ spacing: { after: 280 }, children: [new TextRun({ text: date, font: FONT, size: SIZE })] }),
      ...letterParas(text).map(para),
    ] }],
  });
}
