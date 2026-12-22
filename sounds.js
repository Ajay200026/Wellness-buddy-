// Wellness Buddy sound effects, synthesized with the Web Audio API.
// No audio files: every sound is generated here, so there is nothing to
// license and nothing to download.
(function () {
  let ctx = null;
  function audio() {
    if (!ctx || ctx.state === 'closed') ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // A plucked/bell-like note. `partials` are [ratio, level] overtones.
  function note(out, t, freq, { dur = 0.5, level = 0.25, type = 'sine', glideTo = null, glide = 0.1, attack = 0.01, partials = [] } = {}) {
    const c = out.context;
    [[1, 1], ...partials].forEach(([ratio, lvl]) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq * ratio, t);
      if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo * ratio, t + glide);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(level * lvl, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + dur + 0.05);
    });
  }

  // Filtered noise sweep ("whoosh").
  function whoosh(out, t, { dur = 0.7, from = 300, to = 2400, level = 0.2 } = {}) {
    const c = out.context;
    const len = Math.ceil(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur * 0.8);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + dur * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  const BELL = [[2.76, 0.25], [5.4, 0.08]];
  const MARIMBA = [[4, 0.12], [10, 0.03]];

  const SOUNDS = {
    // water drops, then a little "gulp"
    water(o, t) {
      [0, 0.17, 0.31].forEach((dt, i) => note(o, t + dt, 520 + i * 90, { glideTo: 1500 + i * 120, glide: 0.07, dur: 0.16, level: 0.28 }));
      note(o, t + 0.55, 240, { glideTo: 130, glide: 0.14, dur: 0.22, level: 0.32, type: 'triangle' });
    },
    // rising whoosh with a soft lift
    stretch(o, t) {
      whoosh(o, t, { dur: 0.8, from: 280, to: 2600, level: 0.22 });
      note(o, t + 0.05, 330, { glideTo: 660, glide: 0.6, dur: 0.75, level: 0.12, attack: 0.2, type: 'triangle' });
    },
    // soft three-note chime
    eyes(o, t) {
      [1318.5, 987.8, 1568].forEach((f, i) => note(o, t + i * 0.22, f, { dur: 1.2, level: 0.16, partials: BELL }));
    },
    // marimba "steps"
    walk(o, t) {
      [523.3, 659.3, 784, 659.3, 784].forEach((f, i) => note(o, t + i * 0.14, f, { dur: 0.35, level: 0.24, partials: MARIMBA }));
    },
    // ding-ding going up
    posture(o, t) {
      note(o, t, 880, { dur: 0.7, level: 0.2, partials: BELL });
      note(o, t + 0.2, 1318.5, { dur: 0.9, level: 0.2, partials: BELL });
    },
    // happy little jingle
    done(o, t) {
      [523.3, 659.3, 784, 1046.5].forEach((f, i) => note(o, t + i * 0.09, f, { dur: 0.4, level: 0.2, type: 'triangle', partials: [[2, 0.2]] }));
      note(o, t + 0.36, 1568, { dur: 0.7, level: 0.12, partials: BELL });
    },
    // gentle falling tone
    snooze(o, t) {
      note(o, t, 784, { dur: 0.45, level: 0.16, type: 'triangle' });
      note(o, t + 0.22, 587.3, { glideTo: 523.3, glide: 0.4, dur: 0.7, level: 0.14, type: 'triangle' });
    },
    // "time to log off" lullaby
    overtime(o, t) {
      [784, 659.3, 523.3, 392].forEach((f, i) => note(o, t + i * 0.3, f, { dur: 0.9, level: 0.16, partials: BELL }));
    },
    // three insistent dings
    nobreak(o, t) {
      [0, 0.18, 0.36].forEach((dt) => note(o, t + dt, 987.8, { dur: 0.35, level: 0.2, partials: BELL }));
      note(o, t + 0.6, 1318.5, { dur: 0.8, level: 0.2, partials: BELL });
    },
  };

  function play(name, volume = 70) {
    try {
      const fn = SOUNDS[name];
      if (!fn || !(volume > 0)) return;
      const c = audio();
      const master = c.createGain();
      master.gain.value = Math.min(1, volume / 100) * 1.4;
      master.connect(c.destination);
      fn(master, c.currentTime + 0.03);
    } catch (e) {
      console.warn('sound failed', e);
    }
  }

  function speak(text, volume = 70) {
    try {
      if (!('speechSynthesis' in window) || !text) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.volume = Math.min(1, volume / 100);
      u.rate = 1.02;
      u.pitch = 1.15;
      speechSynthesis.speak(u);
    } catch {}
  }

  window.BuddySounds = { play, speak, names: Object.keys(SOUNDS) };
})();
