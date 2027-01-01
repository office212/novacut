// @ts-check
// Cleaning a voice: what is measured, what is heard while it plays and what is in the export, and the way back.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

test.use({ serviceWorkers: 'block' });
const speech = fs.readFileSync(path.join(__dirname, 'speech/he.webm')).toString('base64');

/** A real Hebrew recording with hiss and a 50 Hz hum put over it, and its second half four times as quiet. */
async function open(page, { as = 'audio', lang = 'en' } = {}) {
  await page.addInitScript((code) => { localStorage.clear(); localStorage.setItem('novacut_lang', code); }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(async ([base64, kind]) => {
    const ctx = new OfflineAudioContext(2, 48000, 48000);
    const real = await ctx.decodeAudioData(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer);
    const buffer = new AudioBuffer({ length: real.length, sampleRate: 48000, numberOfChannels: 2 });
    let seed = 7;
    [0, 1].forEach((ch) => {
      const data = buffer.getChannelData(ch);
      data.set(real.getChannelData(Math.min(ch, real.numberOfChannels - 1)));
      for (let i = 0; i < data.length; i++) {
        seed = (seed * 16807) % 2147483647;
        const t = i / 48000;
        data[i] = data[i] * (i > data.length / 2 ? 0.25 : 1) + (seed / 2147483647 - 0.5) * 0.02 + [1, 2, 3].reduce((s, n) => s + 0.01 / n * Math.sin(2 * Math.PI * 50 * n * t), 0);
      }
    });
    let file = wavFile([buffer]);
    if (kind === 'video') { // a film of which only the sound matters here
      const ME = await loadMediaEngine();
      const output = new ME.Output({ format: new ME.WebMOutputFormat(), target: new ME.BufferTarget() });
      const track = new ME.AudioBufferSource({ codec: 'opus', bitrate: 192000 });
      output.addAudioTrack(track);
      await output.start();
      await track.add(buffer);
      await output.finalize();
      file = new Blob([output.target.buffer], { type: 'video/webm' });
    }
    registerMedia('talk', file);
    uploadedAudioBuffers.talk = buffer;
    const durationMs = Math.round(buffer.duration * 1000);
    const p = activeProject();
    p.textLayers = [];
    p.clips = [Object.assign(newMediaClip('scene', { name: 'Scene' }, { scenePreset: 'neonCity', durationMs, transitionIn: 'none' }, {}), { id: 'scene' })];
    p.audioTracks = [{ id: 'voice', type: 'file', voice: true, mediaKey: 'talk', name: 'Talk', startMs: 0, srcStartMs: 0, durationMs, sourceDurationMs: durationMs, volume: 1 }];
    if (kind === 'video') {
      p.clips = [Object.assign(newMediaClip('video', { name: 'Talk' }, { mediaKey: 'talk', durationMs, sourceDurationMs: durationMs, transitionIn: 'none' }, {}), { id: 'film' })];
      p.audioTracks = [];
    }
    clearUndo();
    refreshEditorUI();
    /** Loudness, and how far the noise is under the voice, in what would be exported. */
    window.measureExport = async () => {
      const wav = await renderSoundOnly(activeProject());
      const sound = await new OfflineAudioContext(2, 48000, 48000).decodeAudioData(await wav.arrayBuffer());
      const loud = new VoiceLoudness(48000);
      const survey = new VoiceSurvey(48000);
      loud.add(sound.getChannelData(0), sound.getChannelData(1));
      survey.add(sound.getChannelData(0), sound.getChannelData(1));
      const { speechDb, noiseDb, hum } = survey.facts;
      const peak = sound.getChannelData(0).reduce((m, x) => Math.max(m, Math.abs(x)), 0);
      return { loudness: loud.value, noise: noiseDb - speechDb, hum, peak, length: sound.length };
    };
  }, [speech, as]);
}

for (const as of ['audio', 'video']) {
  test(`a real recording as ${as}: the noise and the hum go, the loudness is met, and undo brings it back`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'the same arithmetic on a phone');
    test.setTimeout(60_000);
    await open(page, { as });
    const before = await page.evaluate(() => window.measureExport());
    expect(before.hum).toBe(50);
    const measured = await page.evaluate(async () => {
      const api = /** @type {any} */ (window).novacut;
      const found = await api.measureVoice({ mediaKey: 'talk', target: -16 });
      return { found, done: api.run('cleanVoice', found.settings) };
    });
    expect(measured.found).toMatchObject({ ok: true, settings: { hum: 50, level: true, target: -16 } });
    expect(measured.done).toMatchObject({ ok: true, changed: true });
    const after = await page.evaluate(() => window.measureExport());
    console.log(as, JSON.stringify({ before, after, said: [measured.found.before, measured.found.after] }));
    expect(after.noise).toBeLessThan(before.noise - 12);
    expect(after.hum).toBe(0);
    expect(Math.abs(after.loudness + 16)).toBeLessThan(1);
    expect(Math.abs(measured.found.before.loudness - before.loudness)).toBeLessThan(0.3);
    expect(after.peak).toBeLessThan(0.9);
    expect(after.length).toBe(before.length);
    await page.evaluate(() => undo());
    const back = await page.evaluate(() => window.measureExport());
    expect(Math.abs(back.loudness - before.loudness)).toBeLessThan(0.05);
  });
}

test('the two halves of a cut recording sound as one, and words stay where they are', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same arithmetic on a phone');
  test.setTimeout(60_000);
  await open(page);
  const late = await page.evaluate(async () => {
    const { settings } = await measureVoice(activeProject(), 'talk', { noise: 0 });
    edit('cleanVoice', { mediaKey: 'talk', ...settings });
    const sound = async () => (await new OfflineAudioContext(2, 48000, 48000).decodeAudioData(await (await renderSoundOnly(activeProject())).arrayBuffer())).getChannelData(0);
    const clean = await sound();
    undo();
    const plain = await sound();
    // By how many samples the clean one is shifted against the other: the best match.
    let best = 0;
    let most = -Infinity;
    for (let shift = -1200; shift <= 1200; shift += 4) {
      let sum = 0;
      for (let i = 60000; i < 250000; i += 7) sum += clean[i + shift] * plain[i];
      if (sum > most) { most = sum; best = shift; }
    }
    return best;
  });
  expect(Math.abs(late)).toBeLessThan(25); // half a millisecond
});

test('before and after are compared in the dialog while it plays, and nothing changes until it is used', async ({ page, isMobile }) => {
  await open(page, { lang: 'he' });
  if (isMobile) await page.locator('#dockBtnAudio').click(); else await page.locator('[data-shelf="audio"]').click();
  await page.locator('#btnCleanVoice').click();
  await page.locator('#btnVoiceMeasure').click();
  await expect(page.locator('.voice-table')).toContainText('LUFS');
  await expect(page.locator('#modalBody')).toContainText('50');
  await page.locator('#voiceCompare [data-value="after"]').click();
  await expect.poll(() => page.evaluate(() => [state.playing, [...activeAudioSources.values()].some((s) => !!s.link.cleaner)])).toEqual([true, true]);
  await page.locator('#voiceCompare [data-value="before"]').click();
  await expect.poll(() => page.evaluate(() => [state.playing, [...activeAudioSources.values()].some((s) => !!s.link.cleaner)])).toEqual([true, false]);
  expect(await page.evaluate(() => [state.undoStack.length, Object.keys(activeProject().voices || {}).length])).toEqual([0, 0]);
  await page.locator('#btnVoiceUse').click();
  expect(await page.evaluate(() => [state.playing, voiceTrial, Object.keys(activeProject().voices), state.undoStack.length])).toEqual([false, null, ['talk'], 1]);
  await page.locator('#btnCleanVoice').click();
  await page.locator('#btnVoiceOff').click();
  expect(await page.evaluate(() => Object.keys(activeProject().voices))).toEqual([]);
});

test('settings from a file are checked', async ({ page }) => {
  await page.goto('/app/');
  const kept = await page.evaluate(() => {
    const good = { noise: 0.5, hum: 50, level: true, target: -14, gainDb: 3, speechDb: -20, profile: new Array(VOICE_BANDS).fill(-90) };
    return Object.keys(cleanVoices({ good, bad: { ...good, gainDb: '9' }, short: { ...good, profile: [1] }, '../x': good }));
  });
  expect(kept).toEqual(['good']);
});
