/********************************************************************
 * FAST EXPORT: makes the video frame by frame, as fast as the computer can, instead of playing the
 * project once into a recorder. Needs WebCodecs; export.js falls back to the recorder without it.
 ********************************************************************/
const EXPORT_FPS = 30;
let exportFps = EXPORT_FPS; // 30, or 60 when asked for
const EXPORT_SAMPLE_RATE = 48000;
const SOUND_PART_MS = 24000; // the soundtrack is mixed in parts; a multiple of the 480 ms beat, so no note is cut
const REVERSED_BATCH = 16;
const CUT_FADE_MS = 6;

const loadVendor = (name) => new Promise((resolve, reject) => {
  const s = document.createElement('script');
  s.src = `vendor/${name}.js`;
  s.onload = resolve;
  s.onerror = () => { s.remove(); reject(new Error(`${name} not loaded`)); };
  document.head.appendChild(s);
});

let mediaEngine = null;
function loadMediaEngine() {
  mediaEngine = mediaEngine || loadVendor('media-engine').then(() => MediaEngine, (e) => { mediaEngine = null; throw e; });
  return mediaEngine;
}

const AAC = { numberOfChannels: 2, sampleRate: EXPORT_SAMPLE_RATE, bitrate: 192000 };
let aacReady = null;
/** Every network takes AAC in an MP4, and some not anything else. A browser that can't make it gets an encoder of ours. */
function loadAac(ME) {
  aacReady = aacReady || (async () => {
    if (await ME.canEncodeAudio('aac', AAC)) return;
    await loadVendor('aac-encoder');
    AacEncoder.registerAacEncoder();
  })().catch((e) => { aacReady = null; throw e; });
  return aacReady;
}

/** Whether this browser can make an MP4 that plays everywhere: H.264, and AAC. */
async function canMakeMp4() {
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined' || typeof AudioEncoder === 'undefined') return false;
  try { return await (await loadMediaEngine()).canEncodeVideo('avc', { width: 1280, height: 720, bitrate: 6e6, frameRate: 30 }); } catch (e) { return false; }
}

/** Lets clicks and painting through. Timers would do too, but they are slowed down in hidden tabs. */
function breathe() {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
    ch.port2.postMessage(0);
  });
}

async function openTrack(input, kind) {
  const track = await (kind === 'video' ? input.getPrimaryVideoTrack() : input.getPrimaryAudioTrack());
  if (track && !await track.canDecode()) throw new Error(`cannot decode the ${kind} of a clip`);
  return track;
}

/** The pictures of a clip at the given source times (ms), one after the other. */
async function* clipPictures(ME, input, c, times, outW, outH) {
  const track = await openTrack(input, 'video');
  if (!track) throw new Error('no picture in a video clip');
  const w = await track.getDisplayWidth();
  const h = await track.getDisplayHeight();
  const first = await track.getFirstTimestamp();
  const needed = Math.max(outW / w, outH / h) * Math.max(1, c.scale || 1);
  const size = needed < 1 ? { width: Math.ceil(w * needed), height: Math.ceil(h * needed), fit: 'fill' } : {};
  const seconds = times.map(ms => Math.max(first, ms / 1000));
  if (!c.reversed) {
    yield* new ME.CanvasSink(track, { ...size, poolSize: 2 }).canvasesAtTimestamps(seconds);
    return;
  }
  // Videos only decode forwards: decode a few pictures at a time and hand them out last to first.
  const sink = new ME.CanvasSink(track, { ...size, poolSize: REVERSED_BATCH });
  for (let i = 0; i < seconds.length; i += REVERSED_BATCH) {
    const batch = [];
    for await (const pic of sink.canvasesAtTimestamps(seconds.slice(i, i + REVERSED_BATCH).reverse())) batch.push(pic);
    yield* batch.reverse();
  }
}

/** The sound of a video from a moment on. read(n) gives the next n samples of both channels, then silence. */
async function openSound(ME, track, fromSec, toSec) {
  const rate = await track.getSampleRate();
  const parts = new ME.AudioBufferSink(track).buffers(fromSec, toSec);
  const end = Math.round((toSec - fromSec) * rate);
  let part = null;   // { data: [left, right], at: position of its first sample }
  let expected = null;
  let pos = 0;
  let finished = false;
  const nextPart = async () => {
    const { value, done } = await parts.next();
    if (done) { finished = true; part = null; return; }
    let at = Math.round((value.timestamp - fromSec) * rate);
    // File times are rounded: following them to the letter would click between any two parts.
    if (expected !== null && Math.abs(at - expected) < rate * 0.02) at = expected;
    const b = value.buffer;
    const left = b.getChannelData(0);
    part = { data: [left, b.numberOfChannels > 1 ? b.getChannelData(1) : left], at };
    expected = at + b.length;
  };
  return {
    rate,
    async read(n) {
      const out = [new Float32Array(n), new Float32Array(n)];
      const stop = Math.min(pos + n, end);
      while (!finished) {
        if (!part || part.at + part.data[0].length <= pos) { await nextPart(); continue; }
        if (part.at >= stop) break;
        const from = Math.max(pos, part.at);
        const to = Math.min(stop, part.at + part.data[0].length);
        out.forEach((ch, i) => ch.set(part.data[i].subarray(from - part.at, to - part.at), from - pos));
        if (to >= stop) break;
        part = null;
      }
      pos += n;
      return out;
    },
    close: () => parts.return()
  };
}

/** Plays a sound faster or slower without changing its pitch, as the preview does (WSOLA). */
function changeSpeed(sound, speed) {
  const hop = Math.round(sound.rate * 0.02);
  const search = Math.round(sound.rate * 0.01);
  const fade = Float32Array.from({ length: hop }, (_, i) => 0.5 - 0.5 * Math.cos(Math.PI * (i + 0.5) / hop));
  let input = [new Float32Array(0), new Float32Array(0)];
  let base = 0;       // position of input[0]
  let last = null;    // where the previous slice started
  let slice = 0;
  let ready = [new Float32Array(0), new Float32Array(0)];

  const have = async (from, to) => {
    const missing = to - base - input[0].length;
    if (missing <= 0) return;
    const more = await sound.read(Math.max(missing, sound.rate));
    const cut = Math.max(0, Math.min(input[0].length, from - base));
    input = input.map((old, i) => {
      const joined = new Float32Array(old.length - cut + more[i].length);
      joined.set(old.subarray(cut));
      joined.set(more[i], old.length - cut);
      return joined;
    });
    base += cut;
  };
  /** The place near `want` that continues the sound before it most smoothly. */
  const bestMatch = (want) => {
    const follow = last + hop - base;
    let best = want;
    let bestScore = -Infinity;
    for (let at = Math.max(0, want - search); at <= want + search; at += 2) {
      let sum = 0;
      let energy = 1e-6;
      for (let i = 0; i < hop; i += 4) {
        const s = input[0][at - base + i] + input[1][at - base + i];
        sum += s * (input[0][follow + i] + input[1][follow + i]);
        energy += s * s;
      }
      const score = sum / Math.sqrt(energy);
      if (score > bestScore) { bestScore = score; best = at; }
    }
    return best;
  };
  const nextSlice = async () => {
    const want = Math.round(slice * hop * speed);
    const keep = Math.max(0, Math.min(want - search, last === null ? 0 : last + hop));
    await have(keep, Math.max(want + search, last === null ? 0 : last + hop) + 2 * hop);
    const at = last === null ? 0 : bestMatch(want);
    const out = input.map((ch) => {
      const part = new Float32Array(hop);
      for (let i = 0; i < hop; i++) {
        const fresh = ch[at - base + i];
        part[i] = last === null ? fresh : ch[last + hop - base + i] * (1 - fade[i]) + fresh * fade[i];
      }
      return part;
    });
    last = at;
    slice++;
    return out;
  };
  return {
    rate: sound.rate,
    async read(n) {
      const out = [new Float32Array(n), new Float32Array(n)];
      let done = 0;
      while (done < n) {
        if (!ready[0].length) ready = await nextSlice();
        const take = Math.min(n - done, ready[0].length);
        out.forEach((ch, i) => ch.set(ready[i].subarray(0, take), done));
        ready = ready.map(r => r.subarray(take));
        done += take;
      }
      return out;
    },
    close: sound.close
  };
}

function hasSound(p) {
  return !state.trackMuted.audio && ((p.audioTracks || []).some(a => !a.muted) || (p.clips || []).some(clipIsHeard));
}

function clipIsHeard(c) {
  return c.type === 'video' && !c.freezeFrame && !c.reversed && !state.trackMuted.video && !state.trackMuted.audio && clipVolume(c, 1) > 0;
}

/** Mixes the soundtrack between two moments of the project, with the same rules as playback. */
async function mixSound(p, fromMs, toMs, clipSound) {
  const ctx = new OfflineAudioContext(2, Math.round((toMs - fromMs) / 1000 * EXPORT_SAMPLE_RATE), EXPORT_SAMPLE_RATE);
  const play = (node, volume, whenMs, ...args) => {
    const gain = ctx.createGain();
    gain.gain.value = volume;
    node.connect(gain);
    gain.connect(ctx.destination);
    node.start((whenMs - fromMs) / 1000, ...args);
    return gain;
  };
  // Voices that are cleaned go through it from their beginning to their end, over all the parts that are mixed.
  const cleaned = new Map();
  for (const a of state.trackMuted.audio ? [] : (p.audioTracks || [])) {
    const from = Math.max(fromMs, a.startMs);
    const to = Math.min(toMs, a.startMs + (a.durationMs || 5000));
    const buffer = a.type === 'file' && uploadedAudioBuffers[soundKeyOf(a)];
    if (a.muted || !buffer || to <= from || !voiceOf(p, a)) continue;
    const sounds = clipSound.voices = clipSound.voices || new Map();
    if (!sounds.has(a.id)) sounds.set(a.id, cleanedSound(bufferSound(buffer, ((a.srcStartMs || 0) + from - a.startMs) / 1000), voiceOf(p, a)));
    const sampleAt = (ms) => Math.round((ms - a.startMs) / 1000 * buffer.sampleRate);
    const data = await sounds.get(a.id).read(Math.max(1, sampleAt(to) - sampleAt(from)));
    const part = new AudioBuffer({ length: data[0].length, numberOfChannels: 2, sampleRate: buffer.sampleRate });
    data.forEach((ch, i) => part.copyToChannel(ch, i));
    cleaned.set(a.id, part);
  }
  if (!state.trackMuted.audio) {
    (p.audioTracks || []).filter(a => !a.muted).forEach((a) => {
      const end = a.startMs + (a.durationMs || 5000);
      const from = Math.max(fromMs, a.startMs);
      const to = Math.min(toMs, end);
      if (soundKeyOf(a)) {
        const buffer = uploadedAudioBuffers[soundKeyOf(a)];
        if (!buffer || to <= from) return;
        const node = ctx.createBufferSource();
        const clean = cleaned.get(a.id);
        node.buffer = clean || buffer;
        node.loop = !clean;
        const gain = play(node, audioGainAt(p, a, from), from, clean ? 0 : (((a.srcStartMs || 0) + from - a.startMs) / 1000) % buffer.duration, (to - from) / 1000);
        if (a.fadeInMs > 0 || a.fadeOutMs > 0 || a.duck) {
          // Fades and ducking: the same loudness as playback, set every 50 ms.
          for (let ms = from; ms < to; ms += 50) gain.gain.linearRampToValueAtTime(audioGainAt(p, a, ms), Math.max(0, (ms - fromMs) / 1000));
        }
        return;
      }
      for (let beat = Math.ceil(from / SYNTH_BEAT_MS); beat * SYNTH_BEAT_MS < toMs && beat * SYNTH_BEAT_MS <= end; beat++) {
        const at = beat * SYNTH_BEAT_MS;
        const node = ctx.createOscillator();
        node.type = synthWave(a);
        node.frequency.value = synthNote(a, beat);
        const gain = play(node, 0, at);
        const sec = (at - fromMs) / 1000;
        gain.gain.setValueAtTime(Math.max(0.0001, synthVolume(audioGainAt(p, a, at))), sec);
        gain.gain.exponentialRampToValueAtTime(0.0001, sec + SYNTH_NOTE_SEC);
        node.stop(sec + SYNTH_NOTE_SEC);
      }
    });
  }
  for (const c of (p.clips || []).filter(clipIsHeard)) {
    const from = Math.max(fromMs, c.startMs);
    const to = Math.min(toMs, c.startMs + c.durationMs);
    if (to <= from) continue;
    const sound = await clipSound(c);
    if (!sound) continue;
    const sampleAt = (ms) => Math.round((ms - c.startMs) / 1000 * sound.rate);
    const data = await sound.read(Math.max(1, sampleAt(to) - sampleAt(from)));
    const node = ctx.createBufferSource();
    node.buffer = new AudioBuffer({ length: data[0].length, numberOfChannels: 2, sampleRate: sound.rate });
    data.forEach((ch, i) => node.buffer.copyToChannel(ch, i));
    const gain = play(node, clipVolume(c, 1), from).gain;
    // A cut in the middle of a sound clicks: the first and last moments of every clip fade.
    const second = (ms) => (ms - fromMs) / 1000;
    const end = c.startMs + c.durationMs;
    if (from === c.startMs) { gain.setValueAtTime(0, second(from)); gain.linearRampToValueAtTime(clipVolume(c, 1), second(from + CUT_FADE_MS)); }
    if (to === end) { gain.setValueAtTime(clipVolume(c, 1), second(end - CUT_FADE_MS)); gain.linearRampToValueAtTime(0, second(end)); }
    if (to === end && clipSound.done) await clipSound.done(c); // a talk without its pauses is hundreds of clips
  }
  return ctx.startRendering();
}

/** A file that is written piece by piece, mostly in order, without holding all of it in memory twice. */
function fileWriter(type) {
  let file = new Blob([]);
  let pending = [];
  let pendingSize = 0;
  const flush = () => { file = new Blob([file, ...pending]); pending = []; pendingSize = 0; };
  return {
    stream: new WritableStream({
      write({ data, position }) {
        if (position === file.size + pendingSize) {
          pending.push(data.slice());
          pendingSize += data.length;
          if (pendingSize > 32e6) flush();
          return;
        }
        // Going back to fill in a length or an index.
        flush();
        file = new Blob([file.slice(0, position), data.slice(), file.slice(position + data.length)]);
      }
    }),
    result() { flush(); return new Blob([file], { type }); }
  };
}

async function pickCodecs(ME, wantMp4, sound, width, height, bitrate) {
  let video = null;
  for (const codec of wantMp4 ? ['avc'] : ['vp9', 'vp8']) {
    if (!video && await ME.canEncodeVideo(codec, { width, height, bitrate, frameRate: exportFps })) video = codec;
  }
  let audio = null;
  if (sound && video) {
    if (wantMp4) await loadAac(ME);
    const codec = wantMp4 ? 'aac' : 'opus';
    if (await ME.canEncodeAudio(codec, AAC)) audio = codec;
  }
  return video && (audio || !sound) ? { video, audio } : null;
}

/** The files of the video clips, opened once each, and the sound of every clip. */
function openClipFiles(ME, p) {
  const inputs = new Map();
  const sounds = new Map();
  const inputOf = async (c) => {
    const key = mediaKeyOf(c);
    if (!inputs.has(key)) {
      const blob = await mediaBlob(key);
      if (!blob) missingMedia.add(key);
      inputs.set(key, blob ? new ME.Input({ source: new ME.BlobSource(blob), formats: [ME.MP4, ME.QTFF, ME.WEBM, ME.MATROSKA] }) : null);
    }
    return inputs.get(key);
  };
  const clipSound = async (c) => {
    if (!sounds.has(c.id)) {
      const input = await inputOf(c);
      const track = input && await openTrack(input, 'audio');
      const from = (c.srcStartMs || 0) / 1000;
      const speed = Math.max(SPEEDS.min, Math.min(SPEEDS.max, c.speed || 1));
      const to = Math.min(from + c.durationMs * speed / 1000 + 1, sourceLengthMs(c) / 1000);
      const file = track && to > from ? await openSound(ME, track, from, to) : null;
      const voice = voiceOf(p, c);
      const sound = file && voice ? cleanedSound(file, voice) : file;
      sounds.set(c.id, sound && speed !== 1 ? changeSpeed(sound, speed) : sound);
    }
    return sounds.get(c.id);
  };
  clipSound.done = async (c) => {
    const sound = sounds.get(c.id);
    sounds.delete(c.id);
    if (sound) await sound.close().catch(() => {});
  };
  const close = async () => {
    for (const s of sounds.values()) if (s) await s.close().catch(() => {});
    inputs.forEach((input) => { if (input) input.dispose(); });
  };
  return { inputOf, clipSound, close };
}

/** The whole soundtrack, mixed in parts: AudioBuffers that follow each other. */
async function* mixParts(p) {
  await loadProjectMedia({ clips: [], audioTracks: p.audioTracks });
  const needsFiles = (p.clips || []).some(clipIsHeard);
  let files = null;
  if (needsFiles && typeof AudioDecoder !== 'undefined') {
    try { files = openClipFiles(await loadMediaEngine(), p); } catch (e) { files = null; }
  }
  const clipSound = async (c) => {
    try { return files ? await files.clipSound(c) : null; } catch (e) { return null; }
  };
  clipSound.done = (c) => files && files.clipSound.done(c);
  try {
    const totalMs = videoDurationMs(p);
    for (let at = 0; at < totalMs; at += SOUND_PART_MS) yield await mixSound(p, at, Math.min(totalMs, at + SOUND_PART_MS), clipSound);
  } finally {
    if (files) await files.close();
  }
}

/** The whole soundtrack as a WAV file, or null if the project is silent. */
async function renderSoundOnly(p) {
  if (!hasSound(p)) return null;
  const parts = [];
  for await (const part of mixParts(p)) {
    parts.push(part);
    await breathe();
  }
  return wavFile(parts);
}

const EXPORT_LOUDNESS = -14; // LUFS, which is where YouTube, TikTok and the others bring a video to
const LOUDEST_GAIN = 24; // dB. What is quieter than that is mostly noise

/** How loud the whole mix is and how much it takes to the standard loudness: { before, gainDb }, or null if nothing is heard. */
async function measureMix(p, { signal, onProgress = () => {} }) {
  if (!hasSound(p)) return null;
  const heard = new VoiceLoudness(EXPORT_SAMPLE_RATE);
  const total = videoDurationMs(p);
  let done = 0;
  for await (const part of mixParts(p)) {
    if (signal.aborted) throw stopped();
    heard.add(part.getChannelData(0), part.getChannelData(1));
    done += part.duration * 1000;
    onProgress(Math.min(1, done / total));
    await breathe();
  }
  return heard.value > -70 ? { before: heard.value, gainDb: Math.max(-LOUDEST_GAIN, Math.min(LOUDEST_GAIN, EXPORT_LOUDNESS - heard.value)) } : null;
}

/** 16-bit stereo WAV from pieces of sound that follow each other. */
function wavFile(buffers) {
  const frames = buffers.reduce((sum, b) => sum + b.length, 0);
  const rate = buffers[0].sampleRate;
  const bytes = new DataView(new ArrayBuffer(44 + frames * 4));
  const text = (at, str) => { for (let i = 0; i < str.length; i++) bytes.setUint8(at + i, str.charCodeAt(i)); };
  text(0, 'RIFF');
  bytes.setUint32(4, 36 + frames * 4, true);
  text(8, 'WAVEfmt ');
  bytes.setUint32(16, 16, true);
  bytes.setUint16(20, 1, true);
  bytes.setUint16(22, 2, true);
  bytes.setUint32(24, rate, true);
  bytes.setUint32(28, rate * 4, true);
  bytes.setUint16(32, 4, true);
  bytes.setUint16(34, 16, true);
  text(36, 'data');
  bytes.setUint32(40, frames * 4, true);
  let at = 44;
  buffers.forEach((b) => {
    const left = b.getChannelData(0);
    const right = b.numberOfChannels > 1 ? b.getChannelData(1) : left;
    for (let i = 0; i < b.length; i++, at += 4) {
      bytes.setInt16(at, Math.max(-1, Math.min(1, left[i])) * 32767, true);
      bytes.setInt16(at + 2, Math.max(-1, Math.min(1, right[i])) * 32767, true);
    }
  });
  return new Blob([bytes], { type: 'audio/wav' });
}

/** Makes the video. Resolves with null if it was cancelled, and throws if this browser can't do it. */
async function renderProject(p, shortSide, wantMp4, { signal, onProgress, fps, loudness = null, onStage = () => {} }) {
  exportFps = fps === 60 ? 60 : EXPORT_FPS;
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined' || typeof AudioEncoder === 'undefined') {
    throw new Error('no WebCodecs');
  }
  const ME = await loadMediaEngine();
  const still = { clips: stillMediaOf(p), audioTracks: p.audioTracks };
  await Promise.all([loadProjectMedia(still), loadTitleFonts(p)]);

  const canvas = document.createElement('canvas');
  const scale = exportScale(p, shortSide);
  const totalMs = videoDurationMs(p);
  const frames = Math.ceil(totalMs / 1000 * exportFps - 1e-6);
  const timeOf = (i) => i * 1000 / exportFps;
  // Which source pictures every clip needs, in order.
  const wanted = new Map();
  for (let i = 0; i < frames; i++) {
    for (const { c, localMs } of visibleClips(p, timeOf(i))) {
      if (c.type !== 'video') continue;
      if (!wanted.has(c.id)) wanted.set(c.id, []);
      wanted.get(c.id).push(clipSourceMs(c, localMs));
    }
  }

  const files = openClipFiles(ME, p);
  const { inputOf, clipSound } = files;
  const pictures = new Map(); // clip id -> { next, left }

  let output = null;
  try {
    const size = previewSize(p);
    canvas.width = Math.round(size.w * scale);
    canvas.height = Math.round(size.h * scale);
    const bitrate = exportBitrate(shortSide);
    const sound = hasSound(p);
    const codecs = await pickCodecs(ME, wantMp4, sound, canvas.width, canvas.height, bitrate);
    if (!codecs) throw new Error('no encoder for this format');
    const writer = fileWriter(wantMp4 ? 'video/mp4' : 'video/webm');
    // The index goes first where the file fits in memory, so it can start playing before it is all there.
    const fastStart = bitrate / 8 * totalMs / 1000 < 200e6 ? 'in-memory' : false;
    output = new ME.Output({
      format: wantMp4 ? new ME.Mp4OutputFormat({ fastStart }) : new ME.WebMOutputFormat(),
      target: new ME.StreamTarget(writer.stream, { chunked: true, chunkSize: 4 * 2 ** 20 })
    });
    const videoOut = new ME.CanvasSource(canvas, { codec: codecs.video, bitrate });
    output.addVideoTrack(videoOut, { frameRate: exportFps });
    const audioOut = sound ? new ME.AudioBufferSource({ codec: codecs.audio, bitrate: 192000 }) : null;
    if (audioOut) output.addAudioTrack(audioOut);
    const master = loudness && new SoundMaster(EXPORT_SAMPLE_RATE, loudness.gainDb);
    await output.start();

    let mixedMs = 0;
    let rested = performance.now();
    for (let i = 0; i < frames; i++) {
      const timeMs = timeOf(i);
      if (audioOut && timeMs >= mixedMs) {
        const to = Math.min(totalMs, mixedMs + SOUND_PART_MS);
        const part = await mixSound(p, mixedMs, to, clipSound);
        if (master) master.process(part.getChannelData(0), part.getChannelData(1));
        await audioOut.add(part);
        mixedMs = to;
      }
      const now = new Map();
      const finished = [];
      for (const { c } of visibleClips(p, timeMs)) {
        if (c.type !== 'video') continue;
        const input = await inputOf(c);
        if (!input) continue;
        let reader = pictures.get(c.id);
        if (!reader) {
          const times = wanted.get(c.id);
          reader = { all: clipPictures(ME, input, c, times, canvas.width, canvas.height), left: times.length };
          pictures.set(c.id, reader);
        }
        const { value } = await reader.all.next();
        if (!value) throw new Error('a picture could not be decoded');
        now.set(c.id, value.canvas);
        if (--reader.left === 0) { finished.push(reader); pictures.delete(c.id); }
      }
      await outlinesReady(p, visibleClips(p, timeMs));
      exportPictures = now;
      renderPreviewFrame({ project: p, canvas, clean: true, scale, timeMs });
      exportPictures = null;
      await videoOut.add(timeMs / 1000, 1 / exportFps);
      for (const reader of finished) await reader.all.return();
      if (performance.now() - rested > 40) {
        onProgress(i / frames);
        await breathe();
        rested = performance.now();
      }
      if (signal.aborted) return null;
    }
    onStage('exportFinishing');
    videoOut.close();
    if (audioOut) audioOut.close();
    await output.finalize();
    if (master) loudness.after = master.heard.value;
    return signal.aborted ? null : writer.result();
  } finally {
    exportPictures = null;
    for (const r of pictures.values()) await r.all.return().catch(() => {});
    if (output && output.state !== 'finalized') await output.cancel().catch(() => {});
    await files.close();
  }
}
