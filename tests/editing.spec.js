// @ts-check
// Regression tests for editing real media: nothing a person imports may be lost or replayed wrongly.
const fs = require('fs');
const { test, expect } = require('@playwright/test');

async function open(page) {
  await page.addInitScript(() => { if (!sessionStorage.started) { localStorage.clear(); sessionStorage.started = '1'; } });
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
}

/** Records a 2-second video in the page: red for the first second, then blue. */
const recordRedBlue = (page) => page.evaluate(async () => {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 160;
  const ctx = cv.getContext('2d');
  const paint = (color) => { ctx.fillStyle = color; ctx.fillRect(0, 0, 160, 160); };
  paint('#FF0000');
  const rec = new MediaRecorder(cv.captureStream(20), { mimeType: 'video/webm' });
  const chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  const done = new Promise((res) => { rec.onstop = res; });
  rec.start();
  const start = performance.now();
  await new Promise((res) => {
    const timer = setInterval(() => {
      const ms = performance.now() - start;
      paint(ms < 1000 ? '#FF0000' : '#0000FF');
      if (ms > 2000) { clearInterval(timer); res(null); }
    }, 40);
  });
  rec.stop();
  await done;
  return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
});

async function importVideo(page) {
  const buffer = Buffer.from(await recordRedBlue(page));
  await page.locator('#fileInputMedia').setInputFiles({ name: 'two.webm', mimeType: 'video/webm', buffer });
  await expect.poll(() => page.evaluate(() => activeProject().clips.some((c) => c.type === 'video'))).toBe(true);
  await page.evaluate(() => {
    const p = activeProject();
    const c = p.clips.find((x) => x.type === 'video');
    Object.assign(c, { startMs: 0, transitionIn: 'none' });
    Object.assign(p, { clips: [c], textLayers: [], shapes: [], audioTracks: [] });
    state.selectedType = 'clip';
    state.selectedId = c.id;
    saveProjects();
    refreshEditorUI();
  });
  return buffer;
}

/** 'red' or 'blue': what the preview shows at a time. */
const colorAt = (page, ms) => page.evaluate(async (timeMs) => {
  const cv = document.createElement('canvas');
  const draw = () => renderPreviewFrame({ canvas: cv, clean: true, scale: 1, timeMs });
  state.timeMs = timeMs;
  await loadProjectMedia(activeProject());
  draw();
  await new Promise((r) => setTimeout(r, 400)); // let the video seek
  draw();
  const [r, , b] = cv.getContext('2d').getImageData(cv.width / 2, cv.height / 2, 1, 1).data;
  return r > 150 && b < 100 ? 'red' : b > 150 && r < 100 ? 'blue' : `rgb ${r},${b}`;
}, ms);

test('a recording without a length in its header imports at its real length', async ({ page }) => {
  await open(page);
  await importVideo(page);
  const ms = await page.evaluate(() => activeProject().clips[0].durationMs);
  expect(ms).toBeGreaterThan(1600);
  expect(ms).toBeLessThan(2600);
});

test('splitting a video continues from the split point', async ({ page }) => {
  await open(page);
  await importVideo(page);
  await page.evaluate(() => { state.timeMs = 1300; splitSelectedClip(); });
  expect(await page.evaluate(() => activeProject().clips.map((c) => c.srcStartMs || 0))).toEqual([0, 1300]);
  expect(await colorAt(page, 400)).toBe('red');
  expect(await colorAt(page, 1500)).toBe('blue');
});

test('splitting a reversed video plays the end first', async ({ page }) => {
  await open(page);
  await importVideo(page);
  await page.evaluate(() => { activeProject().clips[0].reversed = true; state.timeMs = 1000; splitSelectedClip(); });
  expect(await colorAt(page, 200)).toBe('blue');
  expect(await colorAt(page, 1700)).toBe('red');
});

test('trimming on the timeline cuts the start and never goes past the end of the file', async ({ page, isMobile }) => {
  test.skip(isMobile, 'uses a mouse; touch is tested below');
  await open(page);
  await importVideo(page);
  const full = await page.evaluate(() => activeProject().clips[0].durationMs);
  const box = await page.locator('#timelineCanvas').boundingBox();
  const at = (ms) => page.evaluate((t) => timeToX(t) - timelineWrap().scrollLeft, ms);
  const drag = async (fromMs, toMs, inset) => {
    const y = box.y + 60;
    await page.mouse.move(box.x + await at(fromMs) + inset, y);
    await page.mouse.down();
    await page.mouse.move(box.x + await at((fromMs + toMs) / 2), y, { steps: 3 });
    await page.mouse.move(box.x + await at(toMs) + inset, y, { steps: 3 });
    await page.mouse.up();
  };
  await drag(full, full + 3000, -4);
  expect(await page.evaluate(() => activeProject().clips[0].durationMs)).toBeLessThanOrEqual(full + 1);
  await drag(0, 1200, 4);
  const clip = await page.evaluate(() => activeProject().clips[0]);
  expect(clip.srcStartMs).toBeGreaterThan(1100);
  expect(clip.startMs).toBe(0);
  expect(await colorAt(page, 300)).toBe('blue');
  await page.locator('#btnUndo').click();
  expect(await page.evaluate(() => activeProject().clips[0].srcStartMs || 0)).toBe(0);
});

test('changing the speed keeps the same part of the video', async ({ page }) => {
  await open(page);
  await importVideo(page);
  const before = await page.evaluate(() => activeProject().clips[0].durationMs);
  await page.evaluate(() => { state.activeClipTab = 'speed'; refreshEditorUI(); });
  await page.locator('#inspectorBody button', { hasText: /^2x$/ }).click();
  const after = await page.evaluate(() => activeProject().clips[0].durationMs);
  expect(Math.abs(after - before / 2)).toBeLessThan(5);
});

test('undoing a delete brings the video file back, also after a reload', async ({ page }) => {
  await open(page);
  await importVideo(page);
  await page.evaluate(() => {
    const p = activeProject();
    p.clips.push({ id: 'other', type: 'color', src: '#00FF00', startMs: 2000, durationMs: 1000, scale: 1, opacity: 1 });
    deleteSelectedItem();
  });
  expect(await page.evaluate(() => activeProject().clips.length)).toBe(1);
  await page.waitForTimeout(300);
  await page.locator('#btnUndo').click();
  await page.reload();
  expect(await page.evaluate(() => activeProject().clips.length)).toBe(2);
  expect(await colorAt(page, 400)).toBe('red');
});

test('a deleted file is removed from the browser on the next visit', async ({ page }) => {
  await open(page);
  await importVideo(page);
  await page.evaluate(() => {
    activeProject().clips.push({ id: 'other', type: 'color', src: '#00FF00', startMs: 2000, durationMs: 1000, scale: 1, opacity: 1 });
    deleteSelectedItem();
  });
  expect((await page.evaluate(() => MediaDB.keys())).length).toBe(1);
  await page.reload();
  await expect.poll(async () => (await page.evaluate(() => MediaDB.keys())).length).toBe(0);
});

test('a backup carries its media to another browser', async ({ page, browser }) => {
  await open(page);
  const original = await importVideo(page);
  await page.locator('#btnExportOpen').click();
  const downloading = page.waitForEvent('download');
  await page.locator('#btnRunJsonExport').click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.novacut$/);
  const backup = fs.readFileSync(await download.path());
  expect(backup.length).toBeGreaterThan(original.length);

  const other = await (await browser.newContext()).newPage();
  await open(other);
  await other.locator('#fileInputProject').setInputFiles({ name: 'b.novacut', mimeType: 'application/octet-stream', buffer: backup });
  await expect.poll(() => other.evaluate(() => state.projects.length)).toBe(3);
  await other.reload();
  await other.evaluate(() => openProjectInEditor(state.projects[0].id));
  expect(await colorAt(other, 400)).toBe('red');
  const size = await other.evaluate(async () => (await MediaDB.get(activeProject().clips[0].mediaKey)).size);
  expect(size).toBe(original.length);

  // Half a backup is refused.
  await other.locator('#btnNavBack').click();
  await other.locator('#fileInputProject').setInputFiles({ name: 'c.novacut', mimeType: 'application/octet-stream', buffer: backup.subarray(0, backup.length - 500) });
  await other.waitForTimeout(300);
  expect(await other.evaluate(() => state.projects.length)).toBe(3);
  await other.context().close();
});

test('a hostile project file cannot run code or replace a project', async ({ page }) => {
  await open(page);
  const evil = '"><img src=x onerror="window.__xss=1">';
  const [id, count] = await page.evaluate(() => [state.projects[0].id, state.projects.length]);
  const project = {
    id, name: evil, fps: evil, outW: evil, outH: evil, markers: [evil],
    clips: [{ id: evil, type: 'color', src: evil, name: evil, startMs: evil, durationMs: evil, filter: evil, brightness: evil, speed: evil }],
    textLayers: [{ id: evil, text: evil, startMs: 0, durationMs: 9000, color: evil, fontSize: evil, posX: evil }],
    shapes: [{ id: evil, shape: evil, startMs: 0, durationMs: 9000, color: evil, scale: evil }],
    audioTracks: [{ id: evil, type: evil, name: evil, startMs: 0, durationMs: 9000, volume: evil }]
  };
  await page.locator('#btnNavBack').click();
  await page.locator('#fileInputProject').setInputFiles({ name: 'x.novacut.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
  await expect.poll(() => page.evaluate(() => state.projects.length)).toBe(count + 1);
  await page.locator('[data-open]').first().click();
  for (const [type, list] of [['clip', 'clips'], ['text', 'textLayers'], ['shape', 'shapes'], ['audio', 'audioTracks']]) {
    await page.evaluate(([t, l]) => { state.selectedType = t; state.selectedId = activeProject()[l][0]?.id; refreshEditorUI(); }, [type, list]);
    const tabs = page.locator('#inspectorTabs button');
    for (let i = 0; i < await tabs.count(); i++) await tabs.nth(i).click();
  }
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  expect(await page.evaluate((x) => state.projects.filter((p) => p.id === x).length, id)).toBe(1);
});

test('a clip keeps moving while the next one comes in, in the preview and in the export', async ({ page }) => {
  await open(page);
  await importVideo(page);
  // The first half (red) of the video, then a clip that wipes in from the left.
  await page.evaluate(() => {
    const p = activeProject();
    const c = p.clips[0];
    p.clips = [Object.assign(c, { durationMs: 800 }),
      { id: 'next', type: 'color', src: '#00FF00', startMs: 800, durationMs: 1500, transitionIn: 'wipe', transitionMs: 1000 }];
    saveProjects();
    refreshEditorUI();
  });
  expect(await colorAt(page, 700)).toBe('red');
  // 1.25 s of the recording: its blue half, still on the right of the wipe.
  const right = await page.evaluate(async () => {
    const cv = document.createElement('canvas');
    state.timeMs = 1300;
    const draw = () => renderPreviewFrame({ canvas: cv, clean: true, scale: 1 });
    draw();
    await new Promise((r) => setTimeout(r, 500));
    draw();
    const at = (x) => [...cv.getContext('2d').getImageData(cv.width * x, cv.height / 2, 1, 1).data.slice(0, 3)];
    return [at(0.25), at(0.75)];
  });
  expect(right[0]).toEqual([0, 255, 0]);
  expect(right[1][2]).toBeGreaterThan(150);
  expect(right[1][0]).toBeLessThan(100);
  // The export asks for the same picture.
  expect(await page.evaluate(() => visibleClips(activeProject(), 1300).map(({ c, localMs }) => clipSourceMs(c, localMs)))).toEqual([500, 1300]);
  // Playing, its video runs on without sound instead of being sought for every picture.
  const player = await page.evaluate(() => {
    const p = activeProject();
    state.playing = true;
    syncVideoAudio(p, 1000);
    const v = clipVideos.get(p.clips[0].id).el;
    const node = videoAudioNodes.get(v);
    const out = { paused: v.paused, silent: node ? node.gain.gain.value === 0 : v.muted };
    pausePlayback();
    return out;
  });
  expect(player).toEqual({ paused: false, silent: true });
});

test('the preview is as sharp as the screen and keeps its shape', async ({ page }) => {
  await open(page);
  for (const [outW, outH] of [[1080, 1920], [1920, 1080], [1080, 1080]]) {
    const size = await page.evaluate(([w, h]) => {
      Object.assign(activeProject(), { outW: w, outH: h });
      refreshEditorUI();
      const cv = /** @type {HTMLCanvasElement} */ (document.getElementById('previewCanvas'));
      const box = cv.getBoundingClientRect();
      const stage = cv.parentElement.getBoundingClientRect();
      return { px: cv.width, want: box.width * devicePixelRatio, ratio: box.width / box.height, inside: box.width <= stage.width && box.height <= stage.height };
    }, [outW, outH]);
    expect(Math.abs(size.px - size.want)).toBeLessThanOrEqual(1);
    expect(Math.abs(size.ratio / (outW / outH) - 1)).toBeLessThan(0.02);
    expect(size.inside).toBe(true);
  }
});

test('two open tabs do not undo each other\'s work', async ({ page, context }) => {
  await open(page);
  const other = await context.newPage();
  await other.goto('/app/');
  await expect(other.locator('#viewEditor')).toBeVisible();
  const second = await other.evaluate(() => {
    const p = JSON.parse(JSON.stringify(activeProject()));
    p.id = 'made-in-other-tab';
    p.name = 'Second';
    state.projects.push(p);
    activeProject().name = 'Renamed there';
    saveProjects();
    return p.id;
  });
  await expect.poll(() => page.evaluate(() => activeProject().name)).toBe('Renamed there');
  await page.evaluate(() => { activeProject().markers.push(123); saveProjects(); });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('novacut_projects_v96')));
  expect(saved.map((p) => p.id)).toContain(second);
  expect(saved.find((p) => p.name === 'Renamed there').markers).toContain(123);
});

test('fades still work on a clip with its own opacity', async ({ page }) => {
  await open(page);
  const red = await page.evaluate(() => {
    const p = activeProject();
    Object.assign(p, { textLayers: [], shapes: [], audioTracks: [], clips: [
      { id: 'a', type: 'color', src: '#000000', startMs: 0, durationMs: 1000, scale: 1, opacity: 1 },
      { id: 'b', type: 'color', src: '#FF0000', startMs: 1000, durationMs: 2000, scale: 1, opacity: 1, transitionIn: 'fade' }
    ] });
    const cv = document.createElement('canvas');
    return [1050, 1150, 2500].map((timeMs) => {
      renderPreviewFrame({ canvas: cv, clean: true, scale: 1, timeMs });
      return cv.getContext('2d').getImageData(cv.width / 2, cv.height / 2, 1, 1).data[0];
    });
  });
  expect(red[0]).toBeLessThan(red[1]);
  expect(red[1]).toBeLessThan(red[2]);
  expect(red[2]).toBeGreaterThan(240);
});

test('long projects can be scrolled to their end on a sharp timeline', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(async () => {
    const p = activeProject();
    p.clips = [{ id: 'long', type: 'color', src: '#123456', name: 'long', startMs: 0, durationMs: 20 * 60000, scale: 1, opacity: 1 }];
    setZoom(60);
    const cv = document.getElementById('timelineCanvas');
    state.timeMs = 20 * 60000 - 500;
    followPlayhead();
    renderTimeline();
    const viewX = timeToX(state.timeMs) - timelineWrap().scrollLeft;
    return { viewX, shown: timelineWrap().clientWidth, scroll: timelineWrap().scrollLeft, w: cv.width, css: cv.clientWidth, dpr: Math.min(3, devicePixelRatio) };
  });
  expect(r.scroll).toBeGreaterThan(60000);
  expect(r.viewX).toBeGreaterThan(0);
  expect(r.viewX).toBeLessThan(r.shown);
  expect(Math.abs(r.w - r.css * r.dpr)).toBeLessThanOrEqual(2);
});

test('mobile: the timeline is on the first screen, buttons are easy to tap and a finger scrolls it', async ({ page, isMobile, context }) => {
  test.skip(!isMobile, 'mobile only');
  await open(page);
  const { bottom, dockTop, small, overflow } = await page.evaluate(() => ({
    bottom: document.getElementById('timelineCanvas').getBoundingClientRect().bottom,
    dockTop: document.querySelector('.dock').getBoundingClientRect().top,
    small: [...document.querySelectorAll('button')].filter((b) => b.offsetParent)
      .filter((b) => !b.classList.contains('swatch') && Math.min(b.offsetWidth, b.offsetHeight) < 40).map((b) => b.id || b.textContent.trim()),
    overflow: document.documentElement.scrollWidth - innerWidth
  }));
  expect(bottom).toBeLessThanOrEqual(dockTop + 1);
  expect(small).toEqual([]);
  expect(overflow).toBeLessThanOrEqual(0);

  const before = await page.evaluate(() => JSON.stringify(activeProject().clips));
  const box = await page.locator('#timelineCanvas').boundingBox();
  const cdp = await context.newCDPSession(page);
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + x, y: box.y + 60 }] });
  await touch('touchStart', 330);
  for (const x of [280, 220, 150]) await touch('touchMove', x);
  await touch('touchEnd', 0);
  expect(await page.evaluate(() => timelineWrap().scrollLeft)).toBeGreaterThan(80);
  expect(await page.evaluate(() => JSON.stringify(activeProject().clips))).toBe(before);
});

test('the level meter shows real sound', async ({ page }) => {
  await open(page);
  const height = () => page.evaluate(() => parseFloat(document.getElementById('vuBarL').style.height) || 0);
  await page.evaluate(() => { activeProject().audioTracks.forEach((a) => { a.muted = true; }); state.timeMs = 0; });
  await page.locator('#btnTransportPlay').click();
  await page.waitForTimeout(700);
  expect(await height()).toBeLessThan(2);
  await page.evaluate(() => { activeProject().audioTracks.forEach((a) => { a.muted = false; }); });
  await expect.poll(height, { timeout: 5000, intervals: [30] }).toBeGreaterThan(5);
});

test('typing a title is one undo step', async ({ page }) => {
  await open(page);
  const original = await page.evaluate(() => {
    const tl = activeProject().textLayers[0];
    state.selectedType = 'text';
    state.selectedId = tl.id;
    refreshEditorUI();
    return tl.text;
  });
  const box = page.locator('#inspectorBody input[type="text"], #inspectorBody textarea').first();
  await box.click();
  await box.press('End');
  await box.pressSequentially(' abc');
  expect(await page.evaluate(() => activeProject().textLayers[0].text)).toBe(`${original} abc`);
  await page.locator('#btnUndo').click();
  expect(await page.evaluate(() => activeProject().textLayers[0].text)).toBe(original);
});

/** Makes the browser export frame by frame ('fast'), or by playing the project into a recorder. */
const exportWay = (page, way) => page.addInitScript((w) => {
  if (w === 'recorder') delete window.VideoEncoder;
  else window.addEventListener('DOMContentLoaded', () => { window.recordProject = () => { throw new Error('the fast way failed'); }; });
}, way);

for (const way of ['fast', 'recorder']) {
  test(`an export (${way}) can be cancelled and leaves the editor working`, async ({ page }) => {
    await exportWay(page, way);
    await open(page);
    let downloads = 0;
    page.on('download', () => { downloads++; });
    await page.locator('#btnExportOpen').click();
    await page.locator('.q-btn[data-q="720p"]').click();
    await page.locator('#btnRunExport').click();
    await expect(page.locator('#exportPctLbl')).not.toHaveText('0%');
    await page.keyboard.press('Escape');
    await expect(page.locator('#modalBackdrop')).toBeVisible(); // only Cancel stops it
    await page.locator('#btnCancelExport').click();
    await expect(page.locator('#btnRunExport')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#modalBackdrop')).toBeHidden();
    await page.locator('#btnTransportPlay').click();
    expect(await page.evaluate(() => state.playing)).toBe(true);
    expect(downloads).toBe(0);
  });

  test(`an exported split video (${way}) has the right picture in each part`, async ({ page }) => {
    test.setTimeout(60_000);
    await exportWay(page, way);
    await open(page);
    await importVideo(page);
    // Blue part first, then the red part.
    await page.evaluate(() => {
      state.timeMs = 1300;
      splitSelectedClip();
      const p = activeProject();
      p.clips.reverse();
      relayoutMainClips(p);
      p.clips.forEach((c) => { c.durationMs = Math.min(c.durationMs, 700); });
      relayoutMainClips(p);
      saveProjects();
    });
    await page.locator('#btnExportOpen').click();
    await page.locator('.q-btn[data-q="720p"]').click();
    const downloading = page.waitForEvent('download', { timeout: 40_000 });
    await page.locator('#btnRunExport').click();
    const bytes = [...fs.readFileSync(await (await downloading).path())];
    const colors = await page.evaluate(async (data) => {
      const v = document.createElement('video');
      v.muted = true;
      v.src = URL.createObjectURL(new Blob([new Uint8Array(data)]));
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; });
      const cv = document.createElement('canvas');
      cv.width = cv.height = 10;
      const ctx = cv.getContext('2d');
      const out = [];
      for (const t of [0.3, 1.0]) {
        v.currentTime = t;
        await new Promise((res) => { v.onseeked = res; });
        ctx.drawImage(v, 0, 0, 10, 10);
        const [r, , b] = ctx.getImageData(5, 5, 1, 1).data;
        out.push(r > b ? 'red' : 'blue');
      }
      return out;
    }, bytes);
    expect(colors).toEqual(['blue', 'red']);
  });
}

test('a fast export has every frame, in the right order, with the sound at its own pitch', async ({ page }) => {
  await exportWay(page, 'fast');
  await open(page);
  await importVideo(page);
  const result = await page.evaluate(async () => {
    // One second of 500 Hz, then one second of 1000 Hz, muxed with the red and blue picture of the import.
    const ME = await loadMediaEngine();
    const cv = document.createElement('canvas');
    cv.width = cv.height = 160;
    const ctx = cv.getContext('2d');
    const target = new ME.BufferTarget();
    const out = new ME.Output({ format: new ME.WebMOutputFormat(), target });
    const picture = new ME.CanvasSource(cv, { codec: 'vp8', bitrate: 1e6 });
    const sound = new ME.AudioBufferSource({ codec: 'opus', bitrate: 128000 });
    out.addVideoTrack(picture);
    out.addAudioTrack(sound);
    await out.start();
    const tone = new AudioBuffer({ length: 96000, numberOfChannels: 1, sampleRate: 48000 });
    tone.getChannelData(0).forEach((_, i, d) => { d[i] = 0.5 * Math.sin(2 * Math.PI * (i < 48000 ? 500 : 1000) * i / 48000); });
    await sound.add(tone);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = i < 30 ? '#FF0000' : '#0000FF';
      ctx.fillRect(0, 0, 160, 160);
      await picture.add(i / 30, 1 / 30);
    }
    await out.finalize();
    registerMedia('test-media', new Blob([target.buffer], { type: 'video/webm' }));

    const p = activeProject();
    const clip = (extra) => ({ ...p.clips[0], mediaKey: 'test-media', sourceDurationMs: 2000, srcStartMs: 0, id: uid(), ...extra });
    // At double speed (red, blue), then backwards (blue, red).
    p.clips = [clip({ startMs: 0, durationMs: 1000, speed: 2 }), clip({ startMs: 1000, durationMs: 2000, reversed: true })];
    const video = await makeVideo(p, 720, false, { signal: new AbortController().signal, onProgress() {} });

    const input = new ME.Input({ source: new ME.BlobSource(video), formats: [ME.WEBM] });
    const colors = [];
    const small = document.createElement('canvas').getContext('2d');
    for await (const { canvas } of new ME.CanvasSink(await input.getPrimaryVideoTrack()).canvases()) {
      small.drawImage(canvas, 0, 0, 10, 10);
      const [r, , b] = small.getImageData(5, 5, 1, 1).data;
      colors.push(r > b ? 'red' : 'blue');
    }
    const heard = (await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await video.arrayBuffer())).getChannelData(0);
    const pitch = (from, to) => {
      let waves = 0;
      for (let i = from * 48000 + 1; i < to * 48000; i++) if (heard[i - 1] < 0 && heard[i] >= 0) waves++;
      return waves / (to - from);
    };
    const loudest = (from, to) => heard.slice(from * 48000, to * 48000).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const runs = colors.filter((c, i) => c !== colors[i - 1]);
    return { frames: colors.length, runs, firstBlue: colors.indexOf('blue'), pitches: [pitch(0.1, 0.4), pitch(0.6, 0.9)], loud: loudest(0.1, 0.9), silent: loudest(1.2, 2.8) };
  });
  expect(result.frames).toBe(90);
  expect(result.runs).toEqual(['red', 'blue', 'red']);
  expect(Math.abs(result.firstBlue - 15)).toBeLessThanOrEqual(1);
  expect(Math.abs(result.pitches[0] - 500)).toBeLessThan(30);
  expect(Math.abs(result.pitches[1] - 1000)).toBeLessThan(60);
  expect(result.loud).toBeGreaterThan(0.4);
  expect(result.silent).toBeLessThan(0.01);
});

test('a fast export mixes imported sounds and built-in music like playback does', async ({ page }) => {
  await exportWay(page, 'fast');
  await open(page);
  const result = await page.evaluate(async () => {
    const beep = new AudioBuffer({ length: 24000, numberOfChannels: 1, sampleRate: 48000 });
    beep.getChannelData(0).forEach((_, i, d) => { d[i] = 0.5 * Math.sin(2 * Math.PI * 600 * i / 48000); });
    uploadedAudioBuffers.beep = beep;
    const p = activeProject();
    p.audioTracks = [
      { id: 'a', type: 'file', mediaKey: 'beep', startMs: 1000, durationMs: 1500, volume: 0.4 }, // longer than the file: repeats
      { id: 'b', type: 'music', mood: 'calm', startMs: 24000, durationMs: 2000, volume: 1 },
      { id: 'c', type: 'music', mood: 'calm', startMs: 0, durationMs: 9000, muted: true }
    ];
    const loudest = async (from, to) => {
      const d = (await mixSound(p, from, to, () => null)).getChannelData(1);
      return (a, b) => d.slice((a - from) * 48, (b - from) * 48).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    };
    const first = await loudest(0, 24000);
    const second = await loudest(24000, 26000);
    return [first(0, 990), first(1050, 2450), first(1600, 1900), first(2510, 24000), second(24000, 24100), second(24340, 24470)];
  });
  expect(result[0]).toBe(0);
  expect(result[1]).toBeCloseTo(0.2, 1);
  expect(result[2]).toBeCloseTo(0.2, 1);
  expect(result[3]).toBe(0);
  expect(result[4]).toBeGreaterThan(0.02);
  expect(result[5]).toBe(0); // between two notes
});
