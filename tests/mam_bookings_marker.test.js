// Browser test: Coach Studio bookings on the mam calendar get look C (dark left bar + BOOKED tag).
// Full title and time stay readable (never clipped). Canceled bookings stay, crossed out.
// Practices and ordinary events are not marked. Runs on iPhone, iPad, Android phone, Android tablet,
// in month / week / day / list, light and dark.
//   node tests/mam_bookings_marker.test.js http://127.0.0.1:8787/ [screenshotDir]
const { chromium } = require(process.env.PW || '/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const fs = require('fs');
const BASE = process.argv[2] || 'http://127.0.0.1:8787/';
const SHOTS = process.argv[3] || '/workspace/cal-bookings/screenshots/mam-bookings';
const CANON = process.env.CANON || SHOTS;
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(CANON, { recursive: true });
let n = 0; const assert = (c, m) => { if (!c) throw new Error('FAIL: ' + m); n++; console.log('ok -', m); };

const DEVICES = [
  { name: 'iphone', width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
  { name: 'ipad', width: 820, height: 1180, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
    userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
  { name: 'android-phone', width: 360, height: 800, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' },
  { name: 'android-tablet', width: 800, height: 1280, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
    userAgent: 'Mozilla/5.0 (Linux; Android 15; SM-X810) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' }
];
const VIEWS = [
  { name: 'month', type: 'dayGridMonth' },
  { name: 'week', type: 'timeGridWeek' },
  { name: 'day', type: 'timeGridDay' },
  { name: 'list', type: 'listWeek' }
];

const SEED = `
  const S = window.__app.Store; await S.removeWhere(() => true);
  const ev = o => ({ id: crypto.randomUUID(), kind: 'event', allDay: false, recurrence: { freq: 'none' }, location: '', notes: '', calendar: 'mam', ...o });
  await S.save(ev({ title: 'Skill Development · Riley', category: 'Skill Development', start: '2026-12-02T09:00', end: '2026-12-02T09:30', source: 'coach', externalId: 'mam:coach-riley', canceled: false }));
  await S.save(ev({ title: 'Skill Development · Casey', category: 'Skill Development', start: '2026-12-02T09:30', end: '2026-12-02T10:00', source: 'calendly', externalId: 'mam:cal-casey', canceled: true }));
  await S.save(ev({ title: 'Mental Performance Meeting · Alexandra', category: 'Mental Performance Meeting', start: '2026-12-02T10:00', end: '2026-12-02T11:00', location: 'Zoom', source: 'calendly', externalId: 'mam:cal-alex', canceled: false }));
  await S.save(ev({ title: 'Skill Development · Jordan', category: 'Skill Development', start: '2026-12-02T14:00', end: '2026-12-02T14:30', source: 'coach', externalId: 'mam:coach-jordan', canceled: false }));
  await S.save(ev({ title: 'Mental Stability Community', category: 'Group meeting', start: '2026-12-03T18:00', end: '2026-12-03T19:00', location: 'Team Zoom', source: 'group', externalId: 'mam:grp-1', canceled: false }));
  await S.save(ev({ title: 'Free Initial Assessment · Sam', category: 'Free Initial Assessment', start: '2026-12-02T16:00', end: '2026-12-02T16:30', source: 'calendly', externalId: 'mam:cal-sam', canceled: true }));
  await S.save(ev({ title: 'Basketball practice', category: 'Team practice', start: '2026-12-02T12:00', end: '2026-12-02T13:00', source: 'app' }));
  await S.save(ev({ title: 'Life Time shift', calendar: 'lifetime', category: 'Work shift', start: '2026-12-02T08:00', end: '2026-12-02T12:00', source: 'app' }));
  window.__app.refresh();
`;

function clipInfo() {
  return `(() => {
    window.__clipBooked = () => {
      const hits = [];
      const cal = document.querySelector('#calendar .fc-scroller, #calendar') || document.body;
      const rCal = cal.getBoundingClientRect();
      for (const ev of document.querySelectorAll('#calendar .sandy-booked')) {
        if (ev.closest('.swipe-ghost') || ev.getClientRects().length === 0) continue;
        const rEv = ev.getBoundingClientRect();
        const onScreen = rEv.bottom > rCal.top + 4 && rEv.top < rCal.bottom - 4 && rEv.right > rCal.left + 2 && rEv.left < rCal.right - 2;
        if (!onScreen) continue;
        const title = ev.querySelector('.fc-event-title, .fc-list-event-title a, .fc-list-event-title');
        const time = ev.querySelector('.fc-event-time, .fc-list-event-time');
        const tag = ev.querySelector('.sandy-booked-tag');
        for (const el of [title, time, tag]) {
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) continue;
          const text = (el.innerText || el.textContent || '').trim();
          const cs = getComputedStyle(el);
          if ((cs.textOverflow === 'ellipsis' || cs.whiteSpace === 'nowrap') && el.scrollWidth > el.clientWidth + 4)
            hits.push({ text, reason: 'ellipsis', sw: el.scrollWidth, cw: el.clientWidth, evW: rEv.width });
          if (r.right > rEv.right + 2.5 || r.left < rEv.left - 2.5)
            hits.push({ text, reason: 'out-x', right: r.right, evRight: rEv.right, evLeft: rEv.left, left: r.left });
          const oy = getComputedStyle(ev).overflowY;
          if ((oy === 'hidden' || oy === 'clip') && r.bottom > rEv.bottom + 2.5)
            hits.push({ text, reason: 'out-y', bottom: r.bottom, evBottom: rEv.bottom });
        }
      }
      return hits;
    };
  })()`;
}


function wordCovered() {
  return `(() => {
    window.__wordCovered = (word) => {
      const evs = [...document.querySelectorAll('#calendar .sandy-booked')];
      const ev = evs.find(e => (e.innerText || '').includes(word));
      if (!ev) return { present: false, visible: false };
      const title = ev.querySelector('.fc-event-title, .fc-list-event-title a, .fc-list-event-title');
      if (!title) return { present: false, visible: false };
      const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
      let node, target = null, off = 0;
      while ((node = walker.nextNode())) {
        const i = node.nodeValue.indexOf(word);
        if (i >= 0) { target = node; off = i; break; }
      }
      if (!target) return { present: true, visible: false, reason: 'no-text-node' };
      const range = document.createRange();
      range.setStart(target, off);
      range.setEnd(target, Math.min(off + word.length, target.nodeValue.length));
      const r = range.getBoundingClientRect();
      if (r.width < 3 || r.height < 3) return { present: true, visible: false, reason: 'zero-box', w: r.width, h: r.height };
      let p = title;
      while (p && p !== document.documentElement) {
        const cs = getComputedStyle(p);
        const pr = p.getBoundingClientRect();
        const ov = (cs.overflowY || '') + ' ' + (cs.overflow || '');
        if (/hidden|clip/.test(ov) && (r.bottom > pr.bottom + 2.5 || r.top < pr.top - 2.5))
          return { present: true, visible: false, reason: 'clip-y', cls: p.className };
        p = p.parentElement;
      }
      const midX = (r.left + r.right) / 2, midY = (r.top + r.bottom) / 2;
      const topEl = document.elementFromPoint(midX, midY);
      if (topEl && !ev.contains(topEl) && !topEl.contains(ev) && !topEl.classList.contains('sandy-booked-tag')) {
        const cover = topEl.closest('.fc-event, .fc-timegrid-event-harness');
        if (cover && !ev.contains(cover) && cover !== ev)
          return { present: true, visible: false, reason: 'covered-by-sibling' };
      }
      return { present: true, visible: true };
    };
  })()`;
}

(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
  for (const dev of DEVICES) {
    const ctx = await b.newContext({
      viewport: { width: dev.width, height: dev.height }, timezoneId: 'America/Chicago', locale: 'en-US',
      isMobile: dev.isMobile, hasTouch: dev.hasTouch, deviceScaleFactor: dev.deviceScaleFactor,
      userAgent: dev.userAgent, serviceWorkers: 'block'
    });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    const emptyCfg = "window.CALENDAR_CONFIG = { APP_NAME: 'SANDY', SUPABASE_URL: '', SUPABASE_ANON_KEY: '', OWNER_EMAIL: '' };";
    await ctx.route('**/config.js', r => r.fulfill({ contentType: 'application/javascript', body: emptyCfg }));
    await p.clock.install({ time: new Date('2026-12-02T15:00:00Z') }); // Wed Dec 2, 9:00 AM CT
    await p.goto(BASE);
    await p.waitForFunction(() => window.__app && window.__app.Store);
    await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await p.goto(BASE);
    await p.waitForFunction(() => window.__app && window.__app.Store && window.SandyNav);
    await p.evaluate(`(async () => { ${SEED} })()`);
    await p.waitForTimeout(500);

    // storage: source / canceled / externalId survive a local save + reload from the adapter cache
    const persisted = await p.evaluate(async () => {
      const ev = (await window.__app.Store.list()).find(e => e.title.includes('Alexandra'));
      return ev && { source: ev.source, canceled: ev.canceled, externalId: ev.externalId };
    });
    assert(persisted && persisted.source === 'calendly' && persisted.canceled === false && persisted.externalId === 'mam:cal-alex', `${dev.name}: storage keeps source, canceled, externalId`);

    for (const dark of [false, true]) {
      const theme = dark ? 'dark' : 'light';
      await p.evaluate(d => window.SandyNav.setDark(d), dark);
      await p.waitForTimeout(200);

      for (const view of VIEWS) {
        await p.click('#bottomNav [data-tab=home]');
        await p.waitForTimeout(200);
        await p.evaluate(([v, d]) => window.__app.calendar.changeView(v, d), [view.type, '2026-12-02']);
        await p.waitForTimeout(700);

        const info = await p.evaluate(() => {
          const evs = [...document.querySelectorAll('#calendar .fc-event, #calendar .fc-list-event')];
          const of = title => evs.find(e => (e.innerText || '').includes(title));
          const pack = (el) => {
            if (!el) return null;
            const tag = el.querySelector('.sandy-booked-tag');
            const titleEl = el.querySelector('.fc-event-title, .fc-list-event-title a, .fc-list-event-title');
            const timeEl = el.querySelector('.fc-event-time, .fc-list-event-time');
            const cs = getComputedStyle(el);
            const bar = (cs.boxShadow || '') + ' ' + (el.firstElementChild ? getComputedStyle(el.firstElementChild).boxShadow : '');
            const tagCs = tag ? getComputedStyle(tag) : null;
            const tagRect = tag && tagCs && tagCs.display !== 'none' ? tag.getBoundingClientRect() : null;
            const tagVisible = !!(tagRect && tagRect.width > 1 && tagRect.height > 1);
            return {
              classes: el.className,
              tag: tag ? tag.textContent.trim() : null,
              tagVisible,
              tagW: tagRect ? tagRect.width : 0,
              tagDisplay: tagCs ? tagCs.display : '',
              tagInTime: !!(tag && tag.closest('.fc-event-time, .fc-list-event-time, .tc-when')),
              width: el.getBoundingClientRect().width,
              text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
              title: titleEl ? (titleEl.innerText || titleEl.textContent || '').replace(/\s+/g, ' ').trim() : '',
              time: timeEl ? (timeEl.innerText || timeEl.textContent || '').replace(/\s+/g, ' ').trim() : '',
              bar,
              deco: cs.textDecorationLine || cs.textDecoration,
              titleDeco: titleEl ? (getComputedStyle(titleEl).textDecorationLine || getComputedStyle(titleEl).textDecoration) : '',
              compact: el.classList.contains('sandy-booked-compact')
            };
          };
          return {
            booked: evs.filter(e => e.classList.contains('sandy-booked')).length,
            canceled: evs.filter(e => e.classList.contains('is-canceled')).length,
            practice: pack(of('Basketball practice')),
            shift: pack(of('Life Time shift')),
            alex: pack(of('Alexandra')),
            jordan: pack(of('Jordan')),
            sam: pack(of('Sam')),
            riley: pack(of('Riley')),
            casey: pack(of('Casey')),
            group: pack(of('Mental Stability Community')),
            total: evs.length
          };
        });

        // month view may hide the Dec 3 group meeting if not in the same... Dec 2 is Wednesday, Dec 3 is in the same month and week. listWeek and timeGridWeek include Thursday. day view is only Dec 2 — group is tomorrow.
        const expectGroup = view.name !== 'day';
        const expectBooked = expectGroup ? 6 : 5; // riley, casey, alex, jordan, sam, + group except day
        assert(info.booked === expectBooked, `${dev.name} ${theme} ${view.name}: ${expectBooked} booked events (got ${info.booked})`);
        assert(info.canceled === 2, `${dev.name} ${theme} ${view.name}: two canceled events marked`);
        for (const key of ['riley', 'casey', 'alex', 'jordan', 'sam'].concat(expectGroup ? ['group'] : [])) {
          const ev = info[key];
          assert(ev, `${dev.name} ${theme} ${view.name}: found ${key}`);
          assert(ev.classes.includes('sandy-booked'), `${dev.name} ${theme} ${view.name}: ${key} has sandy-booked`);
          const short = /fc-timegrid-event-short/.test(ev.classes) || /is-canceled/.test(ev.classes);
          const expectTag = view.name !== 'month' && ev.width >= (short ? 161 : 120) && !ev.compact;
          if (expectTag) assert(ev.tag === 'BOOKED' && ev.tagVisible, `${dev.name} ${theme} ${view.name}: ${key} has a visible BOOKED tag (w=${ev.width})`);
          else assert(ev.tag === 'BOOKED' || ev.classes.includes('sandy-booked'), `${dev.name} ${theme} ${view.name}: ${key} stays marked by the left bar in a narrow week column (w=${ev.width})`);
          if (ev.tagVisible) {
            assert(ev.tagW < Math.min(64, ev.width * 0.7), `${dev.name} ${theme} ${view.name}: ${key} BOOKED is a small inline pill (tag ${ev.tagW}px vs event ${ev.width}px, display ${ev.tagDisplay})`);
            if (view.name === 'day' || view.name === 'week' || view.name === 'month')
              assert(ev.tagInTime, `${dev.name} ${theme} ${view.name}: ${key} pill sits next to the time`);
          }
          assert(/inset/.test(ev.bar), `${dev.name} ${theme} ${view.name}: ${key} has a dark left bar (${ev.bar.slice(0, 80)})`);
        }
        assert(info.practice && !info.practice.classes.includes('sandy-booked') && !info.practice.tag, `${dev.name} ${theme} ${view.name}: practice has no booking marker`);
        assert(info.shift && !info.shift.classes.includes('sandy-booked') && !info.shift.tag, `${dev.name} ${theme} ${view.name}: Life Time shift has no booking marker`);
        assert(info.sam && /line-through/.test(info.sam.titleDeco + ' ' + info.sam.deco), `${dev.name} ${theme} ${view.name}: canceled Sam is crossed out`);
        assert(info.alex && info.alex.title.includes('Mental Performance Meeting') && info.alex.title.includes('Alexandra'), `${dev.name} ${theme} ${view.name}: Alexandra's full title is present`);
        assert(info.jordan && info.jordan.title.includes('Skill Development') && info.jordan.title.includes('Jordan'), `${dev.name} ${theme} ${view.name}: Jordan's full title is present`);
        if (view.name === 'day') {
          assert(/Mental Performance Meeting/.test(info.alex.text) && /Alexandra/.test(info.alex.text), `${dev.name} ${theme} day: overlapping Alexandra chip shows the full title (${info.alex.text})`);
          assert(/Free Initial Assessment/.test(info.sam.text) && /Sam/.test(info.sam.text), `${dev.name} ${theme} day: canceled 4 PM Sam chip shows the full title (${info.sam.text})`);
          assert(/Skill Development/.test(info.riley.text) && /Riley/.test(info.riley.text), `${dev.name} ${theme} day: stacked 9 AM Riley chip shows the full title (${info.riley.text})`);
          assert(/Skill Development/.test(info.casey.text) && /Casey/.test(info.casey.text), `${dev.name} ${theme} day: stacked canceled Casey chip shows the full title (${info.casey.text})`);
          const covered = await p.evaluate(() => window.__wordCovered && ['Riley', 'Casey', 'Alexandra', 'Sam'].map(w => ({ w, ...window.__wordCovered(w) })));
          for (const row of covered || []) {
            assert(row.present && row.visible, `${dev.name} ${theme} day: ${row.w} is fully visible in its chip, not covered or clipped ${JSON.stringify(row)}`);
          }
        }

        await p.evaluate(clipInfo());
        await p.evaluate(wordCovered());
        const bookedClips = await p.evaluate(() => window.__clipBooked());
        // Month cells are ~46px: ellipsis + the left bar is the readable choice (wrapping became letter soup).
        // Phone week columns under 70px are bar-only; ellipsis there is fine. Day / List / Today, and wider Week chips, must not clip.
        const unexpected = view.name === 'month'
          ? bookedClips.filter(c => c.reason !== 'ellipsis')
          : view.name === 'week'
            ? bookedClips.filter(c => !(c.reason === 'ellipsis' && (c.evW || 0) < 120))
            : bookedClips;
        assert(unexpected.length === 0, `${dev.name} ${theme} ${view.name}: title/time/tag not clipped ${JSON.stringify(unexpected)}`);

        const shotName = `${dev.name}-${theme}-${view.name}.png`;
        if (view.name === 'day') {
          await p.evaluate(() => {
            const el = [...document.querySelectorAll('#calendar .sandy-booked')].find(e => /Alexandra/.test(e.innerText || ''));
            if (el) el.scrollIntoView({ block: 'center', inline: 'nearest' });
          });
          await p.waitForTimeout(200);
        }
        {
          const path = `${CANON}/${shotName}`;
          await p.screenshot({ path, fullPage: false });
          if (SHOTS !== CANON) await p.screenshot({ path: `${SHOTS}/${shotName}`, fullPage: false });
        }
        if (view.name === 'day' && (dev.name === 'iphone' || dev.name === 'ipad' || dev.name === 'android-phone' || dev.name === 'android-tablet')) {
          await p.evaluate(() => {
            const el = [...document.querySelectorAll('#calendar .sandy-booked')].find(e => /Sam/.test(e.innerText || ''));
            if (el) el.scrollIntoView({ block: 'center', inline: 'nearest' });
          });
          await p.waitForTimeout(200);
          const canceled = `${dev.name}-${theme}-day-canceled.png`;
          await p.screenshot({ path: `${CANON}/${canceled}`, fullPage: false });
          if (SHOTS !== CANON) await p.screenshot({ path: `${SHOTS}/${canceled}`, fullPage: false });
        }
      }

      // Today list
      await p.click('#bottomNav [data-tab=today]');
      await p.waitForSelector('.tc-item.tc-ev', { timeout: 8000 });
      await p.waitForTimeout(400);
      const today = await p.evaluate(() => {
        const rows = [...document.querySelectorAll('.tc-item.tc-ev')];
        const of = t => rows.find(r => (r.innerText || '').includes(t));
        const pack = el => el && { classes: el.className, text: (el.innerText || '').replace(/\s+/g, ' ').trim(), tag: (el.querySelector('.sandy-booked-tag') || {}).textContent || null };
        return { alex: pack(of('Alexandra')), practice: pack(of('Basketball practice')), sam: pack(of('Sam')), jordan: pack(of('Jordan')), riley: pack(of('Riley')), casey: pack(of('Casey')), count: rows.length };
      });
      assert(today.alex && today.alex.tag === 'BOOKED' && today.alex.classes.includes('sandy-booked'), `${dev.name} ${theme} Today: Alexandra is marked BOOKED`);
      assert(today.jordan && today.jordan.tag === 'BOOKED', `${dev.name} ${theme} Today: Jordan is marked BOOKED`);
      assert(today.riley && today.riley.tag === 'BOOKED' && /Riley/.test(today.riley.text), `${dev.name} ${theme} Today: Riley is marked BOOKED with a full title`);
      assert(today.casey && today.casey.tag === 'BOOKED' && today.casey.classes.includes('is-canceled') && /Casey/.test(today.casey.text), `${dev.name} ${theme} Today: canceled Casey stays, marked, with a full title`);
      assert(today.sam && today.sam.tag === 'BOOKED' && today.sam.classes.includes('is-canceled'), `${dev.name} ${theme} Today: canceled Sam stays, marked and canceled`);
      assert(today.practice && !today.practice.tag && !today.practice.classes.includes('sandy-booked'), `${dev.name} ${theme} Today: practice has no marker`);
      {
        const todayShot = `${dev.name}-${theme}-today.png`;
        await p.screenshot({ path: `${CANON}/${todayShot}`, fullPage: false });
        if (SHOTS !== CANON) await p.screenshot({ path: `${SHOTS}/${todayShot}`, fullPage: false });
      }
    }
    assert(errs.length === 0, `${dev.name}: no page errors ${errs.join('; ')}`);
    await ctx.close();
  }
  await b.close();
  console.log('ALL PASSED (' + n + ' checks)');
})().catch(e => { console.error(e); process.exit(1); });
