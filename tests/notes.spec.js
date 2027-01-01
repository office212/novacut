// @ts-check
// Notes on the picture: marking a place, writing or saying what should be different, and an agent that changes only that.
const { test, expect } = require('@playwright/test');

async function open(page, lang = 'he') {
  await page.addInitScript((code) => { if (!sessionStorage.started) { localStorage.clear(); localStorage.setItem('novacut_lang', code); sessionStorage.started = '1'; } }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => {
    const p = activeProject();
    const clip = (id, type, durationMs, extra) => Object.assign(newMediaClip(type, { name: id }, { durationMs, transitionIn: 'none' }, {}), { id }, extra);
    Object.assign(p, {
      name: 'שיעור', outW: 1080, outH: 1920, markers: [], shapes: [], audioTracks: [], transcripts: {}, notes: [],
      clips: [clip('one', 'scene', 4000, { scenePreset: 'neonCity' }), clip('film', 'video', 6000, { mediaKey: 'film', srcStartMs: 2000, sourceDurationMs: 10000 })],
      textLayers: [
        { id: 'title', text: 'שיעור 12: The Plan', startMs: 0, durationMs: 9000, posX: 0.5, posY: 0.25, sizeSp: 30, color: '#FFFFFF' },
        { id: 'low', text: 'למטה', startMs: 0, durationMs: 9000, posX: 0.5, posY: 0.8, sizeSp: 20, color: '#FFFFFF' }
      ]
    });
    relayoutMainClips(p);
    clearUndo();
    saveProjects();
    refreshEditorUI();
  });
}
const project = (page) => page.evaluate(() => JSON.parse(JSON.stringify(activeProject())));
const tool = (page, name, args = {}) => page.evaluate(([n, a]) => callAgentTool(n, a), [name, args]);

/** Draws on the sheet from one point to another, in parts of the picture. */
async function drag(page, from, to) {
  const box = await page.locator('#noteSheet').boundingBox();
  const at = ([x, y]) => [box.x + x * box.width, box.y + y * box.height];
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]), { steps: 3 });
  await page.mouse.move(...at(to), { steps: 3 });
  await page.mouse.up();
}

test('notes are marked on the picture, sent together, and the agent changes only what is there', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { state.timeMs = 2000; refreshEditorUI(); });
  await page.locator('#btnNote').click();
  await expect(page.locator('#noteBar')).toBeVisible();
  // The sheet lies exactly on the picture.
  expect(await page.evaluate(() => { const [a, b] = ['noteSheet', 'previewCanvas'].map((id) => document.getElementById(id).getBoundingClientRect()); return ['left', 'top', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) < 1.5); })).toBe(true);
  await page.locator('#noteSheet').click({ position: { x: 20, y: 20 } }); // a touch leaves no mark
  await expect(page.locator('#noteText')).toHaveCount(0);
  await drag(page, [0.2, 0.15], [0.8, 0.35]);
  await page.locator('#noteText').fill('להגדיל את הכותרת, please');
  await page.locator('#btnNoteSave').click();
  await expect(page.locator('#btnNotesSend')).toContainText('1');
  // A second one, about all of the picture, at another time.
  await page.evaluate(() => { closeModal(); state.timeMs = 7000; refreshEditorUI(); });
  await page.locator('#btnNote').click();
  await page.locator('#btnNoteAdd').click();
  await page.locator('#btnNoteWhole').click();
  await page.locator('#noteText').fill('להחשיך קצת');
  await page.locator('#btnNoteSave').click();
  expect((await tool(page, 'notes')).notes).toEqual([]); // not sent yet
  const waits = tool(page, 'notes', { waitMs: 20000 });
  await page.locator('#btnNotesSend').click();
  const { notes } = await waits;
  expect(notes).toMatchObject([
    { atMs: 2000, text: 'להגדיל את הכותרת, please', mark: 'box', under: [{ id: 'title', kind: 'text' }, { id: 'one', kind: 'clip' }] },
    { atMs: 7000, text: 'להחשיך קצת', under: [{ id: 'title' }, { id: 'low' }, { id: 'film' }] }
  ]);
  expect(notes[0].area).toMatchObject({ left: expect.closeTo(0.2, 1), top: expect.closeTo(0.15, 1), width: expect.closeTo(0.6, 1) });

  const note = notes[0].note;
  expect(await tool(page, 'updateText', { textId: 'low', sizeSp: 40, note })).toMatchObject({ ok: false, error: { code: 'outsideNote' } });
  expect(await tool(page, 'updateText', { textId: 'title', sizeSp: 40, note })).toMatchObject({ ok: true, changed: true });
  expect(await tool(page, 'answerNote', { noteId: note, reply: 'הגדלתי ל־40' })).toMatchObject({ ok: true });
  expect((await tool(page, 'notes')).notes).toHaveLength(1);
  // The list that is open shows the answer as it comes.
  await expect(page.locator('.review-list li').first()).toContainText('הגדלתי ל־40');
  // The answer is no change of the video: only the edit is there to look at.
  expect(await page.evaluate(() => pendingReview(activeProject()).map((x) => x.change.note))).toEqual([note]);
  // An agent can't write, send or remove notes.
  for (const [name, args] of [['removeNote', { noteId: note }], ['sendNotes', {}], ['addNote', { atMs: 0, text: 'x' }]]) expect(await tool(page, name, args)).toMatchObject({ ok: false, error: { code: 'byPerson' } });
  await page.reload();
  expect((await project(page)).notes).toMatchObject([{ state: 'done', reply: 'הגדלתי ל־40' }, { state: 'sent' }]);
});

test('a note stays with its picture when the video is cut, and says when the picture is gone', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  await open(page);
  const at = () => page.evaluate(() => noteTime(activeProject(), activeProject().notes[0]));
  await page.evaluate(() => edit('addNote', { atMs: 7000, text: 'כאן' }));
  await page.evaluate(() => edit('cutRange', { fromMs: 1000, toMs: 2000 }));
  expect(await at()).toEqual({ atMs: 6000, gone: false });
  await page.evaluate(() => edit('setClipSpeed', { clipId: 'film', speed: 2 }));
  const fast = await at();
  expect(fast.gone).toBe(false);
  expect(fast.atMs).toBe(3000 + 1500);
  await page.evaluate(() => edit('deleteItems', { itemIds: ['film'] }));
  expect((await at()).gone).toBe(true);
});

test('the marks are in the preview and never in an export, and the picture for the agent has them on request', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  await open(page);
  const blue = (opts) => page.evaluate((o) => {
    const canvas = document.createElement('canvas');
    renderPreviewFrame({ canvas, scale: 1, timeMs: 1000, ...o });
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - 0x38) < 6 && Math.abs(data[i + 1] - 0xBD) < 6 && Math.abs(data[i + 2] - 0xF8) < 6) n++;
    return n;
  }, opts);
  const without = await blue({ clean: false });
  await page.evaluate(() => edit('addNote', { atMs: 1000, text: 'x', mark: { shape: 'arrow', points: [[0.1, 0.5], [0.8, 0.6]] } }));
  expect(await blue({ clean: false })).toBeGreaterThan(without + 300);
  expect(await blue({ clean: true })).toBe(0);
  expect(await tool(page, 'picture', { atMs: 1000 })).toMatchObject({ error: { code: 'notAllowed' } });
  await page.evaluate(() => { agentLink = { status: 'on' }; localStorage.setItem('novacut_agent', JSON.stringify({ ...agentSettings(), pictures: true })); });
  const [plain, marked] = [await tool(page, 'picture', { atMs: 1000 }), await tool(page, 'picture', { atMs: 1000, notes: true })];
  expect(marked.picture.data).not.toBe(plain.picture.data);
});

test('a note can be spoken: the recording is kept, and what was said is written by the model on the device', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const out = ctx.createMediaStreamDestination();
      osc.connect(out);
      osc.start();
      return out.stream;
    };
    window.writeDownNote = async () => 'להזיז את זה ימינה';
  });
  await page.locator('#btnNote').click();
  await page.locator('#btnNoteWhole').click();
  await page.locator('#btnNoteSay').click();
  await expect(page.locator('#btnNoteSay')).toHaveClass(/danger/);
  await page.waitForTimeout(600);
  await page.locator('#btnNoteSay').click();
  await expect(page.locator('#noteText')).toHaveValue('להזיז את זה ימינה');
  await expect(page.locator('#modalBackdrop audio')).toHaveAttribute('src', /^blob:/);
  await page.locator('#btnNoteSave').click();
  const [note] = (await project(page)).notes;
  expect(note).toMatchObject({ text: 'להזיז את זה ימינה', voiceKey: expect.any(String) });
  // The recording is a file of the project: it outlives a reload.
  await page.reload();
  await page.waitForTimeout(500);
  expect(await page.evaluate((key) => mediaUrl(key).then(Boolean), note.voiceKey)).toBe(true);
});

test('marking works with the keyboard to leave it, and the bar fits a small screen', async ({ page }) => {
  await open(page, 'de');
  await page.locator('#btnNote').click();
  const [bar, stage] = await page.evaluate(() => ['#noteBar', '.stage'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.right]; }));
  expect(bar[0]).toBeGreaterThanOrEqual(stage[0]);
  expect(bar[1]).toBeLessThanOrEqual(stage[1]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#noteSheet')).toHaveCount(0);
  await expect(page.locator('#btnNote')).toBeFocused();
});
