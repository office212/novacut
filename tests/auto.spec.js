// @ts-check
// The automatic edit, clips from a talk, question cards, and the cover and text of a post.
const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });

// What is said, a sentence in each line. A number is a pause in milliseconds.
const SHIUR = [
  'היום נמשיך במסכת ברכות מהמקום שבו עצרנו.', 'ראינו את דברי הגמרא ואת דברי רבא.', 'והוא אומר שם את זה בקיצור.', 1500,
  'למה אדם קם בבוקר ומרגיש שאין לו כוח?', 'רוב האנשים חושבים שהכוח מגיע מהשינה.', 'האמת היא שהכוח מגיע מהרצון.', 'אדם שיש לו רצון קם גם אחרי שלוש שעות.', 'חז״ל אומרים יתגבר כארי לעמוד בבוקר.',
  'הארי לא מחכה שיגיע אליו כוח.', 'הארי מתחיל ללכת והכוח מגיע אחריו.', 'לכן בסופו של דבר הרצון קודם לכוח.', 1600,
  'עכשיו נעבור לשורה הבאה בגמרא.', 'והיא עוסקת באותו עניין.', 'אז נקרא אותה יחד לאט.', 'אומר רב הונא את דבריו.', 'וזה ממשיך את מה שראינו.', 1200,
  'איך אפשר ללמוד תורה כשאין זמן?', 'הסוד הוא חמש דקות קבועות בכל יום.', 'חמש דקות ביום הן שלושים שעות בשנה.', 'בשלושים שעות אפשר לסיים מסכת שלמה.', 'מי שמחכה לזמן פנוי לא לומד אף פעם.', 'המסקנה היא שקביעות חשובה יותר מכמות.', 1500,
  'עכשיו נחזור לסיכום קצר.', 'ראינו את הגמרא ואת המפרשים.'
];

/** A talk as a file whose words are heard as tones, over a scene or as a film, with its transcript if asked for. */
async function open(page, { lines = SHIUR, lang = 'he', language = 'he', heard = true, before = '' } = {}) {
  await page.addInitScript((code) => { if (!sessionStorage.started) { localStorage.clear(); localStorage.setItem('novacut_lang', code); sessionStorage.started = '1'; } }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  let at = 400;
  const words = [];
  lines.forEach((line) => {
    if (typeof line === 'number') { at += line; return; }
    line.split(' ').forEach((text) => { words.push([text, at, at + 300]); at += 400; });
    at += 250;
  });
  await page.evaluate(({ words, language, durationMs, heard, before }) => {
    const rate = 8000;
    const buffer = new AudioBuffer({ length: durationMs / 1000 * rate, sampleRate: rate, numberOfChannels: 2 });
    const data = new Float32Array(buffer.length);
    let seed = 1;
    for (let i = 0; i < data.length; i++) { seed = (seed * 16807) % 2147483647; data[i] = (seed / 2147483647 - 0.5) * 0.004; }
    words.forEach(([, from, to]) => { for (let i = Math.round(from / 1000 * rate); i < to / 1000 * rate; i++) data[i] += 0.25 * Math.sin(i * 0.2); });
    [0, 1].forEach((ch) => buffer.copyToChannel(data, ch));
    const file = wavFile([buffer]);
    registerMedia('talk', file);
    saveMediaBlob('talk', file);
    if (before) localStorage.setItem('novacut_rules', before);
    const p = activeProject();
    Object.assign(p, { name: 'שיעור יומי', outW: 1920, outH: 1080, textLayers: [], shapes: [], markers: [], transcripts: {}, post: undefined });
    delete p.post;
    p.clips = [Object.assign(newMediaClip('scene', { name: 'Scene' }, { scenePreset: 'neonCity', durationMs, transitionIn: 'none' }, {}), { id: 'scene' })];
    p.audioTracks = [{ id: 'voice', type: 'file', voice: true, mediaKey: 'talk', name: 'שיעור', startMs: 0, srcStartMs: 0, durationMs, sourceDurationMs: durationMs, volume: 1 }];
    window.TALK = { language, words: words.map(([text, startMs, endMs]) => ({ text, startMs, endMs })) };
    if (heard) edit('setTranscript', { mediaKey: 'talk', engine: 'test', ...window.TALK });
    clearUndo();
    reviews.clear();
    saveProjects();
    refreshEditorUI();
  }, { words, language, durationMs: at + 500, heard, before });
}
const project = (page, id) => page.evaluate((x) => JSON.parse(JSON.stringify(x ? state.projects.find((p) => p.id === x) : activeProject())), id);
const tool = (page, name, args = {}) => page.evaluate(([n, a]) => callAgentTool(n, a), [name, args]);

test('parts of a shiur that stand alone are found, each with its question, its conclusion and the reason', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  await open(page);
  const { moments } = await tool(page, 'findMoments', { length: 'short' });
  expect(moments.length).toBeGreaterThanOrEqual(2);
  const [a, b] = moments.slice(0, 2).sort((x, y) => x.fromMs - y.fromMs);
  expect(a).toMatchObject({ title: 'למה אדם קם בבוקר ומרגיש שאין לו כוח?', closing: 'לכן בסופו של דבר הרצון קודם לכוח.', question: 'למה אדם קם בבוקר ומרגיש שאין לו כוח?' });
  expect(a.reasons).toEqual(expect.arrayContaining(['opensWithQuestion', 'conclusion', 'pause', 'alone']));
  expect(b).toMatchObject({ title: 'איך אפשר ללמוד תורה כשאין זמן?', closing: 'המסקנה היא שקביעות חשובה יותר מכמות.' });
  for (const m of moments) expect(m.toMs - m.fromMs).toBeLessThan(31000);
  // Nothing was changed by looking.
  expect(await page.evaluate(() => state.undoStack.length)).toBe(0);
});

test('chosen parts become vertical projects with captions, a card, a cover and a text, and the talk stays as it was', async ({ page, isMobile }) => {
  test.setTimeout(90_000);
  await open(page);
  const was = await project(page);
  if (isMobile) await page.locator('#dockBtnMedia').click();
  await page.locator('#btnMoments').click();
  await page.locator('#momentLengths [data-value="short"]').click();
  await expect(page.locator('[data-moment]').first()).toContainText('פותח בשאלה');
  await page.locator('#btnMomentCard').click();
  await page.locator('[data-moment="0"] [data-make]').click();
  await page.locator('[data-open-clip]').click({ timeout: 60_000 });
  const clip = await project(page);
  expect(clip.id).not.toBe(was.id);
  expect(clip).toMatchObject({ outW: 1080, outH: 1920, name: expect.stringContaining('?'), notes: [], post: { title: clip.name, text: expect.stringContaining('#'), coverAtMs: expect.any(Number) } });
  const card = clip.textLayers.find((x) => x.card);
  expect(card).toMatchObject({ card: 'talk', startMs: 0 });
  const captions = clip.textLayers.filter((x) => x.caption);
  expect(captions.length).toBeGreaterThan(5);
  expect(captions.every((x) => x.lang === 'he')).toBe(true);
  const text = captions.map((x) => x.text.replace(/\n/g, ' ')).join(' ');
  expect(text).toContain(clip.name);
  // The transcript of the whole talk doesn't go along.
  expect(clip.transcripts.talk.words.length).toBeLessThan(was.transcripts.talk.words.length);
  expect(await project(page, was.id)).toEqual(was);
  // Each step of the finish can be taken back in the clip.
  const waiting = await page.evaluate(() => pendingReview(activeProject()).flatMap((x) => x.change.steps.map((s) => s.operation)));
  expect(waiting).toEqual(expect.arrayContaining(['captionSpeech', 'addQuestionCard', 'setPost']));
  await page.evaluate(() => { const [{ change }] = pendingReview(activeProject()); return takeBack(activeProject().id, change.id, { step: change.steps.findIndex((s) => s.operation === 'addQuestionCard') }); });
  expect((await project(page)).textLayers.some((x) => x.card)).toBe(false);
});

test('a short talk becomes one polished video in one press, and one undo takes all of it back', async ({ page, isMobile }) => {
  test.setTimeout(90_000);
  await open(page, { lines: ['שלום לכולם וברוכים הבאים.', 2500, 'אז אממ היום נדבר על שמירת הזמן.', 2000, 'הסוד הוא חמש דקות בכל יום.', 'זה משנה את כל השנה שלנו.'] });
  // A film, so that there is something to edit.
  await page.evaluate(() => { activeProject().clips[0].type = 'image'; activeProject().clips[0].imgKey = 'x'; });
  const was = await project(page);
  if (isMobile) await page.locator('#dockBtnMedia').click();
  await page.locator('#btnAutoEdit').click();
  await page.locator('[data-auto="polish"]').click();
  await page.locator('#autoPaces [data-value="calm"]').click();
  await page.locator('#btnAutoStart').click();
  await expect.poll(() => page.evaluate(() => state.undoStack.length), { timeout: 60_000 }).toBe(1);
  const p = await project(page);
  const length = (x) => x.clips.reduce((sum, c) => sum + c.durationMs, 0);
  expect(length(was) - length(p)).toBeGreaterThan(3000);
  expect(p.voices.talk).toBeTruthy();
  const said = p.textLayers.filter((x) => x.caption).map((x) => x.text.replace(/\n/g, ' ')).join(' ');
  expect(said).toContain('היום נדבר על שמירת הזמן.');
  expect(said).not.toContain('אממ');
  const steps = await page.evaluate(() => pendingReview(activeProject())[0].change.steps.map((s) => s.operation));
  expect(steps).toEqual(expect.arrayContaining(['cutRanges', 'cleanVoice', 'captionSpeech']));
  await page.evaluate(() => undo());
  expect(await project(page)).toEqual(was);
});

test('the automatic edit keeps the standing rules: what they forbid is left out', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  await open(page, { before: JSON.stringify({ checked: ['noZooms', 'hebrewCaptions'], own: [] }), lines: ['Hello and welcome to all of you.', 2500, 'Today we talk about time.'], language: 'en' });
  const { skipped, steps } = await page.evaluate(async () => {
    const stop = new AbortController();
    const { skipped: out, change } = await autoEdit(activeProject(), { kind: 'polish', pace: 'fast' }, { signal: stop.signal, step() {} });
    return { skipped: out.map((x) => x.operation), steps: change.steps.map((s) => s.operation) };
  });
  expect(skipped).toContain('captionSpeech'); // English captions alone
  expect(steps).toContain('cutRanges');
  expect(steps).not.toContain('addZoom');
});

test('what comes out follows from the files', async ({ page, isMobile }) => {
  test.skip(isMobile, 'no page');
  await open(page, { heard: false });
  const kinds = await page.evaluate(() => {
    const clip = (ms, type = 'video', extra = {}) => Object.assign(newMediaClip(type, { name: 'x' }, { durationMs: ms, transitionIn: 'none' }, {}), { mediaKey: uid(), sourceDurationMs: ms, ...extra });
    const of = (clips) => { const p = { clips, textLayers: [], audioTracks: [], transcripts: {} }; relayoutMainClips(p); return autoKind(p); };
    return [of([clip(10 * 60e3)]), of([clip(90e3)]), of([clip(8000)]), of([clip(8000), clip(9000), clip(7000)]), of([clip(4000, 'image'), clip(4000, 'image')]), of([clip(5000, 'image'), clip(6 * 60e3)])];
  });
  expect(kinds).toEqual(['clips', 'polish', 'polish', 'story', 'story', 'clips']);
});

test('a question card says what it is and never whose name, and looks the same in the export', async ({ page, isMobile }) => {
  await open(page);
  if (isMobile) await page.locator('#dockBtnText').click(); else await page.locator('[data-shelf="text"]').click();
  await page.locator('#btnQuestion').click();
  await page.locator('#questionText').fill('@moshe שואל: למה?');
  await page.locator('#btnQuestionAdd').click();
  expect((await project(page)).textLayers).toEqual([]);
  await page.locator('#questionText').fill('האם מותר לענות אמן באמצע הלימוד?');
  await page.locator('#btnQuestionAdd').click();
  await expect(page.locator('#modalBackdrop')).toBeHidden();
  const [card] = (await project(page)).textLayers;
  expect(card).toMatchObject({ card: 'viewer', startMs: 0 });
  const words = await page.evaluate((tl) => {
    const ctx = document.createElement('canvas').getContext('2d');
    const seen = [];
    const fill = ctx.fillText.bind(ctx);
    ctx.fillText = (text, ...rest) => { seen.push([text, ctx.direction]); fill(text, ...rest); };
    drawTextLayer(ctx, tl, 1500, 360, 640, false);
    drawTextLayer(ctx, { ...tl, text: 'May I answer?' }, 1500, 360, 640, false);
    return seen;
  }, card);
  expect(words[0]).toEqual(['שאלת צופה', 'rtl']);
  expect(words).toContainEqual(['Viewer question', 'ltr']);
  expect(await tool(page, 'updateText', { textId: card.id, text: 'from @someone_1' })).toMatchObject({ error: { code: 'noNames' } });
});

test('the cover and the text of the post are kept, and the picture is saved in full size', async ({ page, isMobile }) => {
  await open(page);
  if (isMobile) await page.locator('#dockBtnMedia').click();
  await page.locator('#btnPost').click();
  await page.locator('#postName').fill('הרצון קודם לכוח: part 2');
  await page.locator('#postText').fill('שיעור קצר #ברכות');
  await page.locator('#btnCoverOther').click();
  await expect(page.locator('#btnCoverOther')).toBeEnabled({ timeout: 15000 });
  const download = page.waitForEvent('download');
  await page.locator('#btnCoverSave').click();
  expect((await download).suggestedFilename()).toMatch(/\.png$/);
  expect((await project(page)).post).toMatchObject({ title: 'הרצון קודם לכוח: part 2', text: 'שיעור קצר #ברכות', coverAtMs: expect.any(Number) });
  const size = await page.evaluate(() => coverPicture(activeProject(), activeProject().post).then((c) => [c.width, c.height]));
  expect(size).toEqual([1920, 1080]);
});

test('the look of a video is saved and given to another, and the house style goes into automatic edits', async ({ page, isMobile }) => {
  test.setTimeout(60_000);
  await open(page, { lines: ['שלום לכולם וברוכים הבאים.', 1500, 'היום נדבר על שמירת הזמן.'] });
  await page.evaluate(() => {
    edit('captionSpeech', { color: '#22D3EE', font: 'serif', posY: 0.7 });
    edit('updateClip', { clipId: 'scene', filter: 'cinema', vignette: 0.3 });
    edit('addText', { text: 'כותרת', startMs: 0, durationMs: 2000, font: 'display', color: '#FF7A1A' });
    edit('addSound', { type: 'music', track: 'piano', volume: 0.4 });
  });
  const open2 = async () => { if (isMobile) await page.locator('#dockBtnBrand').click(); else await page.locator('[data-shelf="brand"]').click(); await page.locator('#btnStyles').click(); };
  await open2();
  await page.locator('#styleName').fill('שיעורים');
  await page.locator('#btnStyleSave').click();
  await page.locator('[data-house]').click();
  await expect(page.locator('[data-house]')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  // Back to how it was, and then all of the look at once.
  await page.evaluate(() => { while (state.undoStack.length) undo(); edit('captionSpeech', {}); edit('addText', { text: 'אחרת', startMs: 0, durationMs: 2000 }); });
  const plain = await project(page);
  await open2();
  await page.locator('[data-use]').click();
  const styled = await project(page);
  expect(styled.clips[0]).toMatchObject({ filter: 'cinema', vignette: 0.3 });
  expect(styled.textLayers.filter((x) => x.caption).every((x) => x.color === '#22D3EE' && x.font === 'serif' && x.posY === 0.7)).toBe(true);
  expect(styled.textLayers.find((x) => !x.caption)).toMatchObject({ text: 'אחרת', font: 'display', color: '#FF7A1A' });
  expect(styled.audioTracks.find((x) => x.type === 'music')).toMatchObject({ genre: 'piano', volume: 0.4 });
  expect(styled.textLayers.map((x) => x.text.replace(/\n/g, ' '))).toEqual(plain.textLayers.map((x) => x.text.replace(/\n/g, ' ')));
  await page.evaluate(() => undo());
  expect(await project(page)).toEqual(plain);
  const { styles } = await tool(page, 'styles');
  expect(styles).toMatchObject([{ name: 'שיעורים', house: true }]);
  expect(await tool(page, 'batch', { steps: styles[0].steps, label: { en: 'Look', he: 'סגנון' } })).toMatchObject({ ok: true, changed: true });
  await page.evaluate(() => undo());
  const look = await page.evaluate(async () => { await autoEdit(activeProject(), { kind: 'polish', pace: 'fast' }, { signal: new AbortController().signal, step() {} }); const p = activeProject(); return [p.clips[0].filter, p.textLayers.find((x) => x.caption).color, p.audioTracks.some((a) => a.type === 'music')]; });
  expect(look).toEqual(['cinema', '#22D3EE', false]);
});

test('before listening, the dialog says in plain words what is downloaded', async ({ page }) => {
  await open(page, { heard: false });
  await page.evaluate(() => { Object.assign(activeProject().clips[0], { type: 'image', imgKey: 'x' }); openAutoModal(); });
  await expect(page.locator('#modalBody')).toContainText('huggingface.co');
  expect(await page.locator('#modalBody').innerText()).not.toMatch(/<|&lt;|\{/);
});
