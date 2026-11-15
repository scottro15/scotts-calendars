// Skeleton loading screen (Scott 2026-11-01 t174u; t200u: EVERY open): a top bar, nav and shimmering blocks shaped like
// Today / Home / To-Do paint from inline HTML/CSS before the stylesheets or app JS arrive, then cross-fade out as real
// content shows. Also with saved data (reopen), and a plain top bar + nav for Search / Profile. The app's stylesheet stays
// script-blocking (the app never boots without its CSS) and the unstyled page is never visible. Reduced motion: no shimmer,
// no fade. 4 devices x light/dark, local mode.
//   node tests/skeleton.test.js http://127.0.0.1:8815/ /tmp/shots [device]
const PW = process.env.PW || '/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core';
const { chromium, webkit } = require(PW);
const fs = require('fs');
const BASE = process.argv[2] || 'http://127.0.0.1:8815/';
const OUT = process.argv[3] || '/tmp/skeleton';
const only = process.argv[4] || '';
fs.mkdirSync(OUT, { recursive: true });
const DEV = [['iphone', 'webkit', 393, 852], ['ipad', 'webkit', 820, 1180], ['android-phone', 'chromium', 412, 915], ['android-tablet', 'chromium', 800, 1280]];
let n = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const errs = [];
  const ok = (c, m, tag) => { if (!c) errs.push(tag + ': ' + m); else n++; };
  for (const [name, eng, w, h] of DEV) {
    if (only && name !== only) continue;
    const br = eng === 'webkit' ? await webkit.launch() : await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
    for (const dark of [false, true]) {
      const tag = `${name}-${dark ? 'dark' : 'light'}`;
      const mk = async (opts = {}) => {
        const ctx = await br.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: eng === 'chromium', hasTouch: true, serviceWorkers: 'block', timezoneId: 'America/Chicago', colorScheme: dark ? 'dark' : 'light', reducedMotion: opts.reduce ? 'reduce' : 'no-preference' });
        await ctx.route('**/config.js', r => r.fulfill({ contentType: 'application/javascript', body: "window.CALENDAR_CONFIG={APP_NAME:'SANDY',SUPABASE_URL:'',SUPABASE_ANON_KEY:'',OWNER_EMAIL:''};" }));
        let release; const gate = new Promise(r => { release = r; });
        // hold app.js so the page stays "loading" until we have looked at the skeleton
        let releaseCss; const cssGate = new Promise(r => { releaseCss = r; });
        await ctx.route(/styles\.css|tablet\.css/, async r => { if (opts.holdCss) await cssGate; r.continue(); });
        await ctx.route('**/app.js*', async r => { if (opts.stub) return r.fulfill({ contentType: 'application/javascript', body: '/* app held back for the mid-load screenshot */' }); if (opts.hold) await gate; r.continue(); });
        await ctx.addInitScript(d => { if (sessionStorage.getItem('__i')) return; sessionStorage.setItem('__i', '1'); localStorage.clear(); localStorage.setItem('sandy.welcome.off', '1'); localStorage.setItem('sandy.tour.off', '1'); if (d) localStorage.setItem('sandy.theme', 'dark'); }, dark);
        // record whether a skeleton ever showed and when it went
        // did the app boot with its stylesheet applied? (window.__app is set once, at boot)
        await ctx.addInitScript(() => { let v; Object.defineProperty(window, '__app', { configurable: true, get() { return v; }, set(x) { if (window.__cssAtBoot == null) window.__cssAtBoot = [...document.styleSheets].some(s => { try { return /styles\.css/.test(s.href || '') && s.cssRules.length > 50; } catch (_) { return false; } }); v = x; } }); });
        await ctx.addInitScript(() => { window.__sk = { seen: false, out: false }; new MutationObserver(() => { const e = document.getElementById('skel'); if (e) { window.__sk.seen = true; if (e.classList.contains('skel-out')) window.__sk.out = true; } }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] }); });
        const p = await ctx.newPage();
        p.on('pageerror', e => { if (!opts.stub && !/ResizeObserver loop/.test(e.message)) errs.push(tag + ': page error ' + e.message); });
        return { ctx, p, release, releaseCss };
      };
      // t200u: the skeleton paints before the stylesheet arrives (CSS + app held), the unstyled page stays hidden,
      // and the app only boots once its stylesheet is in
      for (const tab of ['today', 'home']) {
        const { ctx, p, release, releaseCss } = await mk({ hold: true, holdCss: true });
        p.goto(BASE + '?tab=' + tab).catch(() => {});
        await p.waitForFunction(() => { const e = document.getElementById('skel'); return e && e.getBoundingClientRect().height > 0; }, null, { timeout: 15000 }).catch(() => {});
        await sleep(300);
        const a = await p.evaluate(() => { const e = document.getElementById('skel'); if (!e) return null; const t = e.querySelector('.skel-top');
          const vis = el => !!el && getComputedStyle(el).visibility !== 'hidden';
          return { cssIn: [...document.styleSheets].some(s => /styles\.css/.test(s.href || '')), cssOk: document.documentElement.classList.contains('css-ok'), skelVis: vis(e),
            top: t && t.getBoundingClientRect().height, topBg: t && getComputedStyle(t).backgroundColor, bg: getComputedStyle(e).backgroundColor, htmlBg: getComputedStyle(document.documentElement).backgroundColor,
            gate: vis(document.getElementById('authGate')) || vis(document.querySelector('.layout')) || vis(document.querySelector('.topbar')), booted: !!window.__app };
        });
        ok(!!a && a.skelVis, `${tab}: skeleton paints before the stylesheet arrives`, tag);
        if (a) {
          ok(!a.cssOk && !a.booted, `${tab}: (stylesheet and app still held: ${a.cssOk}/${a.booted})`, tag);
          ok(!a.gate, `${tab}: the unstyled page is hidden until its stylesheet is in`, tag);
          ok(a.top >= 54 && a.top <= 56, `${tab}: own top bar (${a.top}px)`, tag);
          ok(a.topBg === (dark ? 'rgb(15, 23, 42)' : 'rgb(17, 24, 39)'), `${tab}: top bar colour (${a.topBg})`, tag);
          ok(dark ? (a.bg === 'rgb(11, 18, 32)' && a.htmlBg === 'rgb(11, 18, 32)') : (a.bg === 'rgb(248, 250, 252)' && a.htmlBg === 'rgb(248, 250, 252)'), `${tab}: page colour before the stylesheet (${a.bg} / ${a.htmlBg})`, tag);
        }
        // (no screenshot here: a held stylesheet keeps the page "loading", which screenshots wait out past the 25 s never-stuck timer)
        releaseCss();
        await p.waitForFunction(() => document.documentElement.classList.contains('css-ok'), null, { timeout: 15000 }).catch(() => {});
        await sleep(200);
        ok(await p.evaluate(() => !!document.getElementById('skel') && !window.__app), `${tab}: skeleton stays after the stylesheet, until the page is drawn`, tag);
        release();
        await p.waitForFunction(() => !document.getElementById('skel'), null, { timeout: 20000 }).catch(() => {});
        ok(await p.evaluate(() => window.__cssAtBoot === true), `${tab}: the app booted with its stylesheet applied`, tag);
        await ctx.close();
      }
      for (const tab of ['today', 'home', 'todo']) {
        const { ctx, p, release } = await mk({ hold: true });
        p.goto(BASE + '?tab=' + tab).catch(() => {});
        await p.waitForSelector('#skel', { timeout: 15000 }).catch(() => {});
        await sleep(400);
        const s = await p.evaluate(() => {
          const e = document.getElementById('skel'); if (!e) return null; const r = e.getBoundingClientRect(); const tb = document.querySelector('.topbar').getBoundingClientRect();
          const blk = e.querySelector('.sk:not(.sk-nav)'); const nav = e.querySelector('.sk-nav').getBoundingClientRect();
          return { tab: e.dataset.tab, top: r.top, tb: tb.bottom, bottom: r.bottom, vh: innerHeight, w: r.width, vw: innerWidth, z: +getComputedStyle(e).zIndex, bg: getComputedStyle(e).backgroundColor,
            blk: getComputedStyle(blk).backgroundColor, anim: getComputedStyle(blk).animationName, cards: e.querySelectorAll('.sk-card').length, cells: e.querySelectorAll('.sk-cell').length, dots: e.querySelectorAll('.sk-dot').length,
            nav: { w: nav.width, h: nav.height, l: nav.left }, skTop: (e.querySelector('.skel-top') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height, tbH: tb.height, appBooted: !!window.__app, aria: e.getAttribute('aria-hidden') };
        });
        ok(!!s, `${tab}: skeleton shows before the app JS has run`, tag);
        if (s) {
          ok(!s.appBooted, `${tab}: (app not booted yet while the skeleton shows)`, tag);
          ok(s.tab === tab, `${tab}: skeleton shaped for ${tab} (${s.tab})`, tag);
          ok(Math.abs(s.top - s.tb) <= 1 && s.bottom >= s.vh - 1 && s.w >= s.vw - 1, `${tab}: covers the page under the top bar (${s.top} vs ${s.tb})`, tag);
          ok(Math.abs(s.skTop - s.tbH) <= 1, `${tab}: its top bar is the real top bar's height (${s.skTop} vs ${s.tbH})`, tag);
          ok(s.aria === 'true', `${tab}: hidden from screen readers`, tag);
          ok(dark ? s.bg === 'rgb(11, 18, 32)' : s.bg === 'rgb(248, 250, 252)', `${tab}: page colour matches the theme (${s.bg})`, tag);
          ok(dark ? s.blk === 'rgb(28, 38, 56)' : s.blk === 'rgb(229, 231, 235)', `${tab}: block colour matches the theme (${s.blk})`, tag);
          ok(s.anim === 'skel-sh', `${tab}: blocks shimmer (${s.anim})`, tag);
          if (tab === 'home' && w >= 768) ok(s.cells === 35, 'home tablet: month grid shape', tag);
          if (tab === 'todo') ok(s.dots === 5, 'todo: to-do rows with circles', tag);
          if (tab === 'today') ok(s.cards >= 2, 'today: Today cards', tag);
          ok(w >= 768 ? (s.nav.w === 92 && s.nav.l === 0) : (s.nav.h === 60), `${tab}: nav placeholder (${w >= 768 ? 'side rail' : 'bottom bar'})`, tag);
          ok(s.z < 70 && s.z > 60, `${tab}: under the update pill (z ${s.z} < 70), over the nav`, tag);
        }
        release();
        const sel = { today: '#todayBody .tc-summary', home: '#calendar .fc-event', todo: '#todoList .todo-row' }[tab];
        await p.waitForSelector(sel, { timeout: 20000 }).catch(() => {});
        await p.waitForFunction(() => !document.getElementById('skel'), null, { timeout: 5000 }).catch(() => {});
        const after = await p.evaluate(s => ({ gone: !document.getElementById('skel'), faded: window.__sk.out, real: !!document.querySelector(s), on: document.documentElement.classList.contains('skel-on') }), sel);
        ok(after.real, `${tab}: real content shows`, tag);
        ok(after.gone && !after.on, `${tab}: skeleton removed once content is in`, tag);
        ok(after.faded, `${tab}: cross-fades out (not a hard cut)`, tag);
        await p.screenshot({ path: `${OUT}/${tag}-${tab}-2-loaded.png` });
        // mid-load picture: same page with the app script held back (a held script keeps the page "loading", which screenshots wait out)
        { const m = await mk({ stub: true }); await m.p.goto(BASE + '?tab=' + tab); await m.p.waitForSelector('#skel'); await sleep(500);
          await m.p.screenshot({ path: `${OUT}/${tag}-${tab}-1-loading-skeleton.png`, animations: 'disabled' }); await m.ctx.close(); }
        // t200u: reopen with the saved copy on this device → the skeleton still covers the wait for the app code, then goes
        await p.reload(); await p.waitForSelector(sel, { timeout: 20000 }).catch(() => {});
        await p.waitForFunction(() => !document.getElementById('skel'), null, { timeout: 5000 }).catch(() => {});
        const re = await p.evaluate(s => ({ seen: window.__sk.seen, gone: !document.getElementById('skel'), real: !!document.querySelector(s) }), sel);
        ok(re.seen && re.gone && re.real, `${tab}: reopen with saved data: skeleton shows, then the real page (${JSON.stringify(re)})`, tag);
        await ctx.close();
      }
      // t200u: search / profile get a plain top bar + nav, gone as soon as the page draws
      for (const t of ['search', 'profile']) { const { ctx, p, release } = await mk({ hold: true }); p.goto(BASE + '?tab=' + t).catch(() => {});
        await p.waitForSelector('#skel', { timeout: 15000 }).catch(() => {}); await sleep(200);
        const g = await p.evaluate(() => { const e = document.getElementById('skel'); return e ? { tab: e.dataset.tab, cards: e.querySelectorAll('.sk-card').length, top: !!e.querySelector('.skel-top'), nav: !!e.querySelector('.sk-nav') } : null; });
        ok(g && g.tab === 'other' && g.cards === 0 && g.top && g.nav, `${t}: plain top bar + nav skeleton (${JSON.stringify(g)})`, tag);
        release(); await p.waitForFunction(() => window.__app, null, { timeout: 20000 }).catch(() => {});
        await p.waitForFunction(() => !document.getElementById('skel'), null, { timeout: 4000 }).catch(() => {});
        ok(await p.evaluate(t => !document.getElementById('skel') && document.body.classList.contains('tab-' + t), t), `${t}: page shows, skeleton gone`, tag); await ctx.close(); }
      // reduced motion: no shimmer; removed without a fade
      { const { ctx, p, release } = await mk({ hold: true, reduce: true }); p.goto(BASE + '?tab=today').catch(() => {});
        await p.waitForSelector('#skel', { timeout: 15000 }).catch(() => {});
        const a = await p.evaluate(() => { const e = document.getElementById('skel'); return e ? [getComputedStyle(e.querySelector('.sk')).animationName, getComputedStyle(e).animationName] : null; });
        ok(a && a[0] === 'none' && a[1] === 'none', `reduced motion: no shimmer, no fade-in (${a})`, tag);
        release(); await p.waitForSelector('#todayBody .tc-summary', { timeout: 20000 }).catch(() => {});
        ok(await p.evaluate(() => !document.getElementById('skel') && !window.__sk.out), 'reduced motion: removed at once (no fade)', tag);
        await ctx.close(); }
      // never stuck: if no page reports in (e.g. a sign-in screen), "any" ends it
      { const { ctx, p, release } = await mk({ hold: true }); p.goto(BASE + '?tab=home').catch(() => {});
        await p.waitForSelector('#skel', { timeout: 15000 }).catch(() => {});
        await p.evaluate(() => window.SandySkel.ready('today')); await sleep(50);
        ok(await p.evaluate(() => !!document.getElementById('skel')), 'another page reporting in does not end Home\'s skeleton', tag);
        await p.evaluate(() => window.SandySkel.ready('any')); await sleep(400);
        ok(await p.evaluate(() => !document.getElementById('skel')), '"any" (sign-in / welcome) ends it', tag);
        release(); await ctx.close(); }
    }
    await br.close();
  }
  console.log(`${n} checks passed`);
  if (errs.length) { console.log('FAIL\n' + errs.join('\n')); process.exit(1); }
  console.log('PASS');
})().catch(e => { console.error(e); process.exit(1); });
