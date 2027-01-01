// The voice engine: reads text aloud, and gives a voice the color of another one. It runs in a worker, so the editor
// stays smooth, and it is bundled into app/vendor/voice-engine.js by tools/copy-vendor.mjs.
//
// It never fetches anything. The editor hands over the files of the models (see app/js/narration.js), which it has
// downloaded after the person agreed to, or read from files of theirs, and checked.
//
// Hebrew is written without most of its vowels, so a small model first says how each letter is read in its sentence.
// English words are written in sounds by eSpeak NG. Both come out in the same alphabet, so one voice can read a
// sentence that has both.
import * as ort from 'onnxruntime-web/webgpu';
import { phonemize } from 'phonemizer';
import { LETTERS, CONSONANTS, VOWELS, READINGS, WITH_GERESH } from './hebrew-sounds.js';

const isHelper = (self.name || '').startsWith('em-pthread'); // the runtime starts this file again for its own threads
const sessions = new Map(); // name -> { session, config }

/**
 * A model gives only the results that its file lists. This lists one more, which is worked out inside it anyway. The file
 * is in the format Protocol Buffers, where what is added at the end is merged with what is there: graph.output += { name }.
 */
function withResult(model, result) {
  const inside = (tag, bytes) => [tag, bytes.length, ...bytes]; // short enough for lengths of one byte
  const more = inside(0x3a, inside(0x62, inside(0x0a, [...new TextEncoder().encode(result)])));
  const all = new Uint8Array(model.length + more.length);
  all.set(model);
  all.set(more, model.length);
  return all;
}

/** `result`: one more thing to ask the model for, besides what it lists. */
async function load({ name, model, config, result, runtime, threads }) {
  if (sessions.has(name)) return;
  ort.env.wasm.wasmBinary = ort.env.wasm.wasmBinary || runtime;
  ort.env.wasm.wasmPaths = undefined;
  ort.env.wasm.numThreads = threads;
  const bytes = new Uint8Array(await model.arrayBuffer());
  const session = await ort.InferenceSession.create(result ? withResult(bytes, result) : bytes, { executionProviders: ['wasm'] });
  sessions.set(name, { session, result, config: config ? JSON.parse(await config.text()) : null });
}

const whole = (numbers) => new ort.Tensor('int64', BigInt64Array.from(numbers, BigInt), [1, numbers.length]);

/********************************************************************
 * FROM LETTERS TO SOUNDS
 ********************************************************************/
const isHebrew = (c) => c >= '\u05d0' && c <= '\u05ea';
const STRESS = '\u02c8';

/** How each letter of a text in Hebrew is read: a list as long as the text. Letters that aren't Hebrew stay as they are. */
async function readHebrew(text) {
  const letters = [...text];
  const { session } = sessions.get('hebrew');
  const ids = [LETTERS['[CLS]'], ...letters.map(c => LETTERS[c.toLowerCase()] ?? LETTERS['[UNK]']), LETTERS['[SEP]']];
  const out = await session.run({ input_ids: whole(ids), attention_mask: whole(ids.map(() => 1)) });
  const row = (name, i) => { const { data, dims } = out[`${name}_logits`]; return data.subarray((i + 1) * dims[2], (i + 2) * dims[2]); };
  const best = (values, among) => among.reduce((a, b) => (values[b] > values[a] ? b : a));
  const all = (list) => list.map((_, i) => i);

  // One letter of each word carries the stress.
  const stressed = new Set();
  for (let i = 0; i < letters.length; i++) {
    if (/\s/.test(letters[i])) continue;
    let top = i;
    let end = i;
    for (; end < letters.length && !/\s/.test(letters[end]); end++) if (row('stress', end)[1] > row('stress', top)[1]) top = end;
    stressed.add(top);
    i = end;
  }
  return letters.map((c, i) => {
    if (!isHebrew(c)) return c === "'" || c === '"' ? '' : c;
    const next = letters[i + 1] || ' ';
    const consonant = next === "'" && WITH_GERESH[c] ? WITH_GERESH[c] : CONSONANTS[best(row('consonant', i), READINGS[c] || all(CONSONANTS))];
    const vowel = VOWELS[best(row('vowel', i), all(VOWELS))];
    const stress = stressed.has(i) ? STRESS : '';
    // At the end of a word, this letter is read after its vowel: ruach, and not rucha.
    return c === 'ח' && vowel === 'a' && !/[\p{L}'"]/u.test(next) ? `${stress}a${consonant}` : `${consonant}${stress}${vowel}`;
  });
}

const LATIN = /[A-Za-z\u00c0-\u024f][A-Za-z\u00c0-\u024f0-9'’&.-]*(?:\s+[A-Za-z\u00c0-\u024f0-9][A-Za-z\u00c0-\u024f0-9'’&.-]*)*/g;

async function readEnglish(text, accent) {
  return (await phonemize(text, accent)).join(' ').trim();
}

/** The sounds of a sentence. Hebrew is read with all that is around it; each run of words in Latin letters is read as English. */
async function soundsOf(written, accent = 'en-us') {
  const given = []; // what was already written in sounds, such as the name of a letter
  const text = written.replace(/\uE000([^\uE001]*)\uE001/g, (all, sounds) => { given.push(sounds); return '\uE002'; });
  if (!/[\u05d0-\u05ea]/.test(text)) {
    // The signs of the sentence are kept, because the voice rests at them.
    const parts = text.split(/([.,;:!?]+(?=\s|$))/);
    let out = '';
    for (let i = 0; i < parts.length; i += 2) out += (/[\p{L}\p{N}]/u.test(parts[i]) ? `${i ? ' ' : ''}${await readEnglish(parts[i], accent)}` : '') + (parts[i + 1] || '').slice(0, 1);
    return out.trim();
  }
  const read = await readHebrew(text);
  for (const m of [...text.matchAll(LATIN)]) {
    const words = m[0].replace(/[.'’&-]+$/, '');
    const from = [...text.slice(0, m.index)].length;
    read.fill('', from, from + [...words].length);
    read[from] = await readEnglish(words, accent);
  }
  return read.join('').replace(/\uE002/g, () => given.shift()).replace(/\s+/g, ' ').trim();
}

/********************************************************************
 * FROM SOUNDS TO A VOICE
 ********************************************************************/
/** One sentence, as samples, and where each word of it is in them: [[from, to]]. `slow`: 1 is the usual pace, and more is slower. */
async function speak({ name, text, speaker = 0, slow = 1, accent }) {
  const { session, config, result } = sessions.get(name);
  const ids = config.phoneme_id_map;
  const sounds = (await soundsOf(text, accent)).normalize('NFD');
  const said = [...ids['^'], ...ids._];
  const places = []; // where each word is among the sounds that are said: [from, to]
  let open = false;
  for (const c of sounds) {
    if (!ids[c]) continue;
    if (/\s/.test(c)) open = false;
    else if (!/[.,;:!?"()-]/.test(c)) {
      if (!open) places.push([said.length, 0]);
      open = true;
    }
    said.push(...ids[c], ...ids._);
    if (open && !/[.,;:!?"()-]/.test(c)) places.at(-1)[1] = said.length;
  }
  said.push(...ids.$);
  const { noise_scale: noise, length_scale: length, noise_w: rhythm } = config.inference;
  const out = await session.run({
    input: whole(said), input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(said.length)]), [1]),
    scales: new ort.Tensor('float32', [noise, length * slow, rhythm], [3]),
    ...(session.inputNames.includes('sid') ? { sid: new ort.Tensor('int64', BigInt64Array.from([BigInt(speaker)]), [1]) } : {}),
  });
  const samples = Float32Array.from(out[session.outputNames[0]].data);
  const until = [0]; // where each sound ends
  for (const steps of result ? out[result].data : []) until.push(until.at(-1) + steps * config.hop_length);
  const words = until.length > said.length ? places.map(([from, to]) => [until[from], until[to]]) : null;
  return { samples, rate: config.audio.sample_rate, words, sounds };
}

/********************************************************************
 * THE COLOR OF A VOICE
 ********************************************************************/
const TONE = { window: 1024, hop: 256 }; // at 22,050 samples a second
const hann = Float32Array.from({ length: TONE.window }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / TONE.window));
const turns = Array.from({ length: TONE.window / 2 }, (_, i) => [Math.cos(2 * Math.PI * i / TONE.window), -Math.sin(2 * Math.PI * i / TONE.window)]);

/** The parts of a wave, in place. Its length is a power of two, up to the window. */
function fourier(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    for (let from = 0; from < n; from += size) {
      for (let k = 0; k < half; k++) {
        const [c, s] = turns[k * TONE.window / size];
        const [a, b] = [from + k, from + k + half];
        const x = re[b] * c - im[b] * s;
        const y = re[b] * s + im[b] * c;
        re[b] = re[a] - x; im[b] = im[a] - y;
        re[a] += x; im[a] += y;
      }
    }
  }
}

/** How much there is of each pitch, for every step of the sound: { rows, steps, data }, one step after the other. */
function spectrum(samples) {
  const { window, hop } = TONE;
  const pad = (window - hop) / 2;
  const at = (i) => samples[i < 0 ? -i : i >= samples.length ? 2 * samples.length - 2 - i : i] || 0; // mirrored at its ends
  const rows = window / 2 + 1;
  const steps = Math.max(1, Math.floor((samples.length + 2 * pad - window) / hop) + 1);
  const data = new Float32Array(rows * steps);
  const re = new Float32Array(window);
  const im = new Float32Array(window);
  for (let step = 0; step < steps; step++) {
    for (let i = 0; i < window; i++) { re[i] = at(step * hop - pad + i) * hann[i]; im[i] = 0; }
    fourier(re, im);
    for (let k = 0; k < rows; k++) data[step * rows + k] = Math.sqrt(re[k] ** 2 + im[k] ** 2 + 1e-6);
  }
  return { rows, steps, data };
}

/** What makes a voice this voice, as 256 numbers. */
async function toneOf({ samples }) {
  const { rows, steps, data } = spectrum(samples);
  const { session } = sessions.get('tone-listen');
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', data, [1, steps, rows]) });
  return Float32Array.from(out[session.outputNames[0]].data);
}

/** The same words in the same rhythm, in the color of another voice. */
async function recolor({ samples, from, to }) {
  const { rows, steps, data } = spectrum(samples);
  const turned = new Float32Array(data.length);
  for (let step = 0; step < steps; step++) for (let k = 0; k < rows; k++) turned[k * steps + step] = data[step * rows + k];
  const { session } = sessions.get('tone-color');
  const tone = (numbers) => new ort.Tensor('float32', Float32Array.from(numbers), [1, 256, 1]);
  const sound = session.outputNames[0];
  const out = await session.run({
    audio: new ort.Tensor('float32', turned, [1, rows, steps]), audio_length: new ort.Tensor('int64', BigInt64Array.from([BigInt(steps)]), [1]),
    src_tone: tone(from), dest_tone: tone(to), tau: new ort.Tensor('float32', [0.3], [1]),
  }, [sound]);
  return { samples: Float32Array.from(out[sound].data) };
}

const WORK = { load, speak, toneOf, recolor };
if (!isHelper) {
  self.addEventListener('message', async ({ data: { call, work, args } }) => {
    if (!WORK[work]) return;
    try {
      const result = await WORK[work](args);
      self.postMessage({ call, result }, result && result.samples ? [result.samples.buffer] : []);
    } catch (e) {
      self.postMessage({ call, error: String((e && e.message) || e) });
    }
  });
  self.postMessage({ ready: true });
}
