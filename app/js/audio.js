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
      node = { source, gain };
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

function clipVolume(item, fallback) {
  return item.muted ? 0 : (item.volume !== undefined ? item.volume : fallback);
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
      node.gain.gain.value = vol;
      vid.muted = false;
    } else {
      vid.muted = vol === 0;
      vid.volume = Math.max(0, Math.min(1, vol));
    }
    const localMs = timeMs - c.startMs;
    const targetSec = clipSourceMs(c, localMs) / 1000;
    vid.playbackRate = Math.max(0.25, Math.min(4, c.speed || 1));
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
const synthVolume = (a) => 0.04 * (a.volume || 1);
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
  // Handle real imported audio files (continuous AudioBufferSourceNode)
  p.audioTracks.forEach(a => {
    if (a.type !== 'file' || !a.mediaKey) return;
    const end = a.startMs + (a.durationMs || 5000);
    const inRange = !a.muted && timeMs >= a.startMs && timeMs < end;
    const active = activeAudioSources.get(a.id);
    if (!inRange) {
      if (active) {
        try { active.src.stop(); } catch (e) {}
        activeAudioSources.delete(a.id);
      }
      return;
    }
    if (!active) {
      const buf = uploadedAudioBuffers[a.mediaKey];
      if (!buf) {
        hydrateAudioBuffer(a.mediaKey);
        return;
      }
      try {
        ensureAudioCtx();
        if (!audioCtx) return;
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        const gain = audioCtx.createGain();
        gain.gain.value = a.volume !== undefined ? a.volume : 0.9;
        src.connect(gain);
        gain.connect(mixer.input);
        const offsetSec = Math.max(0, ((a.srcStartMs || 0) + timeMs - a.startMs) / 1000);
        const remSec = Math.max(0.05, (end - timeMs) / 1000);
        src.start(0, offsetSec % Math.max(0.1, buf.duration), remSec);
        src.onended = () => { if (activeAudioSources.get(a.id)?.src === src) activeAudioSources.delete(a.id); };
        activeAudioSources.set(a.id, { src, gain });
      } catch (e) {}
    } else if (active.gain) {
      active.gain.gain.value = a.volume !== undefined ? a.volume : 0.9;
    }
  });

  const beatIndex = Math.floor(timeMs / SYNTH_BEAT_MS);
  if (beatIndex === lastBeepBeat) return;
  lastBeepBeat = beatIndex;
  p.audioTracks.forEach(a => {
    if (a.muted || a.type === 'file') return;
    const end = a.startMs + (a.durationMs || 5000);
    if (timeMs >= a.startMs && timeMs <= end) {
      playSynthTone(synthNote(a, beatIndex), SYNTH_NOTE_SEC, synthWave(a), synthVolume(a));
    }
  });
}
