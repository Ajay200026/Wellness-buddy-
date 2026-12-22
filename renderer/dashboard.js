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
    if (s.why && s.why[t]) {
      const w = document.createElement('p');
      w.className = 'why';
      w.textContent = s.why[t].benefit;
      const src = document.createElement('cite');
      src.textContent = s.why[t].source;
      w.append(src);
      txt.append(w);
    }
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

  renderWork(s);
  renderUpdate(s.update);
  if (!formDirty) fillForm(settings);
}

// ---------- work hours ----------
const dur = (sec) => {
  const m = Math.round((sec || 0) / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};
const clock = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '–');

function renderWork(s) {
  const w = s.today.workSummary;
  const stat = (n, l) => { const d = document.createElement('div'); const b = document.createElement('b'); b.textContent = n; const sp = document.createElement('span'); sp.textContent = l; d.append(b, sp); return d; };
  $('workToday').replaceChildren(
    stat(clock(w.start), 'started'),
    stat(dur(w.activeSec), 'at the keyboard'),
    stat(dur(w.awaySec), 'away'),
    stat(dur(w.overtimeSec), 'overtime'),
    stat(dur(w.sinceBreakSec), 'since last break'));
  const warn = s.settings.noBreakWarnMin * 60;
  $('workHint').textContent = !w.start
    ? 'Work time starts counting when you use your keyboard or mouse.'
    : w.sinceBreakSec >= warn * 0.75
      ? `You've been going for ${dur(w.sinceBreakSec)} without a real break. Time for a short walk!`
      : `Longest stretch without a break today: ${dur(w.longestNoBreakSec)}.`;

  // week
  const days = s.week;
  const total = days.reduce((a, d) => a + d.activeSec, 0);
  const ot = days.reduce((a, d) => a + d.overtimeSec, 0);
  const worked = days.filter((d) => d.activeSec > 0);
  const n = Math.max(1, worked.length);
  $('weekTotals').replaceChildren(
    stat(dur(total), 'worked (7 days)'),
    stat(dur(ot), 'overtime'),
    stat(dur(total / n), 'per work day'),
    stat((worked.reduce((a, d) => a + d.breaks, 0) / n).toFixed(1), 'breaks per day'),
    stat(`${(worked.reduce((a, d) => a + d.water, 0) / n / 1000).toFixed(1)} L`, 'water per day'));

  const maxH = Math.max(8 * 3600, ...days.map((d) => d.activeSec));
  $('weekHours').replaceChildren(...days.map((d) => {
    const col = document.createElement('div');
    col.className = 'day';
    col.title = `${d.key}: ${dur(d.activeSec)} at the keyboard, ${dur(d.overtimeSec)} overtime`;
    const v = document.createElement('span');
    v.className = 'v';
    v.textContent = d.activeSec ? dur(d.activeSec) : '';
    const stack = document.createElement('div');
    stack.className = 'stack';
    stack.style.height = `${Math.round((d.activeSec / maxH) * 100)}%`;
    const inH = document.createElement('i');
    inH.className = 'in';
    inH.style.height = `${d.activeSec ? ((d.activeSec - d.overtimeSec) / d.activeSec) * 100 : 0}%`;
    const otH = document.createElement('i');
    otH.className = 'ot';
    otH.style.height = `${d.activeSec ? (d.overtimeSec / d.activeSec) * 100 : 0}%`;
    stack.append(inH, otH);
    const lbl = document.createElement('small');
    lbl.textContent = d.label;
    col.append(v, stack, lbl);
    return col;
  }));

  $('workRows').replaceChildren(...days.slice().reverse().map((d) => {
    const tr = document.createElement('tr');
    const cells = [d.key, clock(d.start), clock(d.end), dur(d.activeSec), dur(d.awaySec), dur(d.overtimeSec),
      dur(d.longestNoBreakSec), d.breaks, `${d.water} ml`];
    cells.forEach((c, i) => {
      const td = document.createElement('td');
      td.textContent = c;
      if (i === 6 && d.longestNoBreakSec >= warn) td.className = 'warn';
      if (i === 5 && d.overtimeSec >= 1800) td.className = 'warn';
      tr.append(td);
    });
    return tr;
  }));
}

// ---------- updates ----------
function renderUpdate(u) {
  if (!u) return;
  const txt = {
    dev: 'Updates are checked in the installed app (not when running from source).',
    idle: 'Updates are checked automatically every few hours.',
    checking: 'Checking for updates…',
    latest: "You're on the latest version.",
    downloading: `Downloading version ${u.version}…`,
    available: `Version ${u.version} is available. Click "Check for updates" to open the download page.`,
    ready: `Version ${u.version} is ready. It installs when you quit, or click "Restart and update".`,
    error: `Couldn't check for updates (${u.error}).`,
  }[u.phase] || '';
  $('updateText').textContent = `You have version ${u.current}. ${txt}`;
  $('installUpdate').hidden = u.phase !== 'ready';
}

// ---------- sound rows (one test button per sound) ----------
const SOUND_ROWS = [['water', '💧 Water'], ['stretch', '🧘 Stretch'], ['eyes', '👀 Eye break'], ['walk', '🚶 Walk'], ['posture', '🪑 Posture'], ['nudge', '🌙 Work-hours nudges']];
$('soundRows').replaceChildren(...SOUND_ROWS.map(([k, label]) => {
  const l = document.createElement('label');
  l.className = 'chk';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.name = `soundFor.${k}`;
  const t = document.createElement('span');
  t.textContent = label;
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = '▶';
  b.title = 'Play this sound';
  b.onclick = () => window.BuddySounds.play(k === 'nudge' ? 'overtime' : k, Number(form.elements.soundVolume.value));
  l.append(cb, t, b);
  return l;
}));

// ---------- settings form ----------
let formDirty = false;
const form = $('settingsForm');
function fillForm(settings) {
  for (const el of form.elements) {
    if (!el.name) continue;
    const [group, key] = el.name.split('.');
    const val = key ? (settings[group] || {})[key] : settings[el.name];
    if (el.type === 'checkbox') el.checked = !!val;
    else el.value = val;
  }
}
form.addEventListener('input', () => { formDirty = true; $('saved').textContent = ''; });
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const out = { enabled: { ...S.settings.enabled }, soundFor: { ...S.settings.soundFor } };
  for (const el of form.elements) {
    if (!el.name) continue;
    const v = el.type === 'checkbox' ? el.checked : (el.type === 'number' || el.type === 'range') ? Number(el.value) : el.value;
    const [group, key] = el.name.split('.');
    if (key) out[group][key] = v;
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
$('useRecommended').onclick = async () => {
  render(await window.sip.saveSettings({ ...S.settings, ...S.recommended }));
  formDirty = false;
  fillForm(S.settings);
  $('saved').textContent = 'Recommended timings applied ✓';
};
$('exportCsv').onclick = async () => {
  const file = await window.sip.exportCSV();
  $('exported').textContent = file ? `Saved to ${file}` : '';
};
$('tryOvertime').onclick = () => window.sip.preview('overtime');
$('tryNobreak').onclick = () => window.sip.preview('nobreak');
$('checkUpdates').onclick = async () => { $('updateText').textContent = 'Checking for updates…'; renderUpdate(await window.sip.checkUpdates()); };
$('installUpdate').onclick = () => window.sip.installUpdate();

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
