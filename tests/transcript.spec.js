// @ts-check
// What is said: listening to a recording, the transcript in the project, and where its words are in the video.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const said = require('./speech/said.json');
const heard = require('./speech/heard.json');

test.use({ serviceWorkers: 'block' });

/** Opens the editor on a project whose only sound is a recording of real speech, twice, with the second cut short. */
async function open(page, language = 'en') {
  await page.addInitScript(() => { localStorage.clear(); localStorage.setItem('novacut_lang', 'en'); });
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  const sound = fs.readFileSync(path.join(__dirname, 'speech', `${language}.webm`)).toString('base64');
  await page.evaluate(([base64, durationMs]) => {
    registerMedia('talk', new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'audio/webm' }));
    const p = activeProject();
    p.textLayers = [];
    p.audioTracks = [{ id: 'voice', type: 'file', mediaKey: 'talk', name: 'Talk', startMs: 0, srcStartMs: 0, durationMs, sourceDurationMs: durationMs, volume: 1 }];
    clearUndo();
    saveProjects();
    refreshEditorUI();
  }, /** @type {[string, number]} */ ([sound, said[language].durationMs]));
}

/** Listens with what the real model answered for the same recording. */
const listen = (page, language, opts = {}) => page.evaluate(async ([parts, lang, more]) => {
  const asked = [];
  const words = await listenToRecordings(heardRecordings(activeProject()), {
    language: lang, engine: 'recorded', ...more,
    hear: async (samples, before) => { asked.push({ seconds: samples.length / SPEECH_RATE, peak: samples.reduce((m, x) => Math.max(m, Math.abs(x)), 0), before }); return parts[asked.length - 1].words; }
  });
  return { words: words[0].words, asked };
}, [heard[language].parts, language, opts]);

for (const language of ['he', 'en']) {
  test(`real speech in ${language}: each sentence starts and ends where its sound does`, async ({ page }) => {
    await open(page, language);
    const { words, asked } = await listen(page, language);
    expect(asked.map((a) => Math.round(a.seconds * 1000))).toEqual(heard[language].parts.map((x) => Math.round(x.samples / 16)));
    expect(asked[0].peak).toBeGreaterThan(0.5); // the sound itself got there
    said[language].sentences.forEach(({ startMs, endMs, text }) => {
      const inside = words.filter((w) => w.startMs > startMs - 700 && w.endMs < endMs + 700);
      expect(Math.abs(inside[0].startMs - startMs), `start of "${text}"`).toBeLessThan(300);
      expect(Math.abs(inside[inside.length - 1].endMs - endMs), `end of "${text}"`).toBeLessThan(300);
    });
    // Nothing is said in the pauses, and time only goes forward.
    words.forEach((w, i) => {
      expect(w.endMs).toBeGreaterThan(w.startMs);
      if (i) expect(w.startMs).toBeGreaterThanOrEqual(words[i - 1].startMs);
      expect(said[language].sentences.some((s) => w.startMs > s.startMs - 300 && w.endMs < s.endMs + 300), `"${w.text}" at ${w.startMs}`).toBe(true);
    });
  });
}

test('listening is done in parts that end in a pause, and goes on where it was stopped', async ({ page }) => {
  await open(page);
  const result = await page.evaluate(async () => {
    // Forty seconds of a tone that pauses for half a second every five.
    const ctx = new OfflineAudioContext(1, 70 * 16000, 16000);
    const buffer = new AudioBuffer({ length: 70 * 16000, sampleRate: 16000 });
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (i / 16000) % 5 < 4.5 ? 0.4 * Math.sin(i * 0.2) : 0;
    registerMedia('long', wavFile([buffer]));
    const recording = [{ mediaKey: 'long', spans: [[0, 70000]], ms: 70000 }];
    const stop = new AbortController();
    const starts = [];
    const progress = [];
    const hear = async (samples) => { starts.push(samples.length / 16000); if (starts.length === 2) stop.abort(); return [{ text: `part${starts.length}`, startMs: 1000, endMs: 1400 }]; };
    const first = await listenToRecordings(recording, { language: 'en', engine: 'x', hear, signal: stop.signal }).catch((e) => e.name);
    const [{ words }] = await listenToRecordings(recording, { language: 'en', engine: 'x', hear, onProgress: (x) => progress.push(x) });
    return { first, starts, words, progress };
  });
  expect(result.first).toBe('AbortError');
  // Each part ends in one of the pauses: at 4.5 to 5 seconds of every five.
  let at = 0;
  result.starts.slice(0, -1).forEach((seconds) => {
    at += seconds;
    expect(at % 5).toBeGreaterThan(4.45);
    expect(seconds).toBeLessThanOrEqual(28);
  });
  expect(result.starts.reduce((a, b) => a + b, 0)).toBeCloseTo(70, 1); // nothing was listened to twice
  expect(result.words.map((w) => w.text)).toEqual(['part1', 'part2', 'part3']);
  expect(result.progress[0]).toBeGreaterThan(0.5);
  expect(result.progress.at(-1)).toBe(1);
});

test('what a model makes up in silence is left out, and a word it says twice is said once', async ({ page }) => {
  await open(page);
  const words = await page.evaluate(() => {
    const samples = new Float32Array(16000 * 6);
    for (let i = 16000; i < 32000; i++) samples[i] = 0.3 * Math.sin(i * 0.3); // someone speaks from 1 to 2 s
    const w = (text, startMs, endMs) => ({ text, startMs, endMs });
    return {
      tidy: settleWords([w('hello', 900, 1500), w('world.', 1500, 4000), w('world.', 4000, 4000), w('Thanks', 4500, 5000)], samples, ''),
      echo: settleWords([w('Um,', 1000, 1200), w('so,', 1200, 1400), w('uh,', 1400, 1600), w('I', 1600, 1700), w('was', 1700, 1800)], samples, HESITANT.en)
    };
  });
  expect(words.tidy.map((x) => x.text)).toEqual(['hello', 'world.']);
  expect(words.tidy[0].startMs).toBeGreaterThanOrEqual(960);
  expect(words.tidy[1].endMs).toBeLessThanOrEqual(2060);
  expect(words.echo).toEqual([]);
});

test('words follow their recording: cut, moved, faster, muted', async ({ page }) => {
  await open(page);
  const at = (fn) => page.evaluate(fn);
  await at(() => edit('setTranscript', { mediaKey: 'talk', language: 'en', words: [{ text: 'Um,', startMs: 500, endMs: 700 }, { text: 'one', startMs: 1000, endMs: 1400 }, { text: 'two', startMs: 2000, endMs: 2400 }, { text: 'three', startMs: 3000, endMs: 3400 }] }));
  const where = () => page.evaluate(() => spokenWords(activeProject()).map((w) => [w.text, w.startMs, w.endMs]));
  expect(await where()).toEqual([['Um,', 500, 700], ['one', 1000, 1400], ['two', 2000, 2400], ['three', 3000, 3400]]);
  await at(() => edit('cutRange', { fromMs: 1800, toMs: 2600 }));
  expect(await where()).toEqual([['Um,', 500, 700], ['one', 1000, 1400], ['three', 2200, 2600]]);
  await at(() => undo());
  await at(() => edit('moveItem', { itemId: 'voice', startMs: 5000 }));
  await at(() => edit('trimItem', { itemId: 'voice', edge: 'start', durationMs: activeProject().audioTracks[0].durationMs - 900 }));
  expect(await where()).toEqual([['one', 6000, 6400], ['two', 7000, 7400], ['three', 8000, 8400]]);
  expect(await page.evaluate(() => /** @type {any} */ (window).novacut.transcript({ fromMs: 6900, toMs: 7500 }))).toEqual({ ok: true, words: [{ text: 'two', startMs: 7000, endMs: 7400, itemId: 'voice', mediaKey: 'talk', index: 2 }] });
  await at(() => edit('updateSound', { soundId: 'voice', muted: true }));
  expect(await where()).toEqual([]);
});

test('hesitations are told from words, in each language', async ({ page }) => {
  await page.goto('/app/');
  const found = await page.evaluate(() => [['Um,', 'en'], ['uh…', 'en'], ['hmm', 'en'], ['am', 'en'], ['her', 'en'], ['אה,', 'he'], ['אממ', 'he'], ['אם', 'he'], ['הם', 'he'], ['äh', 'de'], ['um', 'de'], ['er', 'de'], ['euh', 'fr'], ['eh', 'es']]
    .filter(([text, lang]) => isHesitation(text, lang)).map(([text]) => text));
  expect(found).toEqual(['Um,', 'uh…', 'hmm', 'אה,', 'אממ', 'äh', 'euh', 'eh']);
});

test('a transcript from a project file is made safe', async ({ page }) => {
  await page.goto('/app/');
  const clean = await page.evaluate(() => normalizeProject({ transcripts: {
    talk: { language: 'xx', engine: 5, words: [[10.4, 20.6, ' a '], [5, 3, 'backwards'], ['1', 2, 'text'], [0, 5, '<img src=x onerror=alert(1)>'], [1, 2], null] }, 'bad key!': { words: [] }, empty: null
  } }).transcripts);
  expect(clean).toEqual({ talk: { language: 'en', engine: '5', words: [[0, 5, '<img src=x onerror=alert(1)>'], [10, 21, 'a']] } });
});
