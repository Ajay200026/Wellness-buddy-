// Puts the 3D BUDDY on the taskbar. If WebGL isn't available (old GPU,
// remote desktop, etc.), the flat SVG robot stays visible instead.
import { createBuddy3D } from './buddy3d/buddy3d.js';

const canvas = document.getElementById('robot3d');
const box = document.getElementById('robotBox');

try {
  const buddy = await createBuddy3D(canvas, {
    framing: 'taskbar',
    yaw: 0.25,
    width: box.clientWidth || 180,
    height: box.clientHeight || 216,
    fps: 30,
    mode: window.__buddyMode || 'idle',
  });
  window.__buddy3d = buddy;
  buddy.setMode(window.__buddyMode || 'idle');
  box.classList.add('has3d');
  buddy.start();
  // Don't spend GPU time while the window is hidden.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) buddy.stop();
    else buddy.start();
  });
  // Idle needs fewer frames than an active reminder.
  setInterval(() => buddy.setFps(buddy.mode === 'idle' ? 24 : 30), 1000);
} catch (err) {
  console.warn('3D buddy unavailable, using the 2D robot', err);
}
