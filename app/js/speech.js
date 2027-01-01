/********************************************************************
 * SPEECH: turning what is said into words with their times, on this device.
 *
 * The model that does it is large, so it is not a part of the editor: it is downloaded when someone asks for it,
 * or read from files of theirs, kept in the browser, and works without a connection from then on. The sound
 * never leaves the device. Which models there are, and what their files must be, is in speech-models.js.
 ********************************************************************/
const SPEECH_CACHE = 'novacut-speech'; // not a part of the offline copy: see sw.js
const SPEECH_RATE = 16000;             // samples a second, which is what the models listen to
const WINDOW_MS = 28000;               // the most they hear at once
const FRAME = SPEECH_RATE / 50;        // 20 ms: how finely loud is told from quiet

/** Why something about speech could not be done. `key` is the message for people, in the dictionaries. */
class SpeechError extends Error {
  constructor(key, detail) {
    super(detail || key);
    this.name = 'SpeechError';
    this.key = key;
  }
}
const stopped = () => new DOMException('stopped', 'AbortError');

/********************************************************************
 * THE MODELS ON THIS DEVICE
 ********************************************************************/
const ModelStore = (() => {
  const open = () => {
    if (typeof caches === 'undefined' || !(window.crypto && crypto.subtle)) throw new SpeechError('speechNoStore');
    return caches.open(SPEECH_CACHE);
  };
  const keyOf = (sha256) => new URL(`speech-parts/${sha256}`, location.href).href;
  const partsOf = (id) => SPEECH_MODELS[id].files.flatMap(({ name, size, sha256, repo, commit }) => sha256.map((sum, i) => ({
    name, sum, ...(repo ? { repo, commit } : {}), from: i * MODEL_PART, size: Math.min(MODEL_PART, size - i * MODEL_PART), whole: sha256.length === 1
  })));
  const stored = async () => new Set((await (await open()).keys()).map(request => request.url));
  const sumOf = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
  const missingOf = async (id) => {
    const have = await stored();
    return partsOf(id).filter(part => !have.has(keyOf(part.sum)));
  };
  const keep = async (sum, bytes) => {
    try {
      await (await open()).put(keyOf(sum), new Response(bytes));
    } catch (e) {
      throw new SpeechError('speechNoRoom', e.message);
    }
  };
  const addressOf = ({ repo, commit }, name) => `https://huggingface.co/${repo}/resolve/${commit}/${name}`;
  const wait = (ms, signal) => new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(stopped()); }, { once: true });
  });

  async function fetchPart(model, part, signal, onBytes) {
    const response = await fetch(addressOf(part.repo ? part : model, part.name), {
      signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
      headers: part.whole ? {} : { Range: `bytes=${part.from}-${part.from + part.size - 1}` }
    });
    if (response.status !== (part.whole ? 200 : 206)) throw new Error(`${response.status} for ${part.name}`);
    const bytes = new Uint8Array(part.size);
    const reader = response.body.getReader();
    let at = 0;
    for (let { done, value } = await reader.read(); !done; { done, value } = await reader.read()) {
      if (at + value.length > part.size) throw new Error(`${part.name} is too long`);
      bytes.set(value, at);
      at += value.length;
      onBytes(at);
    }
    if (at !== part.size || await sumOf(bytes) !== part.sum) throw new Error(`${part.name} is damaged`);
    return bytes;
  }

  return {
    sizeOf: (id) => SPEECH_MODELS[id].files.reduce((sum, f) => sum + f.size, 0),
    /** Whether all of a model is here. */
    async has(id) {
      try { return !(await missingOf(id)).length; } catch (e) { return false; }
    },
    /** Downloads what is missing of a model. A download that was stopped goes on where it was. */
    async download(id, { signal = new AbortController().signal, onProgress = () => {} } = {}) {
      const missing = await missingOf(id);
      const total = this.sizeOf(id);
      let have = total - missing.reduce((sum, part) => sum + part.size, 0);
      onProgress(have / total);
      // Asks the browser not to throw it away when it runs short of space.
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      for (const part of missing) {
        for (let attempt = 0; ; attempt++) {
          try {
            await keep(part.sum, await fetchPart(SPEECH_MODELS[id], part, signal, n => onProgress((have + n) / total)));
            break;
          } catch (e) {
            if (signal.aborted) throw stopped();
            if (e instanceof SpeechError) throw e;
            if (attempt === 4) throw new SpeechError('speechDownloadFailed', e.message);
            await wait(1500 * 2 ** attempt, signal); // a busy server or a weak connection: it may work in a moment
          }
        }
        have += part.size;
        onProgress(have / total);
      }
      await speechRuntime(); // so that it works without a connection from now on
    },
    /** Takes a model from files that someone has. Says which of them are still missing: [name]. */
    async addFiles(id, files) {
      for (const part of await missingOf(id)) {
        const { size } = SPEECH_MODELS[id].files.find(f => f.name === part.name);
        for (const file of files.filter(f => f.size === size)) {
          const bytes = await file.slice(part.from, part.from + part.size).arrayBuffer();
          if (await sumOf(bytes) !== part.sum) continue;
          await keep(part.sum, bytes);
          break;
        }
      }
      return [...new Set((await missingOf(id)).map(part => part.name))];
    },
    async remove(id) {
      const cache = await open();
      const shared = new Set();
      for (const other of Object.keys(SPEECH_MODELS)) if (other !== id && await this.has(other)) partsOf(other).forEach(part => shared.add(part.sum));
      await Promise.all(partsOf(id).filter(part => !shared.has(part.sum)).map(part => cache.delete(keyOf(part.sum))));
    },
    /** The files of a model, for the engine: [[name, Blob]]. */
    async files(id) {
      const cache = await open();
      return Promise.all(SPEECH_MODELS[id].files.map(async ({ name, sha256 }) => {
        const parts = await Promise.all(sha256.map(async (sum) => {
          const found = await cache.match(keyOf(sum));
          if (!found) throw new SpeechError('speechNoModel');
          return found.blob();
        }));
        return [name, new Blob(parts)];
      }));
    }
  };
})();

/** A large file that comes with the editor but is not in its offline copy. It is kept from the first time it is needed. */
async function keptFile(path, version) {
  const address = new URL(`${path}?${version}`, location.href).href;
  const cache = await caches.open(SPEECH_CACHE);
  let found = await cache.match(address);
  if (!found) {
    const response = await fetch(address).catch(() => null);
    if (!response || !response.ok) throw new SpeechError('speechNoEngine');
    for (const old of await cache.keys()) if (old.url.includes(`/${path}?`)) await cache.delete(old);
    await cache.put(address, response.clone());
    found = response;
  }
  return found.arrayBuffer();
}

/** The compiled part of the engines. */
const speechRuntime = () => keptFile('vendor/speech-runtime.wasm', SPEECH_RUNTIME);

/** Several threads need memory that they share, which a browser only gives to an isolated page: see sw.js. */
const engineThreads = () => (window.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1)) : 1);

/********************************************************************
 * AN ENGINE: a worker, so the editor stays smooth
 ********************************************************************/
function workerEngine(address) {
  let worker = null; // a promise of it
  let calls = 0;
  const waiting = new Map();
  const engine = { loaded: new Set(), stop, run }; // loaded: what it has in memory

  function start() {
    worker = worker || new Promise((resolve, reject) => {
      let w;
      const broken = (detail) => {
        stop(new SpeechError('speechNoEngine', detail));
        reject(new SpeechError('speechNoEngine', detail));
      };
      try { w = new Worker(address, { type: 'module' }); } catch (e) { broken(e.message); return; }
      w.addEventListener('error', e => broken(e.message));
      w.addEventListener('message', ({ data }) => {
        if (data.ready) { resolve(w); return; }
        const call = waiting.get(data.call);
        if (!call) return;
        waiting.delete(data.call);
        if (data.error) call.reject(new SpeechError('speechEngineFailed', data.error));
        else call.resolve(data.result);
      });
    });
    return worker;
  }

  /** Ends the worker and what it is doing, and gives its memory back. */
  function stop(reason = stopped()) {
    if (worker) worker.then(w => w.terminate(), () => {});
    worker = null;
    engine.loaded.clear();
    waiting.forEach(call => call.reject(reason));
    waiting.clear();
  }

  async function run(work, args, signal, transfer = []) {
    if (signal && signal.aborted) throw stopped();
    const w = await start();
    const result = new Promise((resolve, reject) => {
      waiting.set(++calls, { resolve, reject });
      w.postMessage({ call: calls, work, args }, transfer);
    });
    const end = () => stop();
    if (signal) signal.addEventListener('abort', end);
    try { return await result; } finally { if (signal) signal.removeEventListener('abort', end); }
  }
  return engine;
}

const SpeechEngine = Object.assign(workerEngine('vendor/speech-engine.js'), {
  /** Loads a model, if it isn't the one that is loaded. `gpu`: on the graphics card, if it can. */
  async load(id, { gpu = false, signal } = {}) {
    const device = gpu && navigator.gpu && await navigator.gpu.requestAdapter().catch(() => null) ? 'webgpu' : 'wasm';
    const key = `${id} ${device}`;
    if (this.loaded.has(key)) return;
    const { kind, dtype } = SPEECH_MODELS[id];
    await this.run('load', { id, kind, dtype, device, parts: await ModelStore.files(id), runtime: await speechRuntime(), threads: engineThreads() }, signal);
    this.loaded.clear();
    this.loaded.add(key);
  }
});
