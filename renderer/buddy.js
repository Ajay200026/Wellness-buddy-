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

function sound(name, p = current) {
  if (p && p.sound && window.BuddySounds) window.BuddySounds.play(name, p.volume);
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

// One-off gestures while idle (wave on first launch, point when the panel opens).
window.sip.onGesture((g) => {
  if (document.body.classList.contains('idle') && window.__buddy3d) window.__buddy3d.setMode(g);
});

window.sip.onStatus((s) => {
  $('tipWater').textContent = `💧 ${(s.waterMl / 1000).toFixed(1)} / ${(s.goalMl / 1000).toFixed(1)} L today`;
  $('tipNext').textContent = s.next;
  chatty = !!s.chatty;
  tips = s.tips || tips;
});

// ---------- idle life: greetings, little moves and tips ----------
let chatty = false;
let tips = [];
let sayTimer = null;
let restTimer = null;
const isIdle = () => document.body.classList.contains('idle');

function hush() {
  clearTimeout(sayTimer);
  clearTimeout(restTimer);
  document.body.classList.remove('saying');
}

function move(gesture, ms = 5000) {
  if (!window.__buddy3d) return;
  clearTimeout(restTimer);
  window.__buddy3d.setMode(gesture);
  restTimer = setTimeout(() => { if (isIdle()) window.__buddy3d.setMode('idle'); }, ms);
}

function say(text, gesture) {
  if (!isIdle()) return;
  hush();
  $('say').textContent = text;
  document.body.classList.add('saying');
  sayTimer = setTimeout(() => document.body.classList.remove('saying'), 7000);
  if (gesture) move(gesture);
}

window.sip.onSay(({ text, gesture }) => say(text, gesture));

const MOVES = ['wave', 'point', 'stretch', 'water', 'eyes'];
const pickOne = (list) => list[Math.floor(Math.random() * list.length)];

// something small every 2-4 minutes; every third time with a tip
let turns = 0;
(function live() {
  setTimeout(() => {
    if (chatty && isIdle() && !drag && !document.body.classList.contains('saying')) {
      turns += 1;
      if (turns % 3 === 0 && tips.length) say(pickOne(tips), 'wave');
      else move(pickOne(MOVES));
    }
    live();
  }, 120000 + Math.random() * 120000);
})();

// ---------- reminder ----------
window.sip.onShow((p) => {
  current = p;
  hush();
  clearInterval(countdown);
  document.body.className = 'alert';
  document.body.classList.toggle('flip', !!p.flip);
  setMode(p.type, p);

  $('bIcon').textContent = p.icon;
  $('bTitle').textContent = p.title;
  $('bMsg').textContent = p.message;
  $('bWhy').hidden = !p.why;
  $('bWhy').textContent = p.why ? `✅ ${p.why.benefit}` : '';
  $('laterLbl').textContent = p.laterLabel || `Remind in ${p.snoozeMin} min`;
  const extra = $('bExtra');
  extra.textContent = '';
  const done = $('btnDone');
  done.disabled = false;
  $('doneLbl').textContent = p.doneLabel || 'Done';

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
        sound('eyes', p);
      }
    }, 1000);
  }

  bubble.classList.remove('show');
  requestAnimationFrame(() => requestAnimationFrame(() => bubble.classList.add('show')));
  sound(p.type, p);
  if (p.speak && window.BuddySounds) setTimeout(() => window.BuddySounds.speak(`${p.title} ${p.message}`, p.volume), 900);
});

function finish(ml) {
  if (!current) return;
  const p = current;
  current = null;
  clearInterval(countdown);
  bubble.classList.remove('show');
  setMode('cheer', p);
  sound('done', p);
  setTimeout(() => window.sip.done(p.type, p.type === 'water' ? ml || p.glassMl : 0), 1400);
}

$('btnDone').onclick = () => finish();
$('btnLater').onclick = () => {
  if (!current) return;
  const p = current;
  current = null;
  clearInterval(countdown);
  bubble.classList.remove('show');
  setMode('snooze', p);
  sound('snooze', p);
  setTimeout(() => window.sip.snooze(p.type), 1100);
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
  if (!moved) {
    if (document.body.classList.contains('idle') && window.__buddy3d) window.__buddy3d.setMode('point');
    window.sip.clickBuddy();
  }
};
box.addEventListener('pointerup', endDrag);
box.addEventListener('pointercancel', endDrag);
window.addEventListener('blur', () => { if (drag) endDrag(); });

setMode('idle');
