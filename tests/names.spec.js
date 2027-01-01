// @ts-check
// Names and terms: how they are found when they were misheard, and how they are put right.
const { test, expect } = require('@playwright/test');
const said = require('./speech/said.json');

test.use({ serviceWorkers: 'block' });

async function open(page, lang = 'he') {
  await page.addInitScript((code) => { localStorage.clear(); localStorage.setItem('novacut_lang', code); }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => document.fonts.load(textFont({}, 30), 'אa').then(() => {})); // lines are broken by their width in this font
}
const NAMES = ['רבי נחמן', 'ליקוטי מוהר״ן', 'ברסלב', 'תיקון הכללי', 'הרשב״י', 'Rabbi Nachman', 'Breslov', 'Likutey Moharan', 'Tikkun HaKlali'];
/** What proofreading makes of a line. */
const proofread = (page, lines, names = NAMES.map((name) => ({ name, heard: [] }))) => page.evaluate(([list, known]) => list.map((text) => {
  const words = wordsIn(text);
  proofreadCaptions([{ id: 'x', text }], known).sort((a, b) => b.fromWord - a.fromWord).forEach((f) => words.splice(f.fromWord, f.toWord - f.fromWord + 1, f.text));
  return words.join(' ');
}), /** @type {[string[], any[]]} */ ([lines, names]));

test('names are found by their sound, in Hebrew and in English, with what stands around them', async ({ page }) => {
  await open(page);
  const cases = {
    'אצל רבי נכמן היה': 'אצל רבי נחמן היה',
    'לרבי נחמאן, זכרו לברכה': 'לרבי נחמן, זכרו לברכה',
    'כתוב בליקוטי מוערן.': 'כתוב בליקוטי מוהר״ן.',
    'ליקוטי מוהר"ן תורה א': 'ליקוטי מוהר״ן תורה א', // the sign, too, as the person writes it
    'חסידי ברצלב שבאו': 'חסידי ברסלב שבאו',
    'נאמר תיקון הקללי?': 'נאמר תיקון הכללי?',
    'the rabbi knock man said': 'the Rabbi Nachman said',
    '"Rabbi Nachmann\'s" stories': '"Rabbi Nachman\'s" stories',
    'people of Bratslav, Ukraine': 'people of Breslov, Ukraine',
    'we say tikun a klali daily': 'we say Tikkun HaKlali daily',
    'read Likutei Moharan (today)': 'read Likutey Moharan (today)'
  };
  expect(await proofread(page, Object.keys(cases))).toEqual(Object.values(cases));
});

test('what is right, and what only looks alike, is left alone', async ({ page }) => {
  await open(page);
  const fine = ['רבי נחמן מברסלב אמר', 'לרבי נחמן', 'Rabbi Nachman\'s book', 'איזה דבר נחמד', 'הברזל חם', 'the revolution was over', 'This is a rabbit. Knock twice, man.',
    ...said.he.sentences.map((s) => s.text), ...said.en.sentences.map((s) => s.text)];
  expect(await proofread(page, fine)).toEqual(fine);
  // A Hebrew caption doesn't get an English name, or the other way round.
  expect(await proofread(page, ['רבי נכמן אמר'], [{ name: 'Rabbi Nachman', heard: [] }])).toEqual(['רבי נכמן אמר']);
  // Unless the person said so.
  expect(await proofread(page, ['we light on שבת and shabbat!'], [{ name: 'Shabbos', heard: ['שבת', 'Shabbat'] }])).toEqual(['we light on Shabbos and Shabbos!']);
  expect(await proofread(page, ['הדלקנו נרות של שבת'], [{ name: 'Shabbos', heard: ['שבת'] }])).toEqual(['הדלקנו נרות של שבת']);
});

test('the person makes the list, looks at what was found, and chooses', async ({ page, isMobile }) => {
  await open(page);
  await page.evaluate(() => {
    activeProject().textLayers = [];
    edit('addCaptions', { captions: ['היום נלמד אצל רבי נכמן מברצלב', 'ואז נקרא תיקון הקללי', 'מה שלומכם'].map((text, i) => ({ text, startMs: i * 2000, durationMs: 1900 })) });
    clearUndo();
  });
  if (isMobile) await page.locator('#dockBtnText').click(); else await page.locator('[data-shelf="text"]').click();
  await page.locator('#btnEditCaptions').click();
  await page.locator('#btnNames').click();
  const dialog = page.locator('#modalBody');
  await expect(dialog.locator('#btnProofread')).toBeDisabled();
  for (const [name, heard] of [['רבי נחמן', ''], ['ברסלב', 'ברצלב, ברסלאב'], ['<b>תיקון הכללי', '']]) {
    await dialog.locator('#nameSpelled').fill(name);
    await dialog.locator('#nameHeard').fill(heard);
    await dialog.locator('#nameSpelled').press('Enter');
  }
  await expect(dialog.locator('.name-row')).toHaveCount(3);
  await dialog.locator('.name-row .list-text').first().click(); // and puts it right
  await dialog.locator('#nameSpelled').fill('תיקון הכללי');
  await dialog.locator('#btnNameAdd').click();
  await dialog.getByRole('button', { name: 'הסרה מהרשימה: <b>תיקון הכללי' }).click({ timeout: 2000 }).catch(() => {});
  await expect(dialog.locator('.name-row')).toHaveCount(3);

  await dialog.locator('#btnProofread').click();
  await expect(dialog.locator('.finding')).toHaveCount(3);
  await expect(dialog.locator('.finding').first()).toContainText('רבי נכמן רבי נחמן');
  await expect(dialog.locator('input:checked')).toHaveCount(3);
  expect(await page.evaluate(() => state.undoStack.length)).toBe(0); // looking changes nothing
  await dialog.locator('.finding', { hasText: 'תיקון' }).click(); // not this one
  await dialog.locator('#btnApplyCorrections').click();
  const texts = () => page.evaluate(() => captionsOf(activeProject()).map((tl) => tl.text));
  expect(await texts()).toEqual(['היום נלמד אצל רבי נחמן מברסלב', 'ואז נקרא תיקון הקללי', 'מה שלומכם']);
  expect(await page.evaluate(() => changesOf(activeProject().id).at(-1).source)).toBe('automatic');
  await page.evaluate(() => undo());
  expect((await texts())[0]).toBe('היום נלמד אצל רבי נכמן מברצלב');

  // The list is for every project, and the speech model and agents get it.
  await page.evaluate(() => { const again = readNames(); localStorage.setItem('copy', JSON.stringify(again)); });
  expect(await page.evaluate(() => [namesForListening(), /** @type {any} */ (window).novacut.names().names.length, /** @type {any} */ (window).novacut.proofread().corrections.length])).toEqual([['תיקון הכללי', 'ברסלב', 'רבי נחמן'], 3, 3]);
});

test('proofreading a talk of two hours with a long list takes a moment', async ({ page, isMobile }) => {
  test.skip(isMobile, 'once is enough');
  await open(page);
  const { ms, found } = await page.evaluate((names) => {
    const text = 'היום נלמד יחד עם רבי נכמן את הדברים החשובים ביותר';
    const captions = Array.from({ length: 2000 }, (_, i) => ({ id: `c${i}`, text: i % 500 ? `מילה אחרת ${i} ועוד כמה מילים פשוטות שכתובות כאן לבדיקה` : text }));
    const list = Array.from({ length: 100 }, (_, i) => ({ name: names[i] || `שם בדוי מספר${i}`, heard: [] }));
    const start = performance.now();
    const all = proofreadCaptions(captions, list);
    return { ms: performance.now() - start, found: all.filter((f) => f.name === 'רבי נחמן').length };
  }, NAMES);
  console.log(`proofreading: ${Math.round(ms)} ms`);
  expect(found).toBe(4);
  expect(ms).toBeLessThan(15_000);
});
