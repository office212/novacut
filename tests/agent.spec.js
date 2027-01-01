// @ts-check
// What a program that edits together with a person can see and do, and what the person sees of it.
const { test, expect } = require('@playwright/test');

/** Opens the editor on a project whose ids are known. */
async function open(page, lang = 'en') {
  await page.addInitScript((code) => { localStorage.clear(); localStorage.setItem('novacut_lang', code); }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => {
    const p = activeProject();
    const clip = (id, type, durationMs, extra) => Object.assign(newMediaClip(type, { name: id }, { durationMs, transitionIn: 'none' }, {}), { id }, extra);
    Object.assign(p, {
      name: 'שיעור Demo', outW: 1080, outH: 1920, markers: [5000, 1000],
      clips: [
        clip('scene', 'scene', 4000, { scenePreset: 'neonCity' }),
        clip('small', 'scene', 3000, { scenePreset: 'aurora', pip: true, startMs: 5000 }),
        clip('video', 'video', 6000, { mediaKey: 'film', srcStartMs: 2000, sourceDurationMs: 20000, speed: 2, filter: 'noir' })
      ],
      textLayers: [
        Object.assign(captionLayer(1000, 1000, 'שלום world 5!'), { id: 'cap2' }), Object.assign(captionLayer(0, 1000, 'one'), { id: 'cap1' }),
        { id: 'title', text: 'x'.repeat(100), startMs: 500, durationMs: 3000, posX: 0.5, posY: 0.3, sizeSp: 30, color: '#FFFFFF' }
      ],
      shapes: [{ id: 'arrow', shape: 'arrow', startMs: 4500, durationMs: 2000, posX: 0.5, posY: 0.5, size: 0.3, color: '#FF0000' }],
      audioTracks: [{ id: 'voice', type: 'file', mediaKey: 'speech', name: 'Voice', startMs: 1000, srcStartMs: 0, durationMs: 8000, sourceDurationMs: 9000, volume: 0.5 }]
    });
    relayoutMainClips(p);
    Object.assign(state, { selectedType: 'clip', selectedId: 'scene', timeMs: 1234 });
    clearUndo();
    saveProjects();
    refreshEditorUI();
  });
}
/** Calls window.novacut from outside, as an agent that drives the browser does. */
const call = (page, name, ...args) => page.evaluate(([fn, list]) => window.novacut[fn](...list), [name, args]);

test('the summary says what is in the project, when, and how much', async ({ page }) => {
  await open(page);
  const { ok, summary } = await call(page, 'summary');
  expect(ok).toBe(true);
  expect(summary).toMatchObject({
    project: { name: 'שיעור Demo', format: '9:16', width: 1080, height: 1920, fps: 30 },
    durationMs: 10000,
    assets: [{ mediaKey: 'film', kind: 'video', durationMs: 20000, uses: 1 }, { mediaKey: 'speech', kind: 'audio', name: 'Voice', durationMs: 9000, uses: 1 }],
    tracks: [
      { track: 'video', items: 3, hidden: false }, { track: 'text', items: 3, hidden: false },
      { track: 'shape', items: 1, hidden: false }, { track: 'audio', items: 1, hidden: false }
    ],
    captions: { count: 2, firstMs: 0, lastMs: 2000 },
    shapes: [{ id: 'arrow', shape: 'arrow', startMs: 4500, endMs: 6500 }],
    sounds: [{ id: 'voice', startMs: 1000, endMs: 9000, volume: 0.5 }],
    markers: [1000, 5000], playheadMs: 1234, selected: 'scene'
  });
  // The main track in its order with no gaps, then what lies over it. Only what is unusual is told.
  expect(summary.clips.map((c) => [c.id, c.index, c.startMs, c.endMs])).toEqual([['scene', 0, 0, 4000], ['video', 1, 4000, 10000], ['small', undefined, 5000, 8000]]);
  expect(summary.clips[1]).toMatchObject({ speed: 2, filter: 'noir', srcStartMs: 2000, mediaKey: 'film' });
  expect(summary.clips[0]).not.toHaveProperty('speed');
  expect(summary.texts).toEqual([{ id: 'title', text: 'x'.repeat(80) + '…', startMs: 500, endMs: 3500, durationMs: 3000 }]);
  expect(summary).not.toHaveProperty('more');

  // It follows the edits, and a hidden track is told too.
  await call(page, 'run', 'cutRange', { fromMs: 0, toMs: 1000 });
  await page.evaluate(() => { state.trackMuted.text = true; });
  const after = (await call(page, 'summary')).summary;
  expect(after).toMatchObject({ durationMs: 9000, captions: { count: 1, firstMs: 0, lastMs: 1000 } });
  expect(after.tracks[1]).toMatchObject({ items: 2, hidden: true });
});

test('the summary of a long project stays short, and the captions can be read in parts', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    edit('addCaptions', { captions: Array.from({ length: 1800 }, (_, i) => ({ text: `כתובית ${i}`, startMs: 10000 + i * 3000, durationMs: 2900 })) });
    editTogether(Array.from({ length: 210 }, (_, i) => ({ operation: 'addText', args: { text: `t${i}`, startMs: i * 10 } })));
  });
  const { summary } = await call(page, 'summary');
  expect(summary.captions.count).toBe(1802);
  expect(summary.texts).toHaveLength(200);
  expect(summary.more).toEqual({ texts: 11 });
  expect(JSON.stringify(summary).length).toBeLessThan(25000);
  const { captions } = await call(page, 'captions', { fromMs: 1500, toMs: 13500 });
  expect(captions.map((c) => c.text)).toEqual(['שלום world 5!', 'כתובית 0', 'כתובית 1']);
  expect((await call(page, 'captions')).captions).toHaveLength(1802);
});

test('the operations are described as tools, and each can be called', async ({ page }) => {
  await open(page);
  const tools = await call(page, 'operations');
  expect(tools.length).toBeGreaterThan(35);
  for (const { name, description, inputSchema } of tools) {
    expect(description.length, name).toBeGreaterThan(20);
    expect(inputSchema, name).toMatchObject({ type: 'object', additionalProperties: false });
  }
  const split = tools.find((tool) => tool.name === 'splitItem').inputSchema;
  expect(split.required).toEqual(['itemId', 'atMs']);
  expect(split.properties.atMs).toMatchObject({ type: 'integer', minimum: 0 });
});

test('what an agent does is on the timeline at once, is told, and the person undoes it with Undo', async ({ page }) => {
  await open(page);
  const before = await page.evaluate(() => JSON.stringify(activeProject()));
  const done = await call(page, 'batch', [
    { operation: 'addText', args: { text: 'Opening שלום', startMs: 0 } }, { operation: 'splitItem', args: { itemId: 'scene', atMs: 2000 } }
  ], { en: 'Made an opening', he: 'יצירת פתיח' });
  expect(done).toMatchObject({ ok: true, changed: true, change: { source: 'agent', summary: { en: 'Made an opening', he: 'יצירת פתיח' } } });
  expect(done.results[1].itemIds[0]).toBe('scene');
  await expect(page.locator('#toastBox')).toHaveText('AI agent: Made an opening');
  expect(await page.evaluate(() => JSON.parse(localStorage.novacut_projects_v96)[0].clips.length)).toBe(4);

  await page.locator('#btnUndo').click();
  expect(await page.evaluate(() => JSON.stringify(activeProject()))).toBe(before);
  const { changes } = await call(page, 'changes', 5);
  expect(changes[0]).toMatchObject({ source: 'agent', undone: true, steps: [{ operation: 'addText' }, { operation: 'splitItem' }] });
  expect(await call(page, 'redo')).toMatchObject({ ok: true, change: { summary: { en: 'Made an opening' }, undone: false } });
  expect(await call(page, 'undo')).toMatchObject({ ok: true, change: { source: 'agent', undone: true } });
  expect(await call(page, 'undo')).toEqual({ ok: true, change: null });
});

test('an agent gets a clear answer when something cannot be done, and nothing changes', async ({ page }) => {
  await open(page);
  const before = await page.evaluate(() => JSON.stringify(activeProject()));
  expect(await call(page, 'batch', [{ operation: 'addMarker', args: { atMs: 100 } }, { operation: 'splitItem', args: { itemId: 'nobody', atMs: 5 } }])).toMatchObject({
    ok: false, error: { code: 'notFound', operation: 'splitItem', step: 1, argument: 'itemId', message: 'Step 2 of 2, splitItem: there is no item with the id "nobody"' }
  });
  expect(await call(page, 'run', 'fly')).toMatchObject({ ok: false, error: { code: 'unknownOperation', operation: 'fly' } });
  expect(await call(page, 'batch', [])).toMatchObject({ ok: false, error: { code: 'noSteps' } });
  expect(await call(page, 'batch', [{ operation: 'addMarker', args: { atMs: 1 } }], { en: 'only English' })).toMatchObject({ ok: false, error: { code: 'badLabel' } });
  expect(await page.evaluate(() => JSON.stringify(activeProject()))).toBe(before);
  expect((await call(page, 'changes')).changes).toEqual([]);

  // Answers are copies: changing one does not change the project, and the way in cannot be replaced.
  await page.evaluate(() => { window.novacut.summary().summary.clips.length = 0; try { window.novacut.run = null; } catch (e) {} });
  expect(await page.evaluate(() => JSON.stringify(activeProject()))).toBe(before);
  await page.locator('#btnNavBack').click();
  expect(await call(page, 'run', 'addMarker', { atMs: 100 })).toMatchObject({ ok: false, error: { code: 'notOpen' } });
});

test('someone who is typing goes on typing while an agent edits', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  await open(page);
  await page.evaluate(() => { Object.assign(state, { selectedType: 'text', selectedId: 'title' }); refreshEditorUI(); });
  const field = page.locator('#inspectorBody textarea');
  await field.fill('');
  await field.pressSequentially('שלום wo');
  await page.keyboard.press('ArrowLeft');
  expect(await call(page, 'run', 'addClip', { type: 'color', color: '#112233' })).toMatchObject({ ok: true });
  await expect(field).toBeFocused();
  await page.keyboard.type('X');
  await expect(field).toHaveValue('שלום wXo');
  expect(await page.evaluate(() => activeProject().textLayers.find((l) => l.id === 'title').text)).toBe('שלום wXo');
});

test('the change history tells what was done, when and by whom, in Hebrew too', async ({ page }) => {
  await open(page, 'he');
  await page.keyboard.press('m');
  await call(page, 'batch', [{ operation: 'addText', args: { text: 'Hello עולם', startMs: 0 } }, { operation: 'updateClip', args: { clipId: 'scene', filter: 'noir' } }]);
  await page.evaluate(() => { edit('magicEdit', { style: 'calm' }, { source: 'automatic' }); undo(); });
  await page.locator('#btnSettingsOpen').click();
  await page.locator('#btnChanges').click();
  const rows = page.locator('.changes > li');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('אוטומטי');
  await expect(rows.nth(0)).toContainText('בוטל');
  await expect(rows.nth(1)).toContainText('סוכן AI');
  await expect(rows.nth(1).locator('ul li')).toHaveCount(2);
  await expect(rows.nth(1).locator('b')).toHaveAttribute('dir', 'rtl');
  await expect(rows.nth(1)).toContainText('הוספת הטקסט “\u2068Hello עולם\u2069”');
  await expect(rows.nth(2)).toContainText('אתם');
  // Nothing of a name is read as HTML.
  await page.evaluate(() => { closeModal(); edit('renameProject', { name: '<img src=x onerror="window.hacked=1">' }); openChangesModal(); });
  await expect(rows.first()).toContainText('<img');
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test('names on the timeline are drawn from right to left when they are in Hebrew', async ({ page }) => {
  await open(page, 'he');
  const drawn = await page.evaluate(() => {
    const texts = [];
    const draw = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, ...rest) {
      if (this.canvas.id === 'timelineCanvas') texts.push([text, this.direction, this.textAlign]);
      return draw.call(this, text, x, ...rest);
    };
    edit('addText', { text: 'שיעור 5 ב־NovaCut, חלק א׳!', startMs: 0, durationMs: 9000 });
    edit('addText', { text: 'כותרת ארוכה מאוד with English בתוכה', startMs: 0, durationMs: 600 });
    edit('addText', { text: 'English עם עברית', startMs: 0, durationMs: 600 });
    CanvasRenderingContext2D.prototype.fillText = draw;
    return Object.fromEntries(texts.map(([text, ...how]) => [text, how]));
  });
  expect(drawn['שיעור 5 ב־NovaCut, חלק א׳!']).toEqual(['rtl', 'left']); // it fits: next to the start of its block
  expect(drawn['כותרת ארוכה מאוד with English בתוכה']).toEqual(['rtl', 'right']); // too long: its beginning is what stays
  expect(drawn['English עם עברית']).toEqual(['ltr', 'left']);
});
