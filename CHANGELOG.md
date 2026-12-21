# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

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

[Unreleased]: https://github.com/office212/novacut/compare/v96.0.0...HEAD
[96.0.0]: https://github.com/office212/novacut/releases/tag/v96.0.0
