// @ts-check
// Tests for the tools that the web editor and NovaCut Pro for Android both have: before and after, captions typed
// one by one, the logo with a branded opening and ending, the mosaic, looks with their colors, the start inside a
// file, cutting silence, splitting sounds, earlier exports, sharing, and choosing several projects.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

async function open(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { if (!sessionStorage.started) { localStorage.clear(); localStorage.setItem('novacut_lang', 'en'); sessionStorage.started = '1'; } });
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  return errors;
}

const shelf = (page, name) => page.evaluate((n) => { state.activeShelf = n; renderShelf(); }, name);
const project = (page) => page.evaluate(() => activeProject());
const toast = (page) => page.locator('#toastBox');

/** A picture made in the page: `paint` is the body of a function that gets ctx, w and h. */
async function picture(page, name, paint, w = 320, h = 180) {
  const bytes = await page.evaluate(async ([paint, w, h]) => {
    const cv = Object.assign(document.createElement('canvas'), { width: w, height: h });
    new Function('ctx', 'w', 'h', paint)(cv.getContext('2d'), w, h);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, [paint, w, h]);
  return { name, mimeType: 'image/png', buffer: Buffer.from(bytes) };
}
const plain = (color) => `ctx.fillStyle = '${color}'; ctx.fillRect(0, 0, w, h);`;

/** Presses a button that opens the file picker, and picks files. */
async function pick(page, button, files) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
  await chooser.setFiles(files);
}

/** The color of the finished picture at a place (0 to 1) and a time. */
const pixel = (page, x, y, timeMs) => page.evaluate(async ([x, y, timeMs]) => {
  await loadProjectMedia(activeProject());
  const cv = document.createElement('canvas');
  renderPreviewFrame({ canvas: cv, clean: true, scale: 1, timeMs });
  return Array.from(cv.getContext('2d').getImageData(Math.floor(cv.width * x), Math.floor(cv.height * y), 1, 1).data.slice(0, 3));
}, [x, y, timeMs]);

/** A WAV file: a tone between two moments (ms), and silence around it. */
function tone(lengthMs, fromMs, toMs) {
  const sr = 8000;
  const samples = sr * lengthMs / 1000;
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
    const ms = i / sr * 1000;
    buf.writeInt16LE(ms >= fromMs && ms < toMs ? Math.round(Math.sin((2 * Math.PI * 200 * i) / sr) * 9000) : 0, 44 + i * 2);
  }
  return { name: 'tone.wav', mimeType: 'audio/wav', buffer: buf };
}

/** Moves a slider of the panel the way a finger does: one gesture. */
const slide = (page, slider, value) => slider.evaluate((el, v) => {
  el.value = String(v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, value);

async function newProject(page) {
  await page.locator('#btnNavBack').click();
  await page.locator('#btnHeroNewProject').click();
  await expect(page.locator('#viewEditor')).toBeVisible();
}

test('before and after puts two photos on the timeline, each with its label, and one Undo takes them away', async ({ page }) => {
  const errors = await open(page);
  await newProject(page);
  const before = await project(page);
  await shelf(page, 'media');
  await page.locator('#btnBeforeAfter').click();
  const add = page.locator('#btnAddPair');
  await expect(add).toBeDisabled();
  await pick(page, page.locator('[data-photo="0"]'), await picture(page, 'old.png', plain('#C00000')));
  await expect(page.locator('.compare img').nth(1)).toBeVisible();
  await expect(add).toBeDisabled();
  await pick(page, page.locator('[data-photo="1"]'), await picture(page, 'new.png', plain('#00A000')));
  await expect(add).toBeEnabled();
  // A file that is not a picture changes nothing.
  await pick(page, page.locator('[data-photo="1"]'), { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('no picture') });
  await expect(toast(page)).toContainText('broken.png');
  expect(await page.locator('.compare img').evaluateAll((all) => all.map((i) => !i.hidden && i.naturalWidth))).toEqual([320, 320]);
  await expect(add).toBeEnabled();
  await page.locator('.compare input').focus();
  await page.keyboard.press('ArrowRight');
  expect(await page.locator('.compare').evaluate((el) => el.style.getPropertyValue('--at'))).toBe('51%');
  await add.click();
  await expect(page.locator('#modalBackdrop')).toBeHidden();
  await expect(toast(page)).toHaveText('Before/after added to timeline');

  const p = await project(page);
  expect(p.clips.map((c) => [c.type, c.name, c.startMs, c.durationMs, c.transitionIn])).toEqual([['image', 'Before', 0, 3000, 'none'], ['image', 'After', 3000, 3000, 'fade']]);
  expect(p.textLayers.map((l) => [l.text, l.startMs, l.durationMs, l.posY, l.sizeSp, l.color, l.bgColor])).toEqual([
    ['BEFORE', 0, 3000, 0.12, 30, '#FFFFFF', '#000000CC'], ['AFTER', 3000, 3000, 0.12, 30, '#FF7A1A', '#000000CC']]);
  expect(await page.evaluate(() => state.selectedId)).toBe(p.clips[0].id);
  expect((await pixel(page, 0.5, 0.6, 1000))[0]).toBeGreaterThan(170);
  expect((await pixel(page, 0.5, 0.6, 5000))[1]).toBeGreaterThan(140);

  // The dialog starts with the photos that are there, and the pair survives a reload.
  await page.reload();
  await shelf(page, 'media');
  await page.locator('#btnBeforeAfter').click();
  await expect(page.locator('.compare img:visible')).toHaveCount(2);
  await expect(page.locator('#btnAddPair')).toBeEnabled();
  await page.locator('#btnAddPair').click();
  await expect.poll(async () => (await project(page)).clips.length).toBe(4);
  await page.locator('#btnUndo').click();
  const after = await project(page);
  expect(after.clips.map((c) => c.id)).toEqual(p.clips.map((c) => c.id));
  expect(after.textLayers.map((l) => l.bgColor)).toEqual(['#000000CC', '#000000CC']);
  expect(before.clips).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('captions are typed one after another, each where the last one ended', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { activeProject().textLayers = []; state.timeMs = 1000; });
  await shelf(page, 'text');
  await page.locator('#btnTypeCaptions').click();
  const line = page.locator('#captionLine');
  await expect(line).toBeFocused();
  await expect(page.locator('#captionAt')).toHaveText('Appears at 00:01.0');
  await page.keyboard.type('First words');
  await page.keyboard.press('Enter');
  await expect(page.locator('#captionAt')).toContainText('00:03.5');
  await expect(line).toHaveValue('');
  await page.keyboard.press('Enter'); // nothing typed, nothing added
  await page.keyboard.type('Second <b>words</b>');
  await page.locator('#modalBody .btn.primary').click();
  await expect(line).toBeFocused();
  await page.keyboard.press('Escape');
  const layers = (await project(page)).textLayers;
  expect(layers.map((l) => [l.text, l.startMs, l.durationMs])).toEqual([['First words', 1000, 2500], ['Second <b>words</b>', 3500, 2500]]);
  // The same style as the Subtitle preset.
  expect(layers[0]).toMatchObject(await page.evaluate(() => { const { id, text, startMs, durationMs, ...style } = captionLayer(0, 1, ''); return style; }));
  await page.locator('#btnUndo').click();
  expect((await project(page)).textLayers).toHaveLength(1);
});

test('the logo is kept, and a branded opening and ending are added as one step', async ({ page }) => {
  const errors = await open(page);
  await newProject(page);
  await page.evaluate(() => { activeProject().clips[0] = newMediaClip('color', { name: 'Blue' }, { src: '#0000C0', durationMs: 4000, transitionIn: 'none' }); saveProjects(); });
  await shelf(page, 'brand');
  await page.locator('#brandNameIn').fill('Acme');
  await page.locator('#brandPhoneIn').fill('555-0100');
  await page.locator('#brandWebIn').fill('acme.example');
  // A red square with nothing around it.
  await pick(page, page.locator('#btnBrandLogo'), await picture(page, 'logo.png', "ctx.fillStyle = '#E00000'; ctx.fillRect(w / 4, h / 4, w / 2, h / 2);", 200, 200));
  await expect(toast(page)).toHaveText('Logo uploaded');
  await expect(page.locator('#btnBrandLogo img')).toBeVisible();

  await page.reload();
  await shelf(page, 'brand');
  await expect(page.locator('#btnBrandLogo img')).toBeVisible();
  // Not used by any project yet, but it is not thrown away as an unused file.
  const key = await page.evaluate(async () => { await collectUnusedMedia(); return state.brand.logoKey; });
  expect(await page.evaluate(async (k) => { deleteUnusedMediaKey(k); return !!(await MediaDB.get(k)); }, key)).toBe(true);

  await page.locator('#btnBrandCards').click();
  await expect(toast(page)).toHaveText('Brand intro/outro added');
  const p = await project(page);
  const logos = p.clips.filter((c) => c.pip);
  expect(logos.map((c) => [c.imgKey, c.pipCorner, c.fit, c.startMs, c.durationMs, c.scale, c.posY])).toEqual([[key, 4, 'fit', 0, 3000, 0.35, -0.357], [key, 4, 'fit', 4000, 3000, 0.4, -0.505]]);
  expect(p.clips.filter((c) => !c.pip).map((c) => [c.type, c.src, c.startMs, c.durationMs])).toEqual([['color', '#0000C0', 0, 4000], ['color', '#0A0A0A', 4000, 3000]]);
  expect(p.textLayers.map((l) => [l.text, l.startMs, l.durationMs, l.posY, l.sizeSp, l.color, l.animIn, l.fx || 'none'])).toEqual([
    ['Acme', 0, 3000, 0.48, 34, '#FFFFFF', 'zoom', 'shadow'], ['555-0100', 300, 2700, 0.62, 22, '#FF7A1A', 'fade', 'shadow'],
    ['Acme', 4000, 3000, 0.42, 32, '#FFFFFF', 'fade', 'none'], ['555-0100', 4200, 2800, 0.56, 28, '#FF7A1A', 'slide-up', 'none'], ['acme.example', 4400, 2600, 0.68, 22, '#FFFFFF', 'fade', 'none']]);

  // The logo is drawn over the whole frame: no box and no border around it, and the picture shows beside it.
  const y = 0.5 - 0.357 / 2;
  expect((await pixel(page, 0.5, y, 1500))[0]).toBeGreaterThan(190);
  expect((await pixel(page, 0.5 - 0.35 * 0.45, y, 1500))[2]).toBeGreaterThan(150); // inside the logo file, where it is see-through
  expect((await pixel(page, 0.9, 0.9, 1500))[2]).toBeGreaterThan(150);

  // In every format, and for a tall or a wide logo, it ends above the name.
  const places = await page.evaluate(() => FORMATS.flatMap(([outW, outH]) => [0.5, 1, 4].flatMap((shape) => [[0.35, 0.42], [0.4, 0.36]].map(([size, bottom]) => {
    const c = logoClip({ outW, outH }, 'k', shape, 0, size, bottom);
    const half = c.scale * Math.min(1, outW / outH / shape) / 2;
    return { top: 0.5 + c.posY / 2 - half, end: 0.5 + c.posY / 2 + half - bottom, scale: c.scale - size };
  }))));
  places.forEach((at) => { expect(at.top).toBeGreaterThan(0.1); expect(Math.abs(at.end)).toBeLessThan(0.002); expect(at.scale).toBeLessThanOrEqual(0); });

  // Its size can be changed from what it is, and a look for all clips leaves it alone: it would darken the whole frame.
  await page.evaluate((id) => { state.selectedType = 'clip'; state.selectedId = id; state.timeMs = 1500; state.activeClipTab = 'transform'; refreshEditorUI(); }, logos[0].id);
  await expect(page.locator('#inspectorBody .slider-row input').first()).toHaveValue('35');
  await page.evaluate((id) => { state.selectedId = id; state.activeClipTab = 'filter'; refreshEditorUI(); }, p.clips[0].id);
  await page.evaluate(() => { activeProject().clips[0].filter = 'vignette'; });
  await page.getByRole('button', { name: 'Apply Filter to All Clips' }).click();
  expect((await project(page)).clips.map((c) => c.filter)).toEqual(['vignette', 'vignette', 'none', 'none']);
  const corner = await pixel(page, 0.05, 0.05, 1500);
  await page.evaluate(() => { activeProject().clips[2].filter = 'vignette'; });
  expect(await pixel(page, 0.05, 0.05, 1500)).toEqual(corner);
  await page.locator('#btnUndo').click();

  // A backup has the logo in it.
  expect(await page.evaluate(async () => { const b = await buildBackup(activeProject()); return [b.ext, b.missing]; })).toEqual(['novacut', 0]);
  await page.locator('#btnUndo').click();
  const back = await project(page);
  expect([back.clips.length, back.textLayers.length]).toEqual([1, 0]);
  expect(errors).toEqual([]);
});

test('the mosaic hides what is under it with the average colors, in the preview and in an export', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = await open(page);
  // Black and white stripes, one pixel each: only an average is grey.
  const stripes = await picture(page, 'stripes.png', "ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#000000'; for (let x = 0; x < w; x += 2) ctx.fillRect(x, 0, 1, h);", 720, 1280);
  await newProject(page);
  await page.locator('#fileInputMedia').setInputFiles(stripes);
  await expect.poll(async () => (await project(page)).clips.map((c) => c.type)).toEqual(['image']);
  await page.evaluate(() => { Object.assign(activeProject().clips[0], { durationMs: 1000 }); state.timeMs = 0; saveProjects(); });
  await shelf(page, 'stickers');
  await page.locator('#shelfBody .btn', { hasText: 'Pixelate' }).click();
  const s = (await project(page)).shapes[0];
  expect(s).toMatchObject({ shape: 'pixelate', posX: 0.5, posY: 0.5, size: 0.26, durationMs: 3200, color: '#FFFFFF', strokeWidth: 5 });
  // Only its size can be changed.
  await expect(page.locator('#inspectorTargetBadge')).toHaveText('Pixelate');
  await expect(page.locator('#inspectorBody input[type="range"]')).toHaveCount(1);
  await expect(page.locator('#inspectorBody .swatch')).toHaveCount(0);
  await expect(page.locator('#inspectorBody [data-shape="pixelate"]')).toHaveAttribute('aria-pressed', 'true');

  const look = await page.evaluate(async () => {
    const p = activeProject();
    Object.assign(p.shapes[0], { posX: 0.1, durationMs: 1000 }); // partly outside the frame
    p.shapes.push({ ...p.shapes[0], id: uid(), posX: 0.6, posY: 0.5, size: 0.4 });
    p.textLayers = [{ id: uid(), text: '█', startMs: 0, durationMs: 1000, posX: 0.6, posY: 0.5, sizeSp: 20, color: '#FF0000', bgColor: '#FF0000', animIn: 'none', animOut: 'none' }];
    await loadProjectMedia(p);
    const cv = document.createElement('canvas');
    renderPreviewFrame({ canvas: cv, clean: true, scale: 2, timeMs: 100 });
    const at = (x, y) => Array.from(cv.getContext('2d').getImageData(Math.floor(cv.width * x), Math.floor(cv.height * y), 1, 1).data.slice(0, 3));
    const row = Array.from(cv.getContext('2d').getImageData(Math.floor(cv.width * 0.42), Math.floor(cv.height * 0.45), 100, 1).data).filter((_, i) => i % 4 === 0);
    return { edge: at(0.005, 0.5), free: Array.from(cv.getContext('2d').getImageData(20, 20, 2, 1).data).filter((_, i) => i % 4 === 0), row, text: at(0.6, 0.5) };
  });
  expect(Math.abs(look.free[0] - look.free[1])).toBeGreaterThan(200); // the stripes themselves
  look.row.forEach((v) => expect(Math.abs(v - 127)).toBeLessThan(12));
  expect(Math.abs(look.edge[0] - 127)).toBeLessThan(12);
  expect(look.text[0]).toBeGreaterThan(200); // texts stay on top
  expect(look.text[1]).toBeLessThan(60);

  const exported = await page.evaluate(async () => {
    if (typeof VideoEncoder === 'undefined') return null;
    const ME = await loadMediaEngine();
    const video = await renderProject(activeProject(), 720, false, { signal: new AbortController().signal, onProgress() {}, fps: 30 });
    const input = new ME.Input({ source: new ME.BlobSource(video), formats: [ME.WEBM] });
    const { canvas } = await new ME.CanvasSink(await input.getPrimaryVideoTrack()).getCanvas(0.5);
    const copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
    copy.getContext('2d').drawImage(canvas, 0, 0);
    const d = copy.getContext('2d').getImageData(Math.floor(copy.width * 0.45), Math.floor(copy.height * 0.45), 60, 1).data;
    return Array.from(d).filter((_, i) => i % 4 === 0);
  });
  if (exported) exported.forEach((v) => expect(Math.abs(v - 127)).toBeLessThan(20));
  expect(errors).toEqual([]);
});

test('look and color come together in one tap', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { state.selectedType = 'clip'; state.selectedId = activeProject().clips[0].id; state.activeClipTab = 'filter'; refreshEditorUI(); });
  await expect(page.locator('#inspectorBody [data-grade]')).toHaveCount(5);
  const grade = (id) => page.locator(`#inspectorBody [data-grade="${id}"]`);
  for (const [id, values] of /** @type {[string, object][]} */ ([
    ['cinematic', { filter: 'warm', brightness: -0.1, contrast: 1.1, saturation: 0.9, warmth: 0.2 }],
    ['vibrant', { filter: 'vivid', brightness: 0.05, contrast: 1.2, saturation: 1.4, warmth: 0 }],
    ['moody', { filter: 'cool', brightness: -0.15, contrast: 0.9, saturation: 0.7, warmth: 0 }],
    ['film', { filter: 'bw', brightness: 0, contrast: 1.1, saturation: 0, warmth: 0 }],
    ['none', { filter: 'none', brightness: 0, contrast: 1, saturation: 1, warmth: 0 }]
  ])) {
    await grade(id).click();
    expect((await project(page)).clips[0]).toMatchObject(values);
    await expect(grade(id)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#inspectorBody [data-grade].active')).toHaveCount(1);
  }
  // The tiles show the picture, each in its own colors.
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('#inspectorBody [data-grade] canvas, #inspectorBody [data-look] canvas')]
    .every((cv) => cv.getContext('2d').getImageData(56, 60, 1, 1).data[3] > 0))).toBe(true);
  await page.locator('#btnUndo').click();
  expect((await project(page)).clips[0].filter).toBe('bw');
});

test('a title can slide down into the picture', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { state.selectedType = 'text'; state.selectedId = activeProject().textLayers[0].id; refreshEditorUI(); });
  await page.locator('#inspectorBody [data-anim="slide-down"]').click();
  expect((await project(page)).textLayers[0].animIn).toBe('slide-down');
  expect(await page.locator('#inspectorBody [data-anim]').evaluateAll((all) => all.map((b) => b.dataset.anim))).toEqual(['none', 'fade', 'slide-up', 'slide-down', 'zoom', 'pop', 'bounce', 'typewriter', 'karaoke']);
});

test('the start inside a recording can be moved, and its length follows', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const p = activeProject();
    p.clips.unshift(newMediaClip('video', { name: 'walk' }, { mediaKey: 'none-here', durationMs: 4000, sourceDurationMs: 10000, speed: 2 }));
    relayoutMainClips(p);
    Object.assign(state, { selectedType: 'clip', selectedId: p.clips[0].id, activeClipTab: 'trim' });
    refreshEditorUI();
  });
  const start = page.locator('#inspectorBody [data-start] input');
  const length = page.locator('#inspectorBody .slider-row').first().locator('input');
  await expect(start).toHaveAttribute('max', '9'); // at twice the speed, half a second of video takes a second of the file
  await expect(length).toHaveAttribute('max', '5');
  const values = async () => { const c = (await project(page)).clips; return [c[0].srcStartMs, c[0].durationMs, c[1].startMs]; };
  await slide(page, start, 6);
  expect(await values()).toEqual([6000, 2000, 2000]);
  await expect(length).toHaveValue('2');
  await expect(length).toHaveAttribute('max', '2');
  await expect(page.locator('#inspectorTargetBadge')).toHaveText('2.0s');
  await slide(page, start, 1); // moved back: the length it had comes back
  expect(await values()).toEqual([1000, 4000, 4000]);
  await slide(page, start, 9.5);
  expect((await values())[1]).toBe(500);
  await page.locator('#btnUndo').click();
  expect(await values()).toEqual([1000, 4000, 4000]);
  // A scene has no file, so there is nothing to start in.
  await page.evaluate(() => { state.selectedId = activeProject().clips[1].id; refreshEditorUI(); });
  await expect(start).toHaveCount(0);
});

test('a sound can start later in its file, lose the silence at its ends, and be split', async ({ page, isMobile }) => {
  await open(page);
  await page.evaluate(() => { const p = activeProject(); p.audioTracks = []; state.timeMs = 1000; });
  await page.locator('#fileInputMedia').setInputFiles(tone(4000, 900, 3050));
  const sound = async (i = 0) => { const a = (await project(page)).audioTracks[i]; return a && [a.startMs, a.srcStartMs || 0, a.durationMs]; };
  await expect.poll(() => sound()).toEqual([1000, 0, 4000]);
  await expect(toast(page)).toHaveText('1 added ✓');
  const start = page.locator('#inspectorBody [data-start] input');
  const length = page.locator('#inspectorBody .slider-row').nth(1).locator('input');
  await expect(length).toHaveAttribute('max', '4');
  await expect(start).toHaveAttribute('max', '3.5');
  await slide(page, start, 1.5);
  expect(await sound()).toEqual([1000, 1500, 2500]);
  await expect(length).toHaveValue('2.5');
  await page.locator('#btnUndo').click();

  await page.locator('#inspectorBody [data-quiet]').click();
  await expect(toast(page)).toHaveText('Trimmed silence');
  expect(await sound()).toEqual([1000, 900, 2200]); // 900 to 3050 ms, in steps of 100
  await page.locator('#inspectorBody [data-quiet]').click();
  await expect(toast(page)).toHaveText('Nothing to trim');
  expect(await sound()).toEqual([1000, 900, 2200]);

  // A sound that is repeated goes on for as long as before.
  await page.evaluate(() => { const a = activeProject().audioTracks[0]; Object.assign(a, { srcStartMs: 0, durationMs: 20000 }); refreshEditorUI(); });
  await page.locator('#inspectorBody [data-quiet]').click();
  expect(await sound()).toEqual([1000, 900, 20000]);
  await page.evaluate(() => { activeProject().audioTracks[0].durationMs = 2200; });

  // Split where the playhead is, and in the middle when it is somewhere else.
  await page.evaluate(() => { const a = activeProject().audioTracks[0]; Object.assign(a, { fadeInMs: 300, fadeOutMs: 400 }); state.timeMs = 1700; refreshEditorUI(); });
  if (isMobile) await page.locator('#btnQuickSplit').click();
  else await page.keyboard.press('s');
  expect([await sound(0), await sound(1)]).toEqual([[1000, 900, 700], [1700, 1600, 1500]]);
  const [a, b] = (await project(page)).audioTracks;
  expect([a.fadeInMs, a.fadeOutMs, b.fadeInMs, b.fadeOutMs]).toEqual([300, 0, 0, 400]);
  expect(await page.evaluate(() => state.selectedId)).toBe(b.id);
  await page.evaluate(() => { state.timeMs = 9000; });
  await page.locator('#btnQuickSplit').click();
  expect([await sound(1), await sound(2)]).toEqual([[1700, 1600, 750], [2450, 2350, 750]]);
  await page.locator('#btnQuickSplit').click(); // shorter than a second
  await expect(toast(page)).toHaveText('Cannot split this clip');
  expect((await project(page)).audioTracks).toHaveLength(3);
});

test('finished exports are listed, and can be shared where the browser can share files', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = await open(page);
  await page.evaluate(() => {
    const p = activeProject();
    p.name = 'My <i>film</i>';
    p.clips = [{ ...p.clips[0], durationMs: 600 }];
    Object.assign(p, { textLayers: [], shapes: [], audioTracks: [] });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => d.files.length === 1 });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { window.sharedFile = [d.files[0].name, d.files[0].size > 0, d.files[0].type]; } });
    refreshEditorUI();
  });
  await page.locator('#btnExportOpen').click();
  await page.locator('#btnEarlierExports').click();
  await expect(page.locator('#modalBody')).toHaveText('No exports yet.');
  await page.keyboard.press('Escape');

  await page.locator('#btnExportOpen').click();
  await page.locator('[data-q="720p"]').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#btnRunExport').click()]);
  await expect(page.locator('#exportDone')).toContainText('File size');
  await page.locator('#btnShareExport').click();
  expect(await page.evaluate(() => /** @type {any} */ (window).sharedFile)).toEqual([download.suggestedFilename(), true, download.suggestedFilename().endsWith('mp4') ? 'video/mp4' : 'video/webm']);
  await page.locator('#btnEarlierExports').click();
  const row = page.locator('#modalBody .list-row');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('My <i>film</i>');
  await expect(row).toContainText(/\d\d\.\d\d\.\d{4} \d\d:\d\d · [\d.]+ (KB|MB)/);
  // Fifty are remembered, the newest first.
  expect(await page.evaluate(() => {
    for (let i = 0; i < 60; i++) rememberExport('n' + i, 5 * 1024 * 1024);
    localStorage.setItem('other', '1');
    return [earlierExports().length, earlierExports()[0].name, fmtSize(5 * 1024 * 1024), fmtSize(2048)];
  })).toEqual([50, 'n59', '5.0 MB', '2 KB']);
  expect(errors).toEqual([]);
});

test('several projects can be chosen and deleted together, but never all of them', async ({ page }) => {
  await open(page);
  await newProject(page);
  await page.locator('#btnNavBack').click();
  await expect(page.locator('.project-card')).toHaveCount(3);
  await page.locator('#btnChooseProjects').click();
  await expect(page.locator('#lblChosen')).toHaveText('0 selected');
  await expect(page.locator('#btnDeleteChosen')).toBeDisabled();
  const cards = page.locator('[data-open]');
  await cards.nth(0).click();
  await cards.nth(2).click();
  await cards.nth(1).click();
  await expect(page.locator('#lblChosen')).toHaveText('3 selected');
  await page.locator('#btnDeleteChosen').click(); // no question: this can't be done
  await expect(toast(page)).toContainText(await page.evaluate(() => t('keepOneProject')));
  await cards.nth(1).click();
  await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(cards.nth(0)).toHaveAttribute('aria-pressed', 'true');

  // Escape leaves without deleting, and the choice is forgotten.
  await page.keyboard.press('Escape');
  await expect(page.locator('#chooseBar')).toBeHidden();
  await expect(page.locator('#btnChooseProjects')).toBeFocused();
  await page.locator('#btnChooseProjects').click();
  await expect(page.locator('#lblChosen')).toHaveText('0 selected');
  await cards.nth(0).click();
  await cards.nth(2).click();
  const stays = await cards.nth(1).getAttribute('data-open');
  let asked = '';
  page.once('dialog', (d) => { asked = d.message(); d.accept(); });
  await page.locator('#btnDeleteChosen').click();
  await expect(page.locator('.project-card')).toHaveCount(1);
  expect(asked).toBe('Delete the chosen projects (2)? This cannot be undone.');
  await expect(page.locator('#homeTools')).toBeVisible();
  await page.reload();
  expect(await page.evaluate(() => state.projects.map((p) => p.id))).toEqual([stays]);
});

test('there is room to search for projects, in every language and on narrow phones', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phones only');
  await open(page);
  await page.locator('#btnNavBack').click();
  for (const width of [320, 360, 412]) {
    await page.setViewportSize({ width, height: 780 });
    for (const lang of ['he', 'en', 'es', 'fr', 'de']) {
      await page.evaluate((l) => { state.lang = l; applyThemeAndLocale(); }, lang);
      expect((await page.locator('.search').boundingBox()).width, `${lang} ${width}`).toBeGreaterThanOrEqual(144);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${lang} ${width}`).toBe(true);
    }
  }
});

test('the first own picture takes the place of the scene a new project starts with, unless it was edited', async ({ page }) => {
  await open(page);
  await newProject(page);
  expect((await project(page)).clips).toMatchObject([{ type: 'scene', starter: true }]);
  const photo = await picture(page, 'one.png', plain('#00A000'));
  await page.locator('#fileInputMedia').setInputFiles(tone(600, 0, 600)); // a sound leaves it there
  await expect.poll(async () => (await project(page)).audioTracks.length).toBe(1);
  expect((await project(page)).clips).toHaveLength(1);
  await page.locator('#fileInputMedia').setInputFiles([photo, { ...photo, name: 'two.png' }]);
  await expect.poll(async () => (await project(page)).clips.map((c) => c.name)).toEqual(['one.png', 'two.png']);
  await page.locator('#btnUndo').click();
  expect((await project(page)).clips).toMatchObject([{ type: 'scene', starter: true }]);
  await page.evaluate(() => { activeProject().clips[0].filter = 'noir'; });
  await page.locator('#fileInputMedia').setInputFiles(photo);
  await expect.poll(async () => (await project(page)).clips.map((c) => c.type)).toEqual(['scene', 'image']);
});

test('Magic Edit asks for photos and videos when the project has none, and goes on with them', async ({ page }) => {
  const errors = await open(page);
  await newProject(page);
  await shelf(page, 'media');
  await page.locator('#btnMagicEdit').click();
  const photo = await picture(page, 'one.png', plain('#00A000'));
  await pick(page, page.locator('#btnMagicFiles'), [photo, { ...photo, name: 'two.png' }]);
  await expect(page.locator('#btnMagicFiles')).toHaveCount(0);
  await expect(page.locator('#modalBody .hint').first()).toHaveText(await page.evaluate(() => t('magicIntro')));
  await page.locator('.magic-card[data-magic="calm"]').click();
  await expect(page.locator('#modalBackdrop')).toBeHidden();
  expect((await project(page)).clips.map((c) => c.type)).toEqual(['image', 'image']);
  expect(errors).toEqual([]);
});

test('a photo shows on the timeline and in the looks as soon as it is there', async ({ page }) => {
  await open(page);
  await newProject(page);
  await page.locator('#fileInputMedia').setInputFiles(await picture(page, 'one.png', plain('#00A000')));
  await expect.poll(() => page.evaluate(() => { const c = activeProject().clips.at(-1); return c.type === 'image' && clipThumbs.has('img:' + c.imgKey); })).toBe(true);
  await expect.poll(() => page.evaluate(() => { const cv = document.querySelector('#inspectorBody [data-look="none"] canvas'); return cv && cv.getContext('2d').getImageData(56, 60, 1, 1).data[1]; })).toBeGreaterThan(140);
});

test('the light theme is there from the start: nothing fades in from the dark', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('novacut_theme', 'light');
    window.faded = [];
    document.addEventListener('transitionrun', (e) => { if (/color/.test(e.propertyName)) window.faded.push(`${e.target.id || e.target.className} ${e.propertyName}`); });
  });
  for (let i = 0; i < 2; i++) {
    await page.goto('/app/');
    await expect(page.locator('#viewEditor')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => /** @type {any} */ (window).faded)).toEqual([]);
  }
});

test('every icon and text the code asks for is there, in every language', async ({ page, isMobile }) => {
  test.skip(isMobile, 'once is enough');
  await open(page);
  const dir = path.join(__dirname, '../app');
  const code = fs.readdirSync(path.join(dir, 'js')).filter((f) => f !== 'icons.js').map((f) => fs.readFileSync(path.join(dir, 'js', f), 'utf8')).concat(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')).join('\n');
  const icons = [...code.matchAll(/\bicon\('([a-z0-9-]+)'\)|data-icon="([a-z0-9-]+)"/g)].map((m) => m[1] || m[2]).concat(await page.evaluate(() => Object.values(SHAPE_ICONS)));
  expect(icons.length).toBeGreaterThan(60);
  expect(await page.evaluate((names) => names.filter((n) => !ICONS[n]), icons)).toEqual([]);
  const keys = [...new Set([...code.matchAll(/\bt\('([\w-]+)'\)/g)].map((m) => m[1]))];
  expect(keys.length).toBeGreaterThan(150);
  expect(await page.evaluate((names) => ['he', 'en', 'es', 'fr', 'de'].flatMap((lang) => names.filter((k) => !I18N[lang][k]).map((k) => `${lang}: ${k}`)), keys)).toEqual([]);
});

test('every font of a title comes with the editor, also in an export', async ({ page }) => {
  await open(page);
  const used = await page.evaluate(async () => {
    const p = activeProject();
    p.textLayers = ['serif', 'mono', 'display'].map((font, i) => ({ ...p.textLayers[0], id: 'f' + i, text: 'Hello \u05E9\u05DC\u05D5\u05DD', font }));
    await loadTitleFonts(p);
    return [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/['"]/g, ''));
  });
  for (const family of ['Frank Ruhl Libre', 'JetBrains Mono', 'Anton', 'Heebo']) expect(used).toContain(family);
});

test('a title that mixes Hebrew and English reads the same in the preview and in an export', async ({ page }) => {
  await open(page);
  const same = await page.evaluate(() => {
    const p = activeProject();
    const picture = (canvas) => {
      Object.assign(canvas, { width: 360, height: 640 });
      const ctx = canvas.getContext('2d');
      drawTextLayer(ctx, { ...p.textLayers[0], text: '\u05E9\u05DC\u05D5\u05DD Hello\nHello \u05E9\u05DC\u05D5\u05DD', animIn: 'none', animOut: 'none', durationMs: 3000 }, 1000, 360, 640, false);
      return canvas.toDataURL();
    };
    // The preview takes its direction from the page, the canvas of an export is not on one.
    document.documentElement.dir = 'rtl';
    const shown = document.body.appendChild(document.createElement('canvas'));
    return picture(shown) === picture(document.createElement('canvas'));
  });
  expect(same).toBe(true);
});

test('a logo that was chosen in another tab is known here too, and stays', async ({ page, context }) => {
  await open(page);
  const other = await context.newPage();
  await other.goto('/app/');
  await expect(other.locator('#viewEditor')).toBeVisible();
  const key = await other.evaluate(async () => {
    const cv = Object.assign(document.createElement('canvas'), { width: 40, height: 40 });
    cv.getContext('2d').fillRect(0, 0, 40, 40);
    await setBrandLogo(new File([await new Promise((res) => cv.toBlob(res, 'image/png'))], 'logo.png', { type: 'image/png' }));
    return state.brand.logoKey;
  });
  await expect.poll(() => page.evaluate(() => state.brand.logoKey)).toBe(key);
  await shelf(page, 'brand');
  await page.locator('#btnApplyBrandKit').click();
  expect(await other.evaluate(() => JSON.parse(localStorage.getItem('novacut_brands')).list[0].logoKey)).toBe(key);
});

test('the first own picture is seen even if the playhead was further on', async ({ page }) => {
  await open(page);
  await newProject(page);
  await page.evaluate(() => { state.timeMs = 4000; });
  const photo = await picture(page, 'red.png', plain('#C00000'), 180, 320);
  await page.locator('#fileInputMedia').setInputFiles(photo);
  await expect.poll(async () => (await project(page)).clips.map((c) => c.type)).toEqual(['image']);
  expect(await page.evaluate(() => state.timeMs)).toBe(0);
});

test('karaoke starts on the side where its line starts', async ({ page }) => {
  await open(page);
  const lit = await page.evaluate(() => {
    const p = activeProject();
    p.clips = [newMediaClip('color', { name: 'Black' }, { src: '#000000', durationMs: 4000, transitionIn: 'none' })];
    p.shapes = [];
    const cv = document.createElement('canvas');
    return ['Hello \u05E9\u05DC\u05D5\u05DD', '\u05E9\u05DC\u05D5\u05DD Hello'].map((text) => {
      p.textLayers = [{ id: 't', text, startMs: 0, durationMs: 4000, posX: 0.5, posY: 0.5, sizeSp: 40, color: '#FF0000', bgColor: 'transparent', font: 'sans', animIn: 'karaoke', animOut: 'none' }];
      renderPreviewFrame({ canvas: cv, clean: true, scale: 1, timeMs: 1000 });
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      const red = [0, 0];
      for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 60) red[(i / 4) % cv.width < cv.width / 2 ? 0 : 1]++;
      return red[0] > red[1] ? 'left' : 'right';
    });
  });
  expect(lit).toEqual(['left', 'right']);
});
