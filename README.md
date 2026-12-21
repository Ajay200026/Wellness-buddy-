# Wellness Buddy (SipBreak): desk health robot

A small desktop app for people who sit at a laptop all day. A friendly robot in headphones **sits on top of your taskbar** (legs dangling over the edge). When it's time for a break, it changes into a coloured hoodie, acts the break out and talks to you in a speech bubble:

| Reminder | Hoodie | What the robot does | Default |
|---|---|---|---|
| 💧 Drink Water | blue | thumbs-up, then drinks from its bottle | every 45 min |
| 🧘 Stretch | orange | arms overhead, swaying | every 60 min |
| 👀 Eye Break (20-20-20) | green | closes eyes and relaxes; 20-second countdown | every 20 min |
| 🚶 Walk | purple | swings arms and legs | every 90 min |
| 🪑 Posture | red | slouches at a laptop, then sits up tall ✓ | every 60 min |

Click the robot to open the **Wellness Buddy** panel (switch each reminder on or off, log water, pause). Drag it to move it along the taskbar. Hover it to see today's water and what's next.

Everything is stored **locally** on your computer (no account, no cloud, no tracking).

## Features
- Tray icon: log a glass or bottle in one click, pause for 30 min / 1 h / 2 h (meetings, focus time), preview any reminder.
- Popup **doesn't steal keyboard focus**, so it won't interrupt typing. Buttons: *Done*, *Remind in 10 min*, *×* (skip). Clicks pass through the transparent parts of the robot's window.
- **Smart timing:** reminders only run during your work hours (default 09:00–19:00, weekdays). If you are away from the keyboard for 5+ minutes or lock the screen, that counts as an eye and move break and the timers restart.
- A missed popup hides itself after 3 minutes and comes back after the snooze time.
- Dashboard: daily water ring, drink log with undo, eye/move break counts, goal streak, 7-day chart, settings.
- Starts with Windows/macOS (optional).

## Download
Get the latest version from the **[Releases page](https://github.com/Ajay200026/Wellness-buddy-/releases/latest)**:

| Computer | File |
|---|---|
| Windows 10/11 | `WellnessBuddy-Setup.exe` (installer) or `WellnessBuddy-win-x64-portable.zip` |
| Mac with Apple chip (M1–M4) | `WellnessBuddy-mac-arm64.dmg` |
| Mac with Intel chip | `WellnessBuddy-mac-x64.dmg` |
| Linux | `WellnessBuddy-linux-x86_64.AppImage` or `.deb` |

The app isn't code-signed yet:
- **Windows:** if SmartScreen appears, click *More info → Run anyway*.
- **Mac:** open the .dmg and drag Wellness Buddy into Applications, then **right-click the app → Open → Open** the first time. On macOS 15+, if it's blocked, use *System Settings → Privacy & Security → Open Anyway*. On a Mac the robot sits on top of the Dock.

### Making a new release
Installers are built automatically by GitHub Actions (`.github/workflows/release.yml`) on Windows, macOS and Linux machines:
Every push to `main` builds the installers and publishes them as release `v<version>` (the version comes from `package.json`). To make a new release, raise `"version"` in `package.json` (for example 1.2.0 → 1.2.1) and push. You can also start a build by hand: open the **Actions** tab, choose *Build installers*, then *Run workflow*.

## Develop
```bash
npm install
npm start          # run the app
npm test           # scheduler unit tests
npm run dist:win   # Windows installer + zip  -> dist/ (on Windows)
npm run dist:linux # AppImage + .deb           -> dist/
npm run dist:mac   # .dmg for Apple chip + Intel (on a Mac)
```

## Project layout
```
src/main.js        tray, windows, timers, idle detection, storage (Electron main process)
src/logic.js       pure scheduling / stats logic (unit-tested)
src/preload.js     safe bridge between UI and main process
renderer/buddy.*   the taskbar robot and speech bubble (SVG + CSS animations)
renderer/panel.*   the Wellness Buddy toggle panel
renderer/buddy3d/  real-time 3D BUDDY (Three.js) + showcase page
renderer/dashboard.* dashboard and settings
assets/            icons
```

Data file: `%APPDATA%/SipBreak/sipbreak-data.json` (Windows), `~/.config/SipBreak/` (Linux), `~/Library/Application Support/SipBreak/` (macOS).

## Ideas for next versions
- Code signing (Windows certificate, Apple Developer ID + notarization) so no security warnings appear.
- Calendar sync (Google / Outlook) so reminders wait until a meeting ends.
- Detect video calls (camera/mic in use) and hold reminders.
- Optional webcam-free posture check, smart-bottle sync.
- Team challenges and Slack/Teams bot for companies.

*SipBreak gives general wellness reminders, not medical advice.*

## BUDDY 3D character
`renderer/buddy3d/buddy3d.js` is a real-time 3D version of BUDDY (Three.js, built from code, no model files):
glossy white ceramic body with soft blue accents, LED face screen with animated cyan eyes, headphones, a glowing heart and LED collar, plus studio lighting and soft shadows.

- Preview: serve `renderer/` (`cd renderer && python3 -m http.server 8765`) and open `http://127.0.0.1:8765/buddy3d/showcase.html`
  - `?t=2.3` freezes one moment of the 6-second loop, `?transparent=1` removes the background, `?pr=2` doubles resolution.
- Welcome loop (6 s, seamless): blink → look at viewer → wave → happy smile + head tilt → little hop → back to idle.
- Rendered assets in `media/`:
  - `buddy-hero-4k.png`: 3840×2160 still, waving, studio background
  - `buddy-wave-transparent.png`: single frame with alpha
  - `buddy-wave-loop-transparent.webm`: 720×720 VP9 with alpha channel (for apps/web)
  - `buddy-wave-loop-transparent.png`: animated PNG with alpha
  - `buddy-wave-loop.mp4` / `buddy-wave-loop-preview.gif`: studio-background versions
