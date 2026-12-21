// Pure logic: settings, daily logs and reminder scheduling. No Electron imports,
// so it can be unit-tested with plain Node.

const TYPES = ['water', 'stretch', 'eyes', 'walk', 'posture'];
// When several are due at once, this order wins.
const PRIORITY = ['water', 'walk', 'stretch', 'posture', 'eyes'];

const DEFAULT_SETTINGS = {
  dailyGoalMl: 2000,
  glassMl: 250,
  bottleMl: 500,
  waterEveryMin: 45,
  stretchEveryMin: 60,
  eyesEveryMin: 20,
  walkEveryMin: 90,
  postureEveryMin: 60,
  snoozeMin: 10,
  gapMin: 2, // minimum quiet time between two different popups
  workStart: '09:00',
  workEnd: '19:00',
  workdaysOnly: true,
  idleResetMin: 5, // being away this long counts as a break for eyes/body
  sound: true,
  launchAtLogin: true,
  showBuddy: true, // keep the robot sitting on the taskbar between reminders
  buddyX: null, // remembered horizontal position on the taskbar
  enabled: { water: true, stretch: true, eyes: true, walk: true, posture: true },
};

const META = {
  water: { name: 'Drink Water', short: 'Hydration', icon: '💧', color: '#3d7be0', dark: '#2a5db5' },
  stretch: { name: 'Stretch', short: 'Stretch', icon: '🧘', color: '#f39a1e', dark: '#d07a08' },
  eyes: { name: 'Eye Break', short: 'Eye Break', icon: '👀', color: '#5cbf2a', dark: '#449a1a' },
  walk: { name: 'Walk', short: 'Walk', icon: '🚶', color: '#8a5cf0', dark: '#6a3fd0' },
  posture: { name: 'Posture', short: 'Posture', icon: '🪑', color: '#e5484d', dark: '#c0343a' },
};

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
      'Stand up and take a 2-minute walk. Refill your water bottle on the way!',
      'Walk to a window and back. Your legs and back will thank you.',
      'Take a short walk, or use the stairs for one floor.',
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
};

function mergeSettings(saved) {
  saved = saved || {};
  const s = { ...DEFAULT_SETTINGS, ...saved };
  const en = { ...(saved.enabled || {}) };
  // migrate settings from v1 (which had a single "move" reminder)
  if (saved.moveEveryMin && !saved.stretchEveryMin) s.stretchEveryMin = saved.moveEveryMin;
  if ('move' in en && !('stretch' in en)) en.stretch = en.move;
  delete en.move;
  delete s.moveEveryMin;
  s.enabled = { ...DEFAULT_SETTINGS.enabled, ...en };
  return s;
}

function dayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function emptyDay() {
  return { water: [], stretch: 0, eyes: 0, walk: 0, posture: 0, skipped: 0 };
}

function getDay(data, key = dayKey()) {
  if (!data.days) data.days = {};
  const day = { ...emptyDay(), ...(data.days[key] || {}) };
  data.days[key] = day;
  return day;
}

function getDayRO(data, key) {
  return { ...emptyDay(), ...((data.days && data.days[key]) || {}) };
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

function buildReminder(type, seed = Math.random()) {
  const c = CONTENT[type];
  return { type, title: c.title, message: pick(c.messages, seed), countdown: c.countdown || 0, ...META[type] };
}

function lastNDays(data, n = 7, today = new Date()) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const key = dayKey(d);
    const day = getDayRO(data, key);
    out.push({ key, label: d.toLocaleDateString(undefined, { weekday: 'short' }), water: totalWater(day), breaks: breaksCount(day) });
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

function fmtMin(ms) {
  const m = Math.ceil(ms / 60000);
  if (m <= 0) return 'now';
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`;
}

module.exports = {
  TYPES, PRIORITY, DEFAULT_SETTINGS, META, CONTENT,
  mergeSettings, dayKey, getDay, totalWater, breaksCount, isWorkTime, Scheduler,
  pick, buildReminder, lastNDays, streak, fmtMin,
};
