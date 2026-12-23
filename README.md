<div align="center">

<a href="https://office212.github.io/novacut/app/">
  <img src="assets/og-hero.jpg" alt="NovaCut Pro — studio video editor" width="100%" />
</a>

# NovaCut Pro

### A studio-grade video editor for Android and the web.
**No uploads. No account. No tracking. Free and open source.**

[![Open the app](https://img.shields.io/badge/▶_Open_the_app-office212.github.io-FF7A1A?style=for-the-badge)](https://office212.github.io/novacut/app/)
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
      Exports your project at <b>720p, 1080p or 4K</b> with the soundtrack, as MP4 where the browser supports it and WebM elsewhere. Plus PNG snapshots and project backups that include your media.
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
      Plain HTML, CSS and JavaScript. No framework, no server, no build step needed to run it.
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
| Import your own photos and videos | ✅ | ✅ |
| Import your own music | ✅ | ✅ |
| Green screen (chroma key) | ✅ | ✅ |
| Voice-over recording & text-to-speech | ✅ | — |
| Export | MP4 via the hardware encoder, as fast as the phone allows | MP4 or WebM (depends on the browser), as fast as the computer allows |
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

Want to add a language? Add it to the dictionaries in `app/js/i18n.js` and `app/js/i18n-ui.js` and open a pull request. See [CONTRIBUTING.md](CONTRIBUTING.md).

## 🔒 Privacy

- Your media and projects never leave your device. There is **no backend**.
- Projects and settings are stored in your browser's local storage, and imported photos, videos and music in its on-device database (IndexedDB).
- No analytics, no cookies, no CDN calls: fonts and CSS are bundled with the app.
- Clearing the site data in your browser deletes everything, so keep a backup of projects that matter: **Export → Project backup** saves the project and its media in one `.novacut` file.

Full policy: [office212.github.io/novacut/#privacy](https://office212.github.io/novacut/#privacy).

## 🧠 How it works

```
android-native/           ← NovaCut Pro for Android (Java, no third-party libraries)
android-web/              ← Capacitor wrapper that packages app/ as the NovaCut Web APK
app/
├── index.html            ← the page
├── css/                  ← editor.css, and tailwind.css (generated)
├── js/                   ← the editor in vanilla JS: media, state, audio, renderer, timeline, export…
├── fonts/                ← Inter, Heebo, JetBrains Mono (variable woff2, OFL-1.1)
├── icons/                ← PWA and favicon icons
├── manifest.webmanifest  ← install metadata
└── sw.js                 ← offline cache (file list and version are generated)
```

- **Rendering:** a single `<canvas>` renderer draws clips, transitions, picture-in-picture, shapes and animated text. The same renderer draws the live preview and, at a higher scale, the exported frames.
- **Export:** frames are rendered one by one to an off-screen canvas and encoded with WebCodecs through [Mediabunny](https://github.com/Vanilagy/mediabunny), with the soundtrack mixed offline by Web Audio. Browsers without the needed codecs play the project into a `MediaRecorder` instead. On Android, frames go to the hardware encoder through OpenGL with exact timestamps, so exports are not tied to real time.
- **State:** plain JavaScript objects, persisted to `localStorage`, with a 40-step undo history.

## 🛠️ Development

Requires **Node.js 20.19+**.

```bash
git clone https://github.com/office212/novacut.git
cd novacut
npm install
npm run build                    # styles, fonts, icons, offline file list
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
- [x] Project backup and import, media included (web)
- [x] Web: import videos and music, chroma key, MP4 export where the browser supports it
- [ ] Web: voice-over recording
- [x] Web: exports faster than real time
- [ ] Google Play listing

Ideas and pull requests are welcome. Check the [issues](https://github.com/office212/novacut/issues).

## 🤝 Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started and the [Code of Conduct](CODE_OF_CONDUCT.md) before taking part. Report security issues privately as described in [SECURITY.md](SECURITY.md).

## 📄 License

[MIT](LICENSE) © 2026 CC DESIGN. Bundled fonts are licensed under the [SIL Open Font License 1.1](app/fonts/). NovaCut Pro for Android uses the [Rubik](android-native/FONT-LICENSE-Rubik.txt) typeface (OFL 1.1) and [Lucide](android-native/ICON-LICENSE-Lucide.txt) icons (ISC); the web editor uses [Lucide](app/icons/LUCIDE-LICENSE.txt) too, and [Mediabunny](app/vendor/MEDIABUNNY-LICENSE.txt) (MPL 2.0) to export video.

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
- **ייצוא וידאו אמיתי** ב־720p, ‏1080p או 4K, כולל פסקול, וגם צילום פריים ל־PNG וגיבוי פרויקט יחד עם קובצי המדיה שלו.
- **פרטיות מלאה:** הכל נשמר על המכשיר שלך, בלי בקשות לשרתים חיצוניים.
- **אפליקציה להתקנה (PWA)** שעובדת גם בלי אינטרנט.
- **5 שפות** כולל עברית מלאה מימין לשמאל, ערכת נושא כהה ובהירה.

**בלי להתקין כלום:** פותחים את [office212.github.io/novacut/app](https://office212.github.io/novacut/app/) בדפדפן.

</div>

<div align="center">
<br />
<sub>Made with ♥ by <b>CC DESIGN</b> · If NovaCut helps you, give it a ⭐</sub>
</div>
