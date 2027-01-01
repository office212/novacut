// The vision engine: finds faces in a picture, and tells a person from what is behind them. It runs in a worker, so
// the editor stays smooth, and it is bundled into app/vendor/vision-engine.js by tools/copy-vendor.mjs.
//
// It never fetches anything. The editor hands over the models and the compiled part (see app/js/vision.js), which
// come with the editor, and pictures, which don't leave the device.
import * as ort from 'onnxruntime-web/webgpu';

const isHelper = (self.name || '').startsWith('em-pthread'); // the runtime starts this file again for its own threads
const sessions = new Map(); // name -> session

async function load({ name, model, runtime, threads }) {
  if (sessions.has(name)) return;
  ort.env.wasm.wasmBinary = ort.env.wasm.wasmBinary || runtime;
  ort.env.wasm.wasmPaths = undefined;
  ort.env.wasm.numThreads = threads;
  sessions.set(name, await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] }));
}

/********************************************************************
 * FACES
 ********************************************************************/
const FACE_INPUT = 640;  // the side of the square that the model looks at
const FACE_SURE = 0.7;
const input = new Float32Array(3 * FACE_INPUT * FACE_INPUT);

const overlap = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w <= 0 || h <= 0 ? 0 : w * h / (a.w * a.h + b.w * b.h - w * h);
};

/** The faces in a picture of up to 640 by 640: [{ x, y, w, h, sure }], in pixels of it, the surest first. */
async function faces({ pixels, width, height }) {
  const data = new Uint8ClampedArray(pixels);
  const plane = FACE_INPUT * FACE_INPUT;
  input.fill(0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const to = y * FACE_INPUT + x;
      input[to] = data[from + 2]; // blue comes first
      input[plane + to] = data[from + 1];
      input[2 * plane + to] = data[from];
    }
  }
  const session = sessions.get('faces');
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, FACE_INPUT, FACE_INPUT]) });
  const found = [];
  for (const step of [8, 16, 32]) {
    const across = FACE_INPUT / step;
    const [face, place, box] = ['cls', 'obj', 'bbox'].map(part => out[`${part}_${step}`].data);
    for (let i = 0; i < across * across; i++) {
      const sure = Math.sqrt(Math.max(0, Math.min(1, face[i])) * Math.max(0, Math.min(1, place[i])));
      if (sure < FACE_SURE) continue;
      const cx = (i % across + box[i * 4]) * step;
      const cy = (Math.floor(i / across) + box[i * 4 + 1]) * step;
      const w = Math.exp(box[i * 4 + 2]) * step;
      const h = Math.exp(box[i * 4 + 3]) * step;
      found.push({ x: cx - w / 2, y: cy - h / 2, w, h, sure });
    }
  }
  found.sort((a, b) => b.sure - a.sure);
  const kept = [];
  found.forEach((f) => { if (kept.length < 20 && kept.every(k => overlap(k, f) < 0.3)) kept.push(f); });
  return kept;
}

/********************************************************************
 * A PERSON AND WHAT IS BEHIND THEM
 ********************************************************************/
const halfBits = new DataView(new ArrayBuffer(4));
/** A number between 0 and 1 as the 16 bits that the model takes. */
function toHalf(v) {
  halfBits.setFloat32(0, v);
  const bits = halfBits.getUint32(0);
  const exponent = ((bits >>> 23) & 255) - 112;
  if (exponent <= 0) return exponent < -10 ? 0 : ((bits & 0x7FFFFF) | 0x800000) >>> (14 - exponent);
  return (exponent << 10) | ((bits >>> 13) & 0x3FF);
}
function fromHalf(h) {
  const exponent = (h >>> 10) & 31;
  const part = h & 0x3FF;
  return (h & 0x8000 ? -1 : 1) * (exponent ? 2 ** (exponent - 15) * (1 + part / 1024) : 2 ** -14 * part / 1024);
}
let shades = null; // what each of 256 levels is in 16 bits, and the other way round
let levels = null;
let memory = null; // what the model remembers of the pictures before this one, which keeps the edge steady

/** How much of each pixel is a person, from 0 to 255. What is nearly nothing or nearly all is made so, which keeps the old background out of the edge.
 * `first`: nothing came before this picture. `look` is how small it looks at it. */
async function cutOut({ pixels, width, height, first, look }) {
  shades = shades || Uint16Array.from({ length: 256 }, (_, i) => toHalf(i / 255));
  levels = levels || Uint8ClampedArray.from({ length: 65536 }, (_, i) => Math.max(0, Math.min(255, ((fromHalf(i) || 0) - 0.06) / 0.88 * 255)));
  const data = new Uint8ClampedArray(pixels);
  const size = width * height;
  const src = new Uint16Array(3 * size);
  for (let i = 0; i < size; i++) {
    src[i] = shades[data[i * 4]];
    src[size + i] = shades[data[i * 4 + 1]];
    src[2 * size + i] = shades[data[i * 4 + 2]];
  }
  const nothing = () => new ort.Tensor('float16', new Uint16Array(1), [1, 1, 1, 1]);
  if (first || !memory) memory = { r1i: nothing(), r2i: nothing(), r3i: nothing(), r4i: nothing() };
  const out = await sessions.get('person').run({ src: new ort.Tensor('float16', src, [1, 3, height, width]), ...memory, downsample_ratio: new ort.Tensor('float32', [look], [1]) });
  memory = { r1i: out.r1o, r2i: out.r2o, r3i: out.r3o, r4i: out.r4o };
  const person = out.pha.data;
  const bits = person instanceof Uint16Array ? person : new Uint16Array(person.buffer, person.byteOffset, person.length); // some browsers have a type for these numbers
  return Uint8Array.from({ length: size }, (_, i) => levels[bits[i]]);
}

const WORK = { load, faces, cutOut };
if (!isHelper) {
  self.addEventListener('message', async ({ data: { call, work, args } }) => {
    if (!WORK[work]) return;
    try {
      const result = await WORK[work](args);
      self.postMessage({ call, result }, result instanceof Uint8Array ? [result.buffer] : []);
    } catch (e) {
      self.postMessage({ call, error: String((e && e.message) || e) });
    }
  });
  self.postMessage({ ready: true });
}
