const { app, BrowserWindow, Tray, Menu, ipcMain, screen, powerMonitor, nativeImage, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const L = require('./logic');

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
const WIN_H = 250;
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
    types: L.TYPES,
    today: { ...today, waterMl: L.totalWater(today) },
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
    buddyWin.webContents.send('buddy:status', { waterMl: s.today.waterMl, goalMl: settings.dailyGoalMl, next: s.next });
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
  buddyWin.loadFile(path.join(ROOT, 'renderer', 'buddy.html'));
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

function showAlert(type) {
  whenBuddyReady(() => {
    hidePanel();
    const today = L.getDay(data);
    const { bounds, flip } = buddyBounds('alert');
    const payload = {
      ...L.buildReminder(type),
      flip,
      sound: settings.sound,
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
  if (settings.showBuddy !== before.showBuddy && buddyMode !== 'alert') toIdle();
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
  if (alertInfo) {
    // nobody answered in 3 minutes: try again after the snooze time
    if (Date.now() - alertInfo.shownAt > 3 * 60000) {
      scheduler.snooze(alertInfo.type);
      toIdle();
    }
  } else if (idle < 60) {
    const type = scheduler.due();
    if (type) showAlert(type);
  }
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
ipcMain.handle('preview', (_e, type) => { showAlert(type); });
ipcMain.on('open-dashboard', (_e, tab) => { hidePanel(); createDashboard(tab); });
ipcMain.on('panel:hide', hidePanel);

ipcMain.on('buddy:done', (_e, { type, ml }) => {
  const day = L.getDay(data);
  if (type === 'water') day.water.push({ t: Date.now(), ml: Number(ml) || settings.glassMl });
  else if (L.TYPES.includes(type)) day[type] = (day[type] || 0) + 1;
  scheduler.complete(type);
  toIdle();
  save();
  broadcast();
});
ipcMain.on('buddy:snooze', (_e, { type }) => { scheduler.snooze(type); toIdle(); broadcast(); });
ipcMain.on('buddy:skip', (_e, { type }) => {
  L.getDay(data).skipped += 1;
  scheduler.complete(type);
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

  powerMonitor.on('lock-screen', () => { if (alertInfo) toIdle(); });
  powerMonitor.on('unlock-screen', () => { scheduler.noteIdle(Infinity); broadcast(); });
  powerMonitor.on('resume', () => { scheduler.noteIdle(Infinity); broadcast(); });
  screen.on('display-metrics-changed', () => { if (buddyMode !== 'hidden') (alertInfo ? showAlert(alertInfo.type) : toIdle()); });

  setInterval(tick, 15000);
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
