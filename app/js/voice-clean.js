/********************************************************************
 * CLEAN VOICE: settings of a recording, like its transcript, so that every piece it is cut into sounds the same.
 *
 * p.voices[mediaKey] = { noise, hum, level, target, gainDb, speechDb, profile }. The file itself never changes:
 * the sound is cleaned while it plays and while it is exported (see voice-dsp.js), and turning it off brings back
 * the recording as it was.
 ********************************************************************/
const VOICE_TARGETS = { web: -14, podcast: -16, broadcast: -23 }; // in LUFS
const VOICE_LISTEN_MS = 30000;        // a long recording is measured in parts this long,
const VOICE_LISTEN_MAX_MS = 6 * 60e3; // spread over all of it, and no more than this together
let voiceTrial = null;                // { mediaKey, settings }: what the dialog lets someone hear. settings null is the recording as it is

const voiceFields = {
  noise: (v) => Number.isFinite(v) && v >= 0 && v <= 1, hum: (v) => [0, 50, 60].includes(v), level: (v) => typeof v === 'boolean',
  target: (v) => Number.isFinite(v) && v >= -40 && v <= -8, gainDb: (v) => Number.isFinite(v) && Math.abs(v) <= 40, speechDb: (v) => Number.isFinite(v) && v <= 0 && v >= -100,
  profile: (v) => Array.isArray(v) && v.length === VOICE_BANDS && v.every(x => Number.isFinite(x) && x <= 0 && x >= -200)
};

/** Makes saved settings safe to use, like normalizeProject() does with the rest. */
function cleanVoices(raw) {
  return Object.fromEntries(Object.entries(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {})
    .filter(([mediaKey, v]) => /^[\w-]{1,64}$/.test(mediaKey) && v && Object.keys(voiceFields).every(k => voiceFields[k](v[k])))
    .map(([mediaKey, v]) => [mediaKey, Object.fromEntries(Object.keys(voiceFields).map(k => [k, v[k]]))]));
}

/** How a recording is cleaned now, or null. */
function voiceOf(p, item) {
  const mediaKey = mediaKeyOf(item);
  if (voiceTrial && voiceTrial.mediaKey === mediaKey && !exportInProgress) return voiceTrial.settings;
  return (p.voices || {})[mediaKey] || null;
}

/** Listens to parts of a recording and says how to clean it. Returns the settings, with what was measured: { settings, before, after }. */
async function measureVoice(p, mediaKey, { noise = 0.6, level = true, target = VOICE_TARGETS.podcast, signal, onProgress = () => {} } = {}) {
  const recording = heardRecordings(p).find(r => r.mediaKey === mediaKey);
  if (!recording) throw new SpeechError('mediaMissing');
  const all = recording.spans.flatMap(([from, to]) => Array.from({ length: Math.ceil((to - from) / VOICE_LISTEN_MS) }, (_, i) => [from + i * VOICE_LISTEN_MS, Math.min(to, from + (i + 1) * VOICE_LISTEN_MS)]));
  const most = VOICE_LISTEN_MAX_MS / VOICE_LISTEN_MS;
  const parts = all.length <= most ? all : Array.from({ length: most }, (_, i) => all[Math.floor((i + 0.5) * all.length / most)]);
  const stop = () => { if (signal && signal.aborted) throw stopped(); };
  const heard = [];
  let survey = null;
  for (const [from, to] of parts) {
    for await (const part of soundParts(mediaKey, from, to)) {
      stop();
      survey = survey || new VoiceSurvey(part.rate);
      survey.add(part.left, part.right);
      heard.push(part);
      onProgress(heard.length / (parts.length * 3) * 0.4);
      await breathe();
    }
  }
  if (!survey) throw new SpeechError('speechNoSound');
  const facts = survey.facts;
  const settings = { noise, hum: facts.hum, level, target, gainDb: 0, speechDb: Math.round(Math.max(-100, Math.min(0, facts.speechDb)) * 10) / 10, profile: facts.profile.map(x => Math.max(-200, Math.min(0, x))) };
  const before = new VoiceLoudness(survey.rate);
  const after = new VoiceLoudness(survey.rate);
  const quiet = new VoiceSurvey(survey.rate);
  const cleaner = new VoiceCleaner(survey.rate, settings);
  for (let i = 0; i < heard.length; i++) {
    stop();
    const { left, right } = heard[i];
    before.add(left, right);
    cleaner.process(left, right); // in place: the part isn't needed any more
    after.add(left, right);
    quiet.add(left, right);
    onProgress(0.4 + (i + 1) / heard.length * 0.6);
    await breathe();
  }
  settings.gainDb = Math.round(Math.max(-40, Math.min(40, target - after.value)) * 10) / 10;
  const left = quiet.facts;
  const round = (x) => Math.round(x * 10) / 10;
  return {
    settings,
    before: { loudness: round(before.value), noise: round(facts.noiseDb - facts.speechDb) }, // the noise is counted from the voice down
    after: { loudness: round(after.value + settings.gainDb), noise: round(Math.max(-90, left.noiseDb - left.speechDb)) }
  };
}

/********************************************************************
 * PLAYING
 ********************************************************************/
let voiceWorklet = null; // null, 'loading', 'ready' or 'missing'

function loadVoiceWorklet() {
  if (voiceWorklet || !audioCtx) return;
  if (!audioCtx.audioWorklet) { voiceWorklet = 'missing'; return; } // a page that is not served safely
  voiceWorklet = 'loading';
  audioCtx.audioWorklet.addModule('js/voice-dsp.js').then(() => { voiceWorklet = 'ready'; }, (e) => { voiceWorklet = 'missing'; console.warn('NovaCut: a cleaned voice can only be heard in the export here', e); });
}

/** Puts the cleaning between a source and its volume, or takes it out. `link` remembers what stands there. Called for every frame. */
function routeVoice(link, settings) {
  const key = settings ? JSON.stringify(settings) : '';
  if (link.key === key) return;
  if (key) {
    loadVoiceWorklet();
    if (voiceWorklet !== 'ready') return; // heard as it is until then
  }
  link.source.disconnect();
  if (link.cleaner) link.cleaner.disconnect();
  link.cleaner = key ? new AudioWorkletNode(audioCtx, 'voice-cleaner', { outputChannelCount: [2], processorOptions: settings }) : null;
  link.key = key;
  link.source.connect(link.cleaner || link.gain);
  if (link.cleaner) link.cleaner.connect(link.gain);
}

/********************************************************************
 * EXPORTING
 ********************************************************************/
/** A sound that is read piece by piece (see openSound), cleaned. */
function cleanedSound(sound, settings) {
  const cleaner = new VoiceCleaner(sound.rate, settings);
  let ahead = cleaner.delay; // the first samples that come out are from before the beginning
  return {
    rate: sound.rate,
    async read(n) {
      if (ahead) { const lost = await sound.read(ahead); cleaner.process(...lost); ahead = 0; }
      const out = await sound.read(n);
      cleaner.process(...out);
      return out;
    },
    close: () => sound.close()
  };
}

/** A sound that is in memory, read piece by piece from a moment on. It begins again at its end, as it does in playback. */
function bufferSound(buffer, fromSec) {
  const channels = [0, 1].map(ch => buffer.getChannelData(Math.min(ch, buffer.numberOfChannels - 1)));
  let pos = Math.round(fromSec * buffer.sampleRate);
  return {
    rate: buffer.sampleRate,
    async read(n) {
      const out = [new Float32Array(n), new Float32Array(n)];
      for (let i = 0; i < n; i++, pos++) { const at = pos % buffer.length; out[0][i] = channels[0][at]; out[1][i] = channels[1][at]; }
      return out;
    },
    close: async () => {}
  };
}

/********************************************************************
 * THE DIALOG
 ********************************************************************/
const voiceChoice = { noise: 0.6, level: true, target: VOICE_TARGETS.web };

function openVoiceModal(wanted) {
  pausePlayback();
  const p = activeProject();
  const all = heardRecordings(p);
  const talks = all.some(r => r.voice) ? all.filter(r => r.voice) : all;
  let mediaKey = typeof wanted === 'string' && all.some(r => r.mediaKey === wanted) ? wanted : talks.length ? talks[0].mediaKey : null;
  let found = null;
  let stop = null;
  let hearing = null; // 'before' or 'after'
  const first = () => heardItems(p).find(item => mediaKeyOf(item) === mediaKey);
  openModal(t('voiceTitle'), (body) => {
    modalClosed = () => { if (stop) stop.abort(); voiceTrial = null; pausePlayback(); refreshEditorUI(); };
    const now = () => (p.voices || {})[mediaKey] || null;
    const play = (which) => {
      hearing = which;
      voiceTrial = { mediaKey, settings: which === 'after' ? found.settings : null };
      if (!state.playing) {
        const item = first();
        if (state.timeMs < item.startMs || state.timeMs > item.startMs + item.durationMs - 1000) state.timeMs = item.startMs;
        playWithout([], state.timeMs);
      }
      draw();
    };
    const measure = async () => {
      if (stop) stop.abort();
      stop = new AbortController();
      const { signal } = stop;
      pausePlayback();
      found = null;
      draw();
      const line = body.querySelector('#voiceMeasuring');
      try {
        const result = await measureVoice(p, mediaKey, { ...voiceChoice, signal, onProgress: (done) => { if (line) line.textContent = `${t('voiceMeasuring')} ${Math.floor(done * 100)}%`; } });
        if (signal.aborted) return;
        found = result;
        stop = null;
        draw();
      } catch (e) {
        if (e.name === 'AbortError') return;
        stop = null;
        draw();
        hint(body, t(e instanceof SpeechError ? e.key : 'speechCannotHear'), 'notice').setAttribute('role', 'alert');
      }
    };
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      hint(body, t('voiceIntro'));
      if (!mediaKey) { hint(body, t('speechNoSound'), 'notice'); return; }
      const changed = () => { pausePlayback(); hearing = null; voiceTrial = null; if (stop) stop.abort(); stop = null; found = null; draw(); };
      if (talks.length > 1) {
        const which = addSegmented(addGroup(body, t('speechWhich')), talks.map(r => [r.mediaKey, esc(r.name || '—')]), mediaKey, (key) => { mediaKey = key; changed(); });
        which.id = 'voiceWhich';
      }
      const slider = addSliderControl(body, t('voiceNoise'), 0, 100, 5, voiceChoice.noise * 100, 60, '%', (v) => { voiceChoice.noise = v / 100; if (found || stop) { slider.querySelector('input').addEventListener('change', changed, { once: true }); } });
      const level = makeSwitch('audio-lines', t('voiceLevel'), voiceChoice.level, () => { voiceChoice.level = !voiceChoice.level; changed(); });
      level.id = 'btnVoiceLevel';
      body.appendChild(level);
      const loud = addSegmented(addGroup(body, t('voiceTarget')), Object.entries(VOICE_TARGETS).map(([id, lufs]) => [String(lufs), `${t('voiceTarget_' + id)} <bdi dir="ltr" class="mono">${lufs}</bdi>`]), String(voiceChoice.target), (v) => { voiceChoice.target = Number(v); changed(); });
      loud.id = 'voiceTarget';
      if (stop) {
        const line = hint(body, t('voiceMeasuring'));
        line.id = 'voiceMeasuring';
        line.setAttribute('role', 'status');
      } else if (!found) {
        const go = makeButton('btn primary block large', `${icon('activity')}<span>${t('voiceMeasure')}</span>`, measure);
        go.id = 'btnVoiceMeasure';
        body.appendChild(go);
      } else {
        const table = document.createElement('table');
        table.className = 'voice-table';
        const db = (x, unit) => `<bdi dir="ltr" class="mono">${x.toFixed(1)} ${unit}</bdi>`;
        table.innerHTML = `<thead><tr><td></td><th scope="col">${t('voiceBefore')}</th><th scope="col">${t('voiceAfter')}</th></tr></thead><tbody>
          <tr><th scope="row">${t('voiceLoudness')}</th><td>${db(found.before.loudness, 'LUFS')}</td><td>${db(found.after.loudness, 'LUFS')}</td></tr>
          <tr><th scope="row">${t('voiceNoiseUnder')}</th><td>${db(found.before.noise, 'dB')}</td><td>${db(found.after.noise, 'dB')}</td></tr></tbody>`;
        body.appendChild(table);
        if (found.settings.hum) hint(body, t('voiceHum').replace('{hz}', found.settings.hum));
        const compare = addSegmented(addGroup(body, t('voiceCompare')), [['before', `${icon('play')}${t('voiceBefore')}`], ['after', `${icon('play')}${t('voiceAfter')}`]], hearing, play);
        compare.id = 'voiceCompare';
        if (voiceWorklet === 'missing') hint(body, t('voiceNoPreview'), 'notice');
        const use = makeButton('btn primary block large', t('voiceUse'), () => {
          const done = edit('cleanVoice', { mediaKey, ...found.settings }, { source: 'automatic' });
          if (!done) return;
          closeModal();
          showToast(t('voiceDone'));
        });
        use.id = 'btnVoiceUse';
        body.appendChild(use);
      }
      if (now()) {
        const back = makeButton('btn block', `${icon('rotate-ccw')}${t('voiceOff')}`, () => {
          if (!edit('stopCleaningVoice', { mediaKey })) return;
          closeModal();
          showToast(t('voiceOffDone'));
        });
        back.id = 'btnVoiceOff';
        body.appendChild(back);
      }
    });
    draw();
  });
}
