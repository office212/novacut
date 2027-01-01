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
// AAC, the sound that every network takes in an MP4, for the browsers that can't make it. Loaded only by those.
await build({
  stdin: { contents: "export { registerAacEncoder } from '@mediabunny/aac-encoder';", resolveDir: root },
  outfile: join(vendor, 'aac-encoder.js'),
  bundle: true, minify: true, format: 'iife', globalName: 'AacEncoder', platform: 'browser', target: 'es2022',
  plugins: [{
    name: 'the media engine of the page',
    setup: ({ onResolve, onLoad }) => {
      onResolve({ filter: /^mediabunny$/ }, () => ({ path: 'mediabunny', namespace: 'page' }));
      onLoad({ filter: /.*/, namespace: 'page' }, () => ({ contents: 'module.exports = globalThis.MediaEngine;' }));
    },
  }],
  legalComments: 'none', logLevel: 'warning',
  banner: { js: `/* @mediabunny/aac-encoder ${version}, Mozilla Public License 2.0, with the AAC encoder of FFmpeg, GNU LGPL 2.1 or later (see MEDIABUNNY-LICENSE.txt).
   Sources: https://github.com/Vanilagy/mediabunny/tree/main/packages/aac-encoder and https://ffmpeg.org */` },
});
writeFileSync(join(vendor, 'MEDIABUNNY-LICENSE.txt'), ['Mediabunny and @mediabunny/aac-encoder', readFileSync(join(root, 'node_modules/mediabunny/LICENSE'), 'utf8'),
  'FFmpeg (its AAC encoder, compiled into aac-encoder.js)', readFileSync(join(root, 'node_modules/@mediabunny/aac-encoder/licenses/ffmpeg/COPYING.LGPLv2.1'), 'utf8')].join('\n\n'));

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
  'ONNX Runtime', readFileSync(join(root, 'tools/onnxruntime-LICENSE.txt'), 'utf8'),
  'phonemizer.js', readFileSync(join(root, 'node_modules/phonemizer/LICENSE'), 'utf8'),
  `eSpeak NG (inside phonemizer.js, in voice-engine.js)

Copyright (C) 2005-2014 Jonathan Duddington, and the eSpeak NG contributors. GNU General Public License, version 3 or later: the
text is in the file LICENSE of NovaCut. The source is at https://github.com/espeak-ng/espeak-ng`,
  `The models of the voices, which are not a part of NovaCut and are downloaded when someone asks for them

The voice noa for Piper, by thewh1teagle: CC BY 4.0, https://huggingface.co/thewh1teagle/piper-he-noa
renikud, which writes Hebrew in sounds: CC BY 4.0, https://huggingface.co/renikud/renikud
OpenVoice V2, by MyShell and MIT: MIT License, https://github.com/myshell-ai/OpenVoice
They are used as they were published. CC BY 4.0: https://creativecommons.org/licenses/by/4.0/`].join('\n\n'));

// The vision engine uses the same compiled part. Its two models are kept in app/vendor as they were published.
await build({
  entryPoints: [join(root, 'tools/vision-engine.js')],
  outfile: join(vendor, 'vision-engine.js'),
  bundle: true, minify: true, format: 'esm', platform: 'browser', conditions: ['browser'], target: 'es2022',
  legalComments: 'none', logLevel: 'warning',
  banner: { js: `/* With ONNX Runtime ${versionOf('onnxruntime-web')}, MIT License (see SPEECH-LICENSES.txt). Source: https://github.com/microsoft/onnxruntime */` },
});
// The voice engine: the same compiled part, and eSpeak NG, which writes English words in sounds.
await build({
  entryPoints: [join(root, 'tools/voice-engine.js')],
  outfile: join(vendor, 'voice-engine.js'),
  bundle: true, minify: true, format: 'esm', platform: 'browser', conditions: ['browser'], target: 'es2022',
  legalComments: 'none', logLevel: 'warning',
  banner: { js: `/* With ONNX Runtime ${versionOf('onnxruntime-web')}, MIT License, and phonemizer.js ${versionOf('phonemizer')}, Apache License 2.0, with eSpeak NG, GPL-3.0-or-later (see SPEECH-LICENSES.txt).
   Sources: https://github.com/microsoft/onnxruntime, https://github.com/xenova/phonemizer.js and https://github.com/espeak-ng/espeak-ng */` },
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
console.log('app/vendor: capacitor.js, media-engine.js, speech-engine.js, speech-runtime.wasm, vision-engine.js, voice-engine.js');
