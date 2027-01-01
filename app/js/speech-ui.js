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
const megabytes = (bytes) => `<span dir="ltr">${Math.round(bytes / 1e6)} MB</span>`;

const speechChoice = { language: null, model: {}, look: 'outline', gpu: false, skip: new Set() };
let listening = null; // { projectId, stage: 'download' | 'load' | 'listen', done, since, stop, error }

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
function showListening() {
  const button = document.getElementById('btnListening');
  button.classList.toggle('hidden', !listening);
  if (!listening) return;
  const percent = Math.floor(listening.done * 100);
  const words = t({ download: 'speechDownloading', load: 'speechLoading', listen: 'speechListening' }[listening.stage]);
  const spent = Date.now() - listening.since;
  const left = spent > 8000 && listening.done - listening.from > 0.01 ? (spent / (listening.done - listening.from)) * (1 - listening.done) : 0;
  button.innerHTML = `<span class="spin">${icon('loader-circle')}</span><span class="mono" dir="ltr">${listening.stage === 'load' ? '…' : percent + '%'}</span>`;
  button.setAttribute('aria-label', `${words} ${percent}%`);
  button.title = words;
  const view = document.getElementById('speechProgress');
  if (!view) return;
  view.querySelector('b').textContent = words;
  view.querySelector('.hint').innerHTML = listening.stage === 'load' ? '' : `<span class="mono" dir="ltr">${percent}%</span>${left ? ` · ${t('timeLeft').replace('{time}', aboutTime(left))}` : ''}`;
  view.querySelector('.progress > *').style.width = `${listening.done * 100}%`;
}

/** Downloads the model if it isn't here, listens, and makes the captions: one edit. */
async function captionFromSpeech(p, { language, model, gpu, look, recordings }) {
  const stop = new AbortController();
  const step = (stage, done = 0) => {
    if (listening.stage !== stage) Object.assign(listening, { stage, since: Date.now(), from: done });
    listening.done = done;
    showListening();
  };
  listening = { projectId: p.id, stage: null, done: 0, stop };
  const { signal } = stop;
  let message = null;
  try {
    step('download');
    await ModelStore.download(model, { signal, onProgress: done => step('download', done) });
    step('load');
    const hear = await localHearing(model, { language, gpu, signal });
    const found = await listenToRecordings(recordings, { language, engine: SPEECH_MODELS[model].from, hear, terms: namesForListening(), signal, onProgress: done => step('listen', done) });
    while (exportInProgress) await new Promise(resolve => setTimeout(resolve, 500)); // an export reads the project: wait for it
    await document.fonts.load(textFont({}, 30), 'אa').catch(() => {}); // the lines are measured
    message = useTranscripts(p.id, found, look);
  } catch (e) {
    if (e.name !== 'AbortError') {
      console.warn('NovaCut: listening failed', e);
      message = t(e instanceof SpeechError ? e.key : 'speechEngineFailed');
      listening.error = message;
    }
  }
  SpeechEngine.stop(); // it takes a lot of memory
  const view = document.getElementById('speechProgress');
  const { error } = listening;
  listening = null;
  showListening();
  if (view && error) openSpeechModal(error);
  else if (view) closeModal();
  if (message) showToast(message);
}

/** Puts what was heard into the project, and captions made of it. Returns what to tell. */
function useTranscripts(projectId, found, look) {
  if (!state.projects.some(x => x.id === projectId)) return null; // it was deleted meanwhile
  const words = found.reduce((sum, r) => sum + r.words.length, 0);
  if (!words) return t('speechNothing');
  const project = state.projects.find(x => x.id === projectId);
  const used = found.filter(r => assetsOf(project).some(a => a.mediaKey === r.mediaKey)); // a clip can be deleted meanwhile too
  const steps = used.map(r => ({ operation: 'setTranscript', args: { mediaKey: r.mediaKey, language: r.language, engine: r.engine, words: r.words } }));
  const done = steps.length && editTogether(steps.concat({ operation: 'captionSpeech', args: CAPTION_LOOKS[look] }), { source: 'automatic', projectId, label: ['Captions from speech', 'כתוביות מהדיבור'] });
  if (!done || !done.saved) return null; // a message already says why
  return t('captionsImported').replace('{n}', done.results.at(-1).captionIds.length);
}

function openSpeechModal(problem) {
  pausePlayback();
  const p = activeProject();
  const title = t('speechTitle');
  if (listening) {
    openModal(title, (body) => {
      body.innerHTML = `<div id="speechProgress" class="magic-progress" role="status"><span class="magic-orb">${icon('captions')}</span><b></b><span class="hint"></span><div class="progress"><div></div></div><p class="hint">${t('speechGoesOn')}</p></div>`;
      const stop = makeButton('btn block', t('speechStop'), () => listening && listening.stop.abort());
      stop.id = 'btnSpeechStop';
      stop.dataset.first = '';
      body.appendChild(stop);
    });
    showListening();
    return;
  }
  const choice = speechChoice;
  choice.language = choice.language || (Object.hasOwn(SPOKEN, state.lang) ? state.lang : 'en');
  const all = heardRecordings(p);
  // Music that was added is not listened to, unless it is all there is.
  const talks = all.some(r => r.voice) ? all.filter(r => r.voice) : all;
  const here = {};
  openModal(title, (body) => {
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      const say = (text, className = 'hint') => {
        const line = document.createElement('p');
        line.className = className;
        line.innerHTML = text;
        body.appendChild(line);
      };
      say(t('speechIntro'));
      if (problem) { say(problem, 'notice'); body.lastChild.setAttribute('role', 'alert'); }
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
      const model = models.includes(choice.model[choice.language]) ? choice.model[choice.language] : models[0];
      const engines = addGroup(body, t('speechModel'));
      models.forEach((id) => {
        const b = setOn(makeButton('list-row', `
          <span class="list-text"><b>${t('speechModel_' + id)}</b><small><bdi>${SPEECH_MODELS[id].from}</bdi> · ${here[id] ? t('speechHere') : megabytes(ModelStore.sizeOf(id))}</small></span>${id === model ? icon('check') : ''}`,
        () => { choice.model[choice.language] = id; draw(); }), id === model);
        b.dataset.model = id;
        engines.appendChild(b);
      });
      const tools = document.createElement('div');
      tools.className = 'btn-row';
      if (here[model]) {
        tools.appendChild(makeButton('btn', `${icon('trash-2')}${t('speechForget')}`, async () => { await ModelStore.remove(model); here[model] = false; draw(); }));
      } else {
        tools.appendChild(makeButton('btn', `${icon('folder-open')}${t('speechFromFiles')}`, () => pickFiles('', true, async (files) => {
          const missing = await ModelStore.addFiles(model, files).catch(() => [t('speechNoStore')]);
          here[model] = !missing.length;
          problem = missing.length ? `${t('speechFilesMissing')} <span class="mono" dir="ltr">${missing.map(esc).join(', ')}</span>` : null;
          draw();
        })));
        tools.lastChild.id = 'btnSpeechFiles';
      }
      engines.appendChild(tools);
      if (navigator.gpu && model === 'hebrew') { // the others are as fast without it
        const gpu = makeSwitch('zap', t('speechGpu'), choice.gpu, () => { choice.gpu = !choice.gpu; draw(); });
        gpu.id = 'btnSpeechGpu';
        engines.appendChild(gpu);
      }

      const names = makeButton('btn block', `${icon('badge-check')}${t('namesTitle')}${readNames().length ? ` (${readNames().length})` : ''}`, () => openNamesModal(() => openSpeechModal()));
      names.id = 'btnSpeechNames';
      engines.appendChild(names);

      const looks = addSegmented(addGroup(body, t('captionLook')), Object.keys(CAPTION_LOOKS).map(id => [id, t('captionLook_' + id)]), choice.look, (id) => { choice.look = id; draw(); });
      looks.id = 'captionLooks';

      const chosen = talks.filter(r => !choice.skip.has(r.mediaKey));
      say(`${here[model] ? t('speechPrivate') : `${t('speechSource').replace('{size}', megabytes(ModelStore.sizeOf(model)))} ${t('speechPrivate')}`}`);
      if (model === 'hebrew' && !choice.gpu) say(t('speechSlow'));
      if ((p.textLayers || []).some(tl => tl.caption && tl.words)) say(t('speechReplaces'), 'notice');
      if ((p.textLayers || []).some(tl => tl.caption && !tl.words)) say(t('speechKeeps'), 'notice');
      const go = makeButton('btn primary block large', here[model] ? t('speechStart') : `${icon('download')}<span>${t('speechDownload').replace('{size}', megabytes(ModelStore.sizeOf(model)))}</span>`, () => {
        captionFromSpeech(p, { language: choice.language, model, gpu: choice.gpu && model === 'hebrew', look: choice.look, recordings: chosen });
        openSpeechModal();
      });
      go.id = 'btnSpeechStart';
      go.disabled = !chosen.length;
      body.appendChild(go);
      if (!window.crossOriginIsolated && navigator.serviceWorker && navigator.serviceWorker.controller) {
        const faster = makeButton('btn block', `${icon('rotate-ccw')}${t('speechReload')}`, () => location.reload());
        faster.id = 'btnSpeechReload';
        body.appendChild(faster);
      }
    });
    draw();
    Promise.all(Object.keys(SPEECH_MODELS).map(async (id) => { here[id] = await ModelStore.has(id); })).then(() => { if (body.querySelector('#btnSpeechStart')) draw(); });
  });
}
