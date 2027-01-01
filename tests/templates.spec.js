// @ts-check
// Ready templates: a canvas, a title and captions in place, for a new project or the open one.
const { test, expect } = require('@playwright/test');

async function open(page, lang = 'he') {
  await page.addInitScript((l) => { localStorage.clear(); localStorage.setItem('novacut_lang', l); }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
}
const project = (page) => page.evaluate(() => JSON.parse(JSON.stringify(activeProject())));
const jpg = (page, w, h) => page.evaluate(async ([x, y]) => {
  const cv = Object.assign(document.createElement('canvas'), { width: x, height: y });
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#2080C0';
  ctx.fillRect(0, 0, x, y);
  return [...new Uint8Array(await (await new Promise((res) => cv.toBlob(res, 'image/jpeg'))).arrayBuffer())];
}, [w, h]);

test('a new project from a template: files, a title in its place, and the brand', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { Object.assign(state.brand, { name: 'מרכז הלימוד', main: '#10B981', captions: 'words' }); saveBrand(); });
  await page.locator('#btnNavBack').click();
  await page.locator('#templateGrid [data-template="podcast"]').click();
  await expect(page.locator('#modalBody [data-template="podcast"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#templateTitle').fill('איך לומדים דף ב-20 דקות?');
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#btnTemplateFiles').click();
  await (await chooser).setFiles([{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await jpg(page, 640, 360)) }]);
  await expect.poll(async () => (await project(page)).template).toBe('podcast');
  const p = await project(page);
  expect([p.outW, p.outH, p.name]).toEqual([1080, 1080, 'איך לומדים דף ב-20 דקות?']);
  const main = p.clips.filter((c) => !c.pip);
  expect(main.map((c) => [c.type, c.fit, c.part])).toEqual([['image', 'blur', undefined], ['color', undefined, 'brandEnd']]);
  const title = p.textLayers.find((x) => x.part === 'title');
  expect(title.text.replace('\n', ' ')).toBe('איך לומדים דף ב-20 דקות?');
  expect(title).toMatchObject({ bgColor: '#10B981', startMs: 0, durationMs: main[1].startMs, whole: true });
  expect(p.captionLook).toMatchObject({ color: '#10B981', animIn: 'karaoke', posY: 0.84 });
});

test('captions and clips that come later follow the template, and another template takes its place', async ({ page }) => {
  await open(page);
  const made = await page.evaluate(() => {
    const words = Array.from({ length: 12 }, (_, i) => ({ text: `מילה${i}`, startMs: i * 300, endMs: i * 300 + 250 }));
    Object.assign(activeProject(), { textLayers: [], shapes: [], audioTracks: [] });
    registerMedia('talk', new Blob([new Uint8Array(8)], { type: 'video/mp4' }), { kind: 'video', name: 'talk.mp4', durationMs: 5000 });
    registerMedia('more', new Blob([new Uint8Array(8)], { type: 'video/mp4' }), { kind: 'video', name: 'more.mp4', durationMs: 5000 });
    activeProject().clips = [Object.assign(newMediaClip('video', { name: 'talk' }, { mediaKey: 'talk', durationMs: 5000, sourceDurationMs: 5000 }), { id: 'talk' })];
    relayoutMainClips(activeProject());
    clearUndo();
    saveProjects();
    const before = JSON.stringify(activeProject());
    edit('setTranscript', { mediaKey: 'talk', language: 'he', words });
    edit('useTemplate', { template: 'short', title: 'כותרת' });
    edit('captionSpeech', {});
    const short = JSON.parse(JSON.stringify(activeProject()));
    edit('useTemplate', { template: 'youtube' });
    edit('addClip', { type: 'video', mediaKey: 'more' });
    const youtube = JSON.parse(JSON.stringify(activeProject()));
    while (state.undoStack.length) undo();
    return { short, youtube, same: JSON.stringify(activeProject()) === before };
  });
  const captions = made.short.textLayers.filter((x) => x.caption);
  expect(captions).toHaveLength(4);
  captions.forEach((c) => expect(c).toMatchObject({ posY: 0.66, sizeSp: 34, animIn: 'karaoke' }));
  // One that is written by hand takes as many lines as its larger letters need.
  const lines = await page.evaluate(() => { edit('useTemplate', { template: 'reel' }); edit('addCaptions', { captions: [{ text: 'לומדים כל יום, בלי לוותר (גם בשבת) 365 ימים', startMs: 0, durationMs: 900 }] }); return activeProject().textLayers.at(-1).text.split('\n').length; });
  expect(lines).toBeGreaterThan(1);
  const titles = made.youtube.textLayers.filter((x) => x.part === 'title');
  expect(titles).toHaveLength(1);
  expect(titles[0]).toMatchObject({ text: 'כותרת', startMs: 0, durationMs: 3500 });
  expect(titles[0].whole).toBeUndefined();
  expect(made.youtube.clips.map((c) => c.fit)).toEqual(['blur', 'blur']);
  expect(made.youtube.textLayers.filter((x) => x.caption)[0]).toMatchObject({ posY: 0.86, sizeSp: 22, animIn: 'none' });
  expect(made.same).toBe(true);
});

test('in every template, in Hebrew and in English, the title and the captions stay in the picture and apart', async ({ page, isMobile }) => {
  test.skip(isMobile, 'there is no screen in this');
  await open(page);
  const found = await page.evaluate(async () => {
    await Promise.all(Object.keys(TEXT_FONTS).map((font) => document.fonts.load(textFont({ font }, 30), 'אa').catch(() => {})));
    const out = [];
    const ctx = document.createElement('canvas').getContext('2d');
    for (const title of ['איך ללמוד דף יומי (Daf Yomi) ב-20 דקות ביום, גם כשאין זמן?', 'How to learn a page a day in 20 minutes, even without time']) {
      for (const id of Object.keys(TEMPLATES)) {
        edit('useTemplate', { template: id, title, brandId: state.brand.id });
        const p = activeProject();
        const { w, h } = previewSize(p);
        const tl = p.textLayers.find((x) => x.part === 'title');
        const box = measureTextLayer(ctx, tl, h);
        const look = { ...captionLayer(0, 1000, 'א\nא'), ...p.captionLook };
        const words = measureTextLayer(ctx, look, h);
        const edges = [tl.posY * h - box.h / 2, tl.posY * h + box.h / 2, look.posY * h - words.h / 2, look.posY * h + words.h / 2];
        out.push({ id, fits: box.w <= w && edges[0] >= 0 && edges[3] <= h, apart: TEMPLATES[id].titleMs ? true : edges[1] < edges[2], lines: tl.text.split('\n').length });
      }
    }
    return out;
  });
  found.forEach((x) => { expect(x, x.id).toMatchObject({ fits: true, apart: true }); expect(x.lines).toBeLessThanOrEqual(3); });
});

test('the open video gets a template from the library', async ({ page, isMobile }) => {
  await open(page, 'en');
  const before = await project(page);
  if (isMobile) await page.locator('#dockBtnMedia').click();
  await page.locator('#btnTemplates').click();
  await page.locator('#modalBody [data-template="feed"]').click();
  await page.locator('#templateTitle').fill('Three things');
  await page.locator('#btnTemplateUse').click();
  await expect(page.locator('#modalBackdrop')).toBeHidden();
  const p = await project(page);
  expect([p.outW, p.outH]).toEqual([1080, 1350]);
  expect(p.clips).toHaveLength(before.clips.length); // no end slide of a kit that nobody filled in
  await page.evaluate(() => undo());
  expect(await project(page)).toEqual(before);
});
