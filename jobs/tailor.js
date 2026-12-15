// Resume tailor and "My resumes": the browser side. Loaded before app.js, which owns $, api, esc, toast and the router.
// Files: the desktop serves the PDF/Word it made; the web door makes them in the browser (DATA.deliver, data-dl links).
// Her main resume (content.mjs) is never changed: each job gets its own working copy and numbered versions.
'use strict';

// ---------- ops on a resume doc (same set as lib/resume-tailor.mjs) ----------
const TD = {
  find(doc, id) {
    for (const x of doc.experience) { if (x.id === id) return x; const b = x.bullets.find((y) => y.id === id); if (b) return b; }
    return [...doc.contact, ...doc.projects, ...doc.skills, ...doc.education, ...doc.extras].find((i) => i.id === id) || null;
  },
  list(doc, key) { return key === 'projects' ? doc.projects : key === 'skills' ? doc.skills : doc.experience.find((x) => x.id === key)?.bullets || null; },
  split(t) { const i = t.indexOf(':'); return i < 0 ? [t, ''] : [t.slice(0, i), t.slice(i + 1)]; },
  get(doc, target) {
    const [kind, key] = TD.split(target);
    if (kind === 'order') return TD.list(doc, key)?.map((x) => x.id) ?? null;
    if (kind === 'tools') return [...doc.tools];
    if (kind === 'text') return key === 'summary' || key === 'role' ? doc[key] : TD.find(doc, key)?.text ?? null;
    if (kind === 'hidden') return !!TD.find(doc, key)?.hidden;
    return null;
  },
  set(doc, target, value) {
    const [kind, key] = TD.split(target);
    if (kind === 'order') {
      const arr = TD.list(doc, key);
      if (!arr) return;
      const by = new Map(arr.map((x) => [x.id, x]));
      const next = value.filter((id) => by.has(id)).map((id) => by.get(id));
      for (const x of arr) if (!next.includes(x)) next.push(x);
      arr.splice(0, arr.length, ...next);
    } else if (kind === 'tools') doc.tools = [...value];
    else if (kind === 'text') { if (key === 'summary' || key === 'role') doc[key] = String(value); else { const it = TD.find(doc, key); if (it) it.text = String(value); } }
    else if (kind === 'hidden') { const it = TD.find(doc, key); if (it) { if (value) it.hidden = true; else delete it.hidden; } }
  },
  applied: (doc, ops) => ops.every((o) => JSON.stringify(TD.get(doc, o.target)) === JSON.stringify(o.value)),
};
const T = { doc: null, data: null, undo: [], prev: {}, saveTimer: null, prevTimer: null, mode: 'edit', snapAt: 0, letter: '', letterOwn: false, letterTimer: null };

function flushTailor() {
  if (T.saveTimer) { clearTimeout(T.saveTimer); T.saveTimer = null; saveTailor(); }
}
function snapshot() {
  const now = Date.now();
  if (now - T.snapAt < 1500 && T.undo.length) return; // one undo step per burst of typing
  T.snapAt = now;
  T.undo.push(JSON.stringify(T.doc));
  if (T.undo.length > 60) T.undo.shift();
  const u = $('#t-undo'); if (u) u.disabled = false;
}
function changed(structural) {
  clearTimeout(T.saveTimer);
  T.saveTimer = setTimeout(() => { T.saveTimer = null; saveTailor(); }, 700);
  clearTimeout(T.prevTimer);
  T.prevTimer = setTimeout(renderPreview, structural ? 50 : 350);
  setStatus('Saving…');
  if (structural) renderEditor();
  renderSuggestions();
  renderCity();
}
async function saveTailor() {
  const { stamp, id } = T;
  try {
    const r = await api('/api/tailor/save', { stamp, id, doc: T.doc, cityAuto: T.data.draft.cityAuto || null, ...(T.letterOwn ? { letter: T.letter } : {}) });
    if (T.id !== id) return;
    T.data.facts = r.facts;
    setStatus(`Saved ✓ ${new Date(r.savedAt).toLocaleTimeString('en-US', { timeStyle: 'short' })}`);
    renderFacts();
  } catch (e) { setStatus('Not saved'); toast(e.message, true); }
}
const setStatus = (s) => { const el = $('#t-status'); if (el) el.textContent = s; };

// ---------- the tailor page ----------
async function tailor(stamp, id) {
  T.stamp = stamp; T.id = id; T.undo = []; T.prev = {};
  const d = T.data = await api(`/api/tailor?stamp=${enc(stamp)}&id=${enc(id)}`);
  T.doc = JSON.parse(JSON.stringify(d.draft.doc));
  const j = d.job;
  view.innerHTML = `<a class="back" href="#/job/${enc(stamp)}/${enc(id)}/prep">← Back to the role</a>
    <div class="t-head"><div><h1>✂️ Tailor your resume</h1>
      <div class="muted">for <b>${esc(j.title)}</b> at <b>${esc(j.company)}</b> · starting from
        <select id="t-base" class="text" style="width:auto;display:inline-block;padding:4px 10px">${d.bases.map((b) => `<option value="${esc(b.ref)}" ${b.ref === d.draft.base?.ref ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}</select></div></div>
      <div class="t-save"><span id="t-status" class="chip">${d.draft.saved ? `Saved ✓ ${esc(when(d.draft.savedAt))}` : 'Nothing changed yet'}</span><div class="hint">Your main resume is never changed.</div></div></div>
    <div id="t-city"></div>
    ${j.hasText ? '' : stamp === 'manual' ? '<div class="note" style="margin:10px 0">You added this role without the posting text, so there are no posting-based suggestions. Edit your resume freely; the fact check still works.</div>' : '<div class="note" style="margin:10px 0">This run didn\'t save the posting text, so suggestions are based on the title only. Run Find my jobs again for full suggestions.</div>'}
    <div class="tailor">
      <aside class="t-side">
        <div class="card"><h3>💡 Suggestions for this job</h3>
          <p class="hint" style="margin-top:0">Apply one to try it; press it again to undo. ⚙️ suggestions only move or hide your own lines. ✍️ ones come from Claude's prep packet.</p>
          <div class="row" style="margin-bottom:10px"><button class="btn small" id="t-all">Apply all suggestions</button></div>
          <div id="t-sugs"></div></div>
        <div class="card" id="t-facts"></div>
        <div class="card"><h3>🌱 Don't add these</h3><p class="hint" style="margin-top:0">Asked for, not on your resume. Gaps stay gaps; be ready to talk about them instead.</p>
          <ul class="t-gaps">${(d.gaps.length ? d.gaps : ['No gaps found by code.']).map((g) => `<li>${esc(g)}</li>`).join('')}</ul>
          ${d.notes.length ? `<div class="hint">${d.notes.map(esc).join('<br>')}</div>` : ''}</div>
      </aside>
      <section class="t-main mode-${T.mode}">
        <div class="t-toolbar"><div class="segmented t-modes"><button type="button" data-mode="edit" class="${T.mode === 'edit' ? 'on' : ''}">✏️ Edit</button><button type="button" data-mode="preview" class="${T.mode === 'preview' ? 'on' : ''}">👀 Preview</button></div>
          <button class="btn ghost small" id="t-undo" disabled>↶ Undo</button><span id="t-fit" class="chip"></span></div>
        <div class="t-panes"><div id="t-edit"></div>
          <div id="t-prev"><div class="t-frame-wrap"><iframe id="t-frame" title="Resume preview"></iframe></div></div></div>
        <div class="card t-export"><h3>📥 Download for the application</h3>
          <label class="small"><b>File name</b> <span class="muted">(what the employer sees)</span><input class="text" id="t-name" value="${esc(d.fileBase)}"></label>
          <div class="row" style="margin-top:10px"><button class="btn" data-export="pdf">⬇️ PDF</button><button class="btn soft" data-export="docx">⬇️ Word (.docx)</button><button class="btn ghost" data-export="txt">📋 Copy as text</button></div>
          <div class="hint">PDF for most portals; Word when a portal asks for .docx; text for forms with a box to paste into. Each download saves a numbered version for this job.</div>
          <div id="t-versions"></div></div>
        <div class="card t-letter" id="t-letter"></div>
      </section>
    </div>`;
  renderEditor(); renderSuggestions(); renderFacts(); renderVersions(); renderPreview(); renderCity(); renderLetter();
  window.scrollTo(0, 0);
  requestAnimationFrame(regrow);
  $('#t-base').onchange = async (e) => {
    const opt = e.target.selectedOptions[0];
    if (!confirm(`Start this job's resume over from "${opt.textContent}"? Your current draft is kept as a copy.`)) { e.target.value = T.data.draft.base?.ref || 'main'; return; }
    try { flushTailor(); await api('/api/tailor/base', { stamp, id, ref: e.target.value }); toast('Started over ✓'); tailor(stamp, id); }
    catch (err) { toast(err.message, true); }
  };
  $('#t-all').onclick = applyAll;
  $('#t-city').onclick = (e) => { const b = e.target.closest('[data-city]'); if (b) setCity(b.dataset.city); };
  $('#t-undo').onclick = () => { if (!T.undo.length) return; T.doc = JSON.parse(T.undo.pop()); T.snapAt = 0; $('#t-undo').disabled = !T.undo.length; changed(true); };
  for (const b of $$('[data-mode]')) b.onclick = () => { T.mode = b.dataset.mode; $('.t-main').className = `t-main mode-${T.mode}`; $$('[data-mode]').forEach((x) => x.classList.toggle('on', x === b)); fitFrame(); };
  for (const b of $$('[data-export]')) b.onclick = () => exportAs(b.dataset.export, b);
  $('#t-sugs').onclick = (e) => { const b = e.target.closest('[data-apply]'); if (b) toggleSuggestion(b.dataset.apply); };
  const ed = $('#t-edit');
  ed.addEventListener('focusin', (e) => { if (e.target.matches('[data-f]')) snapshot(); });
  ed.addEventListener('input', onEditInput);
  ed.addEventListener('click', onEditClick);
  window.onresize = () => { fitFrame(); regrow(); };
}

// ---------- her header city follows the job (lib/resume-tailor.mjs cityFollowsJob) ----------
// The server sets it once per role; the button puts her own city back and it stays (the record travels with each save).
function renderCity() {
  const box = $('#t-city'), c = T.data.city;
  if (!box) return;
  const it = c ? TD.find(T.doc, c.itemId) : null;
  const now = it ? String(it.text).trim() : '';
  const back = c?.from && c.from !== c.to ? c.from : null;
  if (!c || !it || (now === c.to && !back)) { box.innerHTML = ''; return; }
  box.innerHTML = now === c.to
    ? `<div class="note t-city">📍 City set to <b>${esc(c.to)}</b> for this ${esc(c.why)} (your resume said ${esc(back)}). <button class="btn ghost small" data-city="undo">↶ Keep ${esc(back)}</button></div>`
    : `<div class="note t-city">📍 Your header says <b>${esc(now)}</b>; this is ${/^(LA|[AEIOU])/i.test(c.why) ? 'an' : 'a'} ${esc(c.why)}. <button class="btn ghost small" data-city="apply">Use ${esc(c.to)}</button></div>`;
}
function setCity(how) {
  const c = T.data.city;
  if (!c) return;
  const back = c.from && c.from !== c.to ? c.from : null;
  if (how === 'undo' && !back) return;
  snapshot();
  TD.set(T.doc, `text:${c.itemId}`, how === 'undo' ? back : c.to);
  // The record says this role's city was set once; whatever she picks now stays.
  T.data.draft.cityAuto = { to: c.to, from: c.from || '', at: new Date().toISOString() };
  T.snapAt = 0;
  changed(true);
  renderCity();
  toast(how === 'undo' ? `City back to ${back}` : `City set to ${c.to}`);
}

// ---------- editor ----------
const srcItem = (id) => (T.data.draft.source ? TD.find(T.data.draft.source, id) : null);
function ta(field, value, cls = '') { return `<textarea class="t-ta ${cls}" data-f="${field}" rows="1" spellcheck="true">${esc(value)}</textarea>`; }
function itemTools(it, { move = true, isNew = false } = {}) {
  const src = srcItem(it.id);
  const changedText = src && src.text !== undefined && src.text !== it.text;
  return `<span class="t-tools">${move ? `<button class="t-ic" data-move="${it.id}" data-dir="-1" title="Move up">↑</button><button class="t-ic" data-move="${it.id}" data-dir="1" title="Move down">↓</button>` : ''}
    <button class="t-ic" data-hide="${it.id}" title="${it.hidden ? 'Show it again' : 'Hide it in this version'}">${it.hidden ? '🙈' : '👁️'}</button>
    ${changedText ? `<button class="t-ic" data-revert="${it.id}" title="Put back your original words">↺</button>` : ''}
    ${isNew ? `<button class="t-ic" data-drop="${it.id}" title="Remove this line you added">✕</button>` : ''}</span>`;
}
function lineRow(it, opts = {}) {
  const src = srcItem(it.id);
  const isNew = !src;
  const ch = isNew ? 'new' : src.text !== it.text ? 'changed' : '';
  return `<div class="t-line ${it.hidden ? 'off' : ''} ${ch}" data-id="${it.id}">${ta(`text:${it.id}`, it.text)}${itemTools(it, { ...opts, isNew })}
    ${ch === 'changed' ? '<div class="t-flag">changed</div>' : ch === 'new' ? '<div class="t-flag">added by you</div>' : ''}</div>`;
}
function renderEditor() {
  const d = T.doc, box = $('#t-edit');
  if (!box) return;
  const y = window.scrollY;
  const s = T.data.draft.source || {};
  const ch = (a, b) => (a !== b ? ' changed' : '');
  box.innerHTML = `<div class="card t-sheet">
    <div class="t-sec"><div class="t-sec-h">Header</div>
      <input class="text t-name-in" data-f="name" value="${esc(d.name)}" aria-label="Name">
      <div class="t-grid2"><label class="small">Headline<input class="text${ch(d.role, s.role)}" data-f="role" value="${esc(d.role)}"></label>
        <label class="small" title="Separate the tools with ·">Tools in the headline<input class="text${ch(d.tools.join(' · '), (s.tools || []).join(' · '))}" data-f="tools" value="${esc(d.tools.join(' · '))}"></label></div>
      <div class="t-contacts">${d.contact.map((c) => `<span class="t-contact ${c.hidden ? 'off' : ''}"><input class="text${ch(c.text, srcItem(c.id)?.text)}" data-f="text:${c.id}" value="${esc(c.text)}" aria-label="Contact"><button class="t-ic" data-hide="${c.id}" title="${c.hidden ? 'Show' : 'Hide in this version'}">${c.hidden ? '🙈' : '👁️'}</button></span>`).join('')}</div></div>
    <div class="t-sec"><div class="t-sec-h">Summary ${d.summary !== s.summary ? '<button class="t-ic" data-revert="summary" title="Put back your original summary">↺</button>' : ''}</div>${ta('text:summary', d.summary, d.summary !== s.summary ? 'changed' : '')}</div>
    <div class="t-sec"><div class="t-sec-h">Experience</div>
      ${d.experience.map((x) => `<div class="t-role ${x.hidden ? 'off' : ''}">
        <div class="t-role-h"><input class="text" data-f="x:${x.id}:title" value="${esc(x.title)}" aria-label="Job title"><input class="text" data-f="x:${x.id}:org" value="${esc(x.org)}" aria-label="Employer">
          <input class="text t-when" data-f="x:${x.id}:when" value="${esc(x.when)}" aria-label="Dates"><button class="t-ic" data-hide="${x.id}" title="${x.hidden ? 'Show this role' : 'Hide this role'}">${x.hidden ? '🙈' : '👁️'}</button></div>
        ${x.bullets.map((b) => lineRow(b)).join('')}
        <button class="t-add" data-add="${x.id}">+ add a line</button></div>`).join('')}</div>
    <div class="t-sec"><div class="t-sec-h">Projects</div>${d.projects.map((p) => lineRow(p)).join('')}</div>
    <div class="t-sec"><div class="t-sec-h">Skills</div>${d.skills.map((x) => lineRow(x)).join('')}</div>
    <div class="t-sec"><div class="t-sec-h">Education</div>
      ${d.education.map((e) => `<div class="t-role ${e.hidden ? 'off' : ''}"><div class="t-role-h"><input class="text" data-f="e:${e.id}:head" value="${esc(e.head)}" aria-label="School and degree"><input class="text t-when" data-f="e:${e.id}:when" value="${esc(e.when)}" aria-label="Year"><button class="t-ic" data-hide="${e.id}">${e.hidden ? '🙈' : '👁️'}</button></div>
        ${e.note !== undefined ? ta(`e:${e.id}:note`, e.note || '') : ''}</div>`).join('')}</div>
    ${d.extras.length ? `<div class="t-sec"><div class="t-sec-h">Extras</div>${d.extras.map((x) => lineRow(x, { move: false })).join('')}</div>` : ''}
    <p class="hint">Text in **double stars** is bold. A pink edge marks what's different from where you started; ↺ puts your words back.</p></div>`;
  for (const t of $$('textarea.t-ta', box)) grow(t);
  window.scrollTo(0, y);
}
// Text boxes as tall as their text: CSS field-sizing where the browser has it, else measured (and re-measured on resize).
const AUTO_SIZE = !!window.CSS?.supports?.('field-sizing', 'content');
const grow = (t) => { if (AUTO_SIZE) return; t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };
const regrow = () => $$('textarea.t-ta').forEach(grow);
function onEditInput(e) {
  const el = e.target, f = el.dataset.f;
  if (!f) return;
  if (el.tagName === 'TEXTAREA') grow(el);
  const d = T.doc, v = el.value;
  let m;
  if (f === 'name') d.name = v;
  else if (f === 'role') d.role = v;
  else if (f === 'tools') d.tools = v.split(/\s*[·|]\s*/).map((x) => x.trim()).filter(Boolean);
  else if ((m = f.match(/^x:(\w+):(title|org|when)$/))) { const x = d.experience.find((r) => r.id === m[1]); if (x) x[m[2]] = v; }
  else if ((m = f.match(/^e:(\w+):(head|when|note)$/))) { const x = d.education.find((r) => r.id === m[1]); if (x) x[m[2]] = v; }
  else if (f.startsWith('text:')) TD.set(d, f, v);
  const row = el.closest('.t-line');
  if (row) {
    const src = srcItem(row.dataset.id);
    row.classList.toggle('changed', !!src && src.text !== v);
  }
  changed(false);
}
function onEditClick(e) {
  const b = e.target.closest('[data-move],[data-hide],[data-revert],[data-add],[data-drop]');
  if (!b) return;
  snapshot(); T.snapAt = 0;
  const d = T.doc;
  if (b.dataset.move) {
    const id = b.dataset.move, dir = Number(b.dataset.dir);
    const lists = [...d.experience.map((x) => x.bullets), d.projects, d.skills, d.extras];
    const arr = lists.find((l) => l.some((i) => i.id === id));
    const i = arr.findIndex((x) => x.id === id), k = i + dir;
    if (k < 0 || k >= arr.length) return;
    [arr[i], arr[k]] = [arr[k], arr[i]];
  }
  if (b.dataset.hide) { const it = TD.find(d, b.dataset.hide); if (it) { if (it.hidden) delete it.hidden; else it.hidden = true; } }
  if (b.dataset.revert) {
    const src = T.data.draft.source;
    if (b.dataset.revert === 'summary') d.summary = src.summary;
    else { const it = TD.find(d, b.dataset.revert), s = TD.find(src, b.dataset.revert); if (it && s) it.text = s.text; }
  }
  if (b.dataset.add) {
    const x = d.experience.find((r) => r.id === b.dataset.add);
    if (x.bullets.length >= 12) return toast('12 lines is the most for one role.', true);
    x.bullets.push({ id: `n${Date.now().toString(36)}`, text: '' });
    toast("Write only what's true. The fact check will ask about anything new.");
  }
  if (b.dataset.drop) for (const x of d.experience) x.bullets = x.bullets.filter((y) => y.id !== b.dataset.drop);
  changed(true);
  if (b.dataset.add) { const last = $$(`[data-f^="text:n"]`).pop(); last?.focus(); }
}

// ---------- suggestions ----------
function showHTML(s) {
  const sh = s.show || {};
  if (sh.type === 'order') return `<ol class="t-show">${sh.items.map((i) => `<li class="${i.up ? 'up' : ''}">${i.up ? '⬆️ ' : ''}${esc(i.text)}</li>`).join('')}</ol>`;
  if (sh.type === 'lines') return `<div class="t-show"><div class="small muted">Now</div>${sh.before.map((l) => `<div class="t-was">${esc(l)}</div>`).join('')}<div class="small muted" style="margin-top:6px">After</div>${sh.after.map((l) => `<div class="t-is">${esc(l)}</div>`).join('')}</div>`;
  if (sh.type === 'text') return `<div class="t-show"><div class="t-was">${esc(sh.before)}</div><div class="t-is">${esc(sh.after)}</div></div>`;
  if (sh.type === 'list') return `<ul class="t-show">${sh.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
  return '';
}
function renderSuggestions() {
  const box = $('#t-sugs');
  if (!box) return;
  const list = T.data.suggestions;
  if (!list.length) { box.innerHTML = '<p class="muted">Nothing to suggest: your resume already leads with what this posting asks for. 🌸</p>'; return; }
  const open = new Set($$('details[data-s]', box).filter((x) => x.open).map((x) => x.dataset.s));
  box.innerHTML = list.map((s) => {
    const on = TD.applied(T.doc, s.ops);
    return `<div class="sug ${on ? 'on' : ''}"><div class="row" style="gap:6px"><span class="chip ${s.source === 'claude' ? 'ok' : 'lav'}">${s.source === 'claude' ? '✍️ Claude' : '⚙️ code'}</span>${s.optional ? '<span class="chip">optional</span>' : ''}</div>
      <div class="sug-t">${esc(s.title)}</div><div class="small muted">${esc(s.why)}</div>
      <details data-s="${esc(s.id)}" ${open.has(s.id) ? 'open' : ''}><summary class="small">See the change</summary>${showHTML(s)}</details>
      <button class="btn small ${on ? 'ghost' : ''}" data-apply="${esc(s.id)}">${on ? '✓ Applied · undo' : 'Apply'}</button></div>`;
  }).join('');
}
function toggleSuggestion(id) {
  const s = T.data.suggestions.find((x) => x.id === id);
  if (!s) return;
  snapshot(); T.snapAt = 0;
  if (TD.applied(T.doc, s.ops)) {
    const prev = T.prev[id], src = T.data.draft.source;
    s.ops.forEach((o, i) => TD.set(T.doc, o.target, prev ? prev[i] : TD.get(src, o.target)));
    delete T.prev[id];
  } else {
    T.prev[id] = s.ops.map((o) => TD.get(T.doc, o.target));
    for (const o of s.ops) TD.set(T.doc, o.target, o.value);
  }
  changed(true);
}
// Claude's suggestions first; a later one that touches the same lines is skipped.
function applyAll() {
  snapshot(); T.snapAt = 0;
  const touched = new Set();
  let n = 0;
  for (const s of T.data.suggestions) {
    if (s.optional || TD.applied(T.doc, s.ops) || s.ops.some((o) => touched.has(o.target))) { s.ops.forEach((o) => touched.add(o.target)); continue; }
    T.prev[s.id] = s.ops.map((o) => TD.get(T.doc, o.target));
    for (const o of s.ops) { TD.set(T.doc, o.target, o.value); touched.add(o.target); }
    n++;
  }
  changed(true);
  toast(n ? `Applied ${n} suggestion${n > 1 ? 's' : ''} ✨ Optional ones are left for you.` : 'Nothing left to apply.');
}

// ---------- fact check, preview, versions ----------
function renderFacts() {
  const box = $('#t-facts');
  if (!box) return;
  const f = T.data.facts || [];
  box.innerHTML = `<h3>🔎 Fact check</h3>${f.length
    ? `<p class="hint" style="margin-top:0">Things this version says that ${T.data.draft.base?.ref === 'main' ? 'your main resume doesn\'t' : 'the resume you started from doesn\'t'}. Keep them only if they're true.</p><ul class="t-gaps">${f.map((x) => `<li><b>${esc(x.token)}</b> <span class="muted small">(${esc(x.where)})</span><br><span class="small">${esc(x.message)}</span></li>`).join('')}</ul>`
    : '<p class="saved" style="margin:0">✓ Nothing new: every number and tool comes from your resume.</p>'}`;
}
async function renderPreview() {
  const fr = $('#t-frame');
  if (!fr) return;
  try {
    const { html } = await api('/api/tailor/preview', { doc: T.doc });
    fr.onload = () => { fitFrame(); measureFit(); };
    fr.srcdoc = html;
  } catch (e) { toast(e.message, true); }
}
function fitFrame() {
  const fr = $('#t-frame'), wrap = $('.t-frame-wrap');
  if (!fr || !wrap || !wrap.clientWidth) return;
  const scale = Math.min(1, wrap.clientWidth / 860);
  fr.style.transform = `scale(${scale})`;
  const h = fr.contentDocument?.documentElement.scrollHeight || 1100;
  fr.style.height = `${h}px`;
  wrap.style.height = `${Math.ceil(h * scale)}px`;
}
function measureFit() {
  const c = $('#t-frame')?.contentDocument?.getElementById('content'), out = $('#t-fit');
  if (!c || !out) return;
  const limit = Math.round(9.95 * 96), h = c.scrollHeight;
  T.pages = h <= limit ? 1 : 1 + Math.ceil((h - limit) / limit);
  out.className = `chip ${h <= limit ? 'ok' : 'gap'}`;
  out.textContent = h <= limit ? `✓ Fits on one page (${Math.round((100 * h) / limit)}% full)` : `⚠️ Runs onto page 2 by about ${Math.ceil((h - limit) / 18)} line${Math.ceil((h - limit) / 18) > 1 ? 's' : ''}`;
}
function versionLinks(folder, v, name) {
  const lab = { pdf: 'PDF', docx: 'Word', txt: 'Text' };
  const dl = (x) => `data-dl="${esc(`${folder}|${v.v}|${x}|${name || v.fileBase || ''}`)}"`;
  return v.files.map((x) => `<a href="/api/resume/download?f=${enc(`${folder}/v${v.v}.${x}`)}&name=${enc(name || v.fileBase || '')}" ${dl(x)}>${lab[x]}</a>`).join(' · ')
    + (v.files.includes('pdf') && window.DATA?.door !== 'web' ? ` · <a href="/api/resume/download?f=${enc(`${folder}/v${v.v}.pdf`)}&view=1" target="_blank" rel="noopener">open ↗</a>` : '');
}
function renderVersions() {
  const box = $('#t-versions'), d = T.data;
  if (!box) return;
  box.innerHTML = d.versions.length ? `<div class="t-vers"><b class="small">Saved versions for this job</b>${d.versions.map((v) => `<div class="small">v${v.v} · ${esc(when(v.savedAt))}${v.pages ? ` · ${v.pages} page${v.pages > 1 ? 's' : ''}` : ''} · ${versionLinks(d.folder, v)}</div>`).join('')}</div>` : '';
}
async function exportAs(format, btn) {
  flushTailor();
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = format === 'pdf' ? 'Making the PDF…' : 'Saving…';
  try {
    const r = await api('/api/tailor/export', { stamp: T.stamp, id: T.id, doc: T.doc, cityAuto: T.data.draft.cityAuto || null, format, name: $('#t-name').value, pages: T.pages ?? null });
    T.data.versions = r.versions;
    T.data.folder = r.file.split('/')[0];
    renderVersions();
    if (format === 'txt') {
      await navigator.clipboard.writeText(r.text).then(() => toast(`Copied as text 📋 (saved as v${r.version})`), () => toast('Copy did not work; use the Text link under Saved versions.', true));
    } else {
      await window.DATA.deliver(r, format);
      toast(`${r.reused ? 'Same as' : 'Saved as'} v${r.version} · ${r.downloadName}${r.pages ? ` · ${r.pages} page${r.pages > 1 ? 's' : ''}` : ''} ⬇️`);
      if (r.pages > 1) toast(`Heads-up: the PDF has ${r.pages} pages. Hide a line or two to fit one page.`, true);
    }
    S.jobData = null;
  } catch (e) { toast(e.message, true); }
  btn.disabled = false; btn.textContent = label;
}

// ---------- cover letter (Dec 15, 2026: asked for by the job seeker) ----------
// Claude's draft comes from the prep packet ("## Cover letter"), built only from facts on her resume. Once she edits
// it, her text is saved with this job's draft and synced like the resume. The files put her name, contact line and
// today's date on top.
const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
const countText = () => { const n = words(T.letter); return `${n} word${n === 1 ? '' : 's'}${n > 400 ? ' · long: about 250 to 350 fits one page' : ''}`; };
function renderLetter() {
  const box = $('#t-letter'), L = T.data.letter;
  if (!box) return;
  if (!L) { box.hidden = true; return; }
  T.letterOwn = typeof L.saved === 'string';
  T.letter = T.letterOwn ? L.saved : (L.claude || '');
  const hint = T.letterOwn ? 'Your letter for this job. It saves as you type.'
    : L.claude ? "Claude's draft for this job, built only from facts on your resume. Make it yours: rewrite it in your own voice before you send it. It saves as you type."
      : 'No draft for this role yet. Write your own here; it saves as you type, and the fact check and downloads work the same.';
  box.innerHTML = `<h3>✉️ Cover letter</h3>
    <p class="hint" style="margin-top:0">${esc(hint)}</p>
    <textarea id="t-l-text" class="text t-l-text" rows="16" spellcheck="true" placeholder="Dear Hiring Manager,">${esc(T.letter)}</textarea>
    <div class="row small t-l-bar"><span id="t-l-count" class="muted"></span><span id="t-l-status" class="muted"></span>
      <button class="btn ghost small" id="t-l-reset" ${L.claude && T.letterOwn && T.letter !== L.claude ? '' : 'hidden'}>↺ Back to Claude's draft</button></div>
    <div id="t-l-flags"></div>
    <label class="small"><b>File name</b> <span class="muted">(what the employer sees)</span><input class="text" id="t-l-name" value="${esc(L.fileBase || '')}"></label>
    <div class="row" style="margin-top:10px"><button class="btn" data-lexport="pdf">⬇️ PDF</button><button class="btn soft" data-lexport="docx">⬇️ Word (.docx)</button><button class="btn ghost" id="t-l-copy">📋 Copy the text</button></div>
    <div class="hint">Your name and contact line (from this job's resume) and today's date go at the top of the file. Copy the text for a form with a box to paste into.</div>
    <div id="t-l-versions"></div>`;
  renderLetterBits();
  const ta = $('#t-l-text');
  ta.addEventListener('input', () => {
    T.letter = ta.value; T.letterOwn = true;
    $('#t-l-reset').hidden = !(L.claude && T.letter !== L.claude);
    $('#t-l-count').textContent = countText();
    $('#t-l-status').textContent = 'Saving…';
    clearTimeout(T.letterTimer);
    T.letterTimer = setTimeout(saveLetter, 900);
  });
  $('#t-l-reset').onclick = () => {
    if (!confirm("Put Claude's draft back? Your edits to the letter are replaced.")) return;
    ta.value = L.claude; ta.dispatchEvent(new Event('input'));
  };
  $('#t-l-copy').onclick = async () => {
    await flushLetter();
    navigator.clipboard.writeText(T.letter).then(() => toast('Letter copied 📋'), () => toast('Copy did not work; select the text and copy it.', true));
  };
  for (const b of $$('[data-lexport]')) b.onclick = () => exportLetter(b.dataset.lexport, b);
}
function renderLetterBits() {
  const L = T.data.letter;
  $('#t-l-count').textContent = countText();
  const fl = L.flags || [];
  $('#t-l-flags').innerHTML = fl.length ? `<div class="note small" style="margin:8px 0"><b>Check before sending:</b><ul style="margin:4px 0 0 18px;padding:0">${fl.map((x) => `<li>${esc(x.message)}</li>`).join('')}</ul></div>` : '';
  const lab = { pdf: 'PDF', docx: 'Word', txt: 'Text' };
  $('#t-l-versions').innerHTML = (L.versions || []).length ? `<div class="t-vers"><b class="small">Saved letters for this job</b>${L.versions.map((v) => `<div class="small">v${v.v} · ${esc(when(v.savedAt))} · ${v.files.map((x) => `<a href="/api/resume/download?f=${enc(`${T.data.folder}/letter-v${v.v}.${x}`)}&name=${enc(v.fileBase || '')}">${lab[x]}</a>`).join(' · ')}</div>`).join('')}</div>` : '';
}
async function saveLetter() {
  T.letterTimer = null;
  const { stamp, id } = T;
  try {
    const r = await api('/api/tailor/letter', { stamp, id, letter: T.letter, doc: T.doc, cityAuto: T.data.draft.cityAuto || null });
    if (T.id !== id) return;
    T.data.letter.saved = T.letter; T.data.letter.flags = r.flags;
    const st = $('#t-l-status'); if (st) st.textContent = `Saved ✓ ${new Date(r.savedAt).toLocaleTimeString('en-US', { timeStyle: 'short' })}`;
    renderLetterBits();
  } catch (e) { const st = $('#t-l-status'); if (st) st.textContent = 'Not saved'; toast(e.message, true); }
}
async function flushLetter() { if (T.letterTimer) { clearTimeout(T.letterTimer); await saveLetter(); } }
async function exportLetter(format, btn) {
  flushTailor();
  await flushLetter();
  if (!T.letter.trim()) return toast('The letter is empty.', true);
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = format === 'pdf' ? 'Making the PDF…' : 'Saving…';
  try {
    const r = await api('/api/tailor/letter/export', { stamp: T.stamp, id: T.id, doc: T.doc, cityAuto: T.data.draft.cityAuto || null, letter: T.letter, format, name: $('#t-l-name').value });
    T.data.letter.saved = T.letter; T.letterOwn = true;
    if (r.versions?.length) { T.data.letter.versions = r.versions; if (r.file) T.data.folder = r.file.split('/')[0]; }
    renderLetterBits();
    await window.DATA.deliverLetter(r, format);
    toast(`${r.version ? `${r.reused ? 'Same as' : 'Saved as'} letter v${r.version} · ` : ''}${r.downloadName} ⬇️`);
  } catch (e) { toast(e.message, true); }
  btn.disabled = false; btn.textContent = label;
}

// ---------- My resumes ----------
async function resumes() {
  const r = await api('/api/resumes');
  const fmt = (iso) => (iso ? when(iso) : '');
  view.innerHTML = `<div class="narrow"><h1>My resumes</h1><p class="muted">Your main resume, other versions you add, and every version made for a job. Nothing here changes your main resume file.</p>
    <div class="card"><h3>🌸 Main resume</h3><p style="margin:0 0 10px"><b>${esc(r.main.name)}</b> · ${esc(r.main.role)} <span class="muted small">· file updated ${esc(fmt(r.main.updatedAt))}</span></p>
      <div class="row">${r.main.files.pdf ? '<a class="btn small" href="/api/resume/download?f=main.pdf" data-dl="main||pdf|">⬇️ PDF</a>' : ''}${r.main.files.docx ? '<a class="btn soft small" href="/api/resume/download?f=main.docx" data-dl="main||docx|">⬇️ Word</a>' : ''}</div>
      <div class="hint">To tailor it for a role, open the role and choose ✂️ Tailor resume.</div></div>
    <div class="card"><h3>➕ Add another version</h3><p class="muted small" style="margin-top:0">A Word file (.docx), a text or Markdown file, or text you paste. It becomes a starting point you can pick when tailoring.</p>
      <div class="row"><label class="btn soft small" style="cursor:pointer">📄 Choose a file<input type="file" id="up-file" accept=".docx,.txt,.md,.json" hidden></label><span class="small muted" id="up-name"></span></div>
      <details class="how" style="margin-top:12px"><summary>…or paste the text</summary>
        <input class="text" id="up-label" placeholder="A name for it, e.g. Resume from 2025" style="margin:8px 0">
        <textarea id="up-text" placeholder="Paste your resume here"></textarea><button class="btn small" id="up-paste" style="margin-top:8px">Add it</button></details>
      <div class="hint">PDFs can't be read here. Open the PDF, press Ctrl+A then Ctrl+C, and paste it above.</div>
      <div id="up-out"></div></div>
    <div class="card"><h3>📤 Added versions</h3>${r.uploads.length ? r.uploads.map((u) => `<div class="co-row"><div><b>${esc(u.label)}</b><div class="small muted">${esc(u.kind)} · added ${esc(fmt(u.uploadedAt))}</div>${u.notes.length ? `<div class="small muted">${esc(u.notes[0])}</div>` : ''}</div><span class="chip">pick it in "starting from"</span></div>`).join('') : '<p class="muted" style="margin:0">None yet.</p>'}</div>
    <div class="card"><h3>✂️ Made for jobs</h3>${r.tailored.length || r.drafts.length ? [...new Map([...r.drafts.map((x) => [x.folder, { ...x, versions: [] }]), ...r.tailored.map((t) => [t.folder, { ...(r.drafts.find((x) => x.folder === t.folder) || {}), ...t }])]).values()].map((t) => `<div class="co-row"><div><b>${esc(t.company)}</b> · ${esc(t.title)}
        ${t.versions.length ? t.versions.map((v) => `<div class="small">v${v.v} · ${esc(fmt(v.savedAt))} · ${versionLinks(t.folder, v)}</div>`).join('') : '<div class="small muted">draft only, not downloaded yet</div>'}</div>
        ${t.stamp ? `<a class="btn soft small" href="#/tailor/${enc(t.stamp)}/${enc(t.id)}">Open</a>` : ''}</div>`).join('') : '<p class="muted" style="margin:0">None yet. Open a role and choose ✂️ Tailor resume.</p>'}</div></div>`;
  const done = (x) => {
    $('#up-out').innerHTML = `<div class="note" style="margin-top:12px">✓ Added <b>${esc(x.upload.label)}</b>: ${x.upload.counts.roles} roles, ${x.upload.counts.bullets} lines, ${x.upload.counts.skills} skills lines.<br>${x.upload.notes.map(esc).join('<br>')}<br><span class="small muted">Check it the first time you tailor from it: reading a file is best effort.</span></div>`;
    setTimeout(resumes, 2500);
  };
  $('#up-file').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    $('#up-name').textContent = f.name;
    if (f.size > 5 * 1024 * 1024) return toast('That file is bigger than 5 MB.', true);
    const data = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = rej; fr.readAsDataURL(f); });
    try { done(await api('/api/resume/upload', { fileName: f.name, data, label: f.name.replace(/\.\w+$/, '') })); } catch (err) { $('#up-out').innerHTML = `<div class="note warn" style="margin-top:12px">${esc(err.message)}</div>`; }
  };
  $('#up-paste').onclick = async () => {
    const text = $('#up-text').value;
    if (text.trim().length < 40) return toast('Paste your whole resume first.', true);
    try { done(await api('/api/resume/upload', { text, label: $('#up-label').value || 'Pasted text' })); } catch (err) { $('#up-out').innerHTML = `<div class="note warn" style="margin-top:12px">${esc(err.message)}</div>`; }
  };
}
