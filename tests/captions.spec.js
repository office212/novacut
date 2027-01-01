// @ts-check
// Captions: where they come from, how they are fixed, and how they stay with what is said.
const { test, expect } = require('@playwright/test');

/** Opens the editor on a project with one long clip and no titles. */
async function open(page, lang = 'en') {
  await page.addInitScript((code) => {
    if (sessionStorage.getItem('opened')) return; // a reload keeps what was saved
    sessionStorage.setItem('opened', '1');
    localStorage.clear();
    localStorage.setItem('novacut_lang', code);
  }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => {
    const p = activeProject();
    p.textLayers = [];
    clearUndo();
    saveProjects();
    refreshEditorUI();
  });
}
const importFile = (page, text) => page.locator('#fileInputCaptions').setInputFiles({ name: 'talk.srt', mimeType: 'application/x-subrip', buffer: Buffer.from(text) });
const texts = (page) => page.evaluate(() => activeProject().textLayers.length);

test('the subtitles of a long talk come in whole, as one edit', async ({ page }) => {
  await open(page);
  // Six thousand captions, two seconds each: a talk of more than three hours.
  const time = (ms) => `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')},000`;
  const long = Array.from({ length: 6000 }, (_, i) => `${i + 1}\n${time(i * 2000)} --> ${time(i * 2000 + 2000)}\nשורה ${i + 1} מתוך השיעור\n`);
  long[4000] = long[4000].replace(/שורה.*/, 'מילה '.repeat(200).trim()); // and one that is much longer than the rest
  await importFile(page, long.join('\n'));
  await expect.poll(() => texts(page), { timeout: 15_000 }).toBe(6000);
  await expect(page.locator('#toastBox')).toHaveText('6000 subtitles added ✓');
  expect(await page.evaluate(() => buildSrt(activeProject()))).toBe(long.join('\n'));

  await page.reload();
  await expect(page.locator('#viewEditor, #viewHome').first()).toBeAttached();
  expect(await page.evaluate(() => state.projects[0].textLayers.length)).toBe(6000);
});

test('one undo takes back all of an import', async ({ page }) => {
  await open(page);
  await importFile(page, Array.from({ length: 5001 }, (_, i) => `${i + 1}\n00:00:01,000 --> 00:00:02,000\nline ${i}\n`).join('\n'));
  await expect.poll(() => texts(page), { timeout: 15_000 }).toBe(5001);
  await page.locator('#btnUndo').click();
  expect(await texts(page)).toBe(0);
});

test('what an import leaves out is said, with the lines', async ({ page }) => {
  await open(page);
  await importFile(page, '1\n00:00:01,000 --> 00:00:02,000\nfine\n\n2\n00:00:09,000 --> 00:00:03,000\nbackwards\n\n3\n00:xx:01 --> 00:00:05,000\nbroken\n');
  await expect(page.locator('#modalBody')).toContainText('1 subtitles added');
  await expect(page.locator('#modalBody')).toContainText('2 entries were left out');
  await expect(page.locator('#modalBody li')).toHaveText(['00:00:09,000 --> 00:00:03,000', '00:xx:01 --> 00:00:05,000']);
  expect(await texts(page)).toBe(1);
});

test('when the browser has no room for the captions, it says so instead of saying they were added', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await importFile(page, '1\n00:00:01,000 --> 00:00:02,000\nfine\n');
  await expect(page.locator('#toastBox')).toHaveText(await page.evaluate(() => t('storageFull')));
});
