// @ts-check
// Taking hold of what is on the preview: moving, resizing, turning, writing in place, and the keyframes and blending of every layer.
const { test, expect } = require('@playwright/test');

async function open(page, lang = 'en') {
  await page.addInitScript((l) => { if (!sessionStorage.started) { localStorage.clear(); localStorage.setItem('novacut_lang', l); sessionStorage.started = '1'; } }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.load(textFont({}, 30), 'אa');
    const p = activeProject();
    Object.assign(p, { outW: 1080, outH: 1920, audioTracks: [], clips: [], textLayers: [], shapes: [], markers: [] });
    p.clips = [
      Object.assign(newMediaClip('color', { name: 'back' }, { durationMs: 6000, transitionIn: 'none' }, {}), { id: 'back', src: '#808080' }),
      Object.assign(newMediaClip('color', { name: 'small' }, { durationMs: 6000, transitionIn: 'none' }, {}), { id: 'small', src: '#FF0000', pip: true, startMs: 0 })
    ];
    p.textLayers = [{ id: 'title', text: 'שלום NovaCut 2027!', startMs: 0, durationMs: 4000, posX: 0.5, posY: 0.3, sizeSp: 30, color: '#FFFFFF', bgColor: 'transparent' }];
    p.shapes = [{ id: 'box', shape: 'rect', startMs: 0, durationMs: 4000, posX: 0.5, posY: 0.6, size: 0.3, color: '#00FF00', filled: true }];
    relayoutMainClips(p);
    clearUndo();
    Object.assign(state, { timeMs: 1000, selectedType: null, selectedId: null, playing: false });
    saveProjects();
    refreshEditorUI();
  });
}
const item = (page, id) => page.evaluate((x) => { const p = activeProject(); return JSON.parse(JSON.stringify([...p.clips, ...p.textLayers, ...p.shapes].find((i) => i.id === x))); }, id);
/** A place on the screen for a place in the frame, given as 0 to 1. */
const at = (page, x, y) => page.evaluate(([u, v]) => { const r = document.getElementById('previewCanvas').getBoundingClientRect(); return [r.left + u * r.width, r.top + v * r.height]; }, [x, y]);
/** The places of the handles of what is selected, from 0 to 1. */
const handles = (page) => page.evaluate(() => {
  const p = activeProject();
  const { w, h } = previewSize(p);
  const box = selectedOnStage(p, state.timeMs);
  const part = ([x, y]) => [x / w, y / h];
  return { corner: part(cornerOf(box, 1, 1)), turn: part(turnHandle(box, w, h)), center: [box.cx / w, box.cy / h] };
});
async function drag(page, from, to) {
  await page.mouse.move(...(await at(page, from[0], from[1])));
  await page.mouse.down();
  await page.mouse.move(...(await at(page, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2)), { steps: 3 });
  await page.mouse.move(...(await at(page, to[0], to[1])), { steps: 3 });
  await page.mouse.up();
}

test('a title is moved, resized and turned on the preview, each as one step of undo', async ({ page }) => {
  await open(page);
  await drag(page, [0.5, 0.3], [0.5, 0.45]);
  const moved = await item(page, 'title');
  expect(moved.posX).toBe(0.5); // it stays on the middle line
  expect(moved.posY).toBeCloseTo(0.45, 1);

  let h = await handles(page);
  await drag(page, h.corner, [h.center[0] + (h.corner[0] - h.center[0]) * 1.5, h.center[1] + (h.corner[1] - h.center[1]) * 1.5]);
  const big = await item(page, 'title');
  expect(big.sizeSp).toBeGreaterThan(40);
  expect(big.sizeSp).toBeLessThan(50);

  await page.evaluate(() => { edit('updateText', { textId: 'title', sizeSp: 20 }); });
  h = await handles(page);
  await drag(page, h.turn, [Math.min(0.97, h.center[0] + 0.25), h.center[1]]);
  expect((await item(page, 'title')).rotation).toBe(90); // straight is easy to hit

  expect(await page.evaluate(() => state.undoStack.length)).toBe(4);
  await page.evaluate(() => { undo(); undo(); undo(); undo(); });
  expect(await item(page, 'title')).toMatchObject({ posY: 0.3, sizeSp: 30 });
});

test('a double click writes in a title where it stands, in Hebrew from the right', async ({ page }) => {
  await open(page, 'he');
  const [x, y] = await at(page, 0.5, 0.3);
  await page.mouse.dblclick(x, y);
  const field = page.locator('#stageText');
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('dir', 'rtl');
  await field.fill('שיעור 12 - part two');
  const inside = await page.evaluate(() => { const f = document.getElementById('stageText').getBoundingClientRect(); const c = document.getElementById('previewCanvas').getBoundingClientRect(); return Math.abs((f.left + f.right) / 2 - (c.left + c.right) / 2) < 3 && f.top > c.top && f.bottom < c.bottom; });
  expect(inside).toBe(true);
  await field.press('Escape');
  await expect(field).toHaveCount(0);
  expect((await item(page, 'title')).text).toBe('שיעור 12 - part two');
  await page.evaluate(() => undo());
  expect((await item(page, 'title')).text).toBe('שלום NovaCut 2027!');

  // Left empty, it would be nowhere: what was there comes back.
  await page.mouse.dblclick(x, y);
  await field.fill('');
  await field.press('Escape');
  expect((await item(page, 'title')).text).toBe('שלום NovaCut 2027!');
});

test('a small picture leaves its corner when it is dragged, without a jump, and can go back', async ({ page }) => {
  await open(page);
  const places = () => page.evaluate(() => { const p = activeProject(); const c = p.clips.find((x) => x.id === 'small'); const b = boxOnStage(p, 'clip', c, 1000); const s = previewSize(p); return [b.cx / s.w, b.cy / s.h]; });
  const [cx, cy] = await places();
  await drag(page, [cx, cy], [cx - 0.3, cy - 0.3]);
  const clip = await item(page, 'small');
  expect(clip.pipCorner).toBe(5);
  const [nx, ny] = await places();
  expect(nx).toBeCloseTo(cx - 0.3, 1);
  expect(ny).toBeCloseTo(cy - 0.3, 1);
  // What is drawn is where the box is.
  const red = await page.evaluate(([x, y]) => {
    const canvas = document.createElement('canvas');
    const { w, h } = previewSize(activeProject());
    Object.assign(canvas, { width: w, height: h });
    renderPreviewFrame({ canvas, scale: 1, clean: true, timeMs: 1000 });
    return [...canvas.getContext('2d').getImageData(Math.round(x * w), Math.round(y * h), 1, 1).data].slice(0, 3);
  }, [nx - 0.1, ny - 0.1]);
  expect(red).toEqual([255, 0, 0]);
  await page.evaluate(() => undo());
  expect((await item(page, 'small')).pipCorner).toBe(0);
  await page.evaluate(() => { edit('updateClip', { clipId: 'small', pipCorner: 5 }); edit('updateClip', { clipId: 'small', pipCorner: 3 }); });
  expect(await item(page, 'small')).toMatchObject({ pipCorner: 3, posX: 0, posY: 0, scale: 1 });
});

test('the keyboard moves, resizes and turns what is selected, and a run of presses is one undo', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { Object.assign(state, { selectedType: 'shape', selectedId: 'box' }); refreshEditorUI(); });
  await page.locator('#previewCanvas').focus();
  for (const key of ['ArrowRight', 'ArrowRight', 'Shift+ArrowUp', '+', ']']) await page.keyboard.press(key);
  const box = await item(page, 'box');
  expect(box.posX).toBeCloseTo(0.52, 5);
  expect(box.posY).toBeCloseTo(0.55, 5);
  expect(box.size).toBeCloseTo(0.315, 3);
  expect(box.rotation).toBe(1);
  await page.evaluate(() => undo());
  expect(await item(page, 'box')).toMatchObject({ posX: 0.5, posY: 0.6, size: 0.3 });
});

test('a title moves between keyframes that are set by dragging, with the chosen easing', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { Object.assign(state, { selectedType: 'text', selectedId: 'title', timeMs: 0 }); refreshEditorUI(); });
  await page.locator('#inspectorBody [data-key]').click();
  await page.evaluate(() => { state.timeMs = 2000; refreshEditorUI(); });
  await drag(page, [0.5, 0.3], [0.5, 0.8]);
  const two = await item(page, 'title');
  expect(two.keyframes.map((k) => k.t)).toEqual([0, 2000]);
  expect(two.posY).toBe(0.3); // only this moment changed
  const half = () => page.evaluate(() => { const tl = activeProject().textLayers[0]; return (clipPose(tl, 1000).posY - 0.3) / (tl.keyframes[1].posY - 0.3); });
  expect(await half()).toBeCloseTo(0.5, 5);
  await page.evaluate(() => { state.timeMs = 500; refreshEditorUI(); });
  for (const [ease, part] of /** @type {[string, number][]} */ ([['in', 0.125], ['out', 0.875], ['hold', 0], ['back', 1.0875], ['smooth', 0.5]])) {
    await page.locator('#pickEase').selectOption(ease);
    expect(await half()).toBeCloseTo(part, 3);
  }
  // Moving the title as a whole takes all of its way along.
  await page.evaluate(() => edit('updateText', { textId: 'title', posX: 0.7 }));
  expect((await item(page, 'title')).keyframes.map((k) => k.posX)).toEqual([0.7, 0.7]);
});

test('a cut in the middle of an eased movement is not seen', async ({ page }) => {
  await open(page);
  const gaps = await page.evaluate(() => ['in', 'out', 'back', 'smooth', 'hold'].map((ease) => {
    const c = { id: 'x', startMs: 0, durationMs: 3000, posX: 0, keyframes: [{ t: 500, posX: 0, posY: 0, scale: 1, rotation: 0, opacity: 1, ease }, { t: 2500, posX: 1, posY: 0, scale: 2, rotation: 0, opacity: 1 }] };
    const [a, b] = [JSON.parse(JSON.stringify(c)), JSON.parse(JSON.stringify(c))];
    sliceKeyframes(a, 0, 1300);
    sliceKeyframes(b, 1300, 3000);
    let gap = 0;
    for (let ms = 0; ms < 3000; ms += 20) gap = Math.max(gap, Math.abs(clipPose(c, ms).posX - (ms < 1300 ? clipPose(a, ms) : clipPose(b, ms - 1300)).posX));
    return gap;
  }));
  gaps.forEach((gap) => expect(gap).toBeLessThan(0.01));
});

test('blending mixes a layer with what is under it, the same in the preview and in a clean frame', async ({ page }) => {
  await open(page);
  const seen = await page.evaluate(() => {
    const { w, h } = previewSize(activeProject());
    const pixel = (blend) => {
      edit('updateShape', { shapeId: 'box', blend });
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width: w, height: h });
      renderPreviewFrame({ canvas, scale: 1, clean: true, timeMs: 1000 });
      return [...canvas.getContext('2d').getImageData(Math.round(w / 2), Math.round(h * 0.6), 1, 1).data].slice(0, 3);
    };
    return { normal: pixel('normal'), multiply: pixel('multiply'), screen: pixel('screen'), difference: pixel('difference') };
  });
  expect(seen).toEqual({ normal: [0, 255, 0], multiply: [0, 128, 0], screen: [128, 255, 128], difference: [128, 127, 128] });
});

test('speeds go from 0.1 to 8, and say when they are silent', async ({ page, isMobile }) => {
  test.skip(isMobile, 'once is enough');
  await open(page);
  const result = await page.evaluate(() => {
    Object.assign(activeProject().clips[0], { type: 'video', mediaKey: 'none', sourceDurationMs: 6000 });
    Object.assign(state, { selectedType: 'clip', selectedId: 'back', activeClipTab: 'speed' });
    const out = [0.1, 1, 8].map((speed) => { edit('setClipSpeed', { clipId: 'back', speed }); refreshEditorUI(); const c = activeProject().clips[0]; return [c.durationMs, clipVolume(c, 1) > 0, document.querySelector('#inspectorBody').textContent.includes(t('speedSilent'))]; });
    return out;
  });
  expect(result).toEqual([[60000, false, true], [6000, true, false], [750, false, true]]);
});
