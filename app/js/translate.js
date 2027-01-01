/********************************************************************
 * CAPTIONS IN TWO LANGUAGES
 *
 * A translation is a caption of its own, `under` the caption it translates: smaller, right below it, and always
 * there at the same time. `source` is a print of the words that were translated, so the editor can tell when
 * those changed since. Either language can be removed, and the other one takes its place.
 *
 * Translating is done on the device: by the browser, if it has a translator, or by a model that is downloaded.
 * Both make drafts, and the editor says so.
 ********************************************************************/
const TRANSLATION_SIZE = 0.72; // next to the main caption
const LAYER_GAP = 0.004;       // between the two, of the height of the picture
const LAYERS_END = 0.97;       // nothing is lower than this

/** A short print of the words of a text, whatever its lines and signs are. */
function printOf(text) {
  let print = 0x811c9dc5;
  for (const c of wordsIn(text).map(plainLetters).join(' ')) print = Math.imul(print ^ c.codePointAt(0), 0x01000193) >>> 0;
  return print;
}

/** The language of a caption. One that was typed or imported is told from its letters, as far as they tell. */
const LETTERS_OF = { he: /[\u05D0-\u05EA]/, ar: /[\u0600-\u06FF]/, ru: /[\u0400-\u04FF]/, el: /[\u0370-\u03FF]/, hi: /[\u0900-\u097F]/, ko: /[\uAC00-\uD7AF]/, ja: /[\u3040-\u30FF]/, zh: /[\u4E00-\u9FFF]/ };
const captionLanguage = (tl) => tl.lang || Object.keys(LETTERS_OF).find(code => LETTERS_OF[code].test(tl.text)) || 'en';
const mainCaptions = (p) => captionsOf(p).filter(tl => !tl.under);

/** The languages of the captions: [{ language, main, count }], the main one first. */
function captionLanguages(p) {
  const out = new Map();
  captionsOf(p).forEach((tl) => {
    const key = `${tl.under ? 1 : 0}${captionLanguage(tl)}`;
    if (!out.has(key)) out.set(key, { language: captionLanguage(tl), main: !tl.under, count: 0 });
    out.get(key).count++;
  });
  return [...out.keys()].sort().map(key => out.get(key));
}

/** The captions in the language `from` that have no translation into another, or one of words that were changed since. */
function toTranslate(p, language, from) {
  const made = new Map((p.textLayers || []).filter(tl => tl.under && tl.lang === language).map(tl => [tl.under, tl]));
  return mainCaptions(p).filter(tl => (tl.lang || from) === from && from !== language && (!made.has(tl.id) || made.get(tl.id).source !== printOf(tl.text)));
}

/** The layer of a translation, in the style of its main caption. */
function translationLayer(p, main, language, text) {
  const { posX, posY, color, bgColor, font, stroke, fx, animIn, animOut, sizeSp } = main;
  const tl = { ...captionLayer(main.startMs, main.durationMs, text), posX, posY, color, bgColor, font, stroke, fx, animOut, animIn: animIn === 'karaoke' ? 'none' : animIn,
    sizeSp: Math.round(sizeSp * TRANSLATION_SIZE * 10) / 10, lang: language, under: main.id, source: printOf(main.text) };
  tl.text = breakLines(p, tl, text);
  return tl;
}

/** What decides where the layers of a caption are. */
const stackOf = (main, layers) => [main, ...layers].map(tl => `${tl.id}|${tl.text}|${tl.sizeSp}|${tl.font}|${tl.posX}|${tl.posY}`).join('\n');

/** The translations of each main caption: Map(id -> [layers]). */
function layersByMain(p) {
  const out = new Map();
  (p.textLayers || []).forEach((tl) => { if (tl.under) out.set(tl.under, (out.get(tl.under) || []).concat(tl)); });
  return out;
}

/** Called after every operation: translations go where their captions are, and go with them when they are deleted. */
function keepLayersTogether(p, before) {
  const layers = layersByMain(p);
  if (!layers.size && !before.stacks.size) return;
  const H = previewSize(p).h;
  const ctx = document.getElementById('previewCanvas').getContext('2d');
  const height = (tl) => measureTextLayer(ctx, tl, H).h / H;
  const mains = new Map(p.textLayers.filter(tl => tl.caption && !tl.under).map(tl => [tl.id, tl]));
  p.textLayers = p.textLayers.filter(tl => !tl.under || mains.has(tl.under));
  ctx.save();
  mains.forEach((main, id) => {
    const under = layers.get(id) || [];
    if (!under.length && !('homeY' in main)) return;
    const was = before.stacks.get(id);
    under.forEach((tl) => { tl.startMs = main.startMs; tl.durationMs = main.durationMs; });
    if (was && was.stack === stackOf(main, under)) return;
    // The main caption stays where it was put, unless there is no room below it. Then it makes some, and comes back later.
    if (!('homeY' in main) || (was && was.posY !== main.posY)) main.homeY = main.posY;
    const mine = height(main);
    const heights = under.map(height);
    const room = heights.reduce((sum, h) => sum + h + LAYER_GAP, 0);
    main.posY = under.length ? Math.round(Math.max(mine / 2, Math.min(main.homeY, LAYERS_END - room - mine / 2)) * 1e4) / 1e4 : main.homeY;
    if (main.posY === main.homeY) delete main.homeY;
    let y = main.posY + mine / 2;
    under.forEach((tl, i) => {
      tl.posX = main.posX;
      tl.posY = Math.round((y + LAYER_GAP + heights[i] / 2) * 1e4) / 1e4;
      y += LAYER_GAP + heights[i];
    });
  });
  ctx.restore();
}

/********************************************************************
 * TRANSLATING
 ********************************************************************/
/** Captions that are one sentence together: a sentence is translated whole, or its words lose their sense. */
function sentencesOf(captions) {
  const out = [];
  let letters = 0;
  captions.forEach((tl, i) => {
    const last = captions[i - 1];
    if (!last || /[.?!…]["'”’»)]*$/.test(last.text.trim()) || tl.startMs - last.startMs - last.durationMs > 1500 || letters + tl.text.length > 220) {
      out.push([]);
      letters = 0;
    }
    out[out.length - 1].push(tl);
    letters += tl.text.length;
  });
  return out;
}

/** Divides the translation of a sentence over its captions, by how long each is, and rather after a comma than in the middle. */
function divideText(text, shares) {
  if (shares.length < 2) return [text.trim()];
  const spaced = /\s/.test(text.trim()) || !/[\u3040-\u30FF\u4E00-\u9FFF]/.test(text); // Chinese and Japanese have no spaces to divide at
  const pieces = spaced ? wordsIn(text) : [...text.trim()];
  const total = shares.reduce((a, b) => a + b, 0) || 1;
  const all = pieces.reduce((sum, w) => sum + w.length + (spaced ? 1 : 0), 0);
  const out = [];
  let from = 0;
  let said = 0;
  let wanted = 0;
  shares.forEach((share, n) => {
    wanted += all * share / total;
    let end = from;
    if (n === shares.length - 1) end = pieces.length;
    else {
      let best = Infinity;
      let length = said;
      const most = Math.max(from, pieces.length - (shares.length - 1 - n)); // leave at least a word for each that follows
      for (let i = from; i < most; i++) {
        length += pieces[i].length + (spaced ? 1 : 0);
        const off = Math.abs(length - wanted) - (/[,;:،、，。.?!–—]$/.test(pieces[i]) ? all / shares.length * 0.25 : 0);
        if (off < best) { best = off; end = i + 1; }
      }
    }
    const part = pieces.slice(from, end);
    said += part.reduce((sum, w) => sum + w.length + (spaced ? 1 : 0), 0);
    out.push(part.join(spaced ? ' ' : ''));
    from = end;
  });
  return out;
}

/** The captions of a translated subtitle file, each with the caption that is shown at the same time: lines for addTranslation. */
function linesFromCues(captions, cues) {
  const texts = new Map();
  let first = 0;
  cues.forEach((cue) => {
    while (first < captions.length && captions[first].startMs + captions[first].durationMs <= cue.startMs) first++;
    const shared = [];
    for (let i = first; i < captions.length && captions[i].startMs < cue.endMs; i++) {
      const tl = captions[i];
      shared.push({ tl, ms: Math.min(cue.endMs, tl.startMs + tl.durationMs) - Math.max(cue.startMs, tl.startMs) });
    }
    if (!shared.length) return;
    // It belongs to every caption that it covers, or to the one that it covers the most of.
    const most = Math.max(...shared.map(x => x.ms));
    const under = shared.filter(x => x.ms === most || x.ms > x.tl.durationMs / 2).map(x => x.tl);
    divideText(cue.text, under.map(tl => tl.text.length)).forEach((text, i) => { if (text) texts.set(under[i].id, [...(texts.get(under[i].id) || []), text]); });
  });
  return [...texts].map(([captionId, parts]) => ({ captionId, text: parts.join(' ') }));
}

/**
 * Puts the names of the list into a sentence before it is translated, as they are spelled in the other language:
 * a translator leaves what is in other letters alone. "רבי נחמן" becomes "Rabbi Nachman", if the list says so.
 */
function namesInPlace(text, language) {
  const toHebrew = language === 'he';
  const known = readNames().flatMap(({ name, heard }) => (isHebrew(name) === toHebrew ? heard.filter(h => isHebrew(h) !== toHebrew).map(h => [h, name]) : []))
    .sort((a, b) => b[0].length - a[0].length);
  return known.reduce((out, [from, to]) => {
    const words = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+').replace(/["״“”]/g, '["״“”]?');
    return out.replace(new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(${isHebrew(from) ? '[ושכבלמה]{0,2}' : ''})${words}(?![\\p{L}\\p{M}\\p{N}])`, 'giu'), (all, prefix) => (prefix ? `${prefix}־${to}` : to));
  }, text);
}

/** The translator that is a part of the browser, if it has one for these languages: 'available', 'downloadable' or null. */
async function browserTranslates(from, to) {
  try {
    const answer = await window.Translator.availability({ sourceLanguage: from, targetLanguage: to });
    return answer === 'unavailable' ? null : answer === 'available' ? 'available' : 'downloadable';
  } catch (e) { return null; }
}

/** Each way to translate: a function that turns one sentence into the other language. */
const TRANSLATORS = {
  async browser({ from, to, signal, onProgress }) {
    const translator = await window.Translator.create({ sourceLanguage: from, targetLanguage: to, signal, monitor: (m) => m.addEventListener('downloadprogress', e => onProgress(e.loaded)) });
    return { say: text => translator.translate(text, { signal }), end: () => translator.destroy && translator.destroy() };
  },
  async model({ from, to, signal, onProgress, onLoad }) {
    await ModelStore.download('translate', { signal, onProgress });
    onLoad();
    await SpeechEngine.load('translate', { signal });
    return { say: async text => (await SpeechEngine.run('translate', { lines: [text], from, to }, signal))[0], end: () => SpeechEngine.stop() };
  }
};

/** Translates captions, whole sentences at a time: [{ captionId, text }]. What is done is kept if it is stopped. */
async function translateSentences(captions, { from, to, engine, say, signal, onProgress = () => {} }) {
  const key = ['translate', from, to, engine, captions.length, printOf(captions.map(tl => tl.text).join(' '))];
  const done = await HeardSoFar.get(key) || [];
  const names = readNames().filter(({ name }) => isHebrew(name) === (to === 'he')).map(({ name }) => ({ name, heard: [] }));
  const sentences = sentencesOf(captions);
  const lines = [];
  for (let i = 0; i < sentences.length; i++) {
    if (signal && signal.aborted) throw stopped();
    if (done[i] === undefined) {
      const text = sentences[i].map(tl => tl.text).join(' ').replace(/\s+/g, ' ').trim();
      done[i] = spelledRight((await say(namesInPlace(text, to))).trim(), names);
      if (i % 10 === 9) await HeardSoFar.put(key, done);
    }
    const whole = names.reduce((text, { name }) => text.replaceAll(name, name.replace(/\s+/g, TOGETHER)), done[i]);
    divideText(whole, sentences[i].map(tl => tl.text.length)).forEach((text, n) => {
      if (text) lines.push({ captionId: sentences[i][n].id, text: text.replaceAll(TOGETHER, ' ') });
    });
    onProgress((i + 1) / sentences.length);
  }
  await HeardSoFar.forget(key);
  return lines;
}

const TOGETHER = '\uE001'; // stands for the space inside a name, so it isn't divided between two captions

/** A name that came out a little different is put right at once: a translation is a draft anyway. */
function spelledRight(text, names) {
  const words = wordsIn(text);
  proofreadCaptions([{ id: '', text }], names).filter(f => f.sure >= SURE).reverse().forEach(f => words.splice(f.fromWord, f.toWord - f.fromWord + 1, f.text));
  return words.join(' ');
}

/********************************************************************
 * THE DIALOG
 ********************************************************************/
const translateChoice = { from: null, to: null, engine: null }; // kept while the page is open

function translateInBackground(p, { from, to, engine }) {
  const captions = captionsWithSentences(p, to, from);
  return longWork(p, t('translateTitle'), openTranslateModal, async ({ signal, step }) => {
    step('download');
    const { say, end } = await TRANSLATORS[engine]({ from, to, signal, onProgress: done => step('download', done), onLoad: () => step('load') });
    try {
      const lines = await translateSentences(captions, { from, to, engine, say, signal, onProgress: done => step('translate', done) });
      await exportEnds();
      const project = state.projects.find(x => x.id === p.id);
      if (!project) return null;
      // Some captions may be gone meanwhile, and a translation that somebody corrected is kept while its caption says the same.
      const open = new Set(mainCaptions(project).map(tl => tl.id));
      const wanted = new Set(toTranslate(project, to, from).map(tl => tl.id));
      project.textLayers.forEach((tl) => { if (tl.under && tl.lang === to && tl.checked && !wanted.has(tl.under)) open.delete(tl.under); });
      const fresh = lines.filter(line => open.has(line.captionId));
      if (!fresh.length) return null;
      const steps = [];
      for (let i = 0; i < fresh.length; i += CAPTIONS_MAX) steps.push({ operation: 'addTranslation', args: { language: to, from, lines: fresh.slice(i, i + CAPTIONS_MAX) } });
      const done = editTogether(steps, { source: 'automatic', projectId: p.id });
      return done && done.saved ? t('translated').replace('{language}', SPOKEN[to]) : null;
    } finally { end(); }
  });
}

/** The captions to translate, with the others of the same sentence: half a sentence can't be translated. */
function captionsWithSentences(p, language, from) {
  const wanted = new Set(toTranslate(p, language, from).map(tl => tl.id));
  return sentencesOf(mainCaptions(p).filter(tl => (tl.lang || from) === from)).filter(s => s.some(tl => wanted.has(tl.id))).flat();
}

function openTranslateModal(problem) {
  pausePlayback();
  if (longWorkNow) { showLongWork(); return; }
  const p = activeProject();
  const choice = translateChoice;
  choice.from = null; // this project's captions tell
  openModal(t('translateTitle'), (body) => {
    let browser = null; // whether the browser can do it
    let here = false;
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      const say = (text, className = 'hint') => {
        const line = document.createElement('p');
        line.className = className;
        line.innerHTML = text;
        body.appendChild(line);
        return line;
      };
      const mains = mainCaptions(p);
      if (!mains.length) { say(t('translateNone'), 'notice'); return; }
      if (typeof problem === 'string') say(problem, 'notice').setAttribute('role', 'alert');

      const layers = captionLanguages(p);
      const group = addGroup(body, t('translateLayers'));
      layers.forEach(({ language, main }) => {
        const row = document.createElement('div');
        row.className = 'name-row';
        row.dataset.layer = language;
        row.innerHTML = `<span class="list-text"><b lang="${language}">${SPOKEN[language]}</b><small>${t(main ? 'translateMain' : 'translateUnder')}</small></span>`;
        if (layers.length > 1) {
          const b = makeButton('btn ghost icon-only', icon('trash-2'), () => { edit('removeCaptionLanguage', { language }); draw(); });
          b.setAttribute('aria-label', `${t('translateRemove')}: ${SPOKEN[language]}`);
          row.appendChild(b);
        }
        group.appendChild(row);
      });

      if (!choice.from || !mains.some(tl => !tl.lang || tl.lang === choice.from)) choice.from = captionLanguage(mains[0]);
      if (!choice.to || choice.to === choice.from) choice.to = choice.from === 'he' ? 'en' : 'he';
      const pick = (id, value, label, options, then) => {
        const field = document.createElement('div');
        field.className = 'field';
        field.innerHTML = `<label for="${id}">${label}</label><select id="${id}" class="input">${options.map(code => `<option value="${code}" lang="${code}" ${code === value ? 'selected' : ''}>${SPOKEN[code]}</option>`).join('')}</select>`;
        field.querySelector('select').addEventListener('change', (e) => { then(e.target.value); look(); document.getElementById(id).focus(); });
        body.appendChild(field);
      };
      if (mains.some(tl => tl.lang !== choice.from)) pick('translateFrom', choice.from, t('translateFrom'), Object.keys(SPOKEN), (code) => { choice.from = code; if (choice.to === code) choice.to = code === 'he' ? 'en' : 'he'; });
      pick('translateTo', choice.to, t('translateTo'), Object.keys(SPOKEN).filter(code => code !== choice.from), (code) => { choice.to = code; });

      const engines = ['browser', 'model'].filter(id => id !== 'browser' || browser);
      const engine = engines.includes(choice.engine) ? choice.engine : engines[0];
      const list = addGroup(body, t('translateWith'));
      engines.forEach((id) => {
        const about = id === 'browser' ? t(browser === 'available' ? 'speechHere' : 'translateByBrowserLoads') : `<bdi>${SPEECH_MODELS.translate.from}</bdi> · ${here ? t('speechHere') : megabytes(ModelStore.sizeOf('translate'))}`;
        const b = setOn(makeButton('list-row', `<span class="list-text"><b>${t(id === 'browser' ? 'translateByBrowser' : 'translateByModel')}</b><small>${about}</small></span>${id === engine ? icon('check') : ''}`, () => { choice.engine = id; draw(); }), id === engine);
        b.dataset.engine = id;
        list.appendChild(b);
      });
      if (engine === 'model') {
        list.appendChild(modelTools('translate', here, (now, wrong) => { here = now; problem = wrong; draw(); }));
      }

      const captions = captionsWithSentences(p, choice.to, choice.from);
      say(t('translateDraft'), 'notice');
      say(`${engine === 'model' && !here ? `${t('speechSource').replace('{size}', megabytes(ModelStore.sizeOf('translate')))} ` : ''}${t('translatePrivate')}`);
      const go = makeButton('btn primary block large', captions.length ? `${icon('languages')}<span>${t('translateGo').replace('{n}', captions.length)}</span>` : t('translateDone'), () => {
        translateInBackground(p, { from: choice.from, to: choice.to, engine });
        showLongWork();
      });
      go.id = 'btnTranslateStart';
      go.disabled = !captions.length;
      const file = makeButton('btn block', `${icon('folder-open')}${t('translateFromFile')}`, () => pickFiles('.srt,.vtt,.txt', false, async ([chosen]) => {
        if (!chosen) return;
        const { captions: cues } = parseCaptions(await chosen.text());
        const lines = linesFromCues(mainCaptions(p).filter(tl => (tl.lang || choice.from) === choice.from), cues);
        if (!lines.length) { problem = t('notCaptions'); draw(); return; }
        const steps = [];
        for (let i = 0; i < lines.length; i += CAPTIONS_MAX) steps.push({ operation: 'addTranslation', args: { language: choice.to, from: choice.from, lines: lines.slice(i, i + CAPTIONS_MAX) } });
        const done = editTogether(steps);
        if (!done || !done.saved) return;
        closeModal();
        showToast(t('translated').replace('{language}', SPOKEN[choice.to]));
      }));
      file.id = 'btnTranslationFile';
      body.append(go, file);
    });
    const look = () => {
      draw();
      browserTranslates(choice.from, choice.to).then((answer) => { if (answer !== browser && body.querySelector('#btnTranslateStart')) { browser = answer; draw(); } });
    };
    look();
    body.dataset.translate = '';
    ModelStore.has('translate').then((has) => { if (has && body.querySelector('#btnTranslateStart')) { here = has; draw(); } });
  });
}
