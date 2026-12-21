const assert = require('assert');
const L = require('../src/logic');

const s = L.mergeSettings({ workStart: '09:00', workEnd: '18:00', workdaysOnly: true, gapMin: 0 });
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
const g = new L.Scheduler(L.mergeSettings({ gapMin: 2 }), t0);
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

console.log('All logic tests passed');
