// Service worker for the installed job finder (built into jobs/sw.js by scripts/build-web.mjs).
// It keeps the app shell and the pinned Firebase SDK on the device so the app opens offline.
// Her data is not cached here: Firestore keeps its own offline copy. Job-board and Google requests pass through.
const VERSION = 'jf-10gb4lo1abis9q';
const SHELL = ["./","index.html","app.js","tailor.js","grow.js","data.js","style.css","favicon.svg","firebase-config.js","lib/analyze.mjs","lib/autoprep.mjs","lib/cloud-api.mjs","lib/config-core.mjs","lib/dedupe.mjs","lib/http.mjs","lib/hunt-core.mjs","lib/hunt-web.mjs","lib/inbox-core.mjs","lib/location.mjs","lib/manual-core.mjs","lib/pay.mjs","lib/people-core.mjs","lib/posting-text-core.mjs","lib/prep-core.mjs","lib/report-core.mjs","lib/resume-core.mjs","lib/resume-import-core.mjs","lib/resume-tailor.mjs","lib/skilltree-catalog.mjs","lib/skilltree-core.mjs","lib/sources/ats.mjs","lib/store-core.mjs","lib/sync-core.mjs","lib/text.mjs","vendor/docx-9.16.2.iife.js","vendor/docx-LICENSE.txt","defaults/search.json","defaults/companies.json","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","manifest.webmanifest"];
const FIREBASE = ["https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js","https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js","https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js"];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    // cache: 'reload' skips the browser's own HTTP cache (GitHub Pages lets it keep files 10 minutes),
    // so a new version never stores an old file.
    await c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })));
    await Promise.all(FIREBASE.map((u) => c.add(new Request(u, { mode: 'cors' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('jf-') && k !== VERSION) await caches.delete(k); // old app versions only
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const inScope = url.origin === self.location.origin && url.pathname.startsWith(new URL('./', self.location).pathname);
  const sdk = FIREBASE.includes(req.url);
  if (!inScope && !sdk) return;
  // Pages: the network first (new versions show up), the cached shell when offline.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(async () => (await caches.match(req)) || caches.match('./')));
    return;
  }
  // Files: the cached copy at once, refreshed in the background.
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    const hit = await c.match(req, { ignoreSearch: inScope });
    const net = fetch(req, { cache: 'no-cache' }).then((res) => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => null);
    return hit || (await net) || new Response('', { status: 504, statusText: 'offline' });
  })());
});
