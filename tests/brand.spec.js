// @ts-check
// Brand kits: several of them, kept on the device, and everything in a video that follows the one it was given.
const { test, expect } = require('@playwright/test');

const KIT = { name: 'מרכז הלימוד', speaker: 'הרב כהן', role: 'שיעור יומי, 20 דקות', phone: '02-555-0100', website: 'example.org', social: '@limud', ending: 'נתראה בשיעור הבא!', main: '#6366F1', text: '#FFF7E6', back: '#0F172A', font: 'serif', captions: 'box', logoCorner: 'topLeft', logoSize: 0.2 };

async function open(page, lang = 'he') {
  await page.addInitScript((l) => { if (!sessionStorage.started) { localStorage.clear(); localStorage.setItem('novacut_lang', l); sessionStorage.started = '1'; } }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(async (kit) => {
    await document.fonts.load(textFont({ font: 'serif' }, 30), 'אa');
    const cv = Object.assign(document.createElement('canvas'), { width: 200, height: 100 });
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#E00000';
    ctx.fillRect(0, 0, 200, 100);
    await setBrandLogo(new File([await new Promise((res) => cv.toBlob(res, 'image/png'))], 'logo.png', { type: 'image/png' }));
    Object.assign(state.brand, kit);
    saveBrand();
    const p = activeProject();
    Object.assign(p, { outW: 1080, outH: 1920, audioTracks: [], shapes: [], markers: [], textLayers: [
      { id: 'box', text: 'כותרת 12', startMs: 0, durationMs: 2000, posX: 0.5, posY: 0.2, sizeSp: 30, color: '#FFFFFF', bgColor: '#FF0000' },
      { id: 'bright', text: 'חשוב', startMs: 0, durationMs: 2000, posX: 0.5, posY: 0.3, sizeSp: 30, color: '#FFD60A', bgColor: 'transparent' },
      Object.assign(captionLayer(0, 1000, 'שלום לכולם'), { id: 'cap' })
    ] });
    p.clips = [Object.assign(newMediaClip('color', { name: 'a' }, { durationMs: 5000, transitionIn: 'none' }, {}), { id: 'a', src: '#00C000' })];
    relayoutMainClips(p);
    clearUndo();
    saveProjects();
    refreshEditorUI();
  }, KIT);
}
const project = (page) => page.evaluate(() => JSON.parse(JSON.stringify(activeProject())));
const shelf = (page, name, isMobile) => page.locator(isMobile ? `#dockBtn${name[0].toUpperCase()}${name.slice(1)}` : `[data-shelf="${name}"]`).click();

test('one press gives a video its brand, a second one only updates it, and one undo takes it all back', async ({ page, isMobile }) => {
  await open(page);
  const before = await project(page);
  await shelf(page, 'brand', isMobile);
  await page.locator('#btnApplyBrandKit').click();
  await expect.poll(async () => (await project(page)).brand?.main).toBe('#6366F1');
  let p = await project(page);
  const by = (id) => p.textLayers.find((x) => x.id === id);
  expect(by('box')).toMatchObject({ bgColor: '#6366F1', color: '#FFFFFF', font: 'serif' });
  expect(by('bright')).toMatchObject({ color: '#6366F1', font: 'serif' });
  expect(by('cap')).toMatchObject({ bgColor: '#6366F1', font: 'serif', stroke: 0 });
  const part = (name) => [...p.textLayers, ...p.clips].filter((x) => x.part === name);
  expect(part('brandName').map((x) => x.text)).toEqual(['הרב כהן', 'שיעור יומי, 20 דקות']);
  expect(part('brandEnd').filter((x) => x.text).map((x) => x.text.replace('\n', ' '))).toEqual(['מרכז הלימוד', 'נתראה בשיעור הבא!', '02-555-0100', 'example.org', '@limud']);
  expect(part('brandLogo')).toMatchObject([{ startMs: 0, durationMs: 5000, pip: true }]);
  expect(part('brandLogo')[0].posX).toBeLessThan(-0.5);
  expect(part('brandLogo')[0].posY).toBeLessThan(-0.5);
  const count = [p.clips.length, p.textLayers.length];

  // The logo is seen in its corner, and the end slide has the background of the brand.
  const pixel = (x, y, ms) => page.evaluate(async ([u, v, at]) => {
    await mediaUrl(state.brand.logoKey);
    const canvas = document.createElement('canvas');
    const size = previewSize(activeProject());
    Object.assign(canvas, { width: size.w, height: size.h });
    renderPreviewFrame({ canvas, scale: 1, clean: true, timeMs: at });
    return [...canvas.getContext('2d').getImageData(Math.round(u * size.w), Math.round(v * size.h), 1, 1).data].slice(0, 3);
  }, [x, y, ms]);
  await expect.poll(() => pixel(0.15, 0.075, 3000)).toEqual([224, 0, 0]);
  expect(await pixel(0.85, 0.075, 3000)).toEqual([0, 192, 0]);
  expect(await pixel(0.05, 0.95, 7000)).toEqual([15, 23, 42]);

  await page.evaluate(() => { state.brand.main = '#10B981'; });
  await page.locator('#btnApplyBrandKit').click();
  await expect.poll(async () => (await project(page)).brand.main).toBe('#10B981');
  p = await project(page);
  expect([p.clips.length, p.textLayers.length]).toEqual(count);
  await page.evaluate(() => { undo(); undo(); });
  expect(await project(page)).toEqual(before);
});

test('what is added later follows the brand: titles, captions, a question and the clips before the end slide', async ({ page }) => {
  await open(page);
  const p = await page.evaluate(() => {
    edit('applyBrand', {});
    edit('addText', { text: 'חדש', startMs: 0, durationMs: 1000 });
    edit('addCaptions', { captions: [{ text: 'עוד אחת', startMs: 2000, durationMs: 800 }] });
    edit('addQuestionCard', { text: 'מה עושים?', from: 'talk', startMs: 1000 });
    edit('addClip', { type: 'color', color: '#112233', durationMs: 2000 });
    return JSON.parse(JSON.stringify(activeProject()));
  });
  expect(p.textLayers.find((x) => x.text === 'חדש')).toMatchObject({ color: '#FFF7E6', font: 'serif' });
  expect(p.textLayers.find((x) => x.text === 'עוד אחת')).toMatchObject({ bgColor: '#6366F1', font: 'serif' });
  expect(p.textLayers.find((x) => x.card)).toMatchObject({ accent: '#6366F1' });
  // The end slide is still the last one, with its words, and the logo lasts until it.
  const main = p.clips.filter((c) => !c.pip);
  expect(main.map((c) => c.part || c.src)).toEqual(['#00C000', '#112233', 'brandEnd']);
  const ends = p.textLayers.filter((x) => x.part === 'brandEnd');
  expect(ends.map((x) => x.startMs)).toEqual([7000, 7200, 7400, 7600, 7800]);
  expect(p.clips.find((c) => c.part === 'brandLogo').durationMs).toBe(7000);

  const after = await page.evaluate(() => {
    edit('cutRange', { fromMs: 500, toMs: 1500 });
    const cut = activeProject().textLayers.filter((x) => x.part === 'brandEnd').map((x) => x.startMs);
    const logo = activeProject().clips.find((c) => c.part === 'brandLogo').durationMs;
    edit('deleteItems', { itemIds: [activeProject().clips.find((c) => c.part === 'brandEnd' && !c.pip).id] });
    const q = activeProject();
    return { cut, logo, left: [...q.textLayers, ...q.clips].filter((x) => x.part === 'brandEnd').length, whole: q.clips.find((c) => c.part === 'brandLogo').durationMs };
  });
  expect(after).toEqual({ cut: [6000, 6200, 6400, 6600, 6800], logo: 6000, left: 0, whole: 6000 });
});

test('there is a kit for each client: made, chosen, and deleted with its logo', async ({ page, isMobile }) => {
  await open(page, 'en');
  await shelf(page, 'brand', isMobile);
  const logo = await page.evaluate(() => state.brand.logoKey);
  await page.locator('#btnBrandAdd').click();
  await expect(page.locator('#brandNameIn')).toHaveValue('');
  await page.locator('#brandNameIn').fill('Second client');
  await page.locator('#brandNameIn').press('Tab');
  await page.locator('[data-brand-color="main"] .swatch').nth(3).click();
  await expect(page.locator('#brandPick option')).toHaveText([KIT.name, 'Second client']);

  await page.reload();
  await shelf(page, 'brand', isMobile);
  await expect(page.locator('#brandNameIn')).toHaveValue('Second client');
  expect(await page.evaluate(() => state.brand.main)).toBe('#EF4444');
  // The logo of a kit that is not in use is not thrown away.
  expect(await page.evaluate(async (key) => { await collectUnusedMedia(); return !!(await MediaDB.get(key)); }, logo)).toBe(true);
  await page.locator('#brandPick').selectOption({ label: KIT.name });
  await expect(page.locator('#btnBrandLogo img')).toBeVisible();
  page.on('dialog', (d) => d.accept());
  await page.locator('#btnBrandDelete').click();
  await expect(page.locator('#brandPick option')).toHaveText(['Second client']);
  await expect(page.locator('#btnBrandDelete')).toBeDisabled();
  await expect.poll(() => page.evaluate(async (key) => !!(await MediaDB.get(key)), logo)).toBe(false);
});

test('the one brand of an earlier version becomes the first kit, without the sample details', async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.started) { localStorage.clear(); localStorage.setItem('novacut_brand', JSON.stringify({ name: 'Old Shop', phone: '050-1234567', website: 'old.example', logoKey: 'k1' })); sessionStorage.started = '1'; } });
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  expect(await page.evaluate(() => state.brands)).toMatchObject([{ name: 'Old Shop', phone: '', website: 'old.example', logoKey: 'k1', main: '#FF7A1A' }]);
});

test('a brand that came with a project file is cleaned, and every kit can be read', async ({ page, isMobile }) => {
  test.skip(isMobile, 'there is no screen in this');
  await open(page);
  const result = await page.evaluate(() => {
    const p = normalizeProject({ name: 'x', clips: [], brand: { main: 'url(x)', text: '#ABCDEF', font: 'evil', name: '<b>' }, captionLook: { color: 'red;' }, textLayers: [{ text: 'a', part: 5, whole: 'yes', accent: 'javascript:' }] });
    const contrasts = ['#FF7A1A', '#FFD60A', '#FFFFFF', '#0A0A0A', '#6366F1', '#10B981', '#EF4444'].map((c) => contrastOf(c, inkOn(c)));
    return { brand: p.brand, look: p.captionLook, tl: p.textLayers[0], worst: Math.min(...contrasts) };
  });
  expect(result.brand).toMatchObject({ main: '#FF7A1A', text: '#ABCDEF', font: 'sans' });
  expect(result.brand.name).toBeUndefined();
  expect(result.look).toEqual({});
  ['part', 'whole', 'accent'].forEach((key) => expect(result.tl).not.toHaveProperty(key));
  expect(result.worst).toBeGreaterThan(3);
});

test('a logo over the whole video leaves the clips under it within reach on the timeline', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the timeline is the same');
  await page.addInitScript(() => localStorage.clear());
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  const hit = await page.evaluate(() => {
    const p = activeProject();
    registerMedia('logo', new Blob([new Uint8Array(8)], { type: 'image/png' }), { kind: 'image', name: 'logo.png' });
    Object.assign(p, { textLayers: [], shapes: [], audioTracks: [], clips: [
      { id: 'one', type: 'color', src: '#336699', startMs: 0, durationMs: 4000 }, { id: 'alone', type: 'image', imgKey: 'logo', pip: true, pipCorner: 0, startMs: 9000, durationMs: 1000 },
      { id: 'logo', type: 'image', imgKey: 'logo', pip: true, pipCorner: 4, startMs: 0, durationMs: 4000 }
    ] });
    state.selectedId = null;
    renderTimeline();
    const at = (ms, y) => { const x = timeToX(ms); const found = hitTestTimeline(x, y, x); return found && found.item.id; };
    return { top: at(2000, 42), under: at(2000, 74), alone: [at(9500, 42), at(9500, 74)] };
  });
  expect(hit).toEqual({ top: 'logo', under: 'one', alone: ['alone', 'alone'] });
});
