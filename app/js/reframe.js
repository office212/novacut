/********************************************************************
 * FOLLOWING THE SPEAKER: a wide recording in a narrow frame. Faces are looked for about twice a second, the one that
 * matters is followed through each shot, and the frame stays still until that face really moves: then it glides there.
 * What comes out are ordinary keyframes, which can be moved and removed on the timeline.
 ********************************************************************/
const FACE_PICTURE = 640;
const FACE_STEP_MS = 500;
const FACE_LOOKS_MAX = 4000;  // in a talk of hours, it looks less often
const SHOT_CHANGE = 34;       // how different two pictures are, of 255, when the camera was changed between them
const GLIDE_MS = 700;
const STILL_MS = 1100;        // a face that is away for less than this is not followed
const facesSeen = new Map();  // media key -> what was found in it: { from, to, shape, samples, cuts }

/** A tiny gray picture, to tell whether two moments show the same place. */
function thumbOf(canvas) {
  const tiny = thumbOf.canvas = thumbOf.canvas || Object.assign(document.createElement('canvas'), { width: 24, height: 16 });
  const ctx = tiny.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, 24, 16);
  const { data } = ctx.getImageData(0, 0, 24, 16);
  return Float32Array.from({ length: 24 * 16 }, (_, i) => 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
}
const apart = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;

/** How far a face went from one moment to another, in widths of it, or Infinity if it can't be the same. */
const faceWent = (a, b) => (b.w / a.w < 2 && a.w / b.w < 2 ? Math.hypot((b.x - a.x) / a.w, (b.y - a.y) / a.h) : Infinity);
const sameFace = (a, b) => faceWent(a, b) < 1.6;

/** Looks for faces between two moments of a recording: { shape, samples: [{ ms, faces }], cuts: [ms] }. */
async function lookForFaces(key, type, fromMs, toMs, { signal, onProgress = () => {} } = {}) {
  const known = facesSeen.get(key);
  if (known && known.from <= fromMs && known.to >= toMs) return known;
  const step = Math.max(FACE_STEP_MS, (toMs - fromMs) / FACE_LOOKS_MAX);
  const times = type === 'image' ? [0] : Array.from({ length: Math.max(1, Math.ceil((toMs - fromMs) / step)) }, (_, i) => Math.round(fromMs + i * step));
  const samples = [];
  const changes = [];
  let before = null;
  let shape = 16 / 9;
  for await (const { ms, canvas, width, height } of picturesOf(key, type, times, FACE_PICTURE)) {
    if (signal && signal.aborted) throw stopped();
    shape = width / height;
    const thumb = thumbOf(canvas);
    const faces = await facesIn(canvas, signal);
    const other = before ? apart(before.thumb, thumb) : 0;
    const gone = before && before.faces.length && faces.length && !faces.some(f => before.faces.some(b => sameFace(b, f)));
    if (other > SHOT_CHANGE || (gone && other > SHOT_CHANGE * 0.25)) changes.push([before, { ms, thumb }]);
    before = { ms, thumb, faces };
    samples.push({ ms, faces });
    onProgress(samples.length / times.length);
  }
  // Where exactly the camera was changed: halfway again and again, until it is a few hundredths of a second.
  const cuts = [];
  for (let [a, b] of changes) {
    const all = apart(a.thumb, b.thumb);
    while (b.ms - a.ms > 30) {
      const ms = Math.round((a.ms + b.ms) / 2);
      let thumb = null;
      for await (const { canvas } of picturesOf(key, type, [ms], FACE_PICTURE)) thumb = thumbOf(canvas);
      if (!thumb) break;
      if (apart(a.thumb, thumb) <= apart(b.thumb, thumb)) a = { ms, thumb }; else b = { ms, thumb };
    }
    // A change that came bit by bit, and wasn't large, was somebody who walks.
    if (all > SHOT_CHANGE || apart(a.thumb, b.thumb) > all * 0.6) cuts.push(b.ms);
  }
  const seen = { from: fromMs, to: toMs, shape, samples, cuts };
  facesSeen.set(key, seen);
  return seen;
}

/** Faces that are the same one, by where they are: [[{ i, face }]]. */
function faceTracks(samples) {
  const tracks = [];
  samples.forEach(({ faces }, i) => {
    const free = new Set(faces);
    tracks.filter(tr => i - tr.at(-1).i <= 4).sort((a, b) => b.length - a.length).forEach((tr) => {
      const last = tr.at(-1).face;
      const near = [...free].filter(face => sameFace(last, face)).map(face => ({ face, far: faceWent(last, face) })).sort((a, b) => a.far - b.far)[0];
      if (!near) return;
      tr.push({ i, face: near.face });
      free.delete(near.face);
    });
    free.forEach(face => tracks.push([{ i, face }]));
  });
  return tracks;
}

/** Which face to follow in each sample of a shot, or null where there is none. follow: 'main', or the one on the 'left' or on the 'right'. */
function chooseFaces(samples, follow) {
  const sum = (tr, of) => tr.reduce((s, x) => s + of(x.face), 0);
  const weight = (tr) => sum(tr, f => f.sure * Math.sqrt(f.w * f.h));
  let tracks = faceTracks(samples).sort((a, b) => weight(b) - weight(a));
  if (!tracks.length) return samples.map(() => null);
  if (follow !== 'main') {
    // Only faces that are there for a while, and not small ones far behind.
    const real = tracks.filter(tr => weight(tr) > weight(tracks[0]) * 0.25);
    const middle = (tr) => sum(tr, f => f.x) / tr.length;
    const first = real.sort((a, b) => (follow === 'left' ? 1 : -1) * (middle(a) - middle(b)))[0];
    tracks = [first, ...tracks.filter(tr => tr !== first)];
  }
  const out = samples.map(() => null);
  // The first one wherever it is, also in the short while that it turns away; then the next, where nobody is followed yet.
  tracks.forEach((tr, rank) => {
    if (rank && tr.length < 3 && samples.length > 3) return;
    if (rank && tr.some(({ i }) => out[i])) return;
    tr.forEach(({ i, face }, n) => {
      const next = tr[n + 1];
      for (let j = i; j < (next ? next.i : i + 1); j++) out[j] = out[j] || face;
    });
  });
  return out;
}

const middleOf = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/**
 * Where the frame looks: [{ ms, x, y, jump, glideMs }], from each moment on, in parts of the picture. It stays where it is as
 * long as the face is within `room` of it, which is a part of the picture too. jump: the camera was changed there.
 */
function steadyPath({ samples, cuts }, follow, room) {
  const points = [];
  const edges = [-Infinity, ...cuts, Infinity];
  for (let shot = 0; shot < edges.length - 1; shot++) {
    const part = samples.filter(s => s.ms >= edges[shot] && s.ms < edges[shot + 1]);
    if (!part.length) continue;
    const chosen = chooseFaces(part, follow);
    const seen = part.map((s, i) => ({ ms: s.ms, face: chosen[i] })).filter(s => s.face);
    const startMs = shot ? edges[shot] : part[0].ms;
    if (!seen.length) { points.push({ ms: startMs, x: 0.5, y: 0.5, jump: true, empty: true }); continue; }
    const place = (from) => { // where the face is over the next moments
      const near = seen.slice(from, from + 5).filter(s => s.ms - seen[from].ms < 2200);
      return { x: middleOf(near.map(s => s.face.x)), y: middleOf(near.map(s => s.face.y)) };
    };
    let now = { ms: startMs, ...place(0), jump: true };
    points.push(now);
    let away = -1;
    seen.forEach((s, i) => {
      if (Math.abs(s.face.x - now.x) <= room.x && Math.abs(s.face.y - now.y) <= room.y) { away = -1; return; }
      if (away < 0) away = i;
      const long = s.ms - seen[away].ms;
      const far = Math.abs(s.face.x - now.x) > room.x * 2.2; // nearly out of the frame: it can't wait
      if (long < STILL_MS && !far && i < seen.length - 1) return;
      // It starts with them, and is there when they are.
      const to = place(away);
      const began = away && seen[away].ms - seen[away - 1].ms < 1500 ? seen[away - 1].ms : seen[away].ms;
      const there = seen.slice(away).find(f => Math.abs(f.face.x - to.x) <= room.x * 0.7 && Math.abs(f.face.y - to.y) <= room.y) || seen[away];
      const ms = Math.max(now.ms + GLIDE_MS, began);
      now = { ms, ...to, glideMs: Math.max(GLIDE_MS, Math.min(3000, there.ms - ms)) };
      points.push(now);
      away = -1;
    });
  }
  return points;
}

/** How much of a picture is seen in the frame, in parts of it: { x, y }. */
function seenPart(p, shape, zoom) {
  const frame = p.outW / p.outH;
  return frame < shape ? { x: frame / shape / zoom, y: 1 / zoom } : { x: 1 / zoom, y: shape / frame / zoom };
}

/** The clips that can follow a face: those of the main track with a picture of their own. */
const followable = (p) => mainClips(p).filter(c => (c.type === 'video' || c.type === 'image') && !missingMedia.has(mediaKeyOf(c)));

/** The part of the file that a clip shows: [from, to]. */
function shownPart(c) {
  const from = c.type === 'image' ? 0 : c.srcStartMs || 0;
  return [from, c.type === 'image' || c.freezeFrame ? from + 1 : from + c.durationMs * (c.speed || 1)];
}

/** What followFace needs for a clip, from the path through its recording: its points, by the time inside the clip. */
function pointsOfClip(c, path) {
  const [from, to] = shownPart(c);
  const speed = c.speed || 1;
  const first = path.findLast(pt => pt.ms <= from) || path[0];
  const parts = [{ ...first, ms: from }, ...path.filter(pt => pt.ms > from && pt.ms < to)];
  const spans = parts.map((pt, i) => ({ x: pt.x, y: pt.y, fromMs: pt.ms, toMs: i + 1 < parts.length ? parts[i + 1].ms : to, glideMs: pt.glideMs, jump: !!pt.jump, next: i + 1 < parts.length && !!parts[i + 1].jump }));
  if (c.reversed) spans.reverse().forEach((s) => { [s.fromMs, s.toMs] = [from + to - s.toMs, from + to - s.fromMs]; s.jump = s.next; });
  return spans.map((s, i) => ({
    offsetMs: Math.max(0, Math.min(c.durationMs, Math.round((s.fromMs - from) / speed))), x: Math.round(s.x * 1000) / 1000, y: Math.round(s.y * 1000) / 1000, ...(i && s.jump ? { jump: true } : i && s.glideMs && !c.reversed ? { glideMs: Math.round(s.glideMs / speed) } : {})
  }));
}

/**
 * Follows the speaker in a project, which can be a draft: gives the steps to do and how many clips had no face in them.
 * format: the new shape of the picture, or nothing to keep the one it has.
 */
async function followSteps(p, { format, follow = 'main', zoom = 1, clipIds = null }, { signal, onProgress = () => {} } = {}) {
  const shaped = { ...p };
  if (format) [shaped.outW, shaped.outH] = FORMATS.find(([w, h]) => ratioString(w, h) === format);
  const clips = followable(p).filter(c => !clipIds || clipIds.includes(c.id));
  // The parts of each recording that are shown. Parts that are close to each other are looked at as one.
  const spans = [];
  clips.map(c => ({ key: mediaKeyOf(c), type: c.type, part: shownPart(c), c })).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.part[0] - b.part[0])).forEach(({ key, type, part: [from, to], c }) => {
    const last = spans.at(-1);
    if (last && last.key === key && from <= last.to + 5000) { last.to = Math.max(last.to, to); last.clips.push(c); } else spans.push({ key, type, from, to, clips: [c] });
  });
  const total = spans.reduce((sum, s) => sum + s.to - s.from + 500, 0);
  let done = 0;
  const steps = format && format !== ratioString(p.outW, p.outH) ? [{ operation: 'setFormat', args: { format } }] : [];
  let without = 0;
  for (const { key, type, from, to, clips: shown } of spans) {
    const seen = await lookForFaces(key, type, from, to, { signal, onProgress: k => onProgress((done + k * (to - from)) / total) });
    done += to - from + 500;
    const part = seenPart(shaped, seen.shape, zoom);
    const path = steadyPath(seen, follow, { x: part.x * 0.17, y: Math.max(part.y * 0.2, 0.06) });
    shown.forEach((c) => {
      const [a, b] = shownPart(c);
      if (!seen.samples.some(s => s.ms >= a - FACE_STEP_MS && s.ms <= b && s.faces.length)) without++;
      steps.push({ operation: 'followFace', args: { clipId: c.id, shape: Math.round(seen.shape * 10000) / 10000, points: pointsOfClip(c, path), zoom } });
    });
  }
  return { steps, clips: clips.length, without };
}

/** The same as a part of an automatic edit: only where the frame is narrow and there is somebody to follow. Gives the steps, none if it can't. */
async function followIfNarrow(p, signal) {
  if (p.outW >= p.outH * 1.2 || !followable(p).some(c => c.type === 'video')) return [];
  try {
    await loadVision('faces', signal);
    const { steps, clips, without } = await followSteps(p, {}, { signal });
    return without < clips ? steps : [];
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    console.info('NovaCut: nobody is followed:', e.message);
    return [];
  } finally {
    if (!longWorkNow) VisionEngine.stop();
  }
}

const reframeChoice = { follow: 'main', zoom: 1 };

/** The dialog: which shape, whom to follow, and how close. */
function openReframeModal(problem) {
  pausePlayback();
  if (longWorkNow) { showLongWork(); return; }
  const p = activeProject();
  let format = p.outW > p.outH ? '9:16' : ratioString(p.outW, p.outH);
  openModal(t('reframeTitle'), (body) => {
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      hint(body, t('reframeIntro'));
      if (typeof problem === 'string') hint(body, problem, 'notice').setAttribute('role', 'alert');
      if (!followable(p).length) { hint(body, t('reframeNothing'), 'notice'); return; }
      addSegmented(addGroup(body, t('ratioBtn')), FORMATS.map(([w, h]) => [ratioString(w, h), `<span dir="ltr">${ratioString(w, h)}</span>`]), format, (f) => { format = f; draw(); }).id = 'reframeFormats';
      addSegmented(addGroup(body, t('reframeWho')), ['main', 'left', 'right'].map(x => [x, t('reframe_' + x)]), reframeChoice.follow, (x) => { reframeChoice.follow = x; draw(); }).id = 'reframeWho';
      addSegmented(addGroup(body, t('reframeZoom')), [[1, t('reframe_wide')], [1.25, t('reframe_closer')], [1.6, t('reframe_close')]].map(([v, name]) => [String(v), name]), String(reframeChoice.zoom), (v) => { reframeChoice.zoom = Number(v); draw(); }).id = 'reframeZoom';
      const go = makeButton('btn primary block large', `${icon('crosshair')}<span>${t('reframeStart')}</span>`, () => runReframe(p, { format, ...reframeChoice }));
      go.id = 'btnReframeStart';
      body.appendChild(go);
      hint(body, t('reframeHint'));
    });
    draw();
  });
}

async function runReframe(p, how) {
  const work = longWork(p, t('reframeTitle'), openReframeModal, async ({ signal, step }) => {
    step('load');
    await loadVision('faces', signal);
    step('faces');
    const { steps, clips, without } = await followSteps(p, how, { signal, onProgress: done => step('faces', done) });
    await exportEnds();
    if (!state.projects.includes(p)) return null;
    const draft = draftEdit(p); // the clips may have changed meanwhile: what can't be done any more is left out
    steps.forEach(x => draft.do(x.operation, x.args));
    const change = draft.commit(['Followed the speaker', 'מעקב אחרי הדובר']);
    if (!change) return t('reframeSame');
    return without === clips ? t('reframeNoFace') : without ? t('reframeSomeFace').replace('{n}', without) : t('reframeDone');
  });
  showLongWork();
  await work;
}
