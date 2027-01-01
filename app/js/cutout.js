/********************************************************************
 * THE PERSON WITHOUT THE BACKGROUND: what is behind somebody is blurred, replaced or taken away, and a title can stand
 * behind them, all without a green screen. Each recording is looked at once (see vision.js), and where the person is in
 * every picture of it is kept next to it. The preview and an export read the same outlines, so they look the same.
 *
 * A clip says what it has behind it: back ('keep', 'blur', 'color', 'image' or 'none'), backColor, backKey, backBlur.
 ********************************************************************/
const CUTOUT_KEY = 'cutout:';      // + the key of the recording: its outlines, among the files
const CUTOUT_PICTURE = 640;        // the long side of an outline
const CUTOUT_PHOTO = 1024;
const CUTOUT_LOOK = 256;           // the long side of what the model looks at first, before it follows the edges
const CUTOUT_PART = 15;            // outlines that are packed together
const CUTOUT_FPS = 30;
const CUTOUT_LONG_MS = 180000;     // more than this at once is looked at half as often
const CUTOUT_PARTS_KEPT = 10;      // unpacked ones: about 3 MB each
const CUTOUT_SAVE_EVERY = 40;
const cutouts = new Map();         // media key -> { head, blob } | { loading }. head: { w, h, first, step, parts: { n: [from, size] } }
const cutoutParts = new Map();     // `media key:part` -> Uint8Array, or a promise of it
const lastOutline = new Map();     // clip id -> { data, at, head }: shown for a moment, until the right one is there

const replacesBack = (c) => (c.back === 'color' || c.back === 'image' || c.back === 'none') && (c.type === 'image' || c.type === 'video');
const changesBack = (c) => replacesBack(c) || (c.back === 'blur' && (c.type === 'image' || c.type === 'video'));

/** The clips of which the person has to be known: for what is behind them, or for a title that stands there. Green screen says it by itself. */
function clipsToCutOut(p) {
  const behind = (p.textLayers || []).filter(tl => tl.behind && tl.text);
  const main = new Set(mainClips(p));
  return (p.clips || []).filter(c => (c.type === 'image' || c.type === 'video') && !c.chromaKey && !missingMedia.has(mediaKeyOf(c)) &&
    (changesBack(c) || (main.has(c) && behind.some(tl => tl.startMs < c.startMs + c.durationMs && tl.startMs + tl.durationMs > c.startMs))));
}

/********************************************************************
 * THE OUTLINES OF A RECORDING
 ********************************************************************/
const outlineAt = (head, ms) => (head.step ? Math.max(0, Math.floor((ms - head.first) / head.step + 1e-3)) : 0);

/** Gets what is known about a recording from the files, once. */
function loadCutout(key) {
  if (cutouts.has(key)) return cutouts.get(key).loading || Promise.resolve();
  const loading = mediaBlob(CUTOUT_KEY + key).then(async (blob) => {
    let known = { head: null, blob: null };
    try {
      if (blob) {
        const size = new DataView(await blob.slice(0, 4).arrayBuffer()).getUint32(0);
        const head = JSON.parse(await blob.slice(4, 4 + size).text());
        if (head.w > 0 && head.h > 0 && head.w * head.h < 4e6 && head.step >= 0 && head.parts) known = { head, blob };
      }
    } catch (e) { /* damaged: it is looked at again */ }
    cutouts.set(key, known);
    redrawWhenIdle();
  });
  cutouts.set(key, { head: null, blob: null, loading });
  return loading;
}

function forgetCutout(key) {
  cutouts.delete(key);
  [...cutoutParts.keys()].forEach((k) => { if (k.startsWith(key + ':')) cutoutParts.delete(k); });
}

/** The parts of a recording that a clip shows and that were not looked at yet: [part]. */
function missingParts(c) {
  const known = cutouts.get(mediaKeyOf(c));
  if (!known || !known.head) return null; // nothing is known
  const [from, to] = shownPart(c);
  const last = outlineAt(known.head, Math.max(from, Math.min(to, sourceLengthMs(c) - 20)));
  const out = [];
  for (let n = Math.floor(outlineAt(known.head, from) / CUTOUT_PART); n <= Math.floor(last / CUTOUT_PART); n++) if (!known.head.parts[n]) out.push(n);
  return out;
}

const isCutOut = (c) => !!c.chromaKey || (missingParts(c) || [0]).length === 0;

/** The clips of a project that still have to be looked at. Waits until what is kept is known. */
async function clipsNotCutOut(p) {
  const clips = clipsToCutOut(p);
  await Promise.all(clips.map(c => loadCutout(mediaKeyOf(c))));
  return clips.filter(c => !isCutOut(c));
}

/** Whether the person can be drawn without the background, as far as is known at this moment. */
const isCutOutNow = (c) => { const known = cutouts.get(mediaKeyOf(c)); if (!known) loadCutout(mediaKeyOf(c)); return !!(known && known.head && known.blob); };

async function squeeze(data, Way) {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new Way('deflate-raw'))).arrayBuffer());
}

/** Outlines that follow each other, packed: 32 steps are enough for an edge, and most of it is the same as in the one before. */
function packOutlines(list) {
  const size = list[0].length;
  const all = new Uint8Array(size * list.length);
  list.forEach((one, i) => { for (let j = 0; j < size; j++) all[i * size + j] = ((one[j] >> 3) - (i ? list[i - 1][j] >> 3 : 0)) & 31; });
  return squeeze(all, CompressionStream);
}

async function unpackOutlines(blob, size) {
  const all = await squeeze(blob, DecompressionStream);
  for (let j = size; j < all.length; j++) all[j] = (all[j] + all[j - size]) & 31;
  for (let j = 0; j < all.length; j++) all[j] = Math.round(all[j] * 255 / 31);
  return all;
}

/** One part, unpacked: the outlines themselves if they are at hand, or else a promise of them. Null if there is none. */
function outlinePart(key, n) {
  const known = cutouts.get(key);
  const place = known && known.head && known.head.parts[n];
  if (!place) return null;
  const id = `${key}:${n}`;
  let part = cutoutParts.get(id);
  if (!part) {
    part = unpackOutlines(known.blob.slice(place[0], place[0] + place[1]), known.head.w * known.head.h).then((all) => {
      if (cutoutParts.get(id) === part) cutoutParts.set(id, all);
      redrawWhenIdle();
      return all;
    }, () => null);
  }
  cutoutParts.delete(id); // the last one that was used is the last one to go
  cutoutParts.set(id, part);
  for (const old of cutoutParts.keys()) {
    if (cutoutParts.size <= CUTOUT_PARTS_KEPT) break;
    cutoutParts.delete(old);
  }
  return part;
}

/** The outline for a moment of a recording, on a small canvas: solid where the person is. Null if it isn't known. */
let outlineCanvas = null;
let outlineShown = '';
function outlineOf(c, sourceMs) {
  const key = mediaKeyOf(c);
  const known = cutouts.get(key);
  if (!known) { loadCutout(key); return null; }
  if (!known.head) return null;
  const { head } = known;
  const i = outlineAt(head, c.type === 'image' ? 0 : sourceMs);
  const n = Math.floor(i / CUTOUT_PART);
  const data = outlinePart(key, n);
  if (data && !exportPictures) outlinePart(key, n + (c.reversed ? -1 : 1)); // it is needed next
  let now = { data, at: i % CUTOUT_PART, head };
  if (data instanceof Uint8Array) lastOutline.set(c.id, now);
  else if (!data || !(now = lastOutline.get(c.id)) || now.head !== head) return null;
  const size = head.w * head.h;
  const at = Math.min(now.at, now.data.length / size - 1) * size;
  if (!outlineCanvas) outlineCanvas = document.createElement('canvas');
  const id = `${key} ${n} ${at} ${now.data === data}`;
  if (outlineShown === id && outlineCanvas.width === head.w && outlineCanvas.height === head.h) return outlineCanvas;
  if (outlineCanvas.width !== head.w || outlineCanvas.height !== head.h) { outlineCanvas.width = head.w; outlineCanvas.height = head.h; }
  const ctx = outlineCanvas.getContext('2d');
  const img = ctx.createImageData(head.w, head.h);
  for (let j = 0; j < size; j++) img.data[j * 4 + 3] = now.data[at + j];
  ctx.putImageData(img, 0, 0);
  outlineShown = id;
  return outlineCanvas;
}

/** Waits for the outlines that a frame needs, so that an export never draws without them. */
async function outlinesReady(p, clips) {
  const needed = new Set(clipsToCutOut(p).map(c => c.id));
  for (const { c, localMs } of clips) {
    if (!needed.has(c.id)) continue;
    const key = mediaKeyOf(c);
    await loadCutout(key);
    const { head } = cutouts.get(key);
    if (head) await outlinePart(key, Math.floor(outlineAt(head, c.type === 'image' ? 0 : clipSourceMs(c, localMs)) / CUTOUT_PART));
  }
}

/********************************************************************
 * LOOKING AT THE RECORDINGS
 ********************************************************************/
/** Puts new parts with those that are kept: one file with a short list at its start. */
async function keepOutlines(key, head, parts) {
  const known = cutouts.get(key) || {};
  const all = new Map(Object.entries((known.head && known.head.parts) || {}).map(([n, [from, size]]) => [n, known.blob.slice(from, from + size)]));
  parts.forEach((data, n) => all.set(String(n), new Blob([data])));
  const places = (start) => { let at = start; return Object.fromEntries([...all].map(([n, blob]) => { const place = [at, blob.size]; at += blob.size; return [n, place]; })); };
  // The places are counted from the end of the list, whose own length depends on them: it gets a fixed room.
  const room = JSON.stringify({ ...head, parts: places(1e12) }).length + 64;
  const text = JSON.stringify({ ...head, parts: places(4 + room) }).padEnd(room);
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, room);
  const blob = new Blob([length, text, ...all.values()], { type: 'application/octet-stream' });
  cutouts.set(key, { head: JSON.parse(text), blob });
  registerMedia(CUTOUT_KEY + key, blob);
  await saveMediaBlob(CUTOUT_KEY + key, blob);
}

/** How often a video shows a new picture, and when its first one is: { first, step }, in milliseconds. */
async function rhythmOf(key) {
  const ME = await loadMediaEngine();
  const input = new ME.Input({ source: new ME.BlobSource(await mediaBlob(key)), formats: [ME.MP4, ME.QTFF, ME.WEBM, ME.MATROSKA] });
  try {
    const track = await openTrack(input, 'video');
    const { averagePacketRate: rate } = await track.computePacketStats(120);
    return { first: await track.getFirstTimestamp() * 1000, step: 1000 / Math.max(5, rate > 0 ? rate : CUTOUT_FPS) };
  } catch (e) {
    return { first: 0, step: 1000 / 25 };
  } finally { input.dispose(); }
}

/** Finds the person in everything that these clips show. What was found before is not looked at again, and what is done stays if it is stopped. */
async function cutOutPeople(clips, { signal, onProgress = () => {} } = {}) {
  const files = new Map(); // media key -> { type, missing: Set of parts }
  let length = 0;
  for (const c of clips) {
    const key = mediaKeyOf(c);
    await loadCutout(key);
    const known = cutouts.get(key);
    if (!known.head) {
      if (!await mediaBlob(key)) throw new SpeechError('visionUnreadable');
      const { first, step } = c.type === 'image' ? { first: 0, step: 0 } : await rhythmOf(key);
      const shown = clips.filter(x => mediaKeyOf(x) === key).reduce((sum, x) => sum + shownPart(x)[1] - shownPart(x)[0], 0);
      let every = step;
      while (every && (every < 1000 / CUTOUT_FPS - 1 || (shown > CUTOUT_LONG_MS && every < 1000 / 16))) every += step;
      cutouts.set(key, { head: { w: 0, h: 0, first, step: every, parts: {} }, blob: null });
    }
    const file = files.get(key) || { type: c.type, missing: new Set() };
    missingParts(c).forEach(n => file.missing.add(n));
    files.set(key, file);
  }
  files.forEach((f) => { length += f.missing.size; });
  let done = 0;
  for (const [key, { type, missing }] of files) {
    const { head } = cutouts.get(key);
    const parts = [...missing].sort((a, b) => a - b);
    const numbers = type === 'image' ? [0] : parts.flatMap(n => Array.from({ length: CUTOUT_PART }, (_, i) => n * CUTOUT_PART + i));
    if (!parts.length) continue;
    let found = new Map();
    const keep = async () => { if (found.size) { const now = found; found = new Map(); await keepOutlines(key, head, now); } };
    try {
      let list = [];
      let i = 0;
      const times = numbers.map(n => head.first + (n + 0.5) * head.step);
      for await (const { canvas } of picturesOf(key, type, times, type === 'image' ? CUTOUT_PHOTO : CUTOUT_PICTURE)) {
        const { width, height } = canvas;
        Object.assign(head, { w: width, h: height });
        const starts = !i || numbers[i] !== numbers[i - 1] + 1;
        const look = Math.min(1, CUTOUT_LOOK / Math.max(width, height));
        let outline;
        for (let again = starts ? 2 : 0; again >= 0; again--) { // it is surer of a picture when it has seen one before it
          const pixels = pixelsOf(canvas);
          outline = await VisionEngine.run('cutOut', { pixels, width, height, first: starts && again === 2, look }, signal, [pixels]);
        }
        list.push(outline);
        i++;
        if (list.length === CUTOUT_PART || i === numbers.length) {
          found.set(Math.floor(numbers[i - 1] / CUTOUT_PART), await packOutlines(list));
          list = [];
          done++;
          if (found.size >= CUTOUT_SAVE_EVERY) await keep();
        }
        onProgress((done + list.length / CUTOUT_PART) / length);
      }
      if (i < numbers.length) throw new SpeechError('visionUnreadable');
    } finally {
      await keep();
      if (!cutouts.get(key).blob) cutouts.delete(key); // nothing was found out
    }
  }
}

/** Looks at what is missing in a project, in the background. */
async function runCutOut(p) {
  if (longWorkNow) { showLongWork(); return; }
  await longWork(p, t('cutoutTitle'), (problem) => { closeModal(); if (problem) showToast(problem); }, async ({ signal, step }) => {
    step('load');
    await loadVision('person', signal);
    step('person');
    for (let clips = await clipsNotCutOut(p); clips.length; clips = await clipsNotCutOut(p)) { // more may be asked for meanwhile
      await cutOutPeople(clips, { signal, onProgress: done => step('person', done) });
    }
    return t('cutoutDone');
  });
  refreshEditorUI();
}

/** After a choice that needs it: starts to look, if that wasn't done and nothing else is going on. */
async function cutOutSoon() {
  const p = activeProject();
  if (!longWorkNow && (await clipsNotCutOut(p)).length && !longWorkNow && activeProject() === p) runCutOut(p);
}

/** Says under a control what has to be done before it can be seen. */
function addCutoutState(body, clips) {
  if (!clips.length) return;
  clips.forEach(c => loadCutout(mediaKeyOf(c)));
  const missing = clips.filter(c => !isCutOut(c));
  if (!missing.length) return;
  hint(body, t('cutoutNeeded'), 'notice');
  const go = makeButton('btn block', `${icon('user-round')}<span>${t('cutoutStart')}</span>`, () => runCutOut(activeProject()));
  go.id = 'btnCutOut';
  body.appendChild(go);
}

/********************************************************************
 * DRAWING
 ********************************************************************/
const BACK_PX = 360; // the short side of the blurred back: always the same, so the preview and an export look the same
const backSheets = [];
function backSheet(i, w, h) {
  const sheet = backSheets[i] = backSheets[i] || document.createElement('canvas');
  if (sheet.width !== w || sheet.height !== h) { sheet.width = w; sheet.height = h; }
  const ctx = sheet.getContext('2d');
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

/** What is behind the person, out of focus. They are left out before it is blurred, or they would shine through around themselves. */
function blurredBack(media, outline, strength) {
  const [mw, mh] = sizeOfMedia(media);
  const k = Math.min(1, BACK_PX / Math.min(mw, mh));
  const [w, h] = [Math.max(1, Math.round(mw * k)), Math.max(1, Math.round(mh * k))];
  const blur = Math.max(0.5, BACK_PX * 0.07 * strength);
  const behind = backSheet(0, w, h);
  behind.drawImage(media, 0, 0, w, h);
  behind.globalCompositeOperation = 'destination-out';
  behind.filter = 'blur(2px)';
  for (let i = 0; i < 3; i++) behind.drawImage(outline, 0, 0, w, h);
  const out = backSheet(1, w, h);
  out.filter = `blur(${blur.toFixed(2)}px)`;
  for (let i = 0; i < 6; i++) out.drawImage(behind.canvas, 0, 0, w, h); // again and again, until it is solid there too
  out.globalCompositeOperation = 'destination-over';
  out.drawImage(media, 0, 0, w, h);
  out.filter = 'none';
  out.drawImage(media, 0, 0, w, h);
  return out.canvas;
}

/** The picture of a clip with its person cut out, and what it should have behind them. The media itself if the person isn't known. */
function withoutBack(c, sourceMs, media, W, H, alone) {
  const outline = outlineOf(c, media.currentTime >= 0 ? media.currentTime * 1000 : sourceMs);
  if (!outline) return alone ? null : media;
  const [mw, mh] = sizeOfMedia(media);
  const k = Math.min(1, Math.max(W / mw, H / mh) * chromaScale * Math.max(1, c.scale || 1)); // no larger than it is shown
  const [w, h] = [Math.max(1, Math.round(mw * k)), Math.max(1, Math.round(mh * k))];
  const back = !alone && c.back === 'blur' ? blurredBack(media, outline, c.backBlur ?? 0.5) : null;
  const ctx = backSheet(2, w, h);
  ctx.drawImage(media, 0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(outline, 0, 0, w, h);
  if (back) {
    ctx.globalCompositeOperation = 'destination-over';
    ctx.drawImage(back, 0, 0, w, h);
  }
  return ctx.canvas;
}

/** The color or the picture that a clip has instead of its own background. It fills the frame and stays still while the person is moved. */
function drawNewBack(ctx, c, W, H) {
  if (c.back === 'color') {
    ctx.fillStyle = c.backColor || '#101827';
    ctx.fillRect(0, 0, W, H);
  } else if (c.back === 'image') {
    const picture = c.backKey && clipImage({ imgKey: c.backKey });
    if (!picture) { ctx.fillStyle = '#101827'; ctx.fillRect(0, 0, W, H); return; }
    const [mw, mh] = sizeOfMedia(picture);
    const k = Math.max(W / mw, H / mh);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    ctx.drawImage(picture, (W - mw * k) / 2, (H - mh * k) / 2, mw * k, mh * k);
    ctx.restore();
  }
}

/**
 * Titles behind the speaker: draws them over the frame as it is, and then the people of the main track again, just as
 * they were drawn. Returns whether it could: when nobody is known, the titles are drawn in front like all others.
 */
function drawBehindPeople(ctx, { active, prev }, timeMs, W, H, drawTitles) {
  const known = (c) => !!c && (c.type === 'image' || c.type === 'video') && (c.chromaKey || !!outlineOf(c, clipSourceMs(c, timeMs - c.startMs)));
  if (!known(active)) return false;
  onSheet(ctx, (own) => {
    const tr = active.transitionIn || 'none';
    const k = prev ? Math.max(0, Math.min(1, (timeMs - active.startMs) / (active.transitionMs || 600))) : 1;
    const person = (c) => () => { if (known(c)) drawPersonOnly(own, c, timeMs - c.startMs, W, H); };
    if (!prev) person(active)();
    else if (tr === 'dip' || tr === 'flash') person(k < 0.5 ? prev : active)();
    else {
      own.save();
      own.globalAlpha = 1 - k;
      person(prev)();
      own.restore();
      drawTransition(own, tr, k, () => {}, person(active), W, H);
    }
    own.setTransform(1, 0, 0, 1, 0, 0);
    own.globalAlpha = 1;
    own.globalCompositeOperation = 'source-in';
    own.drawImage(ctx.canvas, 0, 0);
  }, (out, sheet) => {
    out.save();
    out.setTransform(out.canvas.width / W, 0, 0, out.canvas.height / H, 0, 0);
    drawTitles(out);
    out.restore();
    out.drawImage(sheet, 0, 0);
  });
  return true;
}
