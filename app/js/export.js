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
    options.onStage('exporting');
  }
  try {
    return await renderProject(p, shortSide, wantMp4, options);
  } catch (e) {
    if (options.signal.aborted) return null;
    console.info('NovaCut: exporting in real time instead:', e.message);
    return recordProject(p, shortSide, wantMp4, options);
  }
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

/** What came out, and a button to share it where the browser can share files. */
function showExportDone(box, video, fileName, lengthMs) {
  box.innerHTML = `
    <div class="group-label">${t('exportDone')}</div>
    <dl class="facts">
      <div><dt>${t('magicLength')}</dt><dd class="mono" dir="ltr">${fmtTimeShort(lengthMs)}</dd></div>
      <div><dt>${t('fileSize')}</dt><dd class="mono" dir="ltr">${fmtSize(video.size)}</dd></div>
    </dl>
  `;
  box.classList.remove('hidden');
  const file = new File([video], fileName, { type: video.type.split(';')[0] });
  if (isNativeApp() || !navigator.canShare || !navigator.canShare({ files: [file] })) return;
  const share = makeButton('btn tonal block large', icon('share-2') + t('share'), () => {
    navigator.share({ files: [file], title: fileName }).catch((e) => {
      if (e.name !== 'AbortError') showToast(t('shareFailed')); // closing the share sheet is no error
    });
  });
  share.id = 'btnShareExport';
  box.appendChild(share);
}

/** `asked`: an agent asks for an export, which starts at once: { quality, mp4, fps, onProgress(share), onEnd(status, video, fileName) }. */
function openExportModal(asked = null) {
  pausePlayback();
  refreshEditorUI();
  openModal(t('exportModalTitle'), (body) => {
    const p = activeProject();
    const canRecord = typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;
    const supportsMp4 = canRecord && !!pickRecordingFormat(true, true).startsWith('video/mp4');
    const choice = (kind, label, options) => `
      <div class="group" role="group" aria-label="${label}">
        <div class="group-label">${label}</div>
        <div class="seg">${options.map(([value, text, on, off]) => `<button data-${kind}="${value}" ${onAttrs(kind + '-btn', on)} ${off ? 'disabled' : ''}>${text}</button>`).join('')}</div>
      </div>`;
    body.innerHTML = `
      <div id="exportOptions" class="grid gap-4">
        ${choice('q', t('qualityLabel'), [['720p', '720p'], ['1080p', '1080p', true], ['4K', '4K']])}
        ${choice('fmt', t('exportFormatLabel'), [['webm', t('formatAuto'), true], ['mp4', t('formatMp4'), false, !supportsMp4]])}
        ${choice('fps', t('fpsLabel'), [['30', '<bdi dir="ltr">30 fps</bdi>', true], ['60', '<bdi dir="ltr">60 fps</bdi>']])}
      </div>
      <div id="exportProgWrap" class="hidden stack" role="status">
        <div class="flex justify-between font-semibold">
          <span id="exportStageLbl"></span>
          <span id="exportPctLbl" class="mono">0%</span>
        </div>
        <div class="progress"><div id="exportBar"></div></div>
      </div>
      <div id="exportDone" class="hidden group" role="status"></div>
      <button id="btnRunExport" class="btn primary block large">${icon('film')}${t('startExportVideoBtn')}</button>
      <button id="btnCancelExport" class="hidden btn block large">${t('cancelExport')}</button>
      <div id="exportExtras" class="group" role="group" aria-label="${t('moreExports')}">
        <div class="group-label">${t('moreExports')}</div>
        <div class="btn-row">
          <button id="btnRunSoundExport" class="btn">${icon('music')}${t('exportSound')}</button>
          <button id="btnRunSrtExport" class="btn">${icon('captions')}${t('exportSrt')}</button>
        </div>
        <button id="btnRunJsonExport" class="btn block">${icon('save')}${t('startExportJsonBtn')}</button>
        <button id="btnEarlierExports" class="btn block">${icon('history')}${t('earlierExports')}</button>
      </div>
    `;
    const $ = (sel) => body.querySelector(sel);
    ['q', 'fmt', 'fps'].forEach((kind) => {
      body.querySelectorAll(`.${kind}-btn`).forEach((b) => b.addEventListener('click', () => {
        body.querySelectorAll(`.${kind}-btn`).forEach(x => setOn(x, x === b));
      }));
    });

    $('#btnRunJsonExport').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const { blob, ext, missing } = await buildBackup(p);
        downloadBlob(blob, `${safeFileName(p.name)}.${ext}`);
        showToast(missing ? t('backupMissing') : t('backupSaved'));
      } finally {
        $('#btnRunJsonExport').disabled = false;
      }
    });

    $('#btnEarlierExports').addEventListener('click', openEarlierExportsModal);
    $('#btnRunSrtExport').addEventListener('click', () => {
      const srt = buildSrt(p);
      if (!srt) { showToast(t('noTitles')); return; }
      const save = (text, ending) => downloadBlob(new Blob([text], { type: 'application/x-subrip' }), `${safeFileName(p.name)}${ending}.srt`);
      save(srt, '');
      captionLanguages(p).filter(x => !x.main).forEach(({ language }) => save(buildSrt(p, language), `.${language}`)); // a file for each translation
      showToast(t('srtSaved'));
    });
    $('#btnRunSoundExport').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const wav = await renderSoundOnly(p);
        if (wav) {
          downloadBlob(wav, `${safeFileName(p.name)}.wav`);
          rememberExport(`${p.name} (audio)`, wav.size);
        }
        showToast(t(wav ? 'soundSaved' : 'noSound'));
      } catch (err) {
        console.warn('NovaCut: sound export failed', err);
        showToast(t('exportFailed'));
      } finally {
        btn.disabled = false;
      }
    });

    $('#btnCancelExport').addEventListener('click', () => cancelExport && cancelExport());
    $('#btnRunExport').addEventListener('click', async () => {
      if (exportInProgress) return;
      const told = asked;
      asked = null; // a second export from the same dialog is the person's
      if (!canRecord) {
        showToast(t('exportNotSupported'));
        if (told) told.onEnd('failed');
        return;
      }
      let status = 'failed';
      let made = [];
      const quality = $('.q-btn.active').dataset.q;
      const wantMp4 = $('.fmt-btn.active').dataset.fmt === 'mp4';
      const controller = new AbortController();
      const setBusy = (busy) => {
        exportInProgress = busy;
        cancelExport = busy ? () => controller.abort() : null;
        $('#exportProgWrap').classList.toggle('hidden', !busy);
        $('#btnCancelExport').classList.toggle('hidden', !busy);
        if (busy) $('#exportDone').classList.add('hidden');
        ['#exportOptions', '#btnRunExport', '#exportExtras'].forEach(s => $(s).classList.toggle('hidden', busy));
        document.getElementById('btnModalClose').classList.toggle('hidden', busy);
      };
      setBusy(true);
      $('#exportStageLbl').textContent = t('exporting');
      try {
        const video = await makeVideo(p, quality === '4K' ? 2160 : quality === '720p' ? 720 : 1080, wantMp4, {
          signal: controller.signal,
          fps: Number($('.fps-btn.active').dataset.fps),
          onStage: (key) => { $('#exportStageLbl').textContent = t(key); },
          onProgress: (k) => {
            $('#exportBar').style.width = `${k * 100}%`;
            $('#exportPctLbl').textContent = `${Math.round(k * 100)}%`;
            if (told) told.onProgress(k);
          },
          onHidden: (hidden) => { $('#exportStageLbl').textContent = t(hidden ? 'exportPaused' : 'exporting'); }
        });
        if (video) {
          const fileName = `${safeFileName(p.name)}_${quality}.${video.type.includes('mp4') ? 'mp4' : 'webm'}`;
          downloadBlob(video, fileName);
          rememberExport(p.name, video.size);
          showExportDone($('#exportDone'), video, fileName, videoDurationMs(p));
          showToast(t('exportDone'));
          status = 'done';
          made = [video, fileName];
        } else {
          status = 'cancelled';
          showToast(t('exportCancelled'));
        }
      } catch (e) {
        console.warn('NovaCut: export failed', e);
        showToast(t('exportFailed'));
      } finally {
        setBusy(false);
        refreshEditorUI();
        if (told) told.onEnd(status, ...made);
      }
    });
    if (asked) {
      const pick = (kind, value) => body.querySelectorAll(`.${kind}-btn`).forEach((x) => setOn(x, x.dataset[kind] === value));
      pick('q', asked.quality);
      pick('fmt', asked.mp4 && supportsMp4 ? 'mp4' : 'webm');
      pick('fps', asked.fps);
      $('#btnRunExport').click();
    }
  });
}
