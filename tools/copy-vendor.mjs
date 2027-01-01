// Puts third-party code into app/vendor: the Capacitor runtime used by the Android app (harmless in
// browsers), the part of Mediabunny that the editor uses to export video, and the speech engine: Transformers.js
// with ONNX Runtime, whose compiled part is a file of its own.
import { build, buildSync } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

const versionOf = (name) => JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8')).version;
await build({
  entryPoints: [join(root, 'tools/speech-engine.js')],
  outfile: join(vendor, 'speech-engine.js'),
  bundle: true, minify: true, format: 'esm', platform: 'browser', conditions: ['browser'], target: 'es2022',
  plugins: [{ name: 'browser-only', setup: ({ onResolve }) => onResolve({ filter: /^(node:.*|sharp|.*\/onnx-node\.js)$/ }, () => ({ path: join(root, 'tools/nothing.cjs') })) }],
  legalComments: 'none', logLevel: 'warning',
  banner: { js: `/* Transformers.js ${versionOf('@huggingface/transformers')}, Apache License 2.0, and ONNX Runtime ${versionOf('onnxruntime-web')}, MIT License (see SPEECH-LICENSES.txt).
   Sources: https://github.com/huggingface/transformers.js and https://github.com/microsoft/onnxruntime */` },
});
copyFileSync(join(root, 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm'), join(vendor, 'speech-runtime.wasm'));
writeFileSync(join(vendor, 'SPEECH-LICENSES.txt'), ['Transformers.js', readFileSync(join(root, 'node_modules/@huggingface/transformers/LICENSE'), 'utf8'),
  'Jinja for JavaScript (a part of Transformers.js)', readFileSync(join(root, 'node_modules/@huggingface/jinja/LICENSE'), 'utf8'),
  'ONNX Runtime', readFileSync(join(root, 'tools/onnxruntime-LICENSE.txt'), 'utf8')].join('\n\n'));
console.log('app/vendor: capacitor.js, media-engine.js, speech-engine.js, speech-runtime.wasm');
