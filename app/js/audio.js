/********************************************************************
 * 3. WEB AUDIO API SYNTHESIZER + LIVE STEREO VU METER
 ********************************************************************/
let audioCtx = null;
let lastBeepBeat = -1;
let exportAudioDest = null; // set while exporting so the soundtrack is recorded too
const uploadedAudioBuffers = {};
const pendingAudioLoads = new Set();
const activeAudioSources = new Map();
const videoAudioNodes = new WeakMap();
const audioPeaks = {}; // media key -> loudness of each 50 ms, for the waveform on the timeline
let mixer = null;      // every sound goes through here: to the speakers, or into the file while exporting

function ensureAudioCtx() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      audioCtx = new AC();
      const input = audioCtx.createGain();
      const split = audioCtx.createChannelSplitter(2);
      const meters = [0, 1].map((ch) => {
        const an = audioCtx.createAnalyser();
        an.fftSize = 1024;
        split.connect(an, ch);
        return an;
      });
      // Up-mix mono sounds so both meters move.
      input.channelCount = 2;
      input.channelCountMode = 'explicit';
      input.connect(split);
      input.connect(audioCtx.destination);
      mixer = { input, meters, samples: new Float32Array(1024) };
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

/** Sends all sound to the export recording (a MediaStream destination), or back to the speakers with null. */
function routeAudioTo(dest) {
  if (!mixer) return;
  if (exportAudioDest) mixer.input.disconnect(exportAudioDest);
  else mixer.input.disconnect(audioCtx.destination);
  exportAudioDest = dest;
  mixer.input.connect(dest || audioCtx.destination);
}

function ensureVideoAudioNode(vid) {
  if (!vid || !mixer) return null;
  let node = videoAudioNodes.get(vid);
  if (!node) {
    try {
      const source = audioCtx.createMediaElementSource(vid);
      const gain = audioCtx.createGain();
      source.connect(gain);
      gain.connect(mixer.input);
      node = { source, gain, key: '' };
      videoAudioNodes.set(vid, node);
    } catch (e) {
      return null;
    }
  }
  return node;
}

function silenceVideo(v) {
  try { if (!v.paused) v.pause(); } catch (e) {}
  v.muted = true;
  const node = videoAudioNodes.get(v);
  if (node) node.gain.gain.value = 0;
}

function stopAllVideoAudio() {
  clipVideos.forEach((entry) => { if (entry.el) silenceVideo(entry.el); });
}

/** A clip that goes faster or slower than a browser can play aloud is silent, in the preview and in the exported video. */
const tooFastToHear = (item) => item.speed > 4 || item.speed < 0.25;

function clipVolume(item, fallback) {
  return item.muted || tooFastToHear(item) ? 0 : (item.volume !== undefined ? item.volume : fallback);
}

const DUCK_LEVEL = 0.25;  // how much of the music is left while someone speaks
const DUCK_RAMP_MS = 350;

/** How far the nearest speech is, in ms: a video that is heard, or a recorded voice. 0 inside one. */
function speechNear(p, a, timeMs) {
  let near = Infinity;
  const look = (item, durationMs) => {
    const d = timeMs < item.startMs ? item.startMs - timeMs : Math.max(0, timeMs - item.startMs - durationMs);
    if (d < near) near = d;
  };
  if (!state.trackMuted.video) {
    (p.clips || []).forEach((c) => {
      if (c.type === 'video' && !c.freezeFrame && !c.reversed && clipVolume(c, 1) > 0) look(c, c.durationMs);
    });
  }
  (p.audioTracks || []).forEach((v) => { if (v.voice && v !== a && clipVolume(v, 0.9) > 0) look(v, v.durationMs || 5000); });
  return near;
}

/**
 * How loud a sound of the audio lane is at a moment: its volume, its fades at both ends, and, if
 * asked for, lowered while someone speaks. Playback and export both ask here, so they sound the same.
 */
function audioGainAt(p, a, timeMs) {
  let gain = clipVolume(a, 0.9);
  const local = timeMs - a.startMs;
  const left = a.startMs + (a.durationMs || 5000) - timeMs;
  if (a.fadeInMs > 0 && local < a.fadeInMs) gain *= Math.max(0, local / a.fadeInMs);
  if (a.fadeOutMs > 0 && left < a.fadeOutMs) gain *= Math.max(0, left / a.fadeOutMs);
  if (a.duck) {
    const near = speechNear(p, a, timeMs);
    if (near < DUCK_RAMP_MS) gain *= DUCK_LEVEL + (1 - DUCK_LEVEL) * (near / DUCK_RAMP_MS);
  }
  return gain;
}

/** Plays the videos under the playhead at the right place, speed and volume, and pauses the others. */
function syncVideoAudio(p, timeMs) {
  if (!p || !p.clips) return;
  const active = new Set();
  const { prev } = mainTrackAt(p, timeMs); // still moving under the clip that comes in, but no longer heard
  p.clips.forEach((c) => {
    if (c.type !== 'video' || c.freezeFrame || c.reversed) return; // drawn by seeking, without sound
    if (c !== prev && (timeMs < c.startMs || timeMs >= c.startMs + c.durationMs)) return;
    const entry = videoEntry(c);
    if (!videoReady(entry)) return;
    const vid = entry.el;
    active.add(vid);
    const vol = c === prev || state.trackMuted.video || state.trackMuted.audio ? 0 : clipVolume(c, 1);
    ensureAudioCtx();
    const node = ensureVideoAudioNode(vid);
    if (node) {
      if (vol) routeVoice(node, voiceOf(p, c));
      node.gain.gain.value = vol;
      vid.muted = false;
    } else {
      vid.muted = vol === 0;
      vid.volume = Math.max(0, Math.min(1, vol));
    }
    const localMs = timeMs - c.startMs;
    const targetSec = clipSourceMs(c, localMs) / 1000;
    vid.playbackRate = Math.max(SPEEDS.min, Math.min(SPEEDS.max, c.speed || 1));
    const sourceEnded = localMs * (c.speed || 1) + (c.srcStartMs || 0) >= sourceLengthMs(c) - 20;
    if (sourceEnded) {
      if (!vid.paused) vid.pause();
    } else if (vid.paused) {
      if (Math.abs(vid.currentTime - targetSec) > 0.06) seekVideo(entry, targetSec);
      vid.play().catch(() => {});
    } else if (Math.abs(vid.currentTime - targetSec) > 0.3 && !vid.seeking) {
      seekVideo(entry, targetSec);
    }
  });
  clipVideos.forEach((entry) => { if (entry.el && !active.has(entry.el)) silenceVideo(entry.el); });
  prepareUpcomingVideos(p, timeMs);
}

function stopActiveAudioSources() {
  stopSoundPreview();
  activeAudioSources.forEach((entry) => {
    try { entry.src.stop(); } catch (e) {}
    try { entry.src.disconnect(); } catch (e) {}
  });
  activeAudioSources.clear();
  stopAllVideoAudio();
}

/** Stops playback and every sound with it. */
function pausePlayback() {
  state.playing = false;
  state.playUntilMs = null;
  state.skip = null;
  zoomTrial = null;
  stopActiveAudioSources();
}

function hydrateAudioBuffer(mediaKey) {
  if (!mediaKey || uploadedAudioBuffers[mediaKey] || pendingAudioLoads.has(mediaKey) || missingMedia.has(mediaKey)) return;
  pendingAudioLoads.add(mediaKey);
  mediaBlob(mediaKey).then(async (blob) => {
    if (!blob) throw new Error('missing');
    ensureAudioCtx();
    if (!audioCtx) return;
    uploadedAudioBuffers[mediaKey] = await audioCtx.decodeAudioData(await blob.arrayBuffer());
    if (state.view === 'editor') renderTimeline();
  }).catch(() => missingMedia.add(mediaKey)).finally(() => pendingAudioLoads.delete(mediaKey));
}

const QUIET_LEVEL = 0.01; // -40 dB

/** The part of a sound between its quiet ends, found in steps of 100 ms, or null if there is nothing to cut off. */
function loudPart(a) {
  const buf = soundBuffer(a);
  if (!buf) return null;
  const from = a.srcStartMs || 0;
  const lengthMs = Math.min(a.durationMs, buf.duration * 1000 - from);
  const sampleAt = (ms) => Math.min(buf.length, Math.round((from + ms) / 1000 * buf.sampleRate));
  const channels = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
  const last = Math.ceil(lengthMs / 100) - 1;
  const loud = (step) => channels.some((data) => {
    for (let i = sampleAt(step * 100), end = sampleAt((step + 1) * 100); i < end; i++) if (Math.abs(data[i]) > QUIET_LEVEL) return true;
    return false;
  });
  let first = 0;
  while (first <= last && !loud(first)) first++;
  if (first > last) return null;
  let end = last;
  while (!loud(end)) end--;
  const fromMs = first * 100;
  const toMs = Math.min((end + 1) * 100, Math.round(lengthMs));
  return (first === 0 && end === last) || toMs - fromMs < 100 ? null : { fromMs, toMs };
}

/** Loudest sample of every 50 ms of an imported sound (0 to 1), or null until it is loaded. */
function peaksOf(mediaKey) {
  if (audioPeaks[mediaKey]) return audioPeaks[mediaKey];
  const buf = uploadedAudioBuffers[mediaKey];
  if (!buf) {
    hydrateAudioBuffer(mediaKey);
    return null;
  }
  const data = buf.getChannelData(0);
  const step = Math.max(1, Math.round(buf.sampleRate / 20));
  const peaks = new Float32Array(Math.ceil(data.length / step));
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.abs(data[i]);
    const slot = Math.floor(i / step);
    if (v > peaks[slot]) peaks[slot] = v;
  }
  return (audioPeaks[mediaKey] = peaks);
}

// Built-in music: one note per beat.
const SYNTH_BEAT_MS = 480;
const SYNTH_NOTE_SEC = 0.32;
const synthWave = (a) => a.type === 'sfx' ? 'triangle' : 'sine';
const synthVolume = (gain) => 0.04 * gain;
function synthNote(a, beat) {
  const notes = a.mood === 'dramatic' ? [110, 146.8, 164.8, 130.8]
              : a.mood === 'calm' ? [261.6, 329.6, 392.0, 523.2]
              : [330, 392, 493.8, 587.3];
  return notes[beat % notes.length];
}

function playSynthTone(freq, durSec, type = 'sine', gainVal = 0.08) {
  try {
    ensureAudioCtx();
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(gainVal, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + durSec);
    osc.connect(gain);
    gain.connect(mixer.input);
    osc.start();
    osc.stop(audioCtx.currentTime + durSec);
  } catch (e) {}
}

/** Loudness of what is really playing, from -60 dB (empty) to 0 dB (full). */
function updateVuMeter(playing) {
  const levels = [0, 1].map((ch) => {
    if (!playing || !mixer) return 0;
    mixer.meters[ch].getFloatTimeDomainData(mixer.samples);
    let peak = 0;
    for (const s of mixer.samples) peak = Math.max(peak, Math.abs(s));
    return Math.max(0, Math.min(1, 1 + 20 * Math.log10(Math.max(peak, 1e-6)) / 60));
  });
  ['vuBarL', 'vuBarR'].forEach((id, ch) => {
    const bar = document.getElementById(id);
    if (bar) bar.style.height = Math.round(levels[ch] * 100) + '%';
  });
}

function triggerPlaybackAudioTick(p, timeMs) {
  if (!p) {
    stopActiveAudioSources();
    return;
  }
  syncVideoAudio(p, timeMs);
  if (!p.audioTracks || state.trackMuted.audio) {
    activeAudioSources.forEach((entry) => {
      try { entry.src.stop(); } catch (e) {}
      try { entry.src.disconnect(); } catch (e) {}
    });
    activeAudioSources.clear();
    return;
  }
  // Files, built-in tracks and effects: one buffer each, played from where the playhead is
  const hush = voiceRecording && voiceRecording.hush;
  p.audioTracks.forEach(a => {
    if (!soundKeyOf(a)) return;
    const end = a.startMs + (a.durationMs || 5000);
    const inRange = !a.muted && !(hush && hush.has(a.id)) && timeMs >= a.startMs && timeMs < end;
    const active = activeAudioSources.get(a.id);
    if (!inRange) {
      if (active) {
        try { active.src.stop(); } catch (e) {}
        activeAudioSources.delete(a.id);
      }
      return;
    }
    if (!active) {
      const buf = soundBuffer(a);
      if (!buf) return;
      try {
        ensureAudioCtx();
        if (!audioCtx) return;
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        src.loop = true; // a sound shorter than its place on the timeline repeats, as it does in the export
        const gain = audioCtx.createGain();
        gain.gain.value = audioGainAt(p, a, timeMs);
        src.connect(gain);
        gain.connect(mixer.input);
        const link = { source: src, gain, key: '' };
        routeVoice(link, voiceOf(p, a));
        const offsetSec = Math.max(0, ((a.srcStartMs || 0) + timeMs - a.startMs) / 1000);
        const remSec = Math.max(0.05, (end - timeMs) / 1000);
        src.start(0, offsetSec % Math.max(0.1, buf.duration), remSec);
        src.onended = () => { if (activeAudioSources.get(a.id)?.src === src) activeAudioSources.delete(a.id); };
        activeAudioSources.set(a.id, { src, gain, link });
      } catch (e) {}
    } else if (active.gain) {
      routeVoice(active.link, voiceOf(p, a));
      active.gain.gain.value = audioGainAt(p, a, timeMs);
    }
  });

  const beatIndex = Math.floor(timeMs / SYNTH_BEAT_MS);
  if (beatIndex === lastBeepBeat) return;
  lastBeepBeat = beatIndex;
  p.audioTracks.forEach(a => {
    if (a.muted || soundKeyOf(a)) return; // only the simple tones of older projects are played note by note
    const end = a.startMs + (a.durationMs || 5000);
    if (timeMs >= a.startMs && timeMs <= end) {
      playSynthTone(synthNote(a, beatIndex), SYNTH_NOTE_SEC, synthWave(a), synthVolume(audioGainAt(p, a, timeMs)));
    }
  });
}

/********************************************************************
 * BEATS: finds where the music hits, so cuts can land on it
 ********************************************************************/
/** Moments (ms) in a sound where it suddenly gets louder, at most a few a second. */
function detectBeats(buffer) {
  const data = buffer.getChannelData(0);
  const hop = Math.round(buffer.sampleRate * 0.0116); // about 86 steps a second
  const steps = Math.floor(data.length / hop);
  const energy = new Float32Array(steps);
  for (let i = 0; i < steps; i++) {
    let sum = 0;
    for (let j = i * hop, end = j + hop; j < end; j += 2) sum += data[j] * data[j];
    energy[i] = Math.sqrt(sum / (hop / 2));
  }
  // How much louder each step is than the one before it.
  const rise = new Float32Array(steps);
  for (let i = 1; i < steps; i++) rise[i] = Math.max(0, energy[i] - energy[i - 1]);
  const around = 43; // half a second each way
  const gap = Math.round(0.26 * buffer.sampleRate / hop);
  const beats = [];
  let lastStep = -gap;
  let windowSum = 0;
  for (let i = 0; i < Math.min(steps, around); i++) windowSum += rise[i];
  for (let i = 0; i < steps; i++) {
    if (i + around < steps) windowSum += rise[i + around];
    if (i - around - 1 >= 0) windowSum -= rise[i - around - 1];
    const count = Math.min(steps - 1, i + around) - Math.max(0, i - around) + 1;
    const usual = windowSum / count;
    const isPeak = rise[i] > usual * 2.2 + 0.004 && rise[i] >= rise[i - 1] && rise[i] >= (rise[i + 1] || 0);
    if (isPeak && i - lastStep >= gap) {
      beats.push(Math.round(i * hop / buffer.sampleRate * 1000));
      lastStep = i;
    }
  }
  return beats;
}

/**
 * The steady beat of music, also where nothing hits on it: { bpm, beats: [ms] }, or null if it has none, like speech.
 * First how far apart the beats are, from how the hits repeat; then the row of moments that is both even and on the hits.
 */
function steadyBeat(buffer) {
  const data = buffer.getChannelData(0);
  const hop = Math.round(buffer.sampleRate * 0.01);
  const steps = Math.floor(data.length / hop);
  if (steps < 300) return null;
  const level = new Float32Array(steps);
  for (let i = 0; i < steps; i++) {
    let sum = 0;
    for (let j = i * hop; j < (i + 1) * hop; j++) sum += data[j] * data[j];
    level[i] = Math.log1p(1000 * Math.sqrt(sum / hop));
  }
  const hits = new Float32Array(steps);
  for (let i = 1; i < steps; i++) hits[i] = Math.max(0, level[i] - level[i - 1]);
  // Only what stands out from the second around it
  let sum = 0;
  const mean = new Float32Array(steps);
  for (let i = -50; i < steps; i++) { if (i + 50 < steps) sum += hits[i + 50]; if (i - 51 >= 0) sum -= hits[i - 51]; if (i >= 0) mean[i] = sum / 101; }
  for (let i = 0; i < steps; i++) hits[i] = Math.max(0, hits[i] - mean[i]);
  const power = hits.reduce((s, x) => s + x * x, 0);
  if (!power) return null;
  const alike = (lag) => { let s = 0; for (let i = lag; i < steps; i++) s += hits[i] * (hits[i - lag] + 0.5 * ((hits[i - lag - 1] || 0) + (hits[i - lag + 1] || 0))); return s / power; };
  // Four beats are a bar, and music repeats in bars: that tells the beat from other steady rhythms in it.
  const nearest = (lag) => Math.max(...[-4, -3, -2, -1, 0, 1, 2, 3, 4].map(x => alike(lag + x)));
  let best = { score: 0 };
  for (let lag = 33; lag <= 100; lag++) { // 60 to 180 beats a minute, rather near 120
    const score = (alike(lag) + 0.5 * alike(lag * 2) + 0.75 * nearest(lag * 4) + 0.5 * nearest(lag * 8)) * Math.exp(-0.5 * (Math.log2(lag / 50) / 0.9) ** 2);
    if (score > best.score) best = { score, lag };
  }
  if (best.score < 0.25) return null;
  // The exact length of a beat, from hits that are many beats apart.
  let { lag } = best;
  for (const many of [4, 8, 16, 32]) {
    if (lag * many > steps / 2) break;
    const around = Math.round(lag * many);
    let top = { s: -1, at: around };
    for (let at = around - Math.ceil(many / 8) - 1; at <= around + Math.ceil(many / 8) + 1; at++) { const s = alike(at); if (s > top.s) top = { s, at }; }
    lag = top.at / many;
  }
  const value = new Float32Array(steps);
  const from = new Int32Array(steps).fill(-1);
  for (let i = 0; i < steps; i++) {
    let top = 0;
    for (let j = Math.max(0, i - Math.round(lag * 1.3)); j <= i - Math.round(lag * 0.7); j++) {
      const s = value[j] - 60 * Math.log((i - j) / lag) ** 2;
      if (s > top) { top = s; from[i] = j; }
    }
    value[i] = top + hits[i];
  }
  let at = steps - 1;
  for (let i = Math.max(0, steps - Math.round(lag * 1.5)); i < steps; i++) if (value[i] > value[at]) at = i;
  const beats = [];
  while (at >= 0) { beats.push(Math.round(at * hop / buffer.sampleRate * 1000)); at = from[at]; }
  return { bpm: Math.round(60000 / (lag * hop / buffer.sampleRate * 1000) * 10) / 10, beats: beats.reverse() };
}

const knownBeats = new WeakMap(); // the sound -> its beats: finding them in a long song takes a moment

/** The beats of a sound on the audio lane, as moments of the project. Null while its file is still loading. */
function beatsOfTrack(a) {
  const end = a.startMs + (a.durationMs || 5000);
  if (a.type !== 'file') {
    // Built-in music has a beat that is known: mark every second one.
    const every = (a.genre ? musicBeatMs(a.genre) : SYNTH_BEAT_MS) * 2;
    const out = [];
    for (let ms = a.startMs; ms < end - 1; ms += every) out.push(Math.round(ms));
    return a.type === 'music' ? out : [a.startMs];
  }
  const buffer = soundBuffer(a);
  if (!buffer) return null;
  const from = a.srcStartMs || 0;
  if (!knownBeats.has(buffer)) { const steady = steadyBeat(buffer); knownBeats.set(buffer, steady ? steady.beats : detectBeats(buffer)); }
  return knownBeats.get(buffer).map(ms => ms - from + a.startMs).filter(ms => ms >= a.startMs && ms < end);
}

/** Adds markers on beats, where there are none yet. Returns how many were added. */
function markBeats(p, beats) {
  const markers = (p.markers || []).slice();
  let added = 0;
  beats.forEach((ms) => {
    if (markers.some(m => Math.abs(m - ms) < 60)) return;
    markers.push(ms);
    added++;
  });
  p.markers = markers.sort((x, y) => x - y).slice(0, 600);
  return added;
}

/********************************************************************
 * VOICE-OVER: records the microphone, with the project playing or from the teleprompter
 ********************************************************************/
let voiceRecording = null; // { recorder, stream, startMs, cancelled, reading, hush, level(), finished }

function canRecordVoice() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof MediaRecorder !== 'undefined');
}

async function askMicrophone() {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    showToast(t('micDenied'));
    return null;
  }
}

/** The button: records at the playhead while the project plays. */
async function recordAtPlayhead() {
  if (voiceRecording || !canRecordVoice()) return;
  const stream = await askMicrophone();
  if (stream && !voiceRecording) startVoiceOver({ stream });
  else if (stream) stream.getTracks().forEach(tr => tr.stop());
}

/**
 * Records a take. along: the project plays with it, so the words land where they belong. reading: it is the teleprompter, which
 * goes on after the end of the video. ofTake: another take of that place, which is not heard meanwhile.
 * Returns the recording; `finished` resolves with the id of the take that was kept.
 */
function startVoiceOver({ stream, ofTake = null, along = true, reading = false }) {
  const p = activeProject();
  const recorder = new MediaRecorder(stream);
  const chunks = [];
  const old = ofTake && takesOf(p).find(x => x.id === ofTake);
  const rec = { recorder, stream, startMs: Math.round(state.timeMs), projectId: p.id, reading, hush: new Set(old ? soundsOfSlot(p, old.slot).map(a => a.id) : []) };
  if (!old && rec.startMs >= videoDurationMs(p) - 200) rec.startMs = state.timeMs = 0;
  recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.finished = new Promise((done) => {
    recorder.onstop = async () => {
      stream.getTracks().forEach(tr => tr.stop());
      voiceRecording = null;
      renderShelf();
      const type = (recorder.mimeType || 'audio/webm').replace(/^video\//, 'audio/');
      const file = new File(chunks, `${t('voiceOver')}.${type.includes('mp4') ? 'm4a' : 'webm'}`, { type });
      done(rec.cancelled || !file.size ? null : await keepTake(file, rec, old));
    };
  });
  ensureAudioCtx();
  const ear = audioCtx && reading ? audioCtx.createAnalyser() : null;
  if (ear) audioCtx.createMediaStreamSource(stream).connect(ear);
  const wave = ear && new Float32Array(ear.fftSize);
  rec.level = () => {
    if (!ear) return 0;
    ear.getFloatTimeDomainData(wave);
    return Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length);
  };
  voiceRecording = rec;
  recorder.start(250);
  if (along) {
    state.playing = true;
    state.lastFrameTs = performance.now();
  }
  refreshEditorUI();
  renderShelf();
  return rec;
}

/** Puts a recording in the project it was made for. Returns the id of the take. */
async function keepTake(file, rec, old) {
  let kept;
  try {
    kept = await keepFile(file, 'audio', { name: t('voiceOver'), voice: true });
  } catch (e) {
    showToast(t('mediaLoadFailed') + ': ' + t('voiceOver'));
    return null;
  }
  while (exportInProgress) await new Promise(r => setTimeout(r, 200)); // it reads the project: add it when it is done
  const { mediaKey } = kept.args;
  const still = state.projects.some(x => x.id === rec.projectId);
  const done = still && editTogether([{ operation: 'addTake', args: { mediaKey, startMs: rec.startMs, ...(old ? { ofTake: old.id } : {}) } }], { projectId: rec.projectId });
  if (!done) { deleteUnusedMediaKey(mediaKey); return null; }
  return takesOf(state.projects.find(x => x.id === rec.projectId)).find(x => x.mediaKey === mediaKey).id;
}

function stopVoiceOver() {
  if (!voiceRecording) return;
  pausePlayback();
  if (voiceRecording.recorder.state !== 'inactive') voiceRecording.recorder.stop();
  refreshEditorUI();
}
