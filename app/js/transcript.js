/********************************************************************
 * TRANSCRIPTS: what is said in each recording, word by word, with the time of each word.
 *
 * A transcript belongs to the recording, and its times are those of the file. So it stays right however the
 * clips are cut, moved or sped up: spokenWords() says where each word is in the video as it is now. Hesitations
 * are kept in it, so that they can be cut later. In a project: { [mediaKey]: { language, engine, words } },
 * where each word is [startMs, endMs, text].
 ********************************************************************/
const WORDS_MAX = 200000; // in one recording: more than a day of talking

// Languages that can be heard and translated, by their own names. The model knows more, but these are what we can offer with care.
const SPOKEN = {
  he: 'עברית', en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', ru: 'Русский', ar: 'العربية', pt: 'Português', it: 'Italiano', nl: 'Nederlands',
  pl: 'Polski', uk: 'Українська', ro: 'Română', hu: 'Magyar', tr: 'Türkçe', el: 'Ελληνικά', fa: 'فارسی', hi: 'हिन्दी', zh: '中文', ja: '日本語', ko: '한국어'
};
const RTL_LANGUAGES = ['he', 'ar', 'fa'];

// The sounds people make while they think. Only what can't be a word of the language: German "um" and "er" are words.
const HESITATIONS = {
  he: /^(אה+|אמ+ממ?|אממ+|אהמ+|המ+ממ|הממ+|ממ+)$/, en: /^(u+h+|u+m+|uh+m+|e+rm+|h+m+|m+h?m+|a+h+m)$/i, es: /^(e+h+|e+m+|mm+|ehm+)$/i,
  fr: /^(e+uh+|h+eu+|hu+m+|mm+|hm+)$/i, de: /^(ä+h+|ä+h*m+|ö+h*m+|hm+|mm+)$/i
};
// Said to the model as if it had been heard just before. It writes hesitations down then; otherwise it leaves most out.
// In Hebrew it has to be a sentence: after a bare list of sounds or names, the Hebrew model often says nothing at all.
const HESITANT = {
  he: 'אז אה, אני רוצה להגיד אממ, משהו חשוב.', en: 'Um, so, uh, I was like, um, you know, uh... hmm.', es: 'Eh, pues, em, o sea, eh... mmm.',
  fr: 'Euh, donc, ben, euh, tu vois, hum... euh.', de: 'Ähm, also, äh, ich meine, ähm... hm.'
};

/** The letters and digits of a word, without the signs around it. */
const bareWord = (text) => text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

function isHesitation(text, language) {
  return !!HESITATIONS[language] && HESITATIONS[language].test(bareWord(text));
}

/** The clips and sounds that play a recording and can be heard. */
function heardItems(p) {
  const heard = (item) => mediaKeyOf(item) && clipVolume(item, 1) > 0;
  return p.clips.filter(c => c.type === 'video' && !c.freezeFrame && !c.reversed && heard(c)).concat((p.audioTracks || []).filter(a => a.type === 'file' && heard(a)));
}

/** The part of its recording that an item plays. */
function sourceSpan(item) {
  const from = item.srcStartMs || 0;
  return [from, Math.round(Math.min(item.sourceDurationMs || Infinity, from + item.durationMs * (item.speed || 1)))];
}

/** Every word that is heard in the video, where it is now: [{ text, startMs, endMs, itemId, mediaKey, index, hesitation }]. */
function spokenWords(p) {
  const out = [];
  heardItems(p).forEach((item) => {
    const transcript = (p.transcripts || {})[mediaKeyOf(item)];
    if (!transcript) return;
    const [from, to] = sourceSpan(item);
    const place = (ms) => Math.round(item.startMs + (Math.max(from, Math.min(to, ms)) - from) / (item.speed || 1));
    transcript.words.forEach(([startMs, endMs, text], index) => {
      const middle = (startMs + endMs) / 2;
      if (middle < from || middle >= to) return; // most of it was cut away
      out.push({ text, startMs: place(startMs), endMs: place(endMs), itemId: item.id, mediaKey: mediaKeyOf(item), index, hesitation: isHesitation(text, transcript.language) });
    });
  });
  return out.sort((a, b) => a.startMs - b.startMs);
}

/** The recordings that are heard, and which parts of each: [{ mediaKey, name, voice, spans: [[fromMs, toMs]], ms }]. */
function heardRecordings(p) {
  const found = new Map();
  heardItems(p).forEach((item) => {
    const mediaKey = mediaKeyOf(item);
    if (!found.has(mediaKey)) found.set(mediaKey, { mediaKey, name: item.name || '', voice: item.type === 'video' || !!item.voice, spans: [] });
    found.get(mediaKey).spans.push(sourceSpan(item));
  });
  return [...found.values()].map((r) => {
    const spans = [];
    r.spans.sort((a, b) => a[0] - b[0]).forEach(([from, to]) => {
      const last = spans[spans.length - 1];
      if (last && from <= last[1] + 2000) last[1] = Math.max(last[1], to); // close together: heard as one
      else spans.push([from, to]);
    });
    return { ...r, spans, ms: spans.reduce((sum, [from, to]) => sum + to - from, 0) };
  });
}

/** Makes saved transcripts safe to use, like normalizeProject() does with the rest. */
function cleanTranscripts(raw) {
  const out = {};
  Object.entries(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}).forEach(([mediaKey, x]) => {
    if (!/^[\w-]{1,64}$/.test(mediaKey) || !x || !Array.isArray(x.words)) return;
    const words = x.words.filter(w => Array.isArray(w) && Number.isFinite(w[0]) && Number.isFinite(w[1]) && w[0] >= 0 && w[1] >= w[0] && typeof w[2] === 'string' && w[2].trim())
      .slice(0, WORDS_MAX).map(w => [Math.round(w[0]), Math.round(w[1]), w[2].trim().slice(0, 100)]).sort((a, b) => a[0] - b[0]);
    out[mediaKey] = { language: Object.hasOwn(SPOKEN, x.language) ? x.language : 'en', engine: String(x.engine || '').slice(0, 80), words };
  });
  return out;
}

/********************************************************************
 * LISTENING
 ********************************************************************/
/** How loud each 20 ms are, and from which loudness on someone may be speaking. */
function loudness(samples) {
  const levels = new Float32Array(Math.ceil(samples.length / FRAME));
  for (let i = 0; i < levels.length; i++) {
    let sum = 0;
    const end = Math.min(samples.length, (i + 1) * FRAME);
    for (let j = i * FRAME; j < end; j++) sum += samples[j] * samples[j];
    levels[i] = Math.sqrt(sum / (end - i * FRAME));
  }
  const sorted = levels.slice().sort();
  const quiet = sorted[Math.floor(sorted.length * 0.15)] || 0;
  const peak = sorted[Math.floor(sorted.length * 0.98)] || 0;
  return { levels, floor: Math.max(0.0015, Math.min(quiet * 2.5, peak * 0.2)) };
}

/** Where to end a part: the quietest moment in its last third, so that no word is cut in two. In samples. */
function quietestEnd(samples) {
  const { levels } = loudness(samples);
  let best = levels.length;
  let least = Infinity;
  for (let i = Math.floor(levels.length * 0.65); i < levels.length - 5; i++) {
    const here = levels[i - 2] + levels[i - 1] + levels[i] + levels[i + 1] + levels[i + 2];
    if (here <= least) { least = here; best = i; }
  }
  return Math.min(samples.length, Math.round((best + 0.5) * FRAME));
}

/** The sound of a recording in parts of up to 28 seconds: { samples, atMs, doneMs }. The whole of it is never in memory. */
async function* speechParts(mediaKey, [fromMs, toMs]) {
  const ME = await loadMediaEngine();
  const blob = await mediaBlob(mediaKey);
  if (!blob) throw new SpeechError('mediaMissing');
  const input = new ME.Input({ source: new ME.BlobSource(blob), formats: ME.ALL_FORMATS });
  let sound = null;
  try {
    const track = await input.getPrimaryAudioTrack().catch(() => null);
    if (!track) return; // a film without sound
    if (!await track.canDecode()) throw new SpeechError('speechCannotHear');
    const end = Math.min(toMs, Math.ceil(await track.computeDuration() * 1000));
    sound = await openSound(ME, track, fromMs / 1000, end / 1000);
    // Read at the rate of the file, in steps that are whole samples at the other rate too, and carry over what follows a cut.
    let carried = new Float32Array(0);
    for (let at = fromMs; at < end;) {
      const wanted = Math.min(WINDOW_MS, end - at);
      const seconds = (wanted - carried.length / SPEECH_RATE * 1000) / 1000;
      let samples = carried;
      if (seconds > 0.02) {
        const [left, right] = await sound.read(Math.round(seconds * sound.rate));
        const ctx = new OfflineAudioContext(1, Math.round(seconds * SPEECH_RATE), SPEECH_RATE);
        const buffer = new AudioBuffer({ length: left.length, sampleRate: sound.rate });
        const mono = buffer.getChannelData(0);
        for (let i = 0; i < mono.length; i++) mono[i] = (left[i] + right[i]) / 2;
        const player = new AudioBufferSourceNode(ctx, { buffer });
        player.connect(ctx.destination);
        player.start();
        const more = (await ctx.startRendering()).getChannelData(0);
        samples = new Float32Array(carried.length + more.length);
        samples.set(carried);
        samples.set(more, carried.length);
      }
      const last = at + wanted >= end;
      const cut = last ? samples.length : quietestEnd(samples);
      const part = samples.slice(0, cut);
      carried = samples.slice(cut);
      const doneMs = last ? end : at + Math.round(cut / SPEECH_RATE * 1000);
      yield { samples: part, atMs: at, doneMs };
      at = doneMs;
    }
  } finally {
    if (sound) await sound.close().catch(() => {});
    input.dispose();
  }
}

/**
 * Puts the words of a part right: a model lets a word last until the next one begins, says the last one again,
 * or makes something up where nobody speaks. What is quiet was not said, and a word ends where its sound does.
 */
function settleWords(words, samples, primer) {
  const { levels, floor } = loudness(samples);
  const frame = (ms) => Math.max(0, Math.min(levels.length - 1, Math.floor(ms / 20)));
  const echo = bareWord(words.map(w => bareWord(w.text)).join(' '));
  if (words.length > 3 && primer && primer.replace(/[^\p{L}\p{N}\s]/gu, '').includes(echo)) return []; // it said what it was told before
  const out = [];
  words.forEach((w) => {
    let from = frame(w.startMs);
    let to = frame(Math.max(w.startMs, w.endMs - 1));
    while (from < to && levels[from] < floor) from++;
    while (to > from && levels[to] < floor) to--;
    const near = levels.slice(Math.max(0, from - 4), to + 5);
    if (!near.some(level => level >= floor)) return;
    const startMs = Math.max(w.startMs, from * 20 - 20);
    const endMs = Math.max(startMs + 20, Math.min(w.endMs, to * 20 + 40));
    const again = out.length && bareWord(out[out.length - 1].text) === bareWord(w.text);
    if (again && w.endMs - w.startMs < 60) return; // no time passes: it is the same word once more
    if (out.length > 3 && out.slice(-4).every(x => bareWord(x.text) === bareWord(w.text))) return; // stuck on one word
    out.push({ text: w.text, startMs, endMs });
  });
  return out;
}

/**
 * A model sometimes passes over the first sentence of a part and begins with the second. Where it does, says how many samples come
 * before the first word it heard, if there is more than a second of sound in them as loud as the words. Otherwise 0.
 */
function skippedStart(words, samples) {
  if (!words.length || words[0].startMs < 1500) return 0;
  const { levels } = loudness(samples);
  const middle = (list) => list.slice().sort((a, b) => a - b)[list.length >> 1] || 0;
  const said = middle(words.flatMap(w => [...levels.slice(Math.floor(w.startMs / 20), Math.ceil(w.endMs / 20))]));
  const first = Math.floor(words[0].startMs / 20);
  return [...levels.slice(0, first)].filter(level => level > said * 0.5).length > 50 ? Math.min(samples.length, first * FRAME) : 0;
}

/** What was heard of a recording before someone stopped, so that an hour of work is not done again. */
const HeardSoFar = {
  address: (parts) => new URL(`speech-so-far/${encodeURIComponent(parts.join('|'))}`, location.href).href,
  async get(parts) {
    try { return await (await (await caches.open(SPEECH_CACHE)).match(this.address(parts))).json(); } catch (e) { return null; }
  },
  async put(parts, value) {
    try { await (await caches.open(SPEECH_CACHE)).put(this.address(parts), new Response(JSON.stringify(value))); } catch (e) {}
  },
  async forget(parts) {
    try { await (await caches.open(SPEECH_CACHE)).delete(this.address(parts)); } catch (e) {}
  }
};

/**
 * Listens to recordings and gives their words: [{ mediaKey, language, engine, words: [{ text, startMs, endMs }] }].
 * hear(samples, before) turns up to 28 seconds into words; `engine` names what does it. onProgress gets the part that
 * is done, 0 to 1. Stopping keeps what was heard, and the same call goes on from there.
 */
async function listenToRecordings(recordings, { language, engine, hear, terms = [], signal, onProgress = () => {} }) {
  const total = recordings.reduce((sum, r) => sum + r.ms, 0) || 1;
  const primer = HESITANT[language] || '';
  const before = [terms.join(', '), primer].filter(Boolean).join('. ');
  let done = 0;
  const out = [];
  for (const { mediaKey, spans } of recordings) {
    const words = [];
    for (const [from, to] of spans) {
      const key = [mediaKey, Math.round(from), Math.round(to), language, engine, terms.join(',')];
      const so = await HeardSoFar.get(key) || { atMs: from, words: [] };
      onProgress((done + so.atMs - from) / total);
      for await (const { samples, atMs, doneMs } of speechParts(mediaKey, [so.atMs, to])) {
        if (signal && signal.aborted) throw stopped();
        const { levels, floor } = loudness(samples);
        if (levels.filter(level => level >= floor).length > 5) {
          let heard = settleWords(await hear(samples, before, signal), samples, primer);
          if (!heard.length) heard = settleWords(await hear(samples, '', signal), samples, ''); // what was said before can confuse it
          const skipped = skippedStart(heard, samples);
          if (skipped) heard = settleWords(await hear(samples.slice(0, skipped), '', signal), samples, '').filter(w => w.endMs <= heard[0].startMs + 100).concat(heard);
          so.words.push(...heard.map(w => ({ text: w.text, startMs: Math.round(atMs + w.startMs), endMs: Math.round(atMs + w.endMs) })));
        }
        so.atMs = doneMs;
        await HeardSoFar.put(key, so);
        onProgress((done + doneMs - from) / total);
      }
      words.push(...so.words);
      done += to - from;
      onProgress(Math.min(1, done / total));
    }
    out.push({ mediaKey, language, engine, words });
  }
  // All of it arrived: the project has it from here on.
  for (const { mediaKey, spans } of recordings) for (const [from, to] of spans) await HeardSoFar.forget([mediaKey, Math.round(from), Math.round(to), language, engine, terms.join(',')]);
  return out;
}

/** The engine on this device, as `hear` for listenToRecordings(). */
async function localHearing(modelId, { language, gpu, signal }) {
  await SpeechEngine.load(modelId, { gpu, signal });
  return (samples, before, stop) => SpeechEngine.run('listen', { samples, language, before }, stop);
}
