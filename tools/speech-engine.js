// The speech engine: turns sound into words with their times, and captions into another language. It runs in a
// worker, so the editor stays smooth, and it is bundled into app/vendor/speech-engine.js by tools/copy-vendor.mjs.
//
// It never fetches a model by itself. The editor hands over the files (see app/js/speech.js), which it has
// downloaded after the person agreed to, or read from files of theirs, and checked.
import {
  env, WhisperForConditionalGeneration, WhisperTokenizer, WhisperFeatureExtractor, M2M100ForConditionalGeneration, M2M100Tokenizer,
} from './speech-library.js';
import * as ort from 'onnxruntime-web/webgpu';

const RATE = 16000;
const isHelper = (self.name || '').startsWith('em-pthread'); // the runtime starts this file again for its own threads
const files = new Map(); // address -> Blob
let loaded = null;       // { id, model, tokenizer, extractor }

env.allowLocalModels = false;
env.useBrowserCache = false;
env.useWasmCache = false;
env.useCustomCache = true;
env.customCache = {
  match: async (address) => {
    const blob = files.get(String(address).replace(/^.*\/resolve\/[^/]+\//, ''));
    return blob && new Response(blob, { headers: { 'content-length': String(blob.size) } });
  },
  put: async () => {},
};
env.fetch = async () => new Response(null, { status: 404 }); // whatever is missing stays missing: nothing is asked of the network

async function load({ id, kind, dtype, device, threads, runtime, parts }) {
  if (loaded && loaded.id === id) return;
  if (loaded) await loaded.model.dispose();
  loaded = null;
  files.clear();
  for (const [name, blob] of parts) files.set(name, blob);
  ort.env.wasm.wasmBinary = ort.env.wasm.wasmBinary || runtime;
  ort.env.wasm.wasmPaths = undefined;
  ort.env.wasm.numThreads = threads;
  const Model = kind === 'translate' ? M2M100ForConditionalGeneration : WhisperForConditionalGeneration;
  const Tokenizer = kind === 'translate' ? M2M100Tokenizer : WhisperTokenizer;
  const [model, tokenizer, extractor] = await Promise.all([
    Model.from_pretrained(id, { dtype, device }), Tokenizer.from_pretrained(id), kind === 'translate' ? null : WhisperFeatureExtractor.from_pretrained(id),
  ]);
  files.clear();
  loaded = { id, model, tokenizer, extractor };
}

const tokenOf = (tokenizer, token) => Number(tokenizer.convert_tokens_to_ids([token])[0]);

/**
 * The words of up to 30 seconds of speech: [{ text, startMs, endMs }]. `before` is text the model takes for what
 * was said just before. It goes on in the same manner, so hesitations and names in it are written as they are there.
 */
async function listen({ samples, language, before = '' }) {
  const { model, tokenizer, extractor } = loaded;
  const { input_features: inputFeatures } = await extractor(samples);
  const step = extractor.config.chunk_length / model.config.max_source_positions;
  const said = before ? tokenizer.encode(' ' + before, { add_special_tokens: false }).slice(-180) : [];
  const question = [...(said.length ? [tokenOf(tokenizer, '<|startofprev|>'), ...said.map(Number)] : []),
    ...['<|startoftranscript|>', `<|${language}|>`, '<|transcribe|>'].map(token => tokenOf(tokenizer, token))];
  const out = await model.generate({
    inputs: inputFeatures, decoder_input_ids: question, return_timestamps: true, return_token_timestamps: true,
    num_frames: Math.floor(samples.length / extractor.config.hop_length),
  });
  const all = out.sequences.tolist()[0];
  const first = Math.max(0, all.findIndex(token => Number(token) >= tokenizer.timestamp_begin)); // what comes before it is the question, not the answer
  const [, { chunks }] = tokenizer._decode_asr([{
    stride: [samples.length / RATE, 0, 0], tokens: all.slice(first), token_timestamps: out.token_timestamps.tolist()[0].slice(first).map(x => Math.round(x * 100) / 100),
  }], { time_precision: step, return_timestamps: 'word', force_full_sequences: false });
  return chunks.map(({ text, timestamp: [from, to] }) => ({ text: text.trim(), startMs: Math.round(from * 1000), endMs: Math.round((to ?? from) * 1000) })).filter(w => w.text);
}

/** Lines of text in another language, in the same order. */
async function translate({ lines, from, to }) {
  const { model, tokenizer } = loaded;
  const way = { src_lang: from, tgt_lang: to };
  const inputs = tokenizer._build_translation_inputs(lines, { padding: true, truncation: true }, way);
  const out = await model.generate({ ...inputs, forced_bos_token_id: way.forced_bos_token_id, max_new_tokens: 200 });
  return tokenizer.batch_decode(out, { skip_special_tokens: true });
}

const WORK = { load, listen, translate };
if (!isHelper) {
  self.addEventListener('message', async ({ data: { call, work, args } }) => {
    if (!WORK[work]) return;
    try {
      self.postMessage({ call, result: await WORK[work](args) });
    } catch (e) {
      self.postMessage({ call, error: String((e && e.message) || e) });
    }
  });
  self.postMessage({ ready: true });
}
