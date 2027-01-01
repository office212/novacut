// @ts-check
// Captions in two languages: where the translation is, how it stays with its caption, and how it is made.
const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });

const HEBREW = ['היום נלמד מה שרבי נחמן,', 'מברסלב, כתב בשנת 1808.', 'העולם כולו גשר צר מאוד'];
async function open(page, lang = 'he', texts = HEBREW) {
  await page.addInitScript((code) => { localStorage.clear(); localStorage.setItem('novacut_lang', code); }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => document.fonts.load(textFont({}, 30), 'אa').then(() => {})); // lines are broken by their width in this font
  await page.evaluate((lines) => {
    const p = activeProject();
    p.textLayers = [];
    lines.forEach((text, i) => p.textLayers.push(Object.assign(captionLayer(i * 2000, 1900, text), { id: `m${i}` })));
    clearUndo();
    saveProjects();
    refreshEditorUI();
  }, texts);
}
const translate = (page, texts, language = 'en', from = 'he') => page.evaluate(([list, to, of]) => edit('addTranslation', { language: to, from: of, lines: list.map((text, i) => ({ captionId: `m${i}`, text })) }), /** @type {[string[], string, string]} */ ([texts, language, from]));
/** Every main caption with its translations, and where they are in the picture. */
const stacks = (page) => page.evaluate(() => {
  const p = activeProject();
  const ctx = document.createElement('canvas').getContext('2d');
  const H = previewSize(p).h;
  const box = (tl) => { const { h } = measureTextLayer(ctx, tl, H); return { id: tl.id, text: tl.text, lang: tl.lang, size: tl.sizeSp, startMs: tl.startMs, durationMs: tl.durationMs, top: tl.posY - h / H / 2, bottom: tl.posY + h / H / 2, x: tl.posX, y: tl.posY }; };
  const layers = layersByMain(p);
  return mainCaptions(p).map((tl) => ({ ...box(tl), under: (layers.get(tl.id) || []).map(box) }));
});

test('a translation is smaller, right under its caption and inside the picture, and goes wherever the caption goes', async ({ page }) => {
  await open(page);
  expect(await translate(page, ['Today we learn what Rabbi Nachman', 'of Breslov wrote in 1808,\nin Ukraine.', 'The whole world is a very narrow bridge'])).toBeTruthy();
  const neat = (all) => all.forEach((main) => main.under.forEach((tl, i) => {
    expect(tl.top, 'below the one above it').toBeGreaterThanOrEqual((i ? main.under[i - 1] : main).bottom);
    expect(tl.top - (i ? main.under[i - 1] : main).bottom).toBeLessThan(0.01);
    expect(tl.bottom).toBeLessThanOrEqual(0.975);
    expect(tl.x).toBe(main.x);
    expect(tl.size).toBeLessThan(main.size);
    expect([tl.startMs, tl.durationMs]).toEqual([main.startMs, main.durationMs]);
  }));
  const first = await stacks(page);
  expect(first.map((x) => x.under.length)).toEqual([1, 1, 1]);
  neat(first);

  await page.evaluate(() => edit('updateText', { textId: 'm1', posY: 0.95, posX: 0.4 })); // no room below it there
  neat(await stacks(page));
  expect((await stacks(page))[1].y).toBeLessThan(0.95);
  await page.evaluate(() => edit('updateText', { textId: 'm1', posY: 0.3 }));
  expect((await stacks(page))[1].y).toBe(0.3);
  await page.evaluate(() => edit('setCaptionStyle', { sizeSp: 36, color: '#FFD60A', animIn: 'karaoke', posY: 0.9 }));
  neat(await stacks(page));
  expect(await page.evaluate(() => activeProject().textLayers.filter((tl) => tl.under).every((tl) => tl.color === '#FFD60A' && tl.animIn === 'none'))).toBe(true);
  await translate(page, ['Aujourd’hui', 'de Breslov', 'Le monde'], 'fr'); // and a third language
  neat(await stacks(page));

  // In time, too: moved, trimmed, and cut out of the video.
  await page.evaluate(() => { edit('moveItem', { itemId: 'm2', startMs: 5000 }); edit('trimItem', { itemId: 'm2', edge: 'end', durationMs: 1200 }); });
  neat(await stacks(page));
  await page.evaluate(() => { const p = activeProject(); const whole = JSON.stringify(p); cutTime(p, 500, 4500); window['cut'] = whole !== JSON.stringify(p); });
  await page.evaluate(() => edit('updateText', { textId: 'm0', color: '#FFFFFF' }));
  neat(await stacks(page));

  // A caption that is deleted takes its translations with it, and undo brings all of them back.
  const before = await stacks(page);
  await page.evaluate(() => edit('deleteItems', { itemIds: ['m0'] }));
  expect(await page.evaluate(() => activeProject().textLayers.filter((tl) => tl.under === 'm0').length)).toBe(0);
  await page.evaluate(() => undo());
  expect(await stacks(page)).toEqual(before);
});

test('each language can be removed, and the one that stays takes the place of the captions', async ({ page }) => {
  await open(page);
  await page.evaluate(() => edit('setCaptionStyle', { posY: 0.94 }));
  const alone = await stacks(page);
  await translate(page, ['One', 'Two', 'Three']);
  expect((await stacks(page))[0].y).toBeLessThan(0.94); // it made room
  await page.evaluate(() => edit('removeCaptionLanguage', { language: 'en' }));
  expect(await stacks(page)).toEqual(alone.map((tl) => ({ ...tl, lang: 'he' })));
  await page.evaluate(() => undo());
  await translate(page, ['Un', 'Deux', 'Trois'], 'fr');
  await page.evaluate(() => edit('removeCaptionLanguage', { language: 'he' }));
  const left = await stacks(page);
  expect(left.map((tl) => [tl.text, tl.size, tl.under.map((x) => x.text)])).toEqual([['One', 24, ['Un']], ['Two', 24, ['Deux']], ['Three', 24, ['Trois']]]);
  expect(await page.evaluate(() => toTranslate(activeProject(), 'fr', 'en').length)).toBe(0); // and it isn't taken for outdated
});

test('merging, splitting and correcting keep both languages together, and tell which translation is outdated', async ({ page }) => {
  await open(page);
  await translate(page, ['Today we learn what Rabbi Nachman', 'of Breslov, wrote in 1808.', 'The whole world is a very narrow bridge']);
  const old = () => page.evaluate(() => toTranslate(activeProject(), 'en', 'he').map((tl) => tl.id));
  await page.evaluate(() => edit('mergeCaptions', { captionIds: ['m0', 'm1'] }));
  const words = (x) => x.replace(/\s+/g, ' ');
  expect((await stacks(page))[0].under.map((tl) => words(tl.text))).toEqual(['Today we learn what Rabbi Nachman of Breslov, wrote in 1808.']);
  expect(await old()).toEqual([]);
  await page.evaluate(() => edit('splitCaption', { captionId: 'm0', atWord: 6 }));
  const two = await stacks(page);
  expect(two.slice(0, 2).map((tl) => words(tl.text))).toEqual(['היום נלמד מה שרבי נחמן, מברסלב,', 'כתב בשנת 1808.']);
  expect(two.slice(0, 2).map((tl) => words(tl.under[0].text))).toEqual(['Today we learn what Rabbi Nachman of Breslov,', 'wrote in 1808.']); // after the comma
  expect(await old()).toEqual([]);

  await page.evaluate(() => edit('updateText', { textId: 'm2', text: 'העולם כולו גשר צר מאוד.' }));
  expect(await old()).toEqual([]); // only a sign
  await page.evaluate(() => edit('updateText', { textId: 'm2', text: 'כל העולם כולו גשר צר מאוד.' }));
  expect(await old()).toEqual(['m2']);
  expect(await page.evaluate(() => /** @type {any} */ (window).novacut.captions().captions.filter((c) => c.outdated).map((c) => c.text))).toEqual(['The whole world is a very narrow bridge']);
  await page.evaluate(() => edit('updateText', { textId: activeProject().textLayers.find((tl) => tl.under === 'm2').id, text: 'The entire world is a very narrow bridge' }));
  expect(await old()).toEqual([]); // somebody looked at it
  const refused = await page.evaluate(() => /** @type {any} */ (window).novacut.run('splitCaption', { captionId: activeProject().textLayers.find((tl) => tl.under).id, atWord: 1 }));
  expect(refused.error.code).toBe('isTranslation');
});

test('captions that are made again from speech take their translations with them', async ({ page }) => {
  await open(page, 'he', []);
  const left = await page.evaluate(() => {
    activeProject().audioTracks = [{ id: 'voice', type: 'file', voice: true, mediaKey: 'talk', name: 'Talk', startMs: 0, srcStartMs: 0, durationMs: 9000, sourceDurationMs: 9000, volume: 1 }];
    const words = ['שלום', 'לכולם.', 'ברוכים', 'הבאים.'].map((text, i) => ({ text, startMs: i * 1000, endMs: i * 1000 + 600 }));
    edit('setTranscript', { mediaKey: 'talk', language: 'he', words });
    const [{ captionIds }] = edit('captionSpeech', {}).results;
    edit('addTranslation', { language: 'en', lines: captionIds.map((captionId) => ({ captionId, text: 'Hello' })) });
    edit('removeCaptionLanguage', { language: 'he' });
    edit('captionSpeech', {});
    return captionsOf(activeProject()).map((tl) => tl.lang);
  });
  expect(new Set(left)).toEqual(new Set(['he']));
});

const PRETEND = () => { // instead of a model of 600 MB
  const w = /** @type {any} */ (window);
  delete w.Translator; // some browsers have one
  w.said = [];
  ModelStore.has = async () => !!w.here;
  ModelStore.download = async (_, { onProgress }) => { onProgress(1); w.here = true; };
  SpeechEngine.load = async () => {};
  SpeechEngine.run = async (work, { lines, from, to }, signal) => {
    if (w.gate && w.said.length) await Promise.race([w.gate, new Promise((_, no) => signal.addEventListener('abort', () => no(stopped())))]);
    w.said.push([from, to, ...lines]);
    return lines.map((line) => (/העולם/.test(line) ? 'The whole world is a very narrow bridge' : 'Today we will learn what Rabbi Nahman of Breslov, wrote in 1808.'));
  };
};

test('translating in the dialog: whole sentences, your names, one edit, and it says that it is a draft', async ({ page, isMobile }) => {
  await open(page);
  await page.evaluate(PRETEND);
  await page.evaluate(() => saveNames([{ name: 'Rabbi Nachman', heard: ['רבי נחמן'] }, { name: 'Breslov', heard: ['ברסלב'] }]));
  if (isMobile) await page.locator('#dockBtnText').click(); else await page.locator('[data-shelf="text"]').click();
  await page.locator('#btnTranslate').click();
  const dialog = page.locator('#modalBody');
  await expect(dialog.locator('#translateFrom')).toHaveValue('he');
  await expect(dialog.locator('#translateTo')).toHaveValue('en');
  await expect(dialog).toContainText('טיוטה');
  await expect(dialog).toContainText('huggingface.co');
  await expect(dialog.locator('[data-engine]')).toHaveCount(1); // this browser has no translator of its own
  await dialog.locator('#btnTranslateStart').click();
  await expect(page.locator('#toastBox')).toContainText('English');
  expect(await page.evaluate(() => /** @type {any} */ (window).said)).toEqual([
    ['he', 'en', 'היום נלמד מה ש־Rabbi Nachman, מ־Breslov, כתב בשנת 1808.'], ['he', 'en', 'העולם כולו גשר צר מאוד']]);
  const made = await stacks(page);
  const words = (x) => x.replace(/\s+/g, ' ');
  expect(made.map((tl) => words(tl.under[0].text))).toEqual(['Today we will learn what Rabbi Nachman', 'of Breslov, wrote in 1808.', 'The whole world is a very narrow bridge']);
  expect(await page.evaluate(() => [state.undoStack.length, changesOf(activeProject().id).at(-1).source])).toEqual([1, 'automatic']);

  // In the list, the translation is under its caption and says when the original changed.
  await page.locator('#btnEditCaptions').click();
  const row = page.locator('.caption-row').first();
  await expect(row.locator('.caption-under textarea')).toHaveAttribute('dir', 'ltr');
  await expect(row.locator('textarea').first()).toHaveAttribute('dir', 'rtl');
  await row.locator('.caption-under textarea').fill('Today we learn what Rabbi Nachman');
  await row.locator('.caption-under textarea').blur();
  await expect(row.locator('.caption-under')).not.toHaveClass(/old/);
  await page.locator('.caption-row').nth(1).locator('textarea').first().fill('מברסלב, כתב וסיפר בשנת 1808.');
  await page.locator('#captionFind').focus(); // the list is brought up to date when the typing ends
  await expect(page.locator('.caption-row').nth(1).locator('.caption-under')).toHaveClass(/old/);
  await expect(page.locator('.caption-row').nth(1)).toContainText('המקור השתנה');

  // Translating again does that sentence again, and leaves what was corrected by hand.
  await page.locator('#btnListTranslate').click();
  await expect(dialog.locator('#btnTranslateStart')).toContainText('2'); // the whole sentence
  await dialog.locator('#btnTranslateStart').click();
  await expect(page.locator('.caption-row').nth(1).locator('.caption-under')).not.toHaveClass(/old/);
  expect((await stacks(page))[0].under[0].text).toBe('Today we learn what Rabbi Nachman');

  await page.locator('#btnListTranslate').click();
  await expect(dialog.locator('#btnTranslateStart')).toBeDisabled();
  await dialog.locator('[data-layer="he"] button').click();
  await expect(dialog.locator('[data-layer]')).toHaveCount(1);
  expect((await stacks(page)).map((tl) => tl.under.length)).toEqual([0, 0, 0]);
});

test('what was translated before it was stopped is not done again', async ({ page }) => {
  const lines = Array.from({ length: 25 }, (_, i) => `משפט מספר ${i}.`);
  await open(page, 'he', lines);
  await page.evaluate(PRETEND);
  const out = await page.evaluate(async () => {
    const captions = mainCaptions(activeProject());
    const asked = [];
    const stop = new AbortController();
    const say = async (text) => { asked.push(text); if (asked.length === 15) stop.abort(); return `Sentence ${asked.length}.`; };
    const how = { from: 'he', to: 'en', engine: 'model', say };
    const first = await translateSentences(captions, { ...how, signal: stop.signal }).catch((e) => e.name);
    const second = await translateSentences(captions, { ...how, signal: new AbortController().signal });
    return { first, asked: asked.length, lines: second.length };
  });
  expect(out).toEqual({ first: 'AbortError', asked: 15 + 15, lines: 25 }); // the first ten were kept
});

test('the translator of the browser comes first where there is one', async ({ page }) => {
  await open(page);
  await page.evaluate(PRETEND);
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.Translator = {
      availability: async ({ sourceLanguage, targetLanguage }) => (sourceLanguage === 'he' && targetLanguage === 'en' ? 'downloadable' : 'unavailable'),
      create: async () => ({ translate: async (text) => `[${text.split(' ').length}] It is so.`, destroy: () => { w.ended = true; } })
    };
    openTranslateModal();
  });
  const dialog = page.locator('#modalBody');
  await expect(dialog.locator('[data-engine]')).toHaveCount(2);
  await expect(dialog.locator('[data-engine="browser"]')).toHaveAttribute('aria-pressed', 'true');
  await dialog.locator('#translateTo').selectOption('fr');
  await expect(dialog.locator('[data-engine]')).toHaveCount(1);
  await dialog.locator('#translateTo').selectOption('en');
  await expect(dialog.locator('[data-engine]')).toHaveCount(2);
  await dialog.locator('#btnTranslateStart').click();
  await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).ended)).toBe(true);
  expect((await stacks(page))[2].under[0].text).toBe('[5] It is so.');
  expect(await page.evaluate(() => /** @type {any} */ (window).said)).toEqual([]);
});

test('a translation can come from a subtitle file, and goes out as one', async ({ page }) => {
  await open(page);
  await page.evaluate(() => openTranslateModal());
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#btnTranslationFile').click()]);
  // Its times are a little different, and one of its captions covers two.
  const srt = '1\n00:00:00,100 --> 00:00:03,800\nToday we learn what Rabbi Nachman, of Breslov, wrote.\n\n2\n00:00:04,050 --> 00:00:05,000\nThe whole world\n\n3\n00:00:05,000 --> 00:00:05,900\nis a narrow bridge\n\n4\n00:01:00,000 --> 00:01:02,000\nNothing is here\n';
  await chooser.setFiles({ name: 'en.srt', mimeType: 'text/plain', buffer: Buffer.from(srt) });
  await expect(page.locator('#toastBox')).toContainText('English');
  const words = (x) => x.replace(/\s+/g, ' ');
  expect((await stacks(page)).map((tl) => words(tl.under[0].text))).toEqual(['Today we learn what Rabbi Nachman,', 'of Breslov, wrote.', 'The whole world is a narrow bridge']);
  const out = await page.evaluate(() => [buildSrt(activeProject()), buildSrt(activeProject(), 'en')]);
  expect(out[0]).toContain('היום נלמד');
  expect(out[0]).not.toContain('Today');
  expect(out[1]).toContain('1\n00:00:00,000 --> 00:00:01,900\nToday we learn');
  expect(out[1]).not.toContain('היום');
});

test('dragging a translation on the picture moves both, and a saved project keeps them together', async ({ page }) => {
  await open(page);
  await translate(page, ['One', 'Two', 'Three']);
  await page.evaluate(() => { state.timeMs = 500; refreshEditorUI(); });
  const canvas = await page.locator('#previewCanvas').boundingBox();
  const [{ under: [under], y }] = await stacks(page);
  const at = (x, top) => /** @type {[number, number]} */ ([canvas.x + canvas.width * x, canvas.y + canvas.height * top]);
  await page.mouse.move(...at(0.5, under.y));
  await page.mouse.down();
  await page.mouse.move(...at(0.5, under.y - 0.2), { steps: 4 });
  await page.mouse.up();
  const [moved] = await stacks(page);
  expect(moved.y).toBeCloseTo(y - 0.2, 1);
  expect(moved.under[0].top).toBeGreaterThanOrEqual(moved.bottom);
  expect(await page.evaluate(() => state.undoStack.length)).toBe(2);
  const again = await page.evaluate(() => {
    const p = JSON.parse(JSON.stringify(activeProject()));
    p.textLayers = p.textLayers.filter((tl) => tl.id !== 'm2'); // a file that was changed by hand
    return normalizeProject(p).textLayers.map((tl) => [tl.text, tl.under]);
  });
  expect(again.filter(([, main]) => main)).toEqual([['One', 'm0'], ['Two', 'm1']]);
  expect(again).toContainEqual(['Three', undefined]);
});

test('a talk of two hours can be translated and edited without waiting', async ({ page, isMobile }) => {
  test.skip(isMobile, 'once is enough');
  await open(page, 'he', []);
  const ms = await page.evaluate(() => {
    const p = activeProject();
    for (let i = 0; i < 2500; i++) p.textLayers.push(Object.assign(captionLayer(i * 2800, 2700, `כתובית מספר ${i} בשיעור הארוך הזה`), { id: `m${i}` }));
    const time = (run) => { const start = performance.now(); run(); return Math.round(performance.now() - start); };
    return {
      add: time(() => edit('addTranslation', { language: 'en', from: 'he', lines: mainCaptions(p).map((tl, i) => ({ captionId: tl.id, text: `Caption number ${i} of this long talk` })) })),
      letter: time(() => edit('updateText', { textId: 'm1200', text: 'משהו אחר' }, { save: false })),
      list: time(() => openCaptionList())
    };
  });
  console.log('two languages, 2,500 captions:', JSON.stringify(ms));
  expect(ms.letter).toBeLessThan(1000);
  expect(ms.add).toBeLessThan(8000);
});
