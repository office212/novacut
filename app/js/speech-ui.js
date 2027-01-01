/********************************************************************
 * THE DIALOG "CAPTIONS FROM SPEECH"
 *
 * Listening to a long talk takes a while, so it goes on when the dialog is closed: a button at the top of the
 * editor shows how far it is. What it finds belongs to the recording, so editing meanwhile does no harm.
 ********************************************************************/
// How captions can look. The same styles as in the Text library.
const CAPTION_LOOKS = {
  outline: {},
  words: { color: '#FFD60A', animIn: 'karaoke' },
  box: { color: '#FFD60A', bgColor: '#000000', stroke: 0, fx: 'none' },
  glow: { color: '#22D3EE', stroke: 0, fx: 'glow' }
};

/** The fields of a chosen look. 'video' is the one that the video has from its brand or its template. */
function captionLookArgs(p, look) {
  if (!p.captionLook) return CAPTION_LOOKS[look] || {};
  if (look === 'video') return {};
  const { color, bgColor, stroke, fx, animIn } = captionLayer(0, 1000, '');
  return { color, bgColor, stroke, fx, animIn, strokeColor: '#000000', ...CAPTION_LOOKS[look] };
}

const megabytes = (bytes) => `<span dir="ltr">${Math.round(bytes / 1e6)} MB</span>`;

const speechChoice = { language: null, model: {}, look: 'outline', gpu: false, skip: new Set() };
let longWorkNow = null; // { title, again, stage: 'download' | 'load' | 'listen' | 'translate', done, since, stop }: listening or translating, one at a time

/** The models that understand a language, the best first. */
function modelsFor(language) {
  return Object.keys(SPEECH_MODELS).filter(id => SPEECH_MODELS[id].kind === 'listen' && (!SPEECH_MODELS[id].languages || SPEECH_MODELS[id].languages.includes(language)));
}

/** A number of minutes as people say it. */
function aboutTime(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  return new Intl.NumberFormat(state.lang, { style: 'unit', unit: minutes < 90 ? 'minute' : 'hour', maximumFractionDigits: minutes < 90 ? 0 : 1 }).format(minutes < 90 ? minutes : minutes / 60);
}

/** Shows how far it is: in the dialog, if it is open, and on the button at the top. */
function updateLongWork() {
  const now = longWorkNow;
  const button = document.getElementById('btnListening');
  button.classList.toggle('hidden', !now);
  if (!now) return;
  const percent = Math.floor(now.done * 100);
  const words = t({ download: 'speechDownloading', load: 'speechLoading', listen: 'speechListening', translate: 'translating', look: 'magicLooking', measure: 'measuring', voice: 'autoVoice', edit: 'autoEditing', faces: 'reframeLooking', person: 'cutoutLooking', read: 'sayReading' }[now.stage]);
  const spent = Date.now() - now.since;
  const left = spent > 8000 && now.done - now.from > 0.01 ? (spent / (now.done - now.from)) * (1 - now.done) : 0;
  button.innerHTML = `<span class="spin">${icon('loader-circle')}</span><span class="mono" dir="ltr">${now.stage === 'load' ? '…' : percent + '%'}</span>`;
  button.setAttribute('aria-label', `${words} ${percent}%`);
  button.title = words;
  const view = document.getElementById('speechProgress');
  if (!view) return;
  view.querySelector('b').textContent = words;
  view.querySelector('.hint').innerHTML = now.stage === 'load' ? '' : `<span class="mono" dir="ltr">${percent}%</span>${left ? ` · ${t('timeLeft').replace('{time}', aboutTime(left))}` : ''}`;
  view.querySelector('.progress > *').style.width = `${now.done * 100}%`;
}

/** The dialog of work that goes on in the background. */
function showLongWork() {
  openModal(longWorkNow.title, (body) => {
    body.innerHTML = `<div id="speechProgress" class="magic-progress" role="status"><span class="magic-orb">${icon('captions')}</span><b></b><span class="hint"></span><div class="progress"><div></div></div><p class="hint">${t('speechGoesOn')}</p></div>`;
    const stop = makeButton('btn block', t('speechStop'), () => longWorkNow && longWorkNow.stop.abort());
    stop.id = 'btnSpeechStop';
    stop.dataset.first = '';
    body.appendChild(stop);
  });
  updateLongWork();
}

/** An export reads the project for a while. Nothing is changed in it meanwhile. */
async function exportEnds() {
  while (exportInProgress) await new Promise(resolve => setTimeout(resolve, 500));
}

/** Does something that takes minutes, while the editor can be used. `work` returns what to tell at the end; `again` opens its dialog. */
async function longWork(p, title, again, work) {
  const stop = new AbortController();
  const now = { projectId: p.id, title, stage: 'download', done: 0, from: 0, since: Date.now(), stop };
  longWorkNow = now;
  const step = (stage, done = 0) => {
    if (now.stage !== stage) Object.assign(now, { stage, since: Date.now(), from: done });
    now.done = done;
    updateLongWork();
  };
  let message = null;
  let problem = null;
  try {
    message = await work({ signal: stop.signal, step });
  } catch (e) {
    if (e.name !== 'AbortError') {
      console.warn('NovaCut: it could not be done', e);
      problem = message = e instanceof SpeechError ? t(e.key).replace('{detail}', e.message) : t('speechEngineFailed');
    }
  }
  SpeechEngine.stop(); // they take a lot of memory
  VisionEngine.stop();
  VoiceEngine.stop();
  const view = document.getElementById('speechProgress');
  longWorkNow = null;
  updateLongWork();
  if (view && problem) again(problem);
  else if (view) closeModal();
  if (message) showToast(message);
}

/** Downloads the model if it isn't here, and listens. Gives what listenToRecordings() does. */
async function hearTalks({ language, model, gpu, recordings }, { signal, step }) {
  let hear;
  if (model === 'cloud') {
    step('listen');
    hear = cloudHearing({ language });
  } else {
    await ModelStore.download(model, { signal, onProgress: done => step('download', done) });
    step('load');
    hear = await localHearing(model, { language, gpu, signal });
  }
  const engine = model === 'cloud' ? speechService.model.trim().slice(0, 80) : SPEECH_MODELS[model].from;
  return listenToRecordings(recordings, { language, engine, hear, terms: namesForListening(), signal, onProgress: done => step('listen', done) });
}

/** What was heard, as steps that put it into a project. */
const transcriptSteps = (found) => found.map(r => ({ operation: 'setTranscript', args: { mediaKey: r.mediaKey, language: r.language, engine: r.engine, words: r.words } }));

/** Listens, and makes the captions: one edit. */
function captionFromSpeech(p, { look, ...how }) {
  return longWork(p, t('speechTitle'), openSpeechModal, async (now) => {
    const found = await hearTalks(how, now);
    await exportEnds();
    await document.fonts.load(textFont({}, 30), 'אa').catch(() => {}); // the lines are measured
    return useTranscripts(p.id, found, look);
  });
}

/** Puts what was heard into the project, and captions made of it. Returns what to tell. */
function useTranscripts(projectId, found, look) {
  if (!state.projects.some(x => x.id === projectId)) return null; // it was deleted meanwhile
  const words = found.reduce((sum, r) => sum + r.words.length, 0);
  if (!words) return t('speechNothing');
  const project = state.projects.find(x => x.id === projectId);
  const used = found.filter(r => assetsOf(project).some(a => a.mediaKey === r.mediaKey)); // a clip can be deleted meanwhile too
  const steps = transcriptSteps(used);
  const done = steps.length && editTogether(steps.concat({ operation: 'captionSpeech', args: captionLookArgs(state.projects.find(x => x.id === projectId) || {}, look) }), { source: 'automatic', projectId, label: ['Captions from speech', 'כתוביות מהדיבור'] });
  if (!done || !done.saved) return null; // a message already says why
  return t('captionsImported').replace('{n}', done.results.at(-1).captionIds.length);
}

/** To delete a model that is on the device, or to bring one that isn't from files. then(here, problem) */
function modelTools(model, here, then) {
  const tools = document.createElement('div');
  tools.className = 'btn-row';
  if (here) {
    tools.appendChild(makeButton('btn', `${icon('trash-2')}${t('speechForget')}`, async () => { await ModelStore.remove(model); then(false, null); }));
    return tools;
  }
  const files = makeButton('btn', `${icon('folder-open')}${t('speechFromFiles')}`, () => pickFiles('', true, async (list) => {
    const missing = await ModelStore.addFiles(model, list).catch(() => null);
    if (!missing) then(false, t('speechNoStore'));
    else then(!missing.length, missing.length ? `${t('speechFilesMissing')} <span class="mono" dir="ltr">${missing.map(esc).join(', ')}</span>` : null);
  }));
  files.id = 'btnSpeechFiles';
  tools.appendChild(files);
  return tools;
}

function openSpeechModal(problem) {
  pausePlayback();
  const p = activeProject();
  if (longWorkNow) { showLongWork(); return; }
  const choice = speechChoice;
  if (activeProject().captionLook) choice.look = 'video';
  else if (choice.look === 'video') choice.look = 'outline';
  choice.language = choice.language || (Object.hasOwn(SPOKEN, state.lang) ? state.lang : 'en');
  const all = heardRecordings(p);
  // Music that was added is not listened to, unless it is all there is.
  const talks = all.some(r => r.voice) ? all.filter(r => r.voice) : all;
  const here = {};
  openModal(t('speechTitle'), (body) => {
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      const say = (text, className = 'hint') => {
        const line = document.createElement('p');
        line.className = className;
        line.innerHTML = text;
        body.appendChild(line);
      };
      say(t('speechIntro'));
      if (typeof problem === 'string') { say(problem, 'notice'); body.lastChild.setAttribute('role', 'alert'); }
      if (!all.length) { say(t('speechNoSound'), 'notice'); return; }

      const pick = document.createElement('div');
      pick.className = 'field';
      pick.innerHTML = `<label for="speechLanguage">${t('speechLanguage')}</label><select id="speechLanguage" class="input">${Object.entries(SPOKEN).map(([code, name]) => `<option value="${code}" lang="${code}" ${code === choice.language ? 'selected' : ''}>${name}</option>`).join('')}</select>`;
      pick.querySelector('select').addEventListener('change', (e) => { choice.language = e.target.value; draw(); document.getElementById('speechLanguage').focus(); });
      body.appendChild(pick);

      if (talks.length > 1) {
        const group = addGroup(body, t('speechWhich'));
        talks.forEach((r) => {
          const b = makeSwitch('audio-lines', esc(r.name || '—'), !choice.skip.has(r.mediaKey), () => { choice.skip[choice.skip.has(r.mediaKey) ? 'delete' : 'add'](r.mediaKey); draw(); });
          b.dataset.recording = r.mediaKey;
          group.appendChild(b);
        });
      }

      const models = modelsFor(choice.language);
      const cloud = choice.model[choice.language] === 'cloud'; // only if the person chose it
      const model = cloud ? 'cloud' : models.includes(choice.model[choice.language]) ? choice.model[choice.language] : models[0];
      const engines = addGroup(body, t('speechModel'));
      models.forEach((id) => {
        const b = setOn(makeButton('list-row', `
          <span class="list-text"><b>${t('speechModel_' + id)}</b><small><bdi>${SPEECH_MODELS[id].from}</bdi> · ${here[id] ? t('speechHere') : megabytes(ModelStore.sizeOf(id))}</small></span>${id === model ? icon('check') : ''}`,
        () => { choice.model[choice.language] = id; draw(); }), id === model);
        b.dataset.model = id;
        engines.appendChild(b);
      });
      const other = setOn(makeButton('list-row', `
        <span class="list-text"><b>${t('speechModel_cloud')}</b><small>${t('cloudLeaves')}</small></span>${icon(cloud ? 'check' : 'cloud-upload')}`,
      () => { choice.model[choice.language] = 'cloud'; draw(); }), cloud);
      other.dataset.model = 'cloud';
      engines.appendChild(other);
      if (cloud) addServiceFields(engines, draw);
      else engines.appendChild(modelTools(model, here[model], (now, wrong) => { here[model] = now; problem = wrong; draw(); }));
      if (navigator.gpu && model === 'hebrew') { // the others are as fast without it
        const gpu = makeSwitch('zap', t('speechGpu'), choice.gpu, () => { choice.gpu = !choice.gpu; draw(); });
        gpu.id = 'btnSpeechGpu';
        engines.appendChild(gpu);
      }

      const names = makeButton('btn block', `${icon('badge-check')}${t('namesTitle')}${readNames().length ? ` (${readNames().length})` : ''}`, () => openNamesModal(() => openSpeechModal()));
      names.id = 'btnSpeechNames';
      engines.appendChild(names);

      const looks = addSegmented(addGroup(body, t('captionLook')), [...(p.captionLook ? ['video'] : []), ...Object.keys(CAPTION_LOOKS)].map(id => [id, t('captionLook_' + id)]), choice.look, (id) => { choice.look = id; draw(); });
      looks.id = 'captionLooks';

      const chosen = talks.filter(r => !choice.skip.has(r.mediaKey));
      if (!cloud) say(`${here[model] ? t('speechPrivate') : `${t('speechSource').replace('{size}', megabytes(ModelStore.sizeOf(model)))} ${t('speechPrivate')}`}`);
      if (model === 'hebrew' && !choice.gpu) say(t('speechSlow'));
      if ((p.textLayers || []).some(tl => tl.caption && tl.words)) say(t('speechReplaces'), 'notice');
      if ((p.textLayers || []).some(tl => tl.caption && !tl.words)) say(t('speechKeeps'), 'notice');
      const go = makeButton('btn primary block large', cloud ? `${icon('cloud-upload')}<span>${t('cloudStart')}</span>` : here[model] ? t('speechStart') : `${icon('download')}<span>${t('speechDownload').replace('{size}', megabytes(ModelStore.sizeOf(model)))}</span>`, () => {
        const missing = cloud && serviceProblem();
        if (missing) { problem = t(missing); draw(); body.firstElementChild.scrollIntoView(); return; }
        problem = null;
        captionFromSpeech(p, { language: choice.language, model, gpu: choice.gpu && model === 'hebrew', look: choice.look, recordings: chosen });
        showLongWork();
      });
      go.id = 'btnSpeechStart';
      go.disabled = !chosen.length;
      body.appendChild(go);
      if (!cloud && !window.crossOriginIsolated && navigator.serviceWorker && navigator.serviceWorker.controller) {
        const faster = makeButton('btn block', `${icon('rotate-ccw')}${t('speechReload')}`, () => location.reload());
        faster.id = 'btnSpeechReload';
        body.appendChild(faster);
      }
    });
    draw();
    Promise.all(Object.keys(SPEECH_MODELS).map(async (id) => { here[id] = await ModelStore.has(id); })).then(() => { if (body.querySelector('#btnSpeechStart')) draw(); });
  });
}
