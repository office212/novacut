// @ts-check
// Editing by text, and finding pauses, hesitations and repetitions: nothing changes before someone says so.
const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });

/**
 * A talk whose words are heard as tones: [text, startMs, endMs]. Under it a soft hiss, so that a pause is quiet but not
 * silent. It is a video clip of its own color, or a voice over a scene, with music under it if asked for.
 */
async function open(page, { words, language = 'en', lang = 'en', durationMs, music = false, isMobile = false }) {
  await page.addInitScript((code) => { localStorage.clear(); localStorage.setItem('novacut_lang', code); }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(({ words, language, durationMs, music }) => {
    const rate = 16000;
    const buffer = new AudioBuffer({ length: durationMs / 1000 * rate, sampleRate: rate, numberOfChannels: 2 });
    const data = new Float32Array(buffer.length);
    let seed = 1;
    for (let i = 0; i < data.length; i++) { seed = (seed * 16807) % 2147483647; data[i] = (seed / 2147483647 - 0.5) * 0.004; }
    words.forEach(([, from, to]) => { for (let i = from / 1000 * rate; i < to / 1000 * rate; i++) data[i] += 0.3 * Math.sin(i * 0.12); });
    [0, 1].forEach((ch) => buffer.copyToChannel(data, ch));
    registerMedia('talk', wavFile([buffer]));
    const p = activeProject();
    p.clips = [Object.assign(newMediaClip('scene', { name: 'Scene' }, { scenePreset: 'neonCity', durationMs, transitionIn: 'none' }, {}), { id: 'scene' })];
    p.textLayers = [];
    p.audioTracks = [{ id: 'voice', type: 'file', voice: true, mediaKey: 'talk', name: 'Talk', startMs: 0, srcStartMs: 0, durationMs, sourceDurationMs: durationMs, volume: 1 }];
    if (music) p.audioTracks.push({ id: 'music', type: 'file', mediaKey: 'song', name: 'Song', startMs: 0, srcStartMs: 0, durationMs, sourceDurationMs: durationMs, volume: 0.3 });
    edit('setTranscript', { mediaKey: 'talk', language, words: words.map(([text, startMs, endMs]) => ({ text, startMs, endMs })) });
    edit('captionSpeech', {});
    clearUndo();
    refreshEditorUI();
  }, { words, language, durationMs, music });
  if (isMobile) await page.locator('#dockBtnText').click(); else await page.locator('[data-shelf="text"]').click();
}
/** Words one after another: each 300 ms with 100 ms after it. A number is a pause. */
function say(list, at = 500) {
  const words = [];
  list.forEach((x) => {
    if (typeof x === 'number') { at += x; return; }
    words.push([x, at, at + 300]);
    at += 400;
  });
  return { words, durationMs: at + 400 };
}
const said = (page) => page.evaluate(() => spokenWords(activeProject()).map((w) => w.text).join(' '));
const captions = (page) => page.evaluate(() => captionsOf(activeProject()).map((tl) => tl.text.replace(/\n/g, ' ')).join(' '));
const length = (page) => page.evaluate(() => videoDurationMs(activeProject()));

test('words are marked and cut: the voice, the captions and the picture close up, and one undo brings them back', async ({ page, isMobile }) => {
  await open(page, { ...say(['Today', 'we', 'really', 'really', 'learn', 'Torah.', 900, 'Thank', 'you.']), isMobile });
  const before = await length(page);
  await page.locator('#btnEditByText').click();
  const words = page.locator('#spokenText .u:not(.pause)');
  await expect(words).toHaveText(['Today', 'we', 'really', 'really', 'learn', 'Torah.', 'Thank', 'you.']);
  await expect(page.locator('#spokenText .pause')).toHaveCount(1);
  await expect(page.locator('#btnCutWords')).toBeDisabled();
  await words.nth(2).click();
  expect(await page.evaluate(() => state.timeMs)).toBe(1300); // the picture goes there
  await page.locator('#btnExtendWords').click();
  await words.nth(3).click();
  await expect(page.locator('#btnCutWords')).toContainText('0.8');
  await page.locator('#btnCutWords').click();
  expect(await said(page)).toBe('Today we learn Torah. Thank you.');
  expect(await captions(page)).toBe('Today we learn Torah. Thank you.');
  expect(Math.abs(before - 800 - await length(page))).toBeLessThan(60);
  const [learn, parts] = await page.evaluate(() => [spokenWords(activeProject())[2], activeProject().audioTracks.map((a) => [a.startMs, a.srcStartMs, a.durationMs])]);
  expect(Math.abs(learn.startMs - 1300)).toBeLessThan(60);
  expect(parts.length).toBe(2);
  expect(parts[1][0]).toBe(parts[0][2]); // no gap
  await expect(words).toHaveText(['Today', 'we', 'learn', 'Torah.', 'Thank', 'you.']);
  await page.evaluate(() => undo());
  expect(await said(page)).toBe('Today we really really learn Torah. Thank you.');
  expect(await length(page)).toBe(before);
  await expect(words).toHaveCount(8);
});

test('the keyboard marks and cuts, in the direction of the text', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone has no keyboard');
  await open(page, { ...say(['ברוכים', 'הבאים', 'אה', 'לשיעור', '5', 'של', 'NovaCut.']), language: 'he', lang: 'he' });
  await page.locator('#btnEditByText').click();
  const text = page.locator('#spokenText');
  await expect(text.locator('p')).toHaveAttribute('dir', 'rtl');
  await expect(text.locator('.um')).toHaveText('אה');
  await text.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowLeft'); // on to the next word, which is on the left
  await page.keyboard.press('ArrowLeft');
  await expect(text.locator('[aria-selected="true"]')).toHaveText('אה');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(text.locator('[aria-selected="true"]')).toHaveText(['אה', 'לשיעור']);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Delete');
  expect(await said(page)).toBe('ברוכים הבאים לשיעור 5 של NovaCut.');
  await expect(text).toBeFocused();
  const change = await page.evaluate(() => changesOf(activeProject().id).at(-1).summary);
  expect(change.he).toContain('חיתוך המילים');
});

test('dragging marks words, and the search finds the next place', async ({ page, isMobile }) => {
  test.skip(isMobile, 'with a mouse');
  await open(page, say(['one', 'two', 'three', 'four', 1600, 'two', 'three', 'five']));
  await page.locator('#btnEditByText').click();
  const words = page.locator('#spokenText .u:not(.pause)');
  const center = async (i) => { const b = await words.nth(i).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await page.mouse.move(...(/** @type {[number, number]} */ (await center(0))));
  await page.mouse.down();
  await page.mouse.move(...(/** @type {[number, number]} */ (await center(2))), { steps: 4 });
  await page.mouse.up();
  const marked = page.locator('#spokenText [aria-selected="true"]');
  await expect(marked).toHaveText(['one', 'two', 'three']);
  await page.locator('#textFind').fill('Two thr');
  await page.locator('#textFind').press('Enter');
  await expect(marked).toHaveText(['two', 'three']);
  expect(await page.evaluate(() => state.timeMs)).toBeGreaterThan(3000);
  await page.locator('#textFind').press('Enter'); // round again from the start
  expect(await page.evaluate(() => state.timeMs)).toBeLessThan(2000);
  await page.locator('#textFind').fill('nine');
  await page.locator('#btnFindNext').click();
  await expect(page.locator('#toastBox')).toHaveText('Not found');
});

test('pauses are listed, heard, and cut in one step. Music plays on', async ({ page, isMobile }) => {
  await open(page, { ...say(['One', 'two.', 1200, 'Three', 'four.', 500, 'Five', 2000, 'six.']), music: true, isMobile });
  const before = await length(page);
  await page.locator('#btnEditByText').click();
  await page.locator('#speechTabs [data-value="pauses"]').click();
  const rows = page.locator('.proposal-row');
  await expect(rows).toHaveCount(2);
  await expect(page.locator('#proposalTotal')).toContainText('2 of 2');
  await expect(rows.first()).toContainText('1.3');
  await expect(rows.first()).toContainText('One two.');
  expect(await page.evaluate(() => state.undoStack.length)).toBe(0); // nothing changed yet
  expect(await length(page)).toBe(before);
  // Each pause is found where it is: 250 ms of it are left.
  const found = await page.evaluate(() => proposal.items.map((x) => [x.fromMs, x.toMs]));
  [[1325, 2375], [4225, 6075]].forEach(([from, to], i) => { expect(Math.abs(found[i][0] - from)).toBeLessThan(45); expect(Math.abs(found[i][1] - to)).toBeLessThan(45); });
  // Heard as if it were cut.
  await page.locator('#btnProposalListen').click();
  await page.evaluate(() => { state.timeMs = 1200; });
  await expect.poll(() => page.evaluate(() => state.timeMs)).toBeGreaterThan(2300);
  await page.evaluate(() => pausePlayback());
  await rows.nth(1).locator('input').uncheck();
  await expect(page.locator('#proposalTotal')).toContainText('1 of 2');
  await page.locator('#btnProposalCut').click();
  expect(Math.abs(before - 1050 - await length(page))).toBeLessThan(60);
  const sounds = await page.evaluate(() => activeProject().audioTracks.map((a) => [a.id, a.startMs, a.srcStartMs, a.durationMs]));
  expect(sounds.filter((a) => a[0] !== 'music').length).toBe(2);
  expect(sounds.filter((a) => a[0] === 'music')).toEqual([['music', 0, 0, await length(page)]]);
  await expect(rows).toHaveCount(1); // looked for again
  expect(await page.evaluate(() => [state.undoStack.length, changesOf(activeProject().id).at(-1).source])).toEqual([1, 'automatic']);
  await page.evaluate(() => undo());
  expect(await length(page)).toBe(before);
});

test('the threshold and the lengths decide what is a pause', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same on a phone');
  await open(page, say(['One', 300, 'two.', 1200, 'Three']));
  const count = (/** @type {any} */ options) => page.evaluate(async (o) => { await measureLevels(activeProject()); return findPauses(activeProject(), o).length; }, options);
  expect(await count({})).toBe(1);
  expect(await count({ minMs: 300, keepMs: 100 })).toBe(4);
  expect(await count({ minMs: 1500 })).toBe(0);
  expect(await count({ quieterThanDb: -70 })).toBe(0); // the hiss is louder than that
  const level = await page.evaluate(() => usualPauseLevel(activeProject()));
  expect(level).toBeGreaterThan(-60);
  expect(level).toBeLessThan(-25);
});

test('hesitations and repetitions are found, and what may be on purpose is not ticked', async ({ page, isMobile }) => {
  await open(page, { ...say(['So', 'um,', 'I', 'I', 'think', 'this', 'is', 'this', 'is', 'very', 'very', 'good,', 'you', 'know,', 'b-', 'because', 'the', 'uh', 'the', 'end.']), isMobile });
  await page.locator('#btnEditByText').click();
  await page.locator('#speechTabs [data-value="fillers"]').click();
  const marks = page.locator('.proposal-row mark');
  await expect(marks).toHaveText(['um, I', 'this is', 'very', 'b-', 'the uh']);
  expect(await page.locator('.proposal-row input').evaluateAll((all) => all.map((x) => /** @type {HTMLInputElement} */ (x).checked))).toEqual([true, true, false, true, true]);
  await page.locator('#fillersAlso').fill('you know');
  await page.locator('#fillersAlso').press('Tab');
  await expect(marks).toHaveText(['um, I', 'this is', 'very', 'you know, b-', 'the uh']);
  await page.locator('#btnProposalCut').click();
  expect(await said(page)).toBe('So I think this is very very good, because the end.');
  expect(await captions(page)).toBe('So I think this is very very good, because the end.');
});

test('Hebrew hesitations and repetitions', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same on a phone');
  await open(page, { ...say(['אז', 'אה,', 'אני', 'אני', 'רוצה', 'את', 'את', 'הספר', 'לאט', 'לאט.', 'אממ', 'זהו.']), language: 'he', lang: 'he' });
  const found = await page.evaluate(() => findFillers(activeProject()).map((x) => [x.text, x.sure]));
  expect(found).toEqual([['אה, אני', true], ['את', true], ['לאט', false], ['אממ', true]]);
});

test('an agent finds the same and cuts it with the same operation', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same on a phone');
  await open(page, say(['One', 'um', 'two.', 1200, 'Three']));
  const result = await page.evaluate(async () => {
    const api = /** @type {any} */ (window).novacut;
    const pauses = await api.findPauses({ minMs: 800 });
    const fillers = await api.findFillers();
    const done = api.run('cutRanges', { ranges: pauses.pauses.concat(fillers.fillers).map(({ fromMs, toMs }) => ({ fromMs, toMs })) });
    return { pauses, fillers, done, bad: await api.findPauses({ minMs: 'x' }) };
  });
  expect(result.pauses).toMatchObject({ ok: true, pauses: [{ pauseMs: 1300 }] });
  expect(result.fillers.fillers).toMatchObject([{ text: 'um', sure: true }]);
  expect(result.done).toMatchObject({ ok: true, changed: true, result: { cuts: 2 } });
  expect(result.bad).toMatchObject({ ok: false, error: { code: 'badArgument' } });
  expect(await said(page)).toBe('One two. Three');
});

test('a long talk: two thousand pauses are cut in one step, and the text opens fast', async ({ page, isMobile }) => {
  test.skip(isMobile, 'measured once');
  const times = await page.addInitScript(() => localStorage.clear()).then(() => page.goto('/app/')).then(() => page.evaluate(async () => {
    const p = activeProject();
    const durationMs = 2 * 3600e3;
    const words = Array.from({ length: 18000 }, (_, i) => ({ text: i % 9 === 8 ? 'end.' : 'word' + (i % 50), startMs: i * 400, endMs: i * 400 + 300 }));
    p.clips = [Object.assign(newMediaClip('video', { name: 'Talk' }, { mediaKey: 'talk', durationMs, sourceDurationMs: durationMs, transitionIn: 'none' }, {}), { id: 'talk1' })];
    p.textLayers = [];
    p.audioTracks = [];
    edit('setTranscript', { mediaKey: 'talk', language: 'en', words });
    edit('captionSpeech', {});
    const ranges = Array.from({ length: 2000 }, (_, i) => ({ fromMs: i * 3600 + 3510, toMs: i * 3600 + 3590 + 20 }));
    const time = async (run) => { const at = performance.now(); await run(); document.body.offsetHeight; return Math.round(performance.now() - at); };
    const cut = await time(() => edit('cutRanges', { ranges }));
    const clips = activeProject().clips.length;
    state.activeShelf = 'text';
    const text = await time(() => openSpeechPanel());
    const mark = await time(() => setMark(100, 105));
    const one = await time(() => cutMarked());
    return { cut, clips, text, mark, one, words: spokenWords(activeProject()).length };
  }));
  console.log('a long talk: ' + JSON.stringify(times));
  expect(times.clips).toBe(2000);
  expect(times.words).toBe(18000 - 6);
  expect(times.cut).toBeLessThan(15000);
  expect(times.text).toBeLessThan(3000);
  expect(times.one).toBeLessThan(5000);
});

test('zooms come on what is stressed, are shown first, and never fall into a beat', async ({ page, isMobile }) => {
  // Ten sentences; the third, the sixth and the last are said louder.
  const words = [];
  let at = 500;
  for (let s = 0; s < 10; s++) { for (let w = 0; w < 6; w++) { words.push([w === 5 ? 'end.' : `s${s}w${w}`, at, at + 300]); at += 400; } at += 500 + (s % 3) * 300; }
  await open(page, { words, durationMs: at + 400, isMobile });
  await page.evaluate(async (spans) => { // the same recording, with some sentences at a fifth of the loudness
    const buffer = await new OfflineAudioContext(2, 16000, 16000).decodeAudioData(await sessionBlobs.get('talk').arrayBuffer());
    spans.forEach(([from, to], s) => { if (![2, 5, 9].includes(s)) [0, 1].forEach((ch) => { const d = buffer.getChannelData(ch); for (let i = from * 16; i < to * 16; i++) d[i] *= 0.2; }); });
    registerMedia('talk', wavFile([buffer]));
  }, Array.from({ length: 10 }, (_, s) => [words[s * 6][1], words[s * 6 + 5][2]]));
  await page.locator('#btnEditByText').click();
  await page.locator('#speechTabs [data-value="zooms"]').click();
  await page.locator('#zoomStyles [data-value="lively"]').click();
  const rows = page.locator('.proposal-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText('s2w0');
  const pose = () => page.evaluate(() => clipPose(activeProject().clips[0], proposal.items[0].fromMs + 1200).scale);
  expect(await pose()).toBe(1);
  await rows.first().locator('button').click(); // shown in the picture, not added
  expect(await pose()).toBeGreaterThan(1.05);
  await page.evaluate(() => pausePlayback());
  expect(await pose()).toBe(1);
  expect(await page.evaluate(() => activeProject().clips[0].keyframes)).toBeUndefined();
  await page.locator('#btnProposalCut').click();
  const keys = await page.evaluate(() => activeProject().clips[0].keyframes.map((k) => k.scale > 1));
  expect(keys).toEqual([0, 1, 2].flatMap(() => [false, true, true, false]));
  expect(await page.evaluate(() => state.undoStack.length)).toBe(1);
  await expect(rows).toHaveCount(0); // where it moves already, nothing more is proposed
  expect(await page.evaluate(() => [isSteady([0, 8000, 16000, 24000]), isSteady([0, 8000, 19000, 24000])])).toEqual([true, false]);
});
