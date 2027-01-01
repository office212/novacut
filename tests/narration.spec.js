// @ts-check
// A text read aloud: how it is written out before it is read, the voices, and the narration on the timeline.
// The large models are not here: what they give is stood in for. tests/real-voice.spec.js runs them.
const { test, expect } = require('@playwright/test');

const MODELS = ['voice', 'tone'];

/** Opens the editor with a stand-in for the voice engine, that remembers what it was asked. here: the models that are on the device. */
async function open(page, { here = MODELS, lang = 'he' } = {}) {
  await page.addInitScript((code) => { if (!sessionStorage.started) { localStorage.clear(); localStorage.setItem('novacut_lang', code); sessionStorage.started = '1'; } }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate((list) => {
    window.asked = [];
    window.models = new Set(list);
    ModelStore.has = async (id) => models.has(id);
    ModelStore.download = async (id, { onProgress = () => {} } = {}) => { if (!models.has(id)) asked.push({ download: id }); models.add(id); onProgress(1); };
    ModelStore.remove = async (id) => { models.delete(id); };
    window.loadVoice = async (ids, { step = () => {} } = {}) => { for (const id of ids) await ModelStore.download(id, { onProgress: (x) => step('download', x) }); step('load'); };
    VoiceEngine.run = async (work, args, signal) => {
      await new Promise((resolve) => setTimeout(resolve, window.slow || 1));
      if (signal && signal.aborted) throw new DOMException('stopped', 'AbortError');
      asked.push({ work, text: args.text, slow: args.slow, samples: args.samples && args.samples.length, to: args.to && args.to[0] });
      const hum = (n) => Float32Array.from({ length: n }, (_, i) => 0.1 * Math.sin(i / 20));
      if (work === 'speak') { // a fifth of a second for each word
        const n = args.text.split(/\s+/).length;
        return { samples: hum(n * 4410), rate: 22050, words: Array.from({ length: n }, (_, i) => [i * 4410, (i + 1) * 4410]) };
      }
      return work === 'recolor' ? { samples: args.samples } : new Float32Array(256).fill(0.25);
    };
    Object.assign(activeProject(), { audioTracks: [], textLayers: [] });
    state.activeShelf = 'audio';
    state.timeMs = 1000;
    clearUndo();
    saveProjects();
    refreshEditorUI();
    renderShelf();
  }, here);
}
const project = (page) => page.evaluate(() => JSON.parse(JSON.stringify(activeProject())));
const said = (page, text) => page.evaluate((x) => partsToSay(x).map((part) => part.text), text);

test('a Hebrew text is written out as it is said: numbers in their gender, dates, hours, money and short forms', async ({ page }) => {
  await page.goto('/app/');
  for (const [written, spoken] of [
    ['ב־5 דקות ו-3 ימים, 2 שקלים, 2 דקות, 1 שקל.', 'בחמש דקות ושלושה ימים, שני שקלים, שתי דקות, שקל אחד.'],
    ['שיעור 12 ב-12.3.2027 בשעה 8:30, עמ\' 45.', 'שיעור שתים עשרה בשנים עשר במרץ אלפיים עשרים ושבע בשעה שמונה ושלושים, עמוד ארבעים וחמש.'],
    ['המחיר 19.90 ₪ או $20, הנחה של 15%.', 'המחיר תשעה עשר שקלים ותשעים אגורות או עשרים דולר, הנחה של חמישה עשר אחוז.'],
    ['1,250,000 אנשים ו-12 חודשים', 'מיליון מאתיים וחמישים אלף אנשים ושנים עשר חודשים.'],
    ['בשנת 1948', 'בשנת אלף תשע מאות ארבעים ושמונה.'],
    ['3.5 קילו, 2.75', 'שלושה וחצי קילו, שתיים נקודה שבעים וחמש.'],
    ['התקשרו 050-1234567', 'התקשרו אפס חמש אפס, אחת שתיים שלוש ארבע חמש שש שבע.'],
    ['20-30 איש, 3-5 דקות', 'עשרים עד שלושים איש, שלוש עד חמש דקות.'],
    ['ה-3 בינואר, 1/2 שעה', 'השלושה בינואר, חצי שעה.'],
    ['ברוך ה\'. ר\' עקיבא אמר: "הכול צפוי".', 'ברוך השם. רבי עקיבא אמר: הכול צפוי.'],
    ['צה"ל וארה"ב ע"י ד"ר כהן (מומחה) - בית-ספר', 'צה"ל וארצות הברית על ידי דוקטור כהן, מומחה, בית ספר.'],
    ['הורידו את NovaCut, זה MP4!', 'הורידו את NovaCut, זה MP4!'],
    ['שָׁלוֹם לְכֻלָּם', 'שלום לכלם.'] // the vowel points are not for the model
  ]) expect((await said(page, written)).join(' '), written).toBe(spoken);
  // A letter by itself is called by its name, which is given in sounds.
  expect(await said(page, 'דף ב\' ופרק ג\'')).toEqual(['דף \uE000bˈet\uE001 ופרק \uE000ɡˈimel\uE001.']);
  // English is left as it is, and a title with a period does not end a sentence.
  expect(await said(page, 'Dr. Smith said 3.5 is fine. OK? "Yes"!')).toEqual(['Dr Smith said 3.5 is fine.', 'OK?', 'Yes!']);
  expect(await page.evaluate(() => partsToSay('— … !\n\n'))).toEqual([]);
});

test('a long sentence is read in parts, a new line is a longer rest, and every word has its time', async ({ page }) => {
  await page.goto('/app/');
  const parts = await page.evaluate(() => partsToSay(`${'מילה ארוכה מאוד '.repeat(40)}סוף.\nשורה שנייה. ועוד משפט.`));
  expect(parts.every((x) => x.text.length <= 241)).toBe(true);
  expect(parts.map((x) => x.source !== null)).toEqual([true, false, false, true, true]);
  expect(parts.map((x) => x.restMs)).toEqual([90, 90, 620, 260, 0]);
  // As many written words as said ones: each has its own time. A number gets all of its words.
  const words = await page.evaluate(() => [
    wordsOverTime('שלום לכולם', [[0, 500], [600, 1000]]), wordsOverTime('מי לומד 23 דקות', [[0, 100], [100, 500], [500, 900], [900, 1300], [1300, 1700]]),
    wordsOverTime('in the house', [[0, 300], [300, 800]]), wordsOverTime('— !', [[0, 100]])
  ]);
  expect(words[0]).toEqual([{ text: 'שלום', startMs: 0, endMs: 500 }, { text: 'לכולם', startMs: 600, endMs: 1000 }]);
  expect(words[1].map((w) => [w.text, w.startMs, w.endMs])).toEqual([['מי', 0, 100], ['לומד', 100, 500], ['23', 500, 1300], ['דקות', 1300, 1700]]);
  expect(words[2].map((w) => w.text)).toEqual(['in', 'the', 'house']);
  expect(words[2].every((w, i) => w.endMs > w.startMs && (!i || w.startMs === words[2][i - 1].endMs))).toBe(true);
  expect(words[3]).toEqual([]);
});

test('a text becomes a narration where the playhead is, with its words, ready for captions; it can be changed and read again', async ({ page }) => {
  await open(page);
  await page.locator('#btnNarration').click();
  await expect(page.locator('#btnSay')).toBeDisabled();
  await page.locator('#sayText').fill('שלום לכולם. זה NovaCut ב-5 דקות.');
  await page.locator('[data-voice="yonatan"]').click();
  await page.locator('#btnSay').click();
  await expect.poll(async () => (await project(page)).audioTracks.length).toBe(1);
  let p = await project(page);
  const [sound] = p.audioTracks;
  expect(sound).toMatchObject({ type: 'file', voice: true, startMs: 1000, text: 'שלום לכולם. זה NovaCut ב-5 דקות.', sayVoice: 'yonatan', sayPace: 1, name: 'קריינות: שלום לכולם. זה NovaCut ב-5 דקות.' });
  expect(sound.durationMs).toBe(1460); // six words and a rest
  expect(p.transcripts[sound.mediaKey]).toMatchObject({ language: 'he', words: [[0, 200, 'שלום'], [200, 400, 'לכולם.'], [660, 860, 'זה'], [860, 1060, 'NovaCut'], [1060, 1260, 'ב-5'], [1260, 1460, 'דקות.']] });
  expect(await page.evaluate(() => asked.map((x) => x.work).filter(Boolean))).toEqual(['speak', 'recolor', 'speak', 'recolor']);
  // It is as loud as speech should be, and captions come from it without listening.
  expect(await page.evaluate((key) => { const meter = new VoiceLoudness(22050); const x = uploadedAudioBuffers[key].getChannelData(0); meter.add(x, x); return uploadedAudioBuffers[key].duration > 1 && Math.max(...x) <= 0.96 && Math.max(...x) > 0.2; }, sound.mediaKey)).toBe(true);
  await page.evaluate(() => edit('captionSpeech', {}));
  expect((await project(page)).textLayers.map((x) => x.text).join(' ')).toContain('NovaCut');
  // The same sound, with another text: it stays where it is and as loud as it was.
  await page.evaluate((id) => { edit('updateSound', { soundId: id, volume: 0.5 }); edit('moveItem', { itemId: id, startMs: 2500 }); state.selectedId = id; state.selectedType = 'audio'; refreshEditorUI(); openNarrationModal({ soundId: id }); }, sound.id);
  await expect(page.locator('#sayText')).toHaveValue('שלום לכולם. זה NovaCut ב-5 דקות.');
  await expect(page.locator('[data-voice="yonatan"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#sayText').fill('טקסט אחר');
  await page.locator('#btnSay').click();
  await expect.poll(async () => (await project(page)).audioTracks[0].text).toBe('טקסט אחר');
  p = await project(page);
  expect(p.audioTracks).toHaveLength(1);
  expect(p.audioTracks[0]).toMatchObject({ id: sound.id, startMs: 2500, volume: 0.5, durationMs: 400 });
  // One change, and Undo brings back the first.
  await page.evaluate(() => undo());
  expect((await project(page)).audioTracks[0]).toMatchObject({ mediaKey: sound.mediaKey, text: 'שלום לכולם. זה NovaCut ב-5 דקות.' });
});

test('a voice is downloaded only when it is asked for, and making a narration can be stopped', async ({ page }) => {
  await open(page, { here: [] });
  await page.evaluate(() => openNarrationModal({ text: 'שלום. '.repeat(50) }));
  const go = page.locator('#btnSay');
  await expect(go).toContainText('98 MB');
  await expect(page.locator('[data-hear]')).toHaveCount(0);
  await page.locator('[data-voice="daniel"]').click();
  await expect(go).toContainText('229 MB');
  expect(await page.evaluate(() => asked)).toEqual([]);
  const before = await project(page);
  await page.evaluate(() => { window.slow = 100; });
  await go.click();
  await expect(page.locator('#speechProgress b')).toHaveText('מקריא את הטקסט');
  await page.locator('#btnSpeechStop').click();
  await expect(page.locator('#btnListening')).toBeHidden();
  expect(await project(page)).toEqual(before);
  expect(await page.evaluate(() => asked.filter((x) => x.download).map((x) => x.download))).toEqual(['voice', 'tone']);
});

test('a voice of one\'s own is made from a recording with consent, kept only on the device, used, and deleted', async ({ page }) => {
  await open(page);
  const made = await page.evaluate(async () => {
    const samples = Float32Array.from({ length: 22050 * 8 }, (_, i) => 0.3 * Math.sin(i / 15));
    registerMedia('me', speechWav(samples, 22050), { kind: 'audio', name: 'אני מדבר', durationMs: 8000 });
    registerMedia('tiny', speechWav(samples.subarray(0, 22050 * 2), 22050), { kind: 'audio', name: 'קצר', durationMs: 2000 });
    edit('addSound', { type: 'file', mediaKey: 'me', voice: true });
    edit('addSound', { type: 'file', mediaKey: 'tiny', voice: true });
    openNarrationModal({ text: 'שלום' });
    return true;
  });
  expect(made).toBe(true);
  await page.locator('#btnOwnVoice').click();
  await expect(page.locator('[data-from]')).toHaveCount(1); // two seconds are not enough
  await expect(page.locator('#btnOwnVoiceLearn')).toBeDisabled();
  await page.locator('#ownVoiceName').fill('הקול של חיים');
  await page.locator('#btnOwnVoiceMine').click();
  await page.locator('#btnOwnVoiceLearn').click();
  const row = page.locator('[data-voice^="own-"]');
  await expect(row).toContainText('הקול של חיים');
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#sayText')).toHaveValue('שלום'); // what was written is still there
  expect(await page.evaluate(() => asked.find((x) => x.work === 'toneOf').samples)).toBeGreaterThan(22050 * 7);
  await page.locator('#btnSay').click();
  await expect.poll(async () => (await project(page)).audioTracks.length).toBe(3);
  expect(await page.evaluate(() => asked.find((x) => x.work === 'recolor').to)).toBe(0.25);
  // The project knows only the id of the voice, never the voice.
  const p = await project(page);
  const [own] = await page.evaluate(() => ownVoices());
  expect(p.audioTracks[2].sayVoice).toBe(own.id);
  expect(JSON.stringify(p)).not.toContain(own.tone.slice(0, 40));
  const voices = await page.evaluate(() => callAgentTool('voices', {}));
  expect(JSON.stringify(voices)).not.toContain(own.tone.slice(0, 40));
  expect(voices.voices.find((v) => v.own)).toMatchObject({ name: 'הקול של חיים', ready: true });
  await page.evaluate(() => openNarrationModal());
  page.once('dialog', (d) => d.dismiss());
  await page.locator('[data-forget]').click();
  await expect(row).toHaveCount(1); // it can't be brought back, so it asks first
  page.once('dialog', (d) => d.accept());
  await page.locator('[data-forget]').click();
  await expect(row).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('novacut_own_voices'))).toBe('[]');
});

test('a recording without enough speech makes no voice, and says so', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    registerMedia('still', speechWav(new Float32Array(22050 * 9), 22050), { kind: 'audio', name: 'שקט', durationMs: 9000 });
    edit('addSound', { type: 'file', mediaKey: 'still', voice: true });
    openOwnVoiceModal({ text: 'x' });
  });
  await page.locator('#btnOwnVoiceMine').click();
  await page.locator('#btnOwnVoiceLearn').click();
  await expect(page.locator('#modalBody [role="alert"]')).toContainText('6 שניות');
  expect(await page.evaluate(() => ownVoices())).toEqual([]);
});

test('a service in the cloud is used only when it is chosen: it gets the text, the key goes only to it, and its sound comes back', async ({ page }) => {
  await open(page, { lang: 'en' });
  const calls = [];
  await page.route('https://voice.example/**', async (route) => {
    calls.push({ url: route.request().url(), headers: route.request().headers(), body: route.request().postDataJSON() });
    if (calls.length === 1) { await route.fulfill({ status: 401, headers: { 'access-control-allow-origin': '*' } }); return; }
    const wav = await page.evaluate(async () => [...new Uint8Array(await speechWav(Float32Array.from({ length: 24000 }, (_, i) => 0.2 * Math.sin(i / 9)), 24000).arrayBuffer())]);
    await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'audio/wav' }, body: Buffer.from(wav) });
  });
  await page.evaluate(() => openNarrationModal({ text: 'Hello, שלום.' }));
  await expect(page.locator('#voiceService')).toHaveCount(0);
  await page.locator('#sayEngines [data-value="cloud"]').click();
  await expect(page.locator('#voiceService .notice')).toContainText('The text leaves this device');
  await page.locator('#btnSay').click();
  await expect(page.locator('#modalBody [role="alert"]')).toBeVisible(); // there is no address yet
  expect(calls).toEqual([]);
  await page.locator('#cloudAddress').fill('https://voice.example/v1');
  await page.locator('#cloudModel').fill('reader-1');
  await page.locator('#cloudVoice').fill('sage');
  await page.locator('#cloudKey').fill('test-key');
  await expect(page.locator('#voiceService .notice')).toContainText('voice.example');
  await page.locator('#btnSay').click();
  await expect(page.locator('#modalBody [role="alert"]')).toHaveText('The service did not accept the key.');
  await page.locator('#btnSay').click();
  await expect.poll(async () => (await project(page)).audioTracks.length).toBe(1);
  expect(calls[1].url).toBe('https://voice.example/v1/audio/speech');
  expect(calls[1].headers.authorization).toBe('Bearer test-key');
  expect(calls[1].headers.referer).toBeUndefined();
  expect(calls[1].body).toEqual({ model: 'reader-1', input: 'Hello, שלום.', voice: 'sage', response_format: 'wav', speed: 1 });
  const p = await project(page);
  expect(p.audioTracks[0]).toMatchObject({ sayVoice: 'cloud', durationMs: 1000 });
  expect(JSON.stringify(p)).not.toContain('test-key');
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('test-key'); // the person did not ask to keep it
});

test('an agent reads a text aloud as one change of its own, and is told when the voice is not on the device', async ({ page }) => {
  await open(page);
  const done = await page.evaluate(() => callAgentTool('narrate', { text: 'Hello from the agent.', startMs: 3000 }));
  expect(done).toMatchObject({ ok: true, durationMs: 800 });
  const p = await project(page);
  expect(p.audioTracks[0]).toMatchObject({ startMs: 3000, sayVoice: 'noa', text: 'Hello from the agent.' });
  expect(await page.evaluate(() => { const last = state.undoStack.length; callAgentTool('undo', {}); return last; })).toBe(1);
  expect((await project(page)).audioTracks).toEqual([]);
  const refused = await page.evaluate(async () => {
    models.clear();
    const out = [];
    for (const args of [{ text: 'x', voice: 'nobody' }, { text: 'x' }]) { try { out.push(await callAgentTool('narrate', args)); } catch (e) { out.push(e.code); } }
    return out.map((x) => (typeof x === 'string' ? x : x.code || (x.error && x.error.code) || JSON.stringify(x)));
  });
  expect(refused).toEqual(['unknownVoice', 'noModel']);
});
