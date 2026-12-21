const $ = (id) => document.getElementById(id);
const robot = $('robot');
const bubble = $('bubble');
let current = null;
let countdown = null;
const IDLE_COLOR = { color: '#3d7be0', dark: '#2a5db5' };

function setMode(mode, colors = IDLE_COLOR) {
  window.__buddyMode = mode;
  if (window.__buddy3d) window.__buddy3d.setMode(mode);
  robot.setAttribute('class', `m-${mode}`);
  robot.style.setProperty('--hood', colors.color);
  robot.style.setProperty('--hoodDark', colors.dark);
}

function chime() {
  try {
    const ctx = new AudioContext();
    [784, 1047].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const t = ctx.currentTime + i * 0.14;
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.55);
    });
    setTimeout(() => ctx.close(), 1200);
  } catch {}
}

// ---------- idle ----------
window.sip.onIdle(({ flip }) => {
  clearInterval(countdown);
  current = null;
  document.body.className = 'idle';
  document.body.classList.toggle('flip', !!flip);
  bubble.classList.remove('show');
  setMode('idle');
});

window.sip.onStatus((s) => {
  $('tipWater').textContent = `💧 ${(s.waterMl / 1000).toFixed(1)} / ${(s.goalMl / 1000).toFixed(1)} L today`;
  $('tipNext').textContent = s.next;
});

// ---------- reminder ----------
window.sip.onShow((p) => {
  current = p;
  clearInterval(countdown);
  document.body.className = 'alert';
  document.body.classList.toggle('flip', !!p.flip);
  setMode(p.type, p);

  $('bIcon').textContent = p.icon;
  $('bTitle').textContent = p.title;
  $('bMsg').textContent = p.message;
  $('snoozeMin').textContent = p.snoozeMin;
  const extra = $('bExtra');
  extra.textContent = '';
  const done = $('btnDone');
  done.disabled = false;
  $('doneLbl').textContent = 'Done';

  if (p.type === 'water') {
    const bar = document.createElement('div');
    bar.className = 'bar';
    const fill = document.createElement('div');
    fill.className = 'fill';
    fill.style.width = `${Math.min(100, Math.round((p.waterMl / p.goalMl) * 100))}%`;
    bar.append(fill);
    const txt = document.createElement('span');
    txt.textContent = `${p.waterMl} / ${p.goalMl} ml`;
    const big = document.createElement('button');
    big.textContent = `+ Bottle ${p.bottleMl} ml`;
    big.onclick = () => finish(p.bottleMl);
    extra.append(bar, txt, big);
    $('doneLbl').textContent = `Done (+${p.glassMl} ml)`;
  }

  if (p.countdown) {
    let left = p.countdown;
    done.disabled = true;
    $('doneLbl').textContent = `Look away… ${left}s`;
    countdown = setInterval(() => {
      left -= 1;
      if (left > 0) {
        $('doneLbl').textContent = `Look away… ${left}s`;
      } else {
        clearInterval(countdown);
        done.disabled = false;
        $('doneLbl').textContent = 'Done';
        chime();
      }
    }, 1000);
  }

  bubble.classList.remove('show');
  requestAnimationFrame(() => requestAnimationFrame(() => bubble.classList.add('show')));
  if (p.sound) chime();
});

function finish(ml) {
  if (!current) return;
  const p = current;
  current = null;
  clearInterval(countdown);
  bubble.classList.remove('show');
  setMode('cheer', p);
  setTimeout(() => window.sip.done(p.type, p.type === 'water' ? ml || p.glassMl : 0), 1400);
}

$('btnDone').onclick = () => finish();
$('btnLater').onclick = () => {
  if (!current) return;
  const t = current.type;
  current = null;
  clearInterval(countdown);
  bubble.classList.remove('show');
  setTimeout(() => window.sip.snooze(t), 250);
};
$('btnClose').onclick = () => {
  if (!current) return;
  const t = current.type;
  current = null;
  clearInterval(countdown);
  bubble.classList.remove('show');
  setTimeout(() => window.sip.skip(t), 250);
};

// ---------- hover, click-through, drag ----------
// Transparent parts of the window let clicks through to whatever is below.
document.querySelectorAll('.hit').forEach((el) => {
  el.addEventListener('mouseenter', () => {
    window.sip.setHit(true);
    if (el.id === 'robotBox') document.body.classList.add('hover');
  });
  el.addEventListener('mouseleave', () => {
    window.sip.setHit(false);
    if (el.id === 'robotBox') document.body.classList.remove('hover');
  });
});

const box = $('robotBox');
let drag = null;
box.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  drag = { x: e.screenX, moved: false };
  box.setPointerCapture(e.pointerId);
  if (document.body.classList.contains('idle')) window.sip.dragStart();
});
box.addEventListener('pointermove', (e) => {
  if (drag && Math.abs(e.screenX - drag.x) > 4) {
    drag.moved = true;
    box.classList.add('dragging');
  }
});
const endDrag = () => {
  if (!drag) return;
  const { moved } = drag;
  drag = null;
  box.classList.remove('dragging');
  window.sip.dragEnd();
  if (!moved) window.sip.clickBuddy();
};
box.addEventListener('pointerup', endDrag);
box.addEventListener('pointercancel', endDrag);
window.addEventListener('blur', () => { if (drag) endDrag(); });

setMode('idle');
