// Puts third-party code into app/vendor: the Capacitor runtime used by the Android app (harmless in
// browsers), and the part of Mediabunny that the editor uses to export video.
import { buildSync } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vendor = join(root, 'app', 'vendor');
mkdirSync(vendor, { recursive: true });
copyFileSync(join(root, 'node_modules/@capacitor/core/dist/capacitor.js'), join(vendor, 'capacitor.js'));

const { version } = JSON.parse(readFileSync(join(root, 'node_modules/mediabunny/package.json'), 'utf8'));
buildSync({
  entryPoints: [join(root, 'tools/media-engine.js')],
  outfile: join(vendor, 'media-engine.js'),
  bundle: true, minify: true, format: 'iife', globalName: 'MediaEngine', platform: 'browser', target: 'es2022',
  legalComments: 'none', logLevel: 'warning',
  banner: { js: `/* Mediabunny ${version}, Mozilla Public License 2.0 (see MEDIABUNNY-LICENSE.txt). Source: https://github.com/Vanilagy/mediabunny */` },
});
copyFileSync(join(root, 'node_modules/mediabunny/LICENSE'), join(vendor, 'MEDIABUNNY-LICENSE.txt'));
console.log('app/vendor: capacitor.js, media-engine.js');
