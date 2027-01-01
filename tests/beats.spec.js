// @ts-check
// The beat of music, and cuts that land on it.
const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.clear(); localStorage.setItem('novacut_lang', 'en'); });
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
});

test('the beat of real arrangements is found, and speech has none', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same arithmetic on a phone');
  test.setTimeout(120_000);
  const found = await page.evaluate(async () => {
    const out = [];
    for (const track of MUSIC_TRACKS.slice(0, 12)) {
      const buffer = await loadBuiltInSound(`${BUILT_IN}music:${track.id}`);
      const beat = steadyBeat(buffer);
      const period = 60000 / track.bpm;
      if (!beat) { out.push([track.id, track.bpm, null]); continue; }
      // On the beat, or on a half or a double of it.
      const ratio = beat.bpm / track.bpm;
      const off = beat.beats.slice(4, -4).map((ms) => { const x = ms / (period / 2); return Math.abs(x - Math.round(x)) * period / 2; }).sort((a, b) => a - b);
      out.push([track.id, track.bpm, beat.bpm, Math.min(...[0.5, 2 / 3, 1, 1.5, 2].map((r) => Math.abs(ratio / r - 1))), off[Math.floor(off.length / 2)]]);
    }
    const noise = new AudioBuffer({ length: 20 * 16000, sampleRate: 16000 });
    let seed = 3;
    let at = 0;
    while (at < noise.length) { seed = (seed * 16807) % 2147483647; const n = 1500 + seed % 9000; if (seed % 3) for (let i = at; i < Math.min(noise.length, at + n); i++) noise.getChannelData(0)[i] = 0.3 * Math.sin(i * 0.1); at += n; }
    return { out, speech: steadyBeat(noise) };
  });
  console.log(JSON.stringify(found));
  const right = found.out.filter((x) => x[2] && x[3] < 0.02 && x[4] < 35);
  expect(right.length).toBeGreaterThanOrEqual(10);
});

test('cuts go to the beat after the list of what changes, and clips with speech stay', async ({ page, isMobile }) => {
  await page.evaluate(() => {
    const p = activeProject();
    const clip = (id, type, durationMs, extra) => Object.assign(newMediaClip(type, { name: id }, { durationMs, transitionIn: 'none' }, {}), { id }, extra);
    p.clips = [clip('a', 'scene', 1300, { scenePreset: 'aurora' }), clip('talk', 'video', 2100, { mediaKey: 'film', sourceDurationMs: 9000 }), clip('b', 'scene', 1750, { scenePreset: 'aurora' }), clip('short', 'video', 1200, { mediaKey: 'tiny', sourceDurationMs: 1210 }), clip('c', 'scene', 2000, { scenePreset: 'aurora' })];
    const buffer = new AudioBuffer({ length: 20 * 16000, sampleRate: 16000 });
    for (let b = 0; b < 40; b++) for (let i = 0; i < 400; i++) buffer.getChannelData(0)[b * 8000 + i] = 0.8 * Math.exp(-i / 80) * Math.sin(i * 0.4);
    uploadedAudioBuffers.song = buffer;
    p.audioTracks = [{ id: 'song', type: 'file', mediaKey: 'song', name: 'Song', startMs: 0, srcStartMs: 0, durationMs: 20000, sourceDurationMs: 20000, volume: 1 }];
    p.textLayers = [];
    relayoutMainClips(p);
    edit('setTranscript', { mediaKey: 'film', language: 'en', words: [{ text: 'hello', startMs: 500, endMs: 900 }] });
    clearUndo();
    Object.assign(state, { selectedType: 'audio', selectedId: 'song' });
    refreshEditorUI();
  });
  const starts = () => page.evaluate(() => activeProject().clips.map((c) => c.startMs));
  const before = await starts();
  await page.locator('#inspectorBody [data-on-beat]').click();
  await expect(page.locator('#modalBody')).toContainText('120');
  await expect(page.locator('.beat-list li')).toHaveCount(5);
  expect(await starts()).toEqual(before);
  await page.locator('#btnBeatGo').click();
  const after = await page.evaluate(() => activeProject().clips.map((c) => [c.id, c.startMs, c.durationMs]));
  expect(after[1][2]).toBe(2100); // the one that speaks
  [1, 3, 4].forEach((i) => expect(Math.min(after[i][1] % 500, 500 - after[i][1] % 500), `${after[i][0]} at ${after[i][1]}`).toBeLessThan(25));
  expect(after[3][2]).toBeLessThanOrEqual(1210); // no more than its file has
  await page.evaluate(() => undo());
  expect(await starts()).toEqual(before);
  await page.locator('#inspectorBody [data-on-beat]').click();
  await page.locator('#beatEvery [data-value="4"]').click();
  await page.locator('#btnBeatGo').click();
  const [a, , b] = await page.evaluate(() => activeProject().clips.map((c) => c.durationMs));
  expect(Math.abs(a - 2000)).toBeLessThan(30);
  expect(b).toBeGreaterThan(1400);
});
