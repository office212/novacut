/********************************************************************
 * 5. HOME DASHBOARD RENDERING
 ********************************************************************/
/** The formats of a project: width, height and where they are used. */
const FORMATS = [
  [1080, 1920, 'Reels, TikTok, Shorts'],
  [1920, 1080, 'YouTube'],
  [1080, 1080, 'Instagram, Facebook'],
  [1080, 1350, 'Instagram']
];

function renderFormatCards() {
  const grid = document.getElementById('formatGrid');
  FORMATS.forEach(([w, h, where]) => {
    // Every frame has about the same area, so none of the formats looks more important.
    const height = Math.min(4.75, 3.75 * Math.sqrt(h / w));
    grid.appendChild(makeButton('format-card', `
      <span class="format-frame"><span class="ratio-shape" style="--ratio: ${w} / ${h}; --h: ${height.toFixed(2)}rem"></span></span>
      <span class="format-text"><b class="mono">${ratioString(w, h)}</b><small>${where}</small></span>
    `, () => createNewProjectWithRatio(w, h)));
  });
}

/** The names are in the language of the page, so they are drawn again when it changes. */
function renderTemplateCards() {
  const grid = document.getElementById('templateGrid');
  grid.innerHTML = '';
  Object.entries(TEMPLATES).forEach(([id, { icon: name, format }]) => {
    const b = makeButton('btn', `${icon(name)}<span>${t('template_' + id)}</span><small class="mono" dir="ltr">${format}</small>`, () => openTemplatesModal({ fresh: true, chosen: id }));
    b.dataset.template = id;
    grid.appendChild(b);
  });
}

function ratioString(w, h) {
  if (w === 1920 && h === 1080) return '16:9';
  if (w === 1080 && h === 1080) return '1:1';
  if (w === 1080 && h === 1350) return '4:5';
  return '9:16';
}

function fmtTimeShort(ms) {
  const s = Math.max(0, Math.round(ms / 100) / 10);
  const mins = Math.floor(s / 60);
  const secs = (s % 60).toFixed(1).padStart(4, '0');
  return `${String(mins).padStart(2, '0')}:${secs}`;
}

let chosenProjects = null; // while several projects are being chosen: a Set of their ids

/** Starts or ends choosing several projects. */
function chooseProjects(on) {
  chosenProjects = on ? new Set() : null;
  renderHomeProjects();
  document.getElementById(on ? 'btnChooseClose' : 'btnChooseProjects').focus();
}

function showChosenCount() {
  document.getElementById('homeTools').classList.toggle('hidden', !!chosenProjects);
  document.getElementById('chooseBar').classList.toggle('hidden', !chosenProjects);
  const n = chosenProjects ? chosenProjects.size : 0;
  document.getElementById('lblChosen').textContent = t('chosenCount').replace('{n}', n);
  document.getElementById('btnDeleteChosen').disabled = !n;
}

/** Deletes projects and the files that only they used. At least one project stays. */
function deleteProjects(ids, question) {
  if (state.projects.every(p => ids.includes(p.id))) {
    showToast(t('keepOneProject'));
    return false;
  }
  if (!confirm(question)) return false;
  const gone = state.projects.filter(p => ids.includes(p.id));
  if (ids.includes(state.activeProjectId)) clearUndo();
  state.projects = state.projects.filter(p => !ids.includes(p.id));
  gone.flatMap(p => (p.clips || []).concat(p.audioTracks || [])).map(mediaKeyOf).forEach(deleteUnusedMediaKey);
  ids.forEach(forgetChanges);
  saveProjects();
  renderHomeProjects();
  showToast(t('delete') + ' ✓');
  return true;
}

function deleteChosenProjects() {
  const ids = [...chosenProjects];
  if (deleteProjects(ids, t('confirmDeleteChosen').replace('{n}', ids.length))) chooseProjects(false);
}

function renderHomeProjects() {
  const grid = document.getElementById('projectsGrid');
  grid.innerHTML = '';
  const q = (state.searchQuery || '').toLowerCase();
  const filtered = state.projects.filter(p => !q || (p.name || '').toLowerCase().includes(q));
  document.getElementById('projectCountBadge').textContent = String(filtered.length);
  // Another tab may have deleted some of them.
  if (chosenProjects) chosenProjects.forEach((id) => { if (!state.projects.some(p => p.id === id)) chosenProjects.delete(id); });
  showChosenCount();

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.innerHTML = `<p class="m-0">${t('noProjectsFound')}</p>`;
    empty.appendChild(makeButton('btn', t('clearSearch'), () => {
      const search = document.getElementById('inputSearchProjects');
      search.value = '';
      state.searchQuery = '';
      renderHomeProjects();
      search.focus();
    }));
    grid.appendChild(empty);
  }

  filtered.forEach(p => {
    const card = document.createElement('article');
    card.className = 'project-card';
    // The name is the button; it stretches over the whole card (see .cover-btn).
    card.innerHTML = `
      <div class="project-cover">
        <canvas width="480" height="270" data-cover="${esc(p.id)}" aria-hidden="true"></canvas>
        <span class="ratio mono">${ratioString(p.outW, p.outH)}</span>
        <span class="length mono">${fmtTimeShort(videoDurationMs(p))}</span>
      </div>
      <h3 class="project-name"><button class="cover-btn truncate-1" data-open="${esc(p.id)}">${esc(p.name)}</button></h3>
      <div class="project-foot">
        <span>${(p.clips || []).length} ${t('clipsWord')} · <bdi dir="ltr">${Number(p.fps) || 30} fps</bdi></span>
        <div></div>
      </div>
    `;
    if (chosenProjects) {
      // The whole card is one switch: chosen or not.
      const b = card.querySelector('[data-open]');
      const mark = document.createElement('span');
      mark.className = 'chosen-mark';
      mark.innerHTML = icon('check');
      card.querySelector('.project-cover').appendChild(mark);
      const show = () => {
        setOn(b, chosenProjects.has(p.id));
        card.classList.toggle('chosen', chosenProjects.has(p.id));
        showChosenCount();
      };
      b.addEventListener('click', () => {
        if (!chosenProjects.delete(p.id)) chosenProjects.add(p.id);
        show();
      });
      show();
      grid.appendChild(card);
      return;
    }
    card.querySelector('[data-open]').addEventListener('click', () => openProjectInEditor(p.id));
    const action = (iconName, label, onClick) => {
      const b = makeButton('btn ghost icon-only', icon(iconName), onClick);
      b.title = t(label);
      b.setAttribute('aria-label', `${t(label)}: ${p.name}`);
      card.querySelector('.project-foot div').appendChild(b);
      return b;
    };
    action('pencil', 'rename', () => openRenameProjectModal(p));
    action('copy', 'duplicate', () => {
      const copy = JSON.parse(JSON.stringify(p));
      copy.id = uid();
      copy.name = `${p.name} (${t('copySuffix')})`;
      copy.createdAt = Date.now();
      state.projects.unshift(copy);
      saveProjects();
      renderHomeProjects();
      showToast(t('duplicate') + ' ✓');
    });
    action('trash-2', 'delete', () => deleteProjects([p.id], t('confirmDeleteProject').replace('{name}', p.name))).classList.add('danger');
    grid.appendChild(card);
  });
  paintProjectCovers();
}

/** Draws the covers again, for example when a picture of a video has arrived. */
function paintProjectCovers() {
  if (state.view !== 'home') return;
  document.querySelectorAll('#projectsGrid canvas').forEach((canvas) => {
    const p = state.projects.find(x => x.id === canvas.dataset.cover);
    if (p) drawProjectCover(canvas, p);
  });
}

/** The first clip of a project in its own format, on a blurred copy of itself. */
function drawProjectCover(canvas, p) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.filter = 'none';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const c = (p.clips || []).find(x => !x.pip) || (p.clips || [])[0];
  const w = Math.min(W, Math.round(H * p.outW / p.outH));
  const picture = c && clipCover(c, w, H);
  if (!picture) return;
  const pw = picture.naturalWidth || picture.width;
  const ph = picture.naturalHeight || picture.height;
  const fill = (x, boxW) => {
    const k = Math.max(boxW / pw, H / ph);
    ctx.drawImage(picture, (pw - boxW / k) / 2, (ph - H / k) / 2, boxW / k, H / k, x, 0, boxW, H);
  };
  if (w < W) {
    ctx.filter = 'blur(18px) brightness(0.45)';
    fill(0, W);
  }
  ctx.filter = buildCssFilter(c);
  fill((W - w) / 2, w);
  ctx.filter = 'none';
}

function openProjectInEditor(projectId) {
  if (state.activeProjectId !== projectId) clearUndo();
  state.activeProjectId = projectId;
  state.timeMs = Math.min(state.timeMs, videoDurationMs(activeProject()));
  releaseOtherVideos(activeProject());
  state.view = 'editor';
  chosenProjects = null;
  document.body.classList.add('in-editor');
  pausePlayback();
  const p = activeProject();
  if (p && p.clips && p.clips.length > 0) {
    state.selectedType = 'clip';
    state.selectedId = p.clips[0].id;
  } else {
    state.selectedType = null;
    state.selectedId = null;
  }
  document.getElementById('viewHome').classList.add('hidden');
  document.getElementById('viewEditor').classList.remove('hidden');
  document.getElementById('btnNavBack').classList.remove('hidden');
  document.getElementById('editorTopControls').classList.remove('hidden');
  document.getElementById('btnExportOpen').classList.remove('hidden');
  applyThemeAndLocale();
}

function returnToHome() {
  if (marking) marking.end();
  endGesture();
  pausePlayback();
  state.view = 'home';
  document.body.classList.remove('in-editor');
  document.getElementById('viewEditor').classList.add('hidden');
  document.getElementById('viewHome').classList.remove('hidden');
  document.getElementById('btnNavBack').classList.add('hidden');
  document.getElementById('editorTopControls').classList.add('hidden');
  document.getElementById('btnExportOpen').classList.add('hidden');
  applyThemeAndLocale();
}
