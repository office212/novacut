// Lists every file of the editor in app/sw.js, with a cache name made from their contents, and copies the
// version from package.json. Any changed file gives a new cache name, so installed copies always update.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = join(root, 'app');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
// The speech engine's compiled part is large and only some people need it. It is left out of the offline copy, and
// kept with the speech model when that is downloaded (see speechRuntime() in js/speech.js), under this name.
const LATER = 'vendor/speech-runtime.wasm';
const CUTOUT = 'vendor/person-cutout.onnx'; // the same goes for this one (see vision.js)
const sumOf = (name) => createHash('sha256').update(readFileSync(join(app, name))).digest('hex').slice(0, 10);
writeFileSync(join(app, 'js/version.js'), `// Generated from package.json by tools/build-sw.mjs.\nconst APP_VERSION = '${version}';\nconst SPEECH_RUNTIME = '${sumOf(LATER)}';\nconst CUTOUT_MODEL = '${sumOf(CUTOUT)}';\n`);

const files = readdirSync(app, { recursive: true, withFileTypes: true })
  .filter(f => f.isFile() && !f.name.startsWith('.') && !f.name.endsWith('.txt') && f.name !== 'sw.js')
  .map(f => join(f.parentPath ?? f.path, f.name).slice(app.length + 1).replaceAll('\\', '/'))
  .filter(f => f !== LATER && f !== CUTOUT)
  .sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update('\0').update(readFileSync(join(app, f)));

const swPath = join(app, 'sw.js');
const list = ['./', ...files.map(f => './' + f)].map(f => `  '${f}',`).join('\n');
const sw = readFileSync(swPath, 'utf8').replace(/(\/\/ <generated>.*\n)[\s\S]*?(\/\/ <\/generated>)/,
  (_, a, b) => `${a}const CACHE_VERSION = 'novacut-v${version}-${hash.digest('hex').slice(0, 10)}';\nconst PRECACHE = [\n${list}\n];\n${b}`);
writeFileSync(swPath, sw);
console.log(`app/sw.js: ${files.length} files`);
