/********************************************************************
 * EXPORT: video, and a backup of the whole project with its files
 ********************************************************************/
let exportInProgress = false;

// Scale factor from the logical preview size to an output whose short side is shortSide pixels.
function exportScale(p, shortSide) {
  const logicalShort = p.outW === 1920 ? 360 : p.outW === 1080 && p.outH === 1080 ? 480 : p.outH === 1350 ? 432 : 360;
  return shortSide / logicalShort;
}

/**
 * A backup with everything in it. Projects without imported files are plain JSON. With files, the
 * same JSON comes after a short header and the files follow it unchanged, so a backup of any size
 * can be written and read without loading it into memory.
 */
const BACKUP_MAGIC = 'NOVACUT1';

async function buildBackup(p) {
  const keys = [...new Set((p.clips || []).concat(p.audioTracks || []).map(mediaKeyOf).concat((p.notes || []).map(n => n.voiceKey), takesOf(p).map(x => x.mediaKey), (p.clips || []).map(c => c.back === 'image' && c.backKey), clipsToCutOut(p).map(c => CUTOUT_KEY + mediaKeyOf(c))).filter(Boolean))];
  const media = [];
  let missing = 0;
  for (const key of keys) {
    const blob = await mediaBlob(key);
    if (blob) media.push({ key, blob });
    else if (!key.startsWith(CUTOUT_KEY)) missing++; // outlines can be found again
  }
  if (!media.length) return { blob: new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }), ext: 'novacut.json', missing };
  const head = new Blob([JSON.stringify({ project: p, media: media.map(m => ({ key: m.key, type: m.blob.type, size: m.blob.size })) })]);
  const parts = [BACKUP_MAGIC, String(head.size).padStart(12, '0'), head, ...media.map(m => m.blob)];
  return { blob: new Blob(parts, { type: 'application/octet-stream' }), ext: 'novacut', missing };
}

/** Reads either kind of backup and adds it as a new project. Throws if it isn't one. */
async function importBackup(file) {
  let data;
  const files = [];
  if (await file.slice(0, 8).text() === BACKUP_MAGIC) {
    const headSize = Number(await file.slice(8, 20).text());
    const head = JSON.parse(await file.slice(20, 20 + headSize).text());
    let at = 20 + headSize;
    data = head.project;
    for (const m of head.media) {
      if (typeof m.key !== 'string' || !(m.size >= 0) || at + m.size > file.size) throw new Error('damaged backup');
      files.push({ oldKey: m.key, key: uid(), blob: file.slice(at, at + m.size, String(m.type || '')) });
      at += m.size;
    }
  } else {
    data = JSON.parse(await file.text());
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.clips)) throw new Error('not a project');

  const proj = normalizeProject(data);
  proj.id = uid();
  proj.createdAt = Date.now();
  // New names for the files, so an import can never replace media another project uses.
  const newKey = new Map(files.map(f => [f.oldKey, f.key]));
  files.forEach((f) => { if (f.oldKey.startsWith(CUTOUT_KEY)) f.key = CUTOUT_KEY + (newKey.get(f.oldKey.slice(CUTOUT_KEY.length)) || f.key); });
  proj.clips.concat(proj.audioTracks).forEach((item) => {
    if (newKey.has(item.imgKey)) item.imgKey = newKey.get(item.imgKey);
    if (newKey.has(item.mediaKey)) item.mediaKey = newKey.get(item.mediaKey);
    if (newKey.has(item.backKey)) item.backKey = newKey.get(item.backKey);
  });
  proj.notes.forEach((n) => { if (newKey.has(n.voiceKey)) n.voiceKey = newKey.get(n.voiceKey); });
  takesOf(proj).forEach((x) => { if (newKey.has(x.mediaKey)) x.mediaKey = newKey.get(x.mediaKey); });
  for (const f of files) {
    registerMedia(f.key, f.blob);
    await saveMediaBlob(f.key, f.blob);
  }
  state.projects.unshift(proj);
  saveProjects();
  return proj;
}

let cancelExport = null; // set while exporting

function exportBitrate(shortSide) {
  return shortSide >= 2160 ? 40e6 : shortSide >= 1080 ? 12e6 : 6e6;
}

/** The fast way where the browser can do it, or else by playing the project into a recorder. */
async function makeVideo(p, shortSide, wantMp4, options) {
  if (!options.onStage) options = { ...options, onStage: () => {} };
  const clips = await clipsNotCutOut(p);
  if (clips.length) { // a person that isn't cut out yet
    options.onStage('cutoutLooking');
    try {
      await loadVision('person', options.signal);
      await cutOutPeople(clips, { signal: options.signal, onProgress: options.onProgress });
    } catch (e) {
      if (options.signal.aborted) return null;
      throw e;
    } finally { VisionEngine.stop(); }
  }
  options.onStage('exporting');
  try {
    return await renderProject(p, shortSide, wantMp4, options);
  } catch (e) {
    if (options.signal.aborted) return null;
    console.info('NovaCut: exporting in real time instead:', e.message);
    if (options.loudness) options.loudness.missed = true; // what is played into a recorder keeps its own loudness
    return recordProject(p, shortSide, wantMp4, options);
  }
}

/** The files to make for some places: one for each shape. Without places, one in the shape of the project. */
function exportJobs(p, places) {
  const own = ratioString(p.outW, p.outH);
  const shapes = new Map(places.length ? [] : [[own, []]]);
  places.forEach((id) => { const { format } = PLACES[id]; shapes.set(format, [...(shapes.get(format) || []), id]); });
  return [...shapes].map(([format, list]) => ({ format, places: list, reshaped: format !== own }));
}

/** The project as one of these files will show it. */
async function projectOfJob(p, { format, places, reshaped }, { how = 'blur', clear = true, signal, onProgress } = {}) {
  const { steps } = reshaped && how === 'follow' ? await followSteps(p, { format }, { signal, onProgress }) : { steps: [] };
  return projectInShape(p, format, { how, steps, places: clear && places.length ? places : null });
}

/**
 * Makes several videos of one project, one after the other. onState gets { stage, n, count, format, done, leftMs }: how much of all the
 * work is done, 0 to 1, and how long the rest takes, once that is known. Gives [{ format, places, video, loudness }], or null if it was stopped.
 */
async function makeVideos(p, jobs, { quality, mp4, fps, how, clear, loud, signal, onState, onHidden }) {
  // What there is to do, in the time it takes against one frame of 1080 by 1920.
  const sizeOf = ({ format }) => { const [w, h] = FORMATS.find(([a, b]) => ratioString(a, b) === format); return (w * h) / (1080 * 1920) * (quality / 1080) ** 2; };
  const frames = videoDurationMs(p) / 1000 * fps;
  const following = how === 'follow' && jobs.some(job => job.reshaped);
  const work = jobs.map(job => frames * (0.3 + 0.7 * sizeOf(job)));
  const all = work.reduce((a, b) => a + b, 0);
  const extra = (loud ? 0.04 : 0) + (following ? 0.3 : 0);
  const total = all * (1 + extra);
  let before = 0; // the work of the stages that are over
  let drawn = 0;
  let drawing = 0; // ms that drawing took, for as much work as `drawn`
  const show = (stage, i, part, leftMs = 0) => onState({ stage, n: i + 1, count: jobs.length, format: jobs[i].format, done: Math.min(1, (before + part) / total), leftMs });
  const made = [];
  let loudness = null;
  if (loud) {
    show('measuring', 0, 0);
    try { loudness = await measureMix(p, { signal, onProgress: k => show('measuring', 0, k * all * 0.04) }); } catch (e) {
      if (signal.aborted) return null;
      console.info('NovaCut: the loudness is not known:', e.message); // it is exported as it is
    }
    before += all * 0.04;
  }
  for (const [i, job] of jobs.entries()) {
    let shaped;
    const share = following && job.reshaped ? all * 0.3 / jobs.filter(x => x.reshaped).length : 0;
    try {
      if (share) { show('reframeLooking', i, 0); await loadVision('faces', signal); }
      shaped = await projectOfJob(p, job, { how, clear, signal, onProgress: k => show('reframeLooking', i, k * share) });
    } catch (e) {
      if (signal.aborted) return null;
      throw e;
    } finally { if (share) VisionEngine.stop(); }
    before += share;
    let stage = 'exporting';
    let since = performance.now();
    const mine = loudness && { ...loudness };
    const video = await makeVideo(shaped, quality, mp4, {
      signal, fps, loudness: mine, onHidden,
      onStage: (key) => { stage = key; since = performance.now(); show(stage, i, stage === 'exportFinishing' ? work[i] : 0); },
      onProgress: (k) => {
        if (stage !== 'exporting') { show(stage, i, 0); return; }
        const spent = drawing + performance.now() - since;
        const part = drawn + k * work[i];
        show(stage, i, k * work[i], spent > 5000 && part > all * 0.01 ? spent / part * (all - part) : 0);
      }
    });
    if (!video) return null;
    drawing += performance.now() - since;
    drawn += work[i];
    before += work[i];
    made.push({ format: job.format, places: job.places, video, loudness: mine });
  }
  return made;
}

function pickRecordingFormat(wantMp4, hasAudio) {
  const mp4 = hasAudio ? ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4'] : ['video/mp4;codecs=avc1', 'video/mp4'];
  const webm = hasAudio
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
  return (wantMp4 ? mp4.concat(webm) : webm).find(m => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
}

/**
 * Plays the project once into a recorder. Resolves with the video, or null if it was cancelled.
 * The clock only runs while the tab is visible: browsers stop drawing hidden tabs, which used to
 * leave a frozen picture in the file.
 */
async function recordProject(p, shortSide, wantMp4, { signal, onProgress, onHidden, fps }) {
  await Promise.all([loadProjectMedia(p), loadTitleFonts(p)]);
  if (signal.aborted) return null;

  // Frames are drawn on a work canvas and copied to the recorded canvas. Recording a canvas
  // that the renderer draws on directly can produce an empty file in some Chromium builds.
  const work = document.createElement('canvas');
  const scale = exportScale(p, shortSide);
  renderPreviewFrame({ project: p, canvas: work, clean: true, scale, timeMs: 0 });
  await loadProjectMedia(p, 3000); // the first frame may have moved a video
  renderPreviewFrame({ project: p, canvas: work, clean: true, scale, timeMs: 0 });
  const canvas = document.createElement('canvas');
  canvas.width = work.width;
  canvas.height = work.height;
  const recCtx = canvas.getContext('2d');
  recCtx.drawImage(work, 0, 0);
  const stream = canvas.captureStream(fps === 60 ? 60 : 30);
  const totalDur = videoDurationMs(p);

  // Record the soundtrack only when the audio engine is really running; a stalled
  // audio track would leave the recorder waiting and produce an empty file.
  let keepAlive = null;
  if (hasSound(p)) {
    ensureAudioCtx();
    if (audioCtx && audioCtx.state !== 'running') {
      await Promise.race([audioCtx.resume().catch(() => {}), new Promise(res => setTimeout(res, 400))]);
    }
    if (audioCtx && audioCtx.state === 'running' && audioCtx.createMediaStreamDestination) {
      routeAudioTo(audioCtx.createMediaStreamDestination());
      // A silent source keeps audio samples flowing between notes.
      keepAlive = audioCtx.createConstantSource();
      const silent = audioCtx.createGain();
      silent.gain.value = 0;
      keepAlive.connect(silent);
      silent.connect(exportAudioDest);
      keepAlive.start();
      exportAudioDest.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
    }
  }

  const mime = pickRecordingFormat(wantMp4, stream.getAudioTracks().length > 0);
  const videoBitsPerSecond = exportBitrate(shortSide);
  let onVisibility = null;
  try {
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond } : undefined);
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
    await new Promise((resolve, reject) => {
      let elapsed = 0;
      let last = performance.now();
      recorder.onstop = resolve;
      recorder.onerror = (e) => reject(e.error || new Error('recording failed'));
      const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
      signal.addEventListener('abort', stop);
      onVisibility = () => {
        if (recorder.state === 'inactive') return;
        if (document.hidden) {
          recorder.pause();
          stopActiveAudioSources();
        } else {
          last = performance.now();
          recorder.resume();
        }
        onHidden(document.hidden);
      };
      document.addEventListener('visibilitychange', onVisibility);
      recorder.start(250);
      lastBeepBeat = -1;
      // Render in real time so the recording has the right duration.
      const step = (now) => {
        if (recorder.state === 'inactive') return;
        if (recorder.state === 'recording') {
          elapsed = Math.min(totalDur, elapsed + Math.max(0, now - last));
          last = now;
          renderPreviewFrame({ project: p, canvas: work, clean: true, scale, timeMs: Math.min(elapsed, totalDur - 1) });
          recCtx.drawImage(work, 0, 0);
          triggerPlaybackAudioTick(p, elapsed);
          onProgress(elapsed / totalDur);
          if (elapsed >= totalDur) { stop(); return; }
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      if (document.hidden) onVisibility();
    });
    return signal.aborted ? null : new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
  } finally {
    if (onVisibility) document.removeEventListener('visibilitychange', onVisibility);
    if (keepAlive) keepAlive.stop();
    stopActiveAudioSources();
    routeAudioTo(null);
    stream.getTracks().forEach(tr => tr.stop());
  }
}

const EXPORT_LOG = 'novacut_exports';

/** The last 50 exports, newest first: { at, name, size }. */
function earlierExports() {
  try {
    const list = JSON.parse(localStorage.getItem(EXPORT_LOG) || '[]');
    return Array.isArray(list) ? list.filter(x => x && typeof x.name === 'string' && isFinite(x.at) && isFinite(x.size)).slice(0, 50) : [];
  } catch (e) {
    return [];
  }
}

function rememberExport(name, size) {
  try { localStorage.setItem(EXPORT_LOG, JSON.stringify([{ at: Date.now(), name, size }].concat(earlierExports()).slice(0, 50))); } catch (e) {}
}

function fmtSize(bytes) {
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function openEarlierExportsModal() {
  openModal(t('earlierExports'), (body) => {
    const two = (n) => String(n).padStart(2, '0');
    const rows = earlierExports().map(({ at, name, size }) => {
      const d = new Date(at);
      const when = `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;
      return `<li class="list-row"><span class="list-icon">${icon('film')}</span><span class="list-text"><b dir="auto">${esc(name)}</b><small><bdi dir="ltr">${when}</bdi> · <bdi dir="ltr">${fmtSize(size)}</bdi></small></span></li>`;
    });
    body.innerHTML = rows.length ? `<ul class="stack plain-list">${rows.join('')}</ul>` : `<p class="hint">${t('noExports')}</p>`;
  });
}
