// @ts-check
// The cover: every design with Hebrew, English and both, in every shape of picture, and what the person changes in it.
const { test, expect } = require('@playwright/test');

async function open(page, lang = 'he') {
  await page.addInitScript((l) => { localStorage.clear(); localStorage.setItem('novacut_lang', l); }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => {
    const p = activeProject();
    Object.assign(p, { textLayers: [], shapes: [], audioTracks: [], markers: [] });
    p.clips = [Object.assign(newMediaClip('color', { name: 'a' }, { durationMs: 5000, transitionIn: 'none' }), { id: 'a', src: '#00C000' })];
    relayoutMainClips(p);
    clearUndo();
    saveProjects();
    refreshEditorUI();
  });
}
const post = (page) => page.evaluate(() => JSON.parse(JSON.stringify(activeProject().post || {})));

test('in every design and shape, the title is inside the picture and can be read', async ({ page, isMobile }) => {
  test.skip(isMobile, 'there is no screen in this');
  test.setTimeout(90_000);
  await open(page);
  const found = await page.evaluate(async () => {
    const out = [];
    const original = drawTextLayer;
    const seen = [];
    // eslint-disable-next-line no-global-assign
    drawTextLayer = (ctx, tl, ms, W, H) => { const box = measureTextLayer(ctx, tl, H); seen.push({ left: tl.posX * W - box.w / 2, right: tl.posX * W + box.w / 2, top: tl.posY * H - box.h / 2, bottom: tl.posY * H + box.h / 2, W, H, sizeSp: tl.sizeSp, text: tl.text, color: tl.color }); original(ctx, tl, ms, W, H); };
    const titles = ['איך לומדים דף יומי (Daf Yomi) ב-20 דקות ביום, גם כשממש אין זמן?', 'How to learn a page a day in 20 minutes', 'שבת!'];
    for (const [outW, outH] of [[1920, 1080], [1080, 1920], [1080, 1080], [1080, 1350]]) {
      Object.assign(activeProject(), { outW, outH });
      for (const coverDesign of COVER_DESIGNS) for (const title of titles) for (const coverY of [undefined, 0, 1]) {
        seen.length = 0;
        const made = await coverPicture(activeProject(), { title, coverDesign, coverAtMs: 100, coverMain: '#FFD60A', ...(coverY === undefined ? {} : { coverY }) }, 360);
        out.push({ coverDesign, title, coverY, shape: [made.width, made.height], ...seen[0], drawn: seen.length });
      }
    }
    return out;
  });
  for (const x of found) {
    const what = `${x.coverDesign} ${x.shape} ${x.coverY} ${x.title}`;
    expect(x.drawn, what).toBe(1);
    expect(Math.min(x.left, x.top, x.W - x.right, x.H - x.bottom), what).toBeGreaterThanOrEqual(0);
    expect(x.text.replace(/\n/g, ' '), what).toBe(x.title);
    expect(x.sizeSp, what).toBeGreaterThanOrEqual(18);
    if (x.coverDesign === 'box' || x.coverDesign === 'band') expect(x.color, what).toBe('#131316'); // on yellow
  }
});

test('the title comes from what is said, the colors from the brand, and everything can be changed', async ({ page, isMobile }) => {
  await open(page, 'en');
  await page.evaluate(() => {
    registerMedia('talk', new Blob([new Uint8Array(8)], { type: 'audio/wav' }), { kind: 'audio', name: 'talk', durationMs: 20000 });
    edit('addSound', { type: 'file', mediaKey: 'talk', startMs: 0 });
    const words = 'The biggest mistake is to wait for a free hour. Nobody has one. So learn for five minutes, every single day.'.split(' ').map((text, i) => ({ text, startMs: i * 400, endMs: i * 400 + 350 }));
    edit('setTranscript', { mediaKey: 'talk', language: 'en', words });
    Object.assign(state.brand, { name: 'Brand', main: '#10B981' });
    edit('applyBrand', { ending: false });
  });
  if (isMobile) await page.locator('#dockBtnMedia').click();
  await page.locator('#btnPost').click();
  const first = await page.locator('#postName').inputValue();
  expect(first).toMatch(/mistake|Nobody|five minutes/);
  await page.locator('#btnCoverTitle').click();
  expect(await page.locator('#postName').inputValue()).not.toBe(first);
  await page.locator('#coverDesigns [data-value="band"]').click();
  // The strip is in the color of the brand, across the whole width.
  const pixel = (x, y) => page.locator('.cover-view canvas').evaluate((c, [u, v]) => [...c.getContext('2d').getImageData(Math.round(c.width * u), Math.round(c.height * v), 1, 1).data].slice(0, 3), [x, y]);
  await expect.poll(() => pixel(0.01, 0.84)).toEqual([16, 185, 129]);
  expect(await pixel(0.01, 0.3)).toEqual([0, 192, 0]);
  const box = await page.locator('.cover-view canvas').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.84);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.3, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await post(page)).coverY).toBeLessThan(0.35);
  await expect.poll(() => pixel(0.01, 0.3)).toEqual([16, 185, 129]);
  await page.locator('#modalBody input[type="range"]').last().focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await post(page)).coverSize).toBe(1.05);
  expect(await post(page)).toMatchObject({ coverDesign: 'band' });
  await page.evaluate(() => { while (state.undoStack.length) undo(); });
  expect(await post(page)).toEqual({});
});

test('an agent gets moments and titles, and sees the cover only if it may', async ({ page, isMobile }) => {
  test.skip(isMobile, 'there is no screen in this');
  await open(page);
  const call = (name, args = {}) => page.evaluate(([n, a]) => callAgentTool(n, a), [name, args]);
  const ideas = await call('coverIdeas');
  expect(ideas).toMatchObject({ ok: true, designs: expect.arrayContaining(['side']), steps: [{ operation: 'setPost' }] });
  expect(ideas.moments.length).toBeGreaterThan(0);
  expect(await call('batch', { steps: ideas.steps })).toMatchObject({ ok: true });
  expect(await call('picture', { atMs: 0, cover: true })).toMatchObject({ ok: false, error: { code: 'notAllowed' } });
  expect(await call('setPost', { coverMain: 'transparent' })).toMatchObject({ ok: false });
});
