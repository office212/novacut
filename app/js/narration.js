/********************************************************************
 * NARRATION: a text read aloud, in Hebrew and in English, by a voice of the library or by a voice of the person's own.
 *
 * It is done on this device. One model reads (see tools/voice-engine.js), and a second one gives what it read the color
 * of another voice. They are downloaded when someone asks for them, like those that listen (see speech.js). A service in
 * the cloud is used only if the person chose it and gave it their own key (see speech-cloud.js).
 *
 * What was read is a sound like any other. It remembers its text (text, sayVoice, sayPace), so it can be changed and read again.
 ********************************************************************/
const NARRATION_MAX = 20000;     // letters in one narration
const NARRATION_LOUD = -16;      // LUFS
const READER = 'noa';            // the voice of the model itself
const LIBRARY_VOICES = ['noa', 'tamar', 'shira', 'michal', 'yonatan', 'daniel', 'uri'];
const OWN_VOICES_KEY = 'novacut_own_voices';
const OWN_VOICES_MAX = 20;
const OWN_VOICE_MS = [6000, 30000]; // how much speech is needed to know a voice, and how much of it is used
const NARRATION_RATE = 22050;    // samples a second, which is what both models work with
const PACE = { min: 0.7, max: 1.4 };
const VoiceEngine = workerEngine('vendor/voice-engine.js');
const narrationChoice = { voice: READER, pace: 1, cloud: false };

/********************************************************************
 * THE VOICES
 ********************************************************************/
const toneToText = (tone) => btoa(String.fromCharCode(...new Uint8Array(tone.buffer, tone.byteOffset, tone.byteLength)));
const toneOfText = (text) => new Float32Array(Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer);

/** The person's own voices: { id, name, tone }. They are kept on this device only, and are in no project and no backup. */
function ownVoices() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(OWN_VOICES_KEY)); } catch (e) { /* none */ }
  return (Array.isArray(saved) ? saved : []).filter(v => v && /^own-[\w-]{1,60}$/.test(v.id) && typeof v.tone === 'string' && /^[A-Za-z0-9+/]{1366}==$/.test(v.tone))
    .slice(0, OWN_VOICES_MAX).map(v => ({ id: v.id, name: String(v.name || '').slice(0, 60), tone: v.tone }));
}

function keepOwnVoices(list) {
  try { localStorage.setItem(OWN_VOICES_KEY, JSON.stringify(list)); return true; } catch (e) { showToast(t('storageFull')); return false; }
}

const voiceKnown = (id) => LIBRARY_VOICES.includes(id) || ownVoices().some(v => v.id === id);
const voiceName = (id) => (LIBRARY_VOICES.includes(id) ? t('sayVoice_' + id) : (ownVoices().find(v => v.id === id) || {}).name || t('sayVoiceGone'));
const toneOfVoice = (id) => toneOfText(LIBRARY_TONES[id] || ownVoices().find(v => v.id === id).tone);
/** The models a voice needs. */
const modelsOfVoice = (id) => (id === READER ? ['voice'] : ['voice', 'tone']);

/** Downloads what is missing of some models, and gets the engine ready. */
async function loadVoice(models, { signal, step = () => {} } = {}) {
  const sizes = models.map(id => ModelStore.sizeOf(id));
  const total = sizes.reduce((a, b) => a + b, 0);
  let before = 0;
  for (const [i, id] of models.entries()) {
    await ModelStore.download(id, { signal, onProgress: done => step('download', (before + done * sizes[i]) / total) });
    before += sizes[i];
  }
  step('load');
  const load = async (name, model, config, result) => {
    if (VoiceEngine.loaded.has(name)) return;
    const runtime = VoiceEngine.loaded.size ? null : await speechRuntime();
    await VoiceEngine.run('load', { name, model, config, result, runtime, threads: engineThreads() }, signal);
    VoiceEngine.loaded.add(name);
  };
  for (const id of models) {
    if (id === 'voice' ? VoiceEngine.loaded.has('reader') : VoiceEngine.loaded.has('tone-color')) continue;
    const files = (await ModelStore.files(id)).map(([, blob]) => blob);
    if (id === 'voice') { await load('hebrew', files[2]); await load('reader', files[0], files[1], '/Ceil_output_0'); }
    else { await load('tone-listen', files[0]); await load('tone-color', files[1]); }
  }
}

/********************************************************************
 * READING
 ********************************************************************/
/**
 * When each written word is said. spans: [fromMs, toMs] of every word that was said. They are as many as the written ones, unless there
 * is a number, which is written as one word and said as several. Then each written word gets the run of said words that fits its length best.
 */
function wordsOverTime(source, spans) {
  const words = wordsIn(source).filter(w => /[\p{L}\p{N}]/u.test(w));
  const [n, m] = [words.length, spans.length];
  if (!n || !m) return [];
  const made = (i, from, to) => ({ text: words[i].slice(0, 100), startMs: Math.round(from), endMs: Math.round(to) });
  if (n === m) return words.map((_, i) => made(i, ...spans[i]));
  const hebrew = /[\u05d0-\u05ea]/.test(source);
  const weights = words.map((w) => {
    const said = /\d/.test(w) ? (hebrew ? hebrewAsSaid(w) : w.replace(/\d/g, 'xxxx')) : w;
    return said.replace(/[^\p{L}\p{N}]/gu, '').length * (hebrew && /[\u05d0-\u05ea]/.test(said) ? 1.35 : 1) + 1; // Hebrew is written without most of its vowels
  });
  const all = weights.reduce((a, b) => a + b, 0);
  const long = spans.reduce((sum, [from, to]) => sum + to - from, 0);
  const wanted = weights.map(w => w / all * long);
  if (n > m) { // two words that are said as one: they share the time of the sentence by their length
    let at = 0;
    const moment = (part) => { let left = part; for (const [from, to] of spans) { if (left <= to - from + 0.001) return from + left; left -= to - from; } return spans.at(-1)[1]; };
    return wanted.map((w, i) => { const from = moment(at); at += w; return made(i, from, moment(at)); });
  }
  // best[i][k]: the least that the first i written words can be off, when they take the first k said ones
  const upTo = [0];
  spans.forEach(([from, to]) => upTo.push(upTo.at(-1) + to - from));
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity));
  const cut = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  best[0][0] = 0;
  for (let i = 1; i <= n; i++) {
    for (let k = i; k <= m - (n - i); k++) {
      for (let from = i - 1; from < k; from++) {
        const off = best[i - 1][from] + (upTo[k] - upTo[from] - wanted[i - 1]) ** 2;
        if (off < best[i][k]) { best[i][k] = off; cut[i][k] = from; }
      }
    }
  }
  const out = [];
  for (let i = n, k = m; i; i--) { const from = cut[i][k]; out.unshift(made(i - 1, spans[from][0], spans[k - 1][1])); k = from; }
  return out;
}

/** Reads a text with the models on this device: { samples, rate, words }. */
async function readOnDevice({ text, voice, pace }, { signal, step }) {
  await loadVoice(modelsOfVoice(voice), { signal, step });
  const parts = partsToSay(text);
  const tones = voice === READER ? null : { from: toneOfText(LIBRARY_TONES[READER]), to: toneOfVoice(voice) };
  const letters = parts.reduce((sum, part) => sum + part.text.length, 0);
  const read = [];
  const words = [];
  let length = 0;
  let done = 0;
  let sentence = null; // { source, spans }
  const close = () => { if (sentence) words.push(...wordsOverTime(sentence.source, sentence.spans)); };
  step('read');
  for (const part of parts) {
    const said = await VoiceEngine.run('speak', { name: 'reader', text: part.text, slow: 1 / pace }, signal);
    let { samples } = said;
    if (tones) ({ samples } = await VoiceEngine.run('recolor', { samples, ...tones }, signal));
    const ms = (n) => (length + n) / NARRATION_RATE * 1000;
    if (part.source !== null) { close(); sentence = { source: part.source, spans: [] }; }
    sentence.spans.push(...(said.words || [[0, samples.length]]).map(span => span.map(ms)));
    read.push(samples);
    const rest = new Float32Array(Math.round(part.restMs / pace / 1000 * NARRATION_RATE));
    read.push(rest);
    length += samples.length + rest.length;
    done += part.text.length;
    step('read', done / letters);
  }
  close();
  return { samples: joined(read, length), rate: NARRATION_RATE, words };
}

function joined(list, length) {
  const out = new Float32Array(length);
  let at = 0;
  list.forEach((part) => { out.set(part, at); at += part.length; });
  return out;
}

/** Reads a text with the service that the person named. It gets the text and nothing else. */
async function readInCloud({ text, pace }, { signal, step }) {
  const problem = serviceProblem(voiceService);
  if (problem) throw new SpeechError(problem);
  const { href } = serviceAddress(voiceService.address, '/audio/speech');
  const { model, voice, key } = voiceService;
  const pieces = []; // such services read up to some thousands of letters at once
  text.split(/\n+|(?<=[.!?…])\s+/).map(x => x.trim()).filter(Boolean).forEach((sentence) => {
    if (pieces.length && pieces.at(-1).length + sentence.length < 3000) pieces[pieces.length - 1] += `\n${sentence}`;
    else pieces.push(...(sentence.match(/[\s\S]{1,3000}/g)));
  });
  ensureAudioCtx();
  const read = [];
  let length = 0;
  let rate = NARRATION_RATE;
  step('read');
  for (const [i, input] of pieces.entries()) {
    const answer = await askService(href, { key, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: model.trim(), input, voice: voice.trim() || 'alloy', response_format: 'wav', speed: pace }) }, signal);
    const sound = await audioCtx.decodeAudioData(await answer.arrayBuffer()).catch(() => { throw new SpeechError('cloudNoSound'); });
    rate = sound.sampleRate;
    read.push(sound.getChannelData(0));
    length += sound.length;
    step('read', (i + 1) / pieces.length);
  }
  return { samples: joined(read, length), rate, words: null };
}

/** As loud as speech is in a video, in place, and never too loud for the file. */
function levelNarration(samples, rate) {
  const meter = new VoiceLoudness(rate);
  const part = rate * 10;
  for (let at = 0; at < samples.length; at += part) { const some = samples.subarray(at, at + part); meter.add(some, some); }
  const peak = samples.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
  if (meter.value <= -70 || !peak) return;
  const gain = Math.min(10 ** ((NARRATION_LOUD - meter.value) / 20), 0.95 / peak);
  for (let i = 0; i < samples.length; i++) samples[i] *= gain;
}

const narrationName = (text) => `${t('narration')}: ${text.replace(/\s+/g, ' ').trim().slice(0, 60)}`;

/** Reads a text aloud and keeps the sound. Returns the steps that put it on the timeline: at startMs, or in place of the narration soundId. */
async function narrationSteps(p, { text, voice = READER, pace = 1, startMs = 0, soundId, cloud = false }, now) {
  const { samples, rate, words } = await (cloud ? readInCloud : readOnDevice)({ text, voice, pace }, now);
  if (!samples.length) throw new SpeechError('sayNothing');
  levelNarration(samples, rate);
  const mediaKey = uid();
  const blob = speechWav(samples, rate);
  const durationMs = Math.round(samples.length / rate * 1000);
  ensureAudioCtx();
  uploadedAudioBuffers[mediaKey] = await audioCtx.decodeAudioData(await blob.arrayBuffer());
  registerMedia(mediaKey, blob, { kind: 'audio', name: narrationName(text), durationMs });
  await saveMediaBlob(mediaKey, blob);
  await exportEnds();
  const project = state.projects.find(x => x.id === p.id);
  const there = project && soundId && (project.audioTracks || []).some(a => a.id === soundId); // it can be deleted meanwhile
  const steps = [{ operation: 'addNarration', args: { mediaKey, text, voice: cloud ? 'cloud' : voice, pace, ...(there ? { soundId } : { startMs }) } }];
  if (words && words.length) steps.push({ operation: 'setTranscript', args: { mediaKey, language: /[\u05d0-\u05ea]/.test(text) ? 'he' : 'en', engine: 'NovaCut', words } });
  return { steps, mediaKey, durationMs, label: there ? ['Read a narration again', 'הקראה מחדש של הקריינות'] : ['Narration from text', 'קריינות מטקסט'] };
}

/** Reads a text and puts it on the timeline, as one change. Returns whether it is there. */
async function narrate(p, args, now) {
  const { steps, mediaKey, label } = await narrationSteps(p, args, now);
  const done = state.projects.some(x => x.id === p.id) && editTogether(steps, { projectId: p.id, source: 'automatic', label });
  if (!done) deleteUnusedMediaKey(mediaKey);
  return !!done;
}

/** Gets to know a voice from a recording: [[samples, rate]] of someone speaking. Returns its tone. */
async function learnVoice(mediaKey, spans, { signal, step }) {
  await loadVoice(['tone'], { signal, step });
  step('listen');
  const most = OWN_VOICE_MS[1] / 1000 * NARRATION_RATE;
  const found = [];
  let length = 0;
  for (const [from, to] of spans) {
    for await (const { left, right, rate } of soundParts(mediaKey, from, to, 2000)) {
      if (signal.aborted) throw stopped();
      const n = Math.floor(left.length / rate * NARRATION_RATE);
      const part = new Float32Array(n);
      for (let i = 0; i < n; i++) { // the model hears 22,050 samples a second: the middle of those that are there
        const a = Math.floor(i * rate / NARRATION_RATE);
        const b = Math.max(a + 1, Math.min(left.length, Math.floor((i + 1) * rate / NARRATION_RATE)));
        let sum = 0;
        for (let k = a; k < b; k++) sum += left[k] + right[k];
        part[i] = sum / (2 * (b - a));
      }
      // Only where someone speaks: a fifth of a second at a time, without what is much quieter than the rest.
      const size = NARRATION_RATE / 5;
      const levels = Array.from({ length: Math.floor(n / size) }, (_, k) => Math.sqrt(part.subarray(k * size, (k + 1) * size).reduce((s, x) => s + x * x, 0) / size));
      const loud = Math.max(...levels, 0);
      levels.forEach((level, k) => { if (level > 0.004 && level > loud * 0.12 && length < most) { found.push(part.subarray(k * size, (k + 1) * size)); length += size; } });
      step('listen', Math.min(1, length / most));
      if (length >= most) break;
    }
    if (length >= most) break;
  }
  if (length < OWN_VOICE_MS[0] / 1000 * NARRATION_RATE) throw new SpeechError('ownVoiceShort');
  return VoiceEngine.run('toneOf', { samples: joined(found, length) }, signal);
}

/********************************************************************
 * THE DIALOG
 ********************************************************************/
/** Reads the first sentence in a voice, to hear it. One at a time. */
const voiceSample = {
  stop: null, source: null,
  end() {
    if (this.stop) this.stop.abort();
    if (this.source) { try { this.source.stop(); } catch (e) { /* it ended */ } }
    this.stop = this.source = null;
  },
  async hear(text, voice, pace) {
    this.end();
    const mine = new AbortController();
    this.stop = mine;
    const first = partsToSay(text || t('sayExample'))[0];
    const { samples } = await readOnDevice({ text: first ? first.source : t('sayExample'), voice, pace }, { signal: mine.signal, step: () => {} });
    if (mine.signal.aborted) return;
    levelNarration(samples, NARRATION_RATE);
    ensureAudioCtx();
    const buffer = audioCtx.createBuffer(1, samples.length, NARRATION_RATE);
    buffer.copyToChannel(samples, 0);
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(mixer.input);
    source.start();
    this.source = source;
    await new Promise((resolve) => { source.onended = resolve; });
    if (this.source === source) this.source = this.stop = null;
  }
};

/** Opens the narration: a new one, or one that is on the timeline, to change its text and read it again. */
function openNarrationModal({ soundId = null, problem = null, text = null } = {}) {
  pausePlayback();
  const p = activeProject();
  if (!p) return;
  if (longWorkNow) { showLongWork(); return; }
  const sound = soundId && (p.audioTracks || []).find(a => a.id === soundId);
  const choice = narrationChoice;
  if (sound && text === null) Object.assign(choice, { voice: voiceKnown(sound.sayVoice) ? sound.sayVoice : choice.voice, pace: sound.sayPace || 1, cloud: sound.sayVoice === 'cloud' });
  if (!voiceKnown(choice.voice)) choice.voice = READER;
  let written = text !== null ? text : sound ? sound.text || '' : p.script || '';
  const here = {};
  let busy = null; // the voice whose sample is being made or heard
  openModal(t(sound ? 'narrationAgain' : 'narrationTitle'), (body) => {
    modalClosed = () => { voiceSample.end(); if (!longWorkNow) VoiceEngine.stop(); };
    const draw = () => keepFocus(body, () => {
      const field = body.querySelector('#sayText');
      if (field) written = field.value;
      body.innerHTML = '';
      hint(body, t('narrationIntro'));
      if (problem) hint(body, problem, 'notice').setAttribute('role', 'alert');
      const area = document.createElement('textarea');
      Object.assign(area, { id: 'sayText', className: 'input script-text', rows: 6, maxLength: NARRATION_MAX, dir: 'auto', value: written, placeholder: t('scriptPlaceholder') });
      area.setAttribute('aria-label', t('narrationText'));
      area.addEventListener('input', () => { written = area.value; go.disabled = !written.trim(); });
      body.appendChild(area);

      const engines = addSegmented(addGroup(body, t('sayWhere')), [['device', t('sayOnDevice')], ['cloud', t('speechModel_cloud')]], choice.cloud ? 'cloud' : 'device', (v) => { choice.cloud = v === 'cloud'; problem = null; voiceSample.end(); draw(); });
      engines.id = 'sayEngines';
      const needs = modelsOfVoice(choice.voice);
      const ready = needs.every(id => here[id]);
      const missing = needs.filter(id => !here[id]).reduce((sum, id) => sum + ModelStore.sizeOf(id), 0);
      if (choice.cloud) {
        addServiceFields(body, draw, { service: voiceService, leaves: 'sayCloudLeaves', what: 'sayCloudWhat', examples: { model: 'gpt-4o-mini-tts', voice: 'alloy' } });
      } else {
        const voices = addGroup(body, t('sayVoice'));
        const row = (id, about, own) => {
          const line = document.createElement('div');
          line.className = 'voice-row';
          const pick = setOn(makeButton('list-row', `<span class="list-text"><b dir="auto">${esc(voiceName(id))}</b><small>${about}</small></span>${id === choice.voice ? icon('check') : ''}`, () => { choice.voice = id; problem = null; draw(); }), id === choice.voice);
          pick.dataset.voice = id;
          line.appendChild(pick);
          if (modelsOfVoice(id).every(m => here[m])) {
            const hear = makeButton('btn ghost icon-only', icon(busy === id ? 'pause' : 'play'), async () => {
              if (busy === id) { voiceSample.end(); busy = null; draw(); return; }
              busy = id;
              draw();
              try { await voiceSample.hear(written, id, choice.pace); } catch (e) { if (e.name !== 'AbortError') showToast(t(e instanceof SpeechError ? e.key : 'speechEngineFailed')); }
              if (busy === id && body.isConnected) { busy = null; draw(); }
            });
            hear.dataset.hear = id;
            hear.title = t('sayHear');
            hear.setAttribute('aria-label', `${t('sayHear')}: ${voiceName(id)}`);
            line.appendChild(hear);
          }
          if (own) {
            const gone = makeButton('btn ghost icon-only', icon('trash-2'), () => {
              if (!confirm(t('ownVoiceSure').replace('{name}', voiceName(id)))) return;
              keepOwnVoices(ownVoices().filter(v => v.id !== id));
              if (choice.voice === id) choice.voice = READER;
              showToast(t('ownVoiceDeleted'));
              draw();
            });
            gone.dataset.forget = id;
            gone.title = t('ownVoiceDelete');
            gone.setAttribute('aria-label', `${t('ownVoiceDelete')}: ${voiceName(id)}`);
            line.appendChild(gone);
          }
          voices.appendChild(line);
        };
        ownVoices().forEach(v => row(v.id, t('ownVoiceHere'), true));
        LIBRARY_VOICES.forEach(id => row(id, t('sayKind_' + id)));
        const add = makeButton('btn block', `${icon('mic')}${t('ownVoiceAdd')}`, () => openOwnVoiceModal({ soundId, text: written }));
        add.id = 'btnOwnVoice';
        voices.appendChild(add);
      }
      const pace = addSliderControl(body, t('sayPace'), PACE.min * 100, PACE.max * 100, 5, Math.round(choice.pace * 100), 100, '%', (v) => { choice.pace = v / 100; });
      pace.id = 'sayPace';
      if (!choice.cloud) {
        hint(body, t('sayPrivate'));
        if (ready) {
          const row = document.createElement('div');
          row.className = 'btn-row';
          row.appendChild(makeButton('btn', `${icon('trash-2')}${t('speechForget')}`, async () => { VoiceEngine.stop(); for (const id of needs) { await ModelStore.remove(id); here[id] = false; } draw(); }));
          body.appendChild(row);
        } else {
          needs.filter(id => !here[id]).slice(0, 1).forEach((id) => { body.appendChild(modelTools(id, false, (now, wrong) => { here[id] = now; problem = wrong; draw(); })); });
          const source = document.createElement('p');
          source.className = 'hint';
          source.innerHTML = t('sayDownloadFrom').replace('{size}', megabytes(missing));
          body.appendChild(source);
        }
      }
      const go = makeButton('btn primary block large', choice.cloud ? `${icon('cloud-upload')}<span>${t('sayCloudStart')}</span>` : ready ? `${icon('audio-lines')}<span>${t(sound ? 'sayAgain' : 'sayStart')}</span>` : `${icon('download')}<span>${t('sayDownload').replace('{size}', megabytes(missing))}</span>`, () => {
        const wrong = choice.cloud && serviceProblem(voiceService);
        if (wrong) { problem = t(wrong); draw(); body.firstElementChild.scrollIntoView(); return; }
        voiceSample.end();
        makeNarration(p, { text: written.trim(), voice: choice.voice, pace: choice.pace, cloud: choice.cloud, ...(sound ? { soundId } : { startMs: Math.round(state.timeMs) }) });
        showLongWork();
      });
      go.id = 'btnSay';
      go.disabled = !written.trim();
      body.appendChild(go);
    });
    draw();
    Promise.all(['voice', 'tone'].map(async (id) => { here[id] = await ModelStore.has(id); })).then(() => { if (body.querySelector('#btnSay')) draw(); });
  });
}

/** Makes it while the editor can be used. */
const makeNarration = (p, args) => longWork(p, t('narrationTitle'), (problem) => openNarrationModal({ soundId: args.soundId, problem, text: args.text }),
  async now => ((await narrate(p, args, now)) ? t('sayDone') : null));

/** The dialog where a person's own voice is added, from a recording of it that they choose. */
function openOwnVoiceModal(back, problem) {
  const p = activeProject();
  const recordings = heardRecordings(p);
  takesOf(p).forEach((x) => { if (!recordings.some(r => r.mediaKey === x.mediaKey)) recordings.push({ mediaKey: x.mediaKey, name: x.name, spans: [[0, x.durationMs]], ms: x.durationMs }); });
  const long = recordings.filter(r => r.ms >= OWN_VOICE_MS[0]);
  const made = { from: long.length ? long[0].mediaKey : null, name: '', mine: false, file: null };
  openModal(t('ownVoiceAdd'), (body) => {
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      hint(body, t('ownVoiceIntro'));
      if (problem) hint(body, problem, 'notice').setAttribute('role', 'alert');
      const group = addGroup(body, t('ownVoiceFrom'));
      const row = (key, name, ms) => {
        const b = setOn(makeButton('list-row', `<span class="list-text"><b dir="auto">${esc(name || '—')}</b>${ms ? `<small class="mono" dir="ltr">${fmtTimeShort(ms)}</small>` : ''}</span>${made.from === key ? icon('check') : ''}`, () => { made.from = key; draw(); }), made.from === key);
        b.dataset.from = key;
        group.appendChild(b);
      };
      long.forEach(r => row(r.mediaKey, r.name, r.ms));
      if (made.file) row('file', made.file.name);
      const file = makeButton('btn block', `${icon('folder-open')}${t('ownVoiceFile')}`, () => pickFiles('audio/*,video/*', false, ([one]) => { if (one) { made.file = one; made.from = 'file'; draw(); } }));
      file.id = 'btnOwnVoiceFile';
      group.appendChild(file);
      const name = addField(body, 'ownVoiceName', t('ownVoiceName'), made.name);
      name.maxLength = 60;
      name.dir = 'auto';
      name.placeholder = t('ownVoiceUsual');
      name.addEventListener('input', () => { made.name = name.value; });
      const mine = makeSwitch('badge-check', t('ownVoiceMine'), made.mine, () => { made.mine = !made.mine; draw(); });
      mine.id = 'btnOwnVoiceMine';
      body.appendChild(mine);
      hint(body, t('ownVoiceKept'));
      const go = makeButton('btn primary block large', `${icon('mic')}<span>${t('ownVoiceLearn')}</span>`, () => { learnOwnVoice(p, made, long, back); showLongWork(); });
      go.id = 'btnOwnVoiceLearn';
      go.disabled = !made.mine || !made.from;
      body.appendChild(go);
      const cancel = makeButton('btn block', t('captionsBack'), () => openNarrationModal(back));
      body.appendChild(cancel);
    });
    draw();
  });
}

async function learnOwnVoice(p, made, recordings, back) {
  let learned = false;
  let wrong = null;
  let watched = false; // whether its dialog is still open
  await longWork(p, t('ownVoiceAdd'), (problem) => { wrong = problem; closeModal(); }, async (now) => {
    let key = made.from;
    let spans = null;
    if (key === 'file') { // it is only listened to, and is not added to the project
      key = uid();
      registerMedia(key, made.file);
      spans = [[0, 10 * 60000]];
    } else spans = recordings.find(r => r.mediaKey === key).spans;
    try {
      const tone = await learnVoice(key, spans, now);
      const voice = { id: `own-${uid()}`, name: made.name.trim() || t('ownVoiceUsual'), tone: toneToText(tone) };
      if (!keepOwnVoices([voice, ...ownVoices()].slice(0, OWN_VOICES_MAX))) return null;
      narrationChoice.voice = voice.id;
      learned = true;
      watched = !!document.getElementById('speechProgress');
      return t('ownVoiceDone');
    } finally {
      if (made.from === 'file') { sessionBlobs.delete(key); mediaUrls.delete(key); }
    }
  });
  if (learned && watched) openNarrationModal(back);
  else if (wrong) openOwnVoiceModal(back, wrong);
}
