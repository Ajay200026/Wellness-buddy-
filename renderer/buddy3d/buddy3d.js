// BUDDY: a real-time 3D wellness robot built with Three.js.
// Everything is procedural (no external model files), so it runs offline in the
// desktop app and can also be rendered to stills or loop videos.
//
//   const buddy = await createBuddy3D(canvas, { yaw: 0.5 });
//   buddy.start();          // play the welcome loop in real time
//   buddy.renderAt(2.4);    // or render one exact moment (seconds into the loop)

import * as THREE from '../vendor/three/three.module.js';
import { RoomEnvironment } from '../vendor/three/RoomEnvironment.js';

export const LOOP_SECONDS = 6;

const PALETTE = {
  white: 0xf6f8fc,
  blue: 0x7cb4ff,
  bluePale: 0xd9e8ff,
  blueDeep: 0x4d8ff0,
  screen: 0x04070e,
  joint: 0xc4cfde,
  glow: '#5ff0ff',
  glowDeep: '#21c8ff',
  rim: '#3fa2ff',
};

// ---------- small math helpers ----------
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const seg = (t, a, b) => smooth((t - a) / (b - a)); // 0 before a, 1 after b
const pulse = (t, a, b) => { // 0 → 1 → 0 between a and b
  if (t <= a || t >= b) return 0;
  const x = (t - a) / (b - a);
  return Math.sin(Math.PI * x);
};
const lerp = (a, b, k) => a + (b - a) * k;

// ---------- face (drawn onto the LED screen as a live texture) ----------
const FACE_W = 1024;
const FACE_H = 512;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function makeScreenMask() {
  const c = document.createElement('canvas');
  c.width = FACE_W;
  c.height = FACE_H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, FACE_W, FACE_H);
  ctx.fillStyle = '#fff';
  roundRect(ctx, 6, 6, FACE_W - 12, FACE_H - 12, 210);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function drawFace(ctx, f) {
  const { blink, happy, closed, lookX, lookY, smile, blush, rim } = f;
  ctx.globalCompositeOperation = 'source-over';
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, FACE_W, FACE_H);

  // soft blue LED rim around the screen edge
  ctx.save();
  roundRect(ctx, 22, 22, FACE_W - 44, FACE_H - 44, 196);
  ctx.strokeStyle = PALETTE.rim;
  ctx.globalAlpha = 0.35 + 0.25 * rim;
  ctx.lineWidth = 7;
  ctx.shadowColor = PALETTE.rim;
  ctx.shadowBlur = 30;
  ctx.stroke();
  ctx.restore();

  const cx = FACE_W / 2 + lookX * 70;
  const cy = 236 + lookY * 40;
  const dx = 178;

  // cheeks
  if (blush > 0.01) {
    for (const s of [-1, 1]) {
      const g = ctx.createRadialGradient(cx + s * 262, cy + 92, 4, cx + s * 262, cy + 92, 70);
      g.addColorStop(0, `rgba(255,120,190,${0.55 * blush})`);
      g.addColorStop(1, 'rgba(255,120,190,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx + s * 262 - 80, cy + 12, 160, 160);
    }
  }

  ctx.save();
  ctx.shadowColor = PALETTE.glowDeep;
  ctx.shadowBlur = 46;
  ctx.fillStyle = PALETTE.glow;
  ctx.strokeStyle = PALETTE.glow;
  ctx.lineCap = 'round';

  for (const s of [-1, 1]) {
    const ex = cx + s * dx;
    if (closed > 0.5) {
      // calm closed eyes
      ctx.lineWidth = 32;
      ctx.beginPath();
      ctx.moveTo(ex - 60, cy - 8);
      ctx.quadraticCurveTo(ex, cy + 52, ex + 60, cy - 8);
      ctx.stroke();
    } else if (happy > 0.5) {
      // happy ^ ^ eyes
      ctx.lineWidth = 36;
      ctx.beginPath();
      ctx.moveTo(ex - 62, cy + 26);
      ctx.quadraticCurveTo(ex, cy - 66, ex + 62, cy + 26);
      ctx.stroke();
    } else {
      // round glowing eyes that squash shut when blinking
      const h = Math.max(10, 112 * (1 - blink));
      ctx.beginPath();
      ctx.ellipse(ex, cy, 56, h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      if (blink < 0.6) {
        ctx.save();
        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.ellipse(ex + 18, cy - h * 0.22, 14, Math.max(3, 18 * (1 - blink)), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  // tiny mouth: a smile that grows into an open happy smile
  const my = cy + 120;
  const mw = 34 + 22 * smile;
  if (smile > 0.55) {
    ctx.beginPath();
    ctx.moveTo(cx - mw, my - 8);
    ctx.quadraticCurveTo(cx, my + 4 + 60 * smile, cx + mw, my - 8);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.lineWidth = 17;
    ctx.beginPath();
    ctx.moveTo(cx - mw, my - 6);
    ctx.quadraticCurveTo(cx, my + 26 + 20 * smile, cx + mw, my - 6);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------- model ----------
function heartShape(size) {
  const s = new THREE.Shape();
  const k = size;
  s.moveTo(0, -0.9 * k);
  s.bezierCurveTo(-0.1 * k, -0.75 * k, -1.0 * k, -0.3 * k, -1.0 * k, 0.25 * k);
  s.bezierCurveTo(-1.0 * k, 0.8 * k, -0.35 * k, 1.0 * k, 0, 0.5 * k);
  s.bezierCurveTo(0.35 * k, 1.0 * k, 1.0 * k, 0.8 * k, 1.0 * k, 0.25 * k);
  s.bezierCurveTo(1.0 * k, -0.3 * k, 0.1 * k, -0.75 * k, 0, -0.9 * k);
  return s;
}

function glowTexture(color) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, color);
  g.addColorStop(0.25, color.replace(',1)', ',0.45)'));
  g.addColorStop(1, color.replace(',1)', ',0)'));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function contactShadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(20,40,80,0.55)');
  g.addColorStop(0.45, 'rgba(20,40,80,0.22)');
  g.addColorStop(1, 'rgba(20,40,80,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

function buildRobot() {
  const M = {
    white: new THREE.MeshPhysicalMaterial({ color: PALETTE.white, roughness: 0.22, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06, sheen: 0.15, sheenColor: new THREE.Color(0xdfeaff) }),
    blue: new THREE.MeshPhysicalMaterial({ color: PALETTE.blue, roughness: 0.28, clearcoat: 0.9, clearcoatRoughness: 0.08 }),
    bluePale: new THREE.MeshPhysicalMaterial({ color: PALETTE.bluePale, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.1 }),
    joint: new THREE.MeshPhysicalMaterial({ color: PALETTE.joint, roughness: 0.35, metalness: 0.2, clearcoat: 0.5 }),
    screen: new THREE.MeshPhysicalMaterial({ color: PALETTE.screen, roughness: 0.1, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.02 }),
    glow: new THREE.MeshBasicMaterial({ color: 0x66e6ff, toneMapped: false }),
    glowBlue: new THREE.MeshBasicMaterial({ color: 0x7fd6ff, toneMapped: false }),
    heart: new THREE.MeshBasicMaterial({ color: 0x9ee9ff, toneMapped: false }),
  };
  const shadowy = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
  const mesh = (geo, mat) => shadowy(new THREE.Mesh(geo, mat));

  const root = new THREE.Group(); // yaw toward camera
  const rig = new THREE.Group(); // bounce / squash
  root.add(rig);

  // ----- legs -----
  const legs = {};
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.2, 0.42, 0);
    const leg = mesh(new THREE.CapsuleGeometry(0.12, 0.16, 8, 24), M.white);
    leg.position.y = -0.15;
    const cuff = mesh(new THREE.TorusGeometry(0.115, 0.03, 12, 32), M.blue);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.26;
    const foot = mesh(new THREE.SphereGeometry(0.17, 40, 24), M.blue);
    foot.scale.set(1, 0.55, 1.35);
    foot.position.set(0, -0.327, 0.05);
    const sole = mesh(new THREE.SphereGeometry(0.17, 40, 24), M.white);
    sole.scale.set(1.02, 0.3, 1.37);
    sole.position.set(0, -0.37, 0.05);
    hip.add(leg, cuff, foot, sole);
    rig.add(hip);
    legs[side] = hip;
  }

  // ----- torso -----
  const torso = new THREE.Group();
  torso.position.y = 0.78;
  rig.add(torso);
  const body = mesh(new THREE.SphereGeometry(0.5, 64, 48), M.white);
  body.scale.set(0.95, 0.86, 0.86);
  torso.add(body);
  // pale-blue belly panel
  const belly = mesh(new THREE.SphereGeometry(0.505, 64, 32, Math.PI / 2 - 0.62, 1.24, 1.25, 1.1), M.bluePale);
  belly.scale.copy(body.scale);
  torso.add(belly);
  // glowing heart on the chest
  const heart = new THREE.Mesh(
    new THREE.ExtrudeGeometry(heartShape(0.075), { depth: 0.025, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 4, curveSegments: 24 }),
    M.heart,
  );
  heart.position.set(0, 0.075, 0.41);
  heart.rotation.x = -0.12;
  torso.add(heart);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(90,210,255,1)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, opacity: 0.9 }));
  halo.scale.set(0.3, 0.3, 1);
  halo.position.set(0, 0.075, 0.47);
  torso.add(halo);
  const heartLight = new THREE.PointLight(0x5fd8ff, 0.35, 0.9, 2);
  heartLight.position.set(0, 0.08, 0.55);
  torso.add(heartLight);
  // LED collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.028, 16, 64), M.glowBlue);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.39;
  torso.add(collar);
  const neck = mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.12, 40), M.joint);
  neck.position.y = 0.43;
  torso.add(neck);

  // ----- arms -----
  const arms = {};
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.47, 0.16, 0);
    const ball = mesh(new THREE.SphereGeometry(0.1, 32, 20), M.blue);
    const upper = mesh(new THREE.CapsuleGeometry(0.085, 0.12, 8, 20), M.white);
    upper.position.y = -0.12;
    const elbow = new THREE.Group();
    elbow.position.y = -0.22;
    const fore = mesh(new THREE.CapsuleGeometry(0.08, 0.08, 8, 20), M.white);
    fore.position.y = -0.07;
    const cuff = mesh(new THREE.TorusGeometry(0.083, 0.022, 12, 32), M.blue);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.13;
    const hand = mesh(new THREE.SphereGeometry(0.125, 40, 28), M.white);
    hand.scale.set(1, 1.05, 0.9);
    hand.position.y = -0.235;
    const thumb = mesh(new THREE.SphereGeometry(0.05, 24, 16), M.white);
    thumb.position.set(-side * 0.08, -0.2, 0.06);
    elbow.add(fore, cuff, hand, thumb);
    shoulder.add(ball, upper, elbow);
    torso.add(shoulder);
    arms[side] = { shoulder, elbow };
  }

  // ----- head -----
  const neckPivot = new THREE.Group();
  neckPivot.position.y = 0.47; // torso-local
  torso.add(neckPivot);
  const head = new THREE.Group();
  head.position.y = 0.6;
  neckPivot.add(head);
  const HS = new THREE.Vector3(1.12, 0.95, 1.0);
  const skull = mesh(new THREE.SphereGeometry(0.72, 96, 64), M.white);
  skull.scale.copy(HS);
  head.add(skull);

  // LED face screen: a curved patch of the head with a rounded-rectangle mask
  const PHI = 1.95; // horizontal span (radians)
  const TH0 = 0.93; // from top
  const TH = 1.22; // vertical span
  const mask = makeScreenMask();
  const screenGeo = new THREE.SphereGeometry(0.728, 96, 48, Math.PI / 2 - PHI / 2, PHI, TH0, TH);
  const screen = new THREE.Mesh(screenGeo, M.screen.clone());
  screen.material.alphaMap = mask;
  screen.material.alphaTest = 0.5;
  screen.scale.copy(HS);
  screen.castShadow = false;
  screen.receiveShadow = true;
  head.add(screen);
  // the face itself, drawn additively just above the glass
  const faceCanvas = document.createElement('canvas');
  faceCanvas.width = FACE_W;
  faceCanvas.height = FACE_H;
  const faceCtx = faceCanvas.getContext('2d');
  const faceTex = new THREE.CanvasTexture(faceCanvas);
  faceTex.colorSpace = THREE.SRGBColorSpace;
  faceTex.anisotropy = 8;
  const face = new THREE.Mesh(
    new THREE.SphereGeometry(0.731, 96, 48, Math.PI / 2 - PHI / 2, PHI, TH0, TH),
    new THREE.MeshBasicMaterial({ map: faceTex, alphaMap: mask, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  );
  face.scale.copy(HS);
  head.add(face);
  const faceLight = new THREE.PointLight(0x40dcff, 0.5, 1.6, 2);
  faceLight.position.set(0, -0.75, 0.75);
  head.add(faceLight);

  // headphones: band + ear cups with glowing rings
  const band = mesh(new THREE.TorusGeometry(0.86, 0.065, 20, 96, Math.PI), M.blue);
  band.scale.set(1, 0.86, 1);
  band.position.z = -0.06;
  head.add(band);
  for (const side of [-1, 1]) {
    const cup = new THREE.Group();
    cup.position.set(side * 0.79, -0.02, -0.03);
    const shell = mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.16, 64), M.white);
    shell.rotation.z = Math.PI / 2;
    const cap = mesh(new THREE.SphereGeometry(0.25, 48, 32), M.blue);
    cap.scale.set(0.32, 1, 1);
    cap.position.x = side * 0.08;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.022, 16, 64), M.glow);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = side * 0.145;
    cup.add(shell, cap, ring);
    head.add(cup);
  }

  // ----- props: water bottle (held in the right hand) and a laptop -----
  const bottle = new THREE.Group();
  bottle.position.set(0, -0.235, 0.13);
  const btlGlass = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.075, 0.24, 8, 32),
    new THREE.MeshPhysicalMaterial({ color: 0xd8f3ff, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.4, depthWrite: false }),
  );
  btlGlass.position.y = 0.09;
  const btlWater = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.16, 8, 24), new THREE.MeshPhysicalMaterial({ color: 0x1593ff, roughness: 0.1, clearcoat: 1, emissive: 0x0a62c8, emissiveIntensity: 0.5 }));
  btlWater.position.y = 0.05;
  const btlCap = mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.07, 24), M.blue);
  btlCap.position.y = 0.29;
  bottle.add(btlWater, btlGlass, btlCap);
  bottle.scale.setScalar(0.001);
  arms[-1].elbow.add(bottle);

  const laptop = new THREE.Group();
  const lapMat = new THREE.MeshPhysicalMaterial({ color: 0xc9d2de, roughness: 0.35, metalness: 0.6, clearcoat: 0.6 });
  const base = mesh(new THREE.BoxGeometry(0.62, 0.035, 0.42), lapMat);
  base.position.y = 0.018;
  const lid = new THREE.Group();
  lid.position.set(0, 0.035, -0.2);
  lid.rotation.x = -0.25;
  const lidBox = mesh(new THREE.BoxGeometry(0.62, 0.42, 0.025), lapMat);
  lidBox.position.y = 0.21;
  const lapCanvas = document.createElement('canvas');
  lapCanvas.width = 256;
  lapCanvas.height = 170;
  const lapCtx = lapCanvas.getContext('2d');
  const lapTex = new THREE.CanvasTexture(lapCanvas);
  lapTex.colorSpace = THREE.SRGBColorSpace;
  const lapScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.37), new THREE.MeshBasicMaterial({ map: lapTex, toneMapped: false }));
  lapScreen.position.set(0, 0.21, 0.0135);
  lid.add(lidBox, lapScreen);
  laptop.add(base, lid);
  laptop.scale.setScalar(0.001);
  rig.add(laptop);

  return { root, rig, torso, neckPivot, head, arms, legs, heart, halo, heartLight, collar, faceCtx, faceTex, bottle, laptop, lapCtx, lapTex, M };
}

function drawLaptop(ctx, tick) {
  ctx.fillStyle = '#e6f3ff';
  ctx.fillRect(0, 0, 256, 170);
  ctx.fillStyle = '#c4dcf5';
  for (let i = 0; i < 4; i++) ctx.fillRect(22, 24 + i * 22, 120 - i * 18, 9);
  if (tick > 0.01) {
    ctx.strokeStyle = '#1f8f4e';
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const pts = [[112, 98], [146, 132], [212, 58]];
    const len1 = Math.hypot(34, 34);
    const len2 = Math.hypot(66, 74);
    let left = tick * (len1 + len2);
    ctx.beginPath();
    ctx.moveTo(...pts[0]);
    const a = Math.min(1, left / len1);
    ctx.lineTo(pts[0][0] + 34 * a, pts[0][1] + 34 * a);
    left -= len1;
    if (left > 0) {
      const b = Math.min(1, left / len2);
      ctx.lineTo(pts[1][0] + 66 * b, pts[1][1] - 74 * b);
    }
    ctx.stroke();
  }
}

// ---------- poses ----------
// A pose is a flat set of numbers; the renderer blends between poses so
// switching from one reminder to another is always smooth.
const ACCENTS = {
  wave: 0x7cb4ff, idle: 0x7cb4ff, water: 0x5fa2ff, stretch: 0xffa94d,
  eyes: 0x7fd65a, walk: 0xa98bff, posture: 0xff6f6f, cheer: 0x7cb4ff,
};

function basePose() {
  return {
    rigY: 0, sy: 1, torsoRx: 0, torsoRz: 0,
    neckRy: 0, neckRx: 0, neckRz: 0,
    aSz: -0.22, aSx: 0, aEz: 0, aEx: 0, // character's right arm (nearer the camera)
    bSz: 0.22, bSx: 0, bEz: 0, bEx: 0, // left arm
    lA: 0, lB: 0, // legs (hip rotation x)
    bottle: 0, bottleTilt: 0, laptop: 0, tick: 0,
    blink: 0, happy: 0, closed: 0, lookX: 0, lookY: 0, smile: 0.3, blush: 0,
  };
}

const SIT_Y = -0.33; // lowers the body so it sits on the taskbar edge
const SIT_LEGS = -1.2; // thighs forward, feet over the edge

function blinkAt(t, period = 4.3) {
  const c = ((t % period) + period) % period;
  return pulse(c, period - 0.22, period - 0.02);
}

function poseWave(t, yaw) {
  const p = basePose();
  t = ((t % LOOP_SECONDS) + LOOP_SECONDS) % LOOP_SECONDS;
  const look = seg(t, 0.75, 1.3) * (1 - seg(t, 5.2, 5.95));
  const raise = seg(t, 1.3, 1.75) * (1 - seg(t, 3.35, 3.85));
  const waveK = seg(t, 1.65, 1.85) * (1 - seg(t, 3.2, 3.4));
  const smile = seg(t, 1.5, 1.9) * (1 - seg(t, 4.4, 4.9));
  const cute = pulse(t, 3.45, 4.45);
  const squash1 = pulse(t, 4.4, 4.62);
  const air = pulse(t, 4.58, 4.86);
  const squash2 = pulse(t, 4.84, 5.08);
  const breathe = Math.sin((t / LOOP_SECONDS) * Math.PI * 2 * 3);
  const faceCam = -yaw * 0.85;
  Object.assign(p, {
    rigY: air * 0.17,
    sy: (1 - 0.075 * squash1 + 0.045 * air - 0.06 * squash2) * (1 + 0.006 * breathe),
    torsoRz: 0.03 * raise,
    neckRy: lerp(faceCam - 0.42, faceCam, look),
    neckRx: lerp(0.06, -0.04, look) + 0.015 * breathe,
    neckRz: 0.17 * cute,
    aSz: lerp(-0.22, -2.1, raise),
    aSx: lerp(0, -0.3, raise),
    aEz: lerp(0, -0.65, raise) + waveK * Math.sin((t - 1.75) * Math.PI * 2 * 1.9) * 0.45,
    bSz: 0.22 + 0.35 * air + 0.04 * breathe,
    bEz: 0.15 * air,
    lA: -0.25 * air,
    lB: 0.15 * air,
    blink: Math.min(1, pulse(t, 0.32, 0.52) + pulse(t, 5.35, 5.55)),
    happy: t > 1.7 && t < 4.45 ? 1 : 0,
    lookX: lerp(-0.65, 0, look),
    lookY: lerp(0.15, 0, look),
    smile,
    blush: smile * 0.6,
  });
  return p;
}

function poseSitting(mode, t, yaw) {
  const p = basePose();
  const faceCam = -yaw * 0.9;
  p.rigY = SIT_Y;
  p.lA = SIT_LEGS;
  p.lB = SIT_LEGS;
  p.neckRy = faceCam;
  p.aSz = -0.35;
  p.bSz = 0.35;
  p.aSx = -0.45;
  p.bSx = -0.45; // hands resting on the lap
  const TAU = Math.PI * 2;

  switch (mode) {
    case 'idle': {
      // swinging legs and nodding along to the music in its headphones
      const beat = TAU * t / 1.6;
      p.lA += 0.2 * Math.sin(beat);
      p.lB += 0.2 * Math.sin(beat + Math.PI);
      p.neckRz = 0.07 * Math.sin(beat);
      p.neckRx = 0.04 * Math.sin(beat * 2);
      p.sy = 1 + 0.008 * Math.sin(beat * 2);
      p.blink = blinkAt(t);
      p.lookX = 0.45 * Math.sin(TAU * t / 11);
      p.neckRy += 0.2 * Math.sin(TAU * t / 11);
      p.smile = 0.35;
      break;
    }
    case 'water': {
      const c = t % 4;
      const drink = seg(c, 0.7, 1.3) * (1 - seg(c, 3.0, 3.6));
      p.bottle = 1;
      p.aSz = lerp(-0.35, -0.2, drink);
      p.aSx = lerp(-0.6, -2.25, drink);
      p.aEx = lerp(-0.5, 0, drink);
      p.bottleTilt = lerp(0, 2.75, seg(c, 0.9, 1.4) * (1 - seg(c, 2.9, 3.4)));
      // thumbs-up with the other hand
      p.bSz = 1.15;
      p.bSx = -0.3;
      p.bEz = 1.25;
      p.neckRx = -0.16 * drink;
      p.closed = drink > 0.6 ? 1 : 0;
      p.happy = drink > 0.6 ? 0 : 1;
      p.smile = 0.75;
      p.blush = 0.45;
      p.lA += 0.12 * Math.sin(TAU * t / 1.2);
      p.lB += 0.12 * Math.sin(TAU * t / 1.2 + Math.PI);
      break;
    }
    case 'stretch': {
      const sway = Math.sin(TAU * t / 3);
      p.aSz = -2.75 + 0.1 * sway;
      p.bSz = 2.75 + 0.1 * sway;
      p.aSx = 0;
      p.bSx = 0;
      p.aEz = -0.35;
      p.bEz = 0.35;
      p.torsoRz = 0.13 * sway;
      p.neckRz = 0.08 * sway;
      p.sy = 1.02;
      p.closed = 1;
      p.smile = 0.8;
      p.blush = 0.4;
      break;
    }
    case 'eyes': {
      const br = Math.sin(TAU * t / 4);
      p.sy = 1 + 0.015 * br;
      p.neckRx = 0.05 + 0.03 * br;
      p.closed = 1;
      p.smile = 0.4;
      p.aSx = -0.7;
      p.bSx = -0.7;
      p.aEx = -0.4;
      p.bEx = -0.4;
      break;
    }
    case 'walk': {
      const w = TAU * t / 0.7;
      p.lA = -0.85 + 0.55 * Math.sin(w);
      p.lB = -0.85 - 0.55 * Math.sin(w);
      p.aSx = 0.55 * Math.sin(w);
      p.bSx = -0.55 * Math.sin(w);
      p.aSz = -0.3;
      p.bSz = 0.3;
      p.rigY = SIT_Y + 0.035 * Math.abs(Math.sin(w));
      p.neckRz = 0.05 * Math.sin(w);
      p.lookX = 0.35 * Math.sin(TAU * t / 2.8);
      p.blink = blinkAt(t, 3.1);
      p.smile = 0.65;
      break;
    }
    case 'posture': {
      const c = t % 4;
      const up = seg(c, 1.0, 1.5) * (1 - seg(c, 3.55, 3.95));
      p.laptop = 1;
      p.torsoRx = lerp(0.2, 0, up);
      p.neckRx = lerp(0.14, -0.06, up);
      p.neckRz = lerp(0.12, 0, up);
      p.sy = lerp(0.95, 1.03, up);
      p.aSx = -1.0;
      p.bSx = -1.0;
      p.aEx = -0.3;
      p.bEx = -0.3;
      p.tick = seg(c, 1.5, 1.95) * (1 - seg(c, 3.5, 3.6));
      p.happy = up > 0.5 ? 1 : 0;
      p.lookY = lerp(0.6, 0, up);
      p.smile = lerp(0.1, 0.7, up);
      break;
    }
    case 'cheer': {
      const hop = Math.abs(Math.sin(TAU * t / 0.9));
      p.rigY = SIT_Y + 0.13 * hop;
      p.aSz = -2.6 + 0.25 * Math.sin(TAU * t / 0.45);
      p.bSz = 2.6 - 0.25 * Math.sin(TAU * t / 0.45);
      p.aSx = 0;
      p.bSx = 0;
      p.lA = SIT_LEGS + 0.3 * hop;
      p.lB = SIT_LEGS + 0.3 * hop;
      p.happy = 1;
      p.smile = 1;
      p.blush = 0.7;
      break;
    }
    default:
      break;
  }
  return p;
}

const DISCRETE = new Set(['happy', 'closed', 'blink']);

export async function createBuddy3D(canvas, opts = {}) {
  const yaw = opts.yaw ?? 0.5;
  const taskbar = opts.framing === 'taskbar';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: !!opts.capture, powerPreference: 'low-power' });
  renderer.setPixelRatio(opts.pixelRatio || Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = !taskbar; // save GPU on the always-on taskbar buddy
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.85;

  const camera = new THREE.PerspectiveCamera(taskbar ? 22 : opts.fov ?? 26, 1, 0.1, 50);
  if (taskbar) {
    camera.position.set(0, 1.35, 7.9);
    camera.lookAt(0, 1.1, 0);
  } else {
    camera.position.set(0, 1.55, 7.2);
    camera.lookAt(0, 1.22, 0);
  }

  // studio lighting
  scene.add(new THREE.HemisphereLight(0xffffff, 0xcfe2ff, taskbar ? 0.8 : 0.55));
  const key = new THREE.DirectionalLight(0xffffff, 2.3);
  key.position.set(3.2, 5.5, 4.2);
  key.castShadow = !taskbar;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -2.5;
  key.shadow.camera.right = 2.5;
  key.shadow.camera.top = 3.5;
  key.shadow.camera.bottom = -1;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 6;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xe4f0ff, 0.7);
  fill.position.set(-4, 2.5, 3);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0x74bcff, 1.8);
  rim.position.set(-2.5, 3.5, -4.5);
  scene.add(rim);

  // ground: shadow-only plane + soft contact shadow (keeps the background transparent)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.ShadowMaterial({ color: 0x1b3a66, opacity: 0.16 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.visible = !taskbar;
  scene.add(ground);
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 1.25),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.002;
  contact.visible = !taskbar;
  scene.add(contact);

  const R = buildRobot();
  R.root.rotation.y = yaw;
  scene.add(R.root);

  let mode = opts.mode || (taskbar ? 'idle' : 'wave');
  let current = null;
  const accent = new THREE.Color(ACCENTS[mode] || ACCENTS.idle);
  const accentTarget = accent.clone();
  const pale = new THREE.Color();
  const WHITE = new THREE.Color(0xffffff);
  let lastTick = -1;

  function poseFor(m, t) {
    return m === 'wave' ? poseWave(t, yaw) : poseSitting(m, t, yaw);
  }

  function apply(p, t) {
    R.rig.position.y = p.rigY;
    R.rig.scale.set(1 + (1 - p.sy) * 0.6, p.sy, 1 + (1 - p.sy) * 0.6);
    R.torso.rotation.x = p.torsoRx;
    R.torso.rotation.z = p.torsoRz;
    R.neckPivot.rotation.set(p.neckRx, p.neckRy, p.neckRz);
    const A = R.arms[-1];
    const B = R.arms[1];
    A.shoulder.rotation.set(p.aSx, 0, p.aSz);
    A.elbow.rotation.set(p.aEx, 0, p.aEz);
    B.shoulder.rotation.set(p.bSx, 0, p.bSz);
    B.elbow.rotation.set(p.bEx, 0, p.bEz);
    R.legs[-1].rotation.x = p.lA;
    R.legs[1].rotation.x = p.lB;
    R.bottle.scale.setScalar(Math.max(0.001, p.bottle * 1.6));
    R.bottle.rotation.x = p.bottleTilt;
    R.laptop.scale.setScalar(Math.max(0.001, p.laptop));
    R.laptop.position.set(0.5, 0.33, 0.62);
    R.laptop.rotation.y = -0.55;
    const tickQ = Math.round(p.tick * 20) / 20;
    if (p.laptop > 0.01 && tickQ !== lastTick) {
      drawLaptop(R.lapCtx, tickQ);
      R.lapTex.needsUpdate = true;
      lastTick = tickQ;
    }

    // heartbeat
    const beat = Math.pow(Math.max(0, Math.sin((t / LOOP_SECONDS) * Math.PI * 2 * 6)), 8);
    const h = 1 + 0.12 * beat;
    R.heart.scale.set(h, h, 1);
    R.heartLight.intensity = 0.3 + 0.35 * beat;
    R.halo.material.opacity = 0.3 + 0.35 * beat;

    // accent colour ("outfit") for the current break
    R.M.blue.color.copy(accent);
    R.M.bluePale.color.copy(pale.copy(accent).lerp(WHITE, 0.72));

    drawFace(R.faceCtx, { ...p, rim: 0.5 + 0.5 * beat });
    R.faceTex.needsUpdate = true;
  }

  function resize(w, h) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  const w = opts.width || canvas.clientWidth || 512;
  const h = opts.height || canvas.clientHeight || 512;
  resize(w, h);

  let raf = 0;
  let t0 = 0;
  let paused = 0;
  let fpsCap = opts.fps || 60;
  let last = 0;
  let modeStart = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (now - last < 1000 / fpsCap - 1) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016;
    last = now;
    const t = (now - t0) / 1000;
    const target = poseFor(mode, mode === 'wave' ? t : t - modeStart);
    // blend toward the target pose
    const k = 1 - Math.exp(-dt * 9);
    if (!current) current = { ...target };
    for (const key of Object.keys(target)) {
      current[key] = DISCRETE.has(key) ? target[key] : lerp(current[key], target[key], k);
    }
    accent.lerp(accentTarget, 1 - Math.exp(-dt * 5));
    apply(current, t);
    renderer.render(scene, camera);
  }

  return {
    renderAt(t, m = mode) {
      accent.set(ACCENTS[m] || ACCENTS.idle);
      apply(poseFor(m, t), t);
      renderer.render(scene, camera);
    },
    setMode(m) {
      if (m === mode) return;
      mode = m;
      accentTarget.set(ACCENTS[m] || ACCENTS.idle);
      modeStart = (performance.now() - t0) / 1000;
    },
    get mode() { return mode; },
    setFps(f) { fpsCap = f; },
    start() {
      if (raf) return;
      t0 = performance.now() - paused * 1000;
      last = 0;
      raf = requestAnimationFrame(frame);
    },
    stop() {
      if (!raf) return;
      cancelAnimationFrame(raf);
      raf = 0;
      paused = (performance.now() - t0) / 1000;
    },
    resize,
    renderer,
    scene,
    camera,
  };
}
