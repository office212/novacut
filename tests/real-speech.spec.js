// @ts-check
// The real models on real speech: how many words are right, and how far their times are off. It needs the models, so
// it is not a part of `npm test`. Run it with `npm run test:speech`. NOVACUT_MODELS can name a folder that has them
// already, as <repository>/<file>; what isn't there is downloaded into it.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const said = require('./speech/said.json');
const { folder, plain, distance, serveModels } = require('./speech/models');

test.skip(({ isMobile }) => !folder || isMobile, 'needs the speech models: npm run test:speech');
test.use({ serviceWorkers: 'block' });
test.describe.configure({ mode: 'serial', timeout: 30 * 60_000 });

for (const { model, language, mostWrong } of [
  { model: 'quick', language: 'en', mostWrong: 0.15 }, { model: 'general', language: 'en', mostWrong: 0.1 }, { model: 'hebrew', language: 'he', mostWrong: 0.2 }
]) {
  test(`${model}, in ${language}`, async ({ page }) => {
    await serveModels(page);
    await page.goto('/app/');
    const sound = fs.readFileSync(path.join(__dirname, 'speech', `${language}.webm`)).toString('base64');
    const { heard, raw, ms } = await page.evaluate(async ([base64, lang, id, durationMs]) => {
      registerMedia('talk', new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'audio/webm' }));
      await ModelStore.download(id);
      const answers = [];
      const engine = await localHearing(id, { language: lang });
      const start = performance.now();
      const [{ words }] = await listenToRecordings([{ mediaKey: 'talk', spans: [[0, durationMs]], ms: durationMs }], {
        language: lang, engine: id, hear: async (samples, ...more) => { const words = await engine(samples, ...more); answers.push({ samples: samples.length, words }); return words; }
      });
      return { heard: words, raw: answers, ms: performance.now() - start };
    }, /** @type {[string, string, string, number]} */ ([sound, language, model, said[language].durationMs]));

    const expected = said[language].sentences.flatMap((s) => plain(s.text));
    const wrong = distance(expected, plain(heard.map((w) => w.text).join(' ')));
    const off = said[language].sentences.map(({ text, startMs, endMs }) => {
      const inside = heard.filter((w) => w.endMs > startMs - 700 && w.startMs < endMs + 700);
      if (!inside.length) throw new Error(`nothing was heard of "${text}", only: ${heard.map((w) => w.text).join(' ')}`);
      return [inside[0].startMs - startMs, inside[inside.length - 1].endMs - endMs];
    });
    console.log(`${model} ${language}: ${wrong} of ${expected.length} words wrong, sentences start and end off by ${JSON.stringify(off)} ms, ${(said[language].durationMs / ms).toFixed(1)}x as fast as speech\n  ${heard.map((w) => w.text).join(' ')}`);
    if (process.env.NOVACUT_RECORD) {
      const file = path.join(__dirname, 'speech/heard.json');
      const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
      if (model !== 'quick') fs.writeFileSync(file, JSON.stringify({ ...all, [language]: { model, parts: raw } }, null, 1) + '\n');
    }
    expect(wrong / expected.length).toBeLessThanOrEqual(mostWrong);
    off.flat().forEach((ms) => expect(Math.abs(ms)).toBeLessThan(300));
  });
}

test('translation, with the names of the person in it', async ({ page }) => {
  await serveModels(page);
  await page.goto('/app/');
  const { lines, ms } = await page.evaluate(async () => {
    const texts = ['היום נלמד מה שרבי נחמן', 'מברסלב כתב.', 'לא היו יערות גדולים בארץ כנען, ולכן עץ היה יקר ביותר.', 'העולם כולו גשר צר מאוד.'];
    activeProject().textLayers = texts.map((text, i) => Object.assign(captionLayer(i * 2000, 1900, text), { id: `m${i}` }));
    saveNames([{ name: 'Rabbi Nachman', heard: ['רבי נחמן'] }, { name: 'Breslov', heard: ['ברסלב'] }]);
    const start = performance.now();
    await translateInBackground(activeProject(), { from: 'he', to: 'en', engine: 'model' });
    return { lines: mainCaptions(activeProject()).map((tl) => (layersByMain(activeProject()).get(tl.id) || []).map((x) => x.text.replace(/\s+/g, ' ')).join()), ms: performance.now() - start };
  });
  console.log(`translation: ${(ms / 1000).toFixed(1)} s with loading\n  ${lines.join('\n  ')}`);
  expect(lines[0]).toContain('Rabbi Nachman');
  expect(lines[1]).toContain('Breslov');
  expect(lines[2]).toMatch(/forest|trees|wood/i);
  expect(lines[3]).toMatch(/world/i);
  expect(lines[3]).toMatch(/bridge/i);
});
