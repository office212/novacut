// @ts-check
// The dialog "Captions from speech", with the recorded answers of the real models in place of the models.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const said = require('./speech/said.json');
const heard = require('./speech/heard.json');

test.use({ serviceWorkers: 'block' });

/** Opens the editor on a recording of real speech. Nothing is downloaded: the page gets a pretend store and engine. */
async function open(page, lang, spoken = lang) {
  await page.addInitScript((code) => { localStorage.clear(); localStorage.setItem('novacut_lang', code); }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  const sound = fs.readFileSync(path.join(__dirname, 'speech', `${spoken}.webm`)).toString('base64');
  await page.evaluate(([base64, durationMs, words]) => {
    registerMedia('talk', new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'audio/webm' }));
    const p = activeProject();
    p.textLayers = [];
    p.audioTracks = [{ id: 'voice', type: 'file', voice: true, mediaKey: 'talk', name: 'Talk <b>', startMs: 0, srcStartMs: 0, durationMs, sourceDurationMs: durationMs, volume: 1 }];
    clearUndo();
    saveProjects();
    refreshEditorUI();
    const w = /** @type {any} */ (window);
    w.here = new Set();
    w.asked = [];
    w.gate = Promise.resolve();
    ModelStore.has = async (id) => w.here.has(id);
    ModelStore.remove = async (id) => { w.here.delete(id); };
    ModelStore.download = async (id, { signal, onProgress }) => {
      w.asked.push(id);
      if (w.here.has(id)) return;
      onProgress(0.4);
      await Promise.race([w.gate, new Promise((_, no) => signal.addEventListener('abort', () => no(stopped())))]);
      if (w.problem) throw new SpeechError(w.problem);
      w.here.add(id);
    };
    w.localHearing = async () => async () => words;
  }, /** @type {[string, number, any]} */ ([sound, said[spoken].durationMs, heard[spoken].parts[0].words]));
}
const openDialog = async (page, isMobile) => {
  if (isMobile) await page.locator('#dockBtnText').click(); else await page.locator('[data-shelf="text"]').click();
  await page.locator('#btnSpeech').click();
};
const captions = (page) => page.evaluate(() => activeProject().textLayers.map((tl) => tl.text));

test('from a Hebrew recording to captions: what is downloaded is said first, and it is one edit', async ({ page, isMobile }) => {
  await open(page, 'he');
  await openDialog(page, isMobile);
  const dialog = page.locator('#modalBody');
  await expect(dialog.locator('#speechLanguage')).toHaveValue('he');
  await expect(dialog.locator('[data-model]').first()).toHaveAttribute('data-model', 'hebrew'); // the best for Hebrew comes first
  await expect(dialog.locator('[data-model="hebrew"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog).toContainText('huggingface.co');
  await expect(dialog).toContainText('לא יוצא מהמכשיר');
  await expect(dialog.locator('#btnSpeechStart')).toContainText('763 MB');
  expect(await page.evaluate(() => /** @type {any} */ (window).asked)).toEqual([]); // nothing is fetched until the button is pressed
  await dialog.locator('#captionLooks button').nth(1).click();
  await dialog.locator('#btnSpeechStart').click();
  await expect.poll(() => captions(page)).not.toEqual([]);
  await expect(page.locator('#modalBackdrop')).toBeHidden();
  await expect(page.locator('#btnListening')).toBeHidden();
  expect((await captions(page)).join(' ').replace(/\s+/g, ' ')).toContain('לא היו יערות גדולים בארץ כנען, ולכן עץ היה יקר ביותר.');
  expect(await page.evaluate(() => [activeProject().textLayers[0].animIn, activeProject().textLayers[0].lang, state.undoStack.length])).toEqual(['karaoke', 'he', 1]);
  await page.evaluate(() => undo());
  expect(await captions(page)).toEqual([]);
  expect(await page.evaluate(() => activeProject().transcripts || {})).toEqual({});

  // The second time nothing is downloaded, and the model can be removed.
  await page.locator('#btnSpeech').click();
  await expect(dialog.locator('#btnSpeechStart')).not.toContainText('MB');
  await dialog.getByRole('button', { name: 'מחיקת המודל' }).click();
  await expect(dialog.locator('#btnSpeechStart')).toContainText('763 MB');
});

test('it goes on while the dialog is closed, and can be stopped', async ({ page, isMobile }) => {
  await open(page, 'en');
  await page.evaluate(() => { const w = /** @type {any} */ (window); w.gate = new Promise((go) => { w.goOn = go; }); });
  await openDialog(page, isMobile);
  await page.locator('#btnSpeechStart').click();
  await expect(page.locator('#speechProgress')).toContainText('40%');
  await page.keyboard.press('Escape');
  await expect(page.locator('#modalBackdrop')).toBeHidden();
  await expect(page.locator('#btnListening')).toContainText('40%');
  await page.evaluate(() => edit('addMarker', { atMs: 100 })); // editing goes on meanwhile
  await page.locator('#btnListening').click();
  await page.locator('#btnSpeechStop').click();
  await expect(page.locator('#btnListening')).toBeHidden();
  expect(await captions(page)).toEqual([]);

  await page.evaluate(() => { const w = /** @type {any} */ (window); w.gate = new Promise((go) => { w.goOn = go; }); });
  await page.locator('#btnSpeech').click();
  await page.locator('#btnSpeechStart').click();
  await page.keyboard.press('Escape');
  await page.evaluate(() => /** @type {any} */ (window).goOn());
  await expect.poll(() => captions(page)).not.toEqual([]);
  expect(await page.evaluate(() => activeProject().markers)).toContain(100);
});

test('when it can’t be done it says why, and what stays and what goes is said before', async ({ page, isMobile }) => {
  await open(page, 'en');
  await page.evaluate(() => { /** @type {any} */ (window).problem = 'speechNoRoom'; });
  await openDialog(page, isMobile);
  await page.locator('#btnSpeechStart').click();
  await expect(page.locator('#modalBody [role="alert"]')).toHaveText('There is not enough room on this device for the speech model');
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    /** @type {any} */ (window).problem = null;
    edit('addCaptions', { captions: [{ text: 'mine', startMs: 0, durationMs: 500 }] });
  });
  await page.locator('#btnSpeech').click();
  await expect(page.locator('#modalBody')).toContainText('Captions you added yourself stay');
  await page.locator('#btnSpeechStart').click();
  await expect.poll(() => captions(page).then((c) => c.length)).toBeGreaterThan(3);
  expect(await captions(page)).toContain('mine');
  await page.locator('#btnSpeech').click();
  await expect(page.locator('#modalBody')).toContainText('will be replaced');

  await page.keyboard.press('Escape');
  await page.evaluate(() => { activeProject().audioTracks = []; activeProject().clips = activeProject().clips.filter((c) => c.type !== 'video'); refreshEditorUI(); });
  await page.locator('#btnSpeech').click();
  await expect(page.locator('#modalBody')).toContainText('There is no recording to listen to');
  await expect(page.locator('#btnSpeechStart')).toHaveCount(0);
});

test('only what the person chose is listened to', async ({ page, isMobile }) => {
  await open(page, 'en');
  await page.evaluate(() => {
    const p = activeProject();
    registerMedia('second', sessionBlobs.get('talk'));
    p.audioTracks.push({ ...p.audioTracks[0], id: 'v2', mediaKey: 'second', name: 'Second', startMs: 30000 }, { ...p.audioTracks[0], id: 'song', mediaKey: 'song', name: 'Song', voice: false });
    refreshEditorUI();
  });
  await openDialog(page, isMobile);
  await expect(page.locator('[data-recording]')).toHaveCount(2); // a song is not speech
  await expect(page.locator('[data-recording="talk"]')).toContainText('Talk <b>');
  await page.locator('[data-recording="second"]').click();
  await page.locator('#btnSpeechStart').click();
  await expect.poll(() => captions(page)).not.toEqual([]);
  expect(await page.evaluate(() => Object.keys(activeProject().transcripts))).toEqual(['talk']);
});
