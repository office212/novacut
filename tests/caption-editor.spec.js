// @ts-check
// The list of captions in the library panel: fixing, splitting, joining, finding, for a long talk too.
const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });

/** Opens the editor on captions made from a transcript, and the list of them. */
async function open(page, { lang = 'en', spoken = 'en', words, isMobile }) {
  await page.addInitScript((code) => { localStorage.clear(); localStorage.setItem('novacut_lang', code); }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => document.fonts.load(textFont({}, 30), 'אa').then(() => {})); // lines are broken by their width in this font
  await page.evaluate(([language, list]) => {
    const p = activeProject();
    const durationMs = list[list.length - 1].endMs + 1000;
    p.textLayers = [];
    p.audioTracks = [{ id: 'voice', type: 'file', voice: true, mediaKey: 'talk', name: 'Talk', startMs: 0, srcStartMs: 0, durationMs, sourceDurationMs: durationMs, volume: 1 }];
    edit('setTranscript', { mediaKey: 'talk', language, words: list });
    edit('captionSpeech', {});
    clearUndo();
    refreshEditorUI();
  }, /** @type {[string, any[]]} */ ([spoken, words]));
  if (isMobile) await page.locator('#dockBtnText').click(); else await page.locator('[data-shelf="text"]').click();
  await page.locator('#btnEditCaptions').click();
}
const say = (text, step = 400) => text.split(' ').map((word, i) => ({ text: word, startMs: 500 + i * step, endMs: 500 + i * step + step - 100 }));
const shown = (page) => page.evaluate(() => captionsOf(activeProject()).map((tl) => tl.text.replace(/\n/g, ' ')));
const fields = (page) => page.locator('.caption-row textarea');

test('a mistake is fixed in the caption and in the transcript, as one step', async ({ page, isMobile }) => {
  await open(page, { lang: 'he', spoken: 'he', words: say('ברוכים הבאים לשיעור. היום נלמד ליקוטי מוערן, תורה א.'), isMobile });
  await expect(fields(page)).toHaveCount(2);
  await expect(fields(page).first()).toHaveAttribute('dir', 'rtl');
  const second = fields(page).nth(1);
  await second.click();
  expect(await page.evaluate(() => state.timeMs)).toBeGreaterThanOrEqual(1700); // the picture shows what is being fixed
  await second.fill('היום נלמד ליקוטי מוהר״ן, תורה א.');
  await second.press('Tab');
  expect(await shown(page)).toEqual(['ברוכים הבאים לשיעור.', 'היום נלמד ליקוטי מוהר״ן, תורה א.']);
  expect(await page.evaluate(() => spokenWords(activeProject()).map((w) => [w.text, w.startMs])[6])).toEqual(['מוהר״ן,', 2900]);
  expect(await page.evaluate(() => state.undoStack.length)).toBe(1);
  await page.evaluate(() => edit('captionSpeech', {})); // made again, it is still right
  expect((await shown(page)).join(' ')).toContain('מוהר״ן');
  await page.evaluate(() => { undo(); undo(); });
  await expect(second).toHaveValue(/מוערן/);
  expect(await page.evaluate(() => spokenWords(activeProject())[6].text)).toBe('מוערן,');
});

test('split at the cursor, join, and delete, with the keyboard too', async ({ page, isMobile }) => {
  await open(page, { words: say('one two three four five six.'), isMobile });
  const first = fields(page).first();
  await first.focus();
  await first.evaluate((/** @type {HTMLTextAreaElement} */ el) => el.setSelectionRange(8, 8)); // before "three"
  await first.press('Control+Enter');
  expect(await shown(page)).toEqual(['one two', 'three four five six.']);
  await expect(fields(page).nth(1)).toBeFocused();
  expect(await page.evaluate(() => captionsOf(activeProject())[1].startMs)).toBe(1300); // where "three" is said
  await page.locator('.caption-row').nth(1).locator('textarea').evaluate((/** @type {HTMLTextAreaElement} */ el) => el.setSelectionRange(11, 11));
  await page.locator('.caption-split').nth(1).click(); // a click takes the cursor away, but its place is remembered
  expect(await shown(page)).toEqual(['one two', 'three four', 'five six.']);
  await page.locator('.caption-merge').first().click();
  expect(await shown(page)).toEqual(['one two three four', 'five six.']);
  await expect(page.locator('.caption-merge').last()).toBeDisabled();
  await page.locator('.caption-delete').first().click();
  expect(await shown(page)).toEqual(['five six.']);
  await expect(page.locator('.caption-delete').first()).toBeFocused();
  await expect(page.locator('#captionCount')).toHaveText('Captions: 1');
});

test('find shows only what fits, and replaces across a line break', async ({ page, isMobile }) => {
  await open(page, { words: say('We learn from Rabbi knock man today. Then rabbi knock man said this. The end.'), isMobile });
  await page.evaluate(() => edit('updateText', { textId: captionsOf(activeProject())[1].id, text: 'Then rabbi\nknock man said this.' }));
  await page.locator('#captionFind').fill('RABBI KNOCK');
  await expect(fields(page)).toHaveCount(2);
  await expect(page.locator('#captionCount')).toHaveText('Captions: 2');
  await page.locator('#captionFind').fill('rabbi knock man');
  await page.locator('#captionReplace').fill('Rabbi Nachman');
  await page.locator('#btnReplaceAll').click();
  await expect(page.locator('#toastBox')).toHaveText('2 replaced');
  expect(await shown(page)).toEqual(['We learn from Rabbi Nachman today.', 'Then Rabbi Nachman said this.', 'The end.']);
  await page.locator('#captionFind').fill('');
  await expect(fields(page)).toHaveCount(3);
});

test('who is typing is not disturbed by what an agent does meanwhile', async ({ page, isMobile }) => {
  await open(page, { words: say('First one. Second one. Third one.'), isMobile });
  await fields(page).nth(1).focus();
  await page.keyboard.press('End');
  await page.keyboard.type(' mine');
  const id = await page.evaluate(() => captionsOf(activeProject())[0].id);
  await page.evaluate((textId) => /** @type {any} */ (window).novacut.run('updateText', { textId, text: 'From the agent.' }), id);
  await expect(fields(page).nth(0)).toHaveValue('From the agent.');
  await expect(fields(page).nth(1)).toBeFocused();
  await page.keyboard.type('!');
  expect(await shown(page)).toEqual(['From the agent.', 'Second one. mine!', 'Third one.']);
  await page.locator('#btnCaptionsBack').click();
  await expect(page.locator('#btnEditCaptions')).toBeFocused();
});

test('playing a caption stops where it ends, and marks its row', async ({ page, isMobile }) => {
  await open(page, { words: say('First one. Second one. Third one.', 300), isMobile });
  await page.locator('.caption-time').nth(1).click();
  await expect(page.locator('.caption-row').nth(1)).toHaveAttribute('aria-current', 'true');
  await expect.poll(() => page.evaluate(() => state.playing)).toBe(false);
  const { at, from, to } = await page.evaluate(() => { const tl = captionsOf(activeProject())[1]; return { at: state.timeMs, from: tl.startMs, to: tl.startMs + tl.durationMs }; });
  expect(at).toBeGreaterThan(from);
  expect(at).toBeLessThanOrEqual(to);
  await expect(page.locator('.caption-row').nth(1)).toHaveAttribute('aria-current', 'true');
});

test('the captions of a talk of two hours open at once, and the list grows as it is scrolled', async ({ page, isMobile }) => {
  const words = Array.from({ length: 18000 }, (_, i) => ({ text: i % 7 === 6 ? `מילה${i}.` : `מילה${i}`, startMs: i * 400, endMs: i * 400 + 300 }));
  await open(page, { lang: 'he', spoken: 'he', words, isMobile });
  const total = await page.evaluate(() => activeProject().textLayers.length);
  expect(total).toBeGreaterThan(2500);
  const first = await fields(page).count();
  expect(first).toBeLessThan(400);
  await page.locator('.caption-more').scrollIntoViewIfNeeded();
  await expect.poll(() => fields(page).count()).toBeGreaterThan(first);
  // In the middle of the talk it opens in the middle of the list.
  await page.locator('#btnCaptionsBack').click();
  const ms = await page.evaluate(() => {
    state.timeMs = 3600000;
    refreshEditorUI();
    const start = performance.now();
    document.getElementById('btnEditCaptions').click();
    return performance.now() - start;
  });
  await expect(page.locator('.caption-row.current')).toBeInViewport();
  expect(ms).toBeLessThan(3000); // on a slow machine; about a tenth of it on an ordinary one
  // A letter typed in a project this big.
  await page.locator('.caption-row.current textarea').focus();
  const typed = await page.evaluate(() => {
    const el = /** @type {HTMLTextAreaElement} */ (document.activeElement);
    const start = performance.now();
    el.value += '!';
    el.dispatchEvent(new Event('input'));
    return performance.now() - start;
  });
  console.log(`opening: ${Math.round(ms)} ms, a letter: ${Math.round(typed)} ms, saved: ${await page.evaluate(() => localStorage.novacut_projects_v96.length)} letters`);
  expect(typed).toBeLessThan(1000);
});
