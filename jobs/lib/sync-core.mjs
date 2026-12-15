// Cloud sync rules (no node: imports): how her data is laid out in Firestore under spaces/wonshil/, and what
// the desktop app pushes and pulls. Last write wins per document, by updatedAt. Runs, packets and the main
// resume flow from the desktop up; tracker rows, settings, drafts, versions, uploads and queue go both ways.
//
//   settings/search, settings/companies, settings/defaults   { v: JSON, hash, updatedAt, by }
//   settings/grow                                             her skill-tree progress (data/grow.json on the desktop), same shape
//   runs/{stamp}                                              { v: JSON header, stamp, runAt, where, kept, updatedAt, by }
//   runs/{stamp}/jobs/{jobId}                                 { v: JSON role (posting text included), id, score, tier }
//   tracker/{jobId}                                           the tracker.csv row + updatedAt, by
//   resume/main                                               { v: JSON doc, hash, updatedAt, by }
//   tailor/{folder}                                           { jobId, stamp, job: JSON, draft: JSON|null, draftSavedAt, versions: [{v, savedAt, fileBase, pages}], updatedAt, by }
//   tailor/{folder}/versions/{n}                              { v: JSON meta (doc included), n, savedAt, by }
//   uploads/{id}                                              { v: JSON meta (doc included), label, uploadedAt, by }
//   packets/{jobId}                                           { id, path, md, kind, hash, updatedAt }
//   queue/{jobId}                                             { v: JSON entry, id, done, queuedAt, updatedAt, by }
//   manual/{id}                                               { v: JSON role she added by hand, id, updatedAt, by }
//   postings/{id}                                             { v: JSON full posting she pasted for a snippet role, id, hash, pastedAt, updatedAt, by }
// JSON strings keep nested lists (Firestore can't store arrays of arrays) and keep docs exactly as the app wrote them.

export const SPACE = 'spaces/wonshil';
export const RUNS_TO_SYNC = 3;

// FNV-1a over the JSON text: a short content fingerprint (not security), the same in Node and browsers.
// A tailor draft's hash: its resume doc, plus the cover letter once it has one (Dec 15, 2026), so a letter-only edit
// syncs while drafts without a letter keep the hash they had.
export const draftHashOf = (d) => (d ? hashOf(d.letter ? { doc: d.doc, letter: d.letter } : d.doc) : null);
export function hashOf(value) {
  const s = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(36) + h2.toString(36);
}

// Firestore ids can't hold "/" or be "." / ".." / "__x__"; job ids like "gh:edo:123" pass through as they are.
export const docId = (s) => {
  const t = String(s).replace(/%/g, '%25').replace(/\//g, '%2F');
  if (t === '.' || t === '..') return t.replace(/\./g, '%2E');
  return /^__.*__$/.test(t) ? `%5F${t.slice(1)}` : t;
};
export const fromDocId = (s) => String(s).replace(/%2F/g, '/').replace(/%2E/g, '.').replace(/%5F/g, '_').replace(/%25/g, '%');

export const pack = (value) => JSON.stringify(value);
export const unpack = (s, fallback = null) => { try { return s == null ? fallback : JSON.parse(s); } catch { return fallback; } };

// 1 when a is later than b, -1 when earlier, 0 when equal or unknown. Missing times count as oldest.
export function newer(a, b) {
  const x = Date.parse(a || '') || 0, y = Date.parse(b || '') || 0;
  return x > y ? 1 : x < y ? -1 : 0;
}

export const TRACKER_FIELDS = ['job_id', 'company', 'title', 'status', 'notes', 'first_seen', 'tier', 'score', 'pay', 'location', 'url'];
export const trackerSame = (a, b) => String(a?.status || 'new') === String(b?.status || 'new') && String(a?.notes || '') === String(b?.notes || '');
export const trackerRow = (r) => Object.fromEntries(TRACKER_FIELDS.map((k) => [k, r?.[k] == null ? '' : String(r[k])]));

// Plan one desktop sync.
// local: what the desktop has (GET /api/sync/export):
//   { settings: { search, companies, defaults } each { value, updatedAt },
//     runs: [{ header, jobs }], tracker: [row + updatedAt], resumeMain: doc,
//     packets: [{ id, path, md, kind }], tailor: [{ folder, job, draft, versions: [{ v, meta }] }],
//     uploads: [{ id, meta }], queue: [entry] }
// remote: the cloud mirror:
//   { settings: { search, companies, defaults } each { hash, updatedAt } | null, runs: Set of stamps,
//     tracker: Map id -> row + updatedAt, resumeHash, packets: Map id -> hash,
//     tailor: Map folder -> { draftHash, draftSavedAt, versions: [v numbers] }, uploads: Set of ids,
//     queue: Map id -> { done } }
// -> { push: [{ kind, ... }], pull: { tracker, settings, drafts, versions, uploads, queue }, counts }
export function planSync(local, remote, { now = new Date().toISOString() } = {}) {
  const push = [];
  const pull = { tracker: [], settings: {}, drafts: [], versions: [], uploads: [], queue: [], manual: [], postings: [] };

  for (const key of ['search', 'companies', 'grow']) {
    const l = local.settings?.[key], r = remote.settings?.[key];
    if (!l?.value) { if (r) pull.settings[key] = true; continue; }
    const h = hashOf(l.value);
    if (!r) push.push({ kind: 'settings', key, value: l.value, hash: h, updatedAt: l.updatedAt || now });
    else if (r.hash !== h) {
      if (newer(l.updatedAt, r.updatedAt) > 0) push.push({ kind: 'settings', key, value: l.value, hash: h, updatedAt: l.updatedAt });
      else pull.settings[key] = true;
    }
  }
  const d = local.settings?.defaults;
  if (d?.value && remote.settings?.defaults?.hash !== hashOf(d.value)) push.push({ kind: 'settings', key: 'defaults', value: d.value, hash: hashOf(d.value), updatedAt: d.updatedAt || now });

  for (const run of local.runs || []) if (!remote.runs.has(run.header.stamp)) push.push({ kind: 'run', header: run.header, jobs: run.jobs });

  const localIds = new Set();
  for (const row of local.tracker || []) {
    localIds.add(row.job_id);
    const r = remote.tracker.get(row.job_id);
    if (!r) push.push({ kind: 'tracker', row: trackerRow(row), updatedAt: row.updatedAt || now });
    else if (!trackerSame(row, r)) {
      if (row.updatedAt && newer(row.updatedAt, r.updatedAt) > 0) push.push({ kind: 'tracker', row: trackerRow(row), updatedAt: row.updatedAt });
      else pull.tracker.push({ ...trackerRow(r), updatedAt: r.updatedAt || now });
    }
  }
  for (const [id, r] of remote.tracker) if (!localIds.has(id)) pull.tracker.push({ ...trackerRow(r), updatedAt: r.updatedAt || now });

  if (local.resumeMain && remote.resumeHash !== hashOf(local.resumeMain)) push.push({ kind: 'resume', doc: local.resumeMain, hash: hashOf(local.resumeMain) });

  for (const p of local.packets || []) {
    const h = hashOf(p.md);
    if (remote.packets.get(p.id) !== h) push.push({ kind: 'packet', id: p.id, path: p.path, md: p.md, type: p.kind || 'claude', hash: h });
  }

  const localFolders = new Set();
  for (const t of local.tailor || []) {
    localFolders.add(t.folder);
    const r = remote.tailor.get(t.folder);
    const dh = draftHashOf(t.draft);
    if (!r) push.push({ kind: 'folder', folder: t.folder, job: t.job, draft: t.draft });
    else if (t.draft && r.draftHash !== dh) {
      if (newer(t.draft.savedAt, r.draftSavedAt) > 0) push.push({ kind: 'draft', folder: t.folder, draft: t.draft });
      else pull.drafts.push({ folder: t.folder });
    } else if (!t.draft && r.draftHash) pull.drafts.push({ folder: t.folder });
    const have = new Set((r?.versions || []).map(Number));
    for (const v of t.versions || []) if (!have.has(Number(v.v))) push.push({ kind: 'version', folder: t.folder, v: Number(v.v), meta: v.meta });
    const mine = new Set((t.versions || []).map((v) => Number(v.v)));
    for (const n of have) if (!mine.has(n)) pull.versions.push({ folder: t.folder, v: n });
  }
  for (const [folder, r] of remote.tailor) {
    if (localFolders.has(folder)) continue;
    pull.drafts.push({ folder, created: true });
    for (const n of r.versions || []) pull.versions.push({ folder, v: Number(n) });
  }

  const localUploads = new Set((local.uploads || []).map((u) => u.id));
  for (const u of local.uploads || []) if (!remote.uploads.has(u.id)) push.push({ kind: 'upload', id: u.id, meta: u.meta });
  for (const id of remote.uploads) if (!localUploads.has(id)) pull.uploads.push({ id });

  const localQueue = new Map((local.queue || []).map((q) => [q.id, q]));
  for (const q of local.queue || []) {
    const r = remote.queue.get(q.id);
    if (!r || (q.done && !r.done)) push.push({ kind: 'queue', entry: q });
    else if (r.done && !q.done) pull.queue.push({ id: q.id, done: true });
  }
  for (const [id] of remote.queue) if (!localQueue.has(id)) pull.queue.push({ id });

  // roles she added by hand: both ways, the later edit wins
  const localManual = new Set();
  for (const m of local.manual || []) {
    localManual.add(m.id);
    const r = remote.manual?.get(m.id), h = hashOf(m);
    if (!r) push.push({ kind: 'manual', role: m });
    else if (r.hash !== h) { if (newer(m.updatedAt, r.updatedAt) > 0) push.push({ kind: 'manual', role: m }); else pull.manual.push({ id: m.id }); }
  }
  for (const [id] of remote.manual || []) if (!localManual.has(id)) pull.manual.push({ id });

  // full postings she pasted for snippet roles: both ways, the later paste wins
  const localPosted = new Set();
  for (const e of local.postings || []) {
    localPosted.add(e.id);
    const r = remote.postings?.get(e.id), h = hashOf(e);
    if (!r) push.push({ kind: 'posting', entry: e });
    else if (r.hash !== h) { if (newer(e.pastedAt, r.pastedAt) > 0) push.push({ kind: 'posting', entry: e }); else pull.postings.push({ id: e.id }); }
  }
  for (const [id] of remote.postings || []) if (!localPosted.has(id)) pull.postings.push({ id });

  const counts = push.reduce((m, p) => ((m[p.kind] = (m[p.kind] || 0) + 1), m), {});
  const pulls = Object.values(pull).reduce((t, x) => t + (Array.isArray(x) ? x.length : Object.keys(x).length), 0);
  return { push, pull, counts, pulls };
}
