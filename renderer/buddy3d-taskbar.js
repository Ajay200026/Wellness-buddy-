// Puts the 3D BUDDY on the taskbar. Two robots are available (Settings →
// Robot style): the hoodie robot (default) and the classic white robot.
// If WebGL isn't available (old GPU, remote desktop, etc.), the flat SVG
// robot stays visible instead.
const style = new URLSearchParams(location.search).get('style') === 'classic' ? 'classic' : 'hoodie';
const canvas = document.getElementById('robot3d');
const box = document.getElementById('robotBox');

// The classic robot only knows the five breaks, idle, wave and cheer.
const CLASSIC_MODE = { snooze: 'idle', point: 'idle', reminder: 'idle', overtime: 'wave', nobreak: 'posture' };

try {
  const mod = style === 'classic'
    ? await import('./buddy3d/buddy3d.js')
    : await import('./buddy3d/hoodie-buddy.js');
  const raw = await mod.createBuddy3D(canvas, {
    framing: 'taskbar',
    yaw: style === 'classic' ? 0.25 : 0.3,
    width: box.clientWidth || 180,
    height: box.clientHeight || 216,
    fps: 30,
    mode: 'idle',
  });
  const buddy = style === 'classic'
    ? { ...raw, get mode() { return raw.mode; }, setMode: (m) => raw.setMode(CLASSIC_MODE[m] || m) }
    : raw;
  window.__buddy3d = buddy;
  buddy.setMode(window.__buddyMode || 'idle');
  box.classList.add('has3d');
  document.body.dataset.robot = style;
  buddy.start();
  // Don't spend GPU time while the window is hidden.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) buddy.stop();
    else buddy.start();
  });
  // Idle needs fewer frames than an active reminder.
  setInterval(() => buddy.setFps(buddy.mode === 'idle' ? 24 : 30), 1000);
  window.__buddy3dReady = style;
} catch (err) {
  console.warn('3D buddy unavailable, using the 2D robot', err);
  window.__buddy3dReady = 'failed';
}
