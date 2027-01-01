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
  await page.evaluate(() => document.fonts.load(textFont({}, 30), 'אa').then(() => {})); // lines are broken by their width in this font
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

/** Puts a recording of speech in the project, once, and what was heard in it. */
async function speak(page, language, words) {
  const said = require('./speech/said.json')[language];
  await page.evaluate(([lang, durationMs, list]) => {
    const p = activeProject();
    Object.assign(p.clips[0], { type: 'scene', durationMs: 60000 });
    p.clips.length = 1;
    p.audioTracks = [{ id: 'voice', type: 'file', mediaKey: 'talk', name: 'Talk', startMs: 1000, srcStartMs: 0, durationMs, sourceDurationMs: durationMs, volume: 1 }];
    relayoutMainClips(p);
    clearUndo();
    edit('setTranscript', { mediaKey: 'talk', language: lang, words: list });
  }, /** @type {[string, number, any]} */ ([language, said.durationMs, words || heardIn(language)]));
}
const heardIn = (language) => require('./speech/heard.json')[language].parts[0].words.map((w) => ({ text: w.text, startMs: Math.round(w.startMs), endMs: Math.round(Math.max(w.startMs, w.endMs)) }));

for (const language of ['he', 'en']) {
  test(`captions of real speech in ${language} are easy to read, and each word has its time`, async ({ page }) => {
    await open(page);
    await speak(page, language);
    const { captions, spoken, widest } = await page.evaluate(() => {
      edit('captionSpeech', {});
      const p = activeProject();
      const ctx = document.getElementById('previewCanvas').getContext('2d');
      const size = previewSize(p);
      return { captions: p.textLayers, spoken: spokenWords(p), widest: Math.max(...p.textLayers.map((tl) => measureTextLayer(ctx, tl, size.h).w)) / size.w };
    });
    expect(captions.length).toBeGreaterThanOrEqual(3);
    expect(captions.flatMap((c) => c.text.split(/\s/))).toEqual(spoken.map((w) => w.text));
    expect(captions.flatMap((c) => c.words.map(([from, to]) => [c.startMs + from, c.startMs + to]))).toEqual(spoken.map((w) => [w.startMs, w.endMs]));
    expect(widest).toBeLessThanOrEqual(0.87);
    captions.forEach((c, i) => {
      expect(c.lang).toBe(language);
      const lines = c.text.split('\n');
      expect(lines.length).toBeLessThanOrEqual(2);
      lines.forEach((line) => expect(line.length).toBeLessThanOrEqual(42));
      expect(c.durationMs).toBeGreaterThanOrEqual(500);
      if (i) expect(c.startMs).toBeGreaterThanOrEqual(captions[i - 1].startMs + captions[i - 1].durationMs); // never two at once
      // A sentence doesn't go on in the caption where the next one starts.
      expect(c.text).not.toMatch(/[.?!]\s/);
    });
  });
}

test('captions stay with what is said, whatever is cut, moved, split or sped up', async ({ page }) => {
  await open(page);
  await speak(page, 'he');
  await page.evaluate(() => edit('captionSpeech', { maxWords: 6 }));
  /** Every word of the captions is where it is heard, and every word that is heard is in them. */
  const check = async (name) => {
    const { shown, heard } = await page.evaluate(() => {
      const p = activeProject();
      const order = (list) => list.sort((a, b) => a[1] - b[1]);
      return {
        shown: order(p.textLayers.flatMap((tl) => tl.text.split(/\s/).map((text, i) => [text, tl.startMs + tl.words[i][0], tl.words.length === tl.text.split(/\s/).length]))),
        heard: order(spokenWords(p).map((w) => [w.text, w.startMs, true]))
      };
    });
    expect(shown.map((w) => w[0]), name).toEqual(heard.map((w) => w[0]));
    shown.forEach((w, i) => { expect(Math.abs(w[1] - heard[i][1]), `${name}: ${w[0]}`).toBeLessThanOrEqual(30); expect(w[2], name).toBe(true); });
    return shown.length;
  };
  const all = await check('made');
  const count = () => page.evaluate(() => activeProject().textLayers.length);
  const captions = await count();
  const steps = [
    ['split', 'splitItem', { itemId: 'voice', atMs: 4000 }],
    ['moved', 'moveItem', { itemId: 'voice', startMs: 300 }],
    ['cut', 'cutRange', { fromMs: 2000, toMs: 3100 }],
    ['cut again', 'cutRange', { fromMs: 7000, toMs: 9500 }],
    ['trimmed', 'trimItem', { itemId: 'voice', edge: 'start', durationMs: 700 }]
  ];
  for (const [name, operation, args] of steps) {
    expect(await page.evaluate(([o, a]) => !!edit(/** @type {string} */ (o), a), [operation, args]), name).toBe(true);
    const words = await check(name);
    if (name === 'split') expect([words, await count()]).toEqual([all, captions]); // nobody can tell
  }
  expect(await check('at the end')).toBeLessThan(all);
  await page.evaluate(() => edit('deleteItems', { itemIds: [activeProject().audioTracks.at(-1).id] }));
  await check('deleted');
  for (let i = 0; i < 6; i++) await page.evaluate(() => undo());
  expect(await check('undone')).toBe(all);
});

test('captions follow a film that is sped up or comes later in the row, and typed ones stay', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const p = activeProject();
    const clip = (id, extra) => Object.assign(newMediaClip('video', { name: id }, { durationMs: 6000, transitionIn: 'none' }, {}), { id, mediaKey: 'film', sourceDurationMs: 20000, srcStartMs: 0 }, extra);
    p.clips = [clip('a', {}), clip('b', { srcStartMs: 10000 })];
    p.audioTracks = [];
    relayoutMainClips(p);
    edit('setTranscript', { mediaKey: 'film', language: 'en', words: [1000, 1500, 11000, 11500].map((startMs, i) => ({ text: `w${i}${i % 2 ? '.' : ''}`, startMs, endMs: startMs + 400 })) });
    edit('captionSpeech', {});
    edit('addCaptions', { captions: [{ text: 'typed', startMs: 500, durationMs: 500 }] });
  });
  const now = () => page.evaluate(() => activeProject().textLayers.map((tl) => [tl.text, tl.startMs, tl.words]));
  expect(await now()).toEqual([['w0 w1.', 1000, [[0, 400], [500, 900]]], ['w2 w3.', 7000, [[0, 400], [500, 900]]], ['typed', 500, undefined]]);
  await page.evaluate(() => edit('setClipSpeed', { clipId: 'a', speed: 2 }));
  expect(await now()).toEqual([['w0 w1.', 500, [[0, 200], [250, 450]]], ['w2 w3.', 4000, [[0, 400], [500, 900]]], ['typed', 500, undefined]]);
  await page.evaluate(() => edit('moveItem', { itemId: 'b', index: 0 }));
  expect(await now()).toEqual([['w0 w1.', 6500, [[0, 200], [250, 450]]], ['w2 w3.', 1000, [[0, 400], [500, 900]]], ['typed', 500, undefined]]);
  await page.evaluate(() => edit('deleteItems', { itemIds: ['b'] }));
  expect(await now()).toEqual([['w0 w1.', 500, [[0, 200], [250, 450]]], ['typed', 500, undefined]]);
});

test('a correction keeps the time of every other word', async ({ page }) => {
  await open(page);
  await speak(page, 'en', ['We', 'learn', 'from', 'rabby', 'knock', 'man', 'every', 'day.'].map((text, i) => ({ text, startMs: 1000 + i * 400, endMs: 1300 + i * 400 })));
  const result = await page.evaluate(() => {
    edit('captionSpeech', {});
    const [{ id }] = activeProject().textLayers;
    const after = (operation, args) => { edit(operation, args); return activeProject().textLayers.map((tl) => [tl.text.replace(/\n/g, ' '), tl.startMs, tl.words]); };
    return {
      fixed: after('updateText', { textId: id, text: 'We learn from Rabbi Nachman every single day.' }),
      split: after('splitCaption', { captionId: id, atWord: 3 }),
      merged: after('mergeCaptions', { captionIds: activeProject().textLayers.map((tl) => tl.id) })
    };
  });
  const times = [[0, 300], [400, 700], [800, 1100], [1200, 1640], [1640, 2300], [2400, 2700], [2700, 2800], [2800, 3100]];
  const [[text, startMs, words]] = result.fixed;
  expect([text, startMs]).toEqual(['We learn from Rabbi Nachman every single day.', 2000]);
  expect([words[0], words[1], words[2], words[5], words[7]]).toEqual([times[0], times[1], times[2], times[5], times[7]]);
  expect([words[3][0], words[4][1]]).toEqual([1200, 2300]); // the two new words share the time of the three they replace
  words.forEach((w, i) => { expect(w[1]).toBeGreaterThanOrEqual(w[0]); if (i) expect(w[0]).toBeGreaterThanOrEqual(words[i - 1][0]); });
  expect(result.split.map((c) => [c[0], c[1]])).toEqual([['We learn from', 2000], ['Rabbi Nachman every single day.', 3200]]);
  expect(result.split[1][2][0][0]).toBe(0);
  expect(result.merged).toEqual(result.fixed);
});

// Lines that are hard: names in the other language, numbers, prices, brackets, signs at the end.
const MIXED = ['שלום עולם', 'Hello world', 'הרב נחמן מברסלב אמר: NovaCut Pro is good, וזהו.', 'NovaCut הוא עורך וידאו', 'בשנת 2027 היו 1,500 איש (כ־50%) בכנס', 'the rabbi said שלום עליכם 12 times',
  'קנינו ב־₪20 וגם ב־$30.50!', 'see (שיעור 5) and [כאן]', 'מה זה "AI agents"? כלי עזר.', 'ה־API של NovaCut 2.0 מוכן', 'אחד 1 2 3 שלוש', 'Rabbi Nachman, "ליקוטי מוהר״ן" part 2', 'שָׁלוֹם לְכֻלָּם everyone here', '«مرحبا» NovaCut 5 hello'];

test('each word of a line in two languages is found where the browser draws it', async ({ page }) => {
  await open(page);
  const off = await page.evaluate((lines) => {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = textFont({ font: 'sans' }, 40);
    const box = document.createElement('div');
    box.style.cssText = `position:fixed;top:0;left:0;white-space:pre;width:max-content;font:${ctx.font};font-kerning:auto`;
    document.body.appendChild(box);
    const out = [];
    for (const line of lines) for (const dir of ['rtl', 'ltr']) {
      box.dir = dir;
      box.textContent = line;
      const left = box.getBoundingClientRect().left;
      const places = wordPlaces(ctx, line, dir);
      let at = 0;
      line.split(' ').forEach((word, i) => {
        const range = document.createRange();
        range.setStart(box.firstChild, at);
        range.setEnd(box.firstChild, at + word.length);
        at += word.length + 1;
        // The same pieces can be cut up differently: compare what they cover.
        const cover = (list) => {
          const sorted = list.filter(([, w]) => w > 0.01).sort((a, b) => a[0] - b[0]);
          return sorted.reduce((all, [x, w]) => { const last = all[all.length - 1]; if (last && x <= last[1] + 1) last[1] = Math.max(last[1], x + w); else all.push([x, x + w]); return all; }, []).flat();
        };
        const real = cover([...range.getClientRects()].map((r) => [r.left - left, r.width]));
        const ours = cover(places[i].map(({ x, w }) => [x, w]));
        if (real.length !== ours.length || real.some((x, n) => Math.abs(x - ours[n]) > 3)) out.push({ line, dir, word, real: real.map(Math.round), ours: ours.map(Math.round) });
      });
    }
    box.remove();
    return out;
  }, MIXED);
  expect(off).toEqual([]);
});

test('word by word: a word lights up when it is said, in its place, also in Hebrew with English', async ({ page }) => {
  await open(page);
  const seen = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 900; c.height = 640;
    const ctx = c.getContext('2d');
    const tl = { ...captionLayer(0, 4000, 'תודה ל NovaCut Pro היום'), sizeSp: 40, stroke: 0, fx: 'none', posY: 0.5, color: '#FF0000', animIn: 'karaoke', lang: 'he', words: [[0, 500], [500, 700], [1000, 1500], [1500, 2000], [3000, 3500]] };
    const red = (ms) => { // which part of the line is lit, in tenths of its width
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 900, 640);
      drawTextLayer(ctx, tl, ms, 900, 640);
      const px = ctx.getImageData(0, 0, 900, 640).data;
      const columns = new Set();
      const all = [];
      for (let y = 0; y < 640; y += 2) for (let x = 0; x < 900; x++) { const i = (y * 900 + x) * 4; if (px[i] > 120) { all.push(x); if (px[i + 1] < 60) columns.add(x); } }
      const [lo, hi] = [Math.min(...all), Math.max(...all)];
      return [...new Set([...columns].map((x) => Math.floor((x - lo) / (hi - lo + 1) * 10)))].sort();
    };
    return { first: red(100), english: red(1200), both: red(1600), pause: red(2900), end: red(3200) };
  });
  // From right to left: "תודה", "ל", then the English words, "NovaCut" to the left of "Pro", and "היום" at the far left.
  expect(Math.min(...seen.first)).toBeGreaterThanOrEqual(7);
  expect(seen.english).toContain(3);
  expect(seen.english).not.toContain(0);
  const added = seen.both.filter((x) => !seen.english.includes(x));
  expect(added.length).toBeGreaterThan(0);
  expect(Math.max(...added)).toBeLessThan(Math.min(...seen.first)); // "Pro" is between "NovaCut" and the Hebrew
  expect(Math.min(...added)).toBeGreaterThan(3);
  expect(seen.pause).toEqual(seen.both); // nobody speaks: nothing lights up
  expect(seen.end).toContain(0);
});

test('a Hebrew caption that begins with an English name is read from the right, in the file too', async ({ page }) => {
  await open(page);
  const result = await page.evaluate(() => {
    const line = 'NovaCut הוא עורך וידאו';
    activeProject().textLayers = [{ ...captionLayer(0, 1000, line), lang: 'he' }, { ...captionLayer(1000, 1000, line) }, { ...captionLayer(2000, 1000, 'Thank you'), lang: 'he' }];
    const srt = buildSrt(activeProject());
    return { directions: activeProject().textLayers.map((tl) => lineDirection(tl.text, tl.lang)), srt, back: parseCaptions(srt).captions.map((c) => lineDirection(c.text)) };
  });
  expect(result.directions).toEqual(['rtl', 'ltr', 'ltr']);
  expect(result.srt.split('\n').filter((l) => l.includes('NovaCut')).map((l) => l.startsWith('\u200F'))).toEqual([true, false]);
  expect(result.back).toEqual(['rtl', 'ltr', 'ltr']); // and read from the right when it comes back
});
