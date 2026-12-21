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

console.log(`**▶ Use it online:** https://office212.github.io/novacut/app/
**⬇ Run it locally:** download \`NovaCut-Pro-v${version}.zip\` below, unzip it and open \`index.html\`.

${section}`);
