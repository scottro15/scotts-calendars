/* SANDY service worker: reminder notifications (Web Push) + an offline fallback.
   New installs wait until the page posts {type:'SKIP_WAITING'} (update banner tap, or
   first-visit auto-activate in push.js) so a deploy never silently swaps the running page.
   Caching (t135u, t201u): precache the app shell + offline.html. Opening the app is network-first, but
   if the server hasn't answered in 1.8 s (or fails / is offline) the copy of the app page saved on this
   device opens instead, and every server answer replaces that copy, so the next open is current and the
   update banner (version.json, never cached) still offers newer releases. Sign-in links and update-banner
   reloads (?build=) always wait for the server; offline they get offline.html. ?v= files come from the
   saved copy of that exact build; other static files (vendor, icons, config.js) are network-first with
   the saved copy after 1.8 s. Never touched: other origins (Supabase API, auth, storage, CDNs),
   version.json (update check), sw.js, non-GET requests. */
const CACHE = 'sandy-shell-v1';
const SHELL = ['./', 'index.html', 'offline.html', 'styles.css', 'manifest.webmanifest', 'config.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'vendor/fullcalendar.min.js', 'vendor/supabase.min.js',
  /* shell-files:start */ 'dist/styles.css', 'dist/tablet.css', 'dist/early.js', 'dist/app.js', 'dist/ai.js', 'dist/extras.js', 'dist/late.js' /* shell-files:end */];

self.addEventListener('install', e => {
  /* stay in waiting until SKIP_WAITING — do not call skipWaiting() here.
     Precache best-effort: a missing file must never fail the install (that would block updates). */
  e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(SHELL.map(u =>
    fetch(new Request(u, { cache: 'reload' })).then(r => { if (r.ok) return c.put(new URL(u, self.registration.scope).href, r); })))));
});
self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  // only caches from an older SANDY scheme are removed; this build's files and the previous build's stay
  // until they age out (see the fetch handler), so open tabs on the old build keep working offline
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => k.startsWith('sandy-') && k !== CACHE).map(k => caches.delete(k)));
  try { if (self.registration.navigationPreload) await self.registration.navigationPreload.enable(); } catch (_) {}
  await self.clients.claim();
})()));

// t201u: config.js is no longer skipped: it is a blocking script with only public values, and without it an offline open
// would start in local mode. It is network-first like the other unversioned files (below), with the last good copy as fallback.
const SKIP = /\/(version\.json|sw\.js)$/;
// t201u: how long a page open waits for the server before SANDY opens from the copy saved on this device instead.
// The server answer still arrives in the background and replaces the saved copy, so the next open is current, and the
// update banner (version.json, never cached) still offers a newer release.
const NET_WAIT = 1800;
// Sign-in links (magic link / PKCE / invite / recovery) and update-banner reloads (?build=) always wait for the server.
const FRESH_Q = /[?&](code|token_hash|token|type|error|error_code|error_description|access_token|refresh_token|build)=/;
const scopeUrl = p => new URL(p, self.registration.scope).href;
const isShell = url => { const s = new URL(self.registration.scope).pathname; return url.pathname === s || url.pathname === s + 'index.html'; };
const wait = ms => new Promise(res => setTimeout(() => res(null), ms));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !req.url.startsWith(self.registration.scope)) return; // Supabase & CDNs: untouched
  if (SKIP.test(url.pathname) || url.pathname.endsWith('.json')) return;
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const shell = isShell(url), fresh = FRESH_Q.test(url.search);
      const net = (async () => { const pre = e.preloadResponse ? await e.preloadResponse.catch(() => null) : null; return pre || await fetch(req); })();
      // keep the saved app page current: every clean HTML answer from the server for the app page replaces it
      const keep = r => { if (shell && r && r.ok && r.type === 'basic' && /text\/html/.test(r.headers.get('content-type') || '')) return c.put(scopeUrl('./'), r); };
      const settled = net.then(r => ({ r: r && r.clone() }), () => ({ r: null })); // clone at once, before the page reads the body
      let fromSaved = false;
      e.waitUntil((async () => {
        if (!shell) return;
        let x = await Promise.race([settled, wait(12000)]);
        if (!x && !fromSaved) x = await settled; // the page itself is waiting for this answer
        if (x && x.r) return keep(x.r);
        if (x && !fromSaved) return; // failed (offline): nothing new to keep
        // Safari drops the page's own request once it was answered from the saved copy: fetch the page again on its own
        const r = await fetch(url.href, { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
        if (r) return keep(r);
      })().catch(() => {}));
      const saved = shell ? (await c.match(scopeUrl('./')) || await c.match(scopeUrl('index.html'))) : await c.match(url.origin + url.pathname);
      try {
        if (!saved || (shell && fresh)) return await net;
        const r = await Promise.race([net, wait(NET_WAIT)]);
        if (!r) { fromSaved = true; return saved.clone(); }                       // slow line: open from the saved copy now
        if (!r.ok && r.status >= 500) { fromSaved = true; return saved.clone(); } // server trouble: same
        return r;
      } catch (_) {
        // offline: open the app itself (it shows the data saved on this device); sign-in links get the offline page
        if (saved && !(shell && fresh && !/[?&]build=/.test(url.search))) { fromSaved = true; return saved.clone(); }
        return (await c.match(scopeUrl('offline.html'))) || Response.error();
      }
    })());
    return;
  }
  if (!/\.(js|css|png|svg|webmanifest|ico|woff2?)$/.test(url.pathname)) return;
  e.respondWith((async () => {
    // Update-safe (t156u): copies are kept per ?v= build, so a page still running the previous build
    // (update banner showing, not reloaded yet) falls back to ITS files, not the new build's. The two
    // newest builds of each file are kept; older ones are pruned.
    // t201u: a ?v= file is fixed for its build, so a saved copy of that exact build is used straight away (no network).
    // Files without ?v= (vendor, icons, config.js) are network-first, but after NET_WAIT the saved copy is used and the
    // network answer refreshes it in the background.
    const v = url.searchParams.get('v') || '';
    const key = url.origin + url.pathname + (v ? '?v=' + v : '');
    const c = await caches.open(CACHE);
    if (v) { const hit = await c.match(key); if (hit) return hit; }
    const net = fetch(req).then(r => {
      if (r && r.ok && r.type === 'basic') {
        const copy = r.clone();
        e.waitUntil(c.put(key, copy).then(async () => {
          const same = (await c.keys()).filter(k => { const u = new URL(k.url); return u.pathname === url.pathname; });
          const builds = [...new Set(same.map(k => new URL(k.url).searchParams.get('v') || ''))].sort().reverse(); // tags are YYYYMMDD-…: newest first
          const keep = new Set([v, ...builds.filter(b => b !== v).slice(0, 1)]);
          await Promise.all(same.filter(k => !keep.has(new URL(k.url).searchParams.get('v') || '')).map(k => c.delete(k)));
        }).catch(() => {}));
      }
      return r;
    });
    const fallback = async () => await c.match(key) || await c.match(url.origin + url.pathname) || (v ? null : await c.match(req, { ignoreSearch: true }));
    try {
      if (!v) {
        const saved = await fallback();
        if (saved) { const r = await Promise.race([net, wait(NET_WAIT)]); if (r) return r; net.catch(() => {}); return saved; }
      }
      return await net;
    } catch (err) {
      const hit = await c.match(key) || await c.match(url.origin + url.pathname) || await c.match(req, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'SANDY', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'SANDY reminder', {
    body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag,
    icon: 'icons/icon-192.png', badge: 'icons/badge-72.png',
    data: { url: d.url || './' }, timestamp: Date.now(),
  }));
});

// The browser rotated or expired this device's push subscription: get a new one with the same key.
// The app re-saves it to the server the next time it opens (push.js resync); the old one 410s and is removed.
self.addEventListener('pushsubscriptionchange', e => {
  const opts = e.oldSubscription && e.oldSubscription.options;
  if (!opts || !opts.applicationServerKey) return;
  e.waitUntil(self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: opts.applicationServerKey }).catch(() => {}));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  // Only open URLs under this app's scope (ignore absolute third-party links in the push payload).
  let url = self.registration.scope;
  try {
    const raw = (e.notification.data && e.notification.data.url) || './';
    const abs = new URL(raw, self.registration.scope);
    if (abs.href.startsWith(self.registration.scope)) url = abs.href;
  } catch (_) {}
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) { await c.focus(); try { await c.navigate(url); } catch (_) {} return; }
    }
    await self.clients.openWindow(url);
  })());
});
