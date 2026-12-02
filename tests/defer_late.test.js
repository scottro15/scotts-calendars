// COS-3: code that isn't needed at startup (snapview.js, push.js, series.js, smartparse.js) lives in the 'late' chunk,
// downloaded after first paint. Checks: not in the startup bundle; loads after 'load'; everything that uses it waits for it
// when a tap comes early (To-Do quick-add sheet + chips + dated save, "This and following" prompt, Sandy Intelligence);
// the service worker still registers; a chunk that can't load doesn't break the app.  iPhone, iPad, Android phone + tablet.
//   node tests/defer_late.test.js BASE [SHOTS]
const PW = require(process.env.PW || '/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const fs = require('fs');
const BASE = process.argv[2] || 'http://127.0.0.1:8793/';
const SHOTS = process.argv[3] || '/tmp/defer-late'; fs.mkdirSync(SHOTS, { recursive: true });
let n = 0; const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); n++; console.log('ok -', m); };
const DEV = [['iphone', 'webkit', 393, 852], ['ipad', 'webkit', 820, 1180], ['android-phone', 'chromium', 412, 915], ['android-tablet', 'chromium', 800, 1280]];
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const B = { webkit: await PW.webkit.launch(), chromium: await PW.chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }) };
  const errs = [];
  const mk = async (eng, w, h, tag, { sw = 'block', gate = null, block = false } = {}) => {
    const ctx = await B[eng].newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: eng === 'chromium', hasTouch: true, serviceWorkers: sw, timezoneId: 'America/Chicago', locale: 'en-US' });
    await ctx.addInitScript(() => {
      if (sessionStorage.getItem('__i')) return; sessionStorage.setItem('__i', '1'); localStorage.clear(); localStorage.setItem('sandy.welcome.off', '1'); localStorage.setItem('sandy.tour.off', '1');
    });
    await ctx.addInitScript(() => {
      window.addEventListener('load', () => { window.__atLoad = { push: !!window.SandyPush, series: !!window.SandySeries, parse: !!window.SandyParse, snap: !!window.SandySnapView }; });
      let ai; Object.defineProperty(window, 'SandyAI', { configurable: true, get: () => ai, set: v => { ai = v; window.__seriesWhenAI = !!window.SandySeries; } });
    });
    if (gate || block) await ctx.route('**/dist/late.js*', async r => { if (block) return r.abort(); await gate.p; return r.continue(); });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(`${tag}: ${e.message}`));
    return { ctx, p };
  };
  const seedWeekly = p => p.evaluate(async () => {
    await Store.removeWhere(() => true);
    const t = new Date(); const y = t.getFullYear(), m = String(t.getMonth() + 1).padStart(2, '0');
    const d0 = new Date(t.getTime() - 21 * 864e5); const ds = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
    const ev = await Store.save({ calendar: 'lifetime', kind: 'event', category: 'Other', title: 'Team practice', allDay: false, start: ds + 'T18:00', end: ds + 'T19:30', recurrence: { freq: 'weekly', interval: 1, byWeekday: [d0.getDay()] } });
    const nx = new Date(d0.getTime() + 14 * 864e5); return { id: ev.id, occ: `${nx.getFullYear()}-${String(nx.getMonth() + 1).padStart(2, '0')}-${String(nx.getDate()).padStart(2, '0')}` };
  });
  try {
    for (const [name, eng, w, h] of DEV) {
      const tag = name; console.log('#', tag);
      // ---- A. startup bundle vs late chunk (normal load) ----
      { const { ctx, p } = await mk(eng, w, h, tag); const reqs = [];
        p.on('request', r => reqs.push(r.url()));
        await p.goto(BASE); await p.waitForFunction(() => window.__app && window.SandyLazy);
        ok(await p.evaluate(() => !!(window.__lazyFiles && window.__lazyFiles.late)), `${tag}: 'late' chunk is configured`);
        ok(await p.evaluate(() => { const a = window.__atLoad; return !!a && !a.push && !a.series && !a.parse && !a.snap; }), `${tag}: push / series / smart-parse / snap view are NOT in the startup bundle`);
        await p.waitForFunction(() => SandyLazy.loaded('late') && SandyLazy.loaded('ai'), null, { timeout: 20000 });
        ok(await p.evaluate(() => !!(window.SandyPush && window.SandySeries && window.SandyParse && window.SandySnapView && SandyPush.mount && SandySeries.firstKey && SandyParse.parse)), `${tag}: after startup the late chunk is in (all four modules)`);
        ok(await p.evaluate(() => window.__seriesWhenAI === true), `${tag}: series.js is already in when Sandy Intelligence starts`);
        ok(reqs.some(u => /dist\/late\.js/.test(u)) && reqs.filter(u => /dist\/late\.js/.test(u)).length === 1, `${tag}: late.js requested once`);
        await ctx.close(); }
      // ---- B/C/E. a tap before the late chunk arrives waits for it, then works ----
      { let rel; const gate = { p: new Promise(r => { rel = r; }) }; const { ctx, p } = await mk(eng, w, h, tag, { gate });
        await p.goto(BASE); await p.waitForFunction(() => window.__app && window.Store && window.SandyNav);
        const sd = await seedWeekly(p); await p.evaluate(() => __app.refresh()); await sleep(1200);
        ok(await p.evaluate(() => !window.SandyParse && !window.SandySeries && !SandyLazy.loaded('late')), `${tag}: late chunk held back (simulated slow network)`);
        // B. To-Do quick add: sheet opens only once smart-parse is in; chips + dated save
        await p.click('[data-tab="todo"]'); await sleep(400);
        const fab = await p.$('#todoFab, .todo-fab, [data-act="quick"], .fab'); ok(!!fab, `${tag}: To-Do add button found`);
        await fab.click({ noWaitAfter: true }); await sleep(900);
        ok(await p.evaluate(() => !document.getElementById('qsText') || !document.getElementById('qsText').offsetParent || !document.querySelector('.qs-sheet.open, #qsSheet.open')), `${tag}: quick-add waits (not half-open without smart-parse)`);
        rel(); await p.waitForFunction(() => window.SandyParse, null, { timeout: 15000 });
        await p.waitForSelector('#qsText', { state: 'visible', timeout: 8000 }); await sleep(700);
        await p.fill('#qsText', 'Call Ana tomorrow at 5pm'); await sleep(500);
        ok((await p.$$('.qa-chip')).length >= 2, `${tag}: smart-parse chips appear in the sheet (${(await p.$$('.qa-chip')).length})`);
        await p.screenshot({ path: `${SHOTS}/${tag}-quick-chips.png` });
        await p.click('#qsSend'); await sleep(900);
        const made = await p.evaluate(async () => (await Store.list()).filter(e => e.title === 'Call Ana'));
        ok(made.length === 1 && made[0].kind === 'task' && /T17:00/.test(made[0].start), `${tag}: saved as a dated to-do at 5 PM, not an undated jot (${made.map(m => m.start)})`);
        await ctx.close(); }
      { let rel; const gate = { p: new Promise(r => { rel = r; }) }; const { ctx, p } = await mk(eng, w, h, tag, { gate });
        await p.goto(BASE); await p.waitForFunction(() => window.__app && window.Store && window.SandyNav);
        const sd = await seedWeekly(p); await p.evaluate(() => __app.refresh()); await sleep(1000);
        // C. editing one date of a series → scope prompt waits for series.js, then offers "This and following"
        await p.evaluate(a => __app.openEditor(a.id, a.occ), sd); await p.waitForSelector('#eventDialog[open]');
        await p.fill('#eventDialog [name=startTime]', '19:00'); await p.fill('#eventDialog [name=endTime]', '20:30');
        await p.click('#eventDialog button[type=submit]'); await sleep(900);
        ok(await p.evaluate(() => !document.querySelector('#scopeDialog[open]')), `${tag}: scope prompt waits while series.js is on its way`);
        rel(); await p.waitForSelector('#scopeDialog[open] #scopeFollowing:not([hidden])', { timeout: 15000 });
        ok(/and after; earlier dates stay/.test(await p.textContent('#scopeFollowingSub')), `${tag}: "This and following" is offered once loaded`);
        await p.click('#scopeFollowing'); await sleep(900);
        const rows = await p.evaluate(async () => (await Store.list()).filter(e => e.title === 'Team practice').length);
        ok(rows === 2, `${tag}: "this and following" split the series into two rows (${rows})`);
        await ctx.close(); }
      // ---- D. late.js can't load: app still works, no errors ----
      { const { ctx, p } = await mk(eng, w, h, tag, { block: true });
        await p.goto(BASE); await p.waitForFunction(() => window.__app && window.Store && window.SandyNav); await sleep(1500);
        await p.click('[data-tab="todo"]'); await sleep(300);
        const fab = await p.$('#todoFab, .todo-fab, [data-act="quick"], .fab'); await fab.click(); await sleep(1500);
        ok(await p.evaluate(() => !!document.getElementById('qsText') && document.getElementById('qsText').offsetParent !== null), `${tag}: quick-add still opens when the late chunk can't load`);
        await ctx.close(); }
      // ---- F. the service worker still registers (it used to be push.js that registered it, 1.5 s after load) ----
      { const { ctx, p } = await mk(eng, w, h, tag, { sw: 'allow' });
        await p.goto(BASE); await p.waitForFunction(() => window.__app && window.SandyLazy);
        const t0 = Date.now(); let reg = false;
        while (Date.now() - t0 < 9000 && !reg) { reg = await p.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())); if (!reg) await sleep(250); }
        ok(reg, `${tag}: service worker registered ${Date.now() - t0} ms after open`);
        await ctx.close(); }
    }
    ok(errs.length === 0, 'no page errors: ' + errs.slice(0, 3).join(' | '));
    console.log(`PASS ${n} checks`);
  } finally { await B.webkit.close(); await B.chromium.close(); }
})().catch(e => { console.error(e.message); process.exit(1); });
