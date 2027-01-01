/********************************************************************
 * AUTOMATIC EDIT: from the files to a finished project in one press. Many clips become a story, a long talk becomes
 * clips, and a short talk becomes one polished video.
 *
 * It uses what the editor does anyway, one operation after the other, and comes back as one change: each step can be
 * taken back by itself in the review, one Undo takes all of it back, and everything can be changed by hand.
 ********************************************************************/
const AUTO_PACES = {
  fast: { pauses: { minMs: 450, keepMs: 160 }, zooms: 'lively', captions: { look: 'words', maxWords: 4 }, story: 'energetic', clip: 'short' },
  calm: { pauses: { minMs: 900, keepMs: 350 }, zooms: 'calm', captions: { look: 'outline', maxWords: 30 }, story: 'calm', clip: 'usual' }
};
const AUTO_KINDS = { story: 'clapperboard', clips: 'scissors', polish: 'sparkles' };
const LONG_TALK_MS = 4 * 60e3;
const autoChoice = { pace: 'fast', words: true };

/** The recordings of people speaking, as far as can be told before listening. */
const talksOf = (p) => heardRecordings(p).filter(r => r.voice || (p.transcripts || {})[r.mediaKey]);

/** What fits these files: 'story', 'clips' or 'polish'. */
function autoKind(p) {
  const main = mainClips(p).filter(c => !c.starter);
  const total = main.reduce((sum, c) => sum + c.durationMs, 0);
  const longest = talksOf(p).reduce((most, r) => Math.max(most, r.ms), 0);
  const talk = longest > 25000 && longest > total * 0.6;
  if (!talk) return main.length === 1 && main[0].type === 'video' ? 'polish' : 'story';
  return longest >= LONG_TALK_MS ? 'clips' : 'polish';
}

/** Cuts pauses and hesitations, cleans the voice, and adds captions and zooms, as steps of a draft. Loudness has to be measured before. */
function polishSpeech(draft, pace, { voices = {}, captions = true, tidy = true, small = false } = {}) {
  const how = AUTO_PACES[pace];
  if (tidy) {
    const pauses = findPauses(draft.project, how.pauses).map(({ fromMs, toMs }) => ({ fromMs, toMs }));
    const fillers = findFillers(draft.project).filter(f => f.sure).map(({ fromMs, toMs }) => ({ fromMs, toMs }));
    const ranges = joinRanges(pauses.concat(fillers)).map(r => ({ fromMs: Math.round(r.fromMs), toMs: Math.round(r.toMs) })).filter(r => r.toMs > r.fromMs);
    if (ranges.length) draft.do('cutRanges', { ranges });
  }
  const house = houseLook();
  const known = new Set(assetsOf(draft.project).map(a => a.mediaKey));
  Object.entries(voices).forEach(([mediaKey, settings]) => { if (known.has(mediaKey) && !(draft.project.voices || {})[mediaKey]) draft.do('cleanVoice', { mediaKey, ...settings }); });
  if (captions && spokenWords(draft.project).length) draft.do('captionSpeech', { ...(draft.project.captionLook ? {} : CAPTION_LOOKS[how.captions.look]), maxWords: how.captions.maxWords, ...(small ? { sizeSp: 26, posY: 0.74, ...draft.project.captionLook } : {}) });
  if (house) styleSteps(draft.project, house, { music: false }).forEach(x => draft.do(x.operation, x.args));
  if (!spokenWords(draft.project).length) return;
  findZooms(draft.project, { style: how.zooms }).forEach(z => draft.do('addZoom', zoomSteps([z])[0].args));
}

/** How to clean each voice: { [mediaKey]: the settings }. A recording that can't be measured is left as it is. */
async function measureVoices(p, { signal, step }) {
  const talks = talksOf(p).filter(r => !(p.voices || {})[r.mediaKey]);
  const out = {};
  for (const [i, { mediaKey }] of talks.entries()) {
    try {
      const { settings } = await measureVoice(p, mediaKey, { target: VOICE_TARGETS.web, signal, onProgress: done => step('voice', (i + done) / talks.length) });
      out[mediaKey] = settings;
    } catch (e) { if (e.name === 'AbortError') throw e; }
  }
  return out;
}

/**
 * Does the whole edit. how: { kind, pace, listen: null or { language, model, gpu } }. Resolves with { clips: [projects] }
 * for a long talk, and { change } otherwise.
 */
async function autoEdit(p, { kind, pace, listen = null }, now) {
  const { signal, step } = now;
  const how = AUTO_PACES[pace];
  if (kind === 'story') {
    await lookAtVideos(p, (i, count) => step('look', i / count), () => !signal.aborted);
    if (signal.aborted) throw stopped();
    await exportEnds();
    const draft = draftEdit(p);
    draft.do('magicEdit', { style: how.story, ...magicWithRules(p) });
    const house = houseLook();
    if (house) styleSteps(draft.project, house).forEach(x => draft.do(x.operation, x.args));
    return { change: draft.commit(['Automatic edit: a story', 'עריכה אוטומטית: סיפור']), skipped: draft.skipped };
  }
  const unheard = talksOf(p).filter(r => !(p.transcripts || {})[r.mediaKey]);
  const found = listen && unheard.length ? (await hearTalks({ ...listen, recordings: unheard }, now)).filter(r => r.words.length) : [];
  step('measure');
  await measureLevels(p, { signal, onProgress: done => step('measure', done) }).catch((e) => { if (e.name === 'AbortError') throw e; });
  const voices = await measureVoices(p, now);
  const following = kind === 'clips' ? [] : await followIfNarrow(p, signal);
  await exportEnds();
  step('edit');
  await document.fonts.load(textFont({}, 30), 'אa').catch(() => {}); // the lines are measured
  if (!state.projects.includes(p)) return {}; // it was deleted meanwhile
  const draft = draftEdit(p);
  transcriptSteps(found).forEach(x => draft.do(x.operation, x.args));
  if (kind === 'clips') {
    draft.commit(['Wrote down what is said', 'כתיבת מה שנאמר']);
    const moments = findMoments(p, { length: how.clip, count: talksOf(p).reduce((ms, r) => ms + r.ms, 0) > 15 * 60e3 ? 5 : 3 });
    const clips = [];
    for (const [i, moment] of moments.entries()) {
      if (signal.aborted) throw stopped();
      step('edit', i / moments.length);
      const made = await makeClip(p, moment, { pace, voices, signal });
      if (!made) break;
      clips.push(made);
    }
    return { clips };
  }
  following.forEach(x => draft.do(x.operation, x.args));
  polishSpeech(draft, pace, { voices, small: p.outH > p.outW });
  const [best] = findMoments(draft.project, { length: 'short', count: 1 });
  if (best && !p.post) draft.do('setPost', { title: best.title.slice(0, 100), text: postFor(best, spokenWords(draft.project), spokenWords(draft.project)) });
  return { change: draft.commit(['Automatic edit: one polished video', 'עריכה אוטומטית: סרטון אחד מלוטש']), skipped: draft.skipped };
}

/********************************************************************
 * THE DIALOG
 ********************************************************************/
function openAutoModal(problem) {
  pausePlayback();
  const p = activeProject();
  if (longWorkNow) { showLongWork(); return; }
  let kind = null;
  let here = null; // the speech model that is on the device
  openModal(t('autoTitle'), (body) => {
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      const own = mainClips(p).filter(c => c.type === 'image' || c.type === 'video');
      hint(body, t('autoIntro'));
      if (typeof problem === 'string') hint(body, problem, 'notice').setAttribute('role', 'alert');
      if (!own.length && !talksOf(p).length) {
        const pick = makeButton('btn primary block large', `${icon('folder-open')}${t('chooseMedia')}`, () => pickFiles('image/*,video/*', true, async (files) => { pick.disabled = true; await importMediaFiles(files); if (body.isConnected) draw(); }));
        pick.id = 'btnAutoFiles';
        body.appendChild(pick);
        return;
      }
      const fits = autoKind(p);
      const chosen = kind || fits;
      const kinds = addGroup(body, t('autoMakes'));
      Object.entries(AUTO_KINDS).forEach(([id, iconName]) => {
        const b = setOn(makeButton('list-row', `<span class="list-icon">${icon(iconName)}</span><span class="list-text"><b>${t('auto_' + id)}</b><small>${t('autoSub_' + id)}${id === fits ? ` · ${t('autoFits')}` : ''}</small></span>${id === chosen ? icon('check') : ''}`, () => { kind = id; draw(); }), id === chosen);
        b.dataset.auto = id;
        kinds.appendChild(b);
      });
      addSegmented(addGroup(body, t('autoPace')), ['fast', 'calm'].map(id => [id, t('autoPace_' + id)]), autoChoice.pace, (id) => { autoChoice.pace = id; draw(); }).id = 'autoPaces';
      hint(body, t(`autoPaceSub_${autoChoice.pace}`));
      const unheard = chosen === 'story' ? [] : talksOf(p).filter(r => !(p.transcripts || {})[r.mediaKey]);
      let listen = null;
      if (unheard.length) {
        const choice = speechChoice;
        choice.language = choice.language || (Object.hasOwn(SPOKEN, state.lang) ? state.lang : 'en');
        const wants = chosen === 'clips' || autoChoice.words;
        if (chosen === 'polish') {
          const b = makeSwitch('captions', t('autoWords'), wants, () => { autoChoice.words = !autoChoice.words; draw(); });
          b.id = 'btnAutoWords';
          body.appendChild(b);
        }
        if (wants) {
          const field = document.createElement('div');
          field.className = 'field';
          field.innerHTML = `<label for="autoLanguage">${t('speechLanguage')}</label><select id="autoLanguage" class="input">${Object.entries(SPOKEN).map(([code, name]) => `<option value="${code}" lang="${code}" ${code === choice.language ? 'selected' : ''}>${name}</option>`).join('')}</select>`;
          field.querySelector('select').addEventListener('change', (e) => { choice.language = e.target.value; here = null; draw(); look(); document.getElementById('autoLanguage').focus(); });
          body.appendChild(field);
          const models = modelsFor(choice.language);
          const picked = choice.model[choice.language];
          const model = picked === 'cloud' && !serviceProblem() ? 'cloud' : models.includes(picked) ? picked : models[0];
          listen = { language: choice.language, model, gpu: choice.gpu && model === 'hebrew' };
          const about = hint(body, model === 'cloud' ? t('cloudLeaves') : t('speechPrivate'));
          if (model !== 'cloud' && !(here && here.has(model))) about.innerHTML = `${t('speechSource').replace('{size}', megabytes(ModelStore.sizeOf(model)))} ${t('speechPrivate')}`;
        }
      }
      const go = makeButton('btn primary block large', `${icon('wand-sparkles')}<span>${t('autoStart')}</span>`, () => runAutoEdit(p, { kind: chosen, pace: autoChoice.pace, listen }));
      go.id = 'btnAutoStart';
      body.appendChild(go);
      hint(body, t(chosen === 'clips' ? 'autoClipsHint' : 'autoBackHint'));
    });
    const look = () => Promise.all(modelsFor(speechChoice.language || 'en').map(async id => [id, await ModelStore.has(id)])).then((list) => { here = new Set(list.filter(x => x[1]).map(x => x[0])); if (body.querySelector('#btnAutoStart')) draw(); });
    draw();
    look();
  });
}

async function runAutoEdit(p, how) {
  let result = null;
  const work = longWork(p, t('autoTitle'), openAutoModal, async (now) => {
    now.step(how.kind === 'story' ? 'look' : 'measure');
    result = await autoEdit(p, how, now);
    if (result.clips) return result.clips.length ? null : t('momentsNone');
    return result.change ? t('autoDone') : null;
  });
  if (longWorkNow) showLongWork();
  await work;
  if (!result) return;
  if (result.change) loadProjectMedia(p);
  renderShelf();
  if (result.clips && result.clips.length) openClipsMade(result.clips);
}

const clipsMadeWords = (n) => (n === 1 ? t('clipMade') : t('clipsMade').replace('{n}', n));

/** The clips that were made, each a project of its own. */
function openClipsMade(clips) {
  openModal(clipsMadeWords(clips.length), (body) => {
    hint(body, t('clipsMadeHint'));
    const list = document.createElement('ul');
    list.className = 'review-list';
    clips.forEach((c) => {
      const row = document.createElement('li');
      row.innerHTML = `<b dir="auto">${esc(c.name)}</b><small><bdi dir="ltr" class="mono">${fmtTimeShort(videoDurationMs(c))}</bdi> · <bdi dir="ltr">${ratioString(c.outW, c.outH)}</bdi></small>`;
      const buttons = document.createElement('div');
      buttons.className = 'btn-row';
      const go = makeButton('btn', `${icon('pencil')}${t('clipOpen')}`, () => { closeModal(); openProjectInEditor(c.id); });
      go.dataset.openClip = c.id;
      buttons.append(go, makeButton('btn', `${icon('image')}${t('postTitle')}`, () => { closeModal(); openProjectInEditor(c.id); openPostModal(c.id); }));
      row.appendChild(buttons);
      list.appendChild(row);
    });
    body.appendChild(list);
  });
}

/********************************************************************
 * CHOOSING CLIPS BY HAND
 ********************************************************************/
const momentChoice = { length: 'usual', format: '9:16', hookFirst: true, card: false, viewer: '' };

function openMomentsModal() {
  pausePlayback();
  const p = activeProject();
  const stop = new AbortController();
  let found = null;
  let off = new Set();
  openModal(t('momentsTitle'), (body) => {
    modalClosed = () => { stop.abort(); pausePlayback(); };
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      if (!spokenWords(p).length) { askToListen(body, 'momentsEmpty'); return; }
      hint(body, t('momentsIntro'));
      addSegmented(addGroup(body, t('momentsLength')), Object.entries(MOMENT_LENGTHS).map(([id, [a, b]]) => [id, `<bdi dir="ltr">${Math.round(a / 1000)}–${Math.round(b / 1000)}</bdi> ${t('secondsShort')}`]), momentChoice.length, (id) => { momentChoice.length = id; look(); }).id = 'momentLengths';
      if (!found) { hint(body, t('measuring')).setAttribute('role', 'status'); return; }
      if (!found.length) { hint(body, t('momentsNone'), 'notice'); return; }
      const list = document.createElement('ol');
      list.className = 'review-list';
      found.forEach((m, i) => {
        const row = document.createElement('li');
        row.dataset.moment = i;
        const on = !off.has(i);
        const pick = setOn(makeButton('pick-row btn', `<span>${icon(on ? 'check' : 'plus')}<b dir="auto">${esc(m.title)}</b></span>`, () => { if (off.has(i)) off.delete(i); else off.add(i); draw(); }), on);
        row.appendChild(pick);
        const facts = document.createElement('div');
        facts.className = 'stack';
        facts.innerHTML = `<small><bdi dir="ltr" class="mono">${fmtTimeShort(m.fromMs)} – ${fmtTimeShort(m.toMs)}</bdi> · <bdi>${Math.round((m.toMs - m.fromMs) / 1000)}</bdi> ${t('secondsShort')}</small>
          <p><small>${t('momentHook')}</small> <bdi dir="auto">${esc(m.hook)}</bdi></p><p><small>${t('momentEnds')}</small> <bdi dir="auto">${esc(asTitle(m.closing, 160))}</bdi></p>
          <p><small>${t('momentWhy')}</small> ${m.reasons.map(r => t('moment_' + r)).join(' · ')}</p>`;
        row.appendChild(facts);
        const buttons = document.createElement('div');
        buttons.className = 'btn-row';
        const play = makeButton('btn', `${icon('play')}${t('listen')}`, () => (state.playing && state.timeMs >= m.fromMs && state.timeMs < m.toMs ? pausePlayback() : playWithout([], m.fromMs, m.toMs)));
        play.dataset.play = '';
        const one = makeButton('btn', `${icon('scissors')}${t('momentOne')}`, () => make([m]));
        one.dataset.make = '';
        buttons.append(play, one);
        row.appendChild(buttons);
        list.appendChild(row);
      });
      body.appendChild(list);
      addSegmented(addGroup(body, t('momentsFormat')), ['9:16', '1:1', '4:5', '16:9'].map(f => [f, `<bdi dir="ltr">${f}</bdi>`]), momentChoice.format, (id) => { momentChoice.format = id; draw(); }).id = 'momentFormats';
      const hook = makeSwitch('zap', t('momentsHookFirst'), momentChoice.hookFirst, () => { momentChoice.hookFirst = !momentChoice.hookFirst; draw(); });
      hook.id = 'btnHookFirst';
      const card = makeSwitch('message-circle', t('momentsCard'), momentChoice.card, () => { momentChoice.card = !momentChoice.card; draw(); });
      card.id = 'btnMomentCard';
      body.append(hook, card);
      const picked = found.filter((_, i) => !off.has(i));
      const go = makeButton('btn primary block large', `${icon('scissors')}<span>${picked.length === 1 ? t('momentsMakeOne') : t('momentsMake').replace('{n}', picked.length)}</span>`, () => make(picked));
      go.id = 'btnMakeClips';
      go.disabled = !picked.length;
      body.appendChild(go);
    });
    const look = () => { off = new Set(); found = findMoments(p, { length: momentChoice.length }); found.forEach((_, i) => { if (i > 2) off.add(i); }); draw(); };
    const make = async (list) => {
      pausePlayback();
      const { format, hookFirst, card } = momentChoice;
      let clips = null;
      const work = longWork(p, t('momentsTitle'), openMomentsModal, async (now) => {
        const voices = await measureVoices(p, now);
        clips = [];
        for (const [i, m] of list.entries()) {
          if (now.signal.aborted) throw stopped();
          now.step('edit', i / list.length);
          const made = await makeClip(p, m, { format, hookFirst, card: card && m.question ? { text: m.question, from: 'talk' } : null, pace: autoChoice.pace, voices, signal: now.signal });
          if (!made) break;
          clips.push(made);
        }
        return null;
      });
      if (longWorkNow) showLongWork();
      await work;
      if (clips && clips.length) openClipsMade(clips);
    };
    draw();
    if (spokenWords(p).length) measureLevels(p, { signal: stop.signal }).catch(() => {}).then(() => { if (!stop.signal.aborted) look(); });
  });
}

/********************************************************************
 * A QUESTION AT THE BEGINNING
 ********************************************************************/
function openQuestionModal() {
  pausePlayback();
  const p = activeProject();
  const own = spokenWords(p).length ? findMoments(p, { length: 'usual', count: 3 }).map(m => m.question).filter(Boolean) : [];
  let from = 'viewer';
  openModal(t('questionTitle'), (body) => {
    hint(body, t('questionIntro'));
    const form = document.createElement('form');
    form.className = 'grid gap-4';
    form.innerHTML = `<div class="field"><label for="questionText">${t('questionText')}</label><textarea id="questionText" class="input" rows="3" maxlength="300" dir="auto" data-first></textarea></div>`;
    const field = form.querySelector('textarea');
    const who = document.createElement('div');
    const drawWho = () => keepFocus(who, () => { who.innerHTML = ''; addSegmented(addGroup(who, t('questionFrom')), ['viewer', 'talk'].map(id => [id, t('question_' + id)]), from, (id) => { from = id; drawWho(); }).id = 'questionFrom'; hint(who, t('questionSub_' + from)); });
    drawWho();
    form.appendChild(who);
    own.forEach((text) => { const b = makeButton('btn block pick-row', `<span dir="auto">${esc(text)}</span>`, () => { field.value = text; from = 'talk'; drawWho(); }); b.type = 'button'; b.dataset.question = ''; form.appendChild(b); });
    const go = makeButton('btn primary block large', t('questionAdd'), () => {});
    go.id = 'btnQuestionAdd';
    go.type = 'submit';
    form.appendChild(go);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!field.value.trim()) { field.focus(); return; }
      if (edit('addQuestionCard', { text: field.value.trim(), from })) { state.timeMs = 600; closeModal(); refreshEditorUI(); }
    });
    body.appendChild(form);
  });
}
