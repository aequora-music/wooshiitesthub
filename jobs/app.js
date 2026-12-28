// The job finder's screens. Vanilla JS, hash routes. Every read and write goes through DATA.api (data.js):
// the local server on Alex's PC (desktop door) or Firestore plus the in-browser engine (web door).
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const enc = encodeURIComponent;
const view = $('#view');
const S = { saved: null, draft: null, errors: [], filters: { q: '', track: '', loc: '', pay: '0', sort: 'score', done: false, skip: false, gaps: [], gfull: false }, jobData: null };
const clone = (o) => JSON.parse(JSON.stringify(o));
const getP = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
const setP = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); const t = ks.reduce((x, k) => x[k], o); if (v === undefined) delete t[last]; else t[last] = v; };
const F = {
  k: (v) => (Number.isFinite(+v) ? `$${Math.round(v / 1000)}k` : v), days: (v) => `${v} days`, h: (v) => `${v} h`, km: (v) => `${v} km`, mi: (v) => `${v} miles`,
  n: (v) => String(v), hr: (v) => `$${v}/h`,
};
const STATUSES = ['new', 'interested', 'applied', 'interview', 'offer', 'skip'];
const STATUS_ICON = { new: '🆕', interested: '💗', applied: '📨', interview: '🗣️', offer: '🎉', skip: '🙈' };
const DONE = ['applied', 'interview', 'offer'];
const TIER_NAME = { apply: 'Apply today', strong: 'Strong', check: 'Read the posting first', stretch: 'Stretch', more: 'More' };
// Fit runs (Dec 3) name the same section keys by fit alone.
const FIT_NAME = { today: 'Apply today', apply: 'Best fit', strong: 'Good fit', check: 'Read the posting first', stretch: 'Reach', more: 'More' };
const tierName = (t, model) => (model === 'fit' ? FIT_NAME : TIER_NAME)[t] || t;
// The fit model (Dec 3): the score is the share of what the posting asks that she has; null = fit unknown.
const isFit = (j) => j?.scoreModel === 'fit' && Array.isArray(j.factors);
// Fit runs list local roles first inside a section (BRIEF.md: LA and San Diego, then OC, then remote).
const PLACE_ORDER = { la: 0, sd: 0, 'la-remote': 1, oc: 2, 'remote-us': 3, 'remote-unclear': 4 };
// Apply today (Alex, Dec 4): a Best or Good fit with a real posting date within `days` of now. Not in the score.
// Same rule as lib/analyze.mjs isApplyToday; counted again here at view time, because a run's roles age after it.
const isApplyToday = (j, days, nowMs = Date.now()) => !!days && (j.tier === 'apply' || j.tier === 'strong') && j.ageBasis === 'posted'
  && Number.isFinite(Date.parse(j.postedAt || '')) && nowMs - Date.parse(j.postedAt) <= days * 86400000;
const isRemote = (j) => String(j.loc).startsWith('remote');
// Only part of the posting was read (Adzuna's 500-character snippet): fit unverified until she pastes the full text.
// Runs made before Dec 2 have no `evidence` field; their Adzuna roles carry `snippet`.
const isSnippet = (j) => (j.evidence ? j.evidence === 'snippet' : !!j.snippet);
// A snippet role whose fit was estimated from Adzuna's search (Dec 4): which of her skills and gaps the whole posting
// mentions, asked through Adzuna's own search. Marked "est." everywhere; a pasted posting gives the exact fit.
const isEst = (j) => isFit(j) && !!j.fitEstimated && j.textFrom !== 'pasted';
// Scoring v2 (Dec 2): a role scored by the hire model carries Chance, Worth and its factor lines; older runs carry points.
const isHire = (j) => j?.scoreModel === 'hire' && Array.isArray(j.factors);
const xf = (x) => `×${Number(x).toFixed(2)}`;
// Reaches are graded (Dec 2): a "stretch: …" tag can sit on a role in Apply today or Strong, so it reads "reach: …".
// The stored tag keeps its text (the engine, tagHelp and Grow match on it).
const tagText = (t) => String(t).replace(/^stretch: /, 'reach: ');
// Chip colour for a tag: red for staffing, pipeline and repost; amber for work hours on an overseas clock (Dec 17); lavender for reaches.
const tagClass = (t) => (/staffing|pipeline|repost/.test(t) ? ' bad' : /^overseas hours/.test(t) ? ' warn' : String(t).startsWith('stretch') ? ' lav' : '');

const api = (path, body) => window.DATA.api(path, body);
const WEB = () => window.DATA?.door === 'web';
function toast(msg, bad) {
  const t = document.createElement('div');
  t.className = `toast${bad ? ' bad' : ''}`;
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), bad ? 6000 : 2600);
}
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const dirty = () => S.draft && JSON.stringify(S.draft) !== JSON.stringify(S.saved);

// ---------- settings draft + save bar ----------
async function loadSettings(force) {
  if (S.saved && !force) return;
  const r = await api('/api/settings');
  S.saved = placeLists(r.search); S.draft = clone(S.saved); S.check = r.check; S.defaults = r.defaults;
}
// adzuna.where and usajobs.location became lists on Dec 1, 2026 (San Diego); older settings hold one place.
function placeLists(c) {
  if (c?.adzuna && typeof c.adzuna.where === 'string') c.adzuna.where = [c.adzuna.where];
  if (c?.usajobs && typeof c.usajobs.location === 'string') c.usajobs.location = [c.usajobs.location];
  return c;
}
async function saveSettings() {
  try {
    const r = await api('/api/settings', { search: S.draft });
    S.saved = placeLists(r.search); S.draft = clone(S.saved); S.check = r.check; S.errors = [];
    renderSavebar();
    $$('.bad-field').forEach((x) => x.classList.remove('bad-field'));
    toast('Saved your preferences 🌸');
    return true;
  } catch (e) {
    S.errors = e.data?.errors || [{ path: '', message: e.message }];
    renderSavebar();
    for (const er of S.errors) $$(`[data-path="${er.path.replace(/\[(\d+)\]/g, '.$1')}"]`).forEach((x) => x.classList.add('bad-field'));
    toast('Some preferences need fixing before they can be saved.', true);
    return false;
  }
}
function renderSavebar() {
  const bar = $('#savebar');
  if (!dirty()) { bar.innerHTML = ''; return; }
  const errs = S.errors.slice(0, 3).map((e) => `<div class="small">⚠️ ${esc(e.path)} ${esc(e.message)}</div>`).join('');
  bar.innerHTML = `<div class="savebar"><div><b>You changed some preferences.</b>${errs}</div>
    <button class="btn ghost small" id="undo">Undo</button><button class="btn small" id="save">Save</button></div>`;
  $('#undo').onclick = () => { S.draft = clone(S.saved); S.errors = []; route(); };
  $('#save').onclick = async () => { if (await saveSettings() && location.hash.startsWith('#/prefs')) prefs(); };
}

// ---------- router ----------
const routes = { home, jobs, job, prefs, companies, keys, runs, manual, tailor, resumes, add, inbox, grow: growPage };
async function route() {
  if (window.DATA && !window.DATA.isReady()) return window.DATA.showGate(); // web, not signed in yet
  const [r, ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  const name = routes[r] ? r : 'home';
  flushTailor();
  window.onresize = null;
  view.classList.toggle('wide', name === 'tailor');
  $$('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.r === name || ((name === 'job' || name === 'tailor') && a.dataset.r === 'jobs')));
  setMore(false);
  const inMore = $('#more-menu a.on'), mb = $('#more-btn');
  if (mb) { mb.textContent = `${inMore ? inMore.textContent : 'More'} ▾`; mb.classList.toggle('on', !!inMore); }
  try { await routes[name](...rest.map(decodeURIComponent)); }
  catch (e) { view.innerHTML = `<div class="card"><h3>😿 Something went wrong</h3><p>${esc(e.message)}</p><a class="btn soft" href="#/home">Back home</a></div>`; }
  renderSavebar();
}
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); route(); });
// "More ▾" in the top bar (PC only; on a phone its tabs sit in the swipe row)
function setMore(open) {
  const m = $('#more'); if (!m) return;
  m.classList.toggle('open', open);
  $('#more-btn').setAttribute('aria-expanded', String(open));
}
if ($('#more-btn')) {
  $('#more-btn').onclick = (e) => { e.stopPropagation(); setMore(!$('#more').classList.contains('open')); };
  document.addEventListener('click', (e) => { if (!e.target.closest('#more') || e.target.closest('#more-menu a')) setMore(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#more').classList.contains('open')) { setMore(false); $('#more-btn').focus(); } });
}
// Redraw after changes from another device (data.js calls this when she isn't typing).
window.APP = { refresh() { S.jobData = null; S.saved = dirty() ? S.saved : null; return route(); } };

// ---------- home ----------
function areaToggle(key, label) {
  const on = S.draft.areas?.[key] !== false;
  return `<label class="toggle ${on ? 'on' : ''}"><input type="checkbox" data-path="areas.${key}" data-kind="bool" ${on ? 'checked' : ''}><span class="sw"></span>${label}</label>`;
}
// Apply today's window in days: the run's fit settings, else Preferences, else 4 (lib/analyze.mjs FIT.applyTodayDays).
const todayDays = (run) => run?.fit?.applyTodayDays ?? S.saved?.fit?.applyTodayDays ?? run?.applyToday?.days ?? 4;
// Apply today counted now, from the run's roles (Best and Good fits split out), for fit runs.
function todayNow(run) {
  if (run?.scoreModel !== 'fit' || !run.jobs) return null;
  const d = todayDays(run);
  return { days: d, apply: run.jobs.filter((j) => j.tier === 'apply' && isApplyToday(j, d)).length, strong: run.jobs.filter((j) => j.tier === 'strong' && isApplyToday(j, d)).length };
}
// The list page's pills count the roles as they stand now (pasted or Adzuna-page postings re-score roles after the
// run), so they match the sections below; the run's own `tiers` are as of the run (home, run history).
function tiersNow(run) {
  const n = (t) => run.jobs.filter((j) => j.tier === t).length;
  return { apply: n('apply'), strong: n('strong'), check: run.tiers?.check != null || run.jobs.some((j) => j.tier === 'check') ? n('check') : undefined, stretch: n('stretch'), more: n('more') };
}
function countsHTML(tiers, kept, model, today = null) {
  const pill = (n, l) => `<div class="count-pill"><b>${n ?? 0}</b><span>${l}</span></div>`;
  const N = (t) => tierName(t, model);
  // Fit runs with Apply today: its roles are taken out of Best and Good fit, so the pills still add up to the total.
  const t = model === 'fit' && today ? { apply: (tiers?.apply ?? 0) - today.apply, strong: (tiers?.strong ?? 0) - today.strong } : tiers;
  return `<div class="counts">${model === 'fit' && today ? pill(today.apply + today.strong, N('today')) : ''}${pill(t?.apply, N('apply'))}${pill(t?.strong, N('strong'))}${tiers?.check != null ? pill(tiers.check, N('check')) : ''}${pill(tiers?.stretch, N('stretch'))}${pill(tiers?.more, N('more'))}${pill(kept, 'kept in all')}</div>`;
}
const summaryHTML = (lines) => `<details class="how"><summary>How we got here (the arithmetic)</summary><ol>${(lines || []).map((l) => `<li>${esc(l)}</li>`).join('')}</ol></details>`;
function lastRunCard(last) {
  if (!last) return `<div class="card last-run empty"><div class="big">🌷</div>No runs yet. Press the big button and your first list appears here.</div>`;
  return `<div class="card last-run"><h3>🗓️ Last run · ${esc(when(last.runAt))}</h3>${countsHTML(last.tiers, last.kept, last.scoreModel, last.applyToday)}${summaryHTML(last.summary)}
    <div class="row" style="margin-top:14px"><a class="btn" href="#/jobs/${enc(last.stamp)}">See my jobs →</a></div></div>`;
}
async function home() {
  await loadSettings();
  const st = await api('/api/state');
  const d = S.draft;
  const hi = window.DATA?.me?.first;
  view.innerHTML = `<section class="hero"><h1>Hi${hi ? ` ${esc(hi)}` : ''} 🌸</h1>
    <p class="lead">Fresh project and program management roles, plus data analyst and BI roles, in LA, San Diego, Orange County and remote, read straight from employers' own job boards. Choose two things, then press the big button.</p></section>
    <div class="card quick">
      <div><div class="field-label"><span>💰 Lowest pay you'd take</span><span class="val" data-out="payFloorAnnual" data-fmt="k">${F.k(d.payFloorAnnual)}</span></div>
        <input type="range" min="40000" max="200000" step="5000" value="${d.payFloorAnnual}" data-path="payFloorAnnual" data-kind="num" aria-label="Lowest pay">
        <div class="hint">Roles whose posted top pay is under this are left out. Roles that don't list pay stay in.</div></div>
      <div><div class="field-label"><span>📍 Where</span></div>
        <div class="toggles">${areaToggle('la', 'Los Angeles')}${areaToggle('sd', 'San Diego')}${areaToggle('oc', 'Orange County')}${areaToggle('remote', 'Remote (US)')}</div></div>
    </div>
    <div class="hero go-wrap"><button class="big-btn" id="go">✨ Find my jobs</button>
      <div class="hint">${st.web ? `Asks Alex's PC for the full search (company boards and Adzuna, about a minute). If the PC doesn't answer within 25 seconds, this ${matchMedia('(pointer: coarse)').matches ? 'phone reads the company boards itself (Wi-Fi recommended)' : 'browser reads the company boards itself'}.` :`Reads ${st.boards} job boards${st.adzuna ? ' and Adzuna' : ''}; about a minute.`} It never applies or contacts anyone.</div></div>
    ${st.web && !st.synced?.resume ? '<div class="note" style="margin-top:12px">Your resume and settings arrive the first time the job finder on Alex\'s PC syncs. Until then, runs here use plain default settings.</div>' : ''}
    <div id="progress" class="progress"></div>
    <div id="lastrun">${lastRunCard(st.last)}</div>`;
  $('#go').onclick = startHunt;
  if (st.hunting) attachHunt();
}
async function startHunt() {
  const btn = $('#go');
  btn.disabled = true;
  if (dirty() && !(await saveSettings())) { btn.disabled = false; return; }
  try { await api('/api/hunt', {}); attachHunt(); }
  catch (e) { btn.disabled = false; toast(e.message + (e.data?.errors ? `: ${e.data.errors[0].path} ${e.data.errors[0].message}` : ''), true); }
}
const STEP_LABEL = {
  desktop: (e) => e.message,
  boards: (e) => `Reading ${e.total ?? ''} job boards${e.via === 'desktop' ? " on Alex's PC" : ''}`, adzuna: () => 'Asking Adzuna', usajobs: (e, h) => (h.usajobs ? 'Asking USAJobs' : 'USAJobs (no key yet, skipped)'),
  fold: () => 'Folding duplicates', filter: () => 'Filtering', rank: () => 'Ranking', prep: () => 'Getting prep ready', report: () => 'Writing your list',
  tracker: () => 'Updating your tracker', growth: () => 'Looking for new employers',
  probe: (e) => `Checking ${e.total ?? ''} Adzuna roles against your skills (Adzuna's search)`,
};
function attachHunt() {
  const box = $('#progress');
  if (!box) return;
  $('#go') && ($('#go').disabled = true);
  const h = { steps: [], start: {} };
  const draw = (fin) => {
    box.innerHTML = `<ul class="steps">${h.steps.map((s, i) => {
      const done = fin || i < h.steps.length - 1;
      const bar = (s.stage === 'boards' || s.stage === 'probe') && s.total ? `<div class="bar"><i style="width:${Math.round((100 * s.done) / s.total)}%"></i></div>` : '';
      return `<li class="${done ? 'done' : 'now'}"><span class="ic">${done ? '✓' : '•'}</span><div style="flex:1">${esc(STEP_LABEL[s.stage]?.(s, h.start) || s.message)}${done ? '' : '…'}${bar}</div>${s.total ? `<span class="count">${s.done} / ${s.total}</span>` : ''}</li>`;
    }).join('')}</ul>`;
  };
  let stop = () => {};
  const es = { close: () => stop() };
  const onEvent = (e) => {
    if (e.type === 'start') { h.start = e; h.steps = []; draw(); }
    if (e.type === 'progress' && e.stage !== 'done') {
      const last = h.steps[h.steps.length - 1];
      if (last && last.stage === e.stage) Object.assign(last, e); else h.steps.push({ ...e });
      draw();
    }
    if (e.type === 'finished') {
      es.close(); draw(true);
      box.insertAdjacentHTML('beforeend', `<div class="done-box"><div class="sparkles">${['✨', '🌸', '💖', '✨', '🌷', '⭐'].map((s, i) => `<span style="left:${12 + i * 15}%;animation-delay:${i * 0.12}s">${s}</span>`).join('')}</div>
        <h2>Done! ✨</h2><p class="muted">${e.kept} roles kept in ${e.secs} s.</p>${countsHTML(e.tiers, e.kept, e.scoreModel, e.applyToday)}
        <a class="btn" href="#/jobs/${enc(e.stamp)}" style="font-size:19px;padding:14px 30px">See my jobs →</a></div>`);
      $('#go') && ($('#go').disabled = false);
      api('/api/state').then((st) => { const lr = $('#lastrun'); if (lr) lr.innerHTML = lastRunCard(st.last); });
      window.DATA.autoFill?.(); // Adzuna full postings in a background tab, when the extension is there
    }
    if (e.type === 'failed') { es.close(); box.insertAdjacentHTML('beforeend', `<div class="note warn" style="margin-top:12px">😿 The run stopped: ${esc(e.message)}</div>`); $('#go') && ($('#go').disabled = false); }
    if (e.type === 'idle') es.close();
  };
  stop = window.DATA.huntEvents(onEvent);
}

// ---------- results ----------
function chipsFor(j, firstRun) {
  return [
    j.isNew && !firstRun ? '<span class="chip new">new</span>' : '',
    j.status !== 'new' ? `<span class="chip status">${STATUS_ICON[j.status] || ''} ${esc(j.status)}</span>` : '',
    j.manual ? `<span class="chip lav">➕ added by you${j.from ? ` · ${esc(j.from)}` : ''}</span>` : '',
    j.family === 'pm' ? '<span class="chip" title="A project or program role: scored on the project asks, with her years of running projects">📋 project role</span>' : '',
    j.hasPacket ? '<span class="chip lav">📝 prep ready</span>' : '',
    isEst(j) ? '<span class="chip warn" title="Only a 500-character snippet was read; the fit is estimated from which of your skills and gaps Adzuna\'s search finds in the whole posting">🔎 fit estimated</span>'
      : isSnippet(j) ? '<span class="chip warn" title="Only a 500-character snippet was read: years, tools and gaps are unknown">📖 snippet only</span>' : '',
    j.textFrom === 'pasted' && !j.manual ? (j.pastedFrom === 'adzuna-page'
      ? '<span class="chip ok" title="Scored from the full posting on Adzuna\'s own page">📄 full posting from Adzuna</span>'
      : '<span class="chip ok" title="Scored from the full posting you pasted">📋 full posting pasted</span>') : '',
    ...j.matched.map((s) => `<span class="chip ok">${esc(s)}</span>`),
    ...j.adjacent.map((s) => `<span class="chip" title="via your degree; not a listed skill">${esc(s)} (degree)</span>`),
    ...j.gaps.map((s) => `<span class="chip gap" title="asked for; not on your resume">gap: ${esc(s)}</span>`),
    ...j.tags.map((s) => `<span class="chip${tagClass(s)}">${esc(tagText(s))}</span>`),
  ].join('');
}
function metaFor(j) {
  return `<span>📍 <b>${esc(j.locLabel)}</b> ${esc(j.locText)}${j.workplace && j.workplace !== 'unknown' ? ` · ${esc(j.workplace)}` : ''}</span>
    <span>💰 ${j.pay ? `<b>${esc(j.pay)}</b>` : 'pay not listed'}</span><span>🕒 ${esc(j.ageBasis)} ${esc(j.ageText)} ago</span>${j.years != null ? `<span>🎓 asks ${j.years}+ yrs</span>` : ''}`;
}
// The score bubble; a role she added without posting text isn't scored.
const bubble = (j) => (j.manual && !j.scored ? '<div class="bubble">—<small>no text</small></div>' : isFit(j) ? `<div class="bubble${isEst(j) ? ' est' : ''}" title="${esc(j.fit == null ? j.fitNote || 'fit unknown' : `${isEst(j) ? "estimated from Adzuna's search: " : ''}fit = ${j.fitMet} of ${j.fitOf} weighted asks = ${j.fit}%`)}">${j.fit ?? '?'}<small>${j.fit == null ? 'fit unknown' : isEst(j) ? 'est. fit' : 'fit'}</small></div>` : `<div class="bubble"${isHire(j) ? ` title="Chance ${isSnippet(j) ? 'at most ' : ''}${j.chance} × Worth ${j.worth} / 100"` : ''}>${j.score}<small>${isSnippet(j) ? 'unverified' : 'score'}</small></div>`);
// On the role page: the two parts of the score.
const cwChip = (j) => (isFit(j) && !(j.manual && !j.scored) ? `<span class="chip" title="Fit = the share of what the posting asks that she has${isEst(j) ? "; estimated from Adzuna's search" : ''}">🧩 Fit ${j.fit == null ? 'unknown' : `${isEst(j) ? 'est. ' : ''}${j.fit}% · ${j.fitMet} of ${j.fitOf} asks`}</span>${(j.fitGate || []).length ? `<span class="chip warn" title="A minimum qualification she doesn't have keeps a role out of Best and Good fit">needs ${esc(j.fitGate.join(', '))}</span>` : ''}` : isHire(j) &&!(j.manual && !j.scored) ? `<span class="chip" title="Score = Chance × Worth / 100">🎯 Chance ${isSnippet(j) ? '≤ ' : ''}${j.chance} · 💎 Worth ${j.worth}</span>` : '');
// "Added by you: 5 (LinkedIn 3, referral 2)" and the button that adds one.
function addedLine(a) {
  const c = a?.counts;
  return `<div class="row added-line" style="margin-top:12px"><a class="btn soft small" href="#/add">➕ Add a role I found elsewhere</a>
    ${c?.total ? `<span class="muted small">Added by you: <b>${c.total}</b> (${c.bySource.map(([s, n]) => `${esc(s)} ${n}`).join(', ')})</span>` : ''}</div>`;
}
function cardHTML(j, run, gap = null) {
  return `<a class="jcard t-${j.tier}${gap?.star ? ' star' : ''}" href="#/job/${enc(run.stamp)}/${enc(j.id)}">${bubble(j)}
    <div class="ttl">${esc(j.title)}</div><div class="co">${esc(j.company)}${j.industry ? ` · ${esc(j.industry)}` : ''}${j.source === 'adzuna' ? ' · via Adzuna' : j.source === 'himalayas' ? ' · via Himalayas' : ''}</div>
    <div class="meta">${metaFor(j)}</div><div class="chips">${chipsFor(j, run.firstRun)}</div>${gap ? gapLine(gap) : ''}<span class="chev">›</span></a>`;
}
async function jobs(stamp) {
  const [r] = await Promise.all([api(`/api/run${stamp ? `?stamp=${enc(stamp)}` : ''}`), gapReady()]);
  S.added = r.added || { roles: [], counts: { total: 0, bySource: [] } };
  if (!r.run) {
    view.innerHTML = `<div class="card empty"><div class="big">🌷</div><p>No runs yet.</p><a class="btn" href="#/home">Go find some jobs</a></div>${addedLine(S.added)}
      ${S.added.roles.length ? `<h2>Added by you <small>${S.added.roles.length}</small></h2><div class="cards">${S.added.roles.map((j) => cardHTML(j, { stamp: 'manual', firstRun: true })).join('')}</div>` : ''}`;
    return;
  }
  const run = S.run = r.run;
  const f = S.filters;
  view.innerHTML = `<h1>My jobs</h1>
    <div class="muted">Run of ${esc(when(run.runAt))}${run.where === 'web' ? ' · in a browser, boards only' : ''}${run.latest ? '' : ' (an earlier run)'} · ${run.jobs.length} roles · <a href="#/runs">other runs</a></div>
    ${run.legacy ? '<div class="note" style="margin-top:12px">This run was made before the app, so the posting text wasn\'t saved. Press Find my jobs for a run with everything.</div>' : ''}
    <div class="card" style="margin-top:14px">${countsHTML(tiersNow(run), run.jobs.length, run.scoreModel, todayNow(run))}${summaryHTML(run.summary)}</div>
    ${addedLine(S.added)}
    <div class="filters">
      <input type="search" id="f-q" placeholder="Search title, company, skill…" value="${esc(f.q)}" aria-label="Search">
      ${run.jobs.some((j) => j.family === 'pm') ? '<select id="f-track" aria-label="Kind of role"><option value="">Project and data roles</option><option value="pm">📋 Project and program only</option><option value="data">📊 Data and BI only</option></select>' : ''}
      <select id="f-loc" aria-label="Location"><option value="">All places</option><option value="near">Near her (LA, San Diego, OC)</option><option value="la">LA only</option><option value="sd">San Diego</option><option value="oc">Orange County</option><option value="remote">Remote</option></select>
      <select id="f-pay" aria-label="Pay"><option value="0">Any pay</option><option value="90000">Top pay ≥ $90k</option><option value="110000">Top pay ≥ $110k</option><option value="130000">Top pay ≥ $130k</option><option value="-1">Pay listed only</option></select>
      <select id="f-sort" aria-label="Sort">${run.scoreModel === 'fit' ? '<option value="score">Sort: near first, then fit</option><option value="fit">Sort: fit</option>' : '<option value="score">Sort: score</option><option value="chance">Sort: best odds (Chance)</option><option value="worth">Sort: most worth it (Worth)</option>'}<option value="age">Sort: newest</option><option value="pay">Sort: pay</option><option value="payoff">Sort: gap payoff</option></select>
      ${gapFilterHTML(run, f)}
      <label class="check"><input type="checkbox" id="f-done" ${f.done ? 'checked' : ''}> show applied</label>
      <label class="check"><input type="checkbox" id="f-skip" ${f.skip ? 'checked' : ''}> show skipped</label>
    </div>
    <div id="out"></div>
    <h2>Why roles were left out <small>first reason per role; the full list is in drops.csv</small></h2>
    <div class="card"><div class="chips">${(run.dropCounts || []).map(([k, n]) => `<span class="chip">${esc(k)}: <b>${n}</b></span>`).join('')}</div></div>
    <h2>Sources this run</h2><div class="card small">${run.note ? `<div class="note" style="margin-bottom:8px">${esc(run.note)}</div>` : ''}${(run.sources || []).map((s) => `<div><b>${esc(s.name)}</b>: ${s.jobs} postings from ${s.boards} ${['adzuna', 'usajobs', 'himalayas', 'workday'].includes(s.name) ? 'calls' : 'boards'}${s.failures ? `, ${s.failures} failed` : ''}${s.note ? ` · ${esc(s.note)}` : ''}</div>`).join('')}</div>
    ${run.adzunaUsed ? '<p class="small muted"><a href="https://www.adzuna.com" target="_blank" rel="noopener">Jobs by Adzuna</a></p>' : ''}${run.himalayasUsed || run.jobs.some((j) => j.source === 'himalayas') ? '<p class="small muted"><a href="https://himalayas.app" target="_blank" rel="noopener">Remote jobs from Himalayas</a></p>' : ''}`;
  if ($('#f-track')) $('#f-track').value = f.track; else f.track = '';
  $('#f-loc').value = f.loc; $('#f-pay').value = f.pay; $('#f-sort').value = f.sort;
  for (const id of ['q', 'track', 'loc', 'pay', 'sort', 'done', 'skip']) $(`#f-${id}`)?.addEventListener('input', (e) => { f[id] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; renderList(); });
  bindGapFilter(f, renderList);
  renderList();
}
function renderList() {
  const run = S.run, f = S.filters;
  const q = f.q.trim().toLowerCase(), pay = Number(f.pay);
  const hiddenSkip = run.jobs.filter((j) => j.status === 'skip').length;
  const gp = f.gaps?.length ? gapPayoffs(run, f.gaps) : null; // the Grow gap filter: what filling the picked gaps does per role
  const list = run.jobs.filter((j) => {
    if (gp && (!gp.has(j.id) || (f.gfull && !gp.get(j.id).clearsAll))) return false;
    if (!f.done && DONE.includes(j.status)) return false;
    if (!f.skip && j.status === 'skip') return false;
    if (q && !`${j.title} ${j.company} ${j.matched.join(' ')} ${j.industry} ${j.locText}`.toLowerCase().includes(q)) return false;
    if (f.track && (j.family === 'pm') !== (f.track === 'pm')) return false;
    if (f.loc === 'near' && isRemote(j)) return false;
    if (f.loc === 'la' && !String(j.loc).startsWith('la')) return false;
    if (f.loc === 'sd' && j.loc !== 'sd') return false;
    if (f.loc === 'oc' && j.loc !== 'oc') return false;
    if (f.loc === 'remote' && !String(j.loc).startsWith('remote')) return false;
    if (pay === -1 && !j.payMax) return false;
    if (pay > 0 && j.payMax < pay) return false;
    return true;
  });
  const fitDesc = (a, b) => (b.score ?? -1) - (a.score ?? -1) || a.age - b.age; // fit unknown (null) last
  // Pay inside a section (Alex, Dec 4): pay midpoint (posted or Adzuna's estimate) in $10k steps, highest first; no pay last.
  const payStep = run.fit?.payStep ?? S.saved?.fit?.payStep ?? 10000;
  const payBand = (j) => (j.payMid == null || !payStep ? -1 : Math.floor(j.payMid / payStep));
  const trackRank = (j) => (run.fit?.trackOrder ?? S.saved?.fit?.trackOrder ?? { pm: 0 })[j.family] ?? 1; // project roles first (Alex, Dec 27)
  const by = {
    // Fit runs: inside a section the roles are equals by fit category, so her place order comes first, then pay.
    score: run.scoreModel === 'fit' ? (a, b) => (PLACE_ORDER[a.loc] ?? 9) - (PLACE_ORDER[b.loc] ?? 9) || trackRank(a) - trackRank(b) || payBand(b) - payBand(a) || fitDesc(a, b) : (a, b) => b.score - a.score,
    fit: fitDesc, age: (a, b) => a.age - b.age, pay: (a, b) => b.payMax - a.payMax,
    // Old points runs have no Chance or Worth: they fall back to the score.
    chance: (a, b) => (b.chance ?? -1) - (a.chance ?? -1) || b.score - a.score, worth: (a, b) => (b.worth ?? -1) - (a.worth ?? -1) || b.score - a.score,
    payoff: (a, b) => (gp ? (gp.get(b.id)?.gain || 0) - (gp.get(a.id)?.gain || 0) : 0) || b.score - a.score,
  };
  list.sort(by[f.sort] || by.score);
  // Runs scored by the hire model (Dec 2) define the sections by Chance and Worth; older runs keep their words.
  const FS = run.fit || S.saved?.fit || { best: 90, good: 80, qualified: 70, reachPayMin: 116000 };
  const SECTIONS = run.scoreModel === 'fit'
    ? [['new', 'New since last run', 'first seen in this run'],
      ['today', 'Apply today', `posted in the last ${todayDays(run)} days, and a Best or Good fit (fit ${FS.good}+, no credential you lack); the number on each card is its fit`],
      ['apply', 'Best fit', `fit ${FS.best}+: you have at least ${FS.best}% of what the posting asks, and no credential you lack`],
      ['strong', 'Good fit', `fit ${FS.good}–${FS.best - 1}, and no credential you lack`],
      ['check', 'Read the posting first', 'fit unknown or unverified: an Adzuna snippet, a posting naming none of the tools or methods on your resume, or a title outside the analyst family whose own work the fit cannot see; read the posting and judge'],
      ['stretch', 'Reach', `fit under ${FS.qualified}, or a credential you lack, with pay at ${F.k(FS.reachPayMin)}+`],
      ['more', 'More', 'kept by the filters: a lower fit, or a credential you lack with lower pay']]
    : run.scoreModel === 'hire'
    ? [['new', 'New since last run', 'first seen in this run'], ['apply', 'Apply today', 'good odds, worth having, and posted within a week'], ['strong', 'Strong', 'good bets: Chance × Worth is high; check the age'],
      ['check', 'Read the posting first', 'only a snippet was read, so the score is a ceiling from title, pay, place and freshness; paste the full posting to score one properly'],
      ['stretch', 'Stretch', 'long shots: odds under 30 but well worth having, shown so you can choose'], ['more', 'More', 'kept by the filters, lower score']]
    : [['new', 'New since last run', 'first seen in this run'], ['apply', 'Apply today', 'strong fit and fresh'], ['strong', 'Strong', 'good fit; check the age'],
      ['check', 'Read the posting first', 'only a snippet was read, so these are ranked by title, pay, place and freshness; paste the full posting to score one properly'],
      ['stretch', 'Stretch', 'a big reach: a degree or clearance you don\'t have, modeling-heavy science, or senior plus 5 years'], ['more', 'More', 'kept by the filters, lower score']];
  let html = (gp ? gapSummary(gp, f, run) : '') + (run.firstRun ? '<p class="muted">First run: every role is new, so there is no separate "new" list this time.</p>' : '');
  for (const [key, name, sub] of SECTIONS) {
    if (key === 'new' && run.firstRun) continue;
    const fresh = (j) => run.scoreModel === 'fit' && isApplyToday(j, todayDays(run));
    const items = key === 'new' ? list.filter((j) => j.isNew && j.tier !== 'more')
      : key === 'today' ? list.filter(fresh)
      : key === 'apply' || key === 'strong' ? list.filter((j) => j.tier === key && !fresh(j))
      : list.filter((j) => j.tier === key);
    if (key === 'check' && !items.length && run.tiers?.check == null) continue; // runs made before the section existed
    const cards = (arr) => `<div class="cards">${arr.map((j) => cardHTML(j, run, gp?.get(j.id))).join('')}</div>`;
    // Fit runs: local roles first; remote ones fold under them (Alex, Dec 3: the list was saturated by remote
    // Himalayas posts). Not when she picked a place or a sort of her own.
    const fold = run.scoreModel === 'fit' && !f.loc && f.sort === 'score';
    const local = fold ? items.filter((j) => !isRemote(j)) : items, remote = fold ? items.filter(isRemote) : [];
    const body = !items.length ? `<p class="empty">${key === 'new' ? 'Nothing new since the last run. 🌙' : 'None here right now.'}</p>`
      : (local.length ? cards(local) : remote.length ? '<p class="empty">No roles near you in this section.</p>' : '')
        + (remote.length ? `<details class="remote-fold"><summary>🌐 Remote: ${remote.length} role${remote.length === 1 ? '' : 's'}</summary>${cards(remote)}</details>` : '');
    const head = `<h2>${name} <small>${items.length}${fold ? ` (near you ${local.length} · remote ${remote.length})` : ''} · ${sub}</small></h2>`;
    html += key === 'more' ? `<details class="more-sec"><summary>${head}</summary>${body}</details>` : head + body;
  }
  if (hiddenSkip && !f.skip) html += `<p class="small muted">${hiddenSkip} role${hiddenSkip > 1 ? 's' : ''} you marked skip ${hiddenSkip > 1 ? 'are' : 'is'} hidden.</p>`;
  // Roles she added by hand (found on LinkedIn, Indeed, a referral…): the same search and applied/skip switches.
  const mine = (S.added?.roles || []).filter((j) => (f.done || !DONE.includes(j.status)) && (f.skip || j.status !== 'skip')
    && (!q || `${j.title} ${j.company} ${j.from || ''} ${j.locText}`.toLowerCase().includes(q)));
  if (S.added?.roles?.length) html += `<h2>Added by you <small>${mine.length} · roles you found elsewhere</small></h2>${mine.length ? `<div class="cards">${mine.map((j) => cardHTML(j, { stamp: 'manual', firstRun: true })).join('')}</div>` : '<p class="empty">None to show with these filters.</p>'}`;
  $('#out').innerHTML = html;
}

// ---------- job detail ----------
async function job(stamp, id, tab = 'posting') {
  const key = `${stamp}|${id}`;
  if (!S.jobData || S.jobData.key !== key) S.jobData = { key, ...(await api(`/api/job?stamp=${enc(stamp)}&id=${enc(id)}`)) };
  const r = S.jobData, j = r.job;
  const tabs = [['posting', '📄 Posting'], ['why', '💡 Why this score'], ['prep', '📝 Prep'], ['tailor', '✂️ Tailor resume'], ['tracker', '📌 Tracker']];
  // A role she added without posting text: only Tracker and Tailor.
  const off = (k) => j.manual && !j.scored && ['posting', 'why', 'prep'].includes(k);
  if (off(tab)) tab = 'tracker';
  view.innerHTML = `<a class="back" href="${stamp === 'manual' ? '#/jobs' : `#/jobs/${enc(stamp)}`}">← Back to my jobs</a>
    <div class="job-head t-${j.tier}"><div><h1>${esc(j.title)}</h1><div class="muted" style="font-size:19px">${esc(j.company)}${j.industry ? ` · ${esc(j.industry)}` : ''}${j.source === 'adzuna' ? ' · via Adzuna' : j.source === 'himalayas' ? ' · via Himalayas' : ''}</div>
      <div class="meta">${metaFor(j)}</div>
      <div class="row"><a class="btn" href="${esc(j.apply)}" target="_blank" rel="noopener">Open the apply page ↗</a><a class="btn ghost" href="${esc(j.url)}" target="_blank" rel="noopener">Posting ↗</a>
      <span class="chip status" id="head-status">${STATUS_ICON[j.status]} ${esc(j.status)}</span><span class="chip">${tierName(j.tier, j.scoreModel)}</span>${cwChip(j)}</div></div>
      ${bubble(j)}</div>
    ${j.manual ? `<div class="note" style="margin:10px 0">➕ You added this role${j.from ? ` (found on ${esc(j.from)})` : ''}. ${j.scored ? `Scored from ${j.textFrom === 'board' ? "the board's own posting" : 'the text you pasted'}.` : 'No posting text, so it isn\'t scored: Tracker and Tailor work; Posting, Why and Prep need the text.'}</div>` : ''}
    ${pasteCard(j)}
    <nav class="seg">${tabs.map(([k, l]) => (off(k) ? `<span class="off" title="Needs the posting text">${l}</span>` : `<a href="${k === 'tailor' ? `#/tailor/${enc(stamp)}/${enc(id)}` : `#/job/${enc(stamp)}/${enc(id)}/${k}`}" class="${k === tab ? 'on' : ''}">${l}</a>`)).join('')}</nav>
    <div id="tab"></div>`;
  const Tab = { posting: postingTab, why: whyTab, prep: prepTab, tracker: trackerTab }[tab] || postingTab;
  $('#tab').innerHTML = (tab === 'prep' ? tailorCTA(stamp, r) : '') + Tab(r);
  if (tab === 'tracker') bindTracker(stamp, r);
  if (tab === 'prep') bindPrep(stamp, r);
  bindPaste(stamp, j, tab);
  $('#tab').insertAdjacentHTML('afterend', peopleCard(j.company, r.people));
}

// "Paste the posting": a snippet role (Adzuna's 500 characters) is scored again from the full text she copies
// from the employer's page. The text is kept by role (data/posting-text.json, or postings/{id} in the cloud),
// so this run shows the new score and later runs score the role from it too.
function pasteForm(label) {
  return `<textarea id="paste-text" rows="7" placeholder="Paste the whole posting here: title, duties, requirements, pay…"></textarea>
    <div class="row" style="margin-top:8px"><button class="btn" id="paste-go">${label}</button><span class="small muted" id="paste-msg"></span></div>`;
}
function pasteCard(j) {
  if (j.manual) return '';
  if (isEst(j)) {
    return `<div class="card paste-card" id="paste"><h3>🔎 Fit estimated from Adzuna's search</h3>
      <p class="small" style="margin-top:0">Adzuna shares only the first 500 characters of this posting, so the ${j.fit ?? '?'} is an estimate: Adzuna's own search was asked which of your skills and gaps the whole posting mentions. It can't tell required from preferred, or see ${esc((j.fitProbe?.notProbed || []).map((x) => x.name).join(', ') || 'Excel')}.</p>
      <ol class="small"><li><a href="${esc(j.url)}" target="_blank" rel="noopener">Open the posting ↗</a> and copy all of its text (Ctrl+A, then Ctrl+C, works on most pages).</li>
      <li>Paste it below and press <b>Score it</b> for the exact fit. Years, tools, gaps, Prep, Tailor and Grow then use the full posting.</li></ol>
      ${pasteForm('Score it')}</div>`;
  }
  if (isSnippet(j)) {
    const un = j.unchecked?.length ? j.unchecked : ['years asked', 'tools asked', 'skill gaps'];
    return `<div class="card paste-card" id="paste"><h3>📖 Only a snippet was read</h3>
      <p class="small" style="margin-top:0">Adzuna shares the first 500 characters of this posting, mostly the "About us" part. So <b>${esc(un.join(', '))}</b> ${un.length > 1 ? 'are' : 'is'} unknown, and the ${j.score} rests on title, pay, place and freshness.</p>
      <ol class="small"><li><a href="${esc(j.url)}" target="_blank" rel="noopener">Open the posting ↗</a> and copy all of its text (Ctrl+A, then Ctrl+C, works on most pages).</li>
      <li>Paste it below and press <b>Score it</b>. Years, tools, gaps, Prep, Tailor and Grow then use the full posting.</li></ol>
      ${pasteForm('Score it')}</div>`;
  }
  if (j.textFrom === 'pasted') {
    const src = j.pastedFrom === 'adzuna-page' ? "📄 Scored from the full posting on Adzuna's own page" : '📋 Scored from the full posting you pasted';
    return `<div class="note" style="margin:10px 0">${src}${j.pastedAt ? ` (${esc(when(j.pastedAt))})` : ''}.
      <details class="paste-again"><summary>Paste it again</summary>${pasteForm('Score it again')}</details></div>`;
  }
  return '';
}
function bindPaste(stamp, j, tab) {
  const go = $('#paste-go');
  if (!go) return;
  go.onclick = async () => {
    const text = $('#paste-text').value;
    go.disabled = true;
    $('#paste-msg').textContent = 'Scoring…';
    try {
      const r = await api('/api/paste', { stamp, id: j.id, text });
      S.jobData = null;
      const was = `${j.score ?? '?'} (${tierName(j.tier, j.scoreModel)})`, now = `${r.job.score ?? '?'} (${tierName(r.job.tier, r.job.scoreModel)})`;
      toast(`Scored from the full posting: ${was} → ${now}${r.job.leftOut?.length ? '. The finder would leave it out; see the tags.' : ''}`);
      await job(stamp, j.id, tab);
    } catch (e) {
      go.disabled = false;
      $('#paste-msg').textContent = `⚠️ ${e.data?.errors ? e.data.errors.map((x) => `${x.path === 'text' ? 'The text' : x.path} ${x.message}`).join('; ') : e.message}`;
    }
  };
}

// "People at <company>": LinkedIn searches she opens herself (links built by lib/people-core.mjs).
function peopleCard(company, links = []) {
  if (!links?.length) return '';
  const grp = (g, title) => {
    const l = links.filter((x) => x.group === g);
    return l.length ? `<p class="small muted" style="margin:10px 0 4px"><b>${title}</b></p><div class="chips">${l.map((x) => `<a class="chip people" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)} ↗</a>`).join('')}</div>` : '';
  };
  return `<div class="card people-card" style="margin-top:16px"><h3>🤝 People at ${esc(company)}</h3>
    <p class="hint" style="margin-top:0">LinkedIn searches that open in your browser. The finder doesn't read or keep anything from LinkedIn: you look, and you decide whether to reach out.</p>
    ${grp('who', 'People who might help')}${grp('school', 'From your schools')}${grp('work', 'From your past workplaces')}</div>`;
}

// Highlight her skills (green), skills she lacks (amber) and degree-only ones (lilac) in the posting.
function highlighter(list) {
  const res = list.map((s) => { try { return { re: new RegExp(s.pattern, s.flags), cls: s.has === true ? 'ok' : s.has === 'adjacent' ? 'adj' : 'gap', key: s.key }; } catch { return null; } }).filter(Boolean);
  return (line) => {
    const marks = [];
    for (const r of res) {
      r.re.lastIndex = 0;
      let m;
      while ((m = r.re.exec(line))) {
        if (!m[0]) { r.re.lastIndex++; continue; }
        const a = m.index, b = a + m[0].length;
        if (!marks.some((x) => a < x.b && b > x.a)) marks.push({ a, b, cls: r.cls, key: r.key });
      }
    }
    marks.sort((x, y) => x.a - y.a);
    let out = '', pos = 0;
    for (const m of marks) { out += esc(line.slice(pos, m.a)) + `<mark class="${m.cls}" title="${esc(m.key)}">${esc(line.slice(m.a, m.b))}</mark>`; pos = m.b; }
    return out + esc(line.slice(pos));
  };
}
function postingHTML(text, hl) {
  let html = '', list = false;
  for (const raw of String(text).split('\n')) {
    const l = raw.trim();
    if (!l) { if (list) { html += '</ul>'; list = false; } continue; }
    if (/^(•|[-*–])\s*/.test(l)) { if (!list) { html += '<ul>'; list = true; } html += `<li>${hl(l.replace(/^(•|[-*–])\s*/, ''))}</li>`; continue; }
    if (list) { html += '</ul>'; list = false; }
    const heading = l.length <= 70 && !/[.;,]$/.test(l) && l.split(/\s+/).length <= 9;
    html += heading ? `<h4>${hl(l)}</h4>` : `<p>${hl(l)}</p>`;
  }
  return html + (list ? '</ul>' : '');
}
function postingTab(r) {
  const j = r.job;
  if (!j.text) return `<div class="note">This run was made before the app saved posting text. <a href="${esc(j.url)}" target="_blank" rel="noopener">Open the posting ↗</a>, or press Find my jobs on Home for a fresh run.</div>`;
  const also = (j.alsoListed || []).length ? `<p class="small muted">Also listed ${j.alsoListed.length} more time${j.alsoListed.length > 1 ? 's' : ''}: ${j.alsoListed.map((a, i) => `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.source)} ${i + 1}</a>`).join(' · ')}</p>` : '';
  return `${isSnippet(j) ? '<div class="note small" style="margin-bottom:12px">This is the 500-character snippet Adzuna shared, not the whole posting.</div>' : ''}
    <div class="row small" style="margin-bottom:10px"><mark class="ok">on your resume</mark><mark class="gap">asked for, not on your resume</mark><mark class="adj">via your degree</mark></div>
    <div class="card posting">${postingHTML(j.text, highlighter(r.highlight))}</div>${also}`;
}

function partHelp(p, s) {
  const L = p.label;
  if (L.startsWith('title: entry')) return 'Entry or associate level titles get a small boost.';
  if (L.startsWith('title:')) return 'How well the job title matches the kinds of roles you want (Preferences → Job titles).';
  if (L.startsWith('skills:')) return `Skills from your resume that the posting mentions, weighted, capped at ${s.skillsPointsMax}.`;
  if (L.startsWith('gaps:')) return `Tools the posting asks for that aren't on your resume: −${s.gapPenaltyEach} each, at most −${s.gapPenaltyMax}.`;
  if (L.startsWith('pay:')) return `Middle of the posted range. Full points at ${F.k(s.payFullScoreAnnual)}.`;
  if (L.startsWith('location:')) {
    const lp = s.locationPoints || {};
    return `Points by place: LA ${lp.la ?? 0}, San Diego ${lp.sd ?? 0}, LA or remote ${lp['la-remote'] ?? 0}, Orange County ${lp.oc ?? 0}, remote (US) ${lp['remote-us'] ?? 0}.`;
  }
  if (L.startsWith('fresh:')) return `Newer postings score higher: the first review batch closes in about 9 days.${(s.freshness || []).length ? ` ${s.freshness.map((f) => `${f.label} +${f.points}`).join(', ')}.` : ''}`;
  if (L.startsWith('years:')) { const y = s.yearsPoints; return `How many years of experience the posting asks for.${y ? ` Up to 3: +${y.le3}. Not stated: +${y.unknown}. 4 or 5: +${y.stretch}.` : ''}`; }
  if (L.startsWith('reach:')) return `A reach costs points instead of sinking the role. Only big reaches, adding up to ${s.tiers?.stretchReachMin ?? 8}+ points (a degree or clearance you don't have, modeling-heavy science, or senior plus 5 years), put a role in Stretch.`;
  if (L.startsWith('fit unverified')) return 'Only a snippet was read, so these checks could not run and add nothing. Paste the full posting to run them.';
  if (L === 'stretch role') return 'A reach (see the stretch tag below).';
  if (L.startsWith('staffing')) return 'Posted by a staffing agency, not the employer.';
  if (L.startsWith('pipeline')) return 'Wording like "talent pool" or "future opportunities": maybe not a live opening.';
  if (L.startsWith('repost')) return 'The same role was posted before; it may be hard to fill or stale.';
  if (L === 'contract') return 'A contract or temporary role.';
  if (L.startsWith('modeling-heavy')) return 'Asks for several machine-learning or experimentation methods.';
  if (L.startsWith('no SQL')) return 'The posting names none of SQL, Tableau, Power BI, BigQuery, Python or R.';
  if (L.startsWith('no pay range')) return 'California requires a pay range in postings; this one has none.';
  if (L.startsWith('Adzuna pay estimate')) return "Adzuna's own pay estimate is under your floor.";
  if (L.startsWith('past tie')) return 'A place you have a real connection with.';
  if (L.startsWith('preferred industry')) return 'An industry you marked as preferred.';
  return '';
}
function tagHelp(t, s) {
  const k = F.k(s.payFloorAnnual);
  // " (−4)" from her settings; nothing when the key is missing or 0 (settings saved before Dec 2's graded reaches).
  const pen = (key, extra = '') => (s.penalties?.[key] ? ` (−${s.penalties[key]}${extra})` : '');
  const M = [
    [/^overseas hours/, 'The posting sets its work hours on a clock outside the US. Work out what they are in LA time before applying (Singapore 11 am–8 pm is about 7 pm–4 am in LA). Shown, not in the fit.'],
    [/^contract$/, `Contract or temporary role (−${s.penalties.contract}). Contract roles need at least $${s.contractMinHourly}/h.`],
    [/^remote, US eligibility/, "Remote, but the posting doesn't say US residents are eligible. Check before applying."],
    [/^snippet only/, 'Adzuna shares only 500 characters; open the posting for the full text.'],
    [/^people-manager title/, "A people-manager title (project and program managers don't count as one). Her brief leaves people-manager roles out, so it can't be Best or Good fit; it shows under Reach when the pay is high, else More."],
    [/^title outside the analyst family/, "Not an analyst, BI or data title. The fit counts only the data asks (SQL, Tableau and so on), not the job's own work, so a high fit goes to Read the posting first."],
    [/^estimated pay under/, `Adzuna estimates the pay under ${k}; the employer may pay more.`],
    [/^stretch: senior or lead title, years unknown/, `A senior or lead title that doesn't say how many years it wants${pen('senior')}.${s.scoreModel === 'fit' ? " A Senior, Sr or Lead title can't be Best or Good fit; it shows under Reach when the pay is high, else More." : ''}`],
    [/^stretch: senior or lead title/, `A senior or lead title${pen('senior')}. The years it asks are scored on their own line.${s.scoreModel === 'fit' ? " A Senior, Sr or Lead title can't be Best or Good fit; it shows under Reach when the pay is high, else More." : ''}`],
    [/^stretch: asks/, `Asks 4–5 years of experience: a reach, still worth a look${pen('yearsFive', ' for 5 years')}.`],
    [/^stretch: PhD preferred/, `Prefers a PhD, not required${pen('phdPreferred')}.`],
    [/^stretch: master/, `Requires a master's degree${pen('mastersRequired')}.`],
    [/^stretch: modeling-heavy/, `A science role asking for several modeling methods${pen('modelingScience')}.`],
    [/^stretch: security clearance/, `Asks for a security clearance${pen('clearance')}.`],
    [/^modeling-heavy/, `Asks for several machine-learning or experimentation methods (−${s.penalties.modelingHeavy}).`],
    [/^no SQL, BI tool/, `Names no SQL, BI tool or Python (−${s.penalties.noCoreTool}); may not be a hands-on data role.`],
    [/^check: SQL and BI/, "From a short snippet: the title looks right but SQL and BI tools aren't confirmed."],
    [/^staffing agency/, `Posted by a staffing agency (−${s.penalties.staffing}).`],
    [/^pipeline or evergreen/, `"Talent pool" style wording (−${s.penalties.ghost}).`],
    [/^past tie/, `A real tie from your resume (+${s.bonuses.pastTie}).`],
    [/^repost$/, `Posted before under another listing (−${s.penalties.repost}).`],
    [/^pay is Adzuna estimate/, "The pay shown is Adzuna's estimate, not the employer's."],
    [/^no pay range listed/, `No pay range, which California requires (−${s.penalties.noPayInCA}).`],
  ];
  return M.find(([re]) => re.test(t))?.[1] || '';
}
// ---------- Why this score, hire model (Dec 2): Chance × Worth, each factor a × line ----------
function factorHelp(f, s) {
  const H = s.hire || {}, k = f.key;
  const tf = H.titleFactor || {}, pl = H.place || {}, g = H.gap || {};
  if (k === 'title') return `Recruiters and résumé screens read the title against your headline: analyst, BI or data titles ${xf(tf.data ?? 1)}, adjacent ones (ops, business, marketing, product, research, program, insights, reporting or strategy analyst, associate, coordinator, specialist) ${xf(tf.adjacent ?? 0.85)}, any other title that passed the gate ${xf(tf.other ?? 0.7)}.`;
  if (k === 'senior') return `A senior title ${xf(H.senior ?? 0.85)}: the years it asks are their own line.`;
  if (k === 'lead') return `A lead title ${xf(H.lead ?? 0.75)}. Staff, principal and director titles are left out.`;
  if (k === 'manager') return `A manager title ${xf(H.manager ?? 0.6)}; one asking more than ${(H.herYears ?? 3) + 1} years is left out.`;
  if (k === 'gap') {
    const why = f.sev === 'R' ? `The requirements ask for it, with no alternative you have: ${xf(g.R ?? 0.7)} each, and several multiply (4 = ×0.24).` : f.sev === 'P' ? `Preferred or nice to have: ${xf(g.P ?? 0.92)}.` : `Listed next to a tool you have ("Tableau, Looker or Power BI"): ${xf(g.A ?? 0.97)}.`;
    return f.tree ? `${why} Grow can plan this one.` : `${why} No Grow skill covers it (a system, certificate or language).`;
  }
  if (k === 'years') return `Years asked over yours (${H.herYears ?? 3}): one more ${xf(H.yearsOver?.[0] ?? 0.7)}, two more ${xf(H.yearsOver?.[1] ?? 0.45)}; ${s.yearsLimits?.dropFrom ?? 6}+ years are left out.`;
  if (k === 'yearsPreferred') return `Prefers more years than yours: ${xf(H.yearsPreferredOver ?? 0.9)}.`;
  if (k === 'masters') return `A master's required ${xf(H.masters?.required ?? 0.35)}, preferred ${xf(H.masters?.preferred ?? 0.9)}.`;
  if (k === 'phd') return `A PhD required ${xf(H.phd?.required ?? 0.35)}, preferred ${xf(H.phd?.preferred ?? 0.6)}.`;
  if (k === 'clearance') return `A security clearance you don't have: ${xf(H.clearance ?? 0.2)}.`;
  if (k === 'noCoreTool') return `The posting names none of SQL, Tableau, Power BI, BigQuery, Python or R: maybe not a hands-on data role (${xf(H.noCoreTool ?? 0.85)}).`;
  if (k === 'fresh') return `Early applicants get seen first; the first review batch closes in about 9 days.${(H.freshness || []).length ? ` ${H.freshness.map((x) => `${x.label} ${xf(x.x)}`).join(', ')}.` : ''}`;
  if (k === 'remote') return `Remote roles draw applicants from the whole country: ${xf(H.remote ?? 0.75)}. LA, San Diego and Orange County roles don't take this.`;
  if (k === 'staffing') return `Posted by a staffing agency, not the employer: ${xf(H.staffing ?? 0.85)}.`;
  if (k === 'ghost') return `"Talent pool" or "future opportunities" wording: maybe not a live opening (${xf(H.ghost ?? 0.5)}).`;
  if (k === 'repost') return `The same role was posted before: ${xf(H.repost ?? 0.85)}.`;
  if (k === 'noPayInCA') return `California requires a pay range in postings; this one has none (${xf(H.noPayInCA ?? 0.95)}).`;
  if (k === 'unverified') return 'Only a snippet was read: gaps, years and degree could not be checked, so Chance is at most this. Paste the full posting to check them.';
  if (k === 'pay') return `(midpoint − ${F.k(H.pay?.zero ?? 60000)}) ÷ (${F.k(H.pay?.full ?? 140000)} − ${F.k(H.pay?.zero ?? 60000)}), between ${H.pay?.min ?? 0.25} and 1.${f.payKind === 'none' ? ' No pay listed: the median of the kept roles with the same kind of title, labelled "estimated".' : f.payKind === 'estimate' ? " Adzuna's estimate, not the employer's." : ''}`;
  if (k === 'place') return `LA, San Diego and LA-or-remote ${xf(pl.la ?? 1)}, remote (US) ${xf(pl['remote-us'] ?? 0.95)}, Orange County ${xf(pl.oc ?? 0.9)}, remote with US eligibility unclear ${xf(pl['remote-unclear'] ?? 0.85)}.`;
  if (k === 'contract') return `A contract or temporary role: ${xf(H.contract ?? 0.85)}.`;
  return '';
}
function hireScoreCard(j, s) {
  const H = s.hire || {};
  const side = (name) => (j.factors || []).filter((f) => f.side === name);
  const rows = (list) => list.map((f) => `<tr><td><b>${esc(f.label)}</b><div class="why">${esc(factorHelp(f, s))}</div></td><td class="pts ${f.x < 1 ? 'minus' : ''}">${xf(f.x)}</td></tr>`).join('');
  const line = (list) => `100 ${list.filter((f) => f.x !== 1).map((f) => `× ${Number(f.x).toFixed(2)}`).join(' ')}`;
  const ch = side('chance'), wo = side('worth');
  const atMost = isSnippet(j) ? 'at most ' : '';
  const cov = j.coverage;
  const covLine = cov ? `<p class="small">The posting asks for <b>${cov.asked}</b> tool${cov.asked === 1 ? '' : 's'}; you have <b>${cov.has}</b>${cov.missing.length ? ` (missing: ${cov.missing.map(esc).join(', ')})` : cov.asked ? ' 🎉' : ''}. Asking for fewer things costs nothing: this is shown, never scored.</p>` : '';
  return `<div class="card"><h3>💡 How ${j.score} comes about</h3>
    <p><b>Score = Chance × Worth / 100 = ${atMost}${j.chance} × ${j.worth} / 100 = ${j.score}</b> (rounded).</p>
    <h4>🎯 Chance ${atMost}${j.chance}: how likely they call you back</h4>
    <p class="muted small">Starts at 100 (a fresh, local posting asking for what you have); each line multiplies it.</p>
    <table class="parts">${rows(ch)}<tr class="total"><td>Chance: ${line(ch)} = ${j.chance}</td><td class="pts">${j.chance}</td></tr></table>
    ${covLine}
    <h4>💎 Worth ${j.worth}: is it worth having</h4>
    <table class="parts">${rows(wo)}<tr class="total"><td>Worth: ${line(wo)} = ${j.worth}</td><td class="pts">${j.worth}</td></tr></table>
    ${j.gateNote ? `<p class="muted small">Why it's here: ${esc(j.gateNote)}.</p>` : ''}
    <p class="muted small">These numbers are guesses (priors), not measurements; Preferences → Scoring lists them all.</p>
    <p class="muted small">Section: <b>${TIER_NAME[j.tier]}</b> (${hireTierWhy(j.tier, s)}).</p></div>`;
}
// Fit model (Dec 3): each thing the posting asks is a line, met or not; the fit is their weighted share.
function fitScoreCard(j, s) {
  const FT = s.fit || {};
  const W = FT.weight || { required: 1, preferred: 0.5 };
  const items = (j.factors || []).filter((f) => f.side === 'fit');
  const metText = (f) => (f.met >= 1 ? '✓ has it' : f.met > 0 ? `${Math.round(f.met * 100)}%` : '✗ no');
  const help = (f) => f.key === 'years' ? (f.assumed ? 'The title says senior, lead or manager but the posting states no years; counted as the years in Preferences → Scoring. An assumption, not something the posting says.' : 'Your years over the years asked, at most 1.')
    : f.key === 'yearsPreferred' ? 'Preferred, so it counts half.' : f.key === 'degree' ? (f.met >= 1 ? 'Your B.A. in Data Science (UC Berkeley, 2022).' : "A degree level you don't have.") : f.key === 'clearance' ? "A security clearance you don't have."
    : f.est && f.key === 'gap' ? "Adzuna's search found it in the posting, and it isn't on your resume. Required or preferred is unknown, so it counts 1."
    : f.est && f.skill ? "Adzuna's search found it in the posting, and it's on your resume. Required or preferred is unknown, so it counts 1."
    : f.key === 'gap' ? (f.req === 'required' ? 'In the requirements, not on your resume.' : 'Preferred or a plus, not on your resume: counts half.') : f.skill ? (f.req === 'required' ? 'In the requirements, and on your resume.' : 'Preferred, and on your resume: counts half.') : '';
  const rows = items.map((f) => `<tr><td><b>${esc(f.label)}</b> <span class="muted small">(${f.req === 'unknown' ? 'required or preferred unknown' : f.req}, weight ${f.w})</span><div class="why">${esc(help(f))}</div></td><td class="pts ${f.met < 1 ? 'minus' : 'plus'}">${metText(f)}</td></tr>`).join('');
  const arith = items.length ? `(${items.map((f) => (f.met === 1 ? f.w : `${f.w} × ${f.met}`)).join(' + ')}) ÷ (${items.map((f) => f.w).join(' + ')}) = ${j.fitMet} ÷ ${j.fitOf}` : '';
  const P = j.fitProbe || {};
  const estLine = isEst(j) ? `<p class="note small">🔎 <b>Estimated from Adzuna's search:</b> the posting mentions ${esc((P.found || []).join(', ') || 'none of the items checked')} anywhere in the text; required vs preferred unknown; ${esc((P.notProbed || []).map((x) => x.name).join(', ') || 'Excel')} can't be checked. Paste the full posting for the exact fit.${P.years != null ? ` Years: the largest "N years" in the posting is ${P.years}.` : ''}</p>` : '';
  const head = (j.fit == null ? `<p><b>Fit unknown.</b> ${esc(j.fitNote || '')}</p>` : `<p><b>${isEst(j) ? 'Estimated fit' : 'Fit'} = what you have ÷ what the posting asks = ${j.fitMet} ÷ ${j.fitOf} = ${j.fit}%</b> (rounded).</p>`) + estLine;
  const others = (j.matched || []).filter((m) => !items.some((f) => f.skill === m));
  const extra = isEst(j) ? `${(P.partly || []).length ? `<p class="muted small">Searched only in part: ${P.partly.map((x) => `${esc(x.name)} (${esc(x.why)})`).join('; ')}.</p>` : ''}${(P.notProbed || []).length ? `<p class="muted small">Not searched: ${P.notProbed.map((x) => `${esc(x.name)} (${esc(x.why)})`).join('; ')}.</p>` : ''}${(P.notFound || []).length ? `<p class="muted small">Searched and not in the posting: ${esc(P.notFound.join(', '))}.</p>` : ''}${P.calls ? `<p class="muted small">${P.calls} Adzuna searches${P.at ? `, ${esc(when(P.at))}` : ''}. Every found item counts 1 and a master's mention ½ (choices, not measurements); measured on full postings, the estimate runs about 4 points under the exact fit on average.</p>` : ''}` : '';
  return `<div class="card"><h3>💡 How ${j.fit ?? '?'} comes about${isEst(j) ? ' (estimated)' : ''}</h3>${head}
    <p class="muted small">Every requirement the posting states is one line: required lines count ${W.required}, preferred ones ${W.preferred}. Nothing about how fresh it is, how many people apply, who posted it, the pay or the place is in the score: those are filters and facts.</p>
    ${items.length ? `<table class="parts">${rows}<tr class="total"><td>${arith}</td><td class="pts">${j.fit ?? '?'}</td></tr></table>` : ''}
    ${others.length ? `<p class="muted small">Also named in the posting but not counted (soft skills, or mentioned outside the requirements): ${others.map(esc).join(', ')}.</p>` : ''}
    ${(j.fitGate || []).length ? `<p class="small">⚠️ Needs ${esc(j.fitGate.join(', '))}: a minimum qualification you don't have, so it can't be Best or Good fit.</p>` : ''}
    ${j.gateNote ? `<p class="muted small">Why it's here: ${esc(j.gateNote)}.</p>` : ''}
    ${extra}<p class="muted small">Section: <b>${tierName(j.tier, 'fit')}</b> (${fitTierWhy(j, FT)}${isEst(j) ? ', on the estimate' : ''}).</p></div>`;
}
function fitTierWhy(j, FT) {
  const best = FT.best ?? 90, good = FT.good ?? 80, q = FT.qualified ?? 70, pay = FT.reachPayMin ?? 116000;
  const gated = (j.fitGate || []).length > 0;
  return {
    apply: `fit ${best}+ and no credential you lack`,
    strong: `fit ${good}–${best - 1} and no credential you lack`,
    check: isEst(j) ? (j.fit == null ? "Adzuna's search found none of the tools or methods on your resume" : 'estimated fits stay here when Preferences say so (adzuna.probe.placeInSections off)') : 'fit unknown until you read the full posting',
    stretch: `${gated ? 'a credential you lack' : `fit under ${q}`}, with pay at ${F.k(pay)}+`,
    more: gated ? `a credential you lack, and pay under ${F.k(pay)}` : (j.fit ?? 0) >= q ? `fit ${q}–${good - 1}` : `fit under ${q} with pay under ${F.k(pay)}`,
  }[j.tier];
}
function hireTierWhy(tier, s) {
  const H = s.hire || {}, t = s.tiers || {};
  return {
    apply: `score ${H.applyMinScore}+ and posted within ${Math.round((t.applyTodayMaxAgeHours ?? 168) / 24)} days`,
    strong: `score ${H.strongMinScore}+, with Chance ${H.stretchChanceBelow}+`,
    check: `only a snippet was read and its score (a ceiling) is ${H.checkMinScore}+; a snippet role can't be Apply today or Strong until the full posting is read`,
    stretch: `Chance under ${H.stretchChanceBelow} but Worth ${H.stretchWorthMin}+: a long shot that would be well worth having`,
    more: `kept by the filters with a lower score, or Chance under ${H.stretchChanceBelow} with Worth under ${H.stretchWorthMin}`,
  }[tier];
}
function whyTab(r) {
  const j = r.job, s = r.settings;
  if (isFit(j)) return fitScoreCard(j, s) + whyCards(j, s);
  if (isHire(j)) return hireScoreCard(j, s) + whyCards(j, s);
  const sum = Math.round(j.parts.reduce((t, p) => t + p.points, 0) * 10) / 10;
  const arith = j.parts.map((p, i) => `${p.points < 0 ? '−' : i ? '+' : ''}${Math.abs(p.points)}`).join(' ');
  const t = s.tiers;
  const tierWhy = { apply: `score ${t.applyTodayMinScore}+ and posted within ${Math.round(t.applyTodayMaxAgeHours / 24)} days`, strong: `score ${t.strongMinScore}+`, check: `only a snippet was read and the score is ${t.checkMinScore ?? t.stretchMinScore}+; a snippet role can't be Apply today or Strong until the full posting is read`, stretch: t.stretchReachMin != null ? `reaches adding up to ${t.stretchReachMin}+ points and a score of ${t.stretchMinScore}+: a degree or clearance you don't have, modeling-heavy science, or senior plus 5 years` : `a stretch tag and score ${t.stretchMinScore}+`, more: 'kept by the filters with a lower score' }[j.tier];
  return `<div class="card"><h3>💡 How ${j.score} adds up</h3><table class="parts">
    ${j.parts.map((p) => `<tr><td><b>${esc(p.label)}</b><div class="why">${esc(partHelp(p, s))}</div></td><td class="pts ${p.points > 0 ? 'plus' : p.points < 0 ? 'minus' : ''}">${p.points > 0 ? '+' : p.points < 0 ? '−' : ''}${Math.abs(p.points)}</td></tr>`).join('')}
    <tr class="total"><td>Total: ${arith} = ${sum}, rounded to ${j.score}</td><td class="pts">${j.score}</td></tr></table>
    <p class="muted small">Section: <b>${TIER_NAME[j.tier]}</b> (${tierWhy}).${s.scoreModel === 'hire' ? ' This run was scored with the old points model, before Dec 2.' : ''}</p></div>` + whyCards(j, s);
}
// The skills and tags cards, the same for both models.
function whyCards(j, s) {
  const sevName = { R: 'required', P: 'preferred', A: 'next to a tool you have', S: "found by Adzuna's search" };
  return `<div class="card"><h3>🧰 Skills</h3>
      <p><b>On your resume and in the posting:</b></p><div class="chips">${j.matched.map((x) => `<span class="chip ok">${esc(x)}</span>`).join('') || '<span class="muted">none named</span>'}</div>
      ${j.adjacent.length ? `<p><b>Covered by your degree</b> (not a listed skill):</p><div class="chips">${j.adjacent.map((x) => `<span class="chip lav">${esc(x)}</span>`).join('')}</div>` : ''}
      <p><b>Asked for, not on your resume:</b></p><div class="chips">${j.gaps.map((x) => `<span class="chip gap">${esc(x)}${j.gapSev?.[x] && sevName[j.gapSev[x]] ? ` <small>(${sevName[j.gapSev[x]]})</small>` : ''}</span>`).join('') || (isSnippet(j) ? '<span class="muted">unknown: only a snippet was read</span>' : '<span class="muted">no tool gaps found 🎉</span>')}</div>
      ${isSnippet(j) ? `<p><b>Not checked</b> (${isEst(j) ? "Adzuna's search can't tell" : 'only a snippet was read'}):</p><div class="chips">${(j.unchecked?.length ? j.unchecked : ['years asked', 'tools asked', 'skill gaps']).map((x) => `<span class="chip warn">${esc(x)}</span>`).join('')}</div>` : ''}</div>
    <div class="card"><h3>🏷️ Tags, in plain words</h3><div class="tag-list">${j.tags.map((x) => `<div><span class="chip${tagClass(x)}">${esc(tagText(x))}</span><span>${esc(isHire(j) || isFit(j) ? tagHelp(x, s).replace(/ \([−+][0-9][^)]*\)/g, '') : tagHelp(x, s))}</span></div>`).join('') || '<span class="muted">No tags: nothing unusual about this one.</span>'}</div></div>`;
}

// Tiny Markdown: headings, bold, italics, links, lists, tables, quotes.
function md(src) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const lines = String(src).replace(/\r/g, '').split('\n');
  let out = '', i = 0;
  const isBlock = (l) => /^#{1,6}\s|^\||^>|^\s*([-*]|\d+\.)\s+/.test(l);
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (/^#{1,6}\s/.test(l)) { const n = Math.min(6, l.match(/^#+/)[0].length + 1); out += `<h${n}>${inline(l.replace(/^#+\s*/, ''))}</h${n}>`; i++; continue; }
    if (/^\|/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = rows.filter((r, k) => !(k === 1 && /^\|?[\s:|-]+\|?$/.test(r)));
      out += `<table><thead><tr>${cells(body[0]).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.slice(1).map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      continue;
    }
    if (/^>/.test(l)) { const q = []; while (i < lines.length && /^>/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, '')); out += `<blockquote>${inline(q.join(' '))}</blockquote>`; continue; }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const ordered = /^\s*\d+\./.test(l), items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ''));
      out += `<${ordered ? 'ol' : 'ul'}>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`;
      continue;
    }
    const p = [];
    while (i < lines.length && lines[i].trim() && !isBlock(lines[i])) p.push(lines[i++]);
    out += `<p>${inline(p.join(' '))}</p>`;
  }
  return out;
}
const copyBtn = (text) => `<button class="copy" data-copy="${esc(text)}">Copy</button>`;
function addCopyButtons(root) {
  for (const el of $$('li, td, p', root)) {
    const m = el.textContent.trim().match(/^["“]([^"”]{20,})["”]/);
    if (m && !$('.copy', el)) el.insertAdjacentHTML('beforeend', copyBtn(m[1]));
  }
  for (const h of $$('h2, h3', root)) {
    if (/skills line|summary line|recruiter note/i.test(h.textContent) && h.nextElementSibling?.tagName === 'P') h.nextElementSibling.insertAdjacentHTML('beforeend', copyBtn(h.nextElementSibling.textContent.trim()));
  }
}
const STATUS_CHIP = { match: 'ok', partial: 'lav', gap: 'gap', unclear: '' };
function autoHTML(a) {
  const reqs = a.requirements.map((q) => `<div class="req-row"><div><span class="chip ${STATUS_CHIP[q.status]}">${q.status === 'unclear' ? 'check' : q.status}</span> ${esc(q.requirement)}</div>
    ${q.evidence.map((e) => `<div class="q">“${esc(e.text)}” <span class="muted small">(${esc(e.where)})</span>${copyBtn(e.text)}</div>`).join('')}
    ${q.lacking.length ? `<div class="small muted" style="margin-top:4px">Not on your resume: ${q.lacking.map(esc).join(', ')}</div>` : ''}</div>`).join('');
  return `<div class="row" style="margin-bottom:12px"><span class="label-auto">⚙️ Automatic prep</span><span class="muted small">Built by code from your resume file. Every quote is your own bullet, word for word; nothing is added or changed.</span></div>
    <div class="card"><h3>⭐ Lead with these 3 bullets</h3><ol>${a.lead.map((b) => `<li style="margin:8px 0">“${esc(b.text)}” <span class="muted small">(${esc(b.where)})</span>${copyBtn(b.text)}</li>`).join('')}</ol></div>
    <div class="card"><h3>🧰 Your skills, this posting's words first</h3>${a.skillsLines.map((l) => `<p>${esc(l.text)}${copyBtn(l.text)}</p>`).join('')}
      <div class="hint">The same skills as your resume, reordered so the ones this posting names come first. Nothing added.</div></div>
    <div class="card"><h3>📋 Requirements vs your record</h3>${a.reqFound ? '' : '<p class="small muted">No requirements heading was found, so these lines come from the whole posting.</p>'}
      <div class="req">${reqs || '<p class="muted">No requirement lines found.</p>'}</div></div>
    <div class="card"><h3>🌱 Honest gaps</h3><ul>${a.gaps.map((g) => `<li>${esc(g)}</li>`).join('') || '<li>None found by code. Read the posting once more anyway.</li>'}</ul></div>`;
}
function prepTab(r) {
  const j = r.job;
  if (r.packet?.kind === 'claude') {
    return `<div class="row" style="margin-bottom:12px"><span class="label-auto" style="background:var(--okbg);color:var(--ok)">✍️ Written by Claude</span><span class="muted small">${esc(r.packet.path)} · quotes checked against your resume</span></div>
      <div class="card md" id="packet">${md(r.packet.md)}</div>`;
  }
  let html = '';
  if (r.packet?.kind === 'short') html += `<div class="row" style="margin-bottom:12px"><span class="label-auto">⚙️ Short packet, written by code</span><span class="muted small">${esc(r.packet.path)}</span></div><div class="card md" id="packet">${md(r.packet.md)}</div>`;
  if (r.auto) html += (html ? '<h2>Automatic prep</h2>' : '') + autoHTML(r.auto);
  if (!r.packet && !r.auto) html += '<div class="note">This run did not save the posting text, so automatic prep can\'t be built. Press Find my jobs for a fresh run.</div>';
  html += `<div class="card" style="margin-top:16px"><h3>✍️ Want a deeper, hand-written packet?</h3>
    <p class="muted">Queue it for Claude. Claude can't be called from this app, so the role waits in a list; in his next Claude session, Alex says <b>"write the queued packets"</b>, and the packet shows up here.</p>
    <button class="btn soft" id="queue" ${j.queued ? 'disabled' : ''}>${j.queued ? 'Queued for Claude ✓' : '💌 Queue for Claude'}</button></div>`;
  return html;
}
function bindPrep(stamp, r) {
  const p = $('#packet');
  if (p) addCopyButtons(p);
  const q = $('#queue');
  if (q) q.onclick = async () => {
    try { const x = await api('/api/prep/queue', { stamp, id: r.job.id }); r.job.queued = true; q.disabled = true; q.textContent = 'Queued for Claude ✓'; toast(`Queued 💌 ${x.count} role${x.count > 1 ? 's' : ''} waiting for Claude.`); }
    catch (e) { toast(e.message, true); }
  };
}
function tailorCTA(stamp, r) {
  const v = r.resume?.versions || [];
  return `<div class="card cta"><div><h3>✂️ Make your resume for this job</h3><p class="muted" style="margin:0">Your resume and these suggestions side by side: apply the ones you like, edit anything, then download a PDF or Word file named for this job. Your main resume never changes.${v.length ? ` <b>${v.length} version${v.length > 1 ? 's' : ''} saved.</b>` : r.resume?.draft ? ' <b>A draft is waiting.</b>' : ''}</p></div>
    <a class="btn" href="#/tailor/${enc(stamp)}/${enc(r.job.id)}">${v.length || r.resume?.draft ? 'Open the tailor' : 'Start tailoring'} →</a></div>`;
}
function trackerTab(r) {
  const j = r.job;
  const rv = r.resume?.versions || [];
  const resumeCard = `<div class="card"><h3>📄 Resume for this role</h3>${rv.length ? rv.map((v) => `<div class="small">v${v.v} · ${esc(when(v.savedAt))} · ${versionLinks(r.resume.folder, v)}</div>`).join('') : '<p class="muted" style="margin:0">No tailored version yet.</p>'}
    <div class="row" style="margin-top:10px"><a class="btn soft small" href="#/tailor/${enc(S.jobData.key.split('|')[0])}/${enc(j.id)}">✂️ Tailor resume</a></div></div>`;
  return `${resumeCard}<div class="card"><h3>📌 Where are you with this one?</h3>
    <div class="pills">${STATUSES.map((s) => `<button class="pill ${j.status === s ? 'on' : ''}" data-status="${s}">${STATUS_ICON[s]} ${s}</button>`).join('')}</div>
    <div class="hint" style="margin-top:10px">Saved right away${WEB() ? ' and synced to your other devices' : ' to data/tracker.csv'}. "skip" hides the role from your lists; "applied" roles never show as new again.</div>
    <div class="small" style="margin-top:8px"><a href="#/add">➕ Found a role somewhere else? Add it to your list</a></div></div>
    <div class="card"><h3>🗒️ Notes</h3><textarea id="notes" placeholder="Who you talked to, what you sent, dates…">${esc(j.notes)}</textarea>
    <div class="row" style="margin-top:10px"><button class="btn small" id="save-notes">Save notes</button><span id="n-msg" class="saved"></span></div></div>`;
}
function bindTracker(stamp, r) {
  for (const b of $$('[data-status]')) b.onclick = async () => {
    try {
      const x = await api('/api/tracker', { stamp, id: r.job.id, status: b.dataset.status });
      r.job.status = x.status;
      $$('[data-status]').forEach((y) => y.classList.toggle('on', y.dataset.status === x.status));
      $('#head-status').textContent = `${STATUS_ICON[x.status]} ${x.status}`;
      toast(x.status === 'applied' ? 'Marked applied 📨 Good luck!' : x.status === 'offer' ? 'An offer! 🎉🎉🎉' : `Saved: ${x.status}`);
    } catch (e) { toast(e.message, true); }
  };
  $('#save-notes').onclick = async () => {
    try { const x = await api('/api/tracker', { stamp, id: r.job.id, notes: $('#notes').value }); r.job.notes = x.notes; $('#n-msg').textContent = 'Saved ✓'; }
    catch (e) { toast(e.message, true); }
  };
}

// ---------- preferences ----------
function rangeField(label, path, min, max, step, fmt, hint) {
  const v = getP(S.draft, path);
  return `<div><div class="field-label"><span>${label}</span><span class="val" data-out="${path}" data-fmt="${fmt}">${F[fmt](v)}</span></div>
    <input type="range" min="${min}" max="${max}" step="${step}" value="${esc(v)}" data-path="${path}" data-kind="num" aria-label="${esc(label)}">${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
}
function numField(label, path, hint, min = 0, max = 1000, step = 1) {
  return `<label class="row" style="justify-content:space-between;margin:8px 0"><span>${label}${hint ? `<div class="hint">${hint}</div>` : ''}</span>
    <input type="number" class="num" min="${min}" max="${max}" step="${step}" value="${esc(getP(S.draft, path))}" data-path="${path}" data-kind="num" aria-label="${esc(label)}"></label>`;
}
function toggle(label, path, kind = 'bool') {
  const v = getP(S.draft, path);
  const on = kind === 'notdisabled' ? !v : v !== false;
  return `<label class="toggle ${on ? 'on' : ''}"><input type="checkbox" data-path="${path}" data-kind="${kind}" ${on ? 'checked' : ''}><span class="sw"></span>${label}</label>`;
}
function seg(path, options) {
  const cur = getP(S.draft, path);
  return `<div class="segmented">${options.map(([v, l]) => `<button type="button" data-seg="${path}" data-value="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}
function chipList(path, placeholder) {
  const list = getP(S.draft, path) || [];
  return `<div class="chips">${list.map((c, i) => `<span class="chip">${esc(c)}<button data-remove="${path}" data-i="${i}" title="Remove ${esc(c)}">×</button></span>`).join('')}</div>
    <input class="text" data-add="${path}" placeholder="${esc(placeholder)} (press Enter)" style="margin-top:8px;max-width:340px">`;
}
const PEN_LABEL = { stretch: 'Stretch role (old rule)', senior: 'Senior or lead title', yearsFive: 'Asks 5 years', mastersRequired: "Master's required", phdPreferred: 'PhD preferred', modelingScience: 'Modeling-heavy science role', staffing: 'Staffing agency', ghost: '"Talent pool" wording', repost: 'Repost', noPayInCA: 'No pay range (CA)', contract: 'Contract role', remoteUnclear: 'Remote, US eligibility unclear', modelingHeavy: 'Modeling-heavy analyst role', noCoreTool: 'No SQL, BI tool or Python named', payEstimateUnderFloor: 'Adzuna pay estimate under the floor', clearance: 'Security clearance' };
// Scoring (Dec 2): the Chance × Worth factors, the sections and the title gate. Every number is a guess (a prior);
// the old points model's fields stay below, marked "old points model", for the rollback switch.
// Scoring (Dec 3): the fit model. One number, the share of what the posting asks that she has; the rest are filters.
function fitPrefs(d) {
  const FT = d.fit || {};
  const f = (label, path, hint = '', min = 0, max = 100, step = 1) => numField(label, `fit.${path}`, hint, min, max, step);
  return `<div class="card"><h3>🧩 Scoring: fit</h3>
    <p class="muted small">Fit = what she has ÷ what the posting asks. Every requirement the posting states is one line (a tool, years, a degree, a clearance); required lines count 1, preferred ones less. Freshness, applicant pools, who posted it, pay and place are never in the score (Alex, Dec 3). Sections are the US federal hiring categories: Best 90+, Good 80+, Qualified 70+ (docs/fit-model.md).</p>
    <div class="field-label"><span>Score with</span></div>${seg('scoreModel', [['fit', 'Fit (since Dec 3)'], ['hire', 'Chance × Worth (Dec 2)'], ['points', 'Old points model']])}
    <div class="grid2">
      ${f('Her years of experience', 'herYears', 'Instructor 2025–26, BI intern 2023, lab manager 2021–22 (Alex: 3).', 0, 40, 1)}
      ${f('Her years on project and program roles', 'pm.herYears', 'Lab manager 2021–22, the role that ran a program. Alex to confirm.', 0, 40, 1)}
      ${f('A preferred line counts', 'weight.preferred', 'Required lines count 1.', 0, 1, 0.05)}
      ${f('Senior title with no years: counted as asking', 'seniorAssumedYears', 'An assumption, shown on the role.', 1, 20, 1)}
      ${f('Tools or methods needed for a fit', 'minSkillItems', 'Fewer, and the role goes to "Read the posting first".', 0, 10, 1)}
      ${f('"Best fit": lowest fit', 'best')}${f('"Good fit": lowest fit', 'good')}${f('"Qualified": lowest fit', 'qualified', 'Below it, a role can be a Reach.')}
      ${f('"Reach": pay midpoint at least', 'reachPayMin', '', 0, 1000000, 1000)}
      ${f('"Apply today": posted within (days)', 'applyTodayDays', 'Best and Good fits this new get their own section on top. Not in the score. 0 turns it off.', 0, 60, 1)}
      ${f('Pay order inside a section: steps of ($)', 'payStep', 'Roles within one step are ordered by fit.', 0, 100000, 1000)}</div>
    <p class="muted small">Within a section, roles near you come first (LA and San Diego, then Orange County, then remote), then higher pay, then fit, then newest.${FT.credentials ? ` Credentials that keep a role out of Best and Good fit when required: a master's, a PhD, a clearance, ${FT.credentials.map(esc).join(', ')}.` : ''}</p>
  </div>`;
}
function hirePrefs(d) {
  const H = d.hire;
  if (!H) return `<div class="card"><h3>⚖️ Scoring</h3><p class="muted">These settings were saved before Dec 2, so roles are scored with the code's Chance × Worth defaults. Save once on Alex's PC to see them here.</p></div>`;
  const f = (label, path, hint = '', min = 0, max = 2, step = 0.01) => numField(label, `hire.${path}`, hint, min, max, step);
  return `<div class="card"><h3>⚖️ Dec 2 model: Chance × Worth <span class="muted small">(used only when "Score with" says so)</span></h3>
    <p class="muted small">Score = Chance × Worth / 100. <b>Chance</b> (0–100) is how likely they call you back: it starts at 100 and each factor multiplies it. <b>Worth</b> (0–100) is how good the job would be: pay × place × contract. Every factor is a guess, not a measurement (DECISIONS.md #18).</p>
    <h4>🎯 Chance</h4><div class="grid2">
      ${f('Your years of experience', 'herYears', 'Instructor 2025–26, BI intern 2023, lab manager 2021–22. Alex to confirm; the employer decides how an internship and teaching count.', 0, 40, 1)}
      ${f('Missing tool, required', 'gap.R')}${f('Missing tool, preferred', 'gap.P')}${f('Missing tool listed next to one you have', 'gap.A')}
      ${f('Asks 1 year more than yours', 'yearsOver.0')}${f('Asks 2 years more than yours', 'yearsOver.1')}${f('Prefers more years than yours', 'yearsPreferredOver')}
      ${f("Master's required", 'masters.required')}${f("Master's preferred", 'masters.preferred')}${f('PhD required', 'phd.required')}${f('PhD preferred', 'phd.preferred')}
      ${f('Senior title', 'senior')}${f('Lead title', 'lead')}${f('Manager title', 'manager')}${f('Security clearance', 'clearance')}
      ${f('Title: analyst, BI or data', 'titleFactor.data')}${f('Title: adjacent (ops, business, marketing…)', 'titleFactor.adjacent')}${f('Title: anything else that passed the gate', 'titleFactor.other')}
      ${f('Remote (a national applicant pool)', 'remote')}${f('Staffing agency', 'staffing')}${f('"Talent pool" wording', 'ghost')}${f('Repost', 'repost')}
      ${f('No SQL, BI tool or Python named', 'noCoreTool')}${f('No pay range (California)', 'noPayInCA')}</div>
    <p><b>Freshness</b></p>${(H.freshness || []).map((x, i) => `<div class="row" style="margin:6px 0">Up to <input type="number" class="num" min="1" max="10000" value="${x.maxHours}" data-path="hire.freshness.${i}.maxHours" data-kind="num" aria-label="hours"> hours old → × <input type="number" class="num" min="0" max="2" step="0.01" value="${x.x}" data-path="hire.freshness.${i}.x" data-kind="num" aria-label="factor"> <span class="muted small">(${esc(x.label)})</span></div>`).join('')}
    <h4>💎 Worth</h4><div class="grid2">
      ${f('Pay worth nothing at', 'pay.zero', '', 0, 1000000, 1000)}${f('Pay worth everything at', 'pay.full', '', 0, 1000000, 1000)}${f('Lowest pay factor', 'pay.min')}${f('Pay not listed and no median', 'pay.unknown')}
      ${f('LA', 'place.la')}${f('San Diego', 'place.sd')}${f('LA or remote', 'place.la-remote')}${f('Orange County', 'place.oc')}${f('Remote (US)', 'place.remote-us')}${f('Remote, US unclear', 'place.remote-unclear')}
      ${f('Contract role', 'contract')}</div>
    <h4>📚 Sections <span class="muted small">(fixed numbers, set from the Dec 2 run)</span></h4><div class="grid2">
      ${f('"Apply today": lowest score', 'applyMinScore', 'Also posted within the hours set under the old sections below.', 0, 100, 1)}${f('"Strong": lowest score', 'strongMinScore', '', 0, 100, 1)}
      ${f('"Read the posting first": lowest score', 'checkMinScore', '', 0, 100, 1)}${f('"Stretch": Chance under', 'stretchChanceBelow', '', 0, 100, 1)}${f('"Stretch": Worth at least', 'stretchWorthMin', '', 0, 100, 1)}</div>
    <h4>🚪 Titles outside the analyst family</h4><div class="grid2">
      ${f('Core skills needed, including SQL', 'gateMinSkills', `Her core skills: ${(H.gateSkills || []).map((s) => esc(s.key)).join(', ')}.`, 1, 10, 1)}${f('…or this many without SQL', 'gateMinWithout', '', 1, 10, 1)}</div>
  </div>`;
}
async function prefs() {
  await loadSettings();
  const d = S.draft;
  const y = window.scrollY;
  const warn = (S.check?.warnings || []).map((w) => `<li><span class="mono">${esc(w.path)}</span> ${esc(w.message)}</li>`).join('');
  view.innerHTML = `<div class="narrow"><h1>Preferences</h1><p class="muted">Everything the finder uses to choose and rank roles. Change anything, then press <b>Save</b> at the bottom. ${WEB() ? 'It saves to your account and reaches Alex\'s PC on its next sync.' : 'The old file is kept in config/history.'}</p>
  <div class="prefs">
    ${fitPrefs(d)}${hirePrefs(d)}
    <div class="card"><h3>💰 Pay</h3><div class="grid2">
      ${rangeField('Lowest pay you\'d take', 'payFloorAnnual', 40000, 200000, 5000, 'k', 'Roles whose posted top pay is under this are left out (hourly × 2080). Roles without pay stay in.')}
      ${rangeField('Pay that earns full points (old points model)', 'payFullScoreAnnual', 60000, 250000, 5000, 'k', 'The middle of the range at or above this earns all the pay points.')}
      ${rangeField('Pay that earns no points (old points model)', 'payZeroScoreAnnual', 0, 150000, 5000, 'k')}
      <div>${numField('Contract roles: lowest hourly pay', 'contractMinHourly', 'In dollars per hour.', 0, 300)}<div class="field-label" style="margin-top:10px"><span>Contract roles</span></div>${seg('contractRoles', [['keep', `Keep (−${d.penalties.contract})`], ['drop', 'Leave out']])}</div>
    </div></div>

    <div class="card"><h3>🕒 Freshness</h3>
      ${rangeField('Oldest posting to keep', 'maxAgeDays', 3, 60, 1, 'days', 'Early applicants get seen first; the first review batch closes in about 9 days.')}
      <p><b>Points for newer postings</b> (old points model)</p>${d.freshness.map((f, i) => `<div class="row" style="margin:6px 0">Up to <input type="number" class="num" min="1" max="10000" value="${f.maxHours}" data-path="freshness.${i}.maxHours" data-kind="num" aria-label="hours"> hours old → <input type="number" class="num" min="-50" max="100" value="${f.points}" data-path="freshness.${i}.points" data-kind="num" aria-label="points"> points <span class="muted small">(${esc(f.label)})</span></div>`).join('')}
    </div>

    <div class="card"><h3>📍 Where</h3>
      <div class="toggles">${toggle('Los Angeles', 'areas.la')}${toggle('San Diego', 'areas.sd')}${toggle('Orange County', 'areas.oc')}${toggle('Remote (US)', 'areas.remote')}</div>
      <p class="muted small" style="margin-top:12px">Points by place: old points model only (Chance × Worth uses Scoring above).</p><div class="grid2">
        ${numField('LA points', 'locationPoints.la', '', -50, 100)}${numField('LA or remote points', 'locationPoints.la-remote', '', -50, 100)}
        ${d.locationPoints.sd != null ? numField('San Diego points', 'locationPoints.sd', '', -50, 100) : ''}
        ${numField('Orange County points', 'locationPoints.oc', '', -50, 100)}${numField('Remote (US) points', 'locationPoints.remote-us', '', -50, 100)}
        ${numField('Remote, US unclear points', 'locationPoints.remote-unclear', '', -50, 100)}</div>
      <p><b>Places that count as LA</b></p>${chipList('places.la', 'Add an LA city')}
      ${d.places.sd ? `<p><b>Places that count as San Diego</b></p>${chipList('places.sd', 'Add a San Diego County city')}` : ''}
      <p><b>Places that count as Orange County</b></p>${chipList('places.oc', 'Add an OC city')}
    </div>

    <div class="card"><h3>🎓 Seniority and years</h3>
      <div class="field-label"><span>Senior or Lead titles that don't say how many years</span></div>${seg('seniorUnknownYears', [['drop', 'Leave them out'], ['keep', 'Keep as stretch']])}
      <div class="grid2" style="margin-top:10px">
        ${numField('Leave out roles asking this many years or more', 'yearsLimits.dropFrom', '', 1, 20)}
        ${numField('Mark as stretch from this many years', 'yearsLimits.stretchFrom', '', 1, 20)}
        ${numField('Senior or Lead titles: most years kept', 'yearsLimits.seniorMax', '', 1, 20)}
        ${numField('Points when asking under the stretch limit (old points model)', 'yearsPoints.le3', '', -50, 100)}
        ${numField('Points when years aren\'t stated (old points model)', 'yearsPoints.unknown', '', -50, 100)}
        ${numField('Points for a stretch number of years (old points model)', 'yearsPoints.stretch', '', -50, 100)}</div>
    </div>

    <div class="card"><h3>🏷️ Job titles</h3><p class="muted small">Title groups you're looking for. Their points count only in the old points model; Chance × Worth uses each group's family (Scoring above). Switch a group off to stop matching it.</p>
      <div class="list-rows">${d.titleGroups.map((g, i) => `<div class="list-row ${g.disabled ? 'off' : ''}">${toggle('', `titleGroups.${i}.disabled`, 'notdisabled')}<span><b>${esc(g.name)}</b></span><span class="row">points <input type="number" class="num" min="-50" max="100" value="${g.points}" data-path="titleGroups.${i}.points" data-kind="num" aria-label="points"></span></div>`).join('')}</div>
      ${numField('Bonus for entry or associate level titles', 'juniorBonus', '', -50, 50)}
      <p><b>Leave out titles that are…</b> <span class="muted small">(switch one off to allow it)</span></p>
      <div class="toggles">${d.titleOut.map((o, i) => toggle(esc(o.reason), `titleOut.${i}.disabled`, 'notdisabled')).join('')}</div>
    </div>

    <div class="card"><h3>🧰 Skills</h3><p class="muted small">Points for each of your skills a posting mentions (old points model; Chance × Worth never scores coverage). Skills marked "no" are gaps in both models. "On your resume" follows your resume file (content.mjs), so it can't be switched here: change the resume, then ask Claude to update the flags.</p>
      <table class="skill-table"><tr><th>Skill</th><th>On your resume</th><th>Points</th></tr>
      ${d.skills.map((s, i) => `<tr><td>${esc(s.key)}</td><td>${s.has === true ? '<span class="chip ok">yes</span>' : s.has === 'adjacent' ? '<span class="chip lav" title="' + esc(s.note || '') + '">via degree</span>' : '<span class="chip gap">no (a gap when asked)</span>'}</td>
        <td>${s.has === false ? '<span class="muted small">−' + d.gapPenaltyEach + ' when required</span>' : `<input type="number" class="num" min="0" max="20" value="${s.weight}" data-path="skills.${i}.weight" data-kind="num" aria-label="points">`}</td></tr>`).join('')}</table>
      <div class="grid2">${numField('Most skill points per role', 'skillsPointsMax', '', 0, 100)}${numField('Minus points per missing tool', 'gapPenaltyEach', '', 0, 100)}${numField('Most minus points for gaps', 'gapPenaltyMax', '', 0, 100)}</div>
    </div>

    <div class="card"><h3>🏢 Industries you'd love</h3><p class="muted small">Tap to mark. Companies in these industries get bonus points.</p>
      <div class="chips">${d.industries.map((x) => `<span class="chip ${d.preferredIndustries.includes(x) ? 'ok' : 'add'}" data-industry="${esc(x)}" role="button" tabindex="0">${d.preferredIndustries.includes(x) ? '💗 ' : ''}${esc(x)}</span>`).join('')}</div>
      ${numField('Bonus points', 'bonuses.preferredIndustry', '', 0, 100)}
    </div>

    <div class="card"><h3>🎯 Sections (old points model) and prep</h3><div class="grid2">
      ${numField('"Apply today": lowest score', 'tiers.applyTodayMinScore', '', 0, 200)}${numField('"Apply today": newest within (hours)', 'tiers.applyTodayMaxAgeHours', '', 1, 10000)}
      ${numField('"Strong": lowest score', 'tiers.strongMinScore', '', 0, 200)}${numField('"Stretch": lowest score', 'tiers.stretchMinScore', '', 0, 200)}
      ${numField('"Stretch": reaches adding up to at least (points)', 'tiers.stretchReachMin', '', 0, 100)}${numField('"Read the posting first": lowest score', 'tiers.checkMinScore', '', 0, 200)}</div>
      ${rangeField('Prep packets queued per run', 'topN', 0, 30, 1, 'n', 'The best roles without a packet get queued for Claude after each run.')}
    </div>

    <div class="card"><h3>➖ Minus points (old points model)</h3><div class="grid2">${Object.keys(d.penalties).map((k) => numField(PEN_LABEL[k] || k, `penalties.${k}`, '', 0, 100)).join('')}${numField(`Past tie bonus${(d.pastTies || []).length ? ` (${d.pastTies.map((t) => t.name).join(', ')})` : ''}`, 'bonuses.pastTie', '', 0, 100)}</div></div>

    <div class="card"><h3>🔎 Adzuna search</h3><p class="muted small">Each search term costs about one Adzuna call per run (your plan allows 500 a day).${WEB() ? ' Used by runs on Alex\'s PC only.' : ''}</p>
      ${chipList('adzuna.what', 'Add a search term')}
      <div class="grid2" style="margin-top:12px">${rangeField('Search radius', 'adzuna.distanceKm', 5, 100, 5, 'km')}${numField('Pages per term (50 results each)', 'adzuna.pages', '', 1, 5)}</div>
      <p><b>Search around</b> <span class="muted small">(each place repeats every search term; a place whose area is switched off above is skipped)</span></p>${chipList('adzuna.where', 'Add a place, e.g. San Diego, California')}
    </div>

    <div class="card"><h3>🏛️ USAJobs (federal roles)</h3><p class="muted small">Used only when a USAJobs key is saved on the Keys page.</p>
      <p><b>Job series</b> <span class="muted small">(e.g. 0343 management analyst, 1530 statistician, 1560 data science)</span></p>${chipList('usajobs.jobCategoryCodes', 'Add a 4-digit series')}
      <div class="grid2" style="margin-top:12px">${rangeField('Search radius', 'usajobs.radiusMiles', 5, 100, 5, 'mi')}</div>
      <p><b>Search around</b> <span class="muted small">(one USAJobs call per place)</span></p>${chipList('usajobs.location', 'Add a place, e.g. San Diego, California')}
    </div>

    ${d.himalayas ? `<div class="card"><h3>🏔️ Himalayas (remote US jobs)</h3><p class="muted small">No key needed. Each term reads up to ${d.himalayas.pages} pages of 20 remote jobs open to the US.${WEB() ? ' Used by runs on Alex\'s PC only.' : ''} Skipped when Remote is switched off.</p>
      ${chipList('himalayas.what', 'Add a search term')}
      <div class="grid2" style="margin-top:12px">${numField('Pages per term (20 jobs each)', 'himalayas.pages', '', 1, 5)}</div>
    </div>` : ''}

    <details class="card"><summary><b>🧪 Advanced: title patterns</b> <span class="muted small">(for Alex; regular expressions, checked before saving)</span></summary>
      ${warn ? `<div class="note warn" style="margin:12px 0"><b>Heads-up:</b><ul>${warn}</ul></div>` : ''}
      ${d.titleGroups.map((g, i) => `<p><b>${esc(g.name)}</b><input class="text mono" value="${esc(g.pattern)}" data-path="titleGroups.${i}.pattern"></p>`).join('')}
      ${d.titleOut.map((o, i) => `<p><b>Leave out: ${esc(o.reason)}</b><input class="text mono" value="${esc(o.pattern)}" data-path="titleOut.${i}.pattern"></p>`).join('')}
      ${['seniorPattern', 'juniorPattern', 'staffingAgencies', 'gigPlatforms', 'ghostPatterns', 'clearancePattern'].map((k) => `<p><b>${k}</b><input class="text mono" value="${esc(d[k])}" data-path="${k}"></p>`).join('')}
    </details>

    <div class="card"><h3>↩️ Start over</h3><p class="muted">Put every preference back to how it was shipped on Nov 30.${WEB() ? '' : ' Your current file is kept in config/history.'}</p><button class="btn ghost" id="reset">Reset to defaults</button></div>
  </div></div>`;
  for (const er of S.errors) $$(`[data-path="${er.path.replace(/\[(\d+)\]/g, '.$1')}"]`).forEach((x) => x.classList.add('bad-field'));
  $('#reset').onclick = async () => {
    if (!confirm('Put every preference back to the shipped defaults?')) return;
    const r = await api('/api/settings/reset', {});
    S.saved = r.search; S.draft = clone(r.search); S.check = r.check; S.errors = [];
    prefs(); renderSavebar(); toast('Back to the defaults 🌸');
  };
  window.scrollTo(0, y);
}
// One set of listeners for every settings control on any page.
view.addEventListener('input', (e) => {
  const el = e.target, p = el.dataset.path;
  if (!p || !S.draft) return;
  const kind = el.dataset.kind;
  let v = el.value;
  if (kind === 'num') v = el.value === '' || Number.isNaN(Number(el.value)) ? el.value : Number(el.value);
  if (kind === 'bool') v = el.checked;
  if (kind === 'notdisabled') v = el.checked ? undefined : true;
  setP(S.draft, p, v);
  if (el.type === 'checkbox') { el.closest('.toggle')?.classList.toggle('on', el.checked); el.closest('.list-row')?.classList.toggle('off', !el.checked); }
  const fm = p.match(/^freshness\.(\d+)\.maxHours$/);
  if (fm && Number.isFinite(v)) S.draft.freshness[fm[1]].label = v < 72 ? `under ${v} h` : `under ${Math.round(v / 24)} days`;
  $$(`[data-out="${p}"]`).forEach((o) => { o.textContent = F[o.dataset.fmt](v); });
  $$(`[data-path="${p}"]`).forEach((x) => { if (x !== el && x.type !== 'checkbox') x.value = v; });
  el.classList.remove('bad-field');
  renderSavebar();
});
view.addEventListener('click', (e) => {
  const t = e.target.closest('[data-seg],[data-remove],[data-industry],.copy');
  if (!t) return;
  if (t.classList.contains('copy')) {
    navigator.clipboard.writeText(t.dataset.copy).then(() => { t.textContent = 'Copied ✓'; setTimeout(() => { t.textContent = 'Copy'; }, 1500); }, () => toast('Copy did not work; select the text instead.', true));
    return;
  }
  if (t.dataset.seg) setP(S.draft, t.dataset.seg, t.dataset.value);
  if (t.dataset.remove) getP(S.draft, t.dataset.remove).splice(Number(t.dataset.i), 1);
  if (t.dataset.industry) {
    const list = S.draft.preferredIndustries, x = t.dataset.industry;
    if (list.includes(x)) list.splice(list.indexOf(x), 1); else list.push(x);
  }
  prefs(); renderSavebar();
});
view.addEventListener('keydown', (e) => {
  const el = e.target;
  if (e.key === 'Enter' && el.dataset.industry) { el.click(); return; }
  if (e.key !== 'Enter' || !el.dataset.add) return;
  const v = el.value.trim();
  const list = getP(S.draft, el.dataset.add);
  if (v && !list.some((x) => x.toLowerCase() === v.toLowerCase())) list.push(v);
  const keep = el.dataset.add;
  prefs(); renderSavebar();
  $(`[data-add="${keep}"]`)?.focus();
});

// ---------- companies ----------
async function companies() {
  const r = S.comp = await api('/api/companies');
  const on = r.companies.filter((c) => !c.disabled).length;
  view.innerHTML = `<div class="narrow"><h1>Companies</h1><p class="muted">The employer job boards the finder reads (Greenhouse, Lever, Ashby). Pause one to skip it; nothing is ever deleted.</p>
    ${r.proposed.length ? `<div class="card"><h3>🌱 Proposed boards, waiting for a yes</h3>${r.proposed.map((p) => `<div class="co-row"><div><b>${esc(p.name)}</b><div class="small muted">${esc(p.ats)} board "${esc(p.slug)}"${p.boardName ? ` · board name: ${esc(p.boardName)}` : ''} · ${p.jobsAtVerify} jobs, ${p.laJobsAtVerify} in LA${p.sdJobsAtVerify != null ? `, ${p.sdJobsAtVerify} in San Diego` : ''}${p.note ? ` · ${esc(p.note)}` : ''}</div></div><button class="btn small" data-accept="${esc(p.slug)}">Add</button></div>`).join('')}
      <div class="row" style="margin-top:10px"><button class="btn soft small" data-accept="*">Add all ${r.proposed.length}</button></div></div>` : ''}
    ${r.web ? '<div class="note" style="margin-bottom:14px">Adding a company or accepting proposed boards works in the job finder on Alex\'s PC. Pausing works here.</div>' : `<div class="card"><h3>➕ Add a company</h3>
      <div class="row"><input class="text" id="add-name" placeholder="Company name, e.g. Hulu" style="max-width:300px"><select class="text" id="add-ind" style="max-width:170px">${r.industries.map((x) => `<option>${esc(x)}</option>`).join('')}</select><button class="btn small" id="probe">Look for its job board</button></div>
      <div id="probe-out" style="margin-top:10px"></div>
      <div class="hint">Checks Greenhouse, Lever and Ashby for a public board under that name. Sites like Workday can't be read.</div></div>`}
    <div class="card"><h3>🏢 Boards <span class="muted small">${on} reading · ${r.companies.length - on} paused</span></h3>
      <input type="search" class="text" id="co-q" placeholder="Search ${r.companies.length} boards…" style="margin-bottom:10px"><div class="co-list" id="co-list"></div></div></div>`;
  const draw = () => {
    const q = $('#co-q').value.trim().toLowerCase();
    $('#co-list').innerHTML = r.companies.filter((c) => !q || `${c.name} ${c.slug} ${c.industry}`.toLowerCase().includes(q)).map((c) => `<div class="co-row ${c.disabled ? 'off' : ''}">
      <div><b>${esc(c.name)}</b><div class="small muted">${esc(c.ats)} · ${esc(c.industry || '')}${c.laJobsAtVerify != null ? ` · ${c.laJobsAtVerify} LA jobs when checked` : ''}${c.disabled ? ` · paused: ${esc(c.disabled)}` : ''}</div></div>
      <label class="toggle ${c.disabled ? '' : 'on'}"><input type="checkbox" data-co="${esc(c.ats)}:${esc(c.slug)}" ${c.disabled ? '' : 'checked'}><span class="sw"></span>${c.disabled ? 'Paused' : 'Reading'}</label></div>`).join('') || '<p class="empty">No board matches.</p>';
  };
  draw();
  $('#co-q').oninput = draw;
  $('#co-list').onchange = async (e) => {
    const [ats, slug] = e.target.dataset.co.split(':');
    try { const x = await api('/api/companies/toggle', { ats, slug, enabled: e.target.checked }); Object.assign(r.companies.find((c) => c.ats === ats && c.slug === slug), x.company); if (e.target.checked) delete r.companies.find((c) => c.ats === ats && c.slug === slug).disabled; draw(); toast(e.target.checked ? 'Reading it again ✓' : 'Paused ✓'); }
    catch (err) { toast(err.message, true); }
  };
  if ($('#probe')) $('#probe').onclick = async () => {
    const name = $('#add-name').value.trim();
    if (!name) return toast('Type a company name first.', true);
    $('#probe-out').innerHTML = '<p class="muted">Looking… (a few seconds)</p>';
    try {
      const x = await api('/api/companies/probe', { name });
      if (!x.hit) { $('#probe-out').innerHTML = `<div class="note">No public board found for "${esc(name)}" (${x.tried} addresses tried). It may use Workday or its own site; search for it by hand.</div>`; return; }
      if (x.known) { $('#probe-out').innerHTML = `<div class="note">Already on the list as <b>${esc(x.known.name)}</b>${x.known.disabled ? ' (paused; switch it back on below)' : ''}.</div>`; return; }
      const h = x.hit;
      $('#probe-out').innerHTML = `<div class="note">Found a <b>${esc(h.ats)}</b> board "<b>${esc(h.slug)}</b>"${h.boardName ? ` named <b>${esc(h.boardName)}</b>` : ''}: ${h.jobs} jobs, ${h.la} in LA, ${h.sd ?? 0} in San Diego, ${h.oc} in OC, ${h.remote} remote.
        Check it's the right company, then <button class="btn small" id="add-it">Add it</button></div>`;
      $('#add-it').onclick = async () => {
        try { await api('/api/companies/add', { name, industry: $('#add-ind').value, ats: h.ats, slug: h.slug }); toast(`Added ${name} 🌸`); companies(); }
        catch (err) { toast(err.message, true); }
      };
    } catch (err) { $('#probe-out').innerHTML = `<div class="note warn">${esc(err.message)}</div>`; }
  };
  for (const b of $$('[data-accept]')) b.onclick = async () => {
    try { const x = await api('/api/companies/accept', { slugs: b.dataset.accept === '*' ? [] : [b.dataset.accept] }); toast(`Added ${x.accepted} board${x.accepted === 1 ? '' : 's'} 🌸`); companies(); }
    catch (err) { toast(err.message, true); }
  };
}

// ---------- keys ----------
async function keys() {
  const { keys: k, names: N } = await api('/api/keys');
  const row = (name, label, type = 'password') => `<div class="key-row"><b>${label}</b><span>${k[name].set ? `<span class="chip ok">✓ set${k[name].last4 ? ` · ends in ${esc(k[name].last4)}` : ''}</span>` : '<span class="chip gap">not set</span>'}
    <input class="text" type="${type}" id="k-${name}" placeholder="${k[name].set ? 'Paste a new value to replace it' : 'Paste it here'}" autocomplete="off" style="margin-top:6px"></span><button class="btn small" data-key="${name}">Save</button></div>`;
  view.innerHTML = `<div class="narrow"><h1>Keys</h1><p class="muted">Free keys that let the finder read two extra job sources. They're saved only in the .env file on this computer, and this page never shows them again: you'll see "set" and the last 4 characters.</p>
    <div class="card"><h3>🔑 Adzuna <span class="muted small">(broad LA coverage, including employers on Workday)</span></h3>
      ${row(N[0], 'Application ID')}${row(N[1], 'Application Key')}
      <details class="how"><summary>How to get one</summary><ol><li>Go to <a href="https://developer.adzuna.com" target="_blank" rel="noopener">developer.adzuna.com</a> and choose Sign up.</li><li>Confirm the email.</li><li>Copy the Application ID and Application Key from the dashboard into the boxes above.</li></ol><p class="small muted">A run uses about 15 calls; the plan allows 500 a day.</p></details></div>
    <div class="card"><h3>🏛️ USAJobs <span class="muted small">(federal roles in LA and San Diego)</span></h3>
      ${row(N[2], 'Email used to sign up', 'email')}${row(N[3], 'API key')}
      <details class="how"><summary>How to get one</summary><ol><li>Request a key at <a href="https://developer.usajobs.gov/apirequest/" target="_blank" rel="noopener">developer.usajobs.gov/apirequest</a>.</li><li>The key arrives by email.</li><li>Save that same email and the key above.</li></ol></details></div></div>`;
  for (const b of $$('[data-key]')) b.onclick = async () => {
    const input = $(`#k-${b.dataset.key}`);
    try { await api('/api/keys', { name: b.dataset.key, value: input.value }); input.value = ''; toast('Saved ✓'); keys(); }
    catch (e) { toast(e.message, true); }
  };
}

// ---------- past runs ----------
async function runs() {
  const r = await api('/api/runs');
  view.innerHTML = `<div class="narrow"><h1>Past runs</h1><p class="muted">${WEB() ? 'Runs from Alex\'s PC (the latest 3) and from your browsers.' : 'Every run is kept.'} Open one to see its list as it was (with today's statuses from your tracker).</p>
    ${r.runs.map((x) => `<div class="card run-row"><div><b>${esc(when(x.runAt))}</b>${x.stamp === r.latest ? ' <span class="chip new">latest</span>' : ''}${x.dry ? ' <span class="chip">test run</span>' : ''}${x.where === 'web' ? ' <span class="chip">browser · boards only</span>' : ''}${x.app ? '' : ' <span class="chip">older format</span>'}
      <div class="small muted">${x.kept} roles · apply today ${x.tiers?.apply ?? 0} · strong ${x.tiers?.strong ?? 0}${x.tiers?.check != null ? ` · read first ${x.tiers.check}` : ''} · stretch ${x.tiers?.stretch ?? 0} · more ${x.tiers?.more ?? 0}</div></div>
      <a class="btn soft small" href="#/jobs/${enc(x.stamp)}">Open</a></div>`).join('') || '<div class="card empty">No runs yet.</div>'}</div>`;
}

// ---------- search by hand ----------
async function manual() {
  await loadSettings();
  view.innerHTML = `<div class="narrow"><h1>Search by hand</h1><p class="muted">These sites can't be read by a tool (their rules don't allow it), so open them yourself. Each link is already set to LA and the newest postings.</p>
    <div class="card"><div class="list-rows">${S.saved.manualSearches.map((m) => `<a class="list-row" style="grid-template-columns:auto 1fr auto;text-decoration:none;color:inherit" href="${esc(m.url)}" target="_blank" rel="noopener"><span>🔗</span><span>${esc(m.label)}</span><span class="muted">↗</span></a>`).join('')}</div></div></div>`;
}

// ---------- 📬 Responses: replies from employers in her Gmail (read-only, in this browser) ----------
async function inbox() {
  const D = window.DATA, I = D.inbox;
  const cloudOn = D.door === 'web' || D.state.cloud === 'on';
  const r = S.inboxResult;
  const ago = (iso) => { const h = (Date.now() - Date.parse(iso)) / 3.6e6; return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`; };
  const gmailLink = (m) => `https://mail.google.com/mail/?authuser=${enc(r?.account || '')}#all/${enc(m.threadId)}`;
  const item = (m) => `<div class="card mail ${m.done ? 'done' : ''}"><div class="row" style="justify-content:space-between;align-items:flex-start;gap:10px">
      <div style="min-width:0"><div class="small muted">${esc(m.fromName)} · ${esc(ago(m.date))}</div><div class="mail-subj">${esc(m.subject)}</div>
        <div class="small muted mail-snip">${esc(m.snippet)}</div>
        <div class="chips" style="margin-top:6px">${m.roles.map((x) => (x.stamp ? `<a class="chip lav" href="#/job/${enc(x.stamp)}/${enc(x.id)}/tracker">${esc(x.title)} · ${esc(x.company)}</a>` : `<span class="chip">${esc(x.title)} · ${esc(x.company)}</span>`)
          + (x.stamp && { offer: 'offer', interview: 'interview' }[m.kind] && x.status !== m.kind ? `<button class="chip ok" data-setstatus="${esc(x.stamp)}|${esc(x.id)}|${m.kind}">Mark ${m.kind}</button>` : '')).join('')}</div></div>
      <div class="mail-acts"><a class="btn ghost small" href="${esc(gmailLink(m))}" target="_blank" rel="noopener">Open ↗</a>
        <button class="btn ${m.done ? 'ghost' : 'soft'} small" data-done="${esc(m.id)}" data-on="${m.done ? '0' : '1'}">${m.done ? 'Undo' : '✓ Done'}</button></div></div></div>`;
  const showDone = S.inboxShowDone;
  const body = !r ? '' : r.total ? r.groups.filter((g) => g.items.some((m) => showDone || !m.done)).map((g) => `<h2>${g.label} <small>${g.items.filter((m) => !m.done).length} new · ${g.items.length} in all</small></h2>${g.items.filter((m) => showDone || !m.done).map(item).join('')}`).join('')
    + (r.open ? '' : '<p class="empty">All caught up. 🌸</p>') : '<div class="card empty"><div class="big">🌷</div>No replies from employers in the last 60 days.</div>';
  view.innerHTML = `<div class="narrow"><h1>📬 Responses</h1>
    <p class="muted">Replies from employers and their hiring systems, in one place, so you don't have to keep checking email. Read-only: it never sends, deletes or changes anything in your mail, and nothing from your emails is saved; only your "done" marks sync.</p>
    ${cloudOn ? '' : '<div class="note">Sign in to sync (top right) to use Responses here.</div>'}
    <div class="card"><div class="row" style="justify-content:space-between">
      <div>${I.ready() ? `<span class="chip ok">✓ Gmail connected · ${I.minutesLeft()} min left</span>` : '<span class="chip">Gmail not connected on this device</span>'}
        ${r ? `<div class="small muted" style="margin-top:6px">Checked ${esc(ago(r.checkedAt))}: ${r.total} messages from the last 60 days; ${r.open} not done. ${['offer', 'interview', 'assessment', 'other', 'received', 'rejected'].map((k) => r.counts[k]).join(' + ')} = ${r.total}.</div>` : ''}</div>
      <div class="row">${I.ready() ? '' : '<button class="btn soft" id="ib-connect">Connect Gmail</button>'}<button class="btn" id="ib-check" ${cloudOn ? '' : 'disabled'}>↻ Check for responses</button></div></div>
      <label class="check small" style="margin-top:10px"><input type="checkbox" id="ib-done" ${showDone ? 'checked' : ''}> show done</label>
      <div class="hint">Looks at the last 60 days: mail from hiring systems (Greenhouse, Lever, Workday and others), job words in the subject, and the companies you marked interested, applied or interview. Google lets the browser read for an hour at a time, so it asks again after that.</div></div>
    <div id="ib-out">${body}</div></div>`;
  const run = async () => {
    const b = $('#ib-check'); b.disabled = true; b.textContent = 'Checking…';
    try {
      if (!I.ready()) { const ok = await I.connect(); if (!ok) return; }
      S.inboxResult = await I.check();
      toast(S.inboxResult.open ? `${S.inboxResult.open} response${S.inboxResult.open > 1 ? 's' : ''} to look at 📬` : 'Nothing new 🌙');
      inbox();
    } catch (e) { toast(e.message, true); b.disabled = false; b.textContent = '↻ Check for responses'; if (e.reconnect) inbox(); }
  };
  $('#ib-check').onclick = run;
  if ($('#ib-connect')) $('#ib-connect').onclick = async () => { try { if (await I.connect()) run(); } catch (e) { toast(e.message, true); } };
  $('#ib-done').onchange = (e) => { S.inboxShowDone = e.target.checked; inbox(); };
  $('#ib-out').onclick = async (e) => {
    const d = e.target.closest('[data-done]'), st = e.target.closest('[data-setstatus]');
    try {
      if (d) { const on = d.dataset.on === '1'; await I.markDone(d.dataset.done, on); const m = S.inboxResult.items.find((x) => x.id === d.dataset.done); m.done = on; S.inboxResult.open += on ? -1 : 1; inbox(); }
      if (st) { const [stamp, id, status] = st.dataset.setstatus.split('|'); await api('/api/tracker', { stamp, id, status }); for (const m of S.inboxResult.items) for (const x of m.roles) if (x.id === id) x.status = status; toast(`Marked ${status} 📌`); inbox(); }
    } catch (err) { toast(err.message, true); }
  };
  // Opening the page checks at once while Gmail is still connected.
  if (I.ready() && cloudOn && (!r || Date.now() - Date.parse(r.checkedAt) > 5 * 60e3)) run();
}

// ---------- add a role she found elsewhere ----------
async function add() {
  const SRC = ['LinkedIn', 'Indeed', 'referral', 'company site', 'other'];
  view.innerHTML = `<div class="narrow"><a class="back" href="#/jobs">← Back to my jobs</a><h1>➕ Add a role you found elsewhere</h1>
    <p class="muted">A role from LinkedIn, Indeed, a friend or a company site. It joins your list with the tracker and the resume tailor. Paste the posting text and it also gets a score, prep and tailoring suggestions.</p>
    <div class="card add-form">
      <div class="grid2"><label>Job title<input class="text" id="a-title" maxlength="200" autocomplete="off"></label>
        <label>Company<input class="text" id="a-company" maxlength="120" autocomplete="off"></label></div>
      <label style="display:block;margin-top:10px">Link to the posting <span class="muted small">(optional)</span><input class="text" id="a-link" placeholder="https://…" autocomplete="off"></label>
      <div class="hint">The finder never opens LinkedIn or other job sites. A Greenhouse, Lever or Ashby job link is the exception: its text is read from that board's official feed when you don't paste any.</div>
      <div class="grid2" style="margin-top:10px">
        <label>Where<select class="text" id="a-place"><option value="la">Los Angeles</option><option value="sd">San Diego</option><option value="oc">Orange County</option><option value="remote">Remote (US)</option><option value="other">Somewhere else</option></select></label>
        <label>Found on<select class="text" id="a-source">${SRC.map((s) => `<option>${s}</option>`).join('')}</select></label>
        <label>Pay <span class="muted small">(optional, e.g. 95k-120k)</span><input class="text" id="a-pay" autocomplete="off"></label></div>
      <details class="how" style="margin-top:12px"><summary>Paste the posting text <span class="muted small">(optional, for a score, prep and tailoring)</span></summary>
        <textarea id="a-text" placeholder="Open the posting, select all of its text, copy, and paste it here"></textarea></details>
      <div class="row" style="margin-top:14px"><button class="btn" id="a-go">Add it</button><span id="a-msg" class="small muted"></span></div></div></div>`;
  $('#a-go').onclick = async () => {
    const body = { title: $('#a-title').value, company: $('#a-company').value, link: $('#a-link').value.trim(), place: $('#a-place').value, source: $('#a-source').value, pay: $('#a-pay').value.trim(), text: $('#a-text').value };
    $('#a-go').disabled = true; $('#a-msg').textContent = 'Adding…';
    try {
      const r = await api('/api/manual/add', body);
      toast(r.fromBoard ? 'Added 🌸 The posting text came from the board.' : 'Added 🌸 Marked interested.');
      location.hash = `#/job/manual/${enc(r.role.id)}/${r.role.scored ? 'posting' : 'tracker'}`;
    } catch (e) {
      $('#a-go').disabled = false; $('#a-msg').textContent = '';
      toast(e.data?.errors ? e.data.errors.map((x) => `${x.path} ${x.message}`).join('; ') : e.message, true);
    }
  };
}

// ---------- top bar ----------
$('#night').onclick = () => { const on = document.documentElement.classList.toggle('night'); localStorage.setItem('night', on ? '1' : '0'); };
// Close app: desktop only (the web build has no such button).
if ($('#quit')) $('#quit').onclick = async () => {
  if (dirty() && !confirm('You have unsaved preferences. Close anyway?')) return;
  if (!confirm('Close the job finder? (Double-click app.cmd to open it again.)')) return;
  await api('/api/quit', {}).catch(() => {});
  const bye = window.DATA?.me?.first;
  document.body.innerHTML = `<main class="narrow"><div class="card empty" style="margin-top:60px"><div class="big">🌸</div><h2 style="justify-content:center">See you soon${bye ? `, ${esc(bye)}` : ''}!</h2><p>The app is closed. You can close this tab.</p></div></main>`;
};
// Start once data.js (a module, so it runs after this script) has the data layer ready.
const boot = () => window.DATA.ready.then(route);
if (window.DATA) boot(); else window.addEventListener('data:loaded', boot, { once: true });
