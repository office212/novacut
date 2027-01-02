/********************************************************************
 * THE EXPORT DIALOG: where the video goes, how it looks in each shape, and how far it is.
 ********************************************************************/
const EXPORT_FITS = ['blur', 'fill', 'follow', 'fit'];
const EXPORT_SIDES = { '720p': 720, '1080p': 1080, '4K': 2160 };
/** What was chosen last, as long as the editor is open. */
const exportChoice = { places: [], fit: 'blur', clear: true, loud: true, quality: '1080p', fmt: 'mp4', fps: 30 };

/** What came out: each file with its size and its places, and a button to share it where the browser can share files. */
function showExportDone(box, p, made, lengthMs) {
  const loud = made.map(x => x.loudness).find(Boolean);
  const number = (x) => `<bdi dir="ltr">${new Intl.NumberFormat(state.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(x)}</bdi>`;
  const before = loud && number(loud.before);
  const sound = !loud ? '' : `<div><dt>${t('exportLoudness')}</dt><dd>${loud.missed ? t('exportLoudnessMissed') : `${before} → ${number(loud.after)} <bdi dir="ltr">LUFS</bdi>`}</dd></div>`;
  box.innerHTML = `
    <div class="group-label">${t('exportDone')}</div>
    <dl class="facts">
      <div><dt>${t('magicLength')}</dt><dd class="mono" dir="ltr">${fmtTimeShort(lengthMs)}</dd></div>
      ${made.length === 1 ? `<div><dt>${t('fileSize')}</dt><dd class="mono" dir="ltr">${fmtSize(made[0].video.size)}</dd></div>` : ''}
      ${sound}
    </dl>
  `;
  box.classList.remove('hidden');
  const list = document.createElement('ul');
  list.className = 'stack plain-list export-files';
  made.forEach(({ video, fileName, format, places }, i) => {
    const row = document.createElement('li');
    row.className = 'list-row';
    row.innerHTML = `<span class="list-icon">${icon('film')}</span><span class="list-text"><b class="mono" dir="ltr">${format}</b><small>${places.length ? places.map(id => t('place_' + id)).join(', ') + ' · ' : ''}<bdi dir="ltr">${fmtSize(video.size)}</bdi></small></span>`;
    const again = makeButton('btn ghost icon-only', icon('download'), () => downloadBlob(video, fileName));
    again.title = t('exportSaveAgain');
    again.setAttribute('aria-label', `${t('exportSaveAgain')}: ${format}`);
    row.appendChild(again);
    const file = new File([video], fileName, { type: video.type.split(';')[0] });
    if (!isNativeApp() && navigator.canShare && navigator.canShare({ files: [file] })) {
      const share = makeButton('btn ghost icon-only', icon('share-2'), () => {
        navigator.share({ files: [file], title: fileName }).catch((e) => {
          if (e.name !== 'AbortError') showToast(t('shareFailed')); // closing the share sheet is no error
        });
      });
      share.title = t('share');
      share.setAttribute('aria-label', `${t('share')}: ${format}`);
      if (!i) share.id = 'btnShareExport';
      row.appendChild(share);
    }
    list.appendChild(row);
  });
  box.appendChild(list);
  const queue = makeButton('btn tonal block', `${icon('send')}<span>${t('queueAdd')}</span>`, async () => {
    queue.disabled = true;
    const added = await queueExport(p, made);
    if (added) openPublishModal('waiting');
    else queue.disabled = false;
  });
  queue.id = 'btnQueueExport';
  box.appendChild(queue);
}

/** What is chosen about the video: where it goes, and how it gets there. Draws itself again when something changes. */
function drawExportChoices(root, p, mp4) {
  const choice = exportChoice;
  const own = ratioString(p.outW, p.outH);
  const draw = () => keepFocus(root, () => {
    root.innerHTML = '';
    const jobs = exportJobs(p, choice.places);
    const where = addGroup(root, t('placesLabel'));
    const list = document.createElement('div');
    list.className = 'place-list';
    Object.entries(PLACES).forEach(([id, { format, icon: name }]) => {
      const b = setOn(makeButton('btn place-btn', `${icon(name)}<span>${t('place_' + id)}</span><small class="mono" dir="ltr">${format}</small>`, () => {
        choice.places = choice.places.includes(id) ? choice.places.filter(x => x !== id) : Object.keys(PLACES).filter(x => x === id || choice.places.includes(x));
        draw();
      }), choice.places.includes(id));
      b.dataset.place = id;
      list.appendChild(b);
    });
    where.appendChild(list);
    hint(where, choice.places.length ? t('placesFiles').replace('{list}', jobs.map(job => `\u2066${job.format}\u2069`).join(', ')) : t('placesNone').replace('{format}', `\u2066${own}\u2069`));
    const tooLong = choice.places.filter(id => PLACES[id].maxMs && videoDurationMs(p) > PLACES[id].maxMs);
    tooLong.forEach(id => hint(where, t('placeTooLong').replace('{place}', t('place_' + id)).replace('{n}', PLACES[id].maxMs / 60000), 'notice'));

    if (jobs.some(job => job.reshaped)) {
      const fits = EXPORT_FITS.filter(id => id !== 'follow' || followable(p).length);
      if (!fits.includes(choice.fit)) choice.fit = 'blur';
      addSegmented(addGroup(root, t('exportFit')), fits.map(id => [id, t(id === 'follow' ? 'exportFollow' : 'fit_' + id)]), choice.fit, (id) => { choice.fit = id; draw(); }).id = 'exportFit';
    }
    const covering = jobs.some(job => job.places.some(id => SAFE_AREAS[id]));
    if (choice.places.length) {
      const looks = document.createElement('div');
      looks.className = 'export-looks';
      root.appendChild(looks);
      drawExportLooks(looks, p, jobs, choice);
      if (covering) {
        const clear = makeSwitch('shield-check', t('exportClear'), choice.clear, () => { choice.clear = !choice.clear; draw(); });
        clear.id = 'exportClear';
        root.appendChild(clear);
        hint(root, t('exportClearHint'));
      }
    }
    const seg = (kind, label, options) => {
      const row = addSegmented(addGroup(root, label), options.map(([value, text]) => [value, text]), String(choice[kind]), (value) => { choice[kind] = kind === 'fps' ? Number(value) : value; draw(); });
      row.querySelectorAll('button').forEach((b) => {
        b.classList.add(`${{ quality: 'q' }[kind] || kind}-btn`);
        b.dataset[{ quality: 'q' }[kind] || kind] = b.dataset.value;
        if (b.dataset.value === 'mp4') b.disabled = !mp4;
      });
    };
    seg('quality', t('qualityLabel'), Object.keys(EXPORT_SIDES).map(id => [id, id]));
    seg('fmt', t('exportFormatLabel'), [['mp4', 'MP4'], ['webm', 'WebM']]);
    if (!mp4) hint(root, t('exportNoMp4'));
    seg('fps', t('fpsLabel'), [['30', '<bdi dir="ltr">30 fps</bdi>'], ['60', '<bdi dir="ltr">60 fps</bdi>']]);
    if (hasSound(p)) {
      const loud = makeSwitch('volume-2', t('exportLoud'), choice.loud, () => { choice.loud = !choice.loud; draw(); });
      loud.id = 'exportLoud';
      root.appendChild(loud);
      hint(root, t('exportLoudHint'));
    }
    root.dispatchEvent(new Event('chosen'));
  });
  draw();
}

/** A picture of this moment in each shape, drawn by the same code as the video, with what the apps cover in red. */
async function drawExportLooks(root, p, jobs, { fit, clear }) {
  const atMs = Math.min(state.timeMs, videoDurationMs(p) - 1);
  for (const job of jobs) {
    const figure = document.createElement('figure');
    figure.innerHTML = `<canvas role="img" aria-label="${esc(t('exportLook'))} ${job.format}" style="aspect-ratio: ${job.format.replace(':', ' / ')}"></canvas><figcaption><span class="mono" dir="ltr">${job.format}</span><small></small></figcaption>`;
    root.appendChild(figure);
  }
  for (const [i, job] of jobs.entries()) {
    const figure = root.children[i];
    const shaped = projectInShape(p, job.format, { how: fit, places: clear && job.places.length ? job.places : null });
    let made;
    try { made = await pictureAt(shaped, atMs, 300); } catch (e) { if (!(e instanceof OperationError)) console.warn('NovaCut: no picture of a size', e); return; }
    if (!root.isConnected) return;
    const area = safeAreaFor(shaped, job.places);
    const ctx = made.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (area) drawSafeArea(ctx, area, made.width, made.height);
    const view = figure.querySelector('canvas');
    Object.assign(view, { width: made.width, height: made.height });
    view.getContext('2d').drawImage(made, 0, 0);
    const covered = coveredTexts(shaped, area).length;
    if (covered) figure.querySelector('small').textContent = t('exportCovered').replace('{n}', covered);
    else if (fit === 'follow' && job.reshaped) figure.querySelector('small').textContent = t('exportFollowLater');
    if (!job.reshaped) continue;
    const own = makeButton('btn', `${icon('copy')}<span>${t('exportOwnProject')}</span>`, () => {
      shaped.id = uid();
      shaped.name = `${p.name} ${job.format}`.slice(0, 120);
      shaped.createdAt = Date.now();
      const kept = addProject(shaped);
      if (!kept) return;
      closeModal();
      openProjectInEditor(kept.id);
      showToast(t('exportOwnDone'));
    });
    own.dataset.ownProject = job.format;
    figure.appendChild(own);
  }
}

const safeExportName = (p, { format, reshaped, places }, quality, video) => `${safeFileName(p.name)}_${reshaped || places.length ? `${format.replace(':', 'x')}_` : ''}${quality}.${video.type.includes('mp4') ? 'mp4' : 'webm'}`;

/** `asked`: an agent asks for an export, which starts at once: { quality, mp4, fps, places, fit, onProgress(share), onEnd(status, files) }. */
function openExportModal(asked = null) {
  pausePlayback();
  refreshEditorUI();
  const p = activeProject();
  const canRecord = typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;
  let mp4 = canRecord && pickRecordingFormat(true, true).startsWith('video/mp4');
  if (asked) {
    Object.assign(exportChoice, { quality: asked.quality, fmt: asked.mp4 ? 'mp4' : 'webm', fps: asked.fps, places: asked.places, ...(asked.fit ? { fit: asked.fit } : {}) });
  }
  openModal(t('exportModalTitle'), (body) => {
    body.innerHTML = `
      <div id="exportOptions" class="grid gap-4"></div>
      <div id="exportProgWrap" class="hidden stack" role="status">
        <div class="flex justify-between font-semibold">
          <span id="exportStageLbl"></span>
          <span id="exportPctLbl" class="mono">0%</span>
        </div>
        <div class="progress"><div id="exportBar"></div></div>
        <span id="exportLeftLbl" class="hint"></span>
      </div>
      <div id="exportDone" class="hidden group" role="status"></div>
      <button id="btnRunExport" class="btn primary block large"></button>
      <button id="btnCancelExport" class="hidden btn block large">${t('cancelExport')}</button>
      <div id="exportExtras" class="group" role="group" aria-label="${t('moreExports')}">
        <div class="group-label">${t('moreExports')}</div>
        <div class="btn-row">
          <button id="btnRunSoundExport" class="btn">${icon('music')}${t('exportSound')}</button>
          <button id="btnRunSrtExport" class="btn">${icon('captions')}${t('exportSrt')}</button>
        </div>
        <button id="btnRunJsonExport" class="btn block">${icon('save')}${t('startExportJsonBtn')}</button>
        <button id="btnEarlierExports" class="btn block">${icon('history')}${t('earlierExports')}</button>
        <button id="btnExportPublishing" class="btn block">${icon('send')}${t('publishTitle')}<b class="post-count" data-post-count hidden></b></button>
      </div>
    `;
    const $ = (sel) => body.querySelector(sel);
    const options = $('#exportOptions');
    options.addEventListener('chosen', () => {
      const n = exportJobs(p, exportChoice.places).length;
      $('#btnRunExport').innerHTML = `${icon('film')}${n > 1 ? t('startExportMany').replace('{n}', n) : t('startExportVideoBtn')}`;
    });
    const choices = () => {
      if (!mp4) exportChoice.fmt = 'webm';
      drawExportChoices(options, p, mp4);
    };
    choices();
    if (!mp4) canMakeMp4().then((can) => { if (can && options.isConnected && !exportInProgress) { mp4 = true; exportChoice.fmt = 'mp4'; choices(); } });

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
    $('#btnExportPublishing').addEventListener('click', () => openPublishModal());
    showPostCount();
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
      if (!canRecord && !mp4) {
        showToast(t('exportNotSupported'));
        if (told) told.onEnd('failed');
        return;
      }
      let status = 'failed';
      let made = null;
      const { quality, fmt, fps, fit, clear, loud, places } = exportChoice;
      const jobs = exportJobs(p, places);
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
      const say = (key, now) => { $('#exportStageLbl').textContent = (now && now.count > 1 ? t('exportNth').replace('{n}', now.n).replace('{count}', now.count).replace('{format}', `\u2066${now.format}\u2069`) + ' · ' : '') + t(key); };
      say('exporting');
      let last = null;
      try {
        made = await makeVideos(p, jobs, {
          quality: EXPORT_SIDES[quality], mp4: fmt === 'mp4', fps, how: fit, clear, loud,
          signal: controller.signal,
          onState: (now) => {
            last = now;
            say(now.stage, now);
            $('#exportBar').style.width = `${now.done * 100}%`;
            $('#exportPctLbl').textContent = `${Math.round(now.done * 100)}%`;
            $('#exportLeftLbl').textContent = now.leftMs ? t('timeLeft').replace('{time}', now.leftMs < 50000 ? t('lessThanMinute') : aboutTime(now.leftMs)) : '';
            if (told) told.onProgress(now.done);
          },
          onHidden: (hidden) => say(hidden ? 'exportPaused' : 'exporting', last)
        });
        if (made) {
          made.forEach((x, i) => {
            x.fileName = safeExportName(p, jobs[i], quality, x.video);
            setTimeout(() => downloadBlob(x.video, x.fileName), i * 400); // a browser may take files that come at once for one
            rememberExport(made.length > 1 ? `${p.name} (${x.format})` : p.name, x.video.size);
          });
          showExportDone($('#exportDone'), p, made, videoDurationMs(p));
          showToast(t('exportDone'));
          status = 'done';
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
        if (told) told.onEnd(status, made || []);
      }
    });
    if (asked) (mp4 || asked.mp4 === false ? Promise.resolve() : canMakeMp4().then((can) => { if (can) { mp4 = true; exportChoice.fmt = 'mp4'; } })).then(() => $('#btnRunExport').click());
  });
}
