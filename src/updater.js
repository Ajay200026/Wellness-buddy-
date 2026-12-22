// Automatic updates from the GitHub Releases page.
//
// Windows (installer) and Linux (AppImage): the new version downloads in the
// background and installs the next time the app quits.
// macOS: Apple only lets signed apps replace themselves, and this app isn't
// signed yet, so on a Mac we show a notification that opens the download page.
// The portable Windows .zip and the .deb can't update themselves either; they
// get the same "new version available" notification.
const { app, Notification, shell } = require('electron');

const RELEASES_URL = 'https://github.com/Ajay200026/Wellness-buddy-/releases/latest';
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

let autoUpdater = null;
let onChange = () => {};
const state = { phase: 'idle', version: null, error: null, canInstall: false, checkedAt: null };

function canSelfInstall() {
  if (process.platform === 'darwin') return false;
  if (process.platform === 'linux') return !!process.env.APPIMAGE;
  if (process.platform === 'win32') return !process.env.PORTABLE_EXECUTABLE_DIR && !isPortableZip();
  return false;
}

// The portable zip has no uninstaller next to the exe.
function isPortableZip() {
  try {
    const fs = require('fs');
    const path = require('path');
    const dir = path.dirname(process.execPath);
    return !fs.readdirSync(dir).some((f) => /^Uninstall .*\.exe$/i.test(f));
  } catch {
    return false;
  }
}

function set(patch) {
  Object.assign(state, patch);
  onChange();
}

function notify(title, body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body });
  if (onClick) n.on('click', onClick);
  n.show();
}

function init(opts = {}) {
  onChange = opts.onChange || onChange;
  if (!app.isPackaged) {
    set({ phase: 'dev' });
    return;
  }
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch (e) {
    set({ phase: 'error', error: 'updater not available' });
    return;
  }
  const selfInstall = canSelfInstall();
  autoUpdater.autoDownload = selfInstall;
  autoUpdater.autoInstallOnAppQuit = selfInstall;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => set({ phase: 'checking', error: null }));
  autoUpdater.on('update-not-available', () => set({ phase: 'latest', checkedAt: Date.now() }));
  autoUpdater.on('update-available', (info) => {
    set({ phase: selfInstall ? 'downloading' : 'available', version: info.version, canInstall: selfInstall, checkedAt: Date.now() });
    if (!selfInstall) {
      notify(`Wellness Buddy ${info.version} is available`, 'Click to open the download page.', () => shell.openExternal(RELEASES_URL));
    }
  });
  autoUpdater.on('update-downloaded', (info) => {
    set({ phase: 'ready', version: info.version });
    notify(`Wellness Buddy ${info.version} is ready`, 'It will install the next time you quit the app or restart your computer.');
  });
  autoUpdater.on('error', (err) => set({ phase: 'error', error: String((err && err.message) || err).split('\n')[0] }));

  setTimeout(() => check(false), 60 * 1000);
  setInterval(() => check(false), CHECK_EVERY_MS);
}

async function check(manual) {
  if (!autoUpdater) return status();
  try {
    await autoUpdater.checkForUpdates();
  } catch (e) {
    set({ phase: 'error', error: String((e && e.message) || e).split('\n')[0] });
  }
  if (manual && state.phase === 'available') shell.openExternal(RELEASES_URL);
  return status();
}

function installNow() {
  if (autoUpdater && state.phase === 'ready') autoUpdater.quitAndInstall();
}

function status() {
  return { ...state, current: app.getVersion(), releasesUrl: RELEASES_URL };
}

module.exports = { init, check, status, installNow };
