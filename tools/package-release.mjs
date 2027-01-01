// Builds dist/NovaCut-Pro-<version>.zip containing the ready-to-run app.
// Usage: node tools/package-release.mjs [version]   (defaults to package.json version)
import { readFileSync, mkdirSync, rmSync, cpSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = (process.argv[2] || `v${pkg.version}`).replace(/^v?/, 'v');
const name = `NovaCut-Web-${version}`;
const dist = join(root, 'dist');
const stage = join(dist, name);

rmSync(dist, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
cpSync(join(root, 'app'), stage, { recursive: true });
cpSync(join(root, 'LICENSE'), join(stage, 'LICENSE'));
cpSync(join(root, 'NOTICE'), join(stage, 'NOTICE'));
writeFileSync(join(stage, 'README.txt'), [
  `NovaCut Pro ${version}`,
  '',
  'Open index.html in a modern browser (Chrome, Edge, Firefox or Safari) to start editing.',
  'Everything runs locally; nothing is uploaded.',
  '',
  'For offline mode and "Install app", serve this folder over HTTP, for example:',
  '  npx http-server . -p 8080',
  'then open http://localhost:8080',
  '',
  'To let an AI agent edit with you, see "Work with an AI agent" in the README on GitHub. The program for it is agent/novacut-mcp.mjs.',
  '',
  'Source code, issues and updates: https://github.com/office212/novacut',
  'License: GPL-3.0, with branding terms for modified versions (see LICENSE and NOTICE). Fonts: SIL Open Font License 1.1 (see fonts/*-OFL.txt). Icons: Lucide, ISC License (see icons/LUCIDE-LICENSE.txt). Video export: Mediabunny, MPL 2.0 (see vendor/MEDIABUNNY-LICENSE.txt). Speech: Transformers.js, Apache 2.0, and ONNX Runtime, MIT. Voices: phonemizer.js, Apache 2.0, with eSpeak NG, GPL-3.0-or-later (see vendor/SPEECH-LICENSES.txt). Faces and backgrounds: YuNet, MIT, and Robust Video Matting, GPL-3.0 (see vendor/VISION-LICENSES.txt).',
  '',
].join('\n'));

// The program that connects an AI agent, as one file that needs only Node.js.
buildSync({ entryPoints: [join(root, 'mcp/novacut-mcp.mjs')], outfile: join(dist, 'novacut-mcp.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node20', charset: 'utf8', legalComments: 'inline' });
cpSync(join(dist, 'novacut-mcp.mjs'), join(stage, 'agent/novacut-mcp.mjs'));

execFileSync('zip', ['-qr', `${name}.zip`, name], { cwd: dist, stdio: 'inherit' });
console.log(join(dist, `${name}.zip`));
