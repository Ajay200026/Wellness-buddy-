const $ = (id) => document.getElementById(id);
let S = null;

function row(type, s) {
  const m = s.meta[type];
  const on = !!s.settings.enabled[type];
  const el = document.createElement('div');
  el.className = 'row' + (on ? '' : ' off');

  const ic = document.createElement('div');
  ic.className = 'ic';
  ic.style.background = m.color + '22';
  ic.textContent = m.icon;

  const txt = document.createElement('div');
  txt.className = 'txt';
  const name = document.createElement('b');
  name.textContent = m.name;
  const sub = document.createElement('small');
  sub.textContent = `Every ${s.settings[type + 'EveryMin']} min`;
  const tryBtn = document.createElement('button');
  tryBtn.className = 'try';
  tryBtn.textContent = 'try now';
  tryBtn.onclick = () => window.sip.preview(type);
  sub.append(' · ', tryBtn);
  txt.append(name, sub);

  const sw = document.createElement('label');
  sw.className = 'switch';
  sw.title = on ? `Turn ${m.name} off` : `Turn ${m.name} on`;
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = on;
  input.setAttribute('aria-label', m.name);
  input.onchange = async () => {
    render(await window.sip.saveSettings({ enabled: { ...S.settings.enabled, [type]: input.checked } }));
  };
  sw.append(input, document.createElement('span'));

  el.append(ic, txt, sw);
  return el;
}

function render(s) {
  S = s;
  const ml = s.today.waterMl;
  const goal = s.settings.dailyGoalMl;
  $('wText').textContent = `${ml} / ${goal} ml`;
  $('wFill').style.width = `${Math.min(100, (ml / goal) * 100)}%`;
  $('addGlass').textContent = `+ Glass ${s.settings.glassMl}`;
  $('addBottle').textContent = `+ Bottle ${s.settings.bottleMl}`;
  $('rows').replaceChildren(...s.types.map((t) => row(t, s)));
  $('next').textContent = s.next;
  $('pauseBtn').textContent = s.paused ? 'Resume' : 'Pause 1h';
}

$('addGlass').onclick = async () => render(await window.sip.logWater(S.settings.glassMl));
$('addBottle').onclick = async () => render(await window.sip.logWater(S.settings.bottleMl));
$('undo').onclick = async () => render(await window.sip.undoWater());
$('pauseBtn').onclick = async () => render(await (S.paused ? window.sip.resume() : window.sip.pause(60)));
$('gear').onclick = () => window.sip.openDashboard('settings');
$('dashBtn').onclick = () => window.sip.openDashboard('today');
$('min').onclick = () => window.sip.hidePanel();
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.sip.hidePanel(); });

window.sip.onState(render);
window.sip.getState().then(render);
