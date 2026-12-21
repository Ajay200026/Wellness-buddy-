const $ = (id) => document.getElementById(id);
let S = null;

function fmtLeft(ms) {
  const m = Math.ceil(ms / 60000);
  if (m <= 0) return 'due now';
  return m >= 60 ? `in ${Math.floor(m / 60)}h ${m % 60}m` : `in ${m} min`;
}

function render(s) {
  S = s;
  const { settings, today } = s;
  // status
  const st = $('statusText');
  if (s.paused) {
    st.textContent = `Paused until ${new Date(s.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    st.className = 'pill paused';
  } else if (!s.workTime) {
    st.textContent = 'Outside work hours';
    st.className = 'pill off';
  } else {
    st.textContent = 'Active';
    st.className = 'pill';
  }
  $('resumeBtn').hidden = !s.paused;
  $('pauseSel').hidden = s.paused;

  // water ring
  const pct = Math.min(1, today.waterMl / settings.dailyGoalMl);
  $('waterBar').style.strokeDashoffset = String(326.7 * (1 - pct));
  $('waterMl').textContent = today.waterMl;
  $('waterGoal').textContent = `of ${settings.dailyGoalMl} ml`;
  $('addGlass').textContent = `+ Glass ${settings.glassMl}`;
  $('addBottle').textContent = `+ Bottle ${settings.bottleMl}`;

  $('log').innerHTML = today.water.slice().reverse().map((w) =>
    `<li><span>${new Date(w.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><b>${w.ml} ml</b></li>`).join('')
    || '<li><span>No drinks logged yet today</span></li>';

  // next reminders
  const tl = s.timeLeft;
  const label = (type) => (!settings.enabled[type] ? 'off' : s.paused ? 'paused' : !s.workTime ? 'waits for work hours' : fmtLeft(tl[type]));
  $('next').replaceChildren(...s.types.map((t) => {
    const m = s.meta[t];
    const row = document.createElement('div');
    row.className = 'nx';
    const ic = document.createElement('span');
    ic.className = 'ic';
    ic.textContent = m.icon;
    const txt = document.createElement('div');
    const b = document.createElement('b');
    b.textContent = m.name;
    const sm = document.createElement('small');
    sm.textContent = `every ${settings[t + 'EveryMin']} min · ${label(t)}`;
    txt.append(b, sm);
    const btn = document.createElement('button');
    btn.textContent = 'Preview';
    btn.onclick = () => window.sip.preview(t);
    row.append(ic, txt, btn);
    return row;
  }));
  $('hoursHint').textContent = `Reminders run ${settings.workStart}–${settings.workEnd}${settings.workdaysOnly ? ' on weekdays' : ' every day'}. Stepping away for ${settings.idleResetMin}+ min counts as a break. A walk also counts as a stretch, eye and posture break.`;

  // stats
  const stat = (n, l) => { const d = document.createElement('div'); const b = document.createElement('b'); b.textContent = n; const sp = document.createElement('span'); sp.textContent = l; d.append(b, sp); return d; };
  $('stats').replaceChildren(
    stat(today.stretch, 'stretches'), stat(today.eyes, 'eye breaks'), stat(today.walk, 'walks'),
    stat(today.posture, 'posture checks'), stat(s.streak, 'day water streak'));

  // week bars
  const max = Math.max(settings.dailyGoalMl, ...s.week.map((d) => d.water));
  $('week').innerHTML = s.week.map((d) =>
    `<div class="day" title="${d.key}: ${d.water} ml, ${d.breaks} breaks">
       <span class="v">${d.water ? (d.water / 1000).toFixed(1) + 'L' : ''}</span>
       <div class="b ${d.water >= settings.dailyGoalMl ? 'hit' : ''}" style="height:${Math.round((d.water / max) * 100)}%"></div>
       <small>${d.label}</small>
     </div>`).join('');

  if (!formDirty) fillForm(settings);
}

// ---------- settings form ----------
let formDirty = false;
const form = $('settingsForm');
function fillForm(settings) {
  for (const el of form.elements) {
    if (!el.name) continue;
    const val = el.name.startsWith('enabled.') ? settings.enabled[el.name.split('.')[1]] : settings[el.name];
    if (el.type === 'checkbox') el.checked = !!val;
    else el.value = val;
  }
}
form.addEventListener('input', () => { formDirty = true; $('saved').textContent = ''; });
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const out = { enabled: { ...S.settings.enabled } };
  for (const el of form.elements) {
    if (!el.name) continue;
    const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
    if (el.name.startsWith('enabled.')) out.enabled[el.name.split('.')[1]] = v;
    else out[el.name] = v;
  }
  formDirty = false;
  render(await window.sip.saveSettings(out));
  $('saved').textContent = 'Saved ✓';
});

// ---------- actions ----------
$('addGlass').onclick = async () => render(await window.sip.logWater(S.settings.glassMl));
$('addBottle').onclick = async () => render(await window.sip.logWater(S.settings.bottleMl));
$('addCustom').onclick = async () => {
  const v = Number($('customMl').value);
  if (v > 0) { render(await window.sip.logWater(v)); $('customMl').value = ''; }
};
$('undo').onclick = async () => render(await window.sip.undoWater());
$('pauseSel').onchange = async (e) => {
  if (e.target.value) render(await window.sip.pause(Number(e.target.value)));
  e.target.value = '';
};
$('resumeBtn').onclick = async () => render(await window.sip.resume());

document.querySelectorAll('.tab').forEach((t) => {
  t.onclick = () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    document.querySelectorAll('.tabpane').forEach((p) => p.classList.toggle('active', p.id === `tab-${t.dataset.tab}`));
  };
});

window.sip.onState(render);
window.sip.onTab((t) => document.querySelector(`.tab[data-tab=${t}]`)?.click());
window.sip.getState().then(render);
setInterval(async () => render(await window.sip.getState()), 30000);
