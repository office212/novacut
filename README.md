<div align="center">

<a href="https://office212.github.io/novacut/app/">
  <img src="assets/og-hero.jpg" alt="NovaCut Pro — studio video editor" width="100%" />
</a>

# NovaCut Pro

### A studio-grade video editor for Android and the web.
**No uploads. No account. No tracking. Free and open source.**

[![Open the app](https://img.shields.io/badge/▶_Open_the_app-office212.github.io-6366F1?style=for-the-badge)](https://office212.github.io/novacut/app/)
[![Download APK](https://img.shields.io/github/v/release/office212/novacut?style=for-the-badge&label=Android%20APK&logo=android&logoColor=white&color=F97316)](https://github.com/office212/novacut/releases/latest)

[![CI](https://img.shields.io/github/actions/workflow/status/office212/novacut/ci.yml?branch=main&label=CI&logo=github)](https://github.com/office212/novacut/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](LICENSE)
[![PWA](https://img.shields.io/badge/PWA-installable_·_offline-5A0FC8?logo=pwa&logoColor=white)](#-install-as-an-app)
[![Languages](https://img.shields.io/badge/UI-HE_·_EN_·_ES_·_FR_·_DE-0ea5e9)](#-languages)
[![No build step](https://img.shields.io/badge/runtime-zero_dependencies-111827)](#-how-it-works)

[**Live app**](https://office212.github.io/novacut/app/) · [**Website**](https://office212.github.io/novacut/) · [**Releases**](https://github.com/office212/novacut/releases) · [**Report a bug**](https://github.com/office212/novacut/issues/new/choose) · [**עברית**](#-בעברית)

</div>

<br />

<p align="center">
  <img src="docs/screenshots/editor-dark.jpg" alt="NovaCut Pro editor: media shelf, live preview, inspector and a multi-track timeline" width="100%" />
</p>

## ✨ Highlights

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>🎞️ Multi-track timeline</h3>
      Video, text, shapes and audio lanes with frame-accurate trimming, splitting, drag-to-move, magnetic snapping and beat markers.
    </td>
    <td width="33%" valign="top">
      <h3>🎨 Cinematic looks</h3>
      Nine one-tap filters (Warm Cinema, VHS Retro, 8mm Vintage…), color controls and a live <b>A/B before-and-after</b> curtain.
    </td>
    <td width="33%" valign="top">
      <h3>🖐️ Direct on-canvas editing</h3>
      Drag text and stickers right on the preview, with center-snap guides, a rule-of-thirds grid and a social safe-zone overlay.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🎬 Real video export</h3>
      Renders a clean frame-by-frame recording at <b>720p, 1080p or 4K</b> with the soundtrack, as WebM. Plus PNG snapshots and JSON project backups.
    </td>
    <td valign="top">
      <h3>🔒 Private by design</h3>
      Everything stays on your device. The editor makes <b>zero third-party requests</b>: fonts and styles are self-hosted.
    </td>
    <td valign="top">
      <h3>📱 Install & go offline</h3>
      A Progressive Web App: install it to your home screen or desktop and keep editing without a connection.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>📐 Every format</h3>
      9:16 Reels/TikTok, 16:9 YouTube, 1:1 square and 4:5 portrait, switchable at any time.
    </td>
    <td valign="top">
      <h3>🌍 5 languages, RTL ready</h3>
      Hebrew, English, Spanish, French and German, with full right-to-left layout and dark & light themes.
    </td>
    <td valign="top">
      <h3>⚡ Zero install</h3>
      One HTML file plus static assets. No framework, no server, no build step needed to run it.
    </td>
  </tr>
</table>

## 📸 Screenshots

### NovaCut Pro for Android

<table>
  <tr>
    <td width="25%"><img src="docs/screenshots/android-home.jpg" alt="Home screen with Magic Edit styles and projects" /></td>
    <td width="25%"><img src="docs/screenshots/android-editor.jpg" alt="Editor with the video, a filmstrip timeline and tools" /></td>
    <td width="25%"><img src="docs/screenshots/android-export.jpg" alt="Export: format and quality on one screen" /></td>
    <td width="25%"><img src="docs/screenshots/android-magic-he.jpg" alt="Magic Edit in Hebrew" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Home</sub></td>
    <td align="center"><sub>Editor</sub></td>
    <td align="center"><sub>Export</sub></td>
    <td align="center"><sub>Magic Edit · Hebrew</sub></td>
  </tr>
</table>

### NovaCut Web

<table>
  <tr>
    <td width="62%"><img src="docs/screenshots/editor-light-he.jpg" alt="Light theme, Hebrew right-to-left interface" /></td>
    <td width="38%" rowspan="2" align="center"><img src="docs/screenshots/mobile.jpg" alt="NovaCut on a phone" width="88%" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/dashboard.jpg" alt="Projects dashboard with quick formats" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Light theme · Hebrew (RTL) · Projects dashboard</sub></td>
    <td align="center"><sub>Mobile</sub></td>
  </tr>
</table>

## 🚀 Get started

| Option | How |
| --- | --- |
| 🤖 **Android: NovaCut Pro** | Download `NovaCut-Pro-<version>.apk` from the [latest release](https://github.com/office212/novacut/releases/latest) and open it on your phone. The native editor: real video import, voice-over and hardware-accelerated export. |
| 🤖 **Android: NovaCut Web** | `NovaCut-Web-<version>.apk` from the same release: the web editor as an Android app. |
| 🌐 **Use it online** | Open **[office212.github.io/novacut/app](https://office212.github.io/novacut/app/)**. That's it. |
| 💻 **Install on desktop** | In Chrome or Edge, click **Install** in the address bar. On iPhone, **Share → Add to Home Screen**. |
| 📦 **Offline copy** | `NovaCut-Web-<version>.zip` from the release: unzip and open `index.html`. |
| 🛠️ **Run from source** | See [Development](#-development) below. |

> **Installing an APK:** Android asks you to allow installs from your browser or file manager the first time. Every release lists SHA-256 checksums so you can verify the download.

### Two apps, one project

| | **NovaCut Pro** (Android) | **NovaCut Web** (browser & Android) |
| --- | :---: | :---: |
| Code | Native Java, `android-native/` | HTML/JS, `app/` (+ `android-web/` wrapper) |
| Magic Edit: a finished video from your clips in one tap | ✅ | — |
| Import videos from your phone | ✅ | Photos for now |
| Import your own music | ✅ | Built-in soundtrack |
| Voice-over recording & text-to-speech | ✅ | — |
| Export | MP4 via the hardware encoder | WebM, 720p / 1080p / 4K |
| Works offline | ✅ (no internet permission at all) | ✅ |
| Languages | HE · EN · ES · FR · DE | HE · EN · ES · FR · DE |

### ⌨️ Keyboard shortcuts

| Key | Action | | Key | Action |
| :---: | --- | --- | :---: | --- |
| <kbd>Space</kbd> | Play / pause | | <kbd>Ctrl</kbd>+<kbd>Z</kbd> | Undo |
| <kbd>S</kbd> | Split clip at playhead | | <kbd>Ctrl</kbd>+<kbd>Y</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> | Redo |
| <kbd>D</kbd> | Duplicate selection | | <kbd>←</kbd> <kbd>→</kbd> | Step 100 ms |
| <kbd>Del</kbd> | Delete selection | | <kbd>M</kbd> | Add beat marker |
| <kbd>Esc</kbd> | Close dialog | | *double-click a slider* | Reset to default |

## 📲 Install as an app

NovaCut Pro ships a web app manifest and a service worker. After the first visit, the editor, its fonts and styles are cached, so it opens instantly and works **fully offline**. Updates download in the background the next time you're online.

## 🌍 Languages

| 🇮🇱 עברית | 🇺🇸 English | 🇪🇸 Español | 🇫🇷 Français | 🇩🇪 Deutsch |
| :---: | :---: | :---: | :---: | :---: |
| RTL | LTR | LTR | LTR | LTR |

Want to add a language? Copy one of the dictionaries in `app/index.html` (`I18N` and `I18N_EXTRA`) and open a pull request. See [CONTRIBUTING.md](CONTRIBUTING.md).

## 🔒 Privacy

- Your media and projects never leave your device. There is **no backend**.
- Projects, settings and uploaded images (downscaled) are stored in your browser's local storage.
- No analytics, no cookies, no CDN calls: fonts and CSS are bundled with the app.
- Clearing the site data in your browser deletes everything.

Full policy: [office212.github.io/novacut/#privacy](https://office212.github.io/novacut/#privacy).

## 🧠 How it works

```
android-native/           ← NovaCut Pro for Android (Java, no third-party libraries)
android-web/              ← Capacitor wrapper that packages app/ as the NovaCut Web APK
app/
├── index.html            ← the whole editor: UI, state, renderer, timeline, export (vanilla JS)
├── assets/app.css        ← precompiled Tailwind CSS (generated)
├── fonts/                ← Inter, Heebo, JetBrains Mono (variable woff2, OFL-1.1)
├── icons/                ← PWA and favicon icons
├── manifest.webmanifest  ← install metadata
└── sw.js                 ← offline cache
```

- **Rendering:** a single `<canvas>` renderer draws clips, transitions, picture-in-picture, shapes and animated text. The same renderer draws the live preview and, at a higher scale, the exported frames.
- **Export:** frames are rendered in real time to an off-screen canvas and recorded with `MediaRecorder`; the Web Audio soundtrack is mixed into the same stream.
- **State:** plain JavaScript objects, persisted to `localStorage`, with a 40-step undo history.

## 🛠️ Development

Requires **Node.js 20+**.

```bash
git clone https://github.com/office212/novacut.git
cd novacut
npm install
npm run build                    # compile Tailwind + copy fonts
npm run serve                    # http://localhost:8080/app/
npx playwright install chromium  # first time only
npm test                         # end-to-end tests, desktop + mobile
```

Android builds need JDK 21 and the Android SDK (`ANDROID_HOME`):

```bash
npm run android:native           # → android-native/app/build/outputs/apk/release/
npm run android:web              # → android-web/app/build/outputs/apk/release/
```

Without signing secrets, release APKs are signed with your local debug key. CI uses the `NOVACUT_KEYSTORE_BASE64`, `NOVACUT_KEYSTORE_PASSWORD`, `NOVACUT_KEY_ALIAS` and `NOVACUT_KEY_PASSWORD` repository secrets when they are set.

Releases are automated: when a new `version` in `package.json` lands on `main`, the [Release workflow](.github/workflows/release.yml) runs the tests, builds both APKs and the web ZIP, tags the commit and publishes a GitHub release with the CHANGELOG notes and SHA-256 checksums. On every pull request, CI also launches both APKs on an Android emulator.

## 🗺️ Roadmap

- [x] Android app (NovaCut Pro, native) and the web editor as an APK
- [x] Project import from `.novacut.json` backups (web)
- [ ] Web: import real video files (currently photos and built-in animated scenes)
- [ ] Web: import your own music and voice-over (currently a built-in synthesized soundtrack)
- [ ] Web: chroma key (green screen); the toggle exists but has no effect yet
- [ ] Web: MP4 export where the browser supports it
- [ ] Google Play listing

Ideas and pull requests are welcome. Check the [issues](https://github.com/office212/novacut/issues).

## 🤝 Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started and the [Code of Conduct](CODE_OF_CONDUCT.md) before taking part. Report security issues privately as described in [SECURITY.md](SECURITY.md).

## 📄 License

[MIT](LICENSE) © 2026 CC DESIGN. Bundled fonts are licensed under the [SIL Open Font License 1.1](app/fonts/). NovaCut Pro for Android uses the [Rubik](android-native/FONT-LICENSE-Rubik.txt) typeface (OFL 1.1) and [Lucide](android-native/ICON-LICENSE-Lucide.txt) icons (ISC).

---

<div dir="rtl">

## 🇮🇱 בעברית

**NovaCut Pro** הוא עורך וידאו מקצועי לאנדרואיד ולדפדפן: בלי העלאות, בלי חשבון ובלי מעקב. הקוד פתוח ברישיון MIT.

**להורדה לאנדרואיד:** בעמוד [הגרסה האחרונה](https://github.com/office212/novacut/releases/latest) יש שני קובצי APK:
- `NovaCut-Pro-….apk`: האפליקציה המקורית לאנדרואיד, עם ייבוא סרטונים מהטלפון, הקלטת קריינות וייצוא MP4 מהיר.
- `NovaCut-Web-….apk`: גרסת הדפדפן כאפליקציה לאנדרואיד.

- **ציר זמן רב־ערוצי:** וידאו, טקסט, צורות ואודיו, עם חיתוך, פיצול, הצמדה מגנטית וסימוני קצב.
- **פילטרים קולנועיים** והשוואת לפני/אחרי חיה.
- **עריכה ישירה על המסך:** גוררים טקסט ומדבקות, עם קווי הצמדה למרכז ורשת שלישים.
- **ייצוא וידאו אמיתי** ב־720p, ‏1080p או 4K, כולל פסקול, וגם צילום פריים ל־PNG וגיבוי פרויקט ל־JSON.
- **פרטיות מלאה:** הכל נשמר על המכשיר שלך, בלי בקשות לשרתים חיצוניים.
- **אפליקציה להתקנה (PWA)** שעובדת גם בלי אינטרנט.
- **5 שפות** כולל עברית מלאה מימין לשמאל, ערכת נושא כהה ובהירה.

**בלי להתקין כלום:** פותחים את [office212.github.io/novacut/app](https://office212.github.io/novacut/app/) בדפדפן.

</div>

<div align="center">
<br />
<sub>Made with ♥ by <b>CC DESIGN</b> · If NovaCut helps you, give it a ⭐</sub>
</div>
