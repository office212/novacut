/********************************************************************
 * FINDING WHAT CAN BE CUT: pauses, "um", and words that are said twice.
 *
 * Nothing here changes a project. What is found is a proposal: a list that is shown in the panel "Edit by text" and
 * on the timeline, can be listened to as if it were cut, and is cut only when someone says so, in one step.
 ********************************************************************/
const LEVEL_MS = 20;              // how loud a recording is, is kept for every 20 ms of it
const SILENT_DB = -100;
const QUIETEST_LIMIT_DB = -56;    // whatever is below this is a pause in any recording
const CLICK_STEPS = 3;            // a sound this short inside a pause is a click or a breath
const PAUSE_USUAL = { minMs: 700, keepMs: 250 };
const levelsKnown = new Map();    // media key -> { db: Float32Array, spans: [[fromMs, toMs]] }

/** The sound of a recording between two of its moments, in parts of some seconds: { left, right, rate, atMs, doneMs }. */
async function* soundParts(mediaKey, fromMs, toMs, partMs = 10000) {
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
    if (end <= fromMs) return;
    sound = await openSound(ME, track, fromMs / 1000, end / 1000);
    for (let at = fromMs; at < end;) {
      const doneMs = Math.min(end, at + partMs);
      const sample = (ms) => Math.round((ms - fromMs) / 1000 * sound.rate);
      const [left, right] = await sound.read(sample(doneMs) - sample(at));
      yield { left, right, rate: sound.rate, atMs: at, doneMs };
      at = doneMs;
    }
  } finally {
    if (sound) await sound.close().catch(() => {});
    input.dispose();
  }
}

const decibels = (level) => (level > 1e-5 ? 20 * Math.log10(level) : SILENT_DB);

/** Measures how loud the recordings are in which someone speaks. What was measured before is not measured again. */
async function measureLevels(p, { signal, onProgress = () => {} } = {}) {
  const speech = new Set(heardItems(p).filter(item => carriesSpeech(p, item)).map(mediaKeyOf));
  const todo = heardRecordings(p).filter(r => speech.has(r.mediaKey)).flatMap(({ mediaKey, spans }) => {
    const known = (levelsKnown.get(mediaKey) || { spans: [] }).spans;
    return spans.filter(([from, to]) => !known.some(([a, b]) => a <= from && b >= to)).map(span => ({ mediaKey, span }));
  });
  const total = todo.reduce((sum, { span }) => sum + span[1] - span[0], 0) || 1;
  let done = 0;
  for (const { mediaKey, span: [fromMs, toMs] } of todo) {
    const from = Math.floor(fromMs / LEVEL_MS) * LEVEL_MS;
    const was = levelsKnown.get(mediaKey) || { db: new Float32Array(0), spans: [] };
    const db = new Float32Array(Math.max(was.db.length, Math.ceil(toMs / LEVEL_MS) + 1)).fill(NaN);
    db.set(was.db);
    for await (const { left, right, rate, atMs, doneMs } of soundParts(mediaKey, from, toMs)) {
      if (signal && signal.aborted) throw stopped();
      const step = rate * LEVEL_MS / 1000;
      const first = Math.round(atMs / LEVEL_MS);
      for (let i = 0; Math.round(i * step) < left.length; i++) {
        let sum = 0;
        const a = Math.round(i * step);
        const b = Math.min(left.length, Math.round((i + 1) * step));
        for (let j = a; j < b; j++) sum += left[j] * left[j] + right[j] * right[j];
        db[first + i] = decibels(Math.sqrt(sum / (2 * Math.max(1, b - a))));
      }
      onProgress((done + doneMs - from) / total);
      await breathe();
    }
    levelsKnown.set(mediaKey, { db, spans: was.spans.concat([[fromMs, toMs]]) });
    done += toMs - fromMs;
  }
  onProgress(1);
}

/** From which loudness on someone speaks in a recording: well over its background, and well under its voice. */
function speakingLevel(mediaKey) {
  const known = levelsKnown.get(mediaKey);
  const sorted = known ? known.db.filter(x => !Number.isNaN(x)).sort() : [];
  if (!sorted.length) return QUIETEST_LIMIT_DB;
  const quiet = sorted[Math.floor(sorted.length * 0.15)];
  const voice = sorted[Math.floor(sorted.length * 0.98)];
  return Math.max(QUIETEST_LIMIT_DB, Math.min(quiet + 8, voice - 14));
}

/** The loudness under which the pauses of a project are quiet, if nobody chose another one. */
function usualPauseLevel(p) {
  const talks = heardRecordings(p);
  const main = talks.filter(r => r.voice).concat(talks)[0];
  return main ? Math.round(speakingLevel(main.mediaKey)) : QUIETEST_LIMIT_DB;
}

/** Whether what someone says is in an item, and not music or an effect. If nothing is known to be speech, everything is. */
function carriesSpeech(p, item) {
  const speaks = (x) => x.type === 'video' || !!x.voice || !!(p.transcripts || {})[mediaKeyOf(x)];
  return speaks(item) || !heardItems(p).some(speaks);
}

/**
 * The pauses in what is said, where nobody speaks: [{ fromMs, toMs, pauseMs }], in the time of the video. fromMs to
 * toMs is what to cut: the pause without the `keepMs` that are left of it. Music under the voice doesn't count.
 */
function findPauses(p, { quieterThanDb = null, minMs = PAUSE_USUAL.minMs, keepMs = PAUSE_USUAL.keepMs } = {}) {
  const steps = Math.ceil(videoDurationMs(p) / LEVEL_MS);
  const heard = new Uint8Array(steps);
  const loud = new Uint8Array(steps);
  heardItems(p).filter(item => carriesSpeech(p, item)).forEach((item) => {
    const mediaKey = mediaKeyOf(item);
    const known = levelsKnown.get(mediaKey);
    if (!known) return;
    const limit = quieterThanDb === null ? speakingLevel(mediaKey) : quieterThanDb;
    const end = Math.min(steps, Math.floor((item.startMs + item.durationMs) / LEVEL_MS));
    for (let i = Math.ceil(item.startMs / LEVEL_MS); i < end; i++) {
      const db = known.db[Math.round(((item.srcStartMs || 0) + (i * LEVEL_MS - item.startMs) * (item.speed || 1)) / LEVEL_MS)];
      if (db === undefined || Number.isNaN(db)) continue;
      heard[i] = 1;
      if (db >= limit) loud[i] = 1;
    }
  });
  for (let i = 0; i < steps; i++) { // clicks
    if (!loud[i]) continue;
    let end = i;
    while (end < steps && loud[end]) end++;
    if (end - i < CLICK_STEPS) loud.fill(0, i, end);
    i = end;
  }
  spokenWords(p).forEach((w) => { // a word said softly is a word
    const middle = Math.round((w.startMs + w.endMs) / 2 / LEVEL_MS);
    loud.fill(1, Math.max(0, middle - 3), middle + 3);
  });
  const out = [];
  for (let i = 0; i < steps; i++) {
    if (!heard[i] || loud[i]) continue;
    let end = i;
    while (end < steps && heard[end] && !loud[end]) end++;
    const pauseMs = (end - i) * LEVEL_MS;
    const keep = Math.round(keepMs / 2);
    const fromMs = i * LEVEL_MS + (i === 0 ? 0 : keep);
    const toMs = end * LEVEL_MS - (end >= steps ? 0 : keep);
    if (pauseMs >= minMs && toMs - fromMs >= MIN_PART_MS) out.push({ fromMs, toMs, pauseMs });
    i = end;
  }
  return out;
}

/********************************************************************
 * WORDS
 ********************************************************************/
// Small words that nobody repeats on purpose. Other words said twice ("very very", "לאט לאט") are shown, but not ticked.
const SMALL_WORDS = new Set(('the a an i we you he she it they and but so to of in on at for is was are were that this with if when my your our his her as or be have has had do because ' +
  'את של על אני אתה אתם הוא היא הם אנחנו אנו זה זאת זו עם אם כי גם אבל או מה מי איך ש אל מן כמו רק אז יש היה היתה להיות לא־ ו ' +
  'el la los las un una de en que y a con por para es se le les des du et est dans une der die das und ist ich du er sie wir ein eine zu').split(' '));
const sameWord = (w) => bareWord(w.text).toLowerCase();
const endsSentence = (w) => /[.?!…]["'”’»)]*$/.test(w.text);

/** The quietest moment between two, if the loudness there was measured. Else the one that was meant. */
function quietMoment(p, ms, from, to) {
  const item = heardItems(p).find(x => carriesSpeech(p, x) && ms >= x.startMs && ms < x.startMs + x.durationMs);
  const known = item && levelsKnown.get(mediaKeyOf(item));
  if (!known || to - from < LEVEL_MS) return ms;
  let best = ms;
  let least = Infinity;
  for (let at = from; at <= to; at += LEVEL_MS / 2) {
    const db = known.db[Math.round(((item.srcStartMs || 0) + (at - item.startMs) * (item.speed || 1)) / LEVEL_MS)];
    const cost = db + Math.abs(at - ms) / 20; // near is better, if it is as quiet
    if (cost < least) { least = cost; best = at; }
  }
  return Math.round(best);
}

/**
 * What to cut so that the words from i to j are gone: the words with the shorter of the pauses around them, so that
 * what is left sounds as if they were never said.
 */
function rangeOfWords(p, words, i, j) {
  const item = (w) => heardItems(p).find(x => x.id === w.itemId);
  const startMs = words[i].startMs;
  const endMs = Math.max(...words.slice(i, j + 1).map(w => w.endMs));
  const first = item(words[i]);
  const last = item(words[j]);
  const before = Math.max(words[i - 1] ? words[i - 1].endMs : 0, first ? first.startMs : 0);
  const after = Math.min(words[j + 1] ? words[j + 1].startMs : Infinity, last ? last.startMs + last.durationMs : Infinity);
  const gapBefore = Math.max(0, startMs - before);
  const gapAfter = Math.max(0, after - endMs);
  const [from, to] = gapBefore >= gapAfter ? [startMs, endMs + gapAfter] : [startMs - gapBefore, endMs];
  const near = 60;
  const fromMs = quietMoment(p, from, Math.max(from - near, Math.min(before, from)), Math.min(from + near, startMs + 20));
  const toMs = quietMoment(p, to, Math.max(to - near, endMs - 20), Math.min(to + near, Math.max(after, to)));
  return { fromMs: Math.max(0, fromMs), toMs: Math.max(fromMs + 1, toMs) };
}

/**
 * Hesitations, and words that are said twice in a row: [{ kind: 'filler' | 'repeat', from, to, text, sure, fromMs, toMs }].
 * from and to are places in spokenWords(). `also` are more words to find, like "you know". `sure` is false for what may
 * be said on purpose.
 */
function findFillers(p, { also = [], words = spokenWords(p) } = {}) {
  const gone = new Map(); // place of a word -> what was found there
  const add = (found) => { for (let i = found.from; i <= found.to; i++) if (gone.has(i)) return; for (let i = found.from; i <= found.to; i++) gone.set(i, found); };
  words.forEach((w, i) => {
    if (w.hesitation) add({ kind: 'filler', from: i, to: i, sure: true });
    else if (/^\p{L}{1,4}[-–—]$/u.test(w.text) && words[i + 1] && sameWord(words[i + 1]).startsWith(sameWord(w))) add({ kind: 'repeat', from: i, to: i, sure: true });
  });
  const more = also.map(x => wordsIn(x).map(y => bareWord(y).toLowerCase())).filter(x => x.length && x.every(Boolean));
  more.forEach((list) => {
    for (let i = 0; i + list.length <= words.length; i++) if (list.every((x, n) => sameWord(words[i + n]) === x)) add({ kind: 'filler', from: i, to: i + list.length - 1, sure: true });
  });
  const said = words.map((w, i) => ({ w, i })).filter(({ i }) => !gone.has(i));
  for (let i = 0; i < said.length; i++) {
    for (const n of [4, 3, 2, 1]) {
      const again = said[i + n];
      const before = said[i + n - 1];
      if (!again || i + 2 * n > said.length || again.w.itemId !== said[i].w.itemId || again.w.startMs - before.w.endMs > 1500) continue;
      const one = said.slice(i, i + n);
      if (!one.every(({ w }, k) => sameWord(w) && sameWord(w) === sameWord(said[i + n + k].w))) continue;
      const word = sameWord(one[0].w);
      const sure = !one.some(({ w }) => endsSentence(w) || /,$/.test(w.text)) && (n > 1 || SMALL_WORDS.has(word));
      add({ kind: 'repeat', from: one[0].i, to: before.i, sure });
      i += n - 1;
      break;
    }
  }
  // What stands next to each other is one cut. A repetition with an "um" in the middle was found around it.
  const list = [...new Set(gone.values())].sort((a, b) => a.from - b.from);
  const out = [];
  list.forEach((f) => {
    const last = out[out.length - 1];
    if (last && f.from <= last.to + 1 && f.sure === last.sure) { last.to = Math.max(last.to, f.to); if (f.kind !== last.kind) last.kind = 'repeat'; } else out.push({ ...f });
  });
  return out.map(f => ({ ...f, text: words.slice(f.from, f.to + 1).map(w => w.text).join(' '), ...rangeOfWords(p, words, f.from, f.to) }));
}

/********************************************************************
 * A PROPOSAL: shown, listened to, and only then done
 ********************************************************************/
let proposal = null; // { kind, items: [{ fromMs, toMs, on, … }] }, while the panel shows one. Times are of the project as it is now.

/** Puts ranges in order, and those that touch together. */
function joinRanges(ranges) {
  const out = [];
  ranges.slice().sort((a, b) => a.fromMs - b.fromMs).forEach(({ fromMs, toMs }) => {
    const last = out[out.length - 1];
    if (last && fromMs <= last.toMs) last.toMs = Math.max(last.toMs, toMs);
    else out.push({ fromMs, toMs });
  });
  return out;
}

/** Plays the video as it will sound without some parts. */
function playWithout(ranges, fromMs, untilMs = null) {
  pausePlayback();
  state.skip = joinRanges(ranges);
  state.timeMs = Math.max(0, fromMs);
  state.playing = true;
  state.playUntilMs = untilMs;
  state.lastFrameTs = performance.now();
  ensureAudioCtx();
  refreshEditorUI();
}

/** Called for every frame that plays: jumps over what is proposed to be cut. */
function skipProposed() {
  const inside = state.skip && state.skip.find(r => state.timeMs >= r.fromMs && state.timeMs < r.toMs);
  if (!inside) return;
  stopActiveAudioSources();
  state.timeMs = inside.toMs;
}
