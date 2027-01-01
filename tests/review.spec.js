// @ts-check
// What an agent or a tool did can be kept or taken back one by one, whatever was done since.
const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });
async function open(page, lang = 'en') {
  await page.addInitScript((code) => { if (!sessionStorage.started) { localStorage.clear(); localStorage.setItem('novacut_lang', code); sessionStorage.started = '1'; } }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => {
    const p = activeProject();
    const clip = (id, durationMs) => Object.assign(newMediaClip('scene', { name: id }, { scenePreset: 'aurora', durationMs, transitionIn: 'none' }, {}), { id });
    Object.assign(p, { clips: [clip('a', 4000), clip('b', 4000), clip('c', 4000)], textLayers: [], shapes: [], audioTracks: [], markers: [] });
    relayoutMainClips(p);
    clearUndo();
    saveProjects();
    refreshEditorUI();
  });
}
const agent = (page, ...steps) => page.evaluate((list) => window.novacut.batch(list.map(([operation, args]) => ({ operation, args }))), steps);
const clips = (page) => page.evaluate(() => activeProject().clips.map((c) => [c.startMs, c.durationMs, c.filter]));
const texts = (page) => page.evaluate(() => activeProject().textLayers.map((l) => [l.text, l.startMs]));

test('one change is taken out of the middle, and the ones before and after it stay', async ({ page }) => {
  await open(page);
  await agent(page, ['cutRange', { fromMs: 1000, toMs: 2000 }]);
  await agent(page, ['addText', { text: 'שלום world', startMs: 5000 }]);
  await page.evaluate(() => { edit('updateClip', { clipId: 'b', filter: 'noir' }); }); // the person, in between
  await agent(page, ['cutRange', { fromMs: 9000, toMs: 9500 }]);
  await expect(page.locator('#btnReview')).toContainText('3');
  await page.locator('#btnReview').click();
  const rows = page.locator('.review-list > li');
  await expect(rows).toHaveCount(3);
  await rows.nth(2).locator('[data-back]').click(); // the first cut: a second comes back, and everything after it moves
  await expect(rows).toHaveCount(2);
  expect(await texts(page)).toEqual([['שלום world', 5000]]);
  expect(await page.evaluate(() => mainEndMs(activeProject()))).toBe(11500);
  expect(await page.evaluate(() => activeProject().clips.find((c) => c.id === 'b').filter)).toBe('noir');
  await rows.nth(1).locator('[data-keep]').click();
  await rows.nth(0).locator('[data-back]').click();
  await expect(page.locator('.review-list')).toHaveCount(0);
  expect(await page.evaluate(() => mainEndMs(activeProject()))).toBe(12000);
  expect(await texts(page)).toHaveLength(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#btnReview')).toBeHidden();
  // Taking back is a change like any other: Undo brings the cut back, and it waits again.
  await page.evaluate(() => undo());
  expect(await page.evaluate(() => mainEndMs(activeProject()))).toBe(11500);
  await expect(page.locator('#btnReview')).toContainText('1');
});

test('one step of several goes alone, and what stands on it is asked about first', async ({ page }) => {
  await open(page);
  await agent(page, ['addText', { text: 'one', startMs: 0 }], ['addText', { text: 'two', startMs: 1000 }], ['addText', { text: 'three', startMs: 2000 }]);
  await page.evaluate(() => { edit('updateText', { textId: activeProject().textLayers[1].id, color: '#FF0000' }); });
  await page.locator('#btnReview').click();
  await page.locator('.review-list summary').click();
  await page.locator('.review-list details li button').nth(2).click();
  expect((await texts(page)).map((x) => x[0])).toEqual(['one', 'two']);
  await page.locator('.review-list details li button').nth(1).click(); // the person gave this one a color since
  await expect(page.locator('#modalBody [role="alert"] li')).toHaveCount(1);
  expect((await texts(page)).map((x) => x[0])).toEqual(['one', 'two']);
  await page.locator('#btnReviewAlso').click();
  expect((await texts(page)).map((x) => x[0])).toEqual(['one']);
});

test('what waits is still there after the page was closed, and can still be taken back', async ({ page }) => {
  await open(page, 'he');
  await agent(page, ['cutRange', { fromMs: 1000, toMs: 2000 }]);
  await agent(page, ['addText', { text: 'כותרת 5!', startMs: 100 }]);
  await page.waitForTimeout(900);
  await page.reload();
  await expect(page.locator('#btnReview')).toContainText('2');
  await page.locator('#btnReview').click();
  await expect(page.locator('.review-list > li').first()).toContainText('סוכן AI');
  await page.locator('.review-list [data-back]').nth(1).click();
  expect(await clips(page)).toEqual([[0, 4000, 'none'], [4000, 4000, 'none'], [8000, 4000, 'none']]);
  expect(await texts(page)).toEqual([['כותרת 5!', 100]]);
  await page.locator('#btnReviewAll').click();
  await page.waitForTimeout(900);
  await page.reload();
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator('#btnReview')).toBeHidden();
});
