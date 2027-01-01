// @ts-check
// The real voices: what they read is listened to by the real speech model. It needs the models, so it is not a part of
// `npm test`. Run it with `npm run test:speech`, like tests/real-speech.spec.js.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { folder, plain, distance, serveModels } = require('./speech/models');

test.skip(({ isMobile }) => !folder || isMobile, 'needs the voice models: npm run test:speech');
test.use({ serviceWorkers: 'block' });
test.describe.configure({ mode: 'serial', timeout: 30 * 60_000 });

const TEXTS = [
  ['היום נלמד איך לבנות תוכנית לימוד שמחזיקה מעמד.', 'he'],
  ['מי שלומד 20 דקות בכל יום, זוכר הרבה יותר ממי שלומד 3 שעות פעם בשבוע.', 'he'],
  ['אם אהבתם את הסרטון, שתפו אותו עם חברים ובני משפחה. תודה רבה, ונתראה בשיעור הבא!', 'he'],
  ['Hello everyone, today we will learn how to edit a video in 5 minutes.', 'en']
];

/** Opens the editor with the models read from their files each time: together they are more than a private window may keep. */
async function open(page) {
  await serveModels(page);
  await page.goto('/app/');
  await page.evaluate(() => {
    ModelStore.download = async () => {};
    ModelStore.files = (id) => Promise.all(SPEECH_MODELS[id].files.map(async ({ name, repo, size }) => {
      const parts = [];
      for (let at = 0; at < size; at += MODEL_PART) {
        const answer = await fetch(`https://huggingface.co/${repo || SPEECH_MODELS[id].repo}/resolve/x/${name}`, { headers: { Range: `bytes=${at}-${Math.min(size, at + MODEL_PART) - 1}` } });
        parts.push(await answer.arrayBuffer());
      }
      return [name, new Blob(parts)];
    }));
  });
}

/** Reads a text in a voice, and listens to it. */
const sayAndHear = (page, text, language, voice) => page.evaluate(async ([say, lang, id]) => {
  const p = activeProject();
  const now = { signal: new AbortController().signal, step: () => {} };
  const start = performance.now();
  if (!await narrate(p, { text: say, voice: id, pace: 1 }, now)) return null;
  const ms = performance.now() - start;
  const sound = p.audioTracks.at(-1);
  const known = p.transcripts[sound.mediaKey].words;
  const hear = await localHearing('hebrew', { language: lang });
  const [{ words }] = await listenToRecordings([{ mediaKey: sound.mediaKey, spans: [[0, sound.durationMs]], ms: sound.durationMs }], { language: lang, engine: 'x', hear });
  SpeechEngine.stop();
  const tone = await learnVoice(sound.mediaKey, [[0, sound.durationMs]], now).catch(() => null);
  return { ms, durationMs: sound.durationMs, heard: words, known, tone: tone && [...tone] };
}, [text, language, voice]);

const alike = (a, b) => {
  const dot = (x, y) => x.reduce((sum, v, i) => sum + v * y[i], 0);
  return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));
};

for (const voice of ['noa', 'yonatan']) {
  test(`${voice} is understood in Hebrew and English, and the words are where they were said to be`, async ({ page }) => {
    await open(page);
    let [wrong, all] = [0, 0];
    const off = [];
    for (const [text, language] of TEXTS) {
      const r = await sayAndHear(page, text, language, voice);
      const [a, b] = [plain(text), r.heard.flatMap((w) => plain(w.text))];
      wrong += distance(a, b);
      all += a.length;
      if (r.heard.length === r.known.length) r.heard.forEach((w, i) => off.push(Math.abs(w.startMs - r.known[i][0])));
      console.log(voice, `${Math.round(r.ms)} ms for ${r.durationMs} ms:`, r.heard.map((w) => w.text).join(' '));
    }
    off.sort((x, y) => x - y);
    console.log(voice, `wrong words: ${(wrong / all * 100).toFixed(1)}%, times are off by ${off[off.length >> 1]} ms in the middle, ${off[Math.floor(off.length * 0.9)]} ms in 9 of 10`);
    expect(wrong / all).toBeLessThan(0.1);
    expect(off[off.length >> 1]).toBeLessThan(250);
  });
}

test('a voice of one\'s own: the narration sounds like the recording, and is still understood', async ({ page }) => {
  await open(page);
  const sound = fs.readFileSync(path.join(__dirname, 'speech', 'he.webm')).toString('base64');
  const { mine, reader } = await page.evaluate(async (base64) => {
    registerMedia('me', new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'audio/webm' }));
    const tone = await learnVoice('me', [[0, 30000]], { signal: new AbortController().signal, step: () => {} });
    keepOwnVoices([{ id: 'own-me', name: 'אני', tone: toneToText(tone) }]);
    return { mine: [...tone], reader: [...toneOfText(LIBRARY_TONES.noa)] };
  }, sound);
  const r = await sayAndHear(page, TEXTS[2][0], 'he', 'own-me');
  const heard = r.heard.flatMap((w) => plain(w.text));
  console.log('alike: me', alike(r.tone, mine).toFixed(2), 'reader', alike(r.tone, reader).toFixed(2), 'me and the reader', alike(mine, reader).toFixed(2), '|', heard.join(' '));
  expect(alike(r.tone, mine)).toBeGreaterThan(0.75);
  expect(alike(r.tone, mine)).toBeGreaterThan(alike(r.tone, reader) + 0.1);
  expect(distance(plain(TEXTS[2][0]), heard) / plain(TEXTS[2][0]).length).toBeLessThan(0.2);
});
