// @ts-check
// A person without the background, with the real model on a video of a drawn person.
const { test, expect } = require('@playwright/test');
const { drawnPerson } = require('./drawn-person');

async function open(page, lang = 'he') {
  await page.addInitScript((l) => { if (!sessionStorage.open) { sessionStorage.open = 1; localStorage.clear(); localStorage.setItem('novacut_lang', l); } }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(drawnPerson);
}

/** A person in front of a wall with stripes. */
const film = (page, seconds = 1) => page.evaluate(async (s) => {
  const file = await window.drawnVideo(640, 360, s, 10, (ctx) => {
    ctx.fillStyle = '#304050';
    ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = '#C9A86A';
    for (let i = 0; i < 9; i++) ctx.fillRect(i * 75 + 10, 20, 45, 250);
    window.drawPerson(ctx, 320, 165, 60);
  });
  const p = activeProject();
  Object.assign(p, { clips: [], textLayers: [], shapes: [], audioTracks: [], markers: [], outW: 1920, outH: 1080 });
  await importMediaFiles([file]);
  clearUndo();
  return activeProject().clips[0].id;
}, seconds);

/** Colors of a frame as it is exported, at places given in parts of it. */
const colors = (page, places, ms = 400) => page.evaluate(async ([list, at]) => {
  const canvas = await pictureAt(activeProject(), at, 360);
  const ctx = canvas.getContext('2d');
  return list.map(([x, y]) => [...ctx.getImageData(Math.round(x * canvas.width), Math.round(y * canvas.height), 1, 1).data.slice(0, 3)]);
}, [places, ms]);
const FACE = [0.5, 0.46];
const WALL = [0.87, 0.3];
const STRIPE = [201, 168, 106];
const near = (color, [r, g, b], most = 30) => expect(Math.max(Math.abs(color[0] - r), Math.abs(color[1] - g), Math.abs(color[2] - b)), `${color} is about ${[r, g, b]}`).toBeLessThan(most);

test('what is behind a person is replaced from the panel, and the preview and the exported video show the same', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the panel is the same');
  test.setTimeout(120_000);
  await open(page);
  const id = await film(page);
  const [face, wall] = await colors(page, [FACE, WALL]);
  near(wall, STRIPE);
  await page.evaluate((clipId) => { Object.assign(state, { selectedType: 'clip', selectedId: clipId, activeClipTab: 'effects', timeMs: 400 }); refreshEditorUI(); }, id);
  await page.locator('#backChoices [data-value="color"]').click();
  await expect.poll(() => page.evaluate(() => isCutOut(activeProject().clips[0])), { timeout: 60_000 }).toBe(true);
  await expect(page.locator('#btnCutOut')).toHaveCount(0);
  const [sameFace, blue] = await colors(page, [FACE, WALL]);
  near(sameFace, face);
  near(blue, [0x10, 0x18, 0x27]);
  // The preview, which plays the file instead of decoding it.
  const preview = () => page.evaluate((places) => {
    renderPreviewFrame();
    const canvas = document.getElementById('previewCanvas');
    return places.map(([x, y]) => [...canvas.getContext('2d').getImageData(Math.round(x * canvas.width), Math.round(y * canvas.height), 1, 1).data.slice(0, 3)]);
  }, [FACE, WALL]);
  await expect.poll(async () => (await preview())[1][2]).toBeLessThan(0x40);
  await expect.poll(async () => (await preview())[1][0]).toBeLessThan(0x30);
  near((await preview())[0], face);
  // One press of undo, and the wall is back.
  await page.evaluate(() => undo());
  near((await colors(page, [WALL]))[0], wall);
});

test('an export finds the people that were not found yet, and a title stands behind them', async ({ page, isMobile }) => {
  test.skip(isMobile, 'there is no screen in this');
  test.setTimeout(120_000);
  await open(page);
  await film(page);
  const place = [FACE, [0.7, 0.46]];
  const [face] = await colors(page, place);
  await page.evaluate(() => {
    edit('addText', { text: '████████████', startMs: 0, durationMs: 1000, posX: 0.5, posY: 0.46, sizeSp: 60, color: '#00FF00', animIn: 'none', fx: 'none', behind: true });
  });
  // Nobody is known yet: the title is there, in front.
  near((await colors(page, place))[0], [0, 255, 0], 40);
  const stages = await page.evaluate(async () => {
    const seen = [];
    const video = await makeVideo(activeProject(), 360, false, { signal: new AbortController().signal, onProgress: () => {}, onStage: (x) => seen.push(x) });
    window.made = video;
    return seen;
  });
  expect(stages).toEqual(['cutoutLooking', 'exporting', 'exportFinishing']);
  const shown = await page.evaluate(async (places) => {
    const v = Object.assign(document.createElement('video'), { muted: true, src: URL.createObjectURL(window.made) });
    await new Promise((resolve) => { v.onloadeddata = resolve; });
    await new Promise((resolve) => { v.onseeked = resolve; v.currentTime = 0.5; });
    const canvas = Object.assign(document.createElement('canvas'), { width: v.videoWidth, height: v.videoHeight });
    const ctx = canvas.getContext('2d');
    ctx.drawImage(v, 0, 0);
    return places.map(([x, y]) => [...ctx.getImageData(Math.round(x * canvas.width), Math.round(y * canvas.height), 1, 1).data.slice(0, 3)]);
  }, place);
  near(shown[0], face, 45);
  near(shown[1], [0, 255, 0], 60);
});

test('blurred, replaced with a picture, and gone in a picture in picture, and only what is new is looked at', async ({ page, isMobile }) => {
  test.skip(isMobile, 'there is no screen in this');
  test.setTimeout(120_000);
  await open(page, 'en');
  const id = await film(page, 4);
  const [face] = await colors(page, [FACE]);
  const result = await page.evaluate(async (clipId) => {
    edit('trimItem', { itemId: clipId, edge: 'end', durationMs: 1000 });
    const first = edit('setBackground', { clipId, back: 'blur', blur: 1 }).results[0];
    const looked = [await callAgentTool('cutOutPeople'), await callAgentTool('cutOutPeople')];
    const key = activeProject().clips[0].mediaKey;
    const parts = () => Object.keys(cutouts.get(key).head.parts).length;
    const before = parts();
    edit('trimItem', { itemId: clipId, edge: 'end', durationMs: 3000 });
    const more = await callAgentTool('cutOutPeople');
    return { first, looked, before, after: parts(), more };
  }, id);
  expect(result.first).toEqual({ ready: false });
  expect(result.looked).toMatchObject([{ ok: true, looked: 1, left: [] }, { ok: true, looked: 0, needed: 1, left: [] }]);
  expect(result.more).toMatchObject({ looked: 1, left: [] });
  expect(result.after).toBeGreaterThan(result.before);
  // Between two stripes the light ones shine in, and the face is as sharp as it was.
  const [between, same] = await colors(page, [[0.93, 0.3], FACE]);
  expect(between[0]).toBeGreaterThan(90);
  near(same, face);
  const moved = await page.evaluate(async (clipId) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#20A040';
    ctx.fillRect(0, 0, 64, 64);
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve); });
    await keepImage('green', new File([blob], 'hills.png', { type: 'image/png' }), URL.createObjectURL(blob));
    edit('setBackground', { clipId, back: 'image', mediaKey: 'green' });
    edit('setClipPose', { clipId, posX: 0.8 });
    return { assets: assetsOf(activeProject()).map((a) => [a.mediaKey === 'green' ? 'green' : 'film', a.kind]), used: isMediaKeyUsed('green') };
  }, id);
  expect(moved).toEqual({ assets: [['film', 'video'], ['green', 'image']], used: true });
  const [left, moving] = await colors(page, [[0.05, 0.5], [0.9, 0.46]]); // the picture stays where it is, and the person moved
  near(left, [0x20, 0xA0, 0x40]);
  near(moving, face);
  // In a small picture, what is under it is seen around the person.
  await page.evaluate((clipId) => {
    edit('addClip', { type: 'color', color: '#3040C0', durationMs: 3000 });
    edit('setClipPose', { clipId, posX: 0 });
    edit('updateClip', { clipId, pip: true, pipCorner: 3 });
    edit('setBackground', { clipId, back: 'none' });
  }, id);
  const p = await page.evaluate(() => { const { w, h } = previewSize(activeProject()); return cornerPlace(3, w, h); });
  const inside = (x, y) => [0.5 + p.posX / 2 + (x - 0.5) * 0.36, 0.5 + p.posY / 2 + (y - 0.5) * 0.36];
  const [small, around] = await colors(page, [inside(...FACE), inside(0.9, 0.9)]);
  expect(small[0]).toBeGreaterThan(150);
  near(around, [0x30, 0x40, 0xC0]);
  // Taking the picture out of the project gives the clip its own background back, and doesn't delete it.
  const after = await page.evaluate((clipId) => {
    edit('setBackground', { clipId, back: 'image', mediaKey: 'green' });
    edit('removeAsset', { mediaKey: 'green' });
    return activeProject().clips.find((c) => c.id === clipId).back;
  }, id);
  expect(after).toBeUndefined();
});

test('what was found stays after a reload, goes into a backup, and goes away with the recording', async ({ page, isMobile }) => {
  test.skip(isMobile, 'there is no screen in this');
  test.setTimeout(120_000);
  await open(page);
  const id = await film(page);
  await page.evaluate(async (clipId) => {
    edit('setBackground', { clipId, back: 'color', color: '#F4EFE6' });
    await callAgentTool('cutOutPeople');
  }, id);
  await page.reload();
  await expect(page.locator('#viewEditor')).toBeVisible();
  near((await colors(page, [WALL]))[0], [0xF4, 0xEF, 0xE6]);
  const copy = await page.evaluate(async () => {
    const { blob } = await buildBackup(activeProject());
    const proj = await importBackup(new File([blob], 'a.novacut'));
    const key = proj.clips[0].mediaKey;
    const ready = (await clipsNotCutOut(proj)).length === 0;
    const kept = !!(await MediaDB.get(CUTOUT_KEY + key));
    state.projects = state.projects.filter((x) => x !== proj);
    deleteUnusedMediaKey(key);
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    return { own: key !== activeProject().clips[0].mediaKey, ready, kept, after: !!(await MediaDB.get(CUTOUT_KEY + key)) };
  });
  expect(copy).toEqual({ own: true, ready: true, kept: true, after: false });
});

test('outlines are packed without a change that can be seen, and a damaged file is looked at again', async ({ page, isMobile }) => {
  test.skip(isMobile, 'there is no screen in this');
  await open(page);
  const result = await page.evaluate(async () => {
    const list = Array.from({ length: 4 }, (_, n) => Uint8Array.from({ length: 200 }, (_x, i) => (i * 7 + n * 31) % 256));
    const packed = await packOutlines(list);
    const all = await unpackOutlines(new Blob([packed]), 200);
    registerMedia(`${CUTOUT_KEY}bad`, new Blob(['nothing of use']));
    await loadCutout('bad');
    return { most: Math.max(...list.flatMap((one, n) => [...one].map((v, i) => Math.abs(v - all[n * 200 + i])))), bad: cutouts.get('bad').head };
  });
  expect(result.most).toBeLessThanOrEqual(8);
  expect(result.bad).toBe(null);
});
