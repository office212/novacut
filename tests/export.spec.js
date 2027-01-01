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
