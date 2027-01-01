// @ts-check
// Exporting: MP4 files that every network takes, sizes for the places a video goes to, loudness, and what is left to do.
const { test, expect } = require('@playwright/test');

test.setTimeout(90_000);

/** Opens the editor with a short video: a color, and a tone that is as loud as asked for. */
async function open(page, { lang = 'en', format = [1080, 1920], loud = 0.1, ms = 1000 } = {}) {
  await page.addInitScript((code) => { if (!sessionStorage.started) { localStorage.clear(); localStorage.setItem('novacut_lang', code); sessionStorage.started = '1'; } }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(([w, h, level, long]) => {
    const p = activeProject();
    Object.assign(p, { outW: w, outH: h, name: 'My film', textLayers: [], shapes: [], audioTracks: [], markers: [], clips: [newMediaClip('color', { name: 'red', color: '#C02020' }, { durationMs: long, transitionIn: 'none', color: '#C02020' }, {})] });
    relayoutMainClips(p);
    if (level) {
      const wav = speechWav(Float32Array.from({ length: 48 * long }, (_, i) => level * Math.sin(i * 2 * Math.PI * 997 / 48000)), 48000);
      registerMedia('tone', wav, { kind: 'audio', name: 'tone', durationMs: long });
      saveMediaBlob('tone', wav);
      edit('addSound', { type: 'file', mediaKey: 'tone', durationMs: long });
      edit('updateSound', { soundId: p.audioTracks[0].id, volume: 1, fadeInMs: 0, fadeOutMs: 0 });
    }
    saveProjects();
    refreshEditorUI();
  }, /** @type {[number, number, number, number]} */ ([...format, loud, ms]));
}

/** What is in a video file, read by Mediabunny. */
const inside = `async (blob) => {
  const ME = await loadMediaEngine();
  const input = new ME.Input({ source: new ME.BlobSource(blob), formats: ME.ALL_FORMATS });
  const [video, audio] = [await input.getPrimaryVideoTrack(), await input.getPrimaryAudioTrack()];
  const stats = await video.computePacketStats();
  return { type: blob.type, video: await video.getCodec(), audio: audio && await audio.getCodec(), fps: Math.round(stats.averagePacketRate), size: [await video.getDisplayWidth(), await video.getDisplayHeight()], seconds: Math.round(await input.computeDuration() * 10) / 10 };
}`;

test('an MP4 has H.264 pictures and AAC sound, at 30 and at 60 frames a second, also where the browser makes no AAC', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  await open(page);
  const made = await page.evaluate(async (look) => {
    const out = [];
    for (const fps of [30, 60]) out.push(await eval(look)(await renderProject(activeProject(), 360, true, { signal: new AbortController().signal, onProgress() {}, fps })));
    return [await canMakeMp4(), ...out];
  }, inside);
  const same = { type: 'video/mp4', video: 'avc', audio: 'aac', size: [360, 640], seconds: 1 };
  expect(made).toEqual([true, { ...same, fps: 30 }, { ...same, fps: 60 }]);
});

const texts = (page) => page.evaluate(() => activeProject().textLayers.map((tl) => ({ text: tl.text, posY: tl.posY, sizeSp: tl.sizeSp })));

test('one press makes a file for each shape, with the loudness of the networks, and says what it does and for how long', async ({ page, isMobile }) => {
  await open(page, { format: [1920, 1080] });
  const before = await page.evaluate(() => JSON.stringify(activeProject()));
  await page.locator('#btnExportOpen').click();
  for (const id of ['youtube', 'reel', 'tiktok']) await page.locator(`[data-place="${id}"]`).click();
  // A Reel and TikTok have the same shape: that is one file.
  await expect(page.locator('#btnRunExport')).toContainText('Export 2 files');
  await expect(page.locator('.export-looks figure')).toHaveCount(2);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.export-looks canvas')].map((c) => Math.round(c.width / c.height * 100)))).toEqual([178, 56]);
  await expect(page.locator('#exportOptions .fps-btn.active, #exportOptions .fmt-btn.active, #exportOptions .q-btn.active')).toHaveText(['1080p', 'MP4', '30 fps']);
  await page.locator('.q-btn[data-q="720p"]').click();
  await page.evaluate(() => { window.seen = []; new MutationObserver(() => seen.push(document.getElementById('exportStageLbl').textContent)).observe(document.getElementById('exportStageLbl'), { childList: true, characterData: true, subtree: true }); });
  const files = [];
  page.on('download', (d) => files.push(d));
  await page.locator('#btnRunExport').click();
  await expect(page.locator('#exportDone .list-row')).toHaveCount(2, { timeout: 60_000 });
  await expect.poll(() => files.map((d) => d.suggestedFilename())).toEqual(['NovaCut_My_film_16x9_720p.mp4', 'NovaCut_My_film_9x16_720p.mp4']);
  await expect(page.locator('#exportDone .list-row').nth(1)).toContainText('Reel, TikTok');
  // A tone of 997 Hz at 0.1 is 20 dB below full scale, which is about −20 LUFS on two channels.
  await expect(page.locator('#exportDone .facts')).toContainText(/-20\.[0-4] → -14\.0 LUFS/);
  const stages = await page.evaluate(() => window.seen);
  expect(stages.join('|')).toContain('1 of 2, \u206616:9\u2069 · Measuring');
  expect(stages.join('|')).toContain('2 of 2, \u20669:16\u2069 · Exporting');
  // The project is as it was.
  expect(await page.evaluate(() => JSON.stringify(activeProject()))).toBe(before);
  if (isMobile) return;
  const bytes = [...require('fs').readFileSync(await files[1].path())];
  const found = await page.evaluate(async ([data, look]) => {
    const blob = new Blob([new Uint8Array(data)], { type: 'video/mp4' });
    const buffer = await new OfflineAudioContext(2, 48000, 48000).decodeAudioData(await blob.arrayBuffer());
    const meter = new VoiceLoudness(buffer.sampleRate);
    meter.add(buffer.getChannelData(0), buffer.getChannelData(1));
    return { ...await eval(look)(blob), lufs: meter.value };
  }, /** @type {[number[], string]} */ ([bytes, inside])).catch((e) => ({ error: e.message }));
  // What the browser can read back of it. A browser without AAC can't decode the sound.
  if (!found.error) { expect(found).toMatchObject({ video: 'avc', audio: 'aac', size: [720, 1280] }); expect(Math.abs(found.lufs + 14)).toBeLessThan(0.6); }
});

test('the loudest mix is turned down and a quiet one up, nothing clips, and silence stays silent', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  await open(page);
  const made = await page.evaluate(async () => {
    const rate = 48000;
    const mix = (level, clicks = 0) => Float32Array.from({ length: rate * 3 }, (_, i) => (clicks && i % 9600 < 20 ? clicks : level) * Math.sin(i * 2 * Math.PI * 997 / rate));
    const master = (samples) => {
      const meter = new VoiceLoudness(rate);
      meter.add(samples, samples);
      const [left, right] = [samples.slice(), samples.slice()];
      const m = new SoundMaster(rate, -14 - meter.value);
      for (let i = 0; i < left.length; i += 24000) m.process(left.subarray(i, i + 24000), right.subarray(i, i + 24000));
      return [Math.round(meter.value), Math.round(m.heard.value * 10) / 10, Math.max(...left.slice(-48000)) <= 0.981];
    };
    const signal = new AbortController().signal;
    const known = await measureMix(activeProject(), { signal });
    edit('updateSound', { soundId: activeProject().audioTracks[0].id, volume: 0 });
    return [master(mix(0.9)), master(mix(0.02)), master(mix(0.05, 0.9)), Math.round(known.before), await measureMix(activeProject(), { signal })];
  });
  expect(made[0]).toEqual([-1, -14, true]);
  expect(made[1]).toEqual([-34, -14, true]);
  expect(made[2][2]).toBe(true); // clicks that are far over the rest are held
  expect(made.slice(3)).toEqual([-20, null]);
});

test('in another shape every title still fits, Hebrew with English and numbers too, and Undo brings back the old one', async ({ page }) => {
  await open(page, { lang: 'he', format: [1920, 1080] });
  await page.evaluate(() => {
    edit('addText', { text: 'איך לערוך סרטון ב-5 דקות עם NovaCut, בלי חשבון?', startMs: 0, durationMs: 1000, posX: 0.5, posY: 0.3, sizeSp: 40 });
    edit('addText', { text: 'קצר', startMs: 0, durationMs: 1000, posX: 0.5, posY: 0.6, sizeSp: 40 });
  });
  const wide = await texts(page);
  const fits = () => page.evaluate(() => { const p = activeProject(); return p.textLayers.every((tl) => { const b = textPlace(p, tl); return b.left >= 0 && b.right <= 1; }); });
  await page.evaluate(() => edit('setFormat', { format: '9:16' }));
  const tall = await texts(page);
  expect(tall[0].text.split('\n').length).toBeGreaterThan(1);
  expect(tall[0].text.replace(/\n/g, ' ')).toBe('איך לערוך סרטון ב-5 דקות עם NovaCut, בלי חשבון?');
  expect(tall[1]).toEqual(wide[1]);
  expect(await fits()).toBe(true);
  await page.evaluate(() => undo());
  expect(await texts(page)).toEqual(wide);
});

test('text that an app would cover is moved in the exported copy only, and nothing comes to lie over something else', async ({ page }) => {
  await open(page, { lang: 'he' });
  const r = await page.evaluate(() => {
    const p = activeProject();
    edit('addText', { text: 'כותרת גדולה באמצע', startMs: 0, durationMs: 1000, posX: 0.5, posY: 0.68, sizeSp: 30 });
    edit('addText', { text: 'למעלה מדי', startMs: 0, durationMs: 1000, posX: 0.5, posY: 0.04, sizeSp: 30 });
    edit('addCaptions', { captions: [{ startMs: 0, durationMs: 500, text: 'כתובית ראשונה, עם NovaCut' }, { startMs: 500, durationMs: 500, text: 'שנייה' }] });
    const was = JSON.stringify(p);
    const area = safeAreaFor(p, ['reel']);
    const shaped = projectInShape(p, '9:16', { places: ['reel'] });
    const places = shaped.textLayers.map((tl) => textPlace(shaped, tl));
    return {
      before: coveredTexts(p, area).length, after: coveredTexts(shaped, area).length, same: JSON.stringify(p) === was,
      captions: [...new Set(shaped.textLayers.filter((tl) => tl.caption).map((tl) => tl.posY))].length,
      overlap: togetherPairs(shaped).some(([a, b]) => overlap(textPlace(shaped, a), textPlace(shaped, b))), inside: places.every((b) => b.top >= 0 && b.bottom <= 1),
      wide: safeAreaFor({ outW: 1920, outH: 1080 })
    };
  });
  expect(r).toEqual({ before: 3, after: 0, same: true, captions: 1, overlap: false, inside: true, wide: null });
  // In the dialog it is said, when it is switched off.
  await page.locator('#btnExportOpen').click();
  await page.locator('[data-place="reel"]').click();
  await expect(page.locator('#exportClear')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#exportClear').click();
  await expect(page.locator('.export-looks figcaption')).toContainText('3 טקסטים מתחת לכפתורים');
});

test('a size can become a project of its own, and a Short that is too long is pointed out', async ({ page }) => {
  await open(page);
  await page.locator('#btnExportOpen').click();
  await page.locator('[data-place="youtube"]').click();
  await page.locator('[data-own-project="16:9"]').click();
  expect(await page.evaluate(() => [activeProject().name, activeProject().outW, state.projects[1].outW])).toEqual(['My film 16:9', 1920, 1080]);
  await page.evaluate(() => { edit('trimItem', { itemId: activeProject().clips[0].id, edge: 'end', durationMs: 200000 }); });
  await page.locator('#btnExportOpen').click();
  await page.locator('[data-place="short"]').click();
  await expect(page.locator('#exportOptions .notice')).toContainText('up to 3 minutes');
});

test('the text of a title is the same, letter by letter, in the preview and in the exported picture', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  await open(page, { lang: 'he' });
  const different = await page.evaluate(async () => {
    edit('addText', { text: 'שלום, NovaCut 96!\n(בדיקה) 5 דקות?', startMs: 0, durationMs: 1000, posX: 0.5, posY: 0.5, sizeSp: 34, stroke: 2, fx: 'shadow' });
    const p = activeProject();
    await loadTitleFonts(p);
    const preview = document.createElement('canvas');
    renderPreviewFrame({ canvas: preview, clean: true, scale: 2, timeMs: 500 });
    const blob = await renderProject(p, 720, true, { signal: new AbortController().signal, onProgress() {}, fps: 30 });
    const ME = await loadMediaEngine();
    const track = await new ME.Input({ source: new ME.BlobSource(blob), formats: ME.ALL_FORMATS }).getPrimaryVideoTrack();
    const { canvas } = await new ME.CanvasSink(track).getCanvas(0.5);
    const data = (c) => c.getContext('2d').getImageData(0, 0, 720, 1280).data;
    const [a, b] = [data(preview), data(canvas)];
    let far = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i + 1] - b[i + 1]) > 60) far++;
    return [canvas.width, canvas.height, far / (a.length / 4)];
  });
  expect(different.slice(0, 2)).toEqual([720, 1280]);
  expect(different[2]).toBeLessThan(0.002); // what the compression does to the edges of the letters
});
