// The app's API on top of the cloud (no node: imports). The screens call the same routes as the local server
// (app/server.mjs); in the web door these answers come from Firestore plus the engine running in the browser.
// db is a small adapter over Firestore paths under spaces/wonshil/ (app/public/data.js wraps the Firebase SDK;
// tests use an in-memory fake): get, set(path, data, { merge }), create, list, listen, batch, arrayUnion.
// Her data goes only to that Firestore project. No keys are read or sent here.
import { validateSearch, keepResumeFlags } from './config-core.mjs';
import { STATUSES, jobKey, trackerIndex } from './store-core.mjs';
import { queueEntry, evidenceFrom } from './prep-core.mjs';
import { buildAutoPrep } from './autoprep.mjs';
import { peopleLinks } from './people-core.mjs';
import { fromDoc, docText, factsCheck, fileBase, safeFileName, renderHTML, renderText, letterCheck, letterFileBase, renderLetterText } from './resume-core.mjs';
import { buildSuggestions, cityFollowsJob, keepCityAuto, parsePacket } from './resume-tailor.mjs';
import { validateDoc, importResumeAsync } from './resume-import-core.mjs';
import { slugify } from './text.mjs';
import { runWebHunt, webStamp } from './hunt-web.mjs';
import { validatePaste, pasteEntry, withPastedText } from './posting-text-core.mjs';
import { jobSettings, onTrack } from './analyze.mjs';
import { manualRole, fetchBoardPosting, checkInput, addedCounts } from './manual-core.mjs';
import { hashOf, draftHashOf, docId, fromDocId, pack, unpack, newer, planSync, trackerRow, RUNS_TO_SYNC } from './sync-core.mjs';
import { makeNeeds, validateGrow, emptyGrow, growSettings } from './skilltree-core.mjs';

export class CloudError extends Error { constructor(message, extra) { super(message); this.extra = extra; this.data = extra; } }
const DONE = ['applied', 'interview', 'offer'];
const FORMATS = ['pdf', 'docx', 'txt'];
const COLLECTIONS = ['settings', 'runs', 'tracker', 'resume', 'tailor', 'uploads', 'packets', 'queue', 'manual', 'inbox', 'hunts', 'postings'];
const stampOf = (d) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };

// desktopAckMs: how long a web "Find my jobs" waits for Alex's PC to pick the request up (0 = don't ask);
// desktopRunMs: how long it waits for the PC to finish, before reading the boards itself.
export function makeCloud({ db, device = 'web', now = () => new Date(), getJSON, neutralDefaults = null, neutralCompanies = null, onChange = () => {}, desktopAckMs = 25000, desktopRunMs = 6 * 60e3 }) {
  const M = {
    settings: new Map(), runs: new Map(), tracker: new Map(), resume: new Map(), tailor: new Map(), uploads: new Map(), packets: new Map(), queue: new Map(), manual: new Map(), inbox: new Map(), hunts: new Map(), postings: new Map(),
  };
  const loaded = new Set();
  const runJobs = new Map(); // stamp -> roles (a run never changes once written)
  const versionCache = new Map();
  const iso = () => now().toISOString();
  let hunt = null;
  const unsubs = [];

  // ---------- the live mirror ----------
  function start() {
    return new Promise((resolve, reject) => {
      let failed = false;
      for (const c of COLLECTIONS) {
        unsubs.push(db.listen(c, (docs, info) => {
          M[c] = new Map(docs.map((d) => [fromDocId(d.id), d.data]));
          if (!loaded.has(c)) { loaded.add(c); if (loaded.size === COLLECTIONS.length) resolve(); }
          onChange(c, info);
        }, (e) => { if (!failed) { failed = true; reject(e); } }));
      }
    });
  }
  const stop = () => { while (unsubs.length) unsubs.pop()(); };

  const setting = (key) => { const d = M.settings.get(key); return d ? unpack(d.v) : null; };
  const search = () => setting('search') || setting('defaults') || neutralDefaults;
  const companiesDoc = () => setting('companies') || neutralCompanies || { companies: [] };
  const mainDoc = () => {
    const d = M.resume.get('main');
    if (!d) throw new CloudError("Your resume hasn't reached the cloud yet. It syncs from the job finder on Alex's PC the next time it's open.");
    return unpack(d.v);
  };
  const touch = (by = device) => ({ updatedAt: iso(), by });

  // ---------- runs ----------
  const headers = () => [...M.runs.values()].map((d) => unpack(d.v)).filter(Boolean)
    .sort((a, b) => String(b.runAt).localeCompare(String(a.runAt)) || String(b.stamp).localeCompare(String(a.stamp)));
  const latestStamp = () => headers().find((r) => !r.dry)?.stamp || null;
  const runRow = (h) => ({ stamp: h.stamp, runAt: h.runAt, tiers: h.tiers, applyToday: h.applyToday || null, kept: h.kept ?? Object.values(h.tiers || {}).reduce((t, n) => t + n, 0), summary: h.summary, dry: !!h.dry, app: true, where: h.where || 'desktop' });
  async function jobsOf(stamp) {
    if (runJobs.has(stamp)) return runJobs.get(stamp);
    const docs = await db.list(`runs/${docId(stamp)}/jobs`, { cacheFirst: true });
    const jobs = docs.map((d) => unpack(d.data.v)).filter(Boolean).sort((a, b) => b.score - a.score);
    if (jobs.length) runJobs.set(stamp, jobs);
    return jobs;
  }
  async function loadRun(stamp) {
    const d = M.runs.get(stamp);
    if (!d) throw new CloudError('no such run');
    return { ...unpack(d.v), jobs: await jobsOf(stamp) };
  }
  // Roles she added by hand live in manual/{id}; the screens treat them as a run named "manual".
  const manualRoles = () => [...M.manual.values()].map((d) => unpack(d.v)).filter(Boolean).sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)));
  const manualRun = () => ({ stamp: 'manual', runAt: '', firstRun: true, jobs: manualRoles() });
  const added = () => { const roles = manualRoles(); return { roles: withStatus(manualRun()), counts: addedCounts(roles) }; };
  // Full postings she pasted for snippet roles: postings/{id}. Runs are shown with them applied.
  const pastedStore = () => ({ version: 1, byId: Object.fromEntries([...M.postings].map(([id, d]) => [id, unpack(d.v)]).filter(([, e]) => e && e.text)) });
  const pastedJobs = (run, jobs = run.jobs) => (run.stamp === 'manual' || !M.postings.size ? jobs : withPastedText(jobs, pastedStore(), search(), { runAt: run.runAt, payByClass: run.payByClass }));
  // `raw` = the role as the run saved it; `j` = with any pasted posting applied.
  async function findJob(stamp, id) {
    const run = stamp === 'manual' ? manualRun() : await loadRun(stamp);
    const raw = run.jobs.find((x) => x.id === id);
    if (!raw) throw new CloudError('that role is not in this run');
    return { run, j: pastedJobs({ ...run, stamp }, [raw])[0], raw };
  }
  const trackerRows = () => [...M.tracker.values()];
  function withStatus(run) {
    const rows = trackerRows();
    const statusOf = trackerIndex(rows);
    const notes = new Map(rows.map((r) => [r.job_id, r.notes || '']));
    const needs = makeNeeds(search()?.skills || [], growDoc());
    return run.jobs.map((j) => {
      const status = statusOf({ id: j.id, key: j.key || jobKey(j) }) || 'new';
      const { text, ...rest } = j;
      const q = M.queue.get(j.id);
      return { ...rest, status, notes: notes.get(j.id) || '', isNew: !!j.firstThisRun && !run.firstRun && !DONE.includes(status), hasPacket: M.packets.has(j.id), queued: !!q && !q.done, hasText: !!text, grow: text ? needs(j) : null };
    });
  }
  // Her Grow progress (the skill tree) lives in settings/grow and syncs like the other settings.
  const growDoc = () => setting('grow') || emptyGrow();
  const packetFor = (j) => { const p = M.packets.get(j.id); return p ? { path: p.path, md: p.md, kind: p.kind } : null; };

  // ---------- tailor ----------
  const tailorDocs = () => [...M.tailor.entries()].map(([folder, d]) => ({ folder, ...d, job: unpack(d.job, {}), draft: unpack(d.draft) }));
  const folderOfJob = (id) => tailorDocs().find((t) => t.jobId === id)?.folder || null;
  async function folderFor(j, create, stamp) {
    const have = folderOfJob(j.id);
    if (have || !create) return have;
    const base = `${slugify(j.company, 30)}-${slugify(j.title, 50)}` || 'role';
    let f = base;
    for (let n = 2; M.tailor.has(f); n++) f = `${base}-${n}`;
    const job = { id: j.id, stamp, key: j.key, company: j.company, title: j.title, url: j.url, apply: j.apply, loc: j.loc, createdAt: iso() };
    const data = { jobId: j.id, stamp: stamp || '', job: pack(job), draft: null, draftSavedAt: null, versions: [], ...touch() };
    await db.set(`tailor/${docId(f)}`, data);
    M.tailor.set(f, data);
    return f;
  }
  const versionsIn = (folder) => (folder ? [...(M.tailor.get(folder)?.versions || [])].map((v) => ({ ...v, files: FORMATS })).sort((a, b) => b.v - a.v) : []);
  async function versionMeta(folder, v) {
    const key = `${folder}/${v}`;
    if (versionCache.has(key)) return versionCache.get(key);
    const d = await db.get(`tailor/${docId(folder)}/versions/${v}`);
    if (!d) throw new CloudError("That version isn't there any more.");
    const meta = unpack(d.v);
    versionCache.set(key, meta);
    return meta;
  }
  function basesList() {
    return [
      { ref: 'main', label: 'My main resume' },
      ...[...M.uploads.entries()].map(([id, u]) => ({ ref: `upload:${id}`, label: `Uploaded: ${u.label}` })),
      ...tailorDocs().flatMap((t) => (t.versions || []).map((v) => ({ ref: `version:${t.folder}/v${v.v}`, label: `${t.job.company} · ${t.job.title} · v${v.v}` }))),
    ];
  }
  async function baseDoc(ref) {
    if (!ref || ref === 'main') { const doc = mainDoc(); return { doc, base: { ref: 'main', label: 'My main resume' } }; }
    let m = String(ref).match(/^upload:(.+)$/);
    if (m && M.uploads.has(m[1])) { const u = unpack(M.uploads.get(m[1]).v); return { doc: validateDoc(u.doc), base: { ref, label: `Uploaded: ${u.label}` } }; }
    m = String(ref).match(/^version:([a-z0-9-]+)\/v(\d+)$/);
    if (m && M.tailor.has(m[1])) { const meta = await versionMeta(m[1], Number(m[2])); return { doc: validateDoc(meta.doc), base: { ref, label: `${meta.company} · ${meta.title} · v${m[2]}` } }; }
    throw new CloudError("That resume isn't there any more.");
  }
  function draftOf(j) {
    const f = folderOfJob(j.id);
    const t = f ? tailorDocs().find((x) => x.folder === f) : null;
    if (t?.draft) return { ...t.draft, saved: true };
    const doc = mainDoc();
    return { doc, source: doc, base: { ref: 'main', label: 'My main resume' }, savedAt: null, saved: false };
  }
  const sourceTextOf = (draft) => `${docText(mainDoc())}\n${draft.source ? docText(draft.source) : ''}`;
  async function payload(stampIn, id) {
    const { run, j } = await findJob(stampIn, id);
    const cfg = search();
    // Her header city follows the job (DECISIONS.md #6): set on a new draft, and once on an open draft whose city differs.
    const fol = cityFollowsJob({ job: j, cfg, draft: draftOf(j) });
    const draft = fol.draft;
    if (fol.changed && draft.saved) {
      const folder = folderOfJob(j.id);
      const { saved, ...keep } = draft;
      const data = { draft: pack({ ...keep, savedAt: iso() }), draftSavedAt: iso(), ...touch() };
      await db.set(`tailor/${docId(folder)}`, data, { merge: true });
      M.tailor.set(folder, { ...M.tailor.get(folder), ...data });
    }
    const src = sourceTextOf(draft);
    const check = (d) => factsCheck(d, src, cfg.skills);
    const packet = packetFor(j);
    const sug = buildSuggestions({ job: j, doc: draft.doc, cfg, packetMd: packet?.kind === 'claude' ? packet.md : null, sourceText: src, check });
    const folder = folderOfJob(j.id);
    const claudeLetter = packet?.kind === 'claude' ? parsePacket(packet.md).letter : '';
    const savedLetter = typeof draft.letter === 'string' ? draft.letter : null;
    return {
      letter: { claude: claudeLetter, saved: savedLetter, flags: letterCheck(savedLetter ?? claudeLetter, src, cfg.skills, `${j.company} ${j.title}`), versions: [], fileBase: letterFileBase(draft.doc.name, j.company) },
      job: { id: j.id, stamp: run.stamp || stampIn, title: j.title, company: j.company, loc: j.loc, locLabel: j.locLabel, tier: j.tier, score: j.score, matched: j.matched || [], gaps: j.gaps || [], apply: j.apply, url: j.url, hasText: !!j.text },
      draft, city: fol.city, facts: check(draft.doc), ...sug, packet: packet?.kind || null,
      versions: versionsIn(folder), folder, bases: basesList(), fileBase: fileBase(draft.doc.name, j.company, j.title),
    };
  }
  async function saveDraft(j, doc, stampIn, cityAuto, letter) {
    const folder = await folderFor(j, true, stampIn);
    const old = draftOf(j);
    const auto = keepCityAuto(cityAuto, old.cityAuto);
    const keepLetter = typeof letter === 'string' ? letter.slice(0, 20000) : old.letter;
    const next = { savedAt: iso(), base: old.base, source: old.source || doc, doc, ...(auto ? { cityAuto: auto } : {}), ...(typeof keepLetter === 'string' ? { letter: keepLetter } : {}) };
    const data = { draft: pack(next), draftSavedAt: next.savedAt, ...touch() };
    await db.set(`tailor/${docId(folder)}`, data, { merge: true });
    M.tailor.set(folder, { ...M.tailor.get(folder), ...data });
    return { folder, draft: next };
  }
  const cleanDoc = (doc) => { try { return validateDoc(doc); } catch (e) { throw new CloudError(e.message); } };
  async function addVersion(folder, meta) {
    for (let tries = 0; tries < 5; tries++) {
      const v = Math.max(0, ...versionsIn(folder).map((x) => x.v)) + 1 + tries;
      const m = { ...meta, version: v };
      try {
        await db.create(`tailor/${docId(folder)}/versions/${v}`, { v: pack(m), n: v, savedAt: m.savedAt, by: device });
      } catch (e) { if (e.code === 'exists' || e.code === 'already-exists') continue; throw e; }
      const summary = { v, savedAt: m.savedAt, fileBase: m.fileBase, pages: m.pages ?? null };
      await db.set(`tailor/${docId(folder)}`, { versions: db.arrayUnion(summary), ...touch() }, { merge: true });
      const cur = M.tailor.get(folder);
      M.tailor.set(folder, { ...cur, versions: [...(cur.versions || []).filter((x) => x.v !== v), summary] });
      versionCache.set(`${folder}/${v}`, m);
      return m;
    }
    throw new CloudError('Could not save a new version number; try again.');
  }

  // ---------- hunt (in this browser) ----------
  function startHunt() {
    if (hunt?.running) return false;
    const cfg = search();
    const v = validateSearch(cfg);
    if (!v.ok) throw new CloudError('Fix the preferences first', { errors: v.errors });
    const companies = companiesDoc().companies.filter((c) => !c.disabled);
    if (!companies.length) throw new CloudError("The company list hasn't synced from Alex's PC yet.");
    const h = { running: true, events: [], listeners: new Set(), startedAt: Date.now() };
    hunt = h;
    const push = (e) => { e.t = Date.now() - h.startedAt; h.events.push(e); for (const l of h.listeners) l(e); };
    const boards = companies.filter((c) => ['greenhouse', 'lever', 'ashby'].includes(c.ats)).length;
    push({ type: 'start', boards, adzuna: false, usajobs: false, web: true });
    (async () => {
      // First ask Alex's PC for the full search (boards and Adzuna); if it doesn't answer, this device reads the boards.
      const viaDesktop = await askDesktop(push).catch(() => null);
      if (viaDesktop) return viaDesktop;
      const recent = headers().filter((r) => !r.dry).slice(0, RUNS_TO_SYNC);
      const earlierRuns = [];
      for (const r of recent) earlierRuns.push({ ...r, jobs: await jobsOf(r.stamp) });
      const d = now();
      let st = webStamp(d);
      for (let n = 2; M.runs.has(st); n++) st = `${webStamp(d)}-${n}`;
      const out = await runWebHunt({ cfg, companies, getJSON, earlierRuns, trackerRows: trackerRows(), pasted: pastedStore(), now: d, stamp: st, onProgress: (e) => { if (e.type === 'progress' && e.stage !== 'done') push(e); } });
      push({ type: 'progress', stage: 'report', message: 'Saving your list…' });
      await saveRun(out.header, out.jobs, 'web');
      return out.header;
    })().then((hd) => { h.result = hd; push({ type: 'finished', stamp: hd.stamp, kept: hd.kept, tiers: hd.tiers, applyToday: hd.applyToday || null, summary: hd.summary, secs: hd.secs, scoreModel: hd.scoreModel }); })
      .catch((e) => { h.error = String(e?.message || e); push({ type: 'failed', message: h.error }); })
      .finally(() => { h.running = false; });
    return true;
  }
  // ---------- full search on Alex's PC, asked for from any device ----------
  // hunts/{id}: { status: requested → running → done | failed | expired, requestedAt, progress, stamp }.
  // The desktop app's page (open and signed in) answers: it runs the full hunt, syncs the run up, marks it done.
  const waitFor = (test, ms) => new Promise((resolve) => {
    const t0 = Date.now();
    const tick = () => { const v = test(); if (v) return resolve(v); if (Date.now() - t0 >= ms) return resolve(null); setTimeout(tick, 400); };
    tick();
  });
  async function askDesktop(push) {
    if (!desktopAckMs) return null;
    const id = `${stampOf(now())}-${Math.random().toString(36).slice(2, 6)}`;
    await setHunt(id, { status: 'requested', requestedAt: iso() });
    push({ type: 'progress', stage: 'desktop', message: "Asking Alex's PC for the full search (company boards and Adzuna)…" });
    const doc = () => M.hunts.get(id);
    const answered = await waitFor(() => { const d = doc(); return d && d.status !== 'requested' ? d : null; }, desktopAckMs);
    if (!answered || !['running', 'done'].includes(answered.status)) {
      await setHunt(id, { status: 'expired' });
      push({ type: 'progress', stage: 'desktop', message: "Alex's PC didn't answer, so this device reads the company boards itself." });
      return null;
    }
    let last = '';
    const end = await waitFor(() => {
      const d = doc();
      const p = d?.progress;
      if (p && JSON.stringify(p) !== last) { last = JSON.stringify(p); push({ type: 'progress', stage: p.stage, message: p.message, ...(p.total ? { done: p.done, total: p.total } : {}), via: 'desktop' }); }
      return d && ['done', 'failed'].includes(d.status) ? d : null;
    }, desktopRunMs);
    if (!end || end.status !== 'done' || !end.stamp) {
      push({ type: 'progress', stage: 'desktop', message: `Alex's PC ${end?.status === 'failed' ? `stopped (${end.message || 'error'})` : "didn't finish in time"}, so this device reads the company boards itself.` });
      return null;
    }
    const arrived = await waitFor(() => (M.runs.has(end.stamp) ? M.runs.get(end.stamp) : null), 60000);
    if (!arrived) return null;
    return { ...unpack(arrived.v), via: 'desktop' };
  }
  async function setHunt(id, fields) {
    const data = { ...fields, ...touch() };
    await db.set(`hunts/${docId(id)}`, data, { merge: true });
    M.hunts.set(id, { ...(M.hunts.get(id) || {}), ...data });
  }
  // Requests the desktop should answer: asked for in the last 10 minutes, nobody on them yet.
  const openHuntRequests = () => [...M.hunts.entries()].filter(([, d]) => d.status === 'requested' && now().getTime() - Date.parse(d.requestedAt) < 10 * 60e3).map(([id]) => id);

  // The roles first, the header last: a run whose header exists is complete.
  async function saveRun(header, jobs, by = device) {
    const ops = jobs.map((j) => ({ path: `runs/${docId(header.stamp)}/jobs/${docId(j.id)}`, data: { v: pack(j), id: j.id, score: j.score, tier: j.tier } }));
    await db.batch(ops);
    const data = { v: pack(header), stamp: header.stamp, runAt: header.runAt, where: header.where || 'desktop', kept: header.kept ?? jobs.length, updatedAt: iso(), by };
    await db.set(`runs/${docId(header.stamp)}`, data);
    M.runs.set(header.stamp, data);
    runJobs.set(header.stamp, [...jobs].sort((a, b) => b.score - a.score));
  }
  function huntEvents(onEvent) {
    if (!hunt) { onEvent({ type: 'idle' }); return () => {}; }
    for (const e of hunt.events) onEvent(e);
    if (!hunt.running) return () => {};
    hunt.listeners.add(onEvent);
    return () => hunt?.listeners.delete(onEvent);
  }

  // ---------- routes (same shapes as app/server.mjs and app/resume-routes.mjs) ----------
  const deskOnly = (what) => () => { throw new CloudError(`${what} works in the job finder on Alex's PC.`); };
  const routes = {
    'GET /api/ping': () => ({ app: 'wonshil-job-finder', door: 'web' }),
    'GET /api/state': () => {
      const runs = headers();
      const last = runs.find((r) => !r.dry);
      const comps = companiesDoc().companies;
      return {
        last: last ? runRow(last) : null, runs: runs.length, boards: comps.filter((c) => !c.disabled && ['greenhouse', 'lever', 'ashby'].includes(c.ats)).length,
        paused: comps.filter((c) => c.disabled).length, proposed: 0, keys: {}, adzuna: false,
        hunting: !!hunt?.running, web: true, synced: { settings: M.settings.has('search'), companies: M.settings.has('companies'), resume: M.resume.has('main') },
      };
    },
    'GET /api/settings': () => { const s = search(); return { search: s, defaults: setting('defaults') || neutralDefaults, check: validateSearch(s), statuses: STATUSES }; },
    'POST /api/settings': async ({ body }) => {
      if (!body?.search) throw new CloudError('missing settings');
      const next = keepResumeFlags(body.search, search());
      const check = validateSearch(next);
      if (!check.ok) throw new CloudError('Some settings need fixing', { errors: check.errors, warnings: check.warnings });
      const data = { v: pack(next), hash: hashOf(next), ...touch() };
      await db.set('settings/search', data);
      M.settings.set('search', data);
      return { ok: true, backup: null, search: next, check };
    },
    'POST /api/settings/reset': async () => {
      const defaults = setting('defaults') || neutralDefaults;
      if (!defaults) throw new CloudError('No defaults yet');
      const next = keepResumeFlags({ ...defaults, _about: search()?._about }, search());
      const data = { v: pack(next), hash: hashOf(next), ...touch() };
      await db.set('settings/search', data);
      M.settings.set('search', data);
      return { ok: true, backup: null, search: next, check: validateSearch(next) };
    },
    'GET /api/companies': () => ({ companies: companiesDoc().companies, proposed: [], industries: search().industries, web: true }),
    'POST /api/companies/toggle': async ({ body }) => {
      const comp = structuredClone(companiesDoc());
      const c = comp.companies.find((x) => x.ats === body?.ats && x.slug === body?.slug);
      if (!c) throw new CloudError('no such board');
      if (body.enabled) { if (c.disabled) { c.reenabledFrom = c.disabled; delete c.disabled; } }
      else c.disabled = String(body.reason || `paused in the app on ${iso().slice(0, 10)}`).slice(0, 200);
      const data = { v: pack(comp), hash: hashOf(comp), ...touch() };
      await db.set('settings/companies', data);
      M.settings.set('companies', data);
      return { ok: true, company: c };
    },
    'POST /api/companies/probe': deskOnly('Looking up a new company board'),
    'POST /api/companies/add': deskOnly('Adding a company'),
    'POST /api/companies/accept': deskOnly('Accepting proposed boards'),
    'GET /api/keys': deskOnly('Keys'),
    'POST /api/keys': deskOnly('Keys'),
    'POST /api/quit': () => ({ ok: true }),

    'GET /api/runs': () => ({ runs: headers().map(runRow), latest: latestStamp() }),
    'GET /api/run': async ({ query }) => {
      const st = query.get('stamp') || latestStamp();
      if (!st) return { run: null, added: added() };
      const run = await loadRun(st);
      const { jobs: _, ...head } = run;
      return { run: { ...head, stamp: st, jobs: withStatus({ ...run, jobs: pastedJobs({ ...run, stamp: st }) }), latest: st === latestStamp() }, manual: search().manualSearches, added: added() };
    },
    'GET /api/job': async ({ query }) => {
      const { run, j } = await findJob(query.get('stamp'), query.get('id'));
      const job = withStatus({ ...run, jobs: [j] })[0];
      const packet = packetFor(j);
      const cfg = search();
      let auto = null;
      if ((!packet || packet.kind === 'short') && j.text && M.resume.has('main')) {
        const resume = fromDoc(mainDoc());
        auto = buildAutoPrep({ ...j }, { resume, ev: evidenceFrom(resume) }, cfg);
      }
      const folder = folderOfJob(j.id);
      return {
        job: { ...job, text: j.text || '' }, packet, auto, legacy: false, people: peopleLinks(j.company, M.resume.has('main') ? fromDoc(mainDoc()) : null),
        resume: { folder, versions: versionsIn(folder), draft: !!folder && !!M.tailor.get(folder)?.draft },
        highlight: cfg.skills.filter((s) => onTrack(s, j.family)).map((s) => ({ key: s.key, pattern: s.pattern, flags: s.caseSensitive ? 'g' : 'gi', has: s.has })),
        settings: jobSettings(cfg),
      };
    },
    'POST /api/tracker': async ({ body }) => {
      const { j } = await findJob(body?.stamp, body?.id);
      const status = body.status == null ? null : String(body.status);
      if (status != null && !STATUSES.includes(status)) throw new CloudError(`status must be one of ${STATUSES.join(', ')}`);
      if (body.notes != null && String(body.notes).length > 4000) throw new CloudError('notes must be text under 4,000 characters');
      const row = setTracker(j, { status, notes: body.notes == null ? null : String(body.notes).replace(/\r\n?/g, '\n') });
      await db.set(`tracker/${docId(j.id)}`, row);
      return { ok: true, id: j.id, status: row.status, notes: row.notes };
    },
    'POST /api/prep/queue': async ({ body }) => {
      const { run, j } = await findJob(body?.stamp, body?.id);
      if (!j.text) throw new CloudError('this run did not save the posting text; run Find my jobs again first');
      const open = () => [...M.queue.values()].filter((q) => !q.done).length;
      if (M.queue.get(j.id) && !M.queue.get(j.id).done) return { ok: true, already: true, count: open() };
      const resume = fromDoc(mainDoc());
      const like = { ...j, payText: j.pay, applyUrl: j.apply, score: { total: j.score }, a: { loc: j.loc, years: j.years, skills: { matched: j.matched, gaps: j.gaps }, tags: j.tags }, firstSeen: j.firstSeen || run.runAt };
      const entry = { ...queueEntry(like, evidenceFrom(resume), search()), run: run.stamp, queuedAt: iso(), done: false };
      const data = { v: pack(entry), id: j.id, done: false, queuedAt: entry.queuedAt, ...touch() };
      await db.set(`queue/${docId(j.id)}`, data);
      M.queue.set(j.id, data);
      return { ok: true, count: open() };
    },
    // "Paste the posting": the full text of a snippet role, kept by role and scored at once.
    'POST /api/paste': async ({ body }) => {
      if (body?.stamp === 'manual') throw new CloudError('a role you added takes its posting text in the add form');
      const { run, raw } = await findJob(body?.stamp, body?.id);
      const snippet = raw.evidence ? raw.evidence === 'snippet' : !!raw.snippet;
      if (!snippet && raw.textFrom !== 'pasted') throw new CloudError('this role already has the full posting');
      const errors = validatePaste(body.text, snippet ? raw.text : '');
      if (errors.length) throw new CloudError('The pasted text needs fixing', { errors });
      const entry = pasteEntry(raw, body.text, { now: now(), from: device });
      const data = { v: pack(entry), id: entry.id, hash: hashOf(entry), pastedAt: entry.pastedAt, ...touch() };
      await db.set(`postings/${docId(entry.id)}`, data);
      M.postings.set(entry.id, data);
      const j = withPastedText([raw], pastedStore(), search(), { runAt: run.runAt, payByClass: run.payByClass })[0];
      return { ok: true, job: withStatus({ ...run, jobs: [j] })[0] };
    },
    'GET /api/grow': () => ({ grow: growDoc(), settings: growSettings(search() || {}) }),
    'POST /api/grow': async ({ body }) => {
      const check = validateGrow(body?.grow);
      if (!check.ok) throw new CloudError('Some progress needs fixing', { errors: check.errors });
      const grow = { ...check.value, updatedAt: iso() };
      const data = { v: pack(grow), hash: hashOf(grow), updatedAt: grow.updatedAt, by: device };
      await db.set('settings/grow', data);
      M.settings.set('grow', data);
      return { ok: true, grow };
    },
    'POST /api/hunt': () => ({ ok: true, started: startHunt(), running: true }),
    // Responses hub: her roles to match replies against (latest run, roles she added, tracker), and the ids she marked done.
    'GET /api/inbox/roles': async () => {
      const status = trackerIndex(trackerRows());
      const st = latestStamp();
      const runRoles = st ? (await jobsOf(st)).map((j) => ({ id: j.id, company: j.company, title: j.title, stamp: st })) : [];
      const added = manualRoles().map((j) => ({ id: j.id, company: j.company, title: j.title, stamp: 'manual', manual: true }));
      const have = new Set([...runRoles, ...added].map((r) => r.id));
      const others = trackerRows().filter((r) => !have.has(r.job_id)).map((r) => ({ id: r.job_id, company: r.company, title: r.title, stamp: null }));
      const roles = [...added, ...runRoles, ...others].map((r) => ({ ...r, status: status({ id: r.id, key: jobKey(r) }) || 'new' }));
      return { roles, done: M.inbox.get('done')?.ids || [] };
    },
    'POST /api/inbox/done': async ({ body }) => {
      const id = String(body?.id || '');
      if (!/^[\w-]{6,40}$/.test(id)) throw new CloudError('bad message id');
      const ids = new Set(M.inbox.get('done')?.ids || []);
      if (body.done === false) ids.delete(id); else ids.add(id);
      const data = { ids: [...ids].slice(-2000), ...touch() };
      await db.set('inbox/done', data);
      M.inbox.set('done', data);
      return { ok: true, done: body.done !== false };
    },
    // A role she found elsewhere. A Greenhouse, Lever or Ashby job link (and only those) is read through the board's JSON.
    'POST /api/manual/add': async ({ body }) => {
      const errors = checkInput(body);
      if (errors.length) throw new CloudError('Some fields need fixing', { errors });
      let posting = null;
      if (!String(body.text || '').trim() && body.link && getJSON) { try { posting = await fetchBoardPosting(body.link, getJSON, body.company); } catch { posting = null; } }
      const role = manualRole(body, search(), { now: now(), posting });
      const data = { v: pack(role), id: role.id, updatedAt: role.updatedAt, by: device };
      await db.set(`manual/${docId(role.id)}`, data);
      M.manual.set(role.id, data);
      const row = setTracker(role, { status: 'interested', notes: null });
      await db.set(`tracker/${docId(role.id)}`, row);
      return { ok: true, role, fromBoard: !!posting };
    },

    // ---------- tailor ----------
    'GET /api/tailor': ({ query }) => payload(query.get('stamp'), query.get('id')),
    'POST /api/tailor/save': async ({ body }) => {
      const { j } = await findJob(body?.stamp, body?.id);
      const doc = cleanDoc(body.doc);
      const { draft } = await saveDraft(j, doc, body.stamp, body.cityAuto, body.letter);
      return { ok: true, savedAt: draft.savedAt, facts: factsCheck(doc, sourceTextOf(draft), search().skills) };
    },
    'POST /api/tailor/base': async ({ body }) => {
      const { j } = await findJob(body?.stamp, body?.id);
      const { doc, base } = await baseDoc(String(body.ref || 'main'));
      const folder = await folderFor(j, true, body.stamp);
      const cur = M.tailor.get(folder)?.draft;
      if (cur) await db.set(`tailor/${docId(folder)}/old/${stampOf(now())}`, { draft: cur, by: device });
      const next = { savedAt: iso(), base, source: doc, doc };
      const data = { draft: pack(next), draftSavedAt: next.savedAt, ...touch() };
      await db.set(`tailor/${docId(folder)}`, data, { merge: true });
      M.tailor.set(folder, { ...M.tailor.get(folder), ...data });
      return payload(body.stamp, body.id);
    },
    // The cover letter (Dec 15, 2026): saved with the job's draft. On the web the file is made in the browser from
    // the text; numbered letter versions are kept on the desktop only.
    'POST /api/tailor/letter': async ({ body }) => {
      const { j } = await findJob(body?.stamp, body?.id);
      if (typeof body.letter !== 'string') throw new CloudError('letter must be text');
      const cur = draftOf(j);
      const { draft } = await saveDraft(j, body.doc ? cleanDoc(body.doc) : cur.doc, body.stamp, body.cityAuto ?? cur.cityAuto, body.letter);
      return { ok: true, savedAt: draft.savedAt, flags: letterCheck(body.letter, sourceTextOf(draft), search().skills, `${j.company} ${j.title}`) };
    },
    'POST /api/tailor/letter/export': async ({ body }) => {
      const { j } = await findJob(body?.stamp, body?.id);
      const format = String(body.format || 'pdf');
      if (!FORMATS.includes(format)) throw new CloudError('format must be pdf, docx or txt');
      if (typeof body.letter !== 'string' || !body.letter.trim()) throw new CloudError('The letter is empty.');
      const doc = cleanDoc(body.doc);
      await saveDraft(j, doc, body.stamp, body.cityAuto, body.letter);
      const r = fromDoc(doc);
      const name = safeFileName(body.name || letterFileBase(r.name, j.company), format);
      return { ok: true, version: null, downloadName: name, letter: body.letter, doc, versions: [], text: format === 'txt' ? renderLetterText(r, body.letter) : undefined };
    },
    'POST /api/tailor/preview': ({ body }) => ({ html: renderHTML(fromDoc(cleanDoc(body?.doc)), { screen: true }) }),
    // Saves a version (the same words again reuse the last number). The file itself is made in the browser.
    'POST /api/tailor/export': async ({ body }) => {
      const { j } = await findJob(body?.stamp, body?.id);
      const format = String(body.format || 'pdf');
      if (!FORMATS.includes(format)) throw new CloudError('format must be pdf, docx or txt');
      const doc = cleanDoc(body.doc);
      const { folder, draft } = await saveDraft(j, doc, body.stamp, body.cityAuto, body.letter);
      const list = versionsIn(folder);
      const last = list[0] ? await versionMeta(folder, list[0].v) : null;
      const reuse = last && JSON.stringify(last.doc) === JSON.stringify(doc);
      const name = safeFileName(body.name || fileBase(doc.name, j.company, j.title), format);
      const meta = reuse ? last : await addVersion(folder, { savedAt: iso(), jobId: j.id, company: j.company, title: j.title, base: draft.base, fileBase: name.replace(/\.\w+$/, ''), pages: body.pages ?? null, doc });
      return {
        ok: true, version: meta.version, reused: !!reuse, pages: meta.pages ?? null, downloadName: name, file: `${folder}/v${meta.version}.${format}`,
        text: format === 'txt' ? renderText(fromDoc(doc)) : undefined, versions: versionsIn(folder), doc,
      };
    },
    'GET /api/resumes': () => {
      const main = M.resume.has('main') ? mainDoc() : { name: '', role: '' };
      const t = tailorDocs();
      return {
        main: { name: main.name, role: main.role, files: { pdf: M.resume.has('main'), docx: M.resume.has('main') }, updatedAt: M.resume.get('main')?.updatedAt || null },
        uploads: [...M.uploads.entries()].map(([id, u]) => { const m = unpack(u.v, {}); return { file: id, label: m.label, from: m.from, uploadedAt: m.uploadedAt, kind: m.kind, notes: m.notes || [] }; })
          .sort((a, b) => String(b.uploadedAt).localeCompare(String(a.uploadedAt))),
        tailored: t.filter((x) => (x.versions || []).length).map((x) => ({ folder: x.folder, id: x.jobId, company: x.job.company, title: x.job.title, versions: versionsIn(x.folder) })),
        drafts: t.filter((x) => x.draft).map((x) => ({ id: x.jobId, folder: x.folder, ...x.job, savedAt: x.draft.savedAt })),
      };
    },
    'POST /api/resume/upload': async ({ body }) => {
      const pasted = typeof body?.text === 'string';
      const fileName = pasted ? 'pasted.txt' : String(body?.fileName || '');
      const bytes = pasted ? new TextEncoder().encode(body.text) : Uint8Array.from(atob(String(body?.data || '')), (c) => c.charCodeAt(0));
      let res;
      try { res = await importResumeAsync(fileName, bytes); } catch (e) { throw new CloudError(e.message); }
      const label = String(body?.label || (pasted ? 'Pasted text' : fileName)).replace(/[\r\n]+/g, ' ').trim().slice(0, 80) || 'Resume';
      const safe = (fileName.replace(/[^\w.-]+/g, '-').replace(/^[-.]+/, '') || 'resume.txt').slice(0, 80);
      const id = `${stampOf(now())}-${safe.replace(/\.\w+$/, '')}.app.json`;
      const meta = { label, from: fileName, uploadedAt: iso(), kind: res.kind, notes: res.notes, doc: res.doc };
      const data = { v: pack(meta), label, uploadedAt: meta.uploadedAt, by: device };
      await db.set(`uploads/${docId(id)}`, data);
      M.uploads.set(id, data);
      return { ok: true, upload: { file: id, ref: `upload:${id}`, label, notes: res.notes, kind: res.kind, counts: { roles: res.doc.experience.length, bullets: res.doc.experience.reduce((t, x) => t + x.bullets.length, 0), skills: res.doc.skills.length } } };
    },
  };

  function setTracker(j, { status, notes }) {
    const cur = M.tracker.get(j.id);
    const row = cur ? { ...cur } : { ...trackerRow({ job_id: j.id, company: j.company, title: j.title, status: 'new', notes: '', first_seen: String(j.firstSeen || iso()).slice(0, 10), tier: j.tier || '', score: j.score ?? '', pay: j.pay || '', location: j.locText || '', url: j.url || '' }) };
    if (status != null) row.status = status;
    if (notes != null) row.notes = notes;
    Object.assign(row, touch());
    M.tracker.set(j.id, row);
    return row;
  }

  async function call(path, body) {
    const [p, q = ''] = String(path).split('?');
    const route = routes[`${body ? 'POST' : 'GET'} ${p}`];
    if (!route) throw new CloudError('not found');
    return route({ body, query: new URLSearchParams(q) });
  }

  // ---------- desktop sync (the desktop page runs this; local = GET /api/sync/export) ----------
  function remoteView() {
    const s = (k) => { const d = M.settings.get(k); return d ? { hash: d.hash, updatedAt: d.updatedAt } : null; };
    return {
      settings: { search: s('search'), companies: s('companies'), defaults: s('defaults'), grow: s('grow') },
      runs: new Set(M.runs.keys()),
      tracker: new Map([...M.tracker].map(([id, r]) => [id, r])),
      resumeHash: M.resume.get('main')?.hash || null,
      packets: new Map([...M.packets].map(([id, p]) => [id, p.hash])),
      tailor: new Map(tailorDocs().map((t) => [t.folder, { draftHash: draftHashOf(t.draft), draftSavedAt: t.draftSavedAt || t.draft?.savedAt || null, versions: (t.versions || []).map((v) => v.v) }])),
      uploads: new Set(M.uploads.keys()),
      queue: new Map([...M.queue].map(([id, q]) => [id, { done: !!q.done }])),
      manual: new Map([...M.manual].map(([id, d]) => [id, { hash: hashOf(unpack(d.v)), updatedAt: d.updatedAt }])),
      postings: new Map([...M.postings].map(([id, d]) => [id, { hash: d.hash || hashOf(unpack(d.v)), pastedAt: d.pastedAt }])),
    };
  }
  // Push what the desktop has that the cloud lacks or has older; return what the desktop should write locally.
  async function syncDesktop(local) {
    const plan = planSync(local, remoteView(), { now: iso() });
    for (const p of plan.push) {
      if (p.kind === 'settings') { const data = { v: pack(p.value), hash: p.hash, updatedAt: p.updatedAt, by: 'desktop' }; await db.set(`settings/${p.key}`, data); M.settings.set(p.key, data); }
      else if (p.kind === 'run') await saveRun(p.header, p.jobs, 'desktop');
      else if (p.kind === 'tracker') { const data = { ...p.row, updatedAt: p.updatedAt, by: 'desktop' }; await db.set(`tracker/${docId(p.row.job_id)}`, data); M.tracker.set(p.row.job_id, data); }
      else if (p.kind === 'resume') { const data = { v: pack(p.doc), hash: p.hash, updatedAt: iso(), by: 'desktop' }; await db.set('resume/main', data); M.resume.set('main', data); }
      else if (p.kind === 'packet') { const data = { id: p.id, path: p.path, md: p.md, kind: p.type || 'claude', hash: p.hash, updatedAt: iso() }; await db.set(`packets/${docId(p.id)}`, data); M.packets.set(p.id, data); }
      else if (p.kind === 'folder') {
        const data = { jobId: p.job.id, stamp: p.job.stamp || '', job: pack(p.job), draft: p.draft ? pack(p.draft) : null, draftSavedAt: p.draft?.savedAt || null, versions: [], updatedAt: iso(), by: 'desktop' };
        await db.set(`tailor/${docId(p.folder)}`, data); M.tailor.set(p.folder, data);
      } else if (p.kind === 'draft') {
        const data = { draft: pack(p.draft), draftSavedAt: p.draft.savedAt, updatedAt: iso(), by: 'desktop' };
        await db.set(`tailor/${docId(p.folder)}`, data, { merge: true }); M.tailor.set(p.folder, { ...M.tailor.get(p.folder), ...data });
      } else if (p.kind === 'version') {
        try { await db.create(`tailor/${docId(p.folder)}/versions/${p.v}`, { v: pack({ ...p.meta, version: p.v }), n: p.v, savedAt: p.meta.savedAt, by: 'desktop' }); }
        catch (e) { if (!(e.code === 'exists' || e.code === 'already-exists')) throw e; }
        const summary = { v: p.v, savedAt: p.meta.savedAt, fileBase: p.meta.fileBase, pages: p.meta.pages ?? null };
        await db.set(`tailor/${docId(p.folder)}`, { versions: db.arrayUnion(summary), updatedAt: iso(), by: 'desktop' }, { merge: true });
        const cur = M.tailor.get(p.folder) || {};
        M.tailor.set(p.folder, { ...cur, versions: [...(cur.versions || []).filter((x) => x.v !== p.v), summary] });
      } else if (p.kind === 'upload') { const data = { v: pack(p.meta), label: p.meta.label, uploadedAt: p.meta.uploadedAt, by: 'desktop' }; await db.set(`uploads/${docId(p.id)}`, data); M.uploads.set(p.id, data); }
      else if (p.kind === 'manual') { const data = { v: pack(p.role), id: p.role.id, updatedAt: p.role.updatedAt || iso(), by: 'desktop' }; await db.set(`manual/${docId(p.role.id)}`, data); M.manual.set(p.role.id, data); }
      else if (p.kind === 'posting') { const data = { v: pack(p.entry), id: p.entry.id, hash: hashOf(p.entry), pastedAt: p.entry.pastedAt, updatedAt: iso(), by: 'desktop' }; await db.set(`postings/${docId(p.entry.id)}`, data); M.postings.set(p.entry.id, data); }
      else if (p.kind === 'queue') { const data = { v: pack(p.entry), id: p.entry.id, done: !!p.entry.done, queuedAt: p.entry.queuedAt || iso(), updatedAt: iso(), by: 'desktop' }; await db.set(`queue/${docId(p.entry.id)}`, data); M.queue.set(p.entry.id, data); }
    }
    // What the desktop writes locally, with the contents filled in.
    const out = { tracker: plan.pull.tracker, settings: {}, drafts: [], versions: [], uploads: [], queue: [], manual: [], postings: [] };
    for (const m of plan.pull.manual) { const d = M.manual.get(m.id); if (d) out.manual.push(unpack(d.v)); }
    for (const x of plan.pull.postings || []) { const d = M.postings.get(x.id); if (d) out.postings.push(unpack(d.v)); }
    for (const key of Object.keys(plan.pull.settings)) { const d = M.settings.get(key); if (d) out.settings[key] = { value: unpack(d.v), updatedAt: d.updatedAt }; }
    for (const d of plan.pull.drafts) { const t = tailorDocs().find((x) => x.folder === d.folder); if (t) out.drafts.push({ folder: d.folder, job: t.job, draft: t.draft, created: !!d.created }); }
    for (const v of plan.pull.versions) out.versions.push({ folder: v.folder, v: v.v, meta: await versionMeta(v.folder, v.v) });
    for (const u of plan.pull.uploads) out.uploads.push({ id: u.id, meta: unpack(M.uploads.get(u.id)?.v) });
    for (const q of plan.pull.queue) { const r = M.queue.get(q.id); if (r) out.queue.push({ ...unpack(r.v), done: !!r.done }); }
    return { plan: { counts: plan.counts, pulls: plan.pulls }, pull: out };
  }

  return {
    M, start, stop, call, routes, huntEvents, startHunt, syncDesktop, saveRun, remoteView, setHunt, openHuntRequests,
    versionMeta, mainDoc, search, latestStamp, headers, loaded: () => loaded.size === COLLECTIONS.length,
  };
}
