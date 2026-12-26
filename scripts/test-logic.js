const assert = require('assert');
const L = require('../src/logic');

// scheduler tests use fixed intervals (independent of the recommended defaults)
const FIXED = { waterEveryMin: 45, stretchEveryMin: 60, eyesEveryMin: 20, walkEveryMin: 90, postureEveryMin: 60, defaultsVersion: 2 };
const s = L.mergeSettings({ ...FIXED, workStart: '09:00', workEnd: '18:00', workdaysOnly: true, gapMin: 0 });
const mon10 = new Date(2026, 11, 21, 10, 0); // Monday
assert.ok(L.isWorkTime(s, mon10));
assert.ok(!L.isWorkTime(s, new Date(2026, 11, 26, 10, 0)), 'Saturday');
assert.ok(!L.isWorkTime(s, new Date(2026, 11, 21, 20, 0)), 'evening');
assert.ok(L.isWorkTime({ ...s, workStart: '22:00', workEnd: '06:00', workdaysOnly: false }, new Date(2026, 11, 21, 23, 0)), 'night shift');

const M = 60000;
const t0 = mon10.getTime();
const sch = new L.Scheduler(s, t0);
assert.strictEqual(sch.due(t0), null);
assert.strictEqual(sch.due(t0 + 20 * M), 'eyes');
assert.strictEqual(sch.due(t0 + 30 * M), 'posture', 'posture staggered to half its interval');
assert.strictEqual(sch.due(t0 + 45 * M), 'water', 'water has top priority');
sch.complete('water', t0 + 45 * M);
assert.strictEqual(sch.due(t0 + 60 * M), 'stretch');
sch.complete('stretch', t0 + 60 * M);
assert.strictEqual(sch.due(t0 + 61 * M), null, 'stretch also rests eyes and posture');
assert.strictEqual(sch.due(t0 + 90 * M), 'water');
sch.complete('water', t0 + 90 * M);
assert.strictEqual(sch.due(t0 + 90 * M), 'walk');
sch.complete('walk', t0 + 90 * M);
assert.strictEqual(sch.due(t0 + 91 * M), null, 'walk resets everything but water');

// quiet gap between popups
const g = new L.Scheduler(L.mergeSettings({ ...FIXED, gapMin: 2 }), t0);
g.complete('water', t0 + 45 * M);
g.next.eyes = t0;
assert.strictEqual(g.due(t0 + 46 * M, mon10), null, 'quiet gap');
assert.strictEqual(g.due(t0 + 47 * M, mon10), 'posture', 'posture outranks eyes');

// snooze, pause
sch.snooze('eyes', t0 + 100 * M);
assert.strictEqual(sch.next.eyes, t0 + 110 * M);
sch.pause(30, t0);
assert.strictEqual(sch.due(t0 + 25 * M), null);

// idle
const sch2 = new L.Scheduler(s, t0);
assert.ok(!sch2.noteIdle(60, t0 + 19 * M));
assert.ok(sch2.noteIdle(6 * 60, t0 + 19 * M));
assert.strictEqual(sch2.due(t0 + 21 * M), null, 'eye timer restarted after being away');

// disabled types never fire
const off = new L.Scheduler(L.mergeSettings({ enabled: { water: false, stretch: false, eyes: false, walk: false, posture: false } }), t0);
assert.strictEqual(off.due(t0 + 999 * M, mon10), null);
assert.strictEqual(off.upNext(t0), null);

// migration from v1 settings
const mig = L.mergeSettings({ moveEveryMin: 50, enabled: { move: false, water: true } });
assert.strictEqual(mig.stretchEveryMin, 50);
assert.strictEqual(mig.enabled.stretch, false);
assert.ok(!('move' in mig.enabled));

// content
for (const t of L.TYPES) {
  const r = L.buildReminder(t, 0.3);
  assert.ok(r.title && r.message && r.color && r.icon, t);
}
assert.strictEqual(L.buildReminder('eyes').countdown, 20);

// logs, totals, streak, old-format days
const data = { days: {} };
const today = new Date(2026, 11, 21, 12);
L.getDay(data, L.dayKey(today)).water.push({ t: 1, ml: 2000 });
const y = new Date(today); y.setDate(y.getDate() - 1);
data.days[L.dayKey(y)] = { water: [{ t: 1, ml: 2100 }], eyes: 2, move: 3 };
assert.strictEqual(L.streak(data, 2000, today), 2);
const week = L.lastNDays(data, 7, today);
assert.strictEqual(week.length, 7);
assert.strictEqual(week[6].water, 2000);
assert.strictEqual(week[5].breaks, 5);

// ---------- sounds ----------
const snd = L.mergeSettings({});
const noon = new Date(2026, 11, 21, 12);
assert.ok(L.soundAllowed(snd, 'water', noon));
assert.ok(!L.soundAllowed({ ...snd, sound: false }, 'water', noon));
assert.ok(!L.soundAllowed({ ...snd, soundVolume: 0 }, 'water', noon));
assert.ok(!L.soundAllowed(L.mergeSettings({ soundFor: { eyes: false } }), 'eyes', noon));
assert.ok(L.soundAllowed(L.mergeSettings({ soundFor: { eyes: false } }), 'water', noon));
assert.ok(!L.soundAllowed(L.mergeSettings({ soundFor: { nudge: false } }), 'overtime', noon));
const quiet = L.mergeSettings({ quietHours: true, quietStart: '20:00', quietEnd: '08:00' });
assert.ok(L.soundAllowed(quiet, 'water', noon));
assert.ok(!L.soundAllowed(quiet, 'water', new Date(2026, 11, 21, 22)));
assert.ok(!L.soundAllowed(quiet, 'water', new Date(2026, 11, 21, 7)));
assert.strictEqual(L.mergeSettings({ soundVolume: 500 }).soundVolume, 100);
assert.strictEqual(L.mergeSettings({ robotStyle: 'weird' }).robotStyle, 'hoodie');

// ---------- work-hours tracking ----------
{
  const s = L.mergeSettings({ workStart: '09:00', workEnd: '18:00', noBreakWarnMin: 60, idleResetMin: 5 });
  const w = L.emptyWork();
  const at = (h, m = 0) => new Date(2026, 11, 21, h, m).getTime(); // a Monday
  // idle user is not tracked
  assert.strictEqual(L.trackWork(w, s, { idleSec: 600, now: at(9) }), null);
  assert.strictEqual(w.first, null);
  // 59 minutes of work: no nudge yet
  let t = at(9);
  const nudges = [];
  for (let i = 0; i < 59 * 4; i++, t += 15000) { const n = L.trackWork(w, s, { idleSec: 3, now: t }); if (n) nudges.push(n); }
  assert.deepStrictEqual(nudges, []);
  assert.strictEqual(w.first, at(9));
  assert.strictEqual(w.activeSec, 59 * 60);
  // a few more minutes: the no-break nudge fires once
  for (let i = 0; i < 8; i++, t += 15000) { const n = L.trackWork(w, s, { idleSec: 3, now: t }); if (n) nudges.push(n); }
  assert.deepStrictEqual(nudges, ['nobreak']);
  // and not again straight away
  assert.strictEqual(L.trackWork(w, s, { idleSec: 3, now: t }), null);
  // stepping away for 5+ min resets the no-break count but keeps the longest
  L.trackWork(w, s, { idleSec: 400, now: t + 400000 });
  assert.strictEqual(w.sinceBreakSec, 0);
  assert.ok(w.longestNoBreakSec >= 60 * 60);
  // a real break also resets it
  w.sinceBreakSec = 999; L.noteBreak(w); assert.strictEqual(w.sinceBreakSec, 0);
  // locked screen: not active
  const before = w.activeSec;
  L.trackWork(w, s, { idleSec: 0, locked: true, now: at(12) });
  assert.strictEqual(w.activeSec, before);

  // overtime: after 18:00 with a day's work behind you
  const o = L.emptyWork();
  o.activeSec = 7 * 3600; o.first = at(9); o.sinceBreakSec = 0;
  assert.strictEqual(L.trackWork(o, s, { idleSec: 1, now: at(17, 50) }), null);
  assert.strictEqual(L.trackWork(o, s, { idleSec: 1, now: at(18, 5) }), 'overtime');
  assert.strictEqual(o.overtimeSec, 15);
  assert.strictEqual(L.trackWork(o, s, { idleSec: 1, now: at(18, 10) }), null); // waits 30 min
  assert.strictEqual(L.trackWork(o, s, { idleSec: 1, now: at(18, 36) }), 'overtime');
  o.overtimeNudge = 'done';
  assert.strictEqual(L.trackWork(o, s, { idleSec: 1, now: at(19, 30) }), null);
  // a short day (under 1h in hours) doesn't nag about logging off
  const shortDay = L.emptyWork();
  assert.strictEqual(L.trackWork(shortDay, s, { idleSec: 1, now: at(19) }), null);
  // nudges can be switched off
  const off2 = L.emptyWork(); off2.activeSec = 8 * 3600;
  assert.strictEqual(L.trackWork(off2, { ...s, workNudges: false }, { idleSec: 1, now: at(19) }), null);
  // overnight shifts never get the log-off nudge
  assert.ok(!L.afterWorkEnd(L.mergeSettings({ workStart: '22:00', workEnd: '06:00' }), new Date(at(7))));

  // summary + nudge text
  const sum = L.workSummary(w);
  assert.ok(sum.awaySec >= 0 && sum.activeSec > 0);
  const r = L.buildReminder('overtime', 0, { work: '8h 05m' });
  assert.ok(r.message.includes('8h 05m') && r.nudge && r.icon === '🌙');
  const nb = L.buildReminder('nobreak', 0, { streak: '2h 00m' });
  assert.ok(nb.title.includes('2h 00m'));
  assert.strictEqual(L.fmtDur(3900), '1h 05m');
  assert.strictEqual(L.fmtDur(600), '10 min');
}

// old days without a work record still load, and CSV export works
{
  const d = { days: { '2026-12-20': { water: [{ t: 1, ml: 500 }], walk: 1 } } };
  const day = L.getDay(d, '2026-12-21');
  day.work.first = new Date(2026, 11, 21, 9, 0).getTime();
  day.work.last = new Date(2026, 11, 21, 17, 30).getTime();
  day.work.activeSec = 7 * 3600;
  const csv = L.toCSV(d).trim().split('\n');
  assert.strictEqual(csv.length, 3);
  assert.ok(csv[0].startsWith('date,start,end,active_hours'));
  assert.ok(csv[1].startsWith('2026-12-20,,,0.00'));
  assert.ok(csv[2].startsWith('2026-12-21,09:00,17:30,7.00,1.50,0.00'));
  const wk = L.lastNDays(d, 7, new Date(2026, 11, 21, 12));
  assert.strictEqual(wk[6].activeSec, 7 * 3600);
}

console.log('All logic tests passed');

// ---- 1.4: recommended defaults and migration ----
{
  const assert = require('assert');
  const L2 = require('../src/logic');
  const fresh = L2.mergeSettings({});
  assert.strictEqual(fresh.walkEveryMin, 30);
  assert.strictEqual(fresh.eyesEveryMin, 20);
  // untouched old defaults move to the new ones; user-changed values stay
  const old = L2.mergeSettings({ waterEveryMin: 45, walkEveryMin: 90, postureEveryMin: 50, noBreakWarnMin: 120 });
  assert.deepStrictEqual([old.waterEveryMin, old.walkEveryMin, old.postureEveryMin, old.noBreakWarnMin], [60, 30, 50, 90]);
  // once migrated, the user's choice of 90 is kept
  const again = L2.mergeSettings({ ...old, walkEveryMin: 90 });
  assert.strictEqual(again.walkEveryMin, 90);
  for (const t of L2.TYPES) assert.ok(L2.buildReminder(t).why.benefit, t);
  console.log('Recommended defaults tests passed');
}

// ---- greetings ----
{
  const assert = require('assert');
  const L3 = require('../src/logic');
  const at = (h, m = 0) => new Date(2026, 11, 21, h, m); // Monday
  assert.ok(L3.greeting(at(9)).startsWith('Good morning'));
  assert.ok(L3.greeting(at(14)).startsWith('Good afternoon'));
  assert.ok(L3.greeting(at(23)).startsWith('Working late'));
  const s3 = L3.mergeSettings({ workStart: '09:00', workEnd: '18:00' });
  assert.strictEqual(L3.timedMessage(s3, {}, at(13, 5)).key, 'lunch');
  assert.strictEqual(L3.timedMessage(s3, { lunch: true }, at(13, 5)), null);
  assert.strictEqual(L3.timedMessage(s3, {}, at(17, 50)).key, 'wrapup');
  assert.strictEqual(L3.timedMessage(s3, {}, at(11)), null);
  console.log('Greeting tests passed');
}
