// t205u: keyboard-avoidance audit. Every screen where Scott types, on iPhone / iPad (WebKit) and Android phone /
// Android tablet (Chromium), light + dark. A simulated on-screen keyboard shrinks the *visual* viewport the way iOS Safari,
// iPad and Android Chrome do (the layout viewport stays full height, so fixed bars anchored to its bottom sit under the
// keyboard unless the app lifts them). For each field the audit taps it where it sits LOW on the screen (the worst case),
// then checks, after the keyboard is up and again after typing:
//   1. the field (for a textarea: the caret line) is inside the visible area above the keyboard and nothing covers it
//   2. the action bars of that screen (Save / Cancel / Send / Invite) are fully visible just above the keyboard
//   3. the sheet or dialog itself is inside the visible area (not running off the top)
//   4. nothing jumps: the field does not move between 0.5 s and 1 s after the keyboard came up
//   5. when the keyboard goes away the sheet returns to its normal size
//   node tests/keyboard_audit.js BASE [SHOTS_DIR] [device] [only-scenario-substring]      (everything: 7 screens sizes, all fields, ~25 min)
//   tests/keyboard_avoidance.test.js        the portrait phones + tablets (quick set, part of the suite)
//   tests/keyboard_avoidance_short.test.js  iPhone SE and phones on their side (quick set, part of the suite)
//   KB_SET=portrait|short|full  picks the devices and screens; KB_JSON=file writes the failures
// The device keyboard cannot run in a headless browser, so the keyboard is a stand-in visualViewport (same approach as
// keyboard_fields.test.js and tablet_event_save.test.js); every number is checked on the geometry the page really sees.
const PW = require(process.env.PW || '/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const fs = require('fs');
const BASE = process.argv[2] || 'http://127.0.0.1:8871/';
const SHOTS = process.argv[3] || process.env.KB_SHOTS_DEFAULT || '/workspace/shots-kbd/audit'; fs.mkdirSync(SHOTS, { recursive: true });
const onlyDev = process.argv[4] || ''; const onlyScen = process.argv[5] || '';
const OUTJSON = process.env.KB_JSON || '';
const SET = process.env.KB_SET || 'full';
const QUICK = SET !== 'full'; // quick set: the screens most likely to break, light mode (dark only on the iPhone)
let n = 0, fails = 0; const results = [];
const ok = (c, m) => { results.push({ ok: !!c, m }); if (!c) { fails++; console.log('FAIL -', m); } else { n++; console.log('ok -', m); } };
// [name, engine, w, h, keyboard height, extra?]  extras (small phone, phones in landscape) run in light only
const DEV = [['iphone', 'webkit', 393, 852, 336], ['ipad', 'webkit', 820, 1180, 410], ['android-phone', 'chromium', 412, 915, 330], ['android-tablet', 'chromium', 800, 1280, 470],
  ['iphone-se', 'webkit', 375, 667, 291, 1], ['iphone-landscape', 'webkit', 852, 393, 200, 1], ['android-landscape', 'chromium', 915, 412, 210, 1]];
const NOW = '2026-11-03T15:00:00Z';
const LINES = Array.from({ length: 9 }, (_, i) => `Line ${i + 1}: typed while the keyboard is up`);

(async () => {
  const B = {}; const errs = [];
  for (const [name, eng, w, h, KB, extra] of DEV) for (const dark of [false, true]) {
    if (onlyDev && name !== onlyDev) continue;
    if (extra && dark) continue;
    if (SET === 'portrait' && extra) continue;
    if (SET === 'short' && !extra) continue;
    if (QUICK && dark && name !== 'iphone' && name !== 'android-tablet') continue;
    B[eng] = B[eng] || (eng === 'webkit' ? await PW.webkit.launch() : await PW.chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }));
    const tag = `${name}-${dark ? 'dark' : 'light'}`; console.log('#', tag);
    const ctx = await B[eng].newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: eng === 'chromium', hasTouch: true, serviceWorkers: 'block', timezoneId: 'America/Chicago', colorScheme: dark ? 'dark' : 'light' });
    await ctx.route(/\/config\.js(\?|$)/, r => r.fulfill({ contentType: 'application/javascript', body: "window.CALENDAR_CONFIG = { APP_NAME: 'SANDY', SUPABASE_URL: '', SUPABASE_ANON_KEY: '', SITE_URL: '', OWNER_EMAIL: '', GOOGLE_MAPS_API_KEY: '', VAPID_PUBLIC_KEY: '' };" }));
    await ctx.route('**/kbd-mock/invites', r => { const b = JSON.parse(r.request().postData() || '{}');
      const inv = [{ email: 'alex@example.com', status: 'invited', note: 'Alex', firstName: 'Alex', created_at: '2026-10-20T12:00:00Z' }, { email: 'sam@example.com', status: 'invited', note: 'Sam', firstName: 'Sam', created_at: '2026-10-21T12:00:00Z' }, { email: 'jo@example.com', status: 'accepted', note: 'Jo', firstName: 'Jo', created_at: '2026-10-22T12:00:00Z' }];
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b.action === 'list' ? { invites: inv } : { ok: true }) }); });
    await ctx.addInitScript(d => {
      if (!sessionStorage.getItem('__i')) { sessionStorage.setItem('__i', '1'); localStorage.clear(); localStorage.setItem('sandy.welcome.off', '1'); localStorage.setItem('sandy.tour.off', '1'); if (d) localStorage.setItem('sandy.theme', 'dark'); }
      const fake = new EventTarget(); let kb = 0, pan = 0;
      Object.defineProperty(fake, 'height', { get: () => innerHeight - kb }); Object.defineProperty(fake, 'width', { get: () => innerWidth });
      Object.defineProperty(fake, 'offsetTop', { get: () => pan });
      for (const k of ['offsetLeft', 'pageTop', 'pageLeft']) Object.defineProperty(fake, k, { get: () => 0 }); Object.defineProperty(fake, 'scale', { get: () => 1 });
      try { Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => fake }); } catch (_) {}
      window.__kb = (hh, pp) => { kb = hh; pan = pp || 0; fake.dispatchEvent(new Event('resize')); if (pan) fake.dispatchEvent(new Event('scroll')); };
      const TXT = 'textarea, input:not([type]), input[type=text], input[type=search], input[type=email], input[type=number], input[type=url], input[type=tel]';
      document.addEventListener('focusin', e => { if (e.target.matches && e.target.matches(TXT)) setTimeout(() => window.__kb(window.__KB || 0, 0), 60); });
      document.addEventListener('focusout', () => setTimeout(() => { const a = document.activeElement; if (!(a && a.matches && a.matches(TXT))) window.__kb(0, 0); }, 30));
    }, dark);
    const p = await ctx.newPage(); p.on('pageerror', e => { if (!/ResizeObserver loop/.test(e.message)) errs.push(`${tag}: ${e.message}`); });
    await p.clock.install({ time: new Date(NOW) });
    await p.goto(BASE + '?view=listWeek'); await p.waitForFunction(() => window.__app && window.Store && window.SandyNav);
    await p.evaluate(kb => { window.__KB = kb; }, KB);
    const sleep = ms => p.waitForTimeout(ms);

    // ---- helpers inside the page ----
    // scroll the field low on its screen (worst case: it is right where the keyboard will cover it)
    const placeLow = sel => p.evaluate(sel => {
      const el = document.querySelector(sel); if (!el) return;
      let sc = null; for (let q = el.parentElement; q; q = q.parentElement) { const o = getComputedStyle(q).overflowY; if ((o === 'auto' || o === 'scroll') && q.scrollHeight > q.clientHeight + 4) { sc = q; break; } }
      const want = innerHeight - 120; const r = el.getBoundingClientRect();
      if (sc) sc.scrollTop += r.bottom - want; else window.scrollBy(0, r.bottom - want);
    }, sel);
    const measure = (sel, bars) => p.evaluate(({ sel, bars }) => {
      const el = document.querySelector(sel); if (!el) return { ok: false, why: 'missing ' + sel };
      if (document.activeElement !== el) return { ok: false, why: 'not focused (' + (document.activeElement && (document.activeElement.id || document.activeElement.tagName)) + ')' };
      const vv = visualViewport, top = vv.offsetTop, bot = vv.offsetTop + vv.height;
      const r = el.getBoundingClientRect(); let y0 = r.top, y1 = r.bottom; const why = [];
      if (el.tagName === 'TEXTAREA') {
        const cs = getComputedStyle(el), m = document.createElement('div');
        m.style.cssText = 'position:absolute;visibility:hidden;left:-9999px;top:0;white-space:pre-wrap;overflow-wrap:break-word;box-sizing:border-box;';
        for (const k of ['width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderStyle', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing']) m.style[k] = cs[k];
        m.textContent = el.value.slice(0, el.selectionEnd); const s = document.createElement('span'); s.textContent = '\u200b'; m.appendChild(s); document.body.appendChild(m);
        y0 = r.top + s.offsetTop - el.scrollTop; y1 = y0 + (s.offsetHeight || 20); m.remove();
        if (y0 < r.top - 2 || y1 > r.bottom + 2) why.push(`caret outside its own box`);
      }
      if (y0 < top - 1 || y1 > bot + 1) why.push(`field ${Math.round(y0)}..${Math.round(y1)} outside visible ${Math.round(top)}..${Math.round(bot)}`);
      const x = Math.min(r.right - 6, r.left + 14), y = Math.max(y0 + 2, Math.min(y1 - 2, (y0 + y1) / 2));
      const hit = document.elementFromPoint(x, Math.min(Math.max(y, 1), innerHeight - 1));
      if (!(hit === el || el.contains(hit) || (hit && hit.closest && hit.closest('label') && hit.closest('label').contains(el)))) why.push(`covered by ${hit && (hit.id || (hit.className && String(hit.className).slice(0, 30)) || hit.tagName)}`);
      for (const bs of bars || []) {
        const b = document.querySelector(bs); if (!b) { why.push(`bar ${bs} missing`); continue; }
        const br = b.getBoundingClientRect(); if (!br.height) { why.push(`bar ${bs} not shown`); continue; }
        if (br.bottom > bot + 1 || br.top < top - 1) why.push(`bar ${bs} ${Math.round(br.top)}..${Math.round(br.bottom)} outside visible ${Math.round(top)}..${Math.round(bot)}`);
        else { const hb = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2); if (!(hb === b || b.contains(hb))) why.push(`bar ${bs} covered by ${hb && (hb.id || String(hb.className).slice(0, 30) || hb.tagName)}`); }
      }
      return { ok: !why.length, why: why.length ? why.join('; ') : `field ${Math.round(y0)}..${Math.round(y1)}, keyboard at ${Math.round(bot)}`, rect: [r.left, r.top] };
    }, { sel, bars });
    const sheetFit = box => p.evaluate(box => { const b = document.querySelector(box); if (!b) return { ok: true, why: 'n/a' }; const r = b.getBoundingClientRect(); const vv = visualViewport;
      const bad = (r.height <= vv.height + 1 || !/auth-card/.test(box)) && (r.top < vv.offsetTop - 1 || r.bottom > vv.offsetTop + vv.height + 1); return { ok: !bad, why: `${box} ${Math.round(r.top)}..${Math.round(r.bottom)} vs visible ${Math.round(vv.offsetTop)}..${Math.round(vv.offsetTop + vv.height)}` }; }, box);
    const shot = async s => {
      await p.evaluate(dk => { const k = document.createElement('div'); k.id = '__kbOverlay'; const h = innerHeight - visualViewport.height;
        k.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${h}px;z-index:2147483647;pointer-events:none;background:${dk ? '#2b2b2e' : '#d1d3d9'};display:flex;align-items:center;justify-content:center;font:600 15px system-ui;color:${dk ? '#9ca3af' : '#4b5563'};border-top:1px solid ${dk ? '#3f3f46' : '#b8bac0'}`;
        k.textContent = `simulated keyboard (${h}px)`; if (h) document.body.appendChild(k); }, dark);
      fs.mkdirSync(`${SHOTS}/${tag}`, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${tag}/${s}.png` }); await p.evaluate(() => { const k = document.getElementById('__kbOverlay'); if (k) k.remove(); }); };
    const blur = async () => { await p.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur()); await sleep(350); };
    // one field: tap low, check, type, check, screenshot, blur
    async function field(scen, sel, o = {}) {
      const label = `${tag}: ${scen} / ${o.label || sel}`;
      if (!(await p.$(sel))) { ok(false, `${label}: field not found`); return; }
      if (!(await p.$eval(sel, e => !!(e.offsetParent || e.getClientRects().length)))) { console.log(`# ${label}: not shown on this screen (skipped)`); return; }
      await p.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur()); await sleep(200);
      if (!o.noPlace) { await placeLow(sel); await sleep(150); }
      await p.locator(sel).tap({ timeout: 4000 }).catch(async e => { await p.evaluate(s => document.querySelector(s).focus(), sel); });
      await sleep(750);
      const m1 = await measure(sel, o.bars); ok(m1.ok, `${label}: visible above the keyboard after tap (${m1.why})`);
      await sleep(450); const m2 = await measure(sel, o.bars);
      if (m1.rect && m2.rect) ok(Math.abs(m1.rect[1] - m2.rect[1]) <= 1.5 && Math.abs(m1.rect[0] - m2.rect[0]) <= 1.5, `${label}: no jump after the keyboard settled (${Math.round(m1.rect[1])} → ${Math.round(m2.rect[1])})`);
      if (o.box) { const f = await sheetFit(o.box); ok(f.ok, `${label}: sheet inside the visible area (${f.why})`); }
      const h0 = o.grow ? await p.$eval(sel, e => e.offsetHeight) : 0;
      if (!o.noType) {
        const txt = o.text != null ? o.text : (o.multi ? LINES.join('\n') : 'Keyboard check');
        if (o.multi) { await p.keyboard.type(txt); } else { await p.keyboard.type(txt); }
        await sleep(550); const m3 = await measure(sel, o.bars); ok(m3.ok, `${label}: still visible while typing${o.multi ? ' ' + LINES.length + ' lines' : ''} (${m3.why})`);
      }
      if (o.grow && h - KB > 300) { const h1 = await p.$eval(sel, e => e.offsetHeight); ok(h1 > h0 + 20 || (await p.$eval(sel, e => e.scrollHeight <= e.clientHeight + 2)), `${label}: grows with the text (${h0} → ${h1}px)`); }
      await shot(`${scen}-${(o.label || sel).replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '')}`);
      await blur();
      if (o.box && o.unfit) { const fit = await p.evaluate(b => { const e = document.querySelector(b); return !!e && (e.classList.contains('kb-fit') || e.style.maxHeight && /px/.test(e.style.maxHeight) && e.classList.contains('kb-fit')); }, o.box); ok(!fit, `${label}: keyboard down → sheet back to normal size`); }
    }
    const goTab = async t => { await p.evaluate(t => SandyNav.go(t), t); await sleep(500); if (t === 'todo') await p.evaluate(() => SandyNav.renderTodo && SandyNav.renderTodo()); await blur(); };
    const closeAll = async () => { await p.evaluate(() => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); if (window.SandyQuickSheet && SandyQuickSheet.isOpen) SandyQuickSheet.close(); const ai = document.getElementById('aiSheet'); if (ai && !ai.hidden) { const c = ai.querySelector('#aiClose, .ai-close, [data-close]'); c && c.click(); } }); await sleep(500); };
    const QS = ['editor', 'daynote', 'todo', 'si', 'settings', 'invites', 'signin']; // quick set (no search page / month picker)
    const S = (name) => (!onlyScen || name.includes(onlyScen)) && (!QUICK || QS.includes(name));
    const EDBARS = ['#eventForm .dialog-actions button[type=submit]'];
    try {
      // ---------- 1. full event editor (new event) ----------
      if (S('editor')) {
        await p.evaluate(() => __app.openEditor(null, null, { start: '2026-11-03T09:00', end: '2026-11-03T10:00' })); await p.waitForSelector('#eventDialog[open]'); await sleep(500);
        for (const [sel, lab, o] of [['#event-title', 'title', {}], ['#fLocation', 'location', {}], ['#event-notes', 'notes', { multi: true }], ])
          await field('editor', sel, { label: lab, bars: EDBARS, box: '#eventDialog', unfit: true, ...o });
        // task kind shows the sub-task box
        await p.evaluate(() => { const r = document.querySelector('#eventForm input[name=kind][value=task]'); if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); r.click && r.click(); } }); await sleep(300);
        await field('editor-task', '#checklistNew', { label: 'subtask', bars: EDBARS, box: '#eventDialog', unfit: true });
        await p.evaluate(() => { const r = document.querySelector('#eventForm input[name=kind][value=event]'); if (r) { r.click(); } }); await sleep(300);
        // custom category + interval number
        await p.evaluate(() => { const s = document.querySelector('#eventDialog select[name=category]'); if (s) { s.value = '__custom'; s.dispatchEvent(new Event('change', { bubbles: true })); } });
        await sleep(200); const cc = await p.$eval('#custom-category', e => !!e.offsetParent).catch(() => false);
        if (cc) await field('editor', '#custom-category', { label: 'custom-category', bars: EDBARS, box: '#eventDialog' });
        await closeAll();
      }
      // ---------- 2. Today's Note on a repeating practice ----------
      if (S('daynote')) {
        const id = await p.evaluate(async () => (await Store.save({ calendar: __app.calendars()[0].id, kind: 'event', category: 'Other', title: 'KB practice', allDay: false, start: '2026-11-03T15:00', end: '2026-11-03T17:00', recurrence: { freq: 'weekly', interval: 1, byWeekday: [2] } })).id);
        await p.evaluate(id => __app.openEditor(id, '2026-11-03'), id); await p.waitForSelector('#eventDialog[open]'); await p.waitForSelector('#dayNoteBox:not([hidden])'); await sleep(500);
        await field('daynote', '#dayNote', { label: 'todays-note', multi: true, bars: EDBARS, box: '#eventDialog', unfit: true });
        await field('daynote', 'textarea[name=event-notes]', { label: 'event-notes', multi: true, bars: EDBARS, box: '#eventDialog' });
        await closeAll();
      }
      // ---------- 3. To-Do: search, quick add, edit sheet ----------
      if (S('todo')) {
        await goTab('todo');
        await field('todo', '#todoSearch', { label: 'search', noPlace: true, text: 'zz' });
        await p.evaluate(() => { const i = document.getElementById('todoSearch'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(300);
        await p.tap('#todoFab'); await p.waitForSelector('#qsSheet.open'); await sleep(600);
        await field('todo-quickadd', '#qsText', { label: 'quick-add', noPlace: true, box: '#qsSheet', bars: ['#qsSend'] });
        await p.evaluate(() => { const d = document.getElementById('qsDesc'); d && d.offsetParent || document.getElementById('qsDescChip')?.click(); }); await sleep(250);
        if (await p.$eval('#qsDesc', e => !!e.offsetParent).catch(() => false)) await field('todo-quickadd', '#qsDesc', { label: 'description', multi: true, noPlace: true, box: '#qsSheet', bars: ['#qsSend'] });
        await p.evaluate(() => SandyQuickSheet.close()); await sleep(500);
        await p.evaluate(async () => { await SandyNav.Inbox.save({ id: crypto.randomUUID(), body: 'KB to-do one', kind: 'task', done: false, calendar: null, categoryId: null }); await SandyNav.Inbox.save({ id: crypto.randomUUID(), body: 'KB inbox note', kind: 'note', done: false, calendar: null, categoryId: null }); SandyNav.go('todo'); SandyNav.renderTodo(); });
        await p.waitForFunction(() => [...document.querySelectorAll('[data-inbox]')].some(x => /KB to-do one/.test(x.textContent)) && [...document.querySelectorAll('[data-inbox]')].some(x => /KB inbox note/.test(x.textContent)), null, { timeout: 5000 }).catch(() => {}); await sleep(300);
        await p.evaluate(() => { const r = [...document.querySelectorAll('[data-inbox]')].find(x => /KB to-do one/.test(x.textContent)); r && r.querySelector('.td-title').click(); });
        if (await p.waitForSelector('#qsSheet.open.qs-editing', { timeout: 3000 }).then(() => true, () => false)) {
          await sleep(500);
          await field('todo-edit', '#qsText', { label: 'title', noPlace: true, box: '#qsSheet' });
          if (await p.$eval('#qsDesc', e => !!e.offsetParent).catch(() => false)) await field('todo-edit', '#qsDesc', { label: 'description', multi: true, noPlace: true, box: '#qsSheet' });
          await p.evaluate(() => SandyQuickSheet.close()); await sleep(500);
        } else ok(false, `${tag}: to-do edit sheet did not open`);
        await p.evaluate(() => { const r = [...document.querySelectorAll('[data-inbox]')].find(x => /KB inbox note/.test(x.textContent)); r && r.querySelector('.td-title').click(); });
        if (await p.waitForSelector('#qsSheet.open.qs-editing', { timeout: 3000 }).then(() => true, () => false)) {
          await sleep(500); const f = await p.evaluate(() => document.getElementById('qsDesc').offsetParent ? '#qsDesc' : '#qsText');
          await field('inbox-note-sheet', f, { label: 'note', multi: true, noPlace: true, box: '#qsSheet' });
          await p.evaluate(() => SandyQuickSheet.close()); await sleep(500);
        }
      }
      // ---------- 4. Search page + Inbox Note dialog ----------
      if (S('search')) {
        await goTab('search');
        await field('search', '#searchBox', { label: 'search', noPlace: true });
        await p.fill('#searchBox', 'KB'); await sleep(500); await blur();
        await p.evaluate(async () => { if (!(await SandyNav.Inbox.list?.().then(l => l.some(x => /KB inbox note/.test(x.body))).catch(() => false))) await SandyNav.Inbox.save({ id: crypto.randomUUID(), body: 'KB inbox note', kind: 'note', done: false, calendar: null, categoryId: null }); });
        await p.fill('#searchBox', 'KB inbox'); await sleep(600); await blur();
        await p.evaluate(() => { const b = document.querySelector('.sr-item[data-inbox]'); b && b.click(); });
        if (await p.waitForSelector('#ibBody', { timeout: 3000 }).then(() => true, () => false)) {
          await sleep(400); await field('search', '#ibBody', { label: 'inbox-note-dialog', multi: true, noPlace: true, box: 'dialog.inbox-dlg' });
          await closeAll();
        } else ok(false, `${tag}: Search did not open the inbox Note dialog`);
      }
      // ---------- 5. SI chat ----------
      if (S('si')) {
        await goTab('today');
        await p.click('#aiBtn'); await p.waitForSelector('#aiSheet:not([hidden])'); await sleep(600);
        await field('si', '#aiText', { label: 'chat', noPlace: true, box: '#aiSheet', bars: ['#aiSend, #aiForm button[type=submit], .ai-send'], multi: true });
        await closeAll();
      }
      // ---------- 6. Settings (Profile) ----------
      if (S('settings')) {
        await goTab('profile');
        await field('settings', '#homeAddr', { label: 'home-address', text: '123 Main St', bars: ['#homeSave'] });
        await p.evaluate(() => document.getElementById('manageCalsBtn') && document.getElementById('manageCalsBtn').click()); await sleep(600);
        if (await p.$('dialog.cal-dlg[open]')) {
          await p.evaluate(() => { const b = document.querySelector('dialog.cal-dlg .cal-item'); b && b.click(); }); await sleep(350);
          if (await p.$eval('dialog.cal-dlg .cn', e => !!e.offsetParent).catch(() => false)) await field('settings-calendars', 'dialog.cal-dlg .cn', { label: 'calendar-name', box: 'dialog.cal-dlg' });
          await p.evaluate(() => { const b = document.querySelector('dialog.cal-dlg #calAddBtn'); b && b.click(); }); await sleep(350);
          if (await p.$eval('dialog.cal-dlg #ncName', e => !!e.offsetParent).catch(() => false)) await field('settings-calendars', 'dialog.cal-dlg #ncName', { label: 'new-calendar', box: 'dialog.cal-dlg' });
          else ok(false, `${tag}: calendars dialog has no visible new-calendar field`);
          await closeAll();
        } else ok(false, `${tag}: Calendars dialog did not open`);
        // categories (To-Do page button)
        await goTab('todo'); await p.evaluate(() => document.getElementById('todoCatsBtn') && document.getElementById('todoCatsBtn').click()); await sleep(700);
        if (await p.$('dialog.cats-dlg[open] #catName')) { await field('settings-categories', 'dialog.cats-dlg #catName', { label: 'new-category', box: 'dialog.cats-dlg' }); await closeAll(); }
        else console.log(`# ${tag}: categories dialog unavailable in local mode (skipped)`);
        // Review search (Today > Review) lives in a <details>
        await goTab('profile');
        await p.evaluate(() => { const s = document.getElementById('reviewSection'); }); 
      }
      // ---------- 7. Invites + Feedback ----------
      if (S('invites')) {
        await goTab('profile');
        await p.evaluate(() => { window.CALENDAR_CONFIG.INVITES_ENDPOINT = location.origin + '/kbd-mock/invites'; SandyLaunch.openInvites({ sb: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } }, toast: () => {} }); });
        await sleep(900);
        await field('invites', '#invEmail', { label: 'email', box: 'dialog.inv-dlg', bars: ['#invGo'], noPlace: true });
        await field('invites', '#invName', { label: 'first-name', box: 'dialog.inv-dlg', bars: ['#invGo'], noPlace: true });
        if (await p.$('dialog.inv-dlg .inv-name')) await field('invites', 'dialog.inv-dlg .inv-name', { label: 'row-first-name', box: 'dialog.inv-dlg' });
        await closeAll();
        await p.evaluate(() => SandyLaunch.openFeedback({ sb: { from: () => ({ insert: async () => ({}) }) }, toast: () => {} })); await sleep(700);
        await blur();
        await field('feedback', '#fbBody', { label: 'feedback', multi: true, box: 'dialog.fb-dlg', bars: ['#fbSend'], noPlace: true, grow: true, text: LINES.join('\n') });
        await closeAll();
        await p.evaluate(() => { const d = document.createElement('dialog'); d.className = 'acct-del'; d.innerHTML = '<form method="dialog"><h2>Delete my account</h2><label>Type your email exactly to confirm:<input id="delEmail" autocomplete="off" placeholder="qa@example.com"></label><div class="dialog-actions"><span class="spacer"></span><button value="cancel" formnovalidate>Cancel</button><button class="danger" id="delGo">Delete</button></div></form>'; document.body.appendChild(d); d.showModal(); }); await sleep(400);
        await closeAll();
      }
      // ---------- 8. sign-in gate ----------
      if (S('signin')) {
        await p.evaluate(() => { document.getElementById('authGate').hidden = false; document.getElementById('authCodeForm').hidden = true; document.getElementById('authForm').hidden = false; }); await sleep(300);
        await field('signin', '#authEmail', { label: 'email', text: 'qa@example.com', bars: ['#authForm button[type=submit]'], box: '.auth-card', noPlace: false });
        await p.evaluate(() => { document.getElementById('authForm').hidden = true; document.getElementById('authCodeForm').hidden = false; }); await sleep(300);
        await field('signin', '#authCode', { label: 'code', text: '1234', bars: ['#authCodeBtn'], box: '.auth-card' });
        await p.evaluate(() => { document.getElementById('authGate').hidden = true; }); await sleep(200);
      }
      // ---------- 9. month picker year ----------
      if (S('monthpick')) {
        await goTab('home'); await p.evaluate(() => { const t = document.querySelector('.fc-toolbar-title, #titleBtn, [aria-haspopup=dialog]'); t && t.click(); }); await sleep(500);
        if (await p.$('#mpYear')) { await field('monthpick', '#mpYear', { label: 'year', text: '2027', noPlace: true }); await closeAll(); }
      }
    } catch (e) { ok(false, `${tag}: scenario crashed: ${String(e.message).split('\n')[0]}`); }
    await ctx.close();
  }
  for (const b of Object.values(B)) await b.close();
  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  if (OUTJSON) fs.writeFileSync(OUTJSON, JSON.stringify(results.filter(r => !r.ok), null, 1));
  console.log(`\n${n} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
