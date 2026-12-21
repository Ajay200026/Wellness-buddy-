import { createBuddy3D, LOOP_SECONDS } from './buddy3d.js';

const q = new URLSearchParams(location.search);
if (q.get('transparent')) document.body.classList.add('transparent');
const canvas = document.getElementById('c');
const buddy = await createBuddy3D(canvas, {
  width: innerWidth,
  height: innerHeight,
  pixelRatio: Number(q.get('pr')) || Math.min(2, devicePixelRatio),
  capture: true,
  yaw: q.has('yaw') ? Number(q.get('yaw')) : q.get('framing') === 'taskbar' ? 0.25 : 0.5,
  framing: q.get('framing') || 'studio',
  mode: q.get('mode') || undefined,
});
addEventListener('resize', () => buddy.resize(innerWidth, innerHeight));
window.BUDDY = buddy;
window.LOOP_SECONDS = LOOP_SECONDS;
if (q.has('t')) buddy.renderAt(Number(q.get('t')));
else buddy.start();
window.BUDDY_READY = true;
