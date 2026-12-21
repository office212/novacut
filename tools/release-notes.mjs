// Prints the release notes for one version from CHANGELOG.md.
// Usage: node tools/release-notes.mjs 96.0.0
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = (process.argv[2] || '').replace(/^v/, '');
const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
const start = changelog.indexOf(`## [${version}]`);
if (!version || start === -1) {
  console.error(`No "## [${version}]" section in CHANGELOG.md`);
  process.exit(1);
}
const afterHeading = changelog.indexOf('\n', start) + 1;
const next = changelog.slice(afterHeading).search(/^## \[|^\[[^\]]+\]: /m);
const section = (next === -1 ? changelog.slice(afterHeading) : changelog.slice(afterHeading, afterHeading + next)).trim();

console.log(`## Downloads

| File | What it is |
| --- | --- |
| \`NovaCut-Pro-v${version}.apk\` | **NovaCut Pro for Android**: the native editor (real video import, voice-over, hardware export). |
| \`NovaCut-Web-v${version}.apk\` | **NovaCut Web for Android**: the web editor as an Android app. |
| \`NovaCut-Web-v${version}.zip\` | The web editor for any computer: unzip and open \`index.html\`. |
| \`NovaCut-v${version}.sha256\` | SHA-256 checksums of the files above. |

**▶ Or use it online, nothing to install:** https://office212.github.io/novacut/app/

To install an APK, open it on your phone and allow installing from this source when Android asks.

${section}`);
