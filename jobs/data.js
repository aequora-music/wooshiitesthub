// The data layer: every read and write the screens make goes through DATA.api (app.js and tailor.js call it).
// Two doors, one app:
//   desktop (app.cmd on Alex's PC): the local server's /api, which runs the full hunt (Adzuna included), makes
//     Chrome PDFs and keeps the files. Signed in to Firebase, this page also syncs those files with the cloud.
//   web (GitHub Pages and the installed app): Firestore plus the engine running in this browser (lib/cloud-api.mjs).
// Firebase (Google sign-in, Firestore) is the only service her data goes to. No keys are read here.
import { firebaseConfig, webAuthDomain } from './firebase-config.js';
import { makeCloud } from './lib/cloud-api.mjs';
import { makeGetJSON, pool } from './lib/http.mjs';
import { inboxQuery, fromGmail, sortInbox } from './lib/inbox-core.mjs';
import { fromDoc, renderHTML, renderText, buildDocx, renderLetterHTML, buildLetterDocx } from './lib/resume-core.mjs';
import * as SKILLTREE from './lib/skilltree-core.mjs';
window.SKILLTREE = SKILLTREE; // the Grow tab and the My jobs gap filter run the same model as the server

const FB = 'https://www.gstatic.com/firebasejs/13.4.0';
const DOCX = 'vendor/docx-9.16.2.iife.js';
const DOOR = document.querySelector('meta[name="door"]')?.content === 'web' ? 'web' : 'desktop';
const $ = (s, el = document) => el.querySelector(s);
const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const note = (msg, bad) => (window.toast ? window.toast(msg, bad) : console.log(msg));
const device = DOOR === 'desktop' ? 'desktop' : (localStorage.getItem('jf-device') || (() => { const d = `web-${Math.random().toString(36).slice(2, 8)}`; localStorage.setItem('jf-device', d); return d; })());

const me = { first: '', email: '', photo: '' };
let fb = null;      // Firebase modules and handles
let cloud = null;   // lib/cloud-api.mjs once signed in
let user = null;
let readyResolve;
const ready = new Promise((r) => { readyResolve = r; });
const state = { cloud: firebaseConfig ? 'signed-out' : 'not-set-up', sync: '', lastSync: null };

// ---------- the API the screens call ----------
async function localApi(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { data: j });
  return j;
}
const MUTATING = /^\/api\/(tracker|settings|companies\/(toggle|add|accept)|prep\/queue|tailor\/(save|base|export)|resume\/upload|manual\/add|grow|paste)/;
async function api(path, body) {
  if (DOOR === 'desktop') {
    const out = await localApi(path, body);
    if (cloud && body && MUTATING.test(path)) scheduleSync(800);
    return out;
  }
  if (!cloud) throw new Error('Not signed in.');
  try { return await cloud.call(path, body); }
  catch (e) { throw Object.assign(new Error(e.message), { data: e.data || e.extra || {} }); }
}

// Hunt progress: the server's event stream on the desktop, the in-browser hunt on the web.
function huntEvents(onEvent) {
  if (DOOR === 'web') return cloud ? cloud.huntEvents(onEvent) : () => {};
  const es = new EventSource('/api/hunt/events');
  es.onmessage = (m) => { const e = JSON.parse(m.data); onEvent(e); if (e.type === 'finished') scheduleSync(500); };
  es.onerror = () => es.close();
  return () => es.close();
}

// ---------- files: PDF (print of her template), Word (docx package), text ----------
function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
let docxLib = null;
function loadDocx() {
  if (window.docx) return Promise.resolve(window.docx);
  return (docxLib ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = DOCX; s.onload = () => res(window.docx); s.onerror = () => { docxLib = null; rej(new Error("The Word maker didn't load. Check the connection and try again.")); };
    document.head.append(s);
  }));
}
// Her exact template, printed by the browser: "Save as PDF" in the print dialog makes the file.
function printPage(html, name) {
  const title = String(name).replace(/\.pdf$/i, '');
  const page = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escH(title)}</title>`);
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch) {
    const w = window.open('', '_blank');
    if (w) { w.document.open(); w.document.write(page.replace('</body>', '<script>setTimeout(function(){print()},400)<\/script></body>')); w.document.close(); return; }
  }
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:8.5in;height:11in;border:0;opacity:0;pointer-events:none';
  document.body.append(f);
  const was = document.title;
  f.onload = () => { document.title = title; f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => { document.title = was; f.remove(); }, 1000); };
  f.srcdoc = page;
}
async function makeFile(format, doc, name) {
  const r = fromDoc(doc);
  if (format === 'pdf') return printPage(renderHTML(r), name);
  if (format === 'docx') { const docx = await loadDocx(); return saveBlob(await docx.Packer.toBlob(buildDocx(docx, r)), name); }
  return saveBlob(new Blob([renderText(r)], { type: 'text/plain;charset=utf-8' }), name);
}
// After "Download" in the tailor: the desktop serves the file it made; the web makes it here.
async function deliver(r, format) {
  if (DOOR === 'desktop') {
    const a = document.createElement('a');
    a.href = r.url; a.download = r.downloadName; document.body.append(a); a.click(); a.remove();
    return;
  }
  await makeFile(format, r.doc, r.downloadName);
  if (format === 'pdf') note('In the print window, choose "Save as PDF". The file name is ready.');
}
// The cover letter's file (Dec 15, 2026): the desktop serves the file it made; the web makes it here.
async function deliverLetter(r, format) {
  if (DOOR === 'desktop') {
    const a = document.createElement('a');
    a.href = r.url; a.download = r.downloadName; document.body.append(a); a.click(); a.remove();
    return;
  }
  const head = fromDoc(r.doc);
  if (format === 'pdf') { printPage(renderLetterHTML(head, r.letter), r.downloadName); note('In the print window, choose "Save as PDF". The file name is ready.'); return; }
  const docx = await loadDocx();
  saveBlob(await docx.Packer.toBlob(buildLetterDocx(docx, head, r.letter)), r.downloadName);
}
// Version links (data-dl="folder|v|format|name", or "main||format|") on the web.
document.addEventListener('click', async (e) => {
  const a = e.target.closest('a[data-dl]');
  if (!a || DOOR === 'desktop') return;
  e.preventDefault();
  const [folder, v, format, name] = a.dataset.dl.split('|');
  try {
    if (folder === 'main') {
      const doc = cloud.mainDoc();
      return await makeFile(format, doc, `${String(doc.name).trim().replace(/[^A-Za-z0-9]+/g, '_')}_Resume.${format}`);
    }
    const meta = await cloud.versionMeta(folder, Number(v));
    await makeFile(format, meta.doc, name ? `${name.replace(/\.\w+$/, '')}.${format}` : `${meta.fileBase}.${format}`);
  } catch (err) { note(err.message, true); }
});

// ---------- Firebase ----------
function adapter(F, db) {
  const base = 'spaces/wonshil';
  const ref = (p) => F.doc(db, `${base}/${p}`);
  const col = (p) => F.collection(db, `${base}/${p}`);
  const docs = (s) => s.docs.map((d) => ({ id: d.id, data: d.data() }));
  // Writes go to the local cache at once and to the server when online; failures show as a note.
  const fail = (e) => { console.warn(e); note(`Couldn't save to the cloud: ${e.code === 'permission-denied' ? 'this account has no access' : e.message}`, true); };
  return {
    async get(p) {
      try { const s = await F.getDoc(ref(p)); return s.exists() ? s.data() : null; }
      catch { const s = await F.getDocFromCache(ref(p)).catch(() => null); return s?.exists() ? s.data() : null; }
    },
    async set(p, data, { merge } = {}) { F.setDoc(ref(p), data, merge ? { merge: true } : {}).catch(fail); },
    async create(p, data) {
      const s = await F.getDoc(ref(p)).catch(() => F.getDocFromCache(ref(p)).catch(() => null));
      if (s?.exists()) throw Object.assign(new Error('exists'), { code: 'exists' });
      F.setDoc(ref(p), data).catch(fail);
    },
    async list(p, { cacheFirst } = {}) {
      if (cacheFirst) { try { const s = await F.getDocsFromCache(col(p)); if (!s.empty) return docs(s); } catch { /* not cached yet */ } }
      try { return docs(await F.getDocs(col(p))); } catch { return docs(await F.getDocsFromCache(col(p))); }
    },
    listen(p, cb, onError) { return F.onSnapshot(col(p), (s) => cb(docs(s), { local: s.metadata.hasPendingWrites }), onError); },
    async batch(ops) {
      for (let i = 0; i < ops.length; i += 400) {
        const b = F.writeBatch(db);
        for (const o of ops.slice(i, i + 400)) b.set(ref(o.path), o.data, o.merge ? { merge: true } : {});
        b.commit().catch(fail);
      }
    },
    arrayUnion: (...x) => F.arrayUnion(...x),
  };
}

async function loadDefaults() {
  if (DOOR === 'desktop') return {};
  const get = (f) => fetch(f).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [search, companies] = await Promise.all([get('defaults/search.json'), get('defaults/companies.json')]);
  return { search, companies };
}

async function startFirebase() {
  if (!firebaseConfig) { if (DOOR === 'web') gate('setup'); return; }
  if (firebaseConfig.__fake && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return startFake();
  try {
    const [appMod, A, F] = await Promise.all([import(`${FB}/firebase-app.js`), import(`${FB}/firebase-auth.js`), import(`${FB}/firebase-firestore.js`)]);
    // Sign-in finishes on the page's own domain when the helper is hosted there (see firebase-config.js).
    const onOwnDomain = webAuthDomain && location.host === webAuthDomain;
    const app = appMod.initializeApp(onOwnDomain ? { ...firebaseConfig, authDomain: webAuthDomain } : firebaseConfig);
    const auth = A.getAuth(app);
    const db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }), ignoreUndefinedProperties: true });
    fb = { A, F, auth, db };
  } catch (e) {
    console.warn(e);
    state.cloud = 'offline';
    if (DOOR === 'web') gate('offline');
    drawAccount();
    return;
  }
  fb.A.getRedirectResult(fb.auth).then((res) => {
    // Back from "Connect Gmail" on an iPhone home-screen app (a full-page redirect): keep the Gmail access in memory.
    if (res && sessionStorage.getItem('jf-gmail-pending')) {
      sessionStorage.removeItem('jf-gmail-pending');
      const c = fb.A.GoogleAuthProvider.credentialFromResult(res);
      if (c?.accessToken) { gmail.token = c.accessToken; gmail.until = Date.now() + 55 * 60e3; location.hash = '#/inbox'; }
    }
  }).catch((e) => note(`Sign-in didn't finish: ${e.message}`, true));
  const defaults = await loadDefaults();
  fb.A.onAuthStateChanged(fb.auth, (u) => afterAuth(u, () => adapter(fb.F, fb.db), defaults));
}
// Signed in or out: start the cloud mirror for an allowed account, or show the right gate.
async function afterAuth(u, makeDb, defaults) {
    user = u;
    if (cloud) { cloud.stop(); cloud = null; }
    if (!u) { state.cloud = 'signed-out'; drawAccount(); if (DOOR === 'web') gate('signin'); return; }
    const name = String(u.displayName || '').trim().split(/\s+/).filter(Boolean);
    me.photo = u.photoURL || '';
    me.email = u.email || '';
    if (DOOR === 'web') me.first = name.length > 2 ? name.slice(0, -1).join(' ') : name[0] || '';
    state.cloud = 'loading'; drawAccount();
    if (DOOR === 'web') gate('loading');
    const c = makeCloud({
      db: makeDb(), device, getJSON: makeGetJSON({ headers: { Accept: 'application/json' }, perHost: 4 }),
      neutralDefaults: defaults.search, neutralCompanies: defaults.companies,
      onChange: (col, info) => {
        if (DOOR === 'desktop' && col === 'hunts' && cloud === c) answerHuntRequests();
        if (!info?.local && cloud === c) { if (DOOR === 'desktop') scheduleSync(1500); else refreshSoon(); }
      },
    });
    try { await c.start(); }
    catch (e) {
      c.stop();
      state.cloud = e.code === 'permission-denied' ? 'private' : 'error';
      drawAccount();
      if (DOOR === 'web') gate(state.cloud === 'private' ? 'private' : 'error', e.message);
      else note(state.cloud === 'private' ? 'This Google account has no access to the cloud copy.' : `Cloud sync stopped: ${e.message}`, true);
      return;
    }
    cloud = c;
    state.cloud = 'on'; drawAccount();
    if (DOOR === 'web') { ungate(); readyResolve(); window.APP?.refresh(); }
    else { scheduleSync(300); answerHuntRequests(); }
}
// Local preview only (scripts/serve-web.mjs --fake): an in-memory cloud seeded from this PC, a pretend account.
async function startFake() {
  const [{ makeFakeDb, makeStore }, seed, defaults] = await Promise.all([import('./fake-firestore.mjs'), fetch('fake-seed.json').then((r) => r.json()), loadDefaults()]);
  const store = makeStore();
  for (const [path, data] of Object.entries(seed.docs)) store.docs.set(path, data);
  window.__fakeStore = store;
  // Pretend Gmail for the local preview: the seed's sample messages, in the Gmail API's shape.
  window.__fakeGmail = async (path) => {
    if (path.startsWith('messages?')) return { messages: (seed.gmail || []).map((m) => ({ id: m.id, threadId: m.threadId })) };
    return (seed.gmail || []).find((m) => path.startsWith(`messages/${m.id}?`));
  };
  const fakeUser = { displayName: seed.user?.displayName || 'Test Person', email: seed.user?.email || 'test@example.com', photoURL: '' };
  fb = { fake: true, signIn: () => afterAuth(fakeUser, () => makeFakeDb(store, { device }), defaults), signOut: () => afterAuth(null, null, defaults) };
  afterAuth(null, null, defaults);
}
async function signIn() {
  if (!fb) return note('The cloud is not set up yet.', true);
  if (fb.fake) return fb.signIn();
  const provider = new fb.A.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  // An app installed on an iPhone's home screen can't use pop-ups.
  if (navigator.standalone === true) return fb.A.signInWithRedirect(fb.auth, provider);
  try { await fb.A.signInWithPopup(fb.auth, provider); }
  catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'].includes(e.code)) return fb.A.signInWithRedirect(fb.auth, provider);
    if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) note(`Sign-in didn't work: ${e.message}`, true);
  }
}
async function signOut() { gmail.token = null; if (fb?.fake) return fb.signOut(); if (fb) await fb.A.signOut(fb.auth); }

// ---------- Responses hub: her Gmail, read-only, in this browser ----------
// The access Google gives lasts about an hour and lives only in this page's memory: nothing from her inbox is
// saved, and no key is kept. Only the ids of messages she marks done sync (inbox/done).
const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const gmail = { token: null, until: 0 };
const gmailReady = () => !!gmail.token && Date.now() < gmail.until;
async function connectGmail() {
  if (fb?.fake) { gmail.token = 'fake'; gmail.until = Date.now() + 55 * 60e3; return true; }
  if (!fb || !user) throw new Error('Sign in first.');
  const provider = new fb.A.GoogleAuthProvider();
  provider.addScope(GMAIL_SCOPE);
  provider.setCustomParameters({ login_hint: user.email || '', include_granted_scopes: 'true' });
  if (navigator.standalone === true) { sessionStorage.setItem('jf-gmail-pending', '1'); await fb.A.reauthenticateWithRedirect(user, provider); return false; }
  try {
    const res = await fb.A.reauthenticateWithPopup(user, provider);
    const c = fb.A.GoogleAuthProvider.credentialFromResult(res);
    if (!c?.accessToken) throw new Error('Google gave no Gmail access.');
    gmail.token = c.accessToken; gmail.until = Date.now() + 55 * 60e3;
    return true;
  } catch (e) {
    if (e.code === 'auth/popup-blocked') { sessionStorage.setItem('jf-gmail-pending', '1'); await fb.A.reauthenticateWithRedirect(user, provider); return false; }
    if (e.code === 'auth/user-mismatch') throw new Error('Choose the same Google account you signed in with.');
    throw e;
  }
}
async function gmailGet(path) {
  if (fb?.fake) return window.__fakeGmail(path);
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { Authorization: `Bearer ${gmail.token}` } });
  if (r.status === 401) { gmail.token = null; throw Object.assign(new Error('Gmail access ran out (it lasts an hour). Connect again.'), { reconnect: true }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || `Gmail answered ${r.status}`);
  return j;
}
async function checkInbox() {
  if (!cloud) throw new Error('Sign in to the cloud first.');
  if (!gmailReady()) throw Object.assign(new Error('Connect Gmail first.'), { reconnect: true });
  const { roles, done } = await cloud.call('/api/inbox/roles');
  const list = await gmailGet(`messages?maxResults=60&q=${encodeURIComponent(inboxQuery(roles))}`);
  const ids = (list.messages || []).map((m) => m.id);
  const msgs = await pool(ids, 6, (id) => gmailGet(`messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`));
  return { ...sortInbox(msgs.map(fromGmail), roles, new Set(done)), checkedAt: new Date().toISOString(), account: me.email };
}
const inbox = {
  ready: gmailReady, connect: connectGmail, check: checkInbox,
  markDone: (id, done = true) => cloud.call('/api/inbox/done', { id, done }),
  minutesLeft: () => (gmailReady() ? Math.round((gmail.until - Date.now()) / 60e3) : 0),
};

// ---------- desktop sync loop ----------
let syncTimer = null, syncing = false, again = false, syncGen = 0;
// A sync that hasn't finished in 2 minutes is given up (Dec 15, 2026): a request that never answers (the app restarted
// mid-sync, or the cloud waiting on a lost connection) used to leave "Syncing…" up for good and stop every later sync.
const SYNC_LIMIT_MS = 120000;
function scheduleSync(ms = 1500) {
  if (DOOR !== 'desktop' || !cloud) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, ms);
}
async function syncOnce(gen) {
  const local = await localApi('/api/sync/export');
  const { plan, pull } = await cloud.syncDesktop(local);
  const pulls = Object.values(pull).reduce((t, x) => t + (Array.isArray(x) ? x.length : Object.keys(x).length), 0);
  if (pulls) { await localApi('/api/sync/import', pull); refreshSoon(); }
  if (gen !== syncGen) return; // a later sync took over after the time limit
  state.lastSync = new Date();
  const pushed = Object.values(plan.counts).reduce((t, n) => t + n, 0);
  state.sync = `Synced ${state.lastSync.toLocaleTimeString('en-US', { timeStyle: 'short' })}${pushed || pulls ? ` (${pushed} up, ${pulls} down)` : ''}`;
}
async function syncNow() {
  if (!cloud) return;
  if (syncing) { again = true; return; }
  syncing = true;
  const gen = ++syncGen;
  state.sync = 'Syncing…'; drawAccount();
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('it took over 2 minutes; trying again in a minute')), SYNC_LIMIT_MS); });
  try {
    await Promise.race([syncOnce(gen), limit]);
  } catch (e) {
    console.warn(e);
    state.sync = `Sync paused: ${e.message}`;
  }
  clearTimeout(timer);
  syncing = false;
  drawAccount();
  if (again) { again = false; scheduleSync(500); }
}
setInterval(() => scheduleSync(0), 60000);
// A sync that the caller can wait for (the full search asked for from another device needs it before and after).
async function syncAndWait() {
  while (syncing) await new Promise((r) => setTimeout(r, 300));
  clearTimeout(syncTimer);
  await syncNow();
}

// ---------- full search asked for from the web app (her laptop or phone) ----------
// The web app leaves a request in hunts/{id}; this page (the desktop app, signed in) runs the full hunt with
// Adzuna on this PC, passes the progress on, syncs the new run up and marks the request done.
const answering = new Set();
function answerHuntRequests() {
  if (DOOR !== 'desktop' || !cloud) return;
  for (const id of cloud.openHuntRequests()) {
    if (answering.has(id)) continue;
    answering.add(id);
    runRequestedHunt(id).catch((e) => cloud.setHunt(id, { status: 'failed', message: String(e.message || e) }).catch(() => {}));
  }
}
async function runRequestedHunt(id) {
  await cloud.setHunt(id, { status: 'running', startedAt: new Date().toISOString(), progress: { stage: 'desktop', message: "Alex's PC is starting the full search…", done: null, total: null } });
  note('She asked for a full search from the web app; running it here 🌸');
  await syncAndWait(); // her latest settings first
  await localApi('/api/hunt', {});
  const e = await new Promise((resolve, reject) => {
    let last = 0;
    const es = new EventSource('/api/hunt/events');
    es.onmessage = (m) => {
      const ev = JSON.parse(m.data);
      if (ev.type === 'progress' && ev.stage !== 'done' && Date.now() - last > 2000) {
        last = Date.now();
        cloud.setHunt(id, { progress: { stage: ev.stage, message: ev.message || '', done: ev.done ?? null, total: ev.total ?? null } }).catch(() => {});
      }
      if (ev.type === 'finished') { es.close(); resolve(ev); }
      if (ev.type === 'failed') { es.close(); reject(new Error(ev.message)); }
      if (ev.type === 'idle') { es.close(); reject(new Error("the hunt didn't start")); }
    };
    es.onerror = () => { es.close(); reject(new Error('lost the connection to the local app')); };
  });
  await cloud.setHunt(id, { progress: { stage: 'report', message: 'Sending the list to the cloud…', done: null, total: null } });
  await syncAndWait(); // the new run goes up before the request says done
  await cloud.setHunt(id, { status: 'done', stamp: e.stamp, kept: e.kept, finishedAt: new Date().toISOString() });
  refreshSoon();
  autoFill();
}

// ---------- Adzuna full postings after a search started from the app (Dec 15, 2026; DECISIONS #38) ----------
// With the job finder's browser extension (extension/) in this browser, a search started here or from the web app (her laptop or phone) is
// followed by the Adzuna fill in a background tab: the same pages, pace and stops as docs/adzuna-fill.md. The tab
// closes itself; the next sync takes the full postings to the web app. Without the extension nothing happens here.
function autoFill() {
  if (DOOR !== 'desktop' || !document.documentElement.dataset.jfHelper) return false;
  // Two desktop tabs can answer the same search; only the first starts the fill (one fill tab, one read per posting).
  const last = Number(localStorage.getItem('jf-autofill-at')) || 0;
  if (Date.now() - last < 10 * 60e3) return false;
  localStorage.setItem('jf-autofill-at', String(Date.now()));
  window.postMessage({ jf: 'start-adzuna-fill' }, location.origin);
  note('Reading the Adzuna roles\' full postings in a background tab 📄');
  return true;
}
window.addEventListener('focus', () => scheduleSync(200));

// Redraw the screen after changes from another device, unless she's typing.
let refreshTimer = null;
function refreshSoon() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return refreshSoon();
    // A search's progress or its "Done!" box is on screen: leave it (it updates itself).
    if (document.querySelector('#progress .steps, #progress .done-box')) return;
    if (/^#\/?(home|jobs|job|resumes|runs)?(\/|$)/.test(location.hash || '#/home') && !/#\/?tailor/.test(location.hash)) window.APP?.refresh();
  }, 700);
}

// ---------- top bar: account, sync, Get the app ----------
function drawAccount() {
  const box = $('#acct');
  if (!box) return;
  const quit = $('#quit');
  if (quit) quit.hidden = DOOR !== 'desktop';
  if (state.cloud === 'not-set-up') { box.innerHTML = DOOR === 'desktop' ? '<span class="chip" title="Firebase is not set up yet (docs/online-setup.md)">☁️ not set up</span>' : ''; return; }
  if (state.cloud === 'offline') { box.innerHTML = '<span class="chip">☁️ offline</span>'; return; }
  if (!user) { box.innerHTML = DOOR === 'desktop' ? '<button class="icon-btn" id="acct-in" title="Sign in to sync with the web version">☁️ Sign in to sync</button>' : ''; $('#acct-in') && ($('#acct-in').onclick = signIn); return; }
  const initial = escH((user.displayName || user.email || '?').trim()[0] || '?');
  const sync = DOOR === 'desktop' ? `<div class="small muted">${escH(state.sync || (state.cloud === 'on' ? 'Synced' : 'Connecting…'))}</div>` : '';
  box.innerHTML = `<details class="acct"><summary title="${escH(user.email)}">${me.photo ? `<img src="${escH(me.photo)}" alt="" referrerpolicy="no-referrer">` : `<span class="initial">${initial}</span>`}</summary>
    <div class="acct-menu"><div><b>${escH(user.displayName || '')}</b></div><div class="small muted">${escH(user.email || '')}</div>${sync}
      ${DOOR === 'desktop' ? '<button class="btn soft small" id="acct-sync">Sync now</button>' : ''}<button class="btn ghost small" id="acct-out">Sign out</button></div></details>`;
  $('#acct-out').onclick = signOut;
  if ($('#acct-sync')) $('#acct-sync').onclick = () => scheduleSync(0);
}

let installEvt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isMacSafari = /Macintosh/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|Firefox/.test(navigator.userAgent) && navigator.maxTouchPoints <= 1;
function drawInstall() {
  const b = $('#install');
  if (!b) return;
  b.hidden = DOOR !== 'web' || isStandalone() || !(installEvt || isIOS || isMacSafari);
}
function installSheet(html) {
  const s = document.createElement('div');
  s.className = 'sheet-wrap';
  s.innerHTML = `<div class="sheet card" role="dialog" aria-label="Get the app">${html}<div class="row" style="margin-top:12px"><button class="btn small" id="sheet-ok">Got it</button></div></div>`;
  document.body.append(s);
  s.onclick = (e) => { if (e.target === s || e.target.id === 'sheet-ok') s.remove(); };
}
async function install() {
  if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice.catch(() => null); if (r?.outcome === 'accepted') installEvt = null; drawInstall(); return; }
  if (isIOS) return installSheet('<h3>📲 Put it on your home screen</h3><ol><li>Tap the <b>Share</b> button <span aria-hidden="true">(the square with an arrow)</span> at the bottom of Safari.</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol><p class="small muted">Open it from the new icon. Sign in once there with the same Google account; your jobs and notes are the same everywhere.</p>');
  if (isMacSafari) return installSheet('<h3>💻 Put it in your Dock</h3><ol><li>In Safari\'s menu bar choose <b>File → Add to Dock…</b></li><li>Press <b>Add</b>.</li></ol>');
}

function boot() {
  // Firebase sign-in allows localhost, not 127.0.0.1: same server, the address it accepts.
  if (DOOR === 'desktop' && firebaseConfig && location.hostname === '127.0.0.1') { location.replace(location.href.replace('//127.0.0.1', '//localhost')); return; }
  if (DOOR === 'web') {
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; drawInstall(); });
    window.addEventListener('appinstalled', () => { installEvt = null; drawInstall(); note('Installed 🌸 Open it from your apps.'); });
    if ('serviceWorker' in navigator) {
      // A new version took over (after a redeploy): reload once so every file is the new one.
      const hadController = !!navigator.serviceWorker.controller;
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('service worker', e));
    }
    if ($('#install')) $('#install').onclick = install;
    drawInstall();
  } else {
    localApi('/api/me').then((r) => { me.first = r.first || ''; }).catch(() => {}).finally(() => readyResolve());
  }
  drawAccount();
  startFirebase();
}

// ---------- the sign-in gate (web) ----------
let lastGate = ['loading', ''];
function gate(kind, detail = '') {
  lastGate = [kind, detail];
  document.body.classList.add('gated');
  const view = $('#view');
  const card = (icon, title, body) => `<div class="narrow"><div class="card gate"><div class="big">${icon}</div><h2>${title}</h2>${body}</div></div>`;
  const html = {
    setup: card('🛠️', 'Cloud not set up yet', '<p class="muted">This web version needs its Firebase project. Alex is setting it up; come back soon.</p>'),
    offline: card('📡', "Can't reach the sign-in service", '<p class="muted">Check the connection, then reload. Once you have signed in here, the app also opens offline.</p>'),
    signin: card('🌸', 'Job finder', '<p class="muted">Fresh project management, data analyst and BI roles in LA, San Diego, Orange County and remote, your tracker and your resume versions, the same on every device.</p><button class="btn" id="gate-in" style="font-size:18px;padding:12px 26px">Sign in with Google</button><p class="small muted" style="margin-top:14px">It never applies or contacts anyone.</p>'),
    loading: card('⏳', 'Opening your jobs…', '<p class="muted">Getting your list, tracker and resume.</p>'),
    private: card('🔒', 'This finder is private', `<p class="muted">The account ${escH(me.email)} doesn't have access.</p><button class="btn ghost" id="gate-out">Use another account</button>`),
    error: card('😿', 'Something went wrong', `<p class="muted">${escH(detail)}</p><button class="btn ghost" id="gate-out">Sign out</button>`),
  }[kind];
  view.innerHTML = html;
  $('#gate-in') && ($('#gate-in').onclick = signIn);
  $('#gate-out') && ($('#gate-out').onclick = signOut);
}
function ungate() { document.body.classList.remove('gated'); }

window.DATA = {
  door: DOOR, me, ready, api, huntEvents, deliver, deliverLetter, makeFile, autoFill, state, signIn, signOut,
  syncNow: () => scheduleSync(0), cloud: () => cloud,
  // The web screens need the cloud; until then (signed out, loading, private) the sign-in screen stays up.
  isReady: () => DOOR === 'desktop' || !!cloud,
  inbox,
  showGate: () => gate(...lastGate),
};
boot();
window.dispatchEvent(new Event('data:loaded'));
