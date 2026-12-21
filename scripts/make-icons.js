// Renders the robot-head app icon (icon.png 512px) and tray icons from SVG.
// Usage: node scripts/make-icons.js   (needs Playwright + Chromium)
const { chromium } = require('playwright');
const path = require('path');
const head = (bg) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="100%" height="100%">
  <defs>
    <radialGradient id="s" cx="38%" cy="30%" r="75%"><stop offset="0" stop-color="#fff"/><stop offset=".65" stop-color="#eef2f7"/><stop offset="1" stop-color="#c3cdda"/></radialGradient>
    <linearGradient id="v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#25304a"/><stop offset="1" stop-color="#0a0f1c"/></linearGradient>
    <filter id="g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  ${bg ? '<rect x="4" y="4" width="192" height="192" rx="46" fill="#3d7be0"/>' : ''}
  <path d="M36 104 C34 14 166 14 164 104" stroke="#3a4357" stroke-width="12" fill="none" stroke-linecap="round"/>
  <rect x="30" y="38" width="140" height="124" rx="56" fill="url(#s)"/>
  <ellipse cx="32" cy="104" rx="18" ry="26" fill="url(#s)" stroke="#c4ccd8" stroke-width="2"/>
  <ellipse cx="29" cy="104" rx="10" ry="16" fill="#2b3245" stroke="#4fe3ff" stroke-width="4"/>
  <ellipse cx="168" cy="104" rx="18" ry="26" fill="url(#s)" stroke="#c4ccd8" stroke-width="2"/>
  <ellipse cx="171" cy="104" rx="10" ry="16" fill="#2b3245" stroke="#4fe3ff" stroke-width="4"/>
  <rect x="48" y="62" width="104" height="80" rx="34" fill="url(#v)"/>
  <g filter="url(#g)" stroke="#5ff0ff" stroke-linecap="round" fill="none">
    <path d="M68 108 Q80 90 92 108" stroke-width="9"/><path d="M108 108 Q120 90 132 108" stroke-width="9"/>
    <path d="M90 124 Q100 132 110 124" stroke-width="6"/>
  </g>
</svg>`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const out = path.join(__dirname, '..', 'assets');
  for (const [file, size, bg] of [['icon.png', 1024, true], ['tray.png', 32, false], ['tray@2x.png', 64, false]]) {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<html><body style="margin:0;background:transparent">${head(bg)}</body></html>`);
    await p.screenshot({ path: path.join(out, file), omitBackground: true });
  }
  await b.close();
})();
