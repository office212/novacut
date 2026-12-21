# Contributing to NovaCut Pro

Thanks for helping! Bug reports, translations, fixes and features are all welcome.

## Project layout

| Path | What it is |
| --- | --- |
| `index.html` | Landing page and privacy policy (served at the site root). |
| `app/index.html` | The editor itself: one HTML file with all markup, CSS and JavaScript. |
| `app/assets/app.css` | Compiled Tailwind CSS. **Generated, do not edit by hand.** |
| `app/fonts/` | Self-hosted fonts (Inter, Heebo, JetBrains Mono, all SIL OFL 1.1). |
| `app/sw.js`, `app/manifest.webmanifest`, `app/icons/` | Offline support and install-as-app (PWA). |
| `tools/` | Build scripts (Tailwind input, font copier, release packager). |
| `tests/` | Playwright smoke tests. |

## Development

You need Node.js 20 or newer.

```bash
npm install
npm run build      # rebuild app/assets/app.css and copy fonts
npm run serve      # http://localhost:8080 (landing) and http://localhost:8080/app/
npm test           # Playwright smoke tests (first run: npx playwright install chromium)
```

The app also works by opening `app/index.html` directly from disk; offline mode and install need `npm run serve` or HTTPS.

If you add or change Tailwind classes in `app/index.html`, run `npm run build:css` and commit the updated `app/assets/app.css`.
CI fails when the committed CSS is out of date.

When you change a file the app needs offline, bump `CACHE_VERSION` in `app/sw.js` so returning users get the new version.

## Pull requests

1. Fork and create a branch from `main`.
2. Keep each pull request focused on one change.
3. Run `npm run build && npm test` before pushing.
4. Describe what changed and how you tested it; add screenshots for UI changes.
5. Add a line under **Unreleased** in `CHANGELOG.md`.

## Translations

The editor's strings live in the `I18N` and `I18N_EXTRA` objects in `app/index.html` and the landing page's in the `translations`
object in `index.html`. When you add a string, add it to every language.

## Releases (maintainers)

1. Move the **Unreleased** notes in `CHANGELOG.md` under a new `## [x.y.z] - date` heading.
2. Set the same version in `package.json` (`version`), `app/index.html` (`APP_VERSION`) and `app/sw.js` (`CACHE_VERSION`).
3. Merge to `main`. The **Release** workflow sees the new version, runs the tests, tags `vx.y.z`, publishes the GitHub release
   with the CHANGELOG notes, and attaches `NovaCut-Pro-vx.y.z.zip` with its SHA-256 checksum.

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
