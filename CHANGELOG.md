# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [96.1.1] - 2026-12-21

### Changed
- Both Android APKs are now signed with the NovaCut release key, so future versions install as updates over this one. If you installed the 96.1.0 APKs, which used a temporary key, export your projects, uninstall, and install this version once.
- The release notes list the APK signing certificate fingerprint, so you can verify a download.
- Tailwind CSS 3.4.19, and `actions/checkout` and `actions/setup-node` v7 in CI.

### Fixed
- The emulator smoke test waits for Android to finish booting and retries when the emulator itself fails to start a process. App crashes still fail the build.

## [96.1.0] - 2026-12-21

Android apps are here: every release now includes two APKs.

### Added
- **NovaCut Pro for Android** (`NovaCut-Pro-v96.1.0.apk`): the native Android editor (Java, package `com.novacut.mobile`), now open source in `android-native/`. It imports real videos, photos and music from your phone, records voice-overs and exports with Android's hardware video encoder. It needs no internet permission.
- **NovaCut Web for Android** (`NovaCut-Web-v96.1.0.apk`): the web editor packaged as an Android app with Capacitor (`android-web/`). Exports, snapshots and backups open the Android share sheet so you can save them to Files, Drive or Gallery. The Back button closes dialogs and returns to the projects list.
- Web app: **Import** button on the projects dashboard restores `.novacut.json` backups.
- CI builds both APKs on every change and launches them on an Android emulator to catch crashes.

### Changed
- The downloadable web app is now named `NovaCut-Web-<version>.zip`, and one `NovaCut-<version>.sha256` file lists the checksums of every download.
- Release builds are signed with the project's release key when the signing secrets are configured.
- NovaCut Pro for Android no longer requests camera permission, which it never used.

### Fixed
- The native app's v96 source did not compile: the demo-project constructor, the RTL back-arrow helper and the "Apply filter to all clips" button (which had been placed in the text-color panel) are fixed.
- The native project depended on a Maven folder on the original author's computer; it now builds anywhere with the standard Google and Maven Central repositories and the Gradle wrapper.

## [96.0.0] - 2026-12-21

First open-source release.

### Added
- NovaCut Pro v96 Ultra web editor under `app/`, released under the MIT License.
- Install as an app (PWA) with offline support through a service worker and web app manifest.
- Self-hosted fonts (Inter, Heebo, JetBrains Mono) and a precompiled Tailwind stylesheet, so the editor makes no third-party requests.
- GitHub Actions: CI (build check, Playwright smoke tests on desktop and mobile) and a release workflow that attaches a ready-to-run zip to each GitHub release.
- Contributor docs: README, CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, issue and pull request templates.

### Changed
- Video export now renders a clean recording (no grid, selection box, guides or A/B curtain) of the **whole** timeline in real time, at the chosen 720p / 1080p / 4K resolution, with the soundtrack. It used to record about 2 seconds of the small preview.
- PNG snapshots are saved at full resolution without editor overlays.
- The "System Diagnostics" panel, which always showed "PASS 100%", is replaced by real browser capability checks and an About section.
- Upload accepts images only (video files were accepted but never shown).
- Landing page: the "Get it on Google Play" buttons now open the web app as "Try now", and the footer states the MIT License with a link to the source code.

### Fixed
- Undo after switching projects replaced the open project with a copy of another one.
- Edits from the media/text/sticker shelf after an undo or redo were silently lost.
- Uploaded images disappeared after a reload; they are now saved with the project (downscaled), and missing media shows a clear placeholder.
- Project names and brand-kit text could inject HTML into the page (XSS).
- Corrupt saved data could crash the app on startup.
- The brand kit was never saved.
- Download file names broke on characters such as `:` and non-Latin letters.
- On phones, the header overflowed and the Projects (back) button could not be tapped.
- During playback the inspector was rebuilt every frame, so its sliders and text field could not be used.
- Keyboard shortcuts fired while a dialog was open, Ctrl+S split a clip, and Escape did not close dialogs.
- Sliders, colors, animations, shape changes, markers, aspect-ratio changes, canvas drags and uploads can now be undone; plain clicks on the timeline no longer add undo steps.
- The bottom dock was always in Hebrew; it now follows the selected language.
- Pinch-zoom is no longer blocked, and touch drags on the preview and timeline are no longer cancelled by page scrolling.
- Deleting a project now asks for confirmation; storage-full errors are reported instead of silently losing changes.
- Accessibility: labels for icon-only buttons, dialog semantics, focus handling and visible focus outlines.

[Unreleased]: https://github.com/office212/novacut/compare/v96.1.1...HEAD
[96.1.1]: https://github.com/office212/novacut/compare/v96.1.0...v96.1.1
[96.1.0]: https://github.com/office212/novacut/compare/v96.0.0...v96.1.0
[96.0.0]: https://github.com/office212/novacut/releases/tag/v96.0.0
