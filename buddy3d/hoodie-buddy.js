// The hoodie BUDDY: a rigged glTF robot with one animation per break.
// Same API as buddy3d.js (setMode / start / stop / setFps / resize), so the
// taskbar window can use either robot.
import * as THREE from '../vendor/three/three.module.js';
import { GLTFLoader } from '../vendor/three/GLTFLoader.js';
import { RoomEnvironment } from '../vendor/three/RoomEnvironment.js';

// app mode -> [animation clip, hoodie colour, loops?]
const MODES = {
  idle:     ['Idle', '#4A6FB0', true],
  reminder: ['Reminder', '#4A6FB0', true],
  water:    ['Hydration', '#4A6FB0', true],
  stretch:  ['Stretch', '#F39A26', true],
  eyes:     ['EyeBreak', '#62B52E', true],
  walk:     ['Walk', '#7E4FC4', true],
  posture:  ['Posture', '#CF3340', true],
  cheer:    ['Celebrate', null, false],
  snooze:   ['Snooze', null, true],
  wave:     ['Wave', '#4A6FB0', false],
  point:    ['Point', '#4A6FB0', false],
  overtime: ['Snooze', '#3B4A8C', true],
  nobreak:  ['Reminder', '#CF3340', true],
};
const BREAKS = ['water', 'stretch', 'eyes', 'walk', 'posture'];
const REMINDER_INTRO_S = 1.4;

async function loadModel() {
  if (window.sip && window.sip.loadModel) return window.sip.loadModel();
  const res = await fetch(new URL('../models/buddy.glb', import.meta.url));
  return res.arrayBuffer();
}

export async function createBuddy3D(canvas, opts = {}) {
  const width = opts.width || 180;
  const height = opts.height || 216;
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: true, preserveDrawingBuffer: !!opts.capture,
  });
  renderer.setPixelRatio(opts.pixelRatio || Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  const key = new THREE.DirectionalLight('#ffe9d2', 2.1);
  key.position.set(-1.2, 2.4, 2);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#9fc4ff', 1.2);
  rim.position.set(2, 1.4, -1.6);
  scene.add(rim);

  const buf = await loadModel();
  const gltf = await new GLTFLoader().parseAsync(buf instanceof ArrayBuffer ? buf : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  const model = gltf.scene;
  model.rotation.y = opts.yaw ?? 0.3;
  scene.add(model);

  const hoodies = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    if (o.material.transparent) o.renderOrder = 2;
    if (o.material.name === 'Hoodie' && !hoodies.includes(o.material)) hoodies.push(o.material);
  });

  // Camera: frame the robot (in the taskbar it fills the box, feet at the bottom).
  const camera = new THREE.PerspectiveCamera(opts.fov || 24, width / height, 0.05, 20);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const centerY = box.min.y + size.y * (opts.framing === 'studio' ? 0.5 : 0.55);
  const fitH = size.y * (opts.framing === 'studio' ? 1.25 : 1.16);
  const dist = fitH / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.set(0, centerY + size.y * 0.06, dist);
  camera.lookAt(0, centerY, 0);

  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
  for (const [, [name, , loops]] of Object.entries(MODES)) {
    const a = actions[name];
    if (a && !loops) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
  }

  const colour = new THREE.Color(MODES.idle[1]);
  const target = new THREE.Color(MODES.idle[1]);
  let mode = null;
  let current = null;
  let introTimer = null;
  let onceDone = null;

  function play(name, fade = 0.35) {
    const next = actions[name];
    if (!next || next === current) return;
    next.reset().setEffectiveWeight(1).play();
    if (current) current.crossFadeTo(next, fade, false);
    current = next;
  }

  mixer.addEventListener('finished', () => {
    // one-shot gestures (wave, point, celebrate) settle back to idle
    if (onceDone) { const f = onceDone; onceDone = null; f(); }
    else setMode('idle');
  });

  function setMode(m) {
    if (!MODES[m]) m = 'idle';
    if (m === mode) return;
    mode = m;
    clearTimeout(introTimer);
    onceDone = null;
    const [clip, col] = MODES[m];
    if (col) target.set(col);
    if (BREAKS.includes(m) && !opts.capture) {
      // a quick "hey!" before the break's own gesture
      play('Reminder');
      introTimer = setTimeout(() => { if (mode === m) play(clip); }, REMINDER_INTRO_S * 1000);
    } else {
      play(clip);
    }
  }

  let running = false;
  let fps = opts.fps || 30;
  let last = 0;
  const clock = new THREE.Clock();
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (now - last < 1000 / fps - 2) return;
    last = now;
    const dt = Math.min(clock.getDelta(), 0.1);
    mixer.update(dt);
    colour.lerp(target, 1 - Math.exp(-dt * 8));
    hoodies.forEach((m) => m.color.copy(colour));
    renderer.render(scene, camera);
  }

  setMode(opts.mode || 'idle');

  return {
    get mode() { return mode; },
    setMode,
    setFps(n) { fps = n; },
    start() { if (running) return; running = true; clock.getDelta(); requestAnimationFrame(frame); },
    stop() { running = false; },
    resize(w, h) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); },
    // For screenshots/tests: show `clipMode` at time t (seconds) and render once.
    renderAt(t, clipMode) {
      const [clip, col] = MODES[clipMode] || MODES.idle;
      mixer.stopAllAction();
      const a = actions[clip];
      a.reset().play();
      a.time = Math.min(t, a.getClip().duration);
      mixer.update(0);
      if (col) { colour.set(col); target.set(col); }
      hoodies.forEach((m) => m.color.copy(colour));
      current = a;
      renderer.render(scene, camera);
    },
    clips: Object.keys(actions),
  };
}
