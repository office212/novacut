// Puts third-party code into app/vendor: the Capacitor runtime used by the Android app (harmless in
// browsers), the part of Mediabunny that the editor uses to export video, and the speech engine: Transformers.js
// with ONNX Runtime, whose compiled part is a file of its own.
import { build, buildSync } from 'esbuild';
import { createHash } from 'node:crypto';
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

// The vision engine uses the same compiled part. Its two models are kept in app/vendor as they were published.
await build({
  entryPoints: [join(root, 'tools/vision-engine.js')],
  outfile: join(vendor, 'vision-engine.js'),
  bundle: true, minify: true, format: 'esm', platform: 'browser', conditions: ['browser'], target: 'es2022',
  legalComments: 'none', logLevel: 'warning',
  banner: { js: `/* With ONNX Runtime ${versionOf('onnxruntime-web')}, MIT License (see SPEECH-LICENSES.txt). Source: https://github.com/microsoft/onnxruntime */` },
});
const MODELS = {
  'face-finder.onnx': '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
  'person-cutout.onnx': '6a0d5ce6cc17702613be548559879b4521ed424cfe14ddc48d1acaa44d616f64',
};
for (const [name, sum] of Object.entries(MODELS)) {
  if (createHash('sha256').update(readFileSync(join(vendor, name))).digest('hex') !== sum) throw new Error(`app/vendor/${name} is not the file that was published`);
}
writeFileSync(join(vendor, 'VISION-LICENSES.txt'), `face-finder.onnx is the model YuNet (face_detection_yunet_2023mar.onnx) from the OpenCV Zoo, unchanged.
Source: https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet

${readFileSync(join(root, 'tools/yunet-LICENSE.txt'), 'utf8').trim()}


person-cutout.onnx is the model of Robust Video Matting (rvm_mobilenetv3_fp16.onnx) by Shanchuan Lin, Linjie Yang,
Imran Saleemi and Soumyadip Sengupta, unchanged.
Source: https://github.com/PeterL1n/RobustVideoMatting

It is free software under the GNU General Public License, version 3. The text of the license is in the file LICENSE of
NovaCut, which is under the same license, and at https://www.gnu.org/licenses/gpl-3.0.html
`);
console.log('app/vendor: capacitor.js, media-engine.js, speech-engine.js, speech-runtime.wasm, vision-engine.js');
