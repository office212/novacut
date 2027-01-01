/********************************************************************
 * CAPTIONS MADE FROM SPEECH: which words go together, where a line breaks, when each word is said, and how the
 * captions stay with what is said when something else is edited.
 *
 * Such a caption has `words`: one [fromMs, toMs] for each word of its text, counted from its start, and `lang`.
 * The words themselves are only in `text`, so whatever shows or exports captions needs to know nothing of this.
 ********************************************************************/
const CAPTION_LINE_MAX = 42;    // letters: longer lines are hard to read at a glance
const CAPTION_PAUSE_MS = 700;   // after this much silence a new caption starts
const CAPTION_LONGEST_MS = 6000;
const CAPTION_LINGER_MS = 300;  // it stays a little after the last word, if nothing follows

const wordsIn = (text) => String(text || '').split(/\s+/).filter(Boolean);
/** Whether the words of a caption have their times. */
const isTimed = (tl) => Array.isArray(tl.words) && tl.words.length > 0 && tl.words.length === wordsIn(tl.text).length;

/** Measures lines of text in the style of a caption: whether all of them fit. */
function linesFit(p, style, text) {
  const size = previewSize(p);
  const ctx = document.getElementById('previewCanvas').getContext('2d');
  ctx.save();
  const { w } = measureTextLayer(ctx, style, size.h, text);
  ctx.restore();
  return w <= size.w * 0.9 && text.split('\n').every(line => line.length <= CAPTION_LINE_MAX + 4);
}

/** Breaks text into lines that fit the picture, as even as possible. Null if it takes more than `maxLines`. `share` is how much of the width they may take. */
function breakLines(p, style, text, maxLines = Infinity, share = 0.86) {
  const size = previewSize(p);
  const ctx = document.getElementById('previewCanvas').getContext('2d');
  ctx.save();
  measureTextLayer(ctx, style, size.h, text); // sets the font
  const fits = (line) => line.length <= CAPTION_LINE_MAX && ctx.measureText(line).width <= size.w * share;
  const words = wordsIn(text);
  const fill = (fit) => {
    const lines = [];
    words.forEach((word) => {
      const longer = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (lines.length && fit(longer)) lines[lines.length - 1] = longer;
      else lines.push(word);
    });
    return lines;
  };
  let lines = fill(fits);
  if (lines.length > 1 && lines.length <= maxLines) {
    // The same number of lines, but as narrow as they can be: a last line of one word looks like a mistake.
    const wide = (line) => ctx.measureText(line).width;
    let low = wide(text) / lines.length;
    let high = Math.max(...lines.map(wide));
    for (let i = 0; i < 8; i++) {
      const middle = (low + high) / 2;
      const even = fill(line => fits(line) && wide(line) <= middle);
      if (even.length <= lines.length) { high = middle; if (even.length === lines.length) lines = even; } else low = middle;
    }
  }
  ctx.restore();
  return lines.length > maxLines ? null : lines.join('\n');
}

/** Puts spoken words together into captions: [{ text, startMs, durationMs, words }]. */
function groupIntoCaptions(p, spoken, style, { maxLines = 2, maxWords = Infinity } = {}) {
  const groups = [];
  let group = [];
  const text = (list) => list.map(w => w.text).join(' ');
  spoken.forEach((w) => {
    const last = group[group.length - 1];
    if (last && (w.startMs - last.endMs > CAPTION_PAUSE_MS || w.endMs - group[0].startMs > CAPTION_LONGEST_MS || group.length >= maxWords
      || (/[.?!…]["'”’»)]*$/.test(last.text) && !/^\p{Lu}?\p{L}?\.$/u.test(last.text)) || breakLines(p, style, text([...group, w]), maxLines) === null)) {
      groups.push(group);
      group = [];
    }
    group.push(w);
  });
  if (group.length) groups.push(group);
  return groups.map((g, i) => {
    const startMs = g[0].startMs;
    const next = groups[i + 1] ? groups[i + 1][0].startMs : Infinity;
    const said = Math.max(...g.map(w => w.endMs));
    const endMs = Math.max(startMs + MIN_PART_MS, Math.min(next, Math.max(said + CAPTION_LINGER_MS, startMs + 600)));
    return { text: breakLines(p, style, text(g)), startMs, durationMs: endMs - startMs, words: g.map(w => [w.startMs - startMs, Math.max(w.startMs, Math.min(w.endMs, endMs)) - startMs]) };
  });
}

/********************************************************************
 * WHEN THE TEXT OF A CAPTION CHANGES
 ********************************************************************/
/** The times of the words of a text that was corrected: what stayed keeps its time, and what is new shares the time of what it replaces. */
function retimeWords(oldText, newText, times, durationMs) {
  const key = (word) => bareWord(word).toLowerCase() || word;
  const a = wordsIn(oldText).map(key);
  const b = wordsIn(newText);
  const keys = b.map(key);
  const same = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1)); // how many words both have in common from here on
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) same[i][j] = a[i] === keys[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (j < b.length) {
    if (i < a.length && a[i] === keys[j]) { out.push(times[i].slice()); i++; j++; continue; }
    // A stretch that differs: from the last word that stayed to the next one.
    const [fromI, fromJ] = [i, j];
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === keys[j])) {
      if (j < b.length && (i >= a.length || same[i][j + 1] >= same[i + 1][j])) j++;
      else i++;
    }
    const fresh = b.slice(fromJ, j);
    const start = i > fromI ? times[fromI][0] : fromI ? times[fromI - 1][1] : 0;
    const end = Math.max(start, i > fromI ? times[i - 1][1] : i < a.length ? times[i][0] : Math.min(durationMs, start + 300 * fresh.length));
    const letters = fresh.reduce((sum, word) => sum + word.length, 0) || 1;
    let at = start;
    fresh.forEach((word) => {
      const next = at + (end - start) * word.length / letters;
      out.push([Math.round(at), Math.round(next)]);
      at = next;
    });
  }
  return out;
}

/** A caption with only some of its words: those that `keep` is true for. Its lines break where they did. */
function keepWords(tl, keep) {
  const words = [];
  const text = tl.text.replace(/(\s*)(\S+)/g, (() => {
    let n = 0;
    return (all, space, word) => {
      const i = n++;
      if (!keep(tl.words[i], i)) return space.includes('\n') ? '\n' : '';
      words.push(tl.words[i]);
      return space + word;
    };
  })());
  tl.text = text.trim().replace(/ *\n\s*/g, '\n').replace(/ {2,}/g, ' ');
  tl.words = words;
  return tl;
}

/** Takes the time from `from` to `to`, counted from its start, out of a caption, with the words said then. False if none are left. */
function cutCaption(tl, from, to) {
  const gone = to - from;
  keepWords(tl, ([a, b]) => (a + b) / 2 < from || (a + b) / 2 >= to);
  tl.words = tl.words.map(([a, b]) => [a, b].map(t => (t >= to ? t - gone : Math.min(t, from))));
  tl.durationMs -= gone;
  return tl.words.length > 0;
}

/********************************************************************
 * STAYING WITH WHAT IS SAID
 ********************************************************************/
/** What has to be remembered of a project before an operation, so that its captions can follow. Null if there are none. */
function beforeStep(p) {
  const captions = (p.textLayers || []).filter(tl => tl.caption);
  if (!captions.length) return null;
  const layers = layersByMain(p);
  return {
    heard: heardPlaces(p),
    captions: new Map(captions.map(({ id, text, startMs, durationMs, words }) => [id, { text, startMs, durationMs, words }])),
    stacks: new Map(captions.filter(tl => layers.has(tl.id)).map(tl => [tl.id, { stack: stackOf(tl, layers.get(tl.id)), posY: tl.posY }]))
  };
}

/** Where each recording that has a transcript is heard: [{ id, key, startMs, endMs, from, speed }]. */
function heardPlaces(p) {
  return heardItems(p).filter(item => (p.transcripts || {})[mediaKeyOf(item)]).map(item => ({
    id: item.id, key: mediaKeyOf(item), startMs: item.startMs, endMs: item.startMs + item.durationMs, from: item.srcStartMs || 0, speed: item.speed || 1
  }));
}

/** Called after every operation: captions whose words moved go with them, and a text that was corrected gets its times and fits in the picture. */
function afterStep(p, before) {
  if (!before) return;
  followCaptions(p, before);
  keepLayersTogether(p, before);
}

function followCaptions(p, before) {
  const untouched = (tl, was) => tl.startMs === was.startMs && tl.durationMs === was.durationMs && tl.words === was.words && tl.text === was.text;
  p.textLayers.forEach((tl) => {
    const was = before.captions.get(tl.id);
    if (!was || tl.text === was.text || tl.words !== was.words) return;
    if (!linesFit(p, tl, tl.text) && linesFit(p, tl, was.text)) tl.text = breakLines(p, tl, tl.text);
    if (!was.words || wordsIn(tl.text).join(' ') === wordsIn(was.text).join(' ')) return; // only its lines changed
    if (!wordsIn(tl.text).length || was.words.length !== wordsIn(was.text).length) return;
    tl.words = retimeWords(was.text, tl.text, was.words, tl.durationMs);
    correctTranscript(p, tl, was, before.heard);
  });
  const heard = heardPlaces(p);
  if (JSON.stringify(heard) === JSON.stringify(before.heard)) return;
  p.textLayers = p.textLayers.flatMap((tl) => {
    const was = before.captions.get(tl.id);
    return was && was.words && untouched(tl, was) && isTimed(tl) ? followSpeech(tl, before.heard, heard) : [tl];
  });
}

/** A correction in a caption is one in the transcript too, so it is not lost when the captions are made again. */
function correctTranscript(p, tl, was, heard) {
  const at = tl.startMs + was.words[0][0];
  const place = heard.find(x => at >= x.startMs && at < x.endMs);
  const transcript = place && p.transcripts[place.key];
  if (!transcript) return;
  const source = (ms) => Math.round(place.from + (tl.startMs + ms - place.startMs) * place.speed);
  const old = wordsIn(was.text);
  const used = new Set();
  const found = was.words.every(([from], i) => {
    const index = transcript.words.findIndex((w, n) => !used.has(n) && w[2] === old[i] && Math.abs(w[0] - source(from)) <= 60);
    return index >= 0 && used.add(index);
  });
  if (!found) return; // it says something else already
  const fresh = wordsIn(tl.text).map((text, i) => [source(tl.words[i][0]), source(tl.words[i][1]), text]);
  p.transcripts = { ...p.transcripts, [place.key]: { ...transcript, words: transcript.words.filter((_, n) => !used.has(n)).concat(fresh).sort((a, b) => a[0] - b[0]) } };
}

/** A caption where its words are now. It can come back in parts when its words went to different places, or not at all. */
function followSpeech(tl, before, now) {
  const places = tl.words.map(([a, b]) => {
    const at = tl.startMs + (a + b) / 2;
    const was = before.find(x => at >= x.startMs && at < x.endMs);
    if (!was) return null;
    const source = (ms) => was.from + (ms - was.startMs) * was.speed;
    const here = now.filter(x => x.key === was.key && source(at) >= x.from && source(at) < x.from + (x.endMs - x.startMs) * x.speed)
      .map(x => ({ x, place: (ms) => Math.round(Math.max(x.startMs, Math.min(x.endMs, x.startMs + (source(ms) - x.from) / x.speed))) }));
    const best = here.find(h => h.x.id === was.id) || here.sort((m, n) => Math.abs(m.place(at) - at) - Math.abs(n.place(at) - at))[0];
    return best ? { item: best.x.id, from: best.place(tl.startMs + a), to: best.place(tl.startMs + b) } : { item: null };
  });
  if (places.some(x => !x)) return [tl]; // it isn't about something that is heard: it stays where it was put
  const parts = [];
  places.forEach((place, i) => {
    if (!place.item) return;
    const last = parts[parts.length - 1];
    // Words stay together in one recording, and also where it was only split: then both parts moved by as much.
    const shift = place.from - tl.startMs - tl.words[i][0];
    if (last && (last.item === place.item || Math.abs(last.shift - shift) < 20) && place.from >= last.to - 50) Object.assign(last, { item: place.item, shift, to: place.to }).index.push(i);
    else parts.push({ item: place.item, shift, index: [i], from: place.from, to: place.to });
  });
  const linger = Math.max(0, tl.durationMs - tl.words[tl.words.length - 1][1]);
  const lead = tl.words[0][0];
  const whole = JSON.stringify(tl);
  return parts.map((part, n) => {
    const piece = Object.assign(JSON.parse(whole), n ? { id: uid() } : {});
    keepWords(piece, (_, i) => part.index.includes(i));
    piece.startMs = Math.max(0, part.from - (part.index[0] === 0 ? lead : 0));
    piece.words = part.index.map(i => [places[i].from - piece.startMs, places[i].to - piece.startMs]);
    piece.durationMs = Math.max(MIN_PART_MS, part.to - piece.startMs + (part.index.includes(tl.words.length - 1) ? linger : Math.min(linger, 100)));
    return n ? piece : Object.assign(tl, piece);
  });
}
