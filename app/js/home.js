/********************************************************************
 * 5. HOME DASHBOARD RENDERING
 ********************************************************************/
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

function renderHomeProjects() {
  const grid = document.getElementById('projectsGrid');
  grid.innerHTML = '';
  const q = (state.searchQuery || '').toLowerCase();
  const filtered = state.projects.filter(p => !q || (p.name || '').toLowerCase().includes(q));
  document.getElementById('projectCountBadge').textContent = String(filtered.length);

  filtered.forEach(p => {
    const dur = fmtTimeShort(videoDurationMs(p));
    const ratio = ratioString(p.outW, p.outH);
    const card = document.createElement('div');
    card.className = 'surface-card rounded-2xl p-4 flex flex-col justify-between gap-3 transition hover-accent cursor-pointer group';
    card.innerHTML = `
      <div class="flex items-center gap-3.5 min-w-0" data-open="${esc(p.id)}">
        <div class="w-16 h-16 rounded-2xl brand-grad flex flex-col items-center justify-center shrink-0 group-hover:scale-105 transition">
          ${icon('film')}
          <span class="text-[10px] font-black mono mt-0.5">${ratio}</span>
        </div>
        <div class="min-w-0 flex-1">
          <h4 class="font-black text-sm sm:text-base truncate">${esc(p.name)}</h4>
          <p class="text-xs mt-1 mono" style="color: var(--text-2);">
            ${(p.clips || []).length} ${t('clipsWord')} • ${dur} • ${Number(p.fps) || 30}fps
          </p>
          <span class="inline-block mt-2 text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg accent-soft text-accent">
            ${t('openEditor')}
          </span>
        </div>
      </div>
      <div class="flex items-center justify-end gap-1.5 pt-2 border-t" style="border-color: var(--line);">
        <button data-dup class="chip-btn px-2.5 h-8 rounded-xl flex items-center gap-1 text-xs font-bold" title="${t('duplicate')}">${icon('copy')}${t('duplicate')}</button>
        <button data-ren class="chip-btn w-8 h-8 rounded-xl flex items-center justify-center text-xs" title="${t('rename')}" aria-label="${t('rename')}">${icon('pencil')}</button>
        <button data-del class="chip-btn w-8 h-8 rounded-xl flex items-center justify-center text-xs text-rose-400" title="${t('delete')}" aria-label="${t('delete')}">${icon('trash-2')}</button>
      </div>
    `;
    card.querySelector(`[data-open]`).addEventListener('click', () => openProjectInEditor(p.id));
    card.querySelector(`[data-dup]`).addEventListener('click', (e) => {
      e.stopPropagation();
      const copy = JSON.parse(JSON.stringify(p));
      copy.id = uid();
      copy.name = `${p.name} (${t('copySuffix')})`;
      copy.createdAt = Date.now();
      state.projects.unshift(copy);
      saveProjects();
      renderHomeProjects();
      showToast(t('duplicate') + ' ✓');
    });
    card.querySelector(`[data-ren]`).addEventListener('click', (e) => {
      e.stopPropagation();
      openRenameProjectModal(p);
    });
    card.querySelector(`[data-del]`).addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.projects.length <= 1) {
        showToast(t('keepOneProject'));
        return;
      }
      if (!confirm(t('confirmDeleteProject').replace('{name}', p.name))) return;
      if (p.id === state.activeProjectId) { state.undoStack = []; state.redoStack = []; }
      const orphanedKeys = [
        ...(p.clips || []).map(c => c.imgKey || c.mediaKey),
        ...(p.audioTracks || []).map(a => a.mediaKey)
      ].filter(Boolean);
      state.projects = state.projects.filter(x => x.id !== p.id);
      orphanedKeys.forEach(deleteUnusedMediaKey);
      saveProjects();
      renderHomeProjects();
      showToast(t('delete') + ' ✓');
    });
    grid.appendChild(card);
  });
}

function openProjectInEditor(projectId) {
  if (state.activeProjectId !== projectId) {
    state.undoStack = [];
    state.redoStack = [];
  }
  state.activeProjectId = projectId;
  state.timeMs = Math.min(state.timeMs, videoDurationMs(activeProject()));
  releaseOtherVideos(activeProject());
  state.view = 'editor';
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
  document.getElementById('editorTopControls').classList.add('flex');
  document.getElementById('btnExportOpen').classList.remove('hidden');
  document.getElementById('btnExportOpen').classList.add('flex');
  applyThemeAndLocale();
}

function returnToHome() {
  pausePlayback();
  state.view = 'home';
  document.body.classList.remove('in-editor');
  document.getElementById('viewEditor').classList.add('hidden');
  document.getElementById('viewHome').classList.remove('hidden');
  document.getElementById('btnNavBack').classList.add('hidden');
  document.getElementById('editorTopControls').classList.add('hidden');
  document.getElementById('editorTopControls').classList.remove('flex');
  document.getElementById('btnExportOpen').classList.add('hidden');
  document.getElementById('btnExportOpen').classList.remove('flex');
  applyThemeAndLocale();
}
