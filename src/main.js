const { app, BrowserWindow, Tray, Menu, ipcMain, screen, powerMonitor, nativeImage, Notification, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const L = require('./logic');
const updater = require('./updater');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const DATA_FILE = () => path.join(app.getPath('userData'), 'sipbreak-data.json');
const ICON = path.join(ROOT, 'assets', 'icon.png');
const TRAY_ICON = path.join(ROOT, 'assets', 'tray.png');
const PRELOAD = path.join(__dirname, 'preload.js');

// Buddy window geometry (px). The robot artwork is 180×216; its seat line is
// 31 px above its feet, so the legs hang over the top edge of the taskbar.
const IDLE_W = 180;
const ALERT_W = 560;
const WIN_H = 280;
const SEAT_FROM_BOTTOM = 31;
const PANEL_W = 340;
const PANEL_H = 520;
const CLICK_THROUGH = process.platform === 'win32' || process.platform === 'darwin';

let data = { settings: {}, days: {} };
let settings;
let scheduler;
let tray;
let dashWin;
let buddyWin;
let panelWin;
let buddyMode = 'hidden'; // idle | alert | hidden
let alertInfo = null; // { type, shownAt }
let drag = null;
let screenLocked = false;
const TICK_SEC = 15;

// ---------- storage ----------
function load() {
  try {
    data = JSON.parse(fs.readFileSync(DATA_FILE(), 'utf8'));
  } catch {
    data = { settings: {}, days: {} };
  }
  settings = L.mergeSettings(data.settings);
  data.settings = settings;
}

let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(DATA_FILE()), { recursive: true });
      fs.writeFileSync(DATA_FILE(), JSON.stringify(data, null, 2));
    } catch (e) {
      console.error('save failed', e);
    }
  }, 200);
}

// ---------- state shared with the UI ----------
function nextLabel() {
  if (scheduler.isPaused()) return `Paused until ${new Date(scheduler.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  if (!L.isWorkTime(settings)) return 'Off duty: outside work hours';
  const n = scheduler.upNext();
  return n ? `Next: ${L.META[n.type].name} in ${L.fmtMin(n.ms)}` : 'All reminders are off';
}

function state() {
  const today = L.getDay(data);
  return {
    settings,
    meta: L.META,
    why: L.HEALTH_WHY,
    recommended: L.RECOMMENDED,
    types: L.TYPES,
    today: { ...today, waterMl: L.totalWater(today), workSummary: L.workSummary(today.work) },
    nudgeMeta: L.NUDGE_META,
    update: updater.status(),
    week: L.lastNDays(data, 7),
    streak: L.streak(data, settings.dailyGoalMl),
    timeLeft: scheduler.timeLeft(),
    paused: scheduler.isPaused(),
    pausedUntil: scheduler.pausedUntil,
    workTime: L.isWorkTime(settings),
    next: nextLabel(),
  };
}

function broadcast() {
  const s = state();
  for (const w of [dashWin, panelWin]) {
    if (w && !w.isDestroyed() && w.isVisible()) w.webContents.send('state', s);
  }
  if (buddyWin && !buddyWin.isDestroyed()) {
    buddyWin.webContents.send('buddy:status', { waterMl: s.today.waterMl, goalMl: settings.dailyGoalMl, next: s.next, chatty: settings.chatty && !scheduler.isPaused(), tips: L.TIPS });
  }
  updateTray();
}

function logWater(ml) {
  L.getDay(data).water.push({ t: Date.now(), ml: Number(ml) });
  scheduler.complete('water');
  save();
  broadcast();
}

// ---------- dashboard ----------
function createDashboard(tab) {
  if (!dashWin || dashWin.isDestroyed()) {
    dashWin = new BrowserWindow({
      width: 980,
      height: 720,
      minWidth: 800,
      minHeight: 580,
      title: 'Wellness Buddy',
      icon: ICON,
      backgroundColor: '#f4f8fb',
      autoHideMenuBar: true,
      show: false,
      webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false },
    });
    dashWin.loadFile(path.join(ROOT, 'renderer', 'dashboard.html'));
    dashWin.once('ready-to-show', () => dashWin.show());
    dashWin.on('close', (e) => {
      if (!app.isQuitting) {
        e.preventDefault();
        dashWin.hide();
      }
    });
  } else {
    dashWin.show();
    dashWin.focus();
  }
  if (tab) {
    const send = () => dashWin.webContents.send('tab', tab);
    if (dashWin.webContents.isLoading()) dashWin.webContents.once('did-finish-load', send);
    else send();
  }
}

// ---------- buddy (robot on the taskbar) ----------
function workArea() {
  return screen.getPrimaryDisplay().workArea;
}

function clampRobotX(x) {
  const wa = workArea();
  return Math.round(Math.min(Math.max(x, wa.x), wa.x + wa.width - IDLE_W));
}

function robotX() {
  const wa = workArea();
  const x = settings.buddyX == null ? wa.x + wa.width - IDLE_W - 300 : settings.buddyX;
  return clampRobotX(x);
}

function buddyBounds(mode) {
  const display = screen.getPrimaryDisplay();
  const wa = display.workArea;
  const b = display.bounds;
  const taskbarBelow = b.y + b.height > wa.y + wa.height; // taskbar/dock at the bottom
  const seatY = wa.y + wa.height; // top edge of the taskbar
  const y = taskbarBelow ? seatY + SEAT_FROM_BOTTOM - WIN_H : seatY - WIN_H;
  const rx = robotX();
  if (mode !== 'alert') return { bounds: { x: rx, y, width: IDLE_W, height: WIN_H }, flip: false };
  const flip = rx + ALERT_W > wa.x + wa.width;
  const x = flip ? rx + IDLE_W - ALERT_W : rx;
  return { bounds: { x, y, width: ALERT_W, height: WIN_H }, flip };
}

function createBuddy() {
  buddyWin = new BrowserWindow({
    ...buddyBounds('idle').bounds,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: true,
    show: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  buddyWin.setAlwaysOnTop(true, 'screen-saver');
  buddyWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  if (CLICK_THROUGH) buddyWin.setIgnoreMouseEvents(true, { forward: true });
  buddyReady = false;
  buddyWin.loadFile(path.join(ROOT, 'renderer', 'buddy.html'), { query: { style: settings.robotStyle } });
  buddyWin.webContents.once('did-finish-load', () => {
    buddyReady = true;
    const queued = buddyQueue.splice(0);
    if (queued.length) queued.forEach((fn) => fn());
    else toIdle();
    broadcast();
  });
}

let buddyReady = false;
const buddyQueue = [];
function whenBuddyReady(fn) {
  if (!buddyWin || buddyWin.isDestroyed()) createBuddy();
  if (buddyReady) fn();
  else buddyQueue.push(fn);
}

function toIdle() {
  alertInfo = null;
  if (!settings.showBuddy) {
    buddyMode = 'hidden';
    if (buddyWin && !buddyWin.isDestroyed()) buddyWin.hide();
    return;
  }
  whenBuddyReady(() => {
    buddyMode = 'idle';
    const { bounds, flip } = buddyBounds('idle');
    buddyWin.webContents.send('buddy:idle', { flip });
    buddyWin.setBounds(bounds);
    buddyWin.showInactive();
  });
}

// Wording for the nudges from the work-hours tracker.
function nudgeExtras(type) {
  const w = L.getDay(data).work;
  if (type === 'overtime') {
    return { vars: { work: L.fmtDur(w.activeSec) }, doneLabel: "OK, I'm logging off", laterLabel: 'Ask again in 30 min' };
  }
  if (type === 'nobreak') {
    return { vars: { streak: L.fmtDur(Math.max(w.sinceBreakSec, 60)) }, doneLabel: "I'm taking a break", laterLabel: `Remind in ${settings.snoozeMin} min` };
  }
  return { vars: {} };
}

// A short greeting or heads-up in the small bubble above the idle robot.
function say(text, gesture = 'wave') {
  if (!settings.chatty || scheduler.isPaused()) return;
  whenBuddyReady(() => { if (buddyMode === 'idle') buddyWin.webContents.send('buddy:say', { text, gesture }); });
}

let said = { day: '' };
let wasAway = false;

function chatter(idleSec) {
  const today = L.dayKey();
  if (said.day !== today) said = { day: today };
  if (idleSec >= settings.idleResetMin * 60 || screenLocked) { wasAway = true; return; }
  if (buddyMode !== 'idle') return;
  if (wasAway) {
    wasAway = false;
    say('Welcome back! 👋');
    return;
  }
  const m = L.timedMessage(settings, said);
  if (m) { said[m.key] = true; say(m.text); }
}

function showAlert(type) {
  whenBuddyReady(() => {
    hidePanel();
    const today = L.getDay(data);
    const { bounds, flip } = buddyBounds('alert');
    const extras = nudgeExtras(type);
    const payload = {
      ...L.buildReminder(type, Math.random(), extras.vars),
      doneLabel: extras.doneLabel,
      laterLabel: extras.laterLabel,
      flip,
      sound: L.soundAllowed(settings, type),
      volume: settings.soundVolume,
      speak: !!settings.speak && L.soundAllowed(settings, type),
      glassMl: settings.glassMl,
      bottleMl: settings.bottleMl,
      waterMl: L.totalWater(today),
      goalMl: settings.dailyGoalMl,
      snoozeMin: settings.snoozeMin,
    };
    alertInfo = { type, shownAt: Date.now() };
    buddyMode = 'alert';
    buddyWin.setBounds(bounds);
    buddyWin.webContents.send('buddy:show', payload);
    buddyWin.showInactive(); // never steal keyboard focus from the user's work
    buddyWin.moveTop();
  });
}

function setHit(hit) {
  if (!CLICK_THROUGH || !buddyWin || buddyWin.isDestroyed()) return;
  if (hit || drag) buddyWin.setIgnoreMouseEvents(false);
  else buddyWin.setIgnoreMouseEvents(true, { forward: true });
}

function startDrag() {
  const cur = screen.getCursorScreenPoint();
  drag = { offset: cur.x - robotX(), timer: null };
  drag.timer = setInterval(() => {
    const x = clampRobotX(screen.getCursorScreenPoint().x - drag.offset);
    settings.buddyX = x;
    const { bounds } = buddyBounds('idle');
    buddyWin.setBounds(bounds);
  }, 16);
}

function endDrag() {
  if (!drag) return;
  clearInterval(drag.timer);
  drag = null;
  save();
}

// ---------- Wellness Buddy panel ----------
function createPanel() {
  panelWin = new BrowserWindow({
    width: PANEL_W,
    height: PANEL_H,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false },
  });
  panelWin.setAlwaysOnTop(true, 'pop-up-menu');
  panelWin.loadFile(path.join(ROOT, 'renderer', 'panel.html'));
  panelWin.on('blur', () => {
    // clicking the robot also blurs the panel; let the click handler decide
    setTimeout(() => { if (panelWin && !panelWin.isDestroyed() && !panelWin.isFocused()) panelWin.hide(); }, 150);
  });
}

function showPanel() {
  if (!panelWin || panelWin.isDestroyed()) createPanel();
  const wa = workArea();
  const rx = robotX();
  const x = Math.round(Math.min(Math.max(rx + IDLE_W / 2 - PANEL_W / 2, wa.x + 8), wa.x + wa.width - PANEL_W - 8));
  const y = Math.round(Math.max(wa.y + 8, wa.y + wa.height - (WIN_H - 40) - PANEL_H));
  panelWin.setBounds({ x, y, width: PANEL_W, height: PANEL_H });
  const send = () => {
    panelWin.webContents.send('state', state());
    panelWin.show();
    panelWin.focus();
  };
  if (panelWin.webContents.isLoading()) panelWin.webContents.once('did-finish-load', send);
  else send();
}

function hidePanel() {
  if (panelWin && !panelWin.isDestroyed()) panelWin.hide();
}

let lastPanelHide = 0;
function togglePanel() {
  if (panelWin && !panelWin.isDestroyed() && panelWin.isVisible()) {
    hidePanel();
    lastPanelHide = Date.now();
  } else if (Date.now() - lastPanelHide > 300) {
    showPanel();
  }
}

// ---------- tray ----------
function updateTray() {
  if (!tray) return;
  const ml = L.totalWater(L.getDay(data));
  const paused = scheduler.isPaused();
  tray.setToolTip(`Wellness Buddy: ${ml} / ${settings.dailyGoalMl} ml today`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `💧 ${ml} / ${settings.dailyGoalMl} ml today`, enabled: false },
    { label: nextLabel(), enabled: false },
    { type: 'separator' },
    { label: 'Open dashboard', click: () => createDashboard() },
    { label: `Log a glass (${settings.glassMl} ml)`, click: () => logWater(settings.glassMl) },
    { label: `Log a bottle (${settings.bottleMl} ml)`, click: () => logWater(settings.bottleMl) },
    { type: 'separator' },
    paused
      ? { label: 'Resume reminders', click: () => { scheduler.resume(); broadcast(); } }
      : { label: 'Pause (focus / meeting)', submenu: [30, 60, 120].map((m) => ({ label: `${m} minutes`, click: () => { scheduler.pause(m); toIdle(); broadcast(); } })) },
    { label: 'Show a break now', submenu: L.TYPES.map((t) => ({ label: `${L.META[t].icon} ${L.META[t].name}`, click: () => showAlert(t) })) },
    { label: 'Robot sits on taskbar', type: 'checkbox', checked: !!settings.showBuddy, click: (i) => applySettings({ showBuddy: i.checked }) },
    { type: 'separator' },
    { label: 'Quit Wellness Buddy', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}

function createTray() {
  let img = nativeImage.createFromPath(TRAY_ICON);
  if (process.platform === 'darwin') img = img.resize({ width: 18, height: 18 });
  tray = new Tray(img);
  tray.on('click', () => createDashboard());
  updateTray();
}

// ---------- settings ----------
function applySettings(patch) {
  const before = settings;
  settings = L.mergeSettings({ ...settings, ...patch });
  data.settings = settings;
  scheduler.settings = settings;
  for (const t of L.TYPES) {
    const k = `${t}EveryMin`;
    const turnedOn = settings.enabled[t] && !before.enabled[t];
    if (settings[k] !== before[k] || turnedOn) scheduler.reset(t);
  }
  if (settings.robotStyle !== before.robotStyle && buddyWin && !buddyWin.isDestroyed()) {
    // reload the taskbar window with the other robot
    const pending = alertInfo && alertInfo.type;
    buddyWin.destroy();
    buddyWin = null;
    buddyMode = 'hidden';
    if (pending) showAlert(pending);
    else toIdle();
  } else if (settings.showBuddy !== before.showBuddy && buddyMode !== 'alert') toIdle();
  applyLoginItem();
  save();
  broadcast();
}

function applyLoginItem() {
  if (process.platform === 'linux') return;
  try {
    app.setLoginItemSettings({ openAtLogin: !!settings.launchAtLogin, openAsHidden: true, args: ['--hidden'] });
  } catch {}
}

// ---------- main loop ----------
function tick() {
  const idle = powerMonitor.getSystemIdleTime();
  if (scheduler.noteIdle(idle) && alertInfo) toIdle();

  // work-hours tracking (also decides on the log-off / no-break nudges)
  const work = L.getDay(data).work;
  const prev = { overtimeNudge: work.overtimeNudge, nobreakNext: work.nobreakNext };
  const nudge = L.trackWork(work, settings, { idleSec: idle, locked: screenLocked, stepSec: TICK_SEC });
  save();

  if (alertInfo) {
    // nobody answered in 3 minutes: try again later
    if (Date.now() - alertInfo.shownAt > 3 * 60000) {
      if (L.TYPES.includes(alertInfo.type)) scheduler.snooze(alertInfo.type);
      toIdle();
    }
    if (nudge) Object.assign(work, prev); // can't show it now; try again next tick
  } else if (idle < 60) {
    const type = scheduler.due();
    if (type) {
      showAlert(type);
      if (nudge) Object.assign(work, prev);
    } else if (nudge && !scheduler.isPaused()) {
      showAlert(nudge);
    } else if (nudge) {
      Object.assign(work, prev);
    }
  }
  chatter(idle);
  broadcast();
}

// ---------- IPC ----------
ipcMain.handle('state', () => state());
ipcMain.handle('log-water', (_e, ml) => { logWater(ml); return state(); });
ipcMain.handle('undo-water', () => {
  L.getDay(data).water.pop();
  save();
  broadcast();
  return state();
});
ipcMain.handle('save-settings', (_e, s) => { applySettings(s); return state(); });
ipcMain.handle('pause', (_e, minutes) => { scheduler.pause(minutes); if (alertInfo) toIdle(); broadcast(); return state(); });
ipcMain.handle('resume', () => { scheduler.resume(); broadcast(); return state(); });
ipcMain.handle('preview', (_e, type) => { if (L.TYPES.includes(type) || L.NUDGES.includes(type)) showAlert(type); });
ipcMain.handle('model:load', () => fs.readFileSync(path.join(ROOT, 'renderer', 'models', 'buddy.glb')));
ipcMain.handle('export-csv', async () => {
  const win = BrowserWindow.getFocusedWindow() || dashWin;
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Export work hours and breaks',
    defaultPath: path.join(app.getPath('documents'), `wellness-buddy-${L.dayKey()}.csv`),
    filters: [{ name: 'CSV (Excel, Google Sheets)', extensions: ['csv'] }],
  });
  if (canceled || !filePath) return null;
  fs.writeFileSync(filePath, L.toCSV(data));
  return filePath;
});
ipcMain.handle('check-updates', () => updater.check(true));
ipcMain.handle('install-update', () => { app.isQuitting = true; updater.installNow(); });
ipcMain.on('open-dashboard', (_e, tab) => { hidePanel(); createDashboard(tab); });
ipcMain.on('panel:hide', hidePanel);

ipcMain.on('buddy:done', (_e, { type, ml }) => {
  const day = L.getDay(data);
  if (type === 'overtime') {
    day.work.overtimeNudge = 'done'; // no more log-off nudges today
  } else {
    if (type === 'nobreak') type = 'walk'; // "I'm taking a break" counts as a walk
    if (type === 'water') day.water.push({ t: Date.now(), ml: Number(ml) || settings.glassMl });
    else if (L.TYPES.includes(type)) day[type] = (day[type] || 0) + 1;
    if (type === 'walk' || type === 'stretch') L.noteBreak(day.work);
    scheduler.complete(type);
  }
  toIdle();
  save();
  broadcast();
});
ipcMain.on('buddy:snooze', (_e, { type }) => {
  const work = L.getDay(data).work;
  if (type === 'overtime') work.overtimeNudge = Date.now() + 30 * 60000;
  else if (type === 'nobreak') work.nobreakNext = Date.now() + settings.snoozeMin * 60000;
  else scheduler.snooze(type);
  scheduler.quiet();
  toIdle();
  save();
  broadcast();
});
ipcMain.on('buddy:skip', (_e, { type }) => {
  const day = L.getDay(data);
  if (type === 'overtime') day.work.overtimeNudge = 'done';
  else if (L.NUDGES.includes(type)) scheduler.quiet();
  else {
    day.skipped += 1;
    scheduler.complete(type);
  }
  toIdle();
  save();
  broadcast();
});
ipcMain.on('buddy:hit', (_e, hit) => setHit(hit));
ipcMain.on('buddy:drag-start', () => { if (buddyMode === 'idle') startDrag(); });
ipcMain.on('buddy:drag-end', () => { endDrag(); setHit(false); });
ipcMain.on('buddy:click', () => { if (buddyMode === 'idle') togglePanel(); });

// ---------- lifecycle ----------
app.on('second-instance', () => createDashboard());
app.on('before-quit', () => { app.isQuitting = true; });
app.on('window-all-closed', (e) => e.preventDefault()); // keep running in the tray

app.whenReady().then(() => {
  if (process.platform === 'darwin' && app.dock) app.dock.hide();
  if (process.platform === 'win32') app.setAppUserModelId('app.sipbreak.desktop');
  const firstRun = !fs.existsSync(path.join(app.getPath('userData'), 'sipbreak-data.json'));
  load();
  scheduler = new L.Scheduler(settings);
  createTray();
  createBuddy();
  applyLoginItem();

  powerMonitor.on('lock-screen', () => { screenLocked = true; if (alertInfo) toIdle(); });
  powerMonitor.on('unlock-screen', () => { screenLocked = false; scheduler.noteIdle(Infinity); L.noteBreak(L.getDay(data).work); broadcast(); });
  powerMonitor.on('suspend', () => { screenLocked = true; });
  powerMonitor.on('resume', () => { screenLocked = false; scheduler.noteIdle(Infinity); L.noteBreak(L.getDay(data).work); broadcast(); });
  screen.on('display-metrics-changed', () => { if (buddyMode !== 'hidden') (alertInfo ? showAlert(alertInfo.type) : toIdle()); });

  setInterval(tick, TICK_SEC * 1000);
  updater.init({ onChange: broadcast });
  setTimeout(() => { broadcast(); say(L.greeting()); }, 5000); // say hello, once the 3D robot has loaded
  // Windows can raise the taskbar above us when it is clicked; stay on top.
  if (process.platform === 'win32') setInterval(() => { if (buddyWin && buddyWin.isVisible()) buddyWin.moveTop(); }, 4000);

  save();
  if (firstRun) {
    createDashboard();
    if (Notification.isSupported()) {
      new Notification({ title: 'Wellness Buddy is here! 🤖', body: 'I sit on your taskbar. Click me for settings, drag me to move me, and I will remind you to drink water, stretch, rest your eyes, walk and sit up straight.' }).show();
    }
  } else if (!process.argv.includes('--hidden')) {
    createDashboard();
  }
});
