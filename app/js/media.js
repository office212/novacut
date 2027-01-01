/********************************************************************
 * MEDIA: imported files, their players, and where a clip is in its source
 ********************************************************************/
const uploadedImages = {};        // media key -> Image
const clipVideos = new Map();     // clip id -> { key, el, target }. One player per clip, so two parts of the same file never fight over it.
const mediaUrls = new Map();      // media key -> Promise of an object URL
const sessionBlobs = new Map();   // media key -> File imported in this session (works even if saving it failed)
const sessionAssets = new Map();  // media key -> { kind, name, durationMs } of a file imported in this session, and { imgData } of one the browser wouldn't store
const missingMedia = new Set();   // media keys we looked for and did not find
const pendingImages = new Set();
let _chromaCanvas = null;
let _chromaCtx = null;

function mediaKeyOf(item) {
  return (item && (item.mediaKey || item.imgKey)) || null;
}

function registerMedia(key, blob, facts) {
  sessionBlobs.set(key, blob);
  if (facts) sessionAssets.set(key, facts);
  missingMedia.delete(key);
}

async function mediaBlob(key) {
  return sessionBlobs.get(key) || await MediaDB.get(key);
}

function mediaUrl(key) {
  if (!mediaUrls.has(key)) {
    mediaUrls.set(key, mediaBlob(key).then((blob) => {
      if (blob) return URL.createObjectURL(blob);
      mediaUrls.delete(key);
      missingMedia.add(key);
      redrawWhenIdle();
      return null;
    }));
  }
  return mediaUrls.get(key);
}

function redrawWhenIdle() {
  paintProjectCovers();
  if (state.view === 'editor' && !state.playing && !exportInProgress) renderPreviewFrame();
}

/** Is this media used by a project, or could undo/redo bring it back? */
function isMediaKeyUsed(key) {
  if (!key) return false;
  if (key.startsWith(CUTOUT_KEY)) return isMediaKeyUsed(key.slice(CUTOUT_KEY.length)); // the outlines of a recording stay with it
  const inProject = (state.projects || []).some(proj =>
    (proj.clips || []).some(c => c.imgKey === key || c.mediaKey === key || c.backKey === key) ||
    (proj.audioTracks || []).some(a => a.mediaKey === key) || (proj.notes || []).some(n => n.voiceKey === key) || takesOf(proj).some(x => x.mediaKey === key)
  );
  return inProject || state.brands.some(kit => kit.logoKey === key) || reviewNeeds(key) || state.undoStack.concat(state.redoStack).some(step => step.json.includes(`"${key}"`));
}

function deleteUnusedMediaKey(key) {
  if (!key || isMediaKeyUsed(key)) return;
  clipVideos.forEach((entry, clipId) => { if (entry.key === key) releaseClipVideo(clipId); });
  if (mediaUrls.has(key)) {
    mediaUrls.get(key).then((url) => { if (url) URL.revokeObjectURL(url); });
    mediaUrls.delete(key);
  }
  delete uploadedImages[key];
  delete uploadedAudioBuffers[key];
  delete audioPeaks[key];
  sessionBlobs.delete(key);
  sessionAssets.delete(key);
  MediaDB.del(key);
  if (key.startsWith(CUTOUT_KEY)) return;
  forgetCutout(key);
  sessionBlobs.delete(CUTOUT_KEY + key);
  MediaDB.del(CUTOUT_KEY + key);
}

/**
 * Deleting a clip keeps its file, so that Undo can bring it back. Files nothing uses any more are
 * removed here, at the next start, and only when no other tab has NovaCut open.
 */
function collectUnusedMedia() {
  if (!navigator.locks || !state.loadedCleanly) return Promise.resolve();
  return navigator.locks.request('novacut-open', { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    const keys = await MediaDB.keys();
    keys.filter(k => !sessionBlobs.has(k) && !String(k).startsWith(REVIEW_KEY) && !isPostFile(k)).forEach(deleteUnusedMediaKey);
  }).catch(() => {}).finally(() => {
    // Held until this tab closes.
    navigator.locks.request('novacut-open', { mode: 'shared' }, () => new Promise(() => {})).catch(() => {});
  });
}

/** How much of the source file there is to play, or Infinity for clips that are drawn. */
function sourceLengthMs(c) {
  return c.type === 'video' && c.sourceDurationMs > 0 ? c.sourceDurationMs : Infinity;
}

/** The longest this clip can be on the timeline before its source runs out. */
function maxClipDurationMs(c) {
  if (c.freezeFrame) return Infinity;
  return Math.max(100, Math.floor((sourceLengthMs(c) - (c.srcStartMs || 0)) / (c.speed || 1)));
}

/** Position in the source for a moment inside the clip, or after it, while the next one comes in. */
function clipSourceMs(c, localMs) {
  const start = c.srcStartMs || 0;
  if (c.freezeFrame) return start;
  const t = Math.max(0, localMs);
  const ms = start + (c.reversed ? c.durationMs - t : t) * (c.speed || 1);
  return Math.max(0, Math.min(sourceLengthMs(c) - 20, ms));
}

/**
 * Cuts `ms` of timeline time off one side of a clip and keeps the rest of the picture and sound
 * where it was. Negative values extend the clip.
 */
function trimSource(item, side, ms) {
  if (item.freezeFrame) return;
  const cutsSourceStart = item.reversed ? side === 'end' : side === 'start';
  if (cutsSourceStart) item.srcStartMs = Math.max(0, Math.round((item.srcStartMs || 0) + ms * (item.speed || 1)));
}

// Returns the decoded image for an uploaded clip, restoring it from IndexedDB or the copy inside the project.
function clipImage(c) {
  const key = c.imgKey;
  if (!key) return null;
  if (!uploadedImages[key] && c.imgData) {
    const img = new Image();
    img.onload = () => { redrawWhenIdle(); redrawTimelineSoon(); };
    img.src = c.imgData;
    uploadedImages[key] = img;
  }
  if (!pendingImages.has(key) && !missingMedia.has(key) && !(uploadedImages[key] && uploadedImages[key].fullSize)) {
    pendingImages.add(key);
    mediaUrl(key).then((url) => {
      if (!url) return;
      const img = new Image();
      img.fullSize = true;
      img.onload = () => { uploadedImages[key] = img; pendingImages.delete(key); redrawWhenIdle(); redrawTimelineSoon(); };
      img.onerror = () => { missingMedia.add(key); pendingImages.delete(key); redrawWhenIdle(); };
      img.src = url;
    });
  }
  const img = uploadedImages[key];
  return img && img.complete && img.naturalWidth ? img : null;
}

const VIDEOS_KEPT = 24; // players that are ready at once: many more than can be seen or are about to be

function videoEntry(c) {
  const key = mediaKeyOf(c);
  if (!key) return null;
  let entry = clipVideos.get(c.id);
  if (entry && entry.key === key) {
    if (clipVideos.size > VIDEOS_KEPT / 2) { clipVideos.delete(c.id); clipVideos.set(c.id, entry); } // the one used last is at the end
    return entry;
  }
  // A talk with its pauses cut out is hundreds of clips, and a browser has only so many players.
  for (const id of [...clipVideos.keys()].slice(0, Math.max(0, clipVideos.size - VIDEOS_KEPT + 1))) releaseClipVideo(id);
  entry = { key, el: null, target: -1 };
  clipVideos.set(c.id, entry);
  mediaUrl(key).then((url) => {
    if (!url || clipVideos.get(c.id) !== entry) return;
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.onloadedmetadata = () => seekVideo(entry, clipSourceMs(c, 0) / 1000);
    v.onloadeddata = redrawWhenIdle;
    v.onseeked = redrawWhenIdle;
    v.onerror = () => { missingMedia.add(key); redrawWhenIdle(); };
    v.src = url;
    entry.el = v;
  });
  return entry;
}

function seekVideo(entry, sec) {
  entry.target = sec;
  try { entry.el.currentTime = sec; } catch (e) {}
}

function videoReady(entry) {
  return !!(entry && entry.el && entry.el.readyState >= 2 && entry.el.videoWidth);
}

/** The player of a clip, moved to the wanted source time. Null while it is still loading. */
let videoLookOnly = false; // true while small pictures are drawn: they take the frame that is there and move nothing

function clipVideo(c, sourceMs) {
  const entry = videoEntry(c);
  if (!videoReady(entry)) return null;
  const v = entry.el;
  const sec = sourceMs / 1000;
  if (!videoLookOnly && v.paused && !v.seeking && Math.abs(v.currentTime - sec) > 0.03 && Math.abs(entry.target - sec) > 0.005) seekVideo(entry, sec);
  return v;
}

function releaseClipVideo(clipId) {
  const entry = clipVideos.get(clipId);
  clipVideos.delete(clipId);
  if (!entry || !entry.el) return;
  entry.el.onseeked = entry.el.onloadeddata = entry.el.onerror = null;
  entry.el.pause();
  entry.el.removeAttribute('src');
  entry.el.load();
}

function releaseOtherVideos(p) {
  const ids = new Set((p.clips || []).map(c => c.id));
  [...clipVideos.keys()].forEach((id) => { if (!ids.has(id)) releaseClipVideo(id); });
}

/** Loads the clips that are about to play and parks them on their first frame, so cuts are clean. */
function prepareUpcomingVideos(p, timeMs) {
  const total = videoDurationMs(p);
  (p.clips || []).forEach((c) => {
    if (c.type !== 'video') return;
    let wait = c.startMs - timeMs;
    if (wait < 0 && state.loopPlayback) wait += total;
    if (wait <= 0 || wait > 4000) return;
    const entry = videoEntry(c);
    if (!videoReady(entry) || !entry.el.paused) return;
    const sec = clipSourceMs(c, 0) / 1000;
    if (timeMs >= c.startMs && timeMs < c.startMs + c.durationMs) return;
    if (Math.abs(entry.target - sec) > 0.005 || Math.abs(entry.el.currentTime - sec) > 0.1) {
      if (!entry.el.seeking) seekVideo(entry, sec);
    }
  });
}

/** The photos that stand behind somebody, as clips. */
const picturesBehind = (p) => (p.clips || []).filter(c => c.back === 'image' && c.backKey).map(c => ({ type: 'image', imgKey: c.backKey }));
/** What has to be loaded before a frame is drawn from decoded pictures: the photos. */
const stillMediaOf = (p) => (p.clips || []).filter(c => c.type !== 'video').concat(picturesBehind(p));

/** Waits until every file of the project is loaded, so an export never records a half-loaded frame. */
async function loadProjectMedia(p, timeoutMs = 15000) {
  const loaded = () => {
    const clipsReady = (p.clips || []).concat(picturesBehind(p)).filter((c, i, all) => c.type !== 'video' || all.length <= VIDEOS_KEPT || i < VIDEOS_KEPT / 2).every((c) => { // the players of the rest come while it plays
      const key = mediaKeyOf(c);
      if (!key || missingMedia.has(key)) return true;
      if (c.type === 'video') return videoReady(videoEntry(c)) && !videoEntry(c).el.seeking;
      return c.type !== 'image' || !!clipImage(c);
    });
    const audioReady = (p.audioTracks || []).every((a) => {
      const key = soundKeyOf(a);
      if (!key || missingMedia.has(key)) return true;
      return !!soundBuffer(a);
    });
    return clipsReady && audioReady;
  };
  const end = performance.now() + timeoutMs;
  while (!loaded() && performance.now() < end) await new Promise(r => setTimeout(r, 40));
}

/** Length of a video file. Recordings made by browsers don't store it, so it has to be looked for. */
function readVideoDuration(vid) {
  if (isFinite(vid.duration) && vid.duration > 0) return Promise.resolve(vid.duration);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      vid.ondurationchange = null;
      resolve(isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 4);
    };
    const timer = setTimeout(done, 4000);
    vid.ondurationchange = () => { if (isFinite(vid.duration)) done(); };
    vid.currentTime = 1e7;
  });
}

function applyChromaKey(canvas, w, h) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const maxRB = r > b ? r : b;
    const diff = g - maxRB;
    if (g > 45 && diff > 16) {
      if (diff > 48) {
        d[i + 3] = 0;
      } else {
        const k = (diff - 16) / 32;
        d[i + 3] = Math.round(d[i + 3] * (1 - k));
        // Suppress green spill on semi-transparent edges
        d[i + 1] = Math.min(g, maxRB + 8);
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

/********************************************************************
 * IMPORTING FILES
 ********************************************************************/
function newMediaClip(type, file, extra) {
  return Object.assign({
    id: uid(), type, name: file.name,
    startMs: 0, srcStartMs: 0, durationMs: 3500, speed: 1, volume: 1, muted: false, scale: 1,
    brightness: 0, contrast: 1, saturation: 1, warmth: 0, opacity: 1,
    filter: 'none', transitionIn: 'fade', transitionMs: 600,
    reversed: false, freezeFrame: false, chromaKey: false, pip: false, splitMode: 'none', pipCorner: 0
  }, extra);
}

function loadElement(el, readyEvent, url) {
  return new Promise((resolve, reject) => {
    el['on' + readyEvent] = () => resolve(el);
    el.onerror = () => reject(new Error('unreadable'));
    el.src = url;
  });
}

/** A downscaled copy kept inside the project; only used when the browser refuses to store the file itself. */
function imageFallbackData(img) {
  const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(img.naturalWidth * k));
  cv.height = Math.max(1, Math.round(img.naturalHeight * k));
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', 0.85);
}

let onFilesPicked = null;
/** Opens the file picker and gives the chosen files to `then`. */
function pickFiles(accept, multiple, then) {
  const input = document.getElementById('fileInputPick');
  input.accept = accept;
  input.multiple = multiple;
  onFilesPicked = then;
  input.click();
}

/** Opens a picture and keeps its file. Returns the fields with which a clip shows it. */
async function keepImage(key, file, url) {
  const img = await loadElement(new Image(), 'load', url);
  const facts = { kind: 'image', name: file.name, durationMs: 0 };
  registerMedia(key, file, facts);
  if (!await saveMediaBlob(key, file)) facts.imgData = imageFallbackData(img);
  return facts.imgData ? { imgKey: key, imgData: facts.imgData } : { imgKey: key };
}

/** The scene a new project starts with, so that there is something to see. */
function starterScene() {
  return {
    id: uid(), type: 'scene', scenePreset: 'neonCity', name: 'Scene 1',
    startMs: 0, durationMs: 4000, srcStartMs: 0, speed: 1.0, volume: 1.0, muted: false,
    scale: 1.0, rotation: 0, posX: 0, posY: 0, flipH: false, flipV: false,
    brightness: 0, contrast: 1.0, saturation: 1.0, warmth: 0, opacity: 1.0,
    filter: 'none', transitionIn: 'none', transitionMs: 600,
    reversed: false, freezeFrame: false, chromaKey: false, pip: false, splitMode: 'none', pipCorner: 0, starter: true
  };
}

/** The first own picture takes the place of that scene, unless it was edited or something was added to it. Returns whether it did. */
function dropStarterScene(p) {
  if (p.clips.length !== 1 || !p.clips[0].starter) return false;
  const plain = (c) => JSON.stringify(Object.assign({}, c, { id: '' }));
  if (plain(p.clips[0]) !== plain(starterScene())) return false;
  p.clips = [];
  return true;
}

/** Opens a file and keeps it. Returns the operation that puts it on the timeline. Throws if it can't be used. */
async function keepFile(file, kind, placed) {
  const key = uid();
  const url = URL.createObjectURL(file);
  try {
    if (kind === 'image') {
      await keepImage(key, file, url);
      return { operation: 'addClip', args: { type: 'image', mediaKey: key } };
    }
    if (kind === 'video') {
      const vid = document.createElement('video');
      vid.muted = true;
      vid.preload = 'auto';
      await loadElement(vid, 'loadeddata', url);
      const durationMs = Math.max(500, Math.round(await readVideoDuration(vid) * 1000));
      vid.removeAttribute('src');
      registerMedia(key, file, { kind, name: file.name, durationMs });
      await saveMediaBlob(key, file);
      return { operation: 'addClip', args: { type: 'video', mediaKey: key } };
    }
    ensureAudioCtx();
    const decoded = await audioCtx.decodeAudioData(await file.arrayBuffer());
    uploadedAudioBuffers[key] = decoded;
    registerMedia(key, file, { kind, name: (placed && placed.name) || file.name, durationMs: Math.max(500, Math.round(decoded.duration * 1000)) });
    await saveMediaBlob(key, file);
    return { operation: 'addSound', args: { type: 'file', mediaKey: key, ...(placed && placed.voice ? { voice: true } : {}) } }; // music that ducks gets quieter under a voice
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Adds files to the open project, as one undo step. Returns how many were added. */
async function importMediaFiles(files, placed) {
  const kindOf = (f) => ['image', 'video', 'audio'].find(k => f.type.startsWith(k + '/'));
  const supported = files.filter(kindOf);
  if (supported.length < files.length) showToast(t('imageOnly'));
  const p = activeProject();
  if (!supported.length || !p) return 0;

  // Open the files first: nothing is added to the project unless it can really be used.
  const steps = [];
  for (const [i, file] of supported.entries()) {
    if (supported.length > 1) showToast(`${t('loadingFiles')} \u2066${i + 1} / ${supported.length}\u2069`);
    try {
      steps.push(await keepFile(file, kindOf(file), placed));
    } catch (e) {
      showToast(t(kindOf(file) === 'image' ? 'imageLoadFailed' : 'mediaLoadFailed') + ': ' + file.name);
    }
  }
  while (exportInProgress) await new Promise(r => setTimeout(r, 200)); // it reads the project: add them when it is done
  steps.filter(s => s.operation === 'addSound').forEach((s) => { s.args.startMs = placed ? placed.startMs : Math.max(0, Math.round(state.timeMs) || 0); });
  const added = steps.length && state.projects.some(x => x.id === p.id) ? editTogether(steps, { projectId: p.id, label: steps.length > 1 ? filesAddedWords(steps.length) : null }) : null;
  if (!added) {
    steps.forEach(s => deleteUnusedMediaKey(s.args.mediaKey));
    return 0;
  }
  if (steps.length === files.length && !placed) showToast(t('filesAdded').replace('{n}', steps.length));
  return steps.length;
}

const filesAddedWords = (n) => [`Added ${n} files`, `הוספת ${n} קבצים`];
