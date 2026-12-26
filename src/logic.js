// Pure logic: settings, daily logs and reminder scheduling. No Electron imports,
// so it can be unit-tested with plain Node.

const TYPES = ['water', 'stretch', 'eyes', 'walk', 'posture'];
// When several are due at once, this order wins.
const PRIORITY = ['water', 'walk', 'stretch', 'posture', 'eyes'];

const DEFAULT_SETTINGS = {
  dailyGoalMl: 2000,
  glassMl: 250,
  bottleMl: 500,
  // Recommended timings (see HEALTH_WHY below for the research behind them)
  waterEveryMin: 60, // a glass an hour ≈ 2 L over a work day
  stretchEveryMin: 60, // hourly active micro-break
  eyesEveryMin: 20, // 20-20-20 rule
  walkEveryMin: 30, // move a few minutes every 30 min of sitting
  postureEveryMin: 45, // change / check position between walks
  snoozeMin: 10,
  gapMin: 2, // minimum quiet time between two different popups
  workStart: '09:00',
  workEnd: '19:00',
  workdaysOnly: true,
  idleResetMin: 5, // being away this long counts as a break for eyes/body
  sound: true,
  launchAtLogin: true,
  chatty: true, // greetings, little moves and tips while idle
  showBuddy: true, // keep the robot sitting on the taskbar between reminders
  buddyX: null, // remembered horizontal position on the taskbar
  enabled: { water: true, stretch: true, eyes: true, walk: true, posture: true },
  robotStyle: 'hoodie', // 'hoodie' (rigged robot in a hoodie) or 'classic' (white robot)
  // sounds
  soundVolume: 70, // 0-100
  soundFor: { water: true, stretch: true, eyes: true, walk: true, posture: true, nudge: true },
  speak: false, // read the reminder out loud with the computer's own voice
  quietHours: false,
  quietStart: '20:00',
  quietEnd: '08:00',
  // work-hours tracking
  workNudges: true, // "time to log off" and "no break for 2 hours" nudges
  noBreakWarnMin: 90,
  defaultsVersion: 2,
};

// Nudges from the work-hours tracker. They use the same speech bubble as breaks.
const NUDGES = ['overtime', 'nobreak'];

const META = {
  water: { name: 'Drink Water', short: 'Hydration', icon: '💧', color: '#3d7be0', dark: '#2a5db5' },
  stretch: { name: 'Stretch', short: 'Stretch', icon: '🧘', color: '#f39a1e', dark: '#d07a08' },
  eyes: { name: 'Eye Break', short: 'Eye Break', icon: '👀', color: '#5cbf2a', dark: '#449a1a' },
  walk: { name: 'Walk', short: 'Walk', icon: '🚶', color: '#8a5cf0', dark: '#6a3fd0' },
  posture: { name: 'Posture', short: 'Posture', icon: '🪑', color: '#e5484d', dark: '#c0343a' },
};

const NUDGE_META = {
  overtime: { name: 'Log off', short: 'Log off', icon: '🌙', color: '#3b4a8c', dark: '#2a3670' },
  nobreak: { name: 'Take a break', short: 'Break', icon: '⏸️', color: '#e5484d', dark: '#c0343a' },
};

// Why each break matters: what it helps reduce, and where that comes from.
// Shown in the speech bubble (benefit) and on the dashboard (both lines).
const HEALTH_WHY = {
  water: {
    benefit: 'Prevents the headaches, tiredness and poor focus that start at just 1–2% dehydration.',
    source: 'Studies on mild dehydration and concentration (Univ. of Connecticut, 2011–2012)',
  },
  stretch: {
    benefit: 'Reduces neck, shoulder and back pain. Active breaks cut new neck pain in office workers from 44% to 17%.',
    source: 'Randomised trial of active breaks in office workers',
  },
  eyes: {
    benefit: 'Reduces digital eye strain: dry or tired eyes, blurry vision and screen headaches.',
    source: '20-20-20 rule, American Optometric Association',
  },
  walk: {
    benefit: 'Lowers blood sugar and blood pressure. 5 min of walking every 30 min cut sugar spikes by 58% vs. sitting all day.',
    source: 'Columbia University study, 2023',
  },
  posture: {
    benefit: 'Eases back, neck and shoulder strain and keeps blood flowing. Change position every 20–30 min.',
    source: 'Cornell University ergonomics (20-8-2 sit-stand-move rule)',
  },
  nobreak: {
    benefit: 'Long unbroken sitting raises blood sugar and blood pressure. A 5-minute walk resets it.',
    source: 'Columbia University study, 2023',
  },
};

// Defaults from before 1.4. A saved value still equal to the old default was never
// changed by the user, so it moves to the new recommended value.
const OLD_DEFAULTS = { waterEveryMin: 45, walkEveryMin: 90, postureEveryMin: 60, noBreakWarnMin: 120 };

// ---------- greetings and idle chatter ----------
function greeting(now = new Date()) {
  const h = now.getHours();
  if (h >= 5 && h < 12) return 'Good morning! ☀️ Let’s have a great day';
  if (h >= 12 && h < 17) return 'Good afternoon! 👋 I’m here for you';
  if (h >= 17 && h < 22) return 'Good evening! 🌆 Don’t work too late';
  return 'Working late? 🌙 Be kind to yourself';
}

// The one timed message that is due now, if any. `said` remembers today's.
function timedMessage(settings, said, now = new Date()) {
  const mins = now.getHours() * 60 + now.getMinutes();
  const [eh, em] = settings.workEnd.split(':').map(Number);
  const end = eh * 60 + em;
  if (!isWorkTime(settings, now)) return null;
  if (!said.lunch && mins >= 13 * 60 && mins < 14 * 60) return { key: 'lunch', text: 'Lunch time! 🍱 Eat away from the screen' };
  if (!said.wrapup && mins >= end - 15 && mins < end) return { key: 'wrapup', text: 'Almost done! 📝 Time to wrap up' };
  return null;
}

const TIPS = [
  'Unclench your jaw 🙂',
  'Drop your shoulders 🤸',
  'Take one slow, deep breath 🌿',
  'Blink a few times 👀',
  'Is your water nearby? 💧',
  'Feet flat on the floor 🦶',
  'You’re doing great 💪',
  'Screen at eye level? 🖥️',
];

const CONTENT = {
  water: {
    title: 'Hydration Break!',
    messages: [
      'Time to drink some water and stay refreshed!',
      'Your brain is about 75% water. Top it up with a glass!',
      'Office AC dries you out. Have a few sips now.',
      'Sip sip hooray! A glass of water keeps the headache away.',
    ],
  },
  stretch: {
    title: 'Stretch Break!',
    messages: [
      'Reach for the sky: interlock your fingers, push your palms up and hold for 10 seconds. Repeat 3 times.',
      'Neck rolls: tilt your ear to your shoulder, then roll your head forward. 5 times each side.',
      'Shoulder shrugs: lift your shoulders to your ears, hold for 2 seconds, then drop. 10 times.',
      'Wrist stretch: hold your arm out, palm up, and gently pull your fingers back for 15 seconds. Then switch hands.',
      'Seated twist: sit tall, hold the back of your chair and twist gently. Hold for 10 seconds each side.',
    ],
  },
  eyes: {
    title: 'Eye Break!',
    messages: [
      'Look at something 20 feet away for 20 seconds. Relax and blink slowly.',
      'Look out of a window or across the room for 20 seconds. Let your eyes relax.',
    ],
    countdown: 20,
  },
  walk: {
    title: 'Walk Break!',
    messages: [
      'Stand up and walk for 3–5 minutes. Refill your water bottle on the way!',
      'Walk to a window and back, or take the stairs for one floor. Even 2 minutes helps.',
      'Time to move! A few minutes of walking now keeps your blood sugar and energy steady.',
    ],
  },
  posture: {
    title: 'Posture Check!',
    messages: [
      'Sit back, relax your shoulders, keep your feet flat and your screen at eye level.',
      'Uncross your legs, straighten your back and drop your shoulders away from your ears.',
      'Chin back, shoulders down, elbows at 90°. Nice and tall!',
    ],
  },
  overtime: {
    title: 'Time to log off!',
    messages: [
      "You've done {work} today. Save your work and call it a day 🌙",
      "{work} of work today. Great job! Time to rest and recharge.",
    ],
  },
  nobreak: {
    title: 'No break for {streak}!',
    messages: [
      "You've been working for {streak} without a real break. Stand up, stretch and walk for 5 minutes.",
      "{streak} non-stop! Your body needs a short walk. Grab some water on the way.",
    ],
  },
};

function mergeSettings(saved) {
  saved = saved || {};
  saved = { ...saved };
  if ((saved.defaultsVersion || 1) < DEFAULT_SETTINGS.defaultsVersion) {
    for (const [k, v] of Object.entries(OLD_DEFAULTS)) if (saved[k] === v) delete saved[k];
    saved.defaultsVersion = DEFAULT_SETTINGS.defaultsVersion;
  }
  const s = { ...DEFAULT_SETTINGS, ...saved };
  const en = { ...(saved.enabled || {}) };
  // migrate settings from v1 (which had a single "move" reminder)
  if (saved.moveEveryMin && !saved.stretchEveryMin) s.stretchEveryMin = saved.moveEveryMin;
  if ('move' in en && !('stretch' in en)) en.stretch = en.move;
  delete en.move;
  delete s.moveEveryMin;
  s.enabled = { ...DEFAULT_SETTINGS.enabled, ...en };
  s.soundFor = { ...DEFAULT_SETTINGS.soundFor, ...(saved.soundFor || {}) };
  s.soundVolume = Math.max(0, Math.min(100, Number(s.soundVolume)));
  if (!Number.isFinite(s.soundVolume)) s.soundVolume = DEFAULT_SETTINGS.soundVolume;
  if (!['hoodie', 'classic'].includes(s.robotStyle)) s.robotStyle = DEFAULT_SETTINGS.robotStyle;
  return s;
}

function dayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function emptyWork() {
  return {
    first: null, // first activity today (ms)
    last: null, // last activity today (ms)
    activeSec: 0, // time at the keyboard
    overtimeSec: 0, // of that, time outside work hours
    sinceBreakSec: 0, // working time since the last real break
    longestNoBreakSec: 0,
    overtimeNudge: null, // null | 'done' | ms when it may show again
    nobreakNext: null, // ms when the no-break nudge may show again
  };
}

function emptyDay() {
  return { water: [], stretch: 0, eyes: 0, walk: 0, posture: 0, skipped: 0, work: emptyWork() };
}

function getDay(data, key = dayKey()) {
  if (!data.days) data.days = {};
  const day = { ...emptyDay(), ...(data.days[key] || {}) };
  day.work = { ...emptyWork(), ...(day.work || {}) };
  data.days[key] = day;
  return day;
}

function getDayRO(data, key) {
  const day = { ...emptyDay(), ...((data.days && data.days[key]) || {}) };
  day.work = { ...emptyWork(), ...(day.work || {}) };
  return day;
}

function totalWater(day) {
  return (day.water || []).reduce((sum, w) => sum + w.ml, 0);
}

function breaksCount(day) {
  return (day.stretch || 0) + (day.eyes || 0) + (day.walk || 0) + (day.posture || 0) + (day.move || 0);
}

function parseHM(hm) {
  const [h, m] = String(hm).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isWorkTime(settings, now = new Date()) {
  const dow = now.getDay();
  if (settings.workdaysOnly && (dow === 0 || dow === 6)) return false;
  const mins = now.getHours() * 60 + now.getMinutes();
  const start = parseHM(settings.workStart);
  const end = parseHM(settings.workEnd);
  if (start === end) return true; // all day
  if (start < end) return mins >= start && mins < end;
  return mins >= start || mins < end; // overnight shift
}

function inWindow(startHM, endHM, now = new Date()) {
  const mins = now.getHours() * 60 + now.getMinutes();
  const start = parseHM(startHM);
  const end = parseHM(endHM);
  if (start === end) return true;
  if (start < end) return mins >= start && mins < end;
  return mins >= start || mins < end;
}

// Should this reminder make a sound? (master switch, per-type switch, quiet hours)
function soundAllowed(settings, type, now = new Date()) {
  if (!settings.sound || !(settings.soundVolume > 0)) return false;
  const key = NUDGES.includes(type) ? 'nudge' : type;
  if (settings.soundFor && settings.soundFor[key] === false) return false;
  if (settings.quietHours && inWindow(settings.quietStart, settings.quietEnd, now)) return false;
  return true;
}

// Past today's work end time (day shifts only; for overnight shifts we never nag).
function afterWorkEnd(settings, now = new Date()) {
  const start = parseHM(settings.workStart);
  const end = parseHM(settings.workEnd);
  if (start >= end) return false;
  return now.getHours() * 60 + now.getMinutes() >= end;
}

const ACTIVE_IDLE_SEC = 120; // any input in the last 2 minutes counts as working

// Called every `stepSec` seconds. Updates today's work record and returns a
// nudge to show ('overtime' | 'nobreak') or null.
function trackWork(work, settings, { idleSec, locked = false, stepSec = 15, now = Date.now() }) {
  const date = new Date(now);
  const awayLimit = (Number(settings.idleResetMin) || 5) * 60;
  if (locked || idleSec >= awayLimit) work.sinceBreakSec = 0; // being away is a break
  const active = !locked && idleSec < ACTIVE_IDLE_SEC;
  if (!active) return null;

  if (!work.first) work.first = now;
  work.last = now;
  work.activeSec += stepSec;
  work.sinceBreakSec += stepSec;
  if (work.sinceBreakSec > work.longestNoBreakSec) work.longestNoBreakSec = work.sinceBreakSec;
  const inHours = isWorkTime(settings, date);
  if (!inHours) work.overtimeSec += stepSec;
  if (!settings.workNudges) return null;

  // Log-off nudge: after work end, if a real day's work (1h+) was done in hours.
  const workedInHours = work.activeSec - work.overtimeSec;
  if (!inHours && afterWorkEnd(settings, date) && workedInHours >= 3600
      && work.overtimeNudge !== 'done' && (work.overtimeNudge == null || now >= work.overtimeNudge)) {
    work.overtimeNudge = now + 30 * 60000; // ask again in 30 min unless answered
    return 'overtime';
  }
  // No-break nudge: working non-stop for too long.
  const warn = (Number(settings.noBreakWarnMin) || 120) * 60;
  if (inHours && work.sinceBreakSec >= warn && (work.nobreakNext == null || now >= work.nobreakNext)) {
    work.nobreakNext = now + 30 * 60000;
    return 'nobreak';
  }
  return null;
}

// A real break (walk, stretch, or answering the no-break nudge) restarts the count.
function noteBreak(work) {
  work.sinceBreakSec = 0;
  work.nobreakNext = null;
}

function fmtDur(sec) {
  const m = Math.round((sec || 0) / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

function workSummary(work) {
  const w = { ...emptyWork(), ...(work || {}) };
  const spanSec = w.first && w.last ? Math.round((w.last - w.first) / 1000) : 0;
  return {
    start: w.first,
    end: w.last,
    activeSec: w.activeSec,
    awaySec: Math.max(0, spanSec - w.activeSec),
    overtimeSec: w.overtimeSec,
    longestNoBreakSec: w.longestNoBreakSec,
    sinceBreakSec: w.sinceBreakSec,
  };
}

// Reminder scheduler. Keeps a "next due" timestamp per reminder type.
class Scheduler {
  constructor(settings, now = Date.now()) {
    this.settings = settings;
    this.next = {};
    this.pausedUntil = 0;
    this.quietUntil = 0;
    this.resetAll(now);
  }

  intervalMs(type) {
    return Math.max(1, Number(this.settings[`${type}EveryMin`]) || 1) * 60000;
  }

  resetAll(now = Date.now()) {
    for (const t of TYPES) this.next[t] = now + this.intervalMs(t);
    // posture usually has the same interval as stretch; start it half a cycle later
    this.next.posture = now + this.intervalMs('posture') / 2;
  }

  reset(type, now = Date.now()) {
    this.next[type] = now + this.intervalMs(type);
  }

  quiet(now = Date.now()) {
    this.quietUntil = now + (Number(this.settings.gapMin) || 0) * 60000;
  }

  snooze(type, now = Date.now()) {
    this.next[type] = now + Math.max(1, Number(this.settings.snoozeMin) || 1) * 60000;
    this.quiet(now);
  }

  pause(minutes, now = Date.now()) {
    this.pausedUntil = now + minutes * 60000;
  }

  resume(now = Date.now()) {
    this.pausedUntil = 0;
    this.resetAll(now);
  }

  isPaused(now = Date.now()) {
    return now < this.pausedUntil;
  }

  // The user was away from the keyboard for idleSec seconds. Being away is
  // itself a break for eyes and body, so restart those timers.
  noteIdle(idleSec, now = Date.now()) {
    if (idleSec >= (Number(this.settings.idleResetMin) || 5) * 60) {
      for (const t of ['eyes', 'stretch', 'walk', 'posture']) this.reset(t, now);
      if (this.next.water < now + 60000) this.next.water = now + 60000;
      return true;
    }
    return false;
  }

  // Returns the reminder type that should pop up now, or null.
  due(now = Date.now(), date = new Date(now)) {
    if (this.isPaused(now) || now < this.quietUntil) return null;
    if (!isWorkTime(this.settings, date)) return null;
    for (const t of PRIORITY) {
      if (this.settings.enabled[t] && now >= this.next[t]) return t;
    }
    return null;
  }

  // A completed break also counts for the lighter breaks it includes.
  complete(type, now = Date.now()) {
    this.reset(type, now);
    if (type === 'walk') ['stretch', 'eyes', 'posture'].forEach((t) => this.reset(t, now));
    if (type === 'stretch') ['eyes', 'posture'].forEach((t) => this.reset(t, now));
    this.quiet(now);
  }

  timeLeft(now = Date.now()) {
    const out = {};
    for (const t of TYPES) out[t] = Math.max(0, this.next[t] - now);
    return out;
  }

  // The soonest enabled reminder, for the "next up" hint.
  upNext(now = Date.now()) {
    let best = null;
    for (const t of TYPES) {
      if (!this.settings.enabled[t]) continue;
      if (!best || this.next[t] < this.next[best]) best = t;
    }
    return best ? { type: best, ms: Math.max(0, this.next[best] - now) } : null;
  }
}

function pick(list, seed = Math.random()) {
  return list[Math.floor(seed * list.length) % list.length];
}

function buildReminder(type, seed = Math.random(), vars = {}) {
  const c = CONTENT[type];
  const fill = (str) => str.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : ''));
  return {
    type,
    title: fill(c.title),
    message: fill(pick(c.messages, seed)),
    countdown: c.countdown || 0,
    why: HEALTH_WHY[type] || null,
    nudge: NUDGES.includes(type),
    ...(META[type] || NUDGE_META[type]),
  };
}

function lastNDays(data, n = 7, today = new Date()) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const key = dayKey(d);
    const day = getDayRO(data, key);
    out.push({
      key,
      label: d.toLocaleDateString(undefined, { weekday: 'short' }),
      water: totalWater(day),
      breaks: breaksCount(day),
      ...workSummary(day.work),
    });
  }
  return out;
}

function streak(data, goal, today = new Date()) {
  let count = 0;
  const d = new Date(today);
  if (totalWater(getDayRO(data, dayKey(d))) >= goal) count++;
  for (;;) {
    d.setDate(d.getDate() - 1);
    if (totalWater(getDayRO(data, dayKey(d))) >= goal) count++;
    else break;
  }
  return count;
}

// All saved days as CSV (oldest first), for timesheets and spreadsheets.
function toCSV(data) {
  const hm = (t) => (t ? new Date(t).toTimeString().slice(0, 5) : '');
  const hours = (sec) => (sec / 3600).toFixed(2);
  const rows = [['date', 'start', 'end', 'active_hours', 'away_hours', 'overtime_hours', 'longest_no_break_min',
    'water_ml', 'stretch', 'eyes', 'walk', 'posture', 'skipped']];
  for (const key of Object.keys(data.days || {}).sort()) {
    const day = getDayRO(data, key);
    const w = workSummary(day.work);
    rows.push([key, hm(w.start), hm(w.end), hours(w.activeSec), hours(w.awaySec), hours(w.overtimeSec),
      Math.round(w.longestNoBreakSec / 60), totalWater(day), day.stretch, day.eyes, day.walk, day.posture, day.skipped]);
  }
  return rows.map((r) => r.join(',')).join('\n') + '\n';
}

function fmtMin(ms) {
  const m = Math.ceil(ms / 60000);
  if (m <= 0) return 'now';
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`;
}

module.exports = {
  greeting, timedMessage, TIPS,
  HEALTH_WHY,
  RECOMMENDED: { waterEveryMin: 60, stretchEveryMin: 60, eyesEveryMin: 20, walkEveryMin: 30, postureEveryMin: 45, noBreakWarnMin: 90 },
  TYPES, PRIORITY, NUDGES, DEFAULT_SETTINGS, META, NUDGE_META, CONTENT,
  mergeSettings, dayKey, getDay, totalWater, breaksCount, isWorkTime, inWindow, Scheduler,
  pick, buildReminder, lastNDays, streak, fmtMin, fmtDur,
  soundAllowed, afterWorkEnd, trackWork, noteBreak, workSummary, emptyWork, toCSV,
};
