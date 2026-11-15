// t201u: the service worker opens SANDY from the copy saved on this device when the server is slow (> 1.8 s) or the
// device is offline, and keeps that copy current in the background. Sign-in links and update-banner reloads (?build=)
// always wait for the server; the update banner still offers (and lands) a newer release; ?v= files come from the copy
// of that exact build. Own test server (serves this worktree, local mode, knobs for delay / down / 500 / new build).
// 4 devices (iPhone + iPad = WebKit, Android phone + tablet = Chromium).
//   node tests/sw_shell.test.js IGNORED_BASE /tmp/shots [device]
const PW = process.env.PW || '/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core';
const { chromium, webkit } = require(PW);
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const OUT = process.argv[3] || '/tmp/sw_shell'; const only = process.argv[4] || '';
fs.mkdirSync(OUT, { recursive: true });
const DEV = [['iphone', 'webkit', 393, 852], ['ipad', 'webkit', 820, 1180], ['android-phone', 'chromium', 412, 915], ['android-tablet', 'chromium', 800, 1280]];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CFG = "window.CALENDAR_CONFIG = { APP_NAME: 'SANDY', SUPABASE_URL: '', SUPABASE_ANON_KEY: '', SITE_URL: '', OWNER_EMAIL: '', GOOGLE_MAPS_API_KEY: '', VAPID_PUBLIC_KEY: '' };\n";
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.map': 'application/json' };
const S = { navDelay: 0, down: false, err500: false, tag: null, n: 0, navHits: 0 };
const TAG = (fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/styles\.css\?v=([\w.-]+)/) || [])[1];
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); let p = decodeURIComponent(u.pathname);
  if (S.down) { req.socket.destroy(); return; }
  if (p.endsWith('/')) p += 'index.html';
  const isNav = p === '/index.html';
  if (isNav) { S.navHits++; if (S.navDelay) await sleep(S.navDelay); if (S.err500) { res.writeHead(500, { 'content-type': 'text/plain' }); return res.end('boom'); } }
  if (p === '/config.js') { res.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-cache' }); return res.end(CFG); }
  if (p === '/version.json') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify({ v: S.tag || TAG })); }
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  let body = fs.readFileSync(f);
  if (isNav) { let h = body.toString('utf8'); if (S.tag) h = h.split('?v=' + TAG).join('?v=' + S.tag); h += `\n<!-- srv:${++S.n} -->\n`; body = Buffer.from(h); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cache-control': isNav ? 'no-store' : 'no-cache' });
  res.end(body);
});
let n = 0; const errs = [];
const ok = (c, m, tag) => { if (!c) errs.push(tag + ': ' + m); else n++; };
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const BASE = `http://127.0.0.1:${server.address().port}/`;
  for (const [name, eng, w, h] of DEV) {
    if (only && name !== only) continue;
    const tag = name; Object.assign(S, { navDelay: 0, down: false, err500: false, tag: null });
    const br = eng === 'webkit' ? await webkit.launch() : await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
    const ctx = await br.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: eng === 'chromium', hasTouch: true, serviceWorkers: 'allow', timezoneId: 'America/Chicago' });
    await ctx.addInitScript(() => { window.__SANDY_UPDATE_TEST = true; if (!localStorage.getItem('__seed')) { localStorage.setItem('__seed', '1'); localStorage.setItem('sandy.welcome.off', '1'); localStorage.setItem('sandy.tour.off', '1'); } });
    const errsOn = p => p.on('pageerror', e => { if (/access control checks/.test(e.message) && (S.down || /version\.json|\/sw\.js|\?fresh=/.test(e.message))) return; // WebKit reports failed fetches this way: server down, or update checks cut off by the page reloading
      if (!/ResizeObserver loop/.test(e.message)) errs.push(tag + ': page error ' + e.message + (process.env.DBG ? ' @' + new Error().stack.split('\n').length + ' phase navDelay=' + S.navDelay + ' tag=' + S.tag : '')); });
    // 1) first visit installs the worker (push.js registers it on load) and the page becomes controlled
    let p = await ctx.newPage(); errsOn(p);
    await p.goto(BASE + '?tab=today'); await p.waitForSelector('#todayBody .tc-summary', { timeout: 30000 });
    const ctl = await p.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 20000 }).then(() => true).catch(() => false);
    ok(ctl, 'service worker installed and controlling the page', tag);
    await p.reload(); await p.waitForSelector('#todayBody .tc-summary', { timeout: 30000 }); await sleep(1500);
    const saved = await p.evaluate(async () => { const c = await caches.open('sandy-shell-v1'); const r = await c.match(new URL('./', location.href).href); return r ? (await r.text()).match(/srv:(\d+)/)?.[1] || 'precache' : null; });
    ok(saved && saved !== 'precache', `the app page is saved from the last open (${saved})`, tag);
    const verHit = await p.evaluate(async () => { const c = await caches.open('sandy-shell-v1'); const ks = (await c.keys()).map(k => k.url); return ks.some(k => /dist\/app\.js\?v=/.test(k)) && ks.some(k => /config\.js$/.test(k)); });
    ok(verHit, 'this build\'s files and config.js are saved', tag);
    await p.close();
    // 2) slow server (5 s): the app opens from the saved copy at ~1.8 s, keeps its URL, and the saved copy is refreshed after
    S.navDelay = 5000; const before = S.n;
    p = await ctx.newPage(); errsOn(p); let t0 = Date.now();
    await p.goto(BASE + '?tab=today', { waitUntil: 'commit', timeout: 30000 }); const commit = Date.now() - t0;
    await p.waitForSelector('#todayBody .tc-summary', { timeout: 30000 }).catch(() => {}); const content = Date.now() - t0;
    ok(commit < 3500, `slow server: page opens from the saved copy (${commit} ms to first byte, server takes 5000)`, tag);
    ok(content < 4500, `slow server: Today shows in ${content} ms`, tag);
    ok(await p.evaluate(() => location.search === '?tab=today' && document.body.classList.contains('tab-today')), 'slow server: the URL (?tab=today) is kept', tag);
    if (name === 'iphone' || name === 'android-phone') await p.screenshot({ path: `${OUT}/${tag}-slow-open.png` });
    // the server's answer replaces the saved copy in the background (Chromium: when it lands at ~5 s; Safari drops it and
    // the worker fetches the page again on its own after 12 s, so allow up to ~25 s)
    let refreshed = 0;
    for (let i = 0; i < 50 && !(refreshed > before); i++) { await sleep(500);
      refreshed = await p.evaluate(async () => { const c = await caches.open('sandy-shell-v1'); const r = await c.match(new URL('./', location.href).href); return +((await r.text()).match(/srv:(\d+)/) || [])[1]; }); }
    ok(refreshed > before, `slow server: its answer still replaced the saved copy in the background (${refreshed} > ${before})`, tag);
    await p.close();
    // 3) sign-in links wait for the server (never the saved copy)
    S.navDelay = 2600; p = await ctx.newPage(); errsOn(p); t0 = Date.now();
    await p.goto(BASE + '?code=qa-not-a-real-code', { waitUntil: 'commit', timeout: 30000 }); const authT = Date.now() - t0;
    ok(authT >= 2500, `sign-in link (?code=) waits for the server (${authT} ms)`, tag); await p.close();
    p = await ctx.newPage(); errsOn(p); t0 = Date.now();
    await p.goto(BASE + '?token_hash=qa&type=magiclink', { waitUntil: 'commit', timeout: 30000 }); const authT2 = Date.now() - t0;
    ok(authT2 >= 2500, `magic link (?token_hash=&type=) waits for the server (${authT2} ms)`, tag); await p.close();
    // 4) new release while the line is slow: the saved (old) copy opens, the banner offers the new build, the tap lands on it
    S.navDelay = 4000; S.tag = 'zz-test-newbuild';
    p = await ctx.newPage(); errsOn(p); p.on('dialog', d => { console.log(tag, 'dialog:', d.message().slice(0, 80)); d.accept().catch(() => {}); });
    await p.goto(BASE + '?tab=today', { timeout: 30000 }); await p.waitForSelector('#todayBody .tc-summary', { timeout: 30000 }).catch(() => {});
    const run0 = await p.evaluate(() => (document.querySelector('link[rel="stylesheet"][href*="styles.css?v="]').getAttribute('href').match(/v=([\w.-]+)/) || [])[1]);
    ok(run0 === TAG, `new release + slow line: the saved build opens first (${run0})`, tag);
    await p.evaluate(() => window.SandyUpdate && window.SandyUpdate.check && window.SandyUpdate.check(true)).catch(() => {});
    const shown = await p.waitForFunction(() => { const b = document.getElementById('updateBanner'); return b && !b.hidden; }, null, { timeout: 20000 }).then(() => true).catch(() => false);
    ok(shown, 'update banner offers the new release', tag);
    if (shown) {
      t0 = Date.now();
      await Promise.all([p.waitForURL(/build=zz-test-newbuild/, { timeout: 30000 }).catch(() => {}), p.evaluate(() => { document.getElementById('updateBannerTap').click(); })]);
      if (process.env.DBG) console.log('after tap', await p.evaluate(() => JSON.stringify({ href: location.href, tried: sessionStorage.getItem('sandy.updateTried'), pend: SandyUpdate.pending, run: SandyUpdate.running, reloading: SandyUpdate.reloading })).catch(e => e.message));
      await p.waitForSelector('#todayBody .tc-summary', { timeout: 30000 }).catch(() => {});
      const run1 = await p.evaluate(() => (document.querySelector('link[rel="stylesheet"][href*="styles.css?v="]').getAttribute('href').match(/v=([\w.-]+)/) || [])[1]);
      ok(run1 === 'zz-test-newbuild', `tapping it waits for the server and lands on the new build (${run1}, ${Date.now() - t0} ms)`, tag);
      await sleep(3000);
      ok(await p.evaluate(() => { const b = document.getElementById('updateBanner'); return !b || b.hidden; }), 'no banner loop on the new build', tag);
    }
    await p.close(); await sleep(4500); // the background answer from step 4 lands
    // the next slow open is the new build straight from the saved copy (no stale-version trap)
    p = await ctx.newPage(); errsOn(p); t0 = Date.now();
    await p.goto(BASE + '?tab=today', { waitUntil: 'commit', timeout: 30000 });
    await p.waitForSelector('#todayBody .tc-summary', { timeout: 30000 }).catch(() => {});
    const run2 = await p.evaluate(() => (document.querySelector('link[rel="stylesheet"][href*="styles.css?v="]').getAttribute('href').match(/v=([\w.-]+)/) || [])[1]);
    ok(run2 === 'zz-test-newbuild' && Date.now() - t0 < 5000, `next slow open: the new build from the saved copy (${run2}, ${Date.now() - t0} ms)`, tag);
    await p.close();
    // 5) server error (500) on open: the saved copy instead of an error page
    S.navDelay = 0; S.err500 = true; p = await ctx.newPage(); errsOn(p);
    await p.goto(BASE + '?tab=today', { timeout: 30000 }).catch(() => {}); await p.waitForSelector('#todayBody .tc-summary', { timeout: 20000 }).catch(() => {});
    ok(await p.evaluate(() => !!document.querySelector('#todayBody .tc-summary')), 'server error: app opens from the saved copy', tag);
    S.err500 = false; await p.close();
    // 6) offline: the app itself opens (with this device's data), not the "Offline - Try again" page
    for (const how of eng === 'chromium' ? ['down', 'offline'] : ['down']) {
      if (how === 'down') S.down = true; else await ctx.setOffline(true);
      p = await ctx.newPage(); errsOn(p);
      await p.goto(BASE + '?tab=today', { timeout: 30000 }).catch(() => {});
      await p.waitForSelector('#todayBody .tc-summary', { timeout: 20000 }).catch(() => {});
      await p.waitForFunction(() => !document.getElementById('skel'), null, { timeout: 8000 }).catch(() => {});
      const o = await p.evaluate(() => ({ title: document.title, today: !!document.querySelector('#todayBody .tc-summary'), ev: document.querySelectorAll('#todayBody li, #todayBody .tc-next').length, skel: !!document.getElementById('skel') }));
      ok(!/Offline/.test(o.title) && o.today && !o.skel, `offline (${how}): SANDY opens with its saved data (${JSON.stringify(o)})`, tag);
      if (name === 'iphone' || name === 'android-phone') await p.screenshot({ path: `${OUT}/${tag}-offline-${how}.png` });
      // other tabs work offline too
      await p.evaluate(() => window.SandyNav && SandyNav.go('home')); await sleep(800);
      ok(await p.evaluate(() => document.body.classList.contains('tab-home') && !!document.querySelector('#calendar .fc-view')), `offline (${how}): Home opens`, tag);
      // a sign-in link offline gets the offline page (never a cached sign-in answer)
      const p2 = await ctx.newPage(); await p2.goto(BASE + '?code=qa-offline', { timeout: 30000 }).catch(() => {}); await sleep(500);
      ok(/Offline/.test(await p2.title().catch(() => '')), `offline (${how}): a sign-in link shows the offline page`, tag);
      await p2.close(); await p.close();
      if (how === 'down') S.down = false; else await ctx.setOffline(false);
    }
    // 7) back online + fast server: network answer is used as before
    S.tag = null; const hits = S.navHits; p = await ctx.newPage(); errsOn(p);
    await p.goto(BASE + '?tab=today'); await p.waitForSelector('#todayBody .tc-summary', { timeout: 30000 }).catch(() => {});
    const srv = await p.evaluate(() => +(([...document.childNodes].filter(x => x.nodeType === 8).map(x => x.textContent).join(' ') + document.documentElement.outerHTML).match(/srv:(\d+)/) || [])[1]);
    ok(S.navHits > hits && srv === S.n, `fast server: the fresh page from the server is used (srv:${srv} = ${S.n})`, tag);
    await p.close();
    await ctx.close(); await br.close();
  }
  server.close();
  console.log(`${n} checks passed`);
  if (errs.length) { console.log('FAIL\n' + errs.join('\n')); process.exit(1); }
  console.log('PASS');
})().catch(e => { console.error(e); process.exit(1); });
