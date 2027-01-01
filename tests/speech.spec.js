// @ts-check
// The speech model on the device: how it gets there, what is checked, and the engine that uses it.
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');

const PART = 32 * 1024 * 1024;
const small = Buffer.from('{"a":1}');
const large = Buffer.alloc(PART + 1000, 7);
const sum = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const files = [
  { name: 'config.json', size: small.length, sha256: [sum(small)] },
  { name: 'onnx/model.onnx', size: large.length, sha256: [sum(large.subarray(0, PART)), sum(large.subarray(PART))] }
];

/** Opens the editor with a small stand-in for a model, and a stand-in for the place it comes from. */
async function open(page, answer) {
  const asked = [];
  await page.route('https://huggingface.co/**', async (route) => {
    const name = route.request().url().split(/resolve\/[^/]+\//)[1];
    const range = route.request().headers().range || null;
    asked.push({ url: route.request().url(), name, range, referer: route.request().headers().referer });
    const other = answer && answer(asked.length, name, range);
    if (other === 'hang') return;
    if (other) { await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, ...other }); return; }
    const whole = name === 'config.json' ? small : large;
    const [from, to] = range ? range.slice(6).split('-').map(Number) : [0, whole.length - 1];
    await route.fulfill({ status: range ? 206 : 200, headers: { 'access-control-allow-origin': '*' }, body: whole.subarray(from, to + 1) });
  });
  await page.goto('/app/');
  await page.evaluate((list) => { SPEECH_MODELS.quick.files = list; }, files);
  return asked;
}

test.describe('the model', () => {
  test.use({ serviceWorkers: 'block' });

  test('is downloaded in parts from one fixed version, checked, and kept', async ({ page }) => {
    const asked = await open(page);
    expect(await page.evaluate(() => ModelStore.has('quick'))).toBe(false);
    const seen = await page.evaluate(async () => {
      const progress = [];
      await ModelStore.download('quick', { onProgress: (x) => progress.push(x) });
      return { first: progress[0], last: progress.at(-1), rising: progress.every((x, i) => !i || x >= progress[i - 1]), size: ModelStore.sizeOf('quick') };
    });
    expect(seen).toEqual({ first: 0, last: 1, rising: true, size: small.length + large.length });
    expect(asked.map((a) => [a.name, a.range])).toEqual([['config.json', null], ['onnx/model.onnx', `bytes=0-${PART - 1}`], ['onnx/model.onnx', `bytes=${PART}-${PART + 999}`]]);
    expect(asked[0].url).toMatch(/\/resolve\/[0-9a-f]{40}\//);
    expect(asked[0].referer).toBeUndefined();
    // It is there after a reload, and nothing is asked for again.
    await page.reload();
    const back = await page.evaluate(async (list) => {
      SPEECH_MODELS.quick.files = list;
      await ModelStore.download('quick');
      return (await ModelStore.files('quick')).map(([name, blob]) => [name, blob.size]);
    }, files);
    expect(back).toEqual([['config.json', small.length], ['onnx/model.onnx', large.length]]);
    expect(asked).toHaveLength(3);
  });

  test('a download that is stopped goes on where it was', async ({ page }) => {
    let hang = true;
    const asked = await open(page, (n, name, range) => (hang && range && range.startsWith(`bytes=${PART}`) ? 'hang' : null));
    await page.evaluate(() => {
      const stop = new AbortController();
      Object.assign(window, { stop, ended: ModelStore.download('quick', { signal: stop.signal }).catch((e) => e.name) });
    });
    await expect.poll(() => asked.length).toBe(3); // the last part is on its way
    const error = await page.evaluate(() => { /** @type {any} */ (window).stop.abort(); return /** @type {any} */ (window).ended; });
    expect(error).toBe('AbortError');
    expect(await page.evaluate(() => ModelStore.has('quick'))).toBe(false);
    hang = false;
    await page.evaluate(() => ModelStore.download('quick'));
    expect(asked.slice(3).map((a) => a.range)).toEqual([`bytes=${PART}-${PART + 999}`]);
    expect(await page.evaluate(() => ModelStore.has('quick'))).toBe(true);
  });

  test('a damaged part is not kept, and is fetched again', async ({ page }) => {
    const asked = await open(page, (n) => (n === 1 ? { status: 200, body: Buffer.from('{"a":2}') } : n === 2 ? { status: 429, body: 'later' } : null));
    await page.evaluate(() => ModelStore.download('quick'));
    expect(asked.map((a) => a.name)).toEqual(['config.json', 'config.json', 'config.json', 'onnx/model.onnx', 'onnx/model.onnx']);
  });

  test('can come from files instead, and only from the right ones', async ({ page }) => {
    const asked = await open(page);
    const missing = await page.evaluate(async ([a, size]) => {
      const right = new File([new Uint8Array(size).fill(7)], 'renamed.bin');
      const wrong = new File(['{"a":3}'], 'config.json');
      const first = await ModelStore.addFiles('quick', [right, wrong]);
      const second = await ModelStore.addFiles('quick', [new File([a], 'config.json')]);
      return [first, second, await ModelStore.has('quick')];
    }, /** @type {[string, number]} */ ([small.toString(), large.length]));
    expect(missing).toEqual([['config.json'], [], true]);
    expect(asked).toHaveLength(0);
  });

  test('when it is removed, what another model shares stays', async ({ page }) => {
    await open(page);
    const left = await page.evaluate(async () => {
      SPEECH_MODELS.general.files = SPEECH_MODELS.quick.files.slice(0, 1);
      await ModelStore.download('quick');
      await ModelStore.remove('quick');
      return [await ModelStore.has('quick'), await ModelStore.has('general'), (await (await caches.open('novacut-speech')).keys()).length];
    });
    expect(left).toEqual([false, true, 2]); // the shared file, and the engine's compiled part
  });

  test('the list names a fixed version, a license and a checksum for every part', async ({ page }) => {
    await page.goto('/app/');
    const wrong = await page.evaluate(() => Object.entries(SPEECH_MODELS).filter(([, m]) => !/^[0-9a-f]{40}$/.test(m.commit) || !m.license || !m.from
      || m.files.some((f) => f.sha256.length !== Math.ceil(f.size / MODEL_PART) || f.sha256.some((s) => !/^[0-9a-f]{64}$/.test(s)))).map(([id]) => id));
    expect(wrong).toEqual([]);
  });
});

test('the engine starts from the editor’s own files, and says when it can’t do something', async ({ page, baseURL }) => {
  const elsewhere = [];
  page.on('request', (r) => { if (!r.url().startsWith(String(baseURL)) && !/^(blob|data):/.test(r.url())) elsewhere.push(r.url()); });
  await page.goto('/app/');
  const error = await page.evaluate(() => SpeechEngine.run('listen', { samples: new Float32Array(16000), language: 'en' }).catch((e) => [e.name, e.key]));
  expect(error).toEqual(['SpeechError', 'speechEngineFailed']);
  const stopped = await page.evaluate(async () => {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 20);
    return SpeechEngine.run('nothing that answers', {}, stop.signal).catch((e) => e.name);
  });
  expect(stopped).toBe('AbortError');
  expect(elsewhere).toEqual([]);
});

test('the installed editor is isolated, so the engine can use several threads', async ({ page }) => {
  await page.goto('/app/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.evaluate(() => caches.open('novacut-speech').then((c) => c.put('kept', new Response('x'))));
  await page.reload();
  expect(await page.evaluate(() => [window.crossOriginIsolated, typeof SharedArrayBuffer])).toEqual([true, 'function']);
  // The worker starts under the same rules.
  expect(await page.evaluate(() => SpeechEngine.run('listen', {}).catch((e) => e.key))).toBe('speechEngineFailed');
});

test('the start that a speech model passed over is listened to again', async ({ page }) => {
  await page.goto('/app/');
  const heard = await page.evaluate(async () => {
    const samples = Float32Array.from({ length: 16000 * 7 }, (_, i) => 0.3 * Math.sin(i / 5));
    registerMedia('talk', speechWav(samples), { kind: 'audio', name: 'x', durationMs: 7000 });
    const asked = [];
    const hear = async (some, before) => {
      asked.push([some.length, before !== '']);
      return some.length > 16000 * 5 ? [{ text: 'תודה', startMs: 4360, endMs: 5000 }, { text: 'רבה.', startMs: 5000, endMs: 5600 }] : [{ text: 'אם', startMs: 0, endMs: 300 }, { text: 'אהבתם.', startMs: 300, endMs: 1200 }];
    };
    const [{ words }] = await listenToRecordings([{ mediaKey: 'talk', spans: [[0, 7000]], ms: 7000 }], { language: 'he', engine: 'x', hear });
    const quiet = samples.map((x, i) => (i < 16000 * 4 ? 0 : x));
    return { asked, words: words.map((w) => w.text), quiet: skippedStart([{ startMs: 4360, endMs: 5000 }], quiet) };
  });
  expect(heard.words).toEqual(['אם', 'אהבתם.', 'תודה', 'רבה.']);
  expect(heard.asked).toEqual([[112000, true], [69760, false]]);
  expect(heard.quiet).toBe(0);
});
