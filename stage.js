import { createBuddy3D } from './buddy3d/hoodie-buddy.js';

let buddy = null;
let back = null;
createBuddy3D(document.getElementById('buddy'), { mode: 'wave', framing: 'studio' })
  .then((b) => { buddy = b; b.start(); })
  .catch(() => {
    document.getElementById('buddy').hidden = true;
    document.getElementById('stageHint').textContent = "Your browser can't show the 3D robot, but the app will.";
  });

document.querySelectorAll('button[data-mode]').forEach((card) => {
  card.addEventListener('click', () => {
    document.querySelectorAll('button[data-mode]').forEach((c) => c.classList.toggle('on', c === card));
    window.BuddySounds.play(card.dataset.sound, 60);
    if (!buddy) return;
    document.getElementById('buddy').scrollIntoView({ behavior: 'smooth', block: 'center' });
    buddy.setMode(card.dataset.mode);
    clearTimeout(back);
    back = setTimeout(() => buddy.setMode('idle'), 9000);
  });
});
