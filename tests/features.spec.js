// @ts-check
// Tests for the tools added after 96.2.3: keyframes, fit, looks, transitions, titles, subtitles,
// fades, ducking, beats, voice-over, the sound library, Magic Edit and the extra exports.
const { test, expect } = require('@playwright/test');

async function open(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { if (!sessionStorage.started) { localStorage.clear(); localStorage.setItem('novacut_lang', 'en'); sessionStorage.started = '1'; } });
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  return errors;
}

/** A PNG of one color, made in the page. */
const colorPng = (page, color, w, h) => page.evaluate(async ([color, w, h]) => {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
  return Array.from(new Uint8Array(await blob.arrayBuffer()));
}, [color, w, h]);

async function importImages(page, colors, w = 320, h = 180) {
  const files = [];
  for (const [i, color] of colors.entries()) {
    files.push({ name: `photo${i}.png`, mimeType: 'image/png', buffer: Buffer.from(await colorPng(page, color, w, h)) });
  }
  await page.locator('#fileInputMedia').setInputFiles(files);
  await expect.poll(() => page.evaluate(() => activeProject().clips.filter((c) => c.type === 'image').length)).toBe(colors.length);
}

/** Leaves only the imported pictures in the project, without transitions. */
const onlyImages = (page) => page.evaluate(async () => {
  const p = activeProject();
  p.clips = p.clips.filter((c) => c.type === 'image');
  p.clips.forEach((c) => { c.transitionIn = 'none'; });
  Object.assign(p, { textLayers: [], shapes: [], audioTracks: [], markers: [] });
  relayoutMainClips(p);
  state.selectedType = 'clip';
  state.selectedId = p.clips[0].id;
  await loadProjectMedia(p);
  refreshEditorUI();
});

/** The color of the picture at a place (0 to 1) and a time. */
const pixel = (page, x, y, timeMs) => page.evaluate(([x, y, timeMs]) => {
  const cv = document.createElement('canvas');
  renderPreviewFrame({ canvas: cv, clean: true, scale: 1, timeMs });
  return Array.from(cv.getContext('2d').getImageData(Math.floor(cv.width * x), Math.floor(cv.height * y), 1, 1).data.slice(0, 3));
}, [x, y, timeMs]);

/** A WAV file with a short click every `everyMs`. */
function clickTrack(seconds, everyMs) {
  const sr = 22050;
  const samples = sr * seconds;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const sinceClick = (i / sr * 1000) % everyMs;
    const level = sinceClick < 60 ? 14000 * (1 - sinceClick / 60) : 300; // a drum hit over a quiet hum
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 180 * i) / sr) * level), 44 + i * 2);
  }
  return buf;
}

test('keyframes move a clip between two moments, and a split keeps the movement on both sides', async ({ page }) => {
  await open(page);
  const result = await page.evaluate(() => {
    const p = activeProject();
    const c = p.clips[0];
    state.selectedType = 'clip';
    state.selectedId = c.id;
    state.activeClipTab = 'transform';
    state.timeMs = c.startMs;
    refreshEditorUI();
    document.querySelector('#inspectorBody [data-key]').click();     // a keyframe at the start
    state.timeMs = c.startMs + 2000;
    refreshEditorUI();
    const zoom = document.querySelector('#inspectorBody input[type="range"]');
    zoom.value = '200';
    zoom.dispatchEvent(new Event('input'));                           // changing a value adds the second one
    zoom.dispatchEvent(new Event('change'));
    const at = (ms) => Math.round(clipPose(activeProject().clips[0], ms).scale * 100) / 100;
    const before = [at(0), at(1000), at(2000), at(3000), activeProject().clips[0].keyframes.length];
    state.timeMs = c.startMs + 1000;
    splitSelectedClip();
    const [first, second] = activeProject().clips;
    return { before, first: [clipPose(first, 0).scale, clipPose(first, 1000).scale], second: [clipPose(second, 0).scale, clipPose(second, 1000).scale] };
  });
  expect(result.before).toEqual([1, 1.5, 2, 2, 2]);
  expect(result.first).toEqual([1, 1.5]);
  expect(result.second).toEqual([1.5, 2]);
  // One Undo takes the split back, with the keyframes as they were.
  await page.locator('#btnUndo').click();
  expect(await page.evaluate(() => activeProject().clips[0].keyframes.map((k) => [k.t, k.scale]))).toEqual([[0, 1], [2000, 2]]);
});

test('a wide picture can fill the frame, sit on a blurred copy of itself, or be shown whole', async ({ page }) => {
  await open(page);
  await importImages(page, ['#FF0000']);
  await onlyImages(page);
  const top = async (fit) => {
    await page.evaluate((f) => { activeProject().clips[0].fit = f; }, fit);
    return [await pixel(page, 0.5, 0.05, 100), await pixel(page, 0.5, 0.5, 100)];
  };
  const [fillTop, fillMid] = await top('fill');
  expect(fillTop[0]).toBeGreaterThan(240);
  expect(fillMid[0]).toBeGreaterThan(240);
  const [fitTop, fitMid] = await top('fit');
  expect(fitTop[0]).toBeLessThan(20);          // the project's background
  expect(fitMid[0]).toBeGreaterThan(240);
  const [blurTop, blurMid] = await top('blur');
  expect(blurTop[0]).toBeGreaterThan(100);     // the darker copy
  expect(blurTop[0]).toBeLessThan(200);
  expect(blurMid[0]).toBeGreaterThan(240);
});

test('the blurred copy fills the frame wherever the picture goes, and is the same in the preview and in an export', async ({ page }) => {
  await open(page);
  await importImages(page, ['#FF0000']);
  await onlyImages(page);
  const result = await page.evaluate(() => {
    // A picture with an edge in it, so a blur of another size would be seen.
    const cv = Object.assign(document.createElement('canvas'), { width: 1600, height: 900 });
    const c2 = cv.getContext('2d');
    ['#FF0000', '#00FF00', '#0000FF', '#FFFFFF', '#FF00FF'].forEach((color, i) => { c2.fillStyle = color; c2.fillRect(i * 320, 0, 320, 900); });
    const clip = activeProject().clips[0];
    exportPictures = new Map([[clip.id, cv]]);
    Object.assign(clip, { type: 'video', mediaKey: clip.imgKey, fit: 'blur', brightness: 0.1, filter: 'warm' });
    const draw = (scale) => {
      const canvas = document.createElement('canvas');
      renderPreviewFrame({ canvas, clean: true, scale, timeMs: 1000 });
      const small = Object.assign(document.createElement('canvas'), { width: 90, height: 160 });
      const ctx = small.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, 0, 0, 90, 160);
      return ctx.getImageData(0, 0, 90, 160).data;
    };
    const row = (i) => Math.floor(i / 4 / 90);
    const most = (a, b) => a.reduce((worst, v, i) => (row(i) > 48 && row(i) < 112 ? worst : Math.max(worst, Math.abs(v - b[i]))), 0); // the sharp picture is between these rows
    const darkest = (d) => { let low = 999; for (let i = 0; i < d.length; i += 4) low = Math.min(low, d[i] + d[i + 1] + d[i + 2]); return low; };
    const out = [{}, { scale: 0.5 }, { posX: 0.8, posY: -0.9 }, { rotation: 45, scale: 0.7 }].map((pose) => {
      Object.assign(clip, { scale: 1, posX: 0, posY: 0, rotation: 0 }, pose);
      const preview = draw(1);
      return { apart: pose.posX || pose.rotation ? 0 : most(preview, draw(3)), darkest: darkest(preview) };
    });
    exportPictures = null;
    return out;
  });
  result.forEach((x) => {
    expect(x.apart).toBeLessThanOrEqual(3);
    expect(x.darkest).toBeGreaterThan(60);
  });
});

test('one choice changes how every clip fits in the frame', async ({ page }) => {
  await open(page);
  await importImages(page, ['#FF0000', '#00FF00']);
  await onlyImages(page);
  await page.evaluate(() => clearUndo());
  await page.locator('#btnRatioTop').click();
  await page.locator('#fitAll [data-value="blur"]').click();
  expect((await page.evaluate(() => JSON.parse(JSON.stringify(activeProject())))).clips.map((c) => c.fit)).toEqual(['blur', 'blur']);
  await expect(page.locator('#fitAll [data-value="blur"]')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => undo());
  expect((await page.evaluate(() => JSON.parse(JSON.stringify(activeProject())))).clips.some((c) => c.fit === 'blur')).toBe(false);
});

test('every look and every transition draws, and a dip goes through black', async ({ page }) => {
  const errors = await open(page);
  await importImages(page, ['#FFAA66', '#0000FF']);
  await onlyImages(page);
  const cut = await page.evaluate(() => activeProject().clips[1].startMs);
  const names = await page.evaluate(() => ({ looks: LOOK_IDS, transitions: TRANSITIONS }));
  expect(names.looks.length).toBe(15);
  expect(names.transitions.length).toBe(12);
  for (const tr of names.transitions) {
    await page.evaluate((t) => { Object.assign(activeProject().clips[1], { transitionIn: t, transitionMs: 600 }); }, tr);
    const [r, , b] = await pixel(page, 0.5, 0.5, cut + 599);
    expect(b, `${tr} ends on the new clip`).toBeGreaterThan(200);
    expect(r, `${tr} ends on the new clip`).toBeLessThan(60);
  }
  await page.evaluate(() => { activeProject().clips[1].transitionIn = 'dip'; });
  expect((await pixel(page, 0.5, 0.5, cut + 300)).every((v) => v < 12)).toBe(true);
  expect((await pixel(page, 0.5, 0.5, cut + 60))[0]).toBeGreaterThan(150);   // still the old clip, getting darker
  for (const look of names.looks) {
    await page.evaluate((l) => { Object.assign(activeProject().clips[0], { filter: l, grain: 0.5, vignette: 0.5, blur: 2, hue: 30 }); }, look);
    const mid = await pixel(page, 0.5, 0.5, 100);
    expect(mid.some((v) => v > 20), `${look} shows a picture`).toBe(true);
  }
  // The pickers show one tile for each, and picking one applies it.
  await page.evaluate(() => { state.activeClipTab = 'filter'; refreshEditorUI(); });
  await expect(page.locator('#inspectorBody .tile[data-look]')).toHaveCount(15);
  await page.locator('#inspectorBody .tile[data-look="noir"]').click();
  expect(await page.evaluate(() => activeProject().clips[0].filter)).toBe('noir');
  await page.evaluate(() => { state.activeClipTab = 'transition'; state.selectedId = activeProject().clips[1].id; refreshEditorUI(); });
  await page.locator('#inspectorBody .tile[data-transition="iris"]').click();
  expect(await page.evaluate(() => activeProject().clips[1].transitionIn)).toBe('iris');
  expect(errors).toEqual([]);
});

test('titles take several lines, an outline and an exit, and karaoke lights the words one by one', async ({ page }) => {
  await open(page);
  await importImages(page, ['#000000']);
  await onlyImages(page);
  const result = await page.evaluate(() => {
    const p = activeProject();
    p.clips[0].durationMs = 4000;
    const tl = { id: 't', text: 'ONE TWO\nTHREE FOUR', startMs: 0, durationMs: 4000, posX: 0.5, posY: 0.5, sizeSp: 40, color: '#FF0000', bgColor: 'transparent', font: 'sans', animIn: 'karaoke', animOut: 'none' };
    p.textLayers = [tl];
    const cv = document.createElement('canvas');
    const count = (timeMs) => {
      renderPreviewFrame({ canvas: cv, clean: true, scale: 1, timeMs });
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      const half = cv.height / 2;
      const out = { red: [0, 0], white: [0, 0] };
      for (let i = 0; i < d.length; i += 4) {
        const line = Math.floor(i / 4 / cv.width) < half ? 0 : 1;
        if (d[i] > 200 && d[i + 1] < 60) out.red[line]++;
        else if (d[i] > 200 && d[i + 1] > 200) out.white[line]++;
      }
      return out;
    };
    const start = count(10);     // only the first word is lit
    const middle = count(1700);  // the first line is lit
    const end = count(3900);
    tl.animIn = 'none';
    tl.animOut = 'fade';
    tl.bgColor = '#00FF00';
    renderPreviewFrame({ canvas: cv, clean: true, scale: 1, timeMs: 3800 });
    const fading = cv.getContext('2d').getImageData(cv.width / 2, cv.height / 2, 1, 1).data[1];
    tl.animOut = 'none';
    renderPreviewFrame({ canvas: cv, clean: true, scale: 1, timeMs: 3800 });
    const solid = cv.getContext('2d').getImageData(cv.width / 2, cv.height / 2, 1, 1).data[1];
    return { start, middle, end, fading, solid };
  });
  expect(result.start.red[0]).toBeGreaterThan(50);
  expect(result.start.white[0]).toBeGreaterThan(50);
  expect(result.start.red[1]).toBe(0);
  expect(result.middle.red[0]).toBeGreaterThan(result.start.red[0]);
  expect(result.middle.white[0]).toBe(0);
  expect(result.middle.red[1]).toBe(0);
  expect(result.end.white[1]).toBe(0);
  expect(result.end.red[1]).toBeGreaterThan(50);
  expect(result.solid).toBeGreaterThan(240);
  expect(result.fading).toBeLessThan(result.solid - 60);
  expect(result.fading).toBeGreaterThan(30);
});

test('subtitle files come in as titles and go out as SRT', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { activeProject().textLayers = []; state.activeShelf = 'text'; renderShelf(); });
  const srt = '1\n00:00:01,000 --> 00:00:02,500\nHello <i>there</i>\n\n2\n00:00:03,000 --> 00:00:04,000\nTwo\nlines\n\nnot a caption\n';
  await page.locator('#fileInputCaptions').setInputFiles({ name: 'talk.srt', mimeType: 'application/x-subrip', buffer: Buffer.from(srt) });
  await expect.poll(() => page.evaluate(() => activeProject().textLayers.length)).toBe(2);
  expect(await page.evaluate(() => activeProject().textLayers.map((t) => [t.startMs, t.durationMs, t.text]))).toEqual([[1000, 1500, 'Hello there'], [3000, 1000, 'Two\nlines']]);
  expect(await page.evaluate(() => buildSrt(activeProject()))).toBe('1\n00:00:01,000 --> 00:00:02,500\nHello there\n\n2\n00:00:03,000 --> 00:00:04,000\nTwo\nlines\n');
  expect(await page.evaluate(() => parseCaptions('WEBVTT\n\n00:01.000 --> 00:02.000 align:center\nVtt cue\n').captions.map((c) => [c.startMs, c.endMs, c.text]))).toEqual([[1000, 2000, 'Vtt cue']]);
  // The export dialog saves the same file.
  await page.locator('#btnExportOpen').click();
  const download = page.waitForEvent('download');
  await page.locator('#btnRunSrtExport').click();
  expect((await download).suggestedFilename()).toMatch(/\.srt$/);
  // One Undo removes the whole import.
  await page.locator('#btnModalClose').click();
  await page.locator('#btnUndo').click();
  expect(await page.evaluate(() => activeProject().textLayers.length)).toBe(0);
});

test('fades and ducking sound the same in playback and in the exported soundtrack', async ({ page }) => {
  await open(page);
  const result = await page.evaluate(async () => {
    const tone = new AudioBuffer({ length: 48000 * 4, numberOfChannels: 1, sampleRate: 48000 });
    tone.getChannelData(0).forEach((_, i, d) => { d[i] = 0.5 * Math.sin(2 * Math.PI * 600 * i / 48000); });
    uploadedAudioBuffers.tone = tone;
    const p = activeProject();
    const a = { id: 'a', type: 'file', mediaKey: 'tone', startMs: 0, durationMs: 4000, volume: 1, fadeInMs: 1000, fadeOutMs: 1000, duck: true };
    p.audioTracks = [a];
    // A video that is heard from 1.5 s to 2.5 s; its own sound is left out of the mix here.
    p.clips = [{ ...p.clips[0], durationMs: 1500 }, { ...p.clips[0], id: 'v', type: 'video', mediaKey: 'none', startMs: 1500, durationMs: 1000, volume: 1, muted: false },
      { ...p.clips[0], id: 'z', startMs: 2500, durationMs: 1500 }];
    const gains = [0, 500, 1000, 1500 - 175, 2000, 3000, 3500, 3999].map((ms) => Math.round(audioGainAt(p, a, ms) * 1000) / 1000);
    // A recorded voice counts as speech too, but doesn't lower itself.
    p.clips[1].muted = true;
    const voice = { id: 'n', type: 'file', voice: true, mediaKey: 'none', startMs: 1500, durationMs: 1000, volume: 1, duck: true };
    p.audioTracks = [a, voice];
    const underVoice = [2000, 3000].map((ms) => audioGainAt(p, a, ms)).concat(audioGainAt(p, voice, 2000));
    p.clips[1].muted = false;
    p.audioTracks = [a];
    const d = (await mixSound(p, 0, 4000, async () => null)).getChannelData(0);
    const loudest = (from, to) => d.slice(from * 48, to * 48).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    return { gains, underVoice, heard: [loudest(0, 50), loudest(480, 520), loudest(1050, 1100), loudest(1900, 2100), loudest(2900, 3000), loudest(3480, 3520), loudest(3950, 4000)] };
  });
  expect(result.gains).toEqual([0, 0.5, 1, 0.625, 0.25, 1, 0.5, 0.001]);
  expect(result.underVoice).toEqual([0.25, 1, 1]);
  expect(result.heard[0]).toBeLessThan(0.03);
  expect(result.heard[1]).toBeCloseTo(0.25, 1);
  expect(result.heard[2]).toBeCloseTo(0.5, 1);
  expect(result.heard[3]).toBeCloseTo(0.125, 1);   // ducked to a quarter
  expect(result.heard[4]).toBeCloseTo(0.5, 1);
  expect(result.heard[5]).toBeCloseTo(0.25, 1);
  expect(result.heard[6]).toBeLessThan(0.03);
  // The sliders set the fades.
  await page.evaluate(() => { state.selectedType = 'audio'; state.selectedId = 'a'; refreshEditorUI(); });
  await expect(page.locator('#inspectorBody input[type="range"]')).toHaveCount(4);
  await page.locator('#inspectorBody [data-duck]').click();
  expect(await page.evaluate(() => activeProject().audioTracks[0].duck)).toBe(false);
});

test('the beats of a song become markers, and the whole soundtrack can be saved as a WAV file', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { const p = activeProject(); p.audioTracks = []; p.markers = []; state.timeMs = 0; });
  await page.locator('#fileInputMedia').setInputFiles({ name: 'drums.wav', mimeType: 'audio/wav', buffer: clickTrack(4, 500) });
  await expect.poll(() => page.evaluate(() => activeProject().audioTracks.length)).toBe(1);
  await page.evaluate(() => { state.selectedType = 'audio'; state.selectedId = activeProject().audioTracks[0].id; refreshEditorUI(); });
  await page.locator('#inspectorBody [data-beats]').click();
  const markers = await page.evaluate(() => activeProject().markers);
  expect(markers.length).toBeGreaterThanOrEqual(7);
  expect(markers.length).toBeLessThanOrEqual(8);
  markers.forEach((ms) => expect(Math.min(ms % 500, 500 - (ms % 500)), `a marker at ${ms} ms`).toBeLessThan(40));
  // A second press adds nothing.
  await page.locator('#inspectorBody [data-beats]').click();
  expect(await page.evaluate(() => activeProject().markers.length)).toBe(markers.length);

  const wav = await page.evaluate(async () => {
    const p = activeProject();
    p.clips = [{ ...p.clips[0], durationMs: 2000 }];
    Object.assign(p, { textLayers: [], shapes: [] });
    p.audioTracks[0].durationMs = 2000;
    const blob = await renderSoundOnly(p);
    const bytes = new DataView(await blob.arrayBuffer());
    let loudest = 0;
    for (let at = 44; at < bytes.byteLength; at += 2) loudest = Math.max(loudest, Math.abs(bytes.getInt16(at, true)));
    return { type: blob.type, head: String.fromCharCode(...new Uint8Array(bytes.buffer, 0, 4)), rate: bytes.getUint32(24, true), size: blob.size, loudest };
  });
  expect(wav).toMatchObject({ type: 'audio/wav', head: 'RIFF', rate: 48000, size: 44 + 2 * 48000 * 4 });
  expect(wav.loudest).toBeGreaterThan(8000);
});

test('a voice-over is recorded while the project plays and lands where the recording began', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    // A microphone that hums, so the test needs no real one.
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const out = ctx.createMediaStreamDestination();
      osc.connect(out);
      osc.start();
      return out.stream;
    };
    activeProject().audioTracks = [];
    state.timeMs = 1000;
    state.activeShelf = 'audio';
    renderShelf();
  });
  await page.locator('#btnVoiceOver').click();
  await expect(page.locator('#btnVoiceOver.recording')).toBeVisible();
  expect(await page.evaluate(() => state.playing)).toBe(true);
  await page.waitForTimeout(900);
  await page.locator('#btnVoiceOver').click();
  await expect.poll(() => page.evaluate(() => activeProject().audioTracks.length)).toBe(1);
  const track = await page.evaluate(() => activeProject().audioTracks[0]);
  expect(track).toMatchObject({ type: 'file', voice: true, startMs: 1000, name: 'Voice-over' });
  expect(track.durationMs).toBeGreaterThan(500);
  // A slow machine takes a while to notice the second press; it must still stop well before the project's end.
  expect(track.durationMs).toBeLessThan(6000);
  await expect(page.locator('#btnVoiceOver.recording')).toHaveCount(0);
  expect(await page.evaluate(() => state.playing)).toBe(false);
});

/** Opens Magic Edit from the media shelf. */
async function openMagic(page) {
  await page.evaluate(() => { state.activeShelf = 'media'; renderShelf(); });
  await page.locator('#btnMagicEdit').click();
  await expect(page.locator('.magic-card')).toHaveCount(8);
}

test('Magic Edit cuts the imported pictures on the beat of its track, and one Undo brings the project back', async ({ page }) => {
  const errors = await open(page);
  await importImages(page, ['#FF0000', '#00FF00', '#0000FF']);
  await page.evaluate(() => { Object.assign(activeProject(), { textLayers: [], audioTracks: [] }); saveProjects(); });
  const before = await page.evaluate(() => JSON.stringify(activeProject()));
  await openMagic(page);
  await page.locator('.magic-card[data-magic="energetic"]').click();
  await expect(page.locator('#modalBackdrop')).toBeHidden();
  const { p, beat } = await page.evaluate(() => ({ p: activeProject(), beat: musicBeatMs('dance') }));
  expect(p.clips.map((c) => c.type)).toEqual(['image', 'image', 'image']);
  // Two beats, two beats, four beats: every cut is on a beat of the track.
  expect(p.clips.map((c) => c.startMs)).toEqual([0, Math.round(2 * beat), Math.round(4 * beat)]);
  expect(p.clips.map((c) => c.durationMs).reduce((a, b) => a + b)).toBe(Math.round(8 * beat));
  expect(p.clips.map((c) => c.transitionIn)).toEqual(['none', 'zoom', 'push']);
  expect(p.clips.every((c) => c.filter === 'vivid' && c.keyframes.length === 2)).toBe(true);
  expect(p.markers).toEqual([Math.round(2 * beat), Math.round(4 * beat)]);
  const music = p.audioTracks.filter((a) => a.type === 'music');
  expect(music).toHaveLength(1);
  expect(music[0]).toMatchObject({ genre: 'dance', name: 'Dance Pop', startMs: 0, durationMs: Math.round(8 * beat), duck: true });
  // A whoosh leads into each of the two moving transitions, and the project name is the title.
  expect(p.audioTracks.filter((a) => a.type === 'sfx').map((a) => a.sfx)).toEqual(['whoosh', 'whoosh']);
  expect(p.textLayers).toHaveLength(1);
  expect(p.textLayers[0]).toMatchObject({ text: p.name, animIn: 'pop', font: 'display' });
  // The cut draws: red, then green, then blue.
  expect((await pixel(page, 0.5, 0.9, 500))[0]).toBeGreaterThan(150);
  expect((await pixel(page, 0.5, 0.9, 1700))[1]).toBeGreaterThan(150);
  expect((await pixel(page, 0.5, 0.9, 3500))[2]).toBeGreaterThan(150);
  await page.locator('#btnUndo').click();
  expect(await page.evaluate(() => JSON.stringify(activeProject()))).toBe(before);
  expect(errors).toEqual([]);
});

test('Magic Edit fills the length that was asked for, and another take changes the cut without piling up', async ({ page }) => {
  const errors = await open(page);
  await importImages(page, ['#FF0000', '#00FF00', '#0000FF']);
  await page.evaluate(() => { Object.assign(activeProject(), { textLayers: [], audioTracks: [] }); });
  await openMagic(page);
  await page.locator('[data-magic-len="15"]').click();
  await page.locator('[data-magic-opt="sfx"]').click();
  await expect(page.locator('[data-magic-opt="sfx"]')).not.toHaveClass(/active/);
  await page.locator('.magic-card[data-magic="travel"]').click();
  await expect(page.locator('#modalBackdrop')).toBeHidden();
  const first = await page.evaluate(() => ({ p: activeProject(), beat: musicBeatMs('sunset') }));
  const total = first.p.clips.reduce((sum, c) => sum + c.durationMs, 0);
  // 15 seconds, to the nearest whole bar of the track.
  expect(Math.abs(total - 15000)).toBeLessThan(2 * first.beat);
  expect(Math.abs(total / (4 * first.beat) - Math.round(total / (4 * first.beat)))).toBeLessThan(0.01);
  expect(first.p.clips.every((c) => c.filter === 'golden')).toBe(true);
  expect(first.p.audioTracks.filter((a) => a.type === 'sfx')).toHaveLength(0);
  expect(first.p.audioTracks.filter((a) => a.type === 'music').map((a) => a.genre)).toEqual(['sunset']);

  // The dialog now offers another take of the same style, with the same choices.
  await openMagic(page);
  await expect(page.locator('[data-magic-len="15"]')).toHaveClass(/active/);
  await page.locator('#btnMagicAgain').click();
  await expect(page.locator('#modalBackdrop')).toBeHidden();
  const second = await page.evaluate(() => activeProject());
  expect(second.clips).toHaveLength(3);
  expect(second.clips.map((c) => c.transitionIn)).not.toEqual(first.p.clips.map((c) => c.transitionIn));
  expect(second.audioTracks.filter((a) => a.type === 'music')).toHaveLength(1);
  expect(second.textLayers).toHaveLength(1);
  expect(errors).toEqual([]);
});

/** Records a video in the page that shows nothing for `stillMs` and then moving colors for `aliveMs`. */
const recordStillThenAlive = (page, stillMs, aliveMs) => page.evaluate(async ([stillMs, aliveMs]) => {
  const cv = document.createElement('canvas');
  cv.width = 160;
  cv.height = 90;
  const ctx = cv.getContext('2d');
  let n = 0;
  const paint = (ms) => {
    ctx.fillStyle = ms < stillMs ? '#101010' : '#FFFFFF';
    ctx.fillRect(0, 0, 160, 90);
    if (ms < stillMs) { ctx.fillStyle = n++ % 2 ? '#101010' : '#111111'; ctx.fillRect(0, 0, 2, 2); return; } // keeps the recorder fed
    for (let i = 0; i < 6; i++) { ctx.fillStyle = ['#FF0000', '#00AA00', '#0000FF', '#000000'][(i + Math.floor(ms / 120)) % 4]; ctx.fillRect((ms / 6 + i * 31) % 160, i * 15, 40, 15); }
  };
  paint(0);
  const rec = new MediaRecorder(cv.captureStream(20), { mimeType: 'video/webm' });
  const chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  const done = new Promise((res) => { rec.onstop = res; });
  rec.start();
  const start = performance.now();
  await new Promise((res) => {
    const timer = setInterval(() => {
      const ms = performance.now() - start;
      paint(ms);
      if (ms > stillMs + aliveMs) { clearInterval(timer); res(null); }
    }, 40);
  });
  rec.stop();
  await done;
  return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
}, [stillMs, aliveMs]);

test('Magic Edit takes the part of a recording where something happens', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = await open(page);
  const buffer = Buffer.from(await recordStillThenAlive(page, 3500, 2000));
  await page.locator('#fileInputMedia').setInputFiles({ name: 'walk.webm', mimeType: 'video/webm', buffer });
  await expect.poll(() => page.evaluate(() => activeProject().clips.some((c) => c.type === 'video'))).toBe(true);
  const source = await page.evaluate(() => activeProject().clips.find((c) => c.type === 'video').sourceDurationMs);
  expect(source).toBeGreaterThan(5000);
  await openMagic(page);
  await page.locator('.magic-card[data-magic="energetic"]').click();
  await expect(page.locator('#modalBackdrop')).toBeHidden({ timeout: 30_000 });
  const p = await page.evaluate(() => activeProject());
  const videos = p.clips.filter((c) => c.type === 'video');
  expect(videos.length).toBeGreaterThanOrEqual(1);
  // Two beats of the track, taken from the lively end and not from the middle of the file.
  expect(videos[0].durationMs).toBe(952);
  expect(videos[0].srcStartMs).toBeGreaterThan(3300);
  expect(videos[0].srcStartMs + videos[0].durationMs).toBeLessThanOrEqual(source);
  expect(errors).toEqual([]);
});

test('the sound library lists the tracks by kind, plays them and puts them on the timeline', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await open(page);
  await page.evaluate(() => { const p = activeProject(); p.audioTracks = []; p.clips = [{ ...p.clips[0], startMs: 0, durationMs: 3000 }]; Object.assign(p, { textLayers: [], shapes: [] }); state.activeShelf = 'audio'; state.timeMs = 1000; refreshEditorUI(); renderShelf(); });
  await expect(page.locator('.track-row')).toHaveCount(30);
  await page.locator('[data-music-cat="hiphop"]').click();
  await expect(page.locator('.track-row')).toHaveCount(4);

  // Listening: the row shows it is playing, and a second press stops it.
  const trap = page.locator('.track-row[data-sound="builtin:music:trap"]');
  await trap.locator('[data-sound-play]').click();
  await expect(trap.locator('.eq')).toBeVisible({ timeout: 30_000 });
  await trap.locator('[data-sound-play]').click();
  await expect(page.locator('.track-row.playing')).toHaveCount(0);

  await trap.locator('[data-sound-add]').click();
  await page.locator('[data-sound-tab="sfx"]').click();
  await expect(page.locator('.track-row')).toHaveCount(29);
  await page.locator('[data-sfx-cat="hit"]').click();
  await expect(page.locator('.track-row')).toHaveCount(10);
  await page.locator('.track-row[data-sound="builtin:sfx:impact"] [data-sound-add]').click();
  const tracks = await page.evaluate(() => activeProject().audioTracks.map((a) => ({ type: a.type, genre: a.genre, sfx: a.sfx, startMs: a.startMs, durationMs: a.durationMs })));
  expect(tracks).toEqual([
    { type: 'music', genre: 'trap', startMs: 0, durationMs: 3000 },
    { type: 'sfx', sfx: 'impact', startMs: 1000, durationMs: 1600 }
  ]);

  // The track is eight bars that repeat, and the saved soundtrack has it in it.
  const sound = await page.evaluate(async () => {
    const p = activeProject();
    await loadProjectMedia(p);
    const track = uploadedAudioBuffers['builtin:music:trap'];
    const blob = await renderSoundOnly(p);
    const bytes = new DataView(await blob.arrayBuffer());
    let loudest = 0;
    for (let at = 44; at < bytes.byteLength; at += 2) loudest = Math.max(loudest, Math.abs(bytes.getInt16(at, true)));
    return { seconds: track.duration, bars: track.duration / (4 * 60 / musicTrack('trap').bpm), size: blob.size, loudest };
  });
  expect(sound.bars).toBeCloseTo(8, 3);
  expect(sound.size).toBe(44 + 3 * 48000 * 4);
  expect(sound.loudest).toBeGreaterThan(6000);
  expect(errors).toEqual([]);
});

test('every built-in track and effect can be made, and none is silent or too loud', async ({ page, isMobile }) => {
  test.skip(isMobile, 'once is enough');
  test.setTimeout(240_000);
  const errors = await open(page);
  const made = await page.evaluate(async () => {
    const check = (buffer) => {
      const d = buffer.getChannelData(0);
      let peak = 0, bad = 0;
      for (let i = 0; i < d.length; i++) { if (d[i] !== d[i]) bad++; peak = Math.max(peak, Math.abs(d[i])); }
      return { peak, bad };
    };
    const out = [];
    for (const tr of MUSIC_TRACKS) out.push({ id: tr.id, cat: tr.cat, ...check(await renderMusic(tr)) });
    for (const fx of SFX_LIST) out.push({ id: fx.id, cat: 'sfx', ...check(await renderSfx(fx.id)) });
    return out;
  });
  expect(made).toHaveLength(59);
  made.forEach((m) => {
    expect(m.bad, m.id).toBe(0);
    expect(m.peak, m.id).toBeGreaterThan(0.3);
    expect(m.peak, m.id).toBeLessThanOrEqual(0.9);
  });
  const kinds = new Set(made.map((m) => m.cat));
  ['chill', 'pop', 'hiphop', 'electronic', 'world', 'cinematic', 'acoustic'].forEach((k) => expect(kinds.has(k), k).toBe(true));
  expect(errors).toEqual([]);
});

test('an export at 60 frames a second has twice the pictures', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page);
  const frames = await page.evaluate(async () => {
    if (typeof VideoEncoder === 'undefined') return null;
    const ME = await loadMediaEngine();
    const p = activeProject();
    p.clips = [{ ...p.clips[0], durationMs: 1000, keyframes: [{ t: 0, posX: 0, posY: 0, scale: 1, rotation: 0, opacity: 1 }, { t: 1000, posX: 0, posY: 0, scale: 1.3, rotation: 0, opacity: 1 }] }];
    Object.assign(p, { textLayers: [], shapes: [], audioTracks: [] });
    const count = async (fps) => {
      const video = await renderProject(p, 720, false, { signal: new AbortController().signal, onProgress() {}, fps });
      const input = new ME.Input({ source: new ME.BlobSource(video), formats: [ME.WEBM] });
      let n = 0;
      for await (const frame of new ME.CanvasSink(await input.getPrimaryVideoTrack()).canvases()) n += frame ? 1 : 0;
      return n;
    };
    return [await count(30), await count(60)];
  });
  test.skip(frames === null, 'this browser has no WebCodecs');
  expect(frames).toEqual([30, 60]);
});

test('a project file from elsewhere cannot bring in keyframes or colors that are not numbers and colors', async ({ page }) => {
  await open(page);
  const clean = await page.evaluate(() => {
    const p = normalizeProject({
      id: 'x', clips: [{ id: 'c', type: 'scene', startMs: 0, durationMs: 1000, fit: 5, hue: 'red', keyframes: [{ t: '<img>', scale: 'x', posX: 1e999 }, 'bad', { t: 500, scale: 2 }] }],
      textLayers: [{ id: 't', text: 'hi', color: '"><img src=x onerror=alert(1)>', bgColor: '#123456', strokeColor: 'url(x)', stroke: 'thick' }],
      audioTracks: [{ id: 'a', fadeInMs: 'long' }]
    });
    return { clip: p.clips[0], text: p.textLayers[0], audio: p.audioTracks[0] };
  });
  expect(clean.clip.keyframes).toEqual([{ t: 0, posX: 0, posY: 0, scale: 1, rotation: 0, opacity: 1 }, { t: 500, posX: 0, posY: 0, scale: 2, rotation: 0, opacity: 1 }]);
  expect('fit' in clean.clip || 'hue' in clean.clip).toBe(false);
  expect(clean.text).toMatchObject({ bgColor: '#123456' });
  expect('color' in clean.text || 'strokeColor' in clean.text || 'stroke' in clean.text).toBe(false);
  expect('fadeInMs' in clean.audio).toBe(false);
});

test('the new panels fit a phone screen and speak the chosen language', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile only');
  await open(page);
  for (const setup of ["state.selectedType='text'; state.selectedId=activeProject().textLayers[0].id;", "state.activeClipTab='transform';", "state.activeClipTab='adjust';", "state.selectedType='audio'; state.selectedId=activeProject().audioTracks[0].id;"]) {
    await page.evaluate(`${setup} refreshEditorUI();`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, setup).toBeLessThanOrEqual(0);
    const hebrew = await page.evaluate(() => /[\u0590-\u05FF]/.test(document.getElementById('inspectorBody').innerText));
    expect(hebrew, setup).toBe(false);
  }
});
