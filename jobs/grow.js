// Grow: the skill tree, and the gap filter on My jobs. Loaded before app.js, which owns $, esc, api, toast, S and the
// router. The model is lib/skilltree-core.mjs (window.SKILLTREE, loaded by data.js); this file draws it and saves her
// progress through /api/grow (data/grow.json on the desktop, settings/grow in the cloud).
'use strict';

const G = { data: null, run: null, models: new Map(), view: 'path', cls: '', want: '', role: '' };
const ST = () => window.SKILLTREE;
const pct = (x, d = 0) => `${(100 * (x || 0)).toFixed(d)}%`;
const hrs = (h) => (h < 0.75 ? '<1 h' : `${Math.round(h)} h`);
const kusd = (v) => (v ? `$${Math.round(v / 1000)}k` : '—');
const today = () => new Date().toISOString().slice(0, 10);
const LVN = (k) => ST().LEVEL_NAMES[k] || '';
const KIND = { learn: '📘', build: '🔨', exam: '🏅' };
const QUAD = {
  quick: ['⚡', 'Quick win', 'few hours, high payoff'], bet: ['🎯', 'Big bet', 'more hours, high payoff'],
  easy: ['🌼', 'Easy extra', 'few hours, smaller payoff'], skip: ['💤', 'Not now', 'many hours for little payoff in this run'], done: ['✅', 'Maxed', 'every level reached'],
};
const VIEWS = [['path', '🗺️ Path'], ['tree', '🌳 Tree'], ['map', '🎯 Map'], ['skills', '📋 All skills'], ['classes', '🎭 Role types']];

// ---------- data ----------
async function growLoad() {
  if (!ST()) throw new Error('The Grow model is still loading. Try again in a moment.');
  const [g, r] = await Promise.all([api('/api/grow'), api('/api/run')]);
  G.data = g; G.run = r.run || null;
  return G;
}
// One model per (run, lens, progress, role type); memo holds its tables, plan and robustness check.
function modelFor(jobs, stamp, cls = '') {
  const g = G.data.grow, lens = g.prefs?.lens || 'balanced';
  // Each fetched copy of a run gets its own token: a refetch (say, after she adds a skill) must not reuse a stale model.
  if (!jobs.__gid) Object.defineProperty(jobs, '__gid', { value: (G.seq = (G.seq || 0) + 1) });
  const key = [stamp, jobs.__gid, lens, g.updatedAt, cls].join('|');
  if (!G.models.has(key)) {
    if (G.models.size > 6) G.models.clear();
    const set = cls ? jobs.filter((j) => ST().classOf(j.title) === cls) : jobs;
    const M = ST().buildModel({ jobs: set, cfg: G.data.settings, grow: g, lens });
    M.memo = {};
    G.models.set(key, M);
  }
  return G.models.get(key);
}
const growModel = (cls = G.cls) => modelFor(G.run?.jobs || [], G.run?.stamp, cls);
const memo = (M, k, f) => (k in M.memo ? M.memo[k] : (M.memo[k] = f()));
const nodeOf = (M, id) => M.nodes[M.idx.get(id)];
const nodeName = (M, id) => { const n = nodeOf(M, id); return n ? `${n.icon} ${esc(n.name)}` : esc(id); };
const hpw = () => Number(G.data.grow.prefs?.hoursPerWeek) || 5;
const weeks = (h) => { const w = h / hpw(); return w <= 1 ? 'this week' : `about ${Math.round(w)} weeks`; };
const roleById = (id) => (G.run?.jobs || []).find((j) => j.id === id);
const roleLink = (id) => { const j = roleById(id); return j ? `<a href="#/job/${enc(G.run.stamp)}/${enc(id)}">${esc(j.title)} · ${esc(j.company)}</a>` : ''; };
const pips = (level, max) => `<span class="pips" role="img" aria-label="level ${level} of ${max}">${Array.from({ length: max }, (_, i) => `<i class="${i < level ? 'on' : ''}"></i>`).join('')}</span>`;

async function saveGrow(mutate, okMsg) {
  const before = growModel('');
  const next = clone(G.data.grow);
  mutate(next);
  try { G.data.grow = (await api('/api/grow', { grow: next })).grow; }
  catch (e) { toast(e.data?.errors?.[0] || e.message, true); return false; }
  const after = growModel('');
  const ups = after.nodes.map((n, i) => {
    const was = before.idx.has(n.id) ? before.cur[before.idx.get(n.id)] : 0;
    return after.cur[i] > was ? `${n.icon} ${n.name}: ${LVN(after.cur[i])}!` : null;
  }).filter(Boolean);
  toast(ups.length ? `🎉 ${ups.join(' · ')}` : okMsg || 'Saved');
  return true;
}

// ---------- quests ----------
function questHTML(M, qid, i) {
  const q = M.quests.get(qid);
  if (!q) return '';
  const done = !!G.data.grow.done?.[qid];
  const mine = q.hours * (M.mult[i] ?? 1);
  return `<div class="quest${done ? ' done' : ''}"><input type="checkbox" data-q="${esc(qid)}" ${done ? 'checked' : ''} aria-label="Done: ${esc(q.title)}">
    <span class="qk" aria-hidden="true">${KIND[q.kind] || '📘'}</span><div class="qb">
    <div><a href="${esc(q.url)}" target="_blank" rel="noopener">${esc(q.title)}</a> <span class="muted small">· ${esc(q.provider || '')}</span></div>
    <div class="qm">${hrs(mine)} for you${Math.abs(mine - q.hours) > 0.5 ? ` (${hrs(q.hours)} typical)` : ''}${q.src === 'stated' ? ', as the provider states' : ', an estimate'} · ${q.cost ? `$${q.cost}` : 'free'}${done ? ` · ✅ ${esc(String(G.data.grow.done[qid]).slice(0, 10))}` : ''}</div>
    ${q.what ? `<div class="qw">${esc(q.what)}</div>` : ''}${q.check ? `<div class="qc">⚠️ ${esc(q.check)}</div>` : ''}</div></div>`;
}
function bindQuests(root, rerender) {
  $$('input[data-q]', root).forEach((cb) => cb.addEventListener('change', async () => {
    const id = cb.dataset.q;
    cb.disabled = true;
    const ok = await saveGrow((g) => { if (cb.checked) g.done[id] = today(); else delete g.done[id]; }, cb.checked ? 'Step done ✓' : 'Step unticked');
    if (ok) rerender(); else { cb.checked = !cb.checked; cb.disabled = false; }
  }));
}
function bindPlanInputs(root) {
  $$('[data-plan]', root).forEach((el) => el.addEventListener('change', () => saveGrow((g) => { const v = el.value.trim(); if (v) g.plans[el.dataset.plan] = v.slice(0, 600); else delete g.plans[el.dataset.plan]; }, 'Plan saved')));
}

// ---------- the Grow page ----------
async function growPage(sub, id) {
  await growLoad();
  if (sub === 'skill') return growSkill(id);
  if (sub === 'add' || sub === 'edit') return growEdit(id);
  if (!G.run?.jobs?.length) {
    view.innerHTML = `<h1>🌱 Grow</h1><div class="card empty"><div class="big">🌱</div><p>Grow measures your gaps on your latest run. Press Find my jobs first.</p><a class="btn" href="#/home">Go find some jobs</a></div>`;
    return;
  }
  const M = growModel();
  const plan = memo(M, 'plan', () => M.plan({ steps: 8 }));
  const sens = memo(M, 'sens', () => M.sensitivity());
  const cls = G.cls ? ST().CLASSES.find((c) => c.id === G.cls) : null;
  view.innerHTML = `<h1>🌱 Grow</h1>
    <div class="muted">Your skill tree, measured on your latest run (${esc(when(G.run.runAt))}, ${M.roles.length} roles${cls ? ` that are ${esc(cls.name)}` : ''}). Every number here moves when the next run comes in.</div>
    ${cls ? `<div class="note" style="margin-top:12px">${cls.icon} Aiming at <b>${esc(cls.name)}</b> roles only. <button class="btn ghost small" id="g-allroles">Back to all roles</button></div>` : ''}
    ${heroHTML(M, plan)}
    ${nextHTML(M, plan, sens)}
    ${askHTML(M)}
    <nav class="seg g-seg" aria-label="Views">${VIEWS.map(([k, l]) => `<a href="#" data-v="${k}" class="${G.view === k ? 'on' : ''}">${l}</a>`).join('')}</nav>
    <div id="g-body">${bodyHTML(M, plan, sens)}</div>
    ${howHTML(M)}`;
  bindGrow(M);
}
const rerenderGrow = () => growPage();

function bindGrow(M) {
  bindQuests(view, rerenderGrow);
  bindPlanInputs(view);
  $$('[data-lens]').forEach((b) => b.addEventListener('click', async () => { if (await saveGrow((g) => { g.prefs.lens = b.dataset.lens; }, `Counting: ${b.textContent}`)) rerenderGrow(); }));
  $('#g-hpw')?.addEventListener('change', async (e) => { const v = Math.max(1, Math.min(60, Math.round(Number(e.target.value) || 5))); if (await saveGrow((g) => { g.prefs.hoursPerWeek = v; }, `${v} hours a week`)) rerenderGrow(); });
  $('#g-free')?.addEventListener('change', async (e) => { if (await saveGrow((g) => { g.prefs.freeOnly = e.target.checked; }, e.target.checked ? 'Free steps only' : 'Paid steps allowed')) rerenderGrow(); });
  $('#g-allroles')?.addEventListener('click', () => { G.cls = ''; rerenderGrow(); });
  $$('.g-seg a').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); G.view = a.dataset.v; rerenderGrow(); }));
  $$('[data-want]').forEach((b) => b.addEventListener('click', async () => {
    const w = b.dataset.want;
    if (['pay', 'near', 'count'].includes(w)) { if (await saveGrow((g) => { g.prefs.lens = w; }, `Counting: ${b.textContent.trim()}`)) rerenderGrow(); return; }
    G.want = G.want === w ? '' : w; rerenderGrow();
  }));
  $('#g-cls')?.addEventListener('change', (e) => { G.cls = e.target.value; rerenderGrow(); });
  $('#g-role')?.addEventListener('change', (e) => { G.role = e.target.value; rerenderGrow(); });
  $$('[data-cls]').forEach((b) => b.addEventListener('click', () => { G.cls = b.dataset.cls; G.view = 'path'; window.scrollTo(0, 0); rerenderGrow(); }));
  $$('[data-seejobs]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); seeJobs(b.dataset.seejobs.split(',')); }));
}
function seeJobs(ids) { S.filters.gaps = ids; S.filters.sort = 'payoff'; location.hash = '#/jobs'; }

function ringSVG(frac, big, small) {
  const r = 46, C = 2 * Math.PI * r;
  return `<svg viewBox="0 0 120 120" class="ring" role="img" aria-label="${esc(big)} ${esc(small)}"><circle cx="60" cy="60" r="${r}" class="trk"/>
    <circle cx="60" cy="60" r="${r}" class="val" stroke-dasharray="${(C * Math.max(0.01, frac)).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 60 60)"/>
    <text x="60" y="62" class="big">${esc(big)}</text><text x="60" y="81" class="sub">${esc(small)}</text></svg>`;
}

function heroHTML(M, plan) {
  const n = M.roles.length, clear = M.clear();
  const gaps = M.nodes.filter((nd) => !nd.owned);
  const lvl = (nd) => M.cur[M.idx.get(nd.id)];
  const built = gaps.filter((nd) => lvl(nd) >= 2).length, learned = gaps.filter((nd) => lvl(nd) === 1).length;
  const sk = G.data.settings.skills;
  const H = plan.reduce((t, s) => t + s.hours, 0);
  const p = G.data.grow.prefs;
  return `<div class="card g-hero">
    <div class="g-ring">${ringSVG(n ? clear / n : 0, String(clear), `of ${n} roles`)}</div>
    <div class="g-stats">
      <div class="g-big">You meet every <b>required</b> tool on <b>${clear}</b> of ${n} roles.</div>
      ${M.unverified?.length ? `<div class="small muted">📖 Not counted: <b>${M.unverified.length}</b> more role${M.unverified.length === 1 ? '' : 's'} read only from a 500-character snippet, so their tools are unknown. Paste the full posting on a role's page and it counts here.</div>` : ''}
      <div class="muted small">Odds across all roles, weighted by how nice each role is: <b>${pct(M.reach(), 1)}</b>.${M.outsideRoles ? ` ${M.outsideRoles} role${M.outsideRoles === 1 ? ' also asks' : 's also ask'} for things outside the tree (a system, certificate or language), so ${M.outsideRoles === 1 ? 'it' : 'they'} can't be cleared here.` : ''}${plan.length ? ` The path below takes you to <b>${plan[plan.length - 1].clear}</b> clear roles in about ${hrs(H)} (${weeks(H)} at ${hpw()} h a week).` : ''}</div>
      <div class="counts"><div class="count-pill"><b>${built}</b><span>skills built</span></div><div class="count-pill"><b>${learned}</b><span>learned</span></div><div class="count-pill"><b>${gaps.length - built - learned}</b><span>still gaps</span></div><div class="count-pill"><b>${Object.keys(G.data.grow.done || {}).length}</b><span>steps done</span></div></div>
      <div class="small g-base"><b>Your base:</b> ${sk.filter((s) => s.has === true).map((s) => `<span class="chip ok">${esc(s.key)}</span>`).join(' ')} ${sk.filter((s) => s.has === 'adjacent').map((s) => `<span class="chip lav" title="from your degree">${esc(s.key)} (degree)</span>`).join(' ')}</div>
    </div>
    <div class="g-controls">
      <div class="small muted">What counts most</div>
      <div class="lens" role="group" aria-label="What counts most">${Object.entries(ST().MODEL.lenses).map(([k, l]) => `<button class="${k === (p.lens || 'balanced') ? 'on' : ''}" data-lens="${k}" title="${esc(l.hint)}">${esc(l.label)}</button>`).join('')}</div>
      <div class="row small"><label>Hours a week <input type="number" class="num" id="g-hpw" min="1" max="60" value="${hpw()}"></label>
      <label class="check"><input type="checkbox" id="g-free" ${p.freeOnly ? 'checked' : ''}> free steps only</label></div>
    </div></div>`;
}

function nextHTML(M, plan, sens) {
  const s = plan[0];
  if (!s) return `<div class="card g-next"><h3>🏁 Nothing left moves this run</h3><p>Every gap these roles name is filled as far as the model can measure. Add a skill of your own, or wait for the next run.</p></div>`;
  const ids = s.lifts.map((l) => l.id);
  const why = [];
  if (s.newlyClear.length) why.push(`<b>${s.newlyClear.length}</b> more role${s.newlyClear.length > 1 ? 's' : ''} where you'd meet every required tool`);
  why.push(`odds kept ${pct(M.reach(), 1)} → ${pct(s.reach, 1)}`);
  const hold = Math.max(...ids.map((id) => sens.top3[id] || 0));
  return `<div class="card g-next"><div class="eyebrow">Your next move</div>
    <h3>${s.lifts.map((l) => `<a href="#/grow/skill/${enc(l.id)}">${nodeName(M, l.id)}</a> → ${LVN(l.to)}`).join(' <span class="muted">and</span> ')}</h3>
    <div class="muted">${hrs(s.hours)} for you · ${s.cost ? `$${s.cost}` : 'free'} · ${weeks(s.hours)} at ${hpw()} h a week</div>
    <p>${why.join('; ')}.</p>
    <div class="quests">${s.quests.map((q) => questHTML(M, q.id, M.idx.get(q.node))).join('')}</div>
    <div class="ifthen"><label for="g-plan">🗓️ When and where will you do the first step?</label>
      <input id="g-plan" data-plan="${esc(ids[0])}" maxlength="600" placeholder="After dinner on Tuesday, 45 minutes at the desk" value="${esc(G.data.grow.plans?.[ids[0]] || '')}">
      <div class="hint">A concrete when-and-where plan is the one habit trick with solid research behind it.</div></div>
    <div class="small muted" style="margin-top:10px">How sure: ${nodeName(M, ids[0])} stays in the top 3 in ${pct(hold)} of ${sens.draws} redraws of the model's guesses${sens.sameTop3 != null ? `; the whole top 3 holds in ${pct(sens.sameTop3)}` : ''}.</div>
  </div>`;
}

// "What do you want?" quick answers.
function askHTML(M) {
  const full = growModel('');
  const classes = memo(full, 'classes', () => full.classes());
  const wants = [['pay', '💵 Better pay'], ['near', '📍 Close to home'], ['count', '🔢 The most roles'], ['quick', '⚡ A win this week'], ['cert', '🏅 A certificate'], ['role', '🎯 One role I like']];
  return `<div class="card g-ask"><h3>🧭 What do you want right now?</h3>
    <div class="chips">${wants.map(([k, l]) => `<button class="chip pick${G.want === k || G.data.grow.prefs.lens === k ? ' on' : ''}" data-want="${k}">${l}</button>`).join('')}
    <select id="g-cls" aria-label="Aim at a role type"><option value="">🎭 Aim at a role type…</option>${classes.map((c) => `<option value="${c.id}" ${G.cls === c.id ? 'selected' : ''}>${c.icon} ${esc(c.name)} (${c.roles})</option>`).join('')}</select></div>
    ${G.want ? `<div class="g-want">${wantHTML(M)}</div>` : ''}</div>`;
}
function wantHTML(M) {
  const tab = memo(M, 'table', () => M.table());
  if (G.want === 'quick') {
    const steps = tab.flatMap((r) => r.steps.map((s) => ({ ...s, id: r.id, from: r.level }))).filter((s) => s.dv > 1e-6 && s.hours <= hpw() + 0.5).sort((a, b) => b.ratio - a.ratio).slice(0, 5);
    return steps.length ? `<p class="small muted">Steps that fit in ${hpw()} hours, best payoff first:</p><ol>${steps.map((s) => `<li><a href="#/grow/skill/${enc(s.id)}">${nodeName(M, s.id)}</a> → ${LVN(s.to)} · ${hrs(s.hours)}${s.cost ? ` · $${s.cost}` : ''}</li>`).join('')}</ol>`
      : `<p>Nothing fits in ${hpw()} hours a week yet. Raise the hours, or start the first step of the next move above.</p>`;
  }
  if (G.want === 'cert') {
    const rows = tab.flatMap((r) => r.steps.filter((s) => s.quests.some((q) => M.quests.get(q.id)?.kind === 'exam')).map((s) => ({ ...s, id: r.id }))).filter((s) => s.dv > 1e-6).sort((a, b) => b.ratio - a.ratio).slice(0, 6);
    return `<p class="small muted">Certificates by payoff per hour (hours include the levels before them). In this model a certificate counts only a little more than a public project, because no study shows employers weigh it more for analysts.</p>
      <ol>${rows.map((s) => { const ex = s.quests.map((q) => M.quests.get(q.id)).find((q) => q.kind === 'exam'); return `<li><a href="#/grow/skill/${enc(s.id)}">${nodeName(M, s.id)}</a>: ${esc(ex.title)} · ${hrs(s.hours)} · ${s.cost ? `$${s.cost}` : 'free'}</li>`; }).join('') || '<li>None in reach right now.</li>'}</ol>`;
  }
  if (G.want === 'role') {
    const opts = M.roles.filter((r) => r.needs.some(([, s]) => s === 'R' || s === 'P')).sort((a, b) => b.nice - a.nice);
    const r = opts.find((x) => x.id === G.role);
    let body = '';
    if (r) {
      const ids = r.needs.filter(([, s]) => s === 'R' || s === 'P').map(([i]) => M.nodes[i].id);
      const p = M.payoff(r.id, ids);
      const e = M.effort(ids.map((id) => [M.idx.get(id), Math.max(M.cur[M.idx.get(id)], Math.min(2, M.maxL[M.idx.get(id)]))]));
      body = `<p>${roleLink(r.id)} · ${r.job.pay ? esc(r.job.pay) : 'pay not listed'}</p>
        <ul>${r.needs.map(([i, s]) => `<li><a href="#/grow/skill/${enc(M.nodes[i].id)}">${nodeName(M, M.nodes[i].id)}</a>: ${esc(ST().SEV_LABEL[s])} · you're at ${LVN(M.cur[i])}</li>`).join('')}</ul>
        <p>Filling the required and preferred ones to Built: about <b>${hrs(e.hours)}</b>${e.cost ? ` and $${e.cost}` : ''}; odds kept on this role ${pct(p.reachNow)} → ${pct(p.reachAfter)}.</p>`;
    }
    return `<select id="g-role" aria-label="Pick a role"><option value="">Pick a role with gaps (nicest first)…</option>${opts.slice(0, 80).map((x) => `<option value="${esc(x.id)}" ${x.id === G.role ? 'selected' : ''}>${esc(x.job.title)} · ${esc(x.job.company)}${x.job.pay ? ` · ${esc(x.job.pay)}` : ''}</option>`).join('')}</select>${body}`;
  }
  return '';
}

function bodyHTML(M, plan, sens) {
  const tab = memo(M, 'table', () => M.table());
  if (G.view === 'tree') return treeHTML(M, tab);
  if (G.view === 'map') return mapHTML(M, tab);
  if (G.view === 'skills') return skillsHTML(M, tab, sens);
  if (G.view === 'classes') return classesHTML();
  return pathHTML(M, plan);
}

function pathHTML(M, plan) {
  if (!plan.length) return '<p class="empty">No steps left that move this run.</p>';
  const n = M.roles.length;
  let H = 0, C = 0;
  return `<p class="muted small">Each step is the skill level (or pair of levels) with the most payoff per hour, given the steps before it. A pair shows up when two skills share a project or open roles only together.${G.data.grow.prefs.freeOnly ? ' Free steps only.' : ''}</p>
    <ol class="g-path">${plan.map((s, k) => {
      H += s.hours; C += s.cost;
      return `<li><div class="g-num">${k + 1}</div><div class="g-stepb">
        <div class="g-lifts">${s.lifts.map((l) => `<a href="#/grow/skill/${enc(l.id)}">${nodeName(M, l.id)}</a> ${LVN(l.from)} → <b>${LVN(l.to)}</b>`).join(' <span class="muted">and</span> ')}</div>
        <div class="muted small">${hrs(s.hours)}${s.cost ? ` · $${s.cost}` : ''} · running total ${hrs(H)}${C ? `, $${C}` : ''} · ${weeks(H)}</div>
        <div class="bar g-bar" role="img" aria-label="${s.clear} of ${n} roles clear"><span style="width:${(100 * s.clear / n).toFixed(1)}%"></span></div>
        <div class="small">${s.clear} of ${n} roles clear${s.newlyClear.length ? ` (<b>+${s.newlyClear.length}</b>)` : ''} · odds kept ${pct(s.reach, 1)}</div>
        ${s.newlyClear.length ? `<div class="small g-opens">Opens: ${s.newlyClear.slice(0, 3).map(roleLink).join(' · ')}${s.newlyClear.length > 3 ? ` and ${s.newlyClear.length - 3} more` : ''}</div>` : ''}
      </div></li>`;
    }).join('')}</ol>`;
}

function treeHTML(M, tab) {
  const byId = Object.fromEntries(tab.map((r) => [r.id, r]));
  const st = memo(M, 'stats', () => M.stats());
  const branches = ST().BRANCHES.filter((b) => M.nodes.some((n) => n.branch === b.id && !n.owned));
  return `<p class="muted small">Every gap, grouped by branch. Dots are levels: Learned, Built, Proven. Your base skills (top of the page) are already unlocked and make many of these faster.</p>
    <div class="tree">${branches.map((b) => `<section class="branch"><h4>${b.icon} ${esc(b.name)}</h4>${M.nodes.filter((n) => n.branch === b.id && !n.owned).map((n) => nodeTile(M, n, byId[n.id], st[n.id])).join('')}</section>`).join('')}</div>
    <div class="row" style="margin-top:14px"><a class="btn soft small" href="#/grow/add">➕ Add a skill of your own</a></div>`;
}
function nodeTile(M, n, row, st) {
  const i = M.idx.get(n.id), L = M.cur[i], max = M.maxL[i];
  const q = QUAD[row?.quad || 'skip'];
  const next = row?.steps?.[0];
  const lock = (n.prereqs || []).find((p) => L + 1 >= (p.forLevel || 1) && M.idx.has(p.id) && M.cur[M.idx.get(p.id)] < p.level);
  return `<a class="node q-${row?.quad || 'skip'}${L ? ' lit' : ''}" href="#/grow/skill/${enc(n.id)}">
    <span class="nt"><span class="ni" aria-hidden="true">${n.icon}</span><span class="nn">${esc(n.name)}</span></span>
    <span class="row">${pips(L, max)}<span class="small">${LVN(L)}</span></span>
    <span class="small muted">${st?.hard || 0} role${st?.hard === 1 ? '' : 's'} ask · ${next ? `${hrs(next.hours)} to ${LVN(next.to)}` : 'maxed'}</span>
    <span class="small nq" title="${esc(q[2])}">${q[0]} ${q[1]}</span>${lock ? `<span class="small muted">🔒 ${nodeName(M, lock.id)} first</span>` : ''}</a>`;
}

// Effort vs payoff, one dot per skill (hours to Built on a log scale). Quadrant lines at the medians.
function mapHTML(M, tab) {
  const pts = tab.filter((r) => r.built && r.built.dv > 1e-9);
  if (!pts.length) return '<p class="empty">Nothing in this run to map.</p>';
  const W = 680, H = 400, pl = 50, pr = 24, pt = 34, pb = 70;
  const hs = pts.map((r) => Math.max(1, r.built.hours)), dvs = pts.map((r) => r.built.dv);
  const lo = Math.log(Math.min(...hs) * 0.8), hi = Math.log(Math.max(...hs) * 1.25), top = Math.max(...dvs) * 1.08;
  const x = (h) => pl + ((Math.log(Math.max(1, h)) - lo) / (hi - lo || 1)) * (W - pl - pr);
  const y = (v) => pt + (1 - (v + top * 0.04) / (top * 1.04)) * (H - pt - pb);
  const med = (a) => { const s = a.slice().sort((p, q) => p - q); return s[Math.floor((s.length - 1) / 2)]; };
  const mx = x(med(hs)), my = y(med(dvs));
  const ticks = [1, 2, 5, 10, 20, 50, 100].filter((t) => Math.log(t) >= lo && Math.log(t) <= hi);
  // Direct labels for the 8 biggest payoffs, each put where it overlaps no dot and no earlier label (else left off).
  const P = pts.map((r) => ({ r, cx: x(r.built.hours), cy: y(r.built.dv) }));
  const boxes = P.map((p) => [p.cx - 9, p.cy - 9, p.cx + 9, p.cy + 9]);
  const hit = (b) => boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) || b[0] < pl || b[2] > W - pr || b[1] < pt || b[3] > H - pb;
  const place = new Map();
  for (const p of P.slice().sort((a, b) => b.r.built.dv - a.r.built.dv).slice(0, 8)) {
    const w = nodeOf(M, p.r.id).name.length * 7 + 4;
    for (const [dx, dy, anchor] of [[13, 0, 'start'], [-13, 0, 'end'], [13, 15, 'start'], [13, -15, 'start'], [-13, 15, 'end'], [-13, -15, 'end']]) {
      const x0 = anchor === 'start' ? p.cx + dx : p.cx + dx - w, b = [x0, p.cy + dy - 9, x0 + w, p.cy + dy + 6];
      if (!hit(b)) { boxes.push(b); place.set(p.r.id, { x: p.cx + dx, y: p.cy + dy + 4, anchor }); break; }
    }
  }
  const dot = ({ r, cx, cy }) => {
    const n = nodeOf(M, r.id), lab = place.get(r.id);
    return `<a href="#/grow/skill/${enc(r.id)}" class="mpt"><title>${esc(n.name)}: ${hrs(r.built.hours)} to ${LVN(r.built.to)}, payoff ${r.built.dv.toFixed(2)}</title>
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="8"/><text x="${cx.toFixed(1)}" y="${(cy + 3).toFixed(1)}" class="mi">${n.icon}</text>
      ${lab ? `<text x="${lab.x.toFixed(1)}" y="${lab.y.toFixed(1)}" class="ml" text-anchor="${lab.anchor}">${esc(n.name)}</text>` : ''}</a>`;
  };
  return `<p class="muted small">Up = more payoff in this run; left = fewer hours for you to reach Built. Lines sit at the middle values. Hover or tap a dot; the All skills table has every number.</p>
  <div class="g-map"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Skills by hours to Built and payoff">
    <line x1="${pl}" y1="${H - pb}" x2="${W - pr}" y2="${H - pb}" class="ax"/><line x1="${pl}" y1="${pt}" x2="${pl}" y2="${H - pb}" class="ax"/>
    <line x1="${mx.toFixed(1)}" y1="${pt}" x2="${mx.toFixed(1)}" y2="${H - pb}" class="md"/><line x1="${pl}" y1="${my.toFixed(1)}" x2="${W - pr}" y2="${my.toFixed(1)}" class="md"/>
    ${ticks.map((t) => `<text x="${x(t).toFixed(1)}" y="${H - pb + 18}" class="tk" text-anchor="middle">${t} h</text>`).join('')}
    <text x="${(pl + W - pr) / 2}" y="${H - pb + 38}" class="tt" text-anchor="middle">hours for you to reach Built (log scale) →</text>
    <text x="16" y="${(pt + H - pb) / 2}" class="tt" text-anchor="middle" transform="rotate(-90 16 ${(pt + H - pb) / 2})">payoff in this run →</text>
    <text x="${pl}" y="${pt - 12}" class="ql">⚡ Quick wins (top left)</text><text x="${W - pr}" y="${pt - 12}" class="ql" text-anchor="end">🎯 Big bets (top right)</text>
    <text x="${pl}" y="${H - 8}" class="ql">🌼 Easy extras (bottom left)</text><text x="${W - pr}" y="${H - 8}" class="ql" text-anchor="end">💤 Not now (bottom right)</text>
    ${P.map(dot).join('')}</svg></div>`;
}

function skillsHTML(M, tab, sens) {
  const st = memo(M, 'stats', () => M.stats());
  const rows = tab.filter((r) => !M.nodes[r.i].owned);
  return `<p class="muted small">Sorted by payoff per hour. "Asked" counts roles that require or prefer it; the range is a 95% interval, because one run is a small sample. "Top 3" is how often it stays in the top 3 when every guess in the model is redrawn ±50%.</p>
  <div class="g-tablewrap"><table class="skill-table g-table"><thead><tr><th>Skill</th><th>Level</th><th>Asked (req · pref)</th><th>Share, 95% range</th><th>Median top pay</th><th>To Built</th><th>Payoff</th><th>Per 10 h</th><th>Top 3</th><th></th></tr></thead><tbody>
  ${rows.map((r) => { const s = st[r.id], b = r.built, q = QUAD[r.quad]; return `<tr><td><a href="#/grow/skill/${enc(r.id)}">${nodeName(M, r.id)}</a></td><td>${pips(r.level, r.max)}</td>
    <td>${s.hard} <span class="muted small">(${s.sev.R} · ${s.sev.P})</span></td><td>${pct(s.share)} <span class="muted small">${pct(s.ci[0])}–${pct(s.ci[1])}</span></td><td>${kusd(s.medianPay)}${s.payN ? ` <span class="muted small">n=${s.payN}</span>` : ''}</td>
    <td>${b ? `${hrs(b.hours)}${b.cost ? ` · $${b.cost}` : ''}` : '—'}</td><td>${b ? b.dv.toFixed(2) : '—'}</td><td>${r.best ? (10 * r.best.ratio).toFixed(2) : '—'}</td><td>${pct(sens.top3[r.id])}</td><td title="${esc(q[2])}">${q[0]}</td></tr>`; }).join('')}
  </tbody></table></div>`;
}

function classesHTML() {
  const full = growModel('');
  const cl = memo(full, 'classes', () => full.classes());
  return `<p class="muted small">Role types by title. "Clear" = roles where you meet every required tool. Aim at one to plan for those roles only.</p>
  <div class="g-classes">${cl.map((c) => `<div class="card g-class"><h3>${c.icon} ${esc(c.name)}</h3>
    <div class="muted small">${c.roles} role${c.roles > 1 ? 's' : ''} · median top pay ${kusd(c.medianPay)} · clear ${c.clear} of ${c.roles}</div>
    <div class="bar"><span style="width:${(100 * c.clear / c.roles).toFixed(1)}%"></span></div>
    <div class="small" style="margin-top:8px">${c.moves.length ? `Moves it most: ${c.moves.map((m) => `<a href="#/grow/skill/${enc(m.id)}">${nodeName(full, m.id)}</a>`).join(', ')}` : 'You meet every required tool these roles name.'}</div>
    <div class="row" style="margin-top:10px"><button class="btn soft small" data-cls="${c.id}">Aim here</button>${c.moves.length ? `<a class="btn ghost small" href="#" data-seejobs="${c.moves.map((m) => m.id).join(',')}">See the roles</a>` : ''}</div></div>`).join('')}</div>`;
}

function howHTML(M) {
  const K = ST().MODEL.keep, P = ST().PROFILES;
  return `<details class="how g-how"><summary>How Grow decides (the arithmetic and its guesses)</summary>
  <ol>
    <li><b>Niceness</b> of each role (0–100) is its <b>Worth</b> from My jobs: pay × place × contract. The lens you pick reweights pay and place ("Pay first", "Close to home"). Runs scored before Dec 2 read pay, title, place and years from their score lines instead.</li>
    <li><b>Odds</b> start from the role's <b>Chance</b> on My jobs without the gaps Grow can plan: title, years, degree, freshness, remote, staffing, and asks outside the tree (SAP, CPA, a language) all stay in. Each tree tool you don't have then multiplies them, the same as on My jobs: required ×${K.R.toFixed(2)}, preferred ×${K.P.toFixed(2)}, listed next to a tool you have ("Tableau, Looker or Power BI") ×${K.A.toFixed(2)}, mentioned outside the requirements ×${K.M.toFixed(2)}. Several multiply, with no cap. A role counts as clear only when no required tool is missing, those outside the tree included.</li>
    <li><b>Levels</b> win part of that back: Learned (a course), Built (a public project), Proven (a certificate or published work). For a tool like Looker: ${P.tool.slice(1).join(' / ')}; for a method like A/B testing: ${P.method.slice(1).join(' / ')}. Built is close to Proven on purpose: no study shows certificates beat projects for analyst hiring.</li>
    <li><b>Payoff</b> of a plan = the sum over roles of niceness × odds gained. 1.00 is like one top-niceness role going from shut to fully open. Summing per role means skills that come together (dbt and Snowflake) are never counted twice.</li>
    <li><b>Hours</b> are typical hours per step, shrunk by your closest existing skill (at most halved: SQL makes dbt and Snowflake faster). A project that serves two skills counts once.</li>
    <li><b>The path</b> takes, step by step, the level (or pair of levels) with the most payoff per hour, counting 4 extra hours per skill for getting started.</li>
    <li><b>How sure:</b> every number above is a guess, so the page redraws them all ±50% many times and reports how often each skill stays in the top 3.</li>
    <li><b>Small sample:</b> this is one run of ${M.roles.length} roles. Shares carry a 95% range; skills a few roles name can move a lot between runs.</li>
  </ol></details>`;
}

// ---------- one skill ----------
function growSkill(id) {
  const M = growModel('');
  const i = M.idx.get(id);
  if (i == null) { view.innerHTML = '<a class="back" href="#/grow">← Back to Grow</a><div class="card empty">That skill isn\'t in your tree.</div>'; return; }
  const n = M.nodes[i], L = M.cur[i], max = M.maxL[i];
  const tab = memo(M, 'table', () => M.table());
  const row = tab.find((r) => r.id === id);
  const st = (memo(M, 'stats', () => M.stats()))[id];
  const sens = memo(M, 'sens', () => M.sensitivity());
  const q = QUAD[row?.quad || 'skip'];
  const N = M.roles.length;
  const necessity = st.hard ? (st.sev.R >= st.sev.P * 2 ? 'Mostly a hard requirement where it appears.' : st.sev.P > st.sev.R ? 'Mostly a nice-to-have: worth it as an extra, rarely a blocker.' : 'Split between required and nice-to-have.') : st.sev.A ? 'Only listed next to tools you have: you already meet those roles.' : 'Rarely asked for in this run.';
  const best = Object.entries(n.transfer || {}).filter(([k]) => G.data.settings.skills.some((s) => s.key === k && s.has === true) || (M.idx.has(k) && M.cur[M.idx.get(k)] >= 2)).sort((a, b) => b[1] - a[1])[0];
  view.innerHTML = `<a class="back" href="#/grow">← Back to Grow</a>
    <div class="g-skill-head"><span class="g-ic" aria-hidden="true">${n.icon}</span><div><h1>${esc(n.name)}</h1>
      <div class="row">${pips(L, max)} <b>${LVN(L)}</b>${L && L <= (n.baseLevel || 0) ? ' <span class="muted small">(from your degree)</span>' : ''} <span class="chip" title="${esc(q[2])}">${q[0]} ${q[1]}</span></div></div></div>
    ${n.summary ? `<p>${esc(n.summary)}</p>` : ''}
    <div class="grid2 g-two">
      <div class="card"><h3>📊 In your latest run</h3>
        <p>Asked for in <b>${st.hard}</b> of ${N} roles (${pct(st.share)}; 95% range ${pct(st.ci[0])}–${pct(st.ci[1])}): required in ${st.sev.R}, preferred in ${st.sev.P}. Listed next to a tool you have in ${st.sev.A}; mentioned outside the requirements in ${st.sev.M}.</p>
        <p>${necessity}</p>
        <p>Median top pay where it's asked: <b>${kusd(st.medianPay)}</b>${st.payN ? ` (${st.payN} with pay)` : ''}; the whole run: ${kusd(M.ctx.overallPay)}.</p>
        ${st.lastPiece.length ? `<p>The only missing required tool on <b>${st.lastPiece.length}</b> role${st.lastPiece.length > 1 ? 's' : ''}: ${st.lastPiece.slice(0, 4).map(roleLink).join(' · ')}${st.lastPiece.length > 4 ? ` and ${st.lastPiece.length - 4} more` : ''}.</p>` : ''}
        ${st.partners.length ? `<p>Usually asked together with ${st.partners.map((p) => `${nodeName(M, p.id)} (${pct(p.share)} of the time)`).join(', ')}.</p>` : ''}
        ${st.hard ? `<a class="btn soft small" href="#" data-seejobs="${esc(id)}">See the ${st.hard} roles in My jobs →</a>` : ''}</div>
      <div class="card"><h3>⏱️ Effort for you</h3>
        ${row?.steps?.length ? `<table class="skill-table"><thead><tr><th>Reach</th><th>Hours</th><th>Cost</th><th>Payoff</th></tr></thead><tbody>${row.steps.map((s) => `<tr><td>${LVN(s.to)}</td><td>${hrs(s.hours)}</td><td>${s.cost ? `$${s.cost}` : 'free'}</td><td>${s.dv.toFixed(2)}</td></tr>`).join('')}</tbody></table>` : '<p>Every level reached. 🎉</p>'}
        <p class="small muted">${best ? `Your ${esc(best[0])} cuts the hours by about ${pct(1 - M.mult[i])} (an estimate). ` : ''}Hours include any skill it needs first. At ${hpw()} h a week, Built is ${row?.built ? weeks(row.built.hours) : 'done'}.</p>
        ${n.practice ? `<p class="small"><b>Where to practice:</b> ${esc(n.practice.env)}${n.practice.url ? ` <a href="${esc(n.practice.url)}" target="_blank" rel="noopener">Open</a>` : ''}</p>` : ''}
        <p class="small muted">How sure: in the top 3 in ${pct(sens.top3[id])} of ${sens.draws} redraws of the model's guesses.</p></div>
    </div>
    <h2>⬆️ The ladder <small>tick each step as you finish it</small></h2>
    ${n.levels.map((lv, k) => levelHTML(M, n, i, k)).join('')}
    <div class="card"><h3>🗓️ Your plan for this skill</h3><input class="g-planin" data-plan="${esc(id)}" maxlength="600" placeholder="When and where: e.g. Saturday 10–12 at the library" value="${esc(G.data.grow.plans?.[id] || '')}"></div>
    ${n.interview ? `<div class="card"><h3>🗣️ How interviews test it</h3><p>${esc(n.interview)}</p></div>` : ''}
    ${n.alsoGood?.length ? `<div class="card"><h3>➕ Also good</h3><ul>${n.alsoGood.map((a) => `<li><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.title)}</a></li>`).join('')}</ul></div>` : ''}
    <div class="card"><h3>📝 Notes</h3><textarea id="g-note" rows="3" maxlength="600" placeholder="Anything to remember about this skill">${esc(G.data.grow.notes?.[id] || '')}</textarea></div>
    ${n.custom ? `<div class="row" style="margin-top:14px"><a class="btn ghost small" href="#/grow/edit/${enc(id)}">✏️ Edit this skill</a></div>` : ''}`;
  const again = () => growSkill(id);
  bindQuests(view, again);
  bindPlanInputs(view);
  $('#g-note').addEventListener('change', (e) => saveGrow((g) => { const v = e.target.value.trim(); if (v) g.notes[id] = v.slice(0, 600); else delete g.notes[id]; }, 'Note saved'));
  $$('[data-seejobs]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); seeJobs(b.dataset.seejobs.split(',')); }));
  $$('[data-copytext]').forEach((b) => b.addEventListener('click', () => navigator.clipboard?.writeText(b.dataset.copytext).then(() => toast('Copied'), () => toast('Copy failed', true))));
}
function levelHTML(M, n, i, k) {
  const Lv = k + 1, reached = M.cur[i] >= Lv, fromDegree = Lv <= (n.baseLevel || 0);
  const steps = n.levels[k].quests || [];
  const res = n.resume?.[k];
  const needs = (n.prereqs || []).filter((p) => (p.forLevel || 1) === Lv && M.idx.has(p.id) && M.cur[M.idx.get(p.id)] < p.level);
  return `<div class="card g-level${reached ? ' reached' : ''}"><h3>${reached ? '✅' : `<span class="g-lvnum">${Lv}</span>`} ${LVN(Lv)} <small class="muted">counts as about ${pct(M.cred[i][Lv])} of having used it at work (a guess)</small></h3>
    ${fromDegree ? '<p class="small muted">Covered by your degree; the steps are here if you want a refresher.</p>' : ''}
    ${needs.length && !reached ? `<p class="small">🔒 Needs ${needs.map((p) => `<a href="#/grow/skill/${enc(p.id)}">${nodeName(M, p.id)}</a> at ${LVN(p.level)}`).join(' and ')} first (its hours are counted in this skill's totals).</p>` : ''}
    ${steps.map((item) => (Array.isArray(item) ? `<div class="oneof"><div class="small muted">Do one of these:</div>${item.map((qid) => questHTML(M, qid, i)).join('')}</div>` : questHTML(M, item, i))).join('')}
    ${res ? `<div class="resline small">✍️ ${reached ? 'You can now truthfully add' : 'Once reached, you can truthfully add'}: “${esc(res)}” <button class="copy" data-copytext="${esc(res)}">Copy</button>${reached ? '<div class="muted">Add it to your resume yourself; the tailor only uses what your resume says.</div>' : ''}</div>` : ''}</div>`;
}

// ---------- a skill of her own ----------
function growEdit(id) {
  const cur = (G.data.grow.custom || []).find((c) => c.id === id) || null;
  const c = cur || { name: '', icon: '⭐', words: [], profile: 'tool', levels: [{ quests: [] }, { quests: [] }] };
  const stepRows = (L, qs) => Array.from({ length: 4 }, (_, k) => { const q = qs[k] || {}; return `<div class="g-qrow"><input data-l="${L}" data-k="title" placeholder="Step ${k + 1} (e.g. a course or a project)" value="${esc(q.title || '')}" maxlength="140">
    <input data-l="${L}" data-k="url" placeholder="https://… (optional)" value="${esc(q.url || '')}" maxlength="300"><input data-l="${L}" data-k="hours" type="number" min="0" max="500" placeholder="hours" value="${q.hours ?? ''}">
    <input data-l="${L}" data-k="cost" type="number" min="0" max="5000" placeholder="$" value="${q.cost ?? ''}"></div>`; }).join('');
  view.innerHTML = `<div class="narrow"><a class="back" href="#/grow">← Back to Grow</a><h1>${cur ? '✏️ Edit' : '➕ Add'} a skill of your own</h1>
    <p class="muted">Anything you want to grow, job-related or not. If postings use its words, Grow counts the roles that ask for it after you save.</p>
    <div class="card"><div class="grid2"><label class="field-label">Name<input id="ge-name" maxlength="60" value="${esc(c.name)}"></label><label class="field-label">Icon (an emoji)<input id="ge-icon" maxlength="4" value="${esc(c.icon || '⭐')}"></label></div>
      <label class="field-label">Words postings use for it (commas between)<input id="ge-words" maxlength="400" placeholder="looker studio, data studio" value="${esc((c.words || []).join(', '))}"></label>
      <label class="field-label">What kind of skill<select id="ge-prof">${Object.entries(ST().PROFILE_LABEL).map(([k, l]) => `<option value="${k}" ${c.profile === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label></div>
    ${[0, 1, 2].map((L) => `<div class="card"><h3>${L + 1} · ${LVN(L + 1)}</h3>${stepRows(L, c.levels?.[L]?.quests || [])}</div>`).join('')}
    <div class="row" style="margin-top:16px"><button class="btn" id="ge-save">Save</button>${cur ? '<button class="btn ghost" id="ge-del">Remove this skill</button>' : ''}</div></div>`;
  $('#ge-save').onclick = async () => {
    const name = $('#ge-name').value.trim();
    const sid = cur?.id || `c-${slugGrow(name) || 'skill'}-${Date.now().toString(36).slice(-4)}`;
    const levels = [0, 1, 2].map((L) => ({ quests: Array.from({ length: 4 }, (_, k) => k).map((k) => {
      const get = (key) => $$(`[data-l="${L}"][data-k="${key}"]`)[k].value.trim();
      return get('title') ? { id: `${sid}-${L + 1}-${k + 1}`, title: get('title'), url: get('url') || undefined, hours: Number(get('hours')) || 1, cost: Number(get('cost')) || 0, kind: L === 0 ? 'learn' : 'build' } : null;
    }).filter(Boolean) })).filter((l) => l.quests.length);
    const node = { id: sid, name, icon: $('#ge-icon').value.trim() || '⭐', words: $('#ge-words').value.split(',').map((w) => w.trim()).filter(Boolean).slice(0, 12), profile: $('#ge-prof').value, levels };
    if (!levels.length) return toast('Add at least one step', true);
    const ok = await saveGrow((g) => { g.custom = [...(g.custom || []).filter((x) => x.id !== sid), node]; }, cur ? 'Skill updated' : 'Skill added');
    if (ok) location.hash = `#/grow/skill/${enc(sid)}`;
  };
  if (cur) $('#ge-del').onclick = async () => { if (!confirm(`Remove "${cur.name}" from your tree? Finished steps stay recorded.`)) return; if (await saveGrow((g) => { g.custom = g.custom.filter((x) => x.id !== cur.id); }, 'Skill removed')) location.hash = '#/grow'; };
}
const slugGrow = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);

// ---------- My jobs: the gap filter ----------
// Options: every gap a role in this run requires or prefers, with how many roles.
async function gapReady() {
  if (G.data || !ST()) return !!G.data;
  try { G.data = await api('/api/grow'); } catch { G.data = null; }
  return !!G.data;
}
function gapOptions(run) {
  const nodes = ST().compileNodes(G.data.grow, G.data.settings.skills);
  const count = {};
  for (const j of run.jobs) for (const [id, s] of Object.entries(j.grow || {})) if (s === 'R' || s === 'P') count[id] = (count[id] || 0) + 1;
  return nodes.filter((n) => count[n.id]).map((n) => ({ id: n.id, name: n.name, icon: n.icon, n: count[n.id] })).sort((a, b) => b.n - a.n);
}
function gapFilterHTML(run, f) {
  if (!G.data || !ST() || !run.jobs.some((j) => j.grow)) return '';
  const opts = gapOptions(run);
  if (!opts.length) return '';
  const names = opts.filter((o) => f.gaps.includes(o.id)).map((o) => o.name);
  return `<details class="gapsel" id="f-gaps"><summary>🧩 ${names.length ? `Gaps: ${esc(names.join(', '))}` : 'Gaps'}</summary><div class="gapmenu">
    <div class="small muted">Show roles that ask for any of these, and what filling them (to Built) would do:</div>
    ${opts.map((o) => `<label class="check"><input type="checkbox" value="${esc(o.id)}" ${f.gaps.includes(o.id) ? 'checked' : ''}> ${o.icon} ${esc(o.name)} <span class="muted small">${o.n}</span></label>`).join('')}
    <label class="check g-full"><input type="checkbox" id="f-gfull" ${f.gfull ? 'checked' : ''}> only roles these would fully open</label>
    <div class="row"><button type="button" class="btn ghost small" id="f-gclear">Clear</button><a class="small" href="#/grow">Plan it in Grow →</a></div></div></details>`;
}
function bindGapFilter(f, redraw) {
  const box = $('#f-gaps');
  if (!box) return;
  $$('input[value]', box).forEach((cb) => cb.addEventListener('change', () => {
    f.gaps = $$('input[value]:checked', box).map((x) => x.value);
    if (f.gaps.length && f.sort === 'score') { f.sort = 'payoff'; $('#f-sort').value = 'payoff'; }
    $('summary', box).textContent = `🧩 ${f.gaps.length ? `Gaps: ${$$('input[value]:checked', box).map((x) => x.parentElement.textContent.replace(/\s\d+\s*$/, '').trim()).join(', ')}` : 'Gaps'}`;
    redraw();
  }));
  $('#f-gfull')?.addEventListener('change', (e) => { f.gfull = e.target.checked; redraw(); });
  $('#f-gclear')?.addEventListener('click', () => { f.gaps = []; f.gfull = false; if (f.sort === 'payoff') { f.sort = 'score'; $('#f-sort').value = 'score'; } $$('input', box).forEach((x) => { x.checked = false; }); $('summary', box).textContent = '🧩 Gaps'; box.open = false; redraw(); });
}
// jobId -> payoff of filling the chosen gaps; a ⭐ for the best payoff among roles at least fairly nice.
function gapPayoffs(run, chosen) {
  if (!chosen.length || !G.data || !ST()) return null;
  const M = modelFor(run.jobs, run.stamp, '');
  const out = new Map();
  for (const j of run.jobs) {
    const p = M.payoff(j.id, chosen);
    if (p?.touched?.some((t) => t.sev === 'R' || t.sev === 'P')) out.set(j.id, { ...p, names: p.touched.map((t) => nodeOf(M, t.id)?.name || t.id), rem: [...p.remaining.map((id) => nodeOf(M, id)?.name || id), ...(p.outside || [])] });
  }
  const gains = [...out.values()].map((p) => p.gain).sort((a, b) => a - b);
  const thr = gains.length >= 4 ? gains[Math.floor(gains.length * 0.75)] : Infinity;
  for (const p of out.values()) p.star = p.gain >= thr && p.gain > 0 && p.nice >= 0.55;
  out.unverified = M.unverified?.length || 0;
  return out;
}
const SEV_SHORT = { R: 'required', P: 'preferred', A: 'optional', M: 'mentioned' };
function gapLine(p) {
  const moved = p.reachAfter - p.reachNow >= 0.005;
  return `<div class="gapline">${p.star ? '⭐ ' : '🧩 '}${p.touched.map((t, k) => `${esc(p.names[k])} <span class="muted">(${SEV_SHORT[t.sev]})</span>`).join(' + ')} · ${moved ? `odds ${pct(p.reachNow)} → ${pct(p.reachAfter)}` : 'barely moves this role on its own'}${p.clearsAll ? ' · <b>fully open</b>' : p.rem.length ? ` · still missing ${esc(p.rem.join(', '))}` : ''}</div>`;
}
function gapSummary(gp, f, run) {
  if (!gp) return '';
  const list = [...gp.entries()].filter(([id]) => run.jobs.some((j) => j.id === id));
  const open = list.filter(([, p]) => p.clearsAll);
  const pays = open.map(([id]) => run.jobs.find((j) => j.id === id)?.payMax).filter(Boolean).sort((a, b) => a - b);
  return `<div class="note g-sum">🧩 <b>${list.length}</b> role${list.length === 1 ? '' : 's'} ask for what you picked. Filling it to Built would fully open <b>${open.length}</b>${pays.length ? ` (median top pay ${kusd(pays[Math.floor((pays.length - 1) / 2)])}, ${pays.length} with pay)` : ''}. ⭐ marks the best payoff among the nicer roles.${gp.unverified ? ` ${gp.unverified} snippet-only role${gp.unverified === 1 ? ' is' : 's are'} left out: their tools are unknown.` : ''} <a href="#/grow">Plan it in Grow →</a></div>`;
}
