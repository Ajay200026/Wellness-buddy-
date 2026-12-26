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

### New in 1.5: a livelier BUDDY
- Greets you at start-up and when you come back, and gives a lunch and wrap-up reminder during work hours.
- Between reminders he waves, stretches, takes a sip or shares a small tip. Turn it off in *Settings → Greetings, little moves and tips while idle*.

### New in 1.4: research-based timings
Every reminder now says what it helps prevent, in the bubble and on the dashboard. The defaults follow the research:

| Break | Default | What it helps reduce | Based on |
|---|---|---|---|
| 👀 Eyes | every 20 min, 20 s | Dry/tired eyes, blurry vision, screen headaches | 20-20-20 rule, American Optometric Association |
| 🚶 Walk | every 30 min, 3–5 min | Blood sugar spikes (−58%) and blood pressure | Columbia University study, 2023 |
| 🪑 Posture | every 45 min | Back, neck and shoulder strain | Cornell ergonomics, change position every 20–30 min |
| 🧘 Stretch | every 60 min | Neck/shoulder pain (new neck pain 44% → 17% with active breaks) | Randomised trial in office workers |
| 💧 Water | a glass every 60 min (≈2 L/day) | Headache, tiredness, poor focus from 1–2% dehydration | Mild-dehydration studies, Univ. of Connecticut |
| ⏸️ No-break warning | after 90 min | Long unbroken sitting | Columbia University study, 2023 |

If you never changed a timing, updating moves it to the new default; timings you set yourself are kept. *Settings → Use recommended timings* applies all of them at once. These are general wellness tips, not medical advice.

### New in 1.3
- **Hoodie robot:** a rigged 3D robot whose hoodie changes colour per break, with its own gesture for each one: drinking from a bottle, stretching, resting its eyes, walking, sitting up straight. It celebrates when you click *Done*, dozes off when you snooze, waves hello at start-up and points at the panel when you click it. The classic white robot is still available (Settings → Robot style).
- **Sounds:** every reminder has its own sound (water drops, a stretch whoosh, an eye-break chime, marimba steps, a posture ding), plus a jingle for *Done*. All of them are synthesized in code, so there are no audio files and no licensing. Settings: volume, on/off per reminder, quiet hours, and *read reminders out loud* using the computer's own voice.
- **Work-hours tracking:** start time, time at the keyboard, time away, overtime and the longest stretch without a break are tracked automatically from keyboard/mouse activity. There's a *Work hours* tab with a 7-day chart, a daily log and **CSV export** for timesheets.
- **Nudges:** after work hours BUDDY says *"Time to log off"*, and after 2 hours without a real break (adjustable) it asks you to take a walk.
- **Automatic updates** from GitHub Releases: the Windows installer and Linux AppImage update themselves on quit. On a Mac (unsigned app) and with the portable zip / .deb, you get a notification that opens the download page.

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
src/updater.js     automatic updates (electron-updater, GitHub Releases)
renderer/sounds.js synthesized reminder sounds (Web Audio)
renderer/models/buddy.glb  the rigged hoodie robot with its 11 animations
renderer/buddy.*   the taskbar robot and speech bubble (SVG + CSS animations)
renderer/panel.*   the Wellness Buddy toggle panel
renderer/buddy3d/  3D robots: hoodie-buddy.js (glTF model) and buddy3d.js (classic, built from code)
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
