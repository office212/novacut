/********************************************************************
 * 11. MODALS (SETTINGS + SHORTCUTS + REAL WEBM VIDEO EXPORT)
 ********************************************************************/
function openModal(title, renderFn) {
  const bd = document.getElementById('modalBackdrop');
  document.getElementById('modalTitle').textContent = title;
  const body = document.getElementById('modalBody');
  body.innerHTML = '';
  renderFn(body);
  modalReturnFocus = document.activeElement;
  bd.classList.remove('hidden');
  bd.classList.add('flex');
  document.getElementById('btnModalClose').focus();
}

let modalReturnFocus = null;

function closeModal() {
  if (exportInProgress) return; // only Cancel stops an export
  const bd = document.getElementById('modalBackdrop');
  bd.classList.add('hidden');
  bd.classList.remove('flex');
  if (modalReturnFocus && modalReturnFocus.focus) modalReturnFocus.focus();
  modalReturnFocus = null;
}

function showToast(msg) {
  const box = document.getElementById('toastBox');
  box.textContent = msg;
  box.style.opacity = '1';
  clearTimeout(box._timer);
  box._timer = setTimeout(() => { box.style.opacity = '0'; }, 2200);
}

function openLanguageModal() {
  openModal(t('language'), (body) => {
    const langs = [
      { code: 'he', label: 'עברית' },
      { code: 'en', label: 'English' },
      { code: 'es', label: 'Español' },
      { code: 'fr', label: 'Français' },
      { code: 'de', label: 'Deutsch' }
    ];
    langs.forEach(l => {
      const btn = document.createElement('button');
      btn.className = `chip-btn w-full py-3 px-4 rounded-2xl text-sm font-extrabold flex items-center justify-between ${state.lang === l.code ? 'active' : ''}`;
      btn.innerHTML = `<span>${l.label}</span><span>${state.lang === l.code ? '✓' : ''}</span>`;
      btn.addEventListener('click', () => {
        state.lang = l.code;
        applyThemeAndLocale();
        closeModal();
        showToast(l.label);
      });
      body.appendChild(btn);
    });
  });
}

function openSettingsModal() {
  openModal(t('settingsTitle'), (body) => {
    const themeSec = document.createElement('div');
    themeSec.className = 'space-y-2';
    themeSec.innerHTML = `
      <div class="text-xs font-extrabold" style="color: var(--text-2);">${t('appearance')}</div>
      <div class="grid grid-cols-2 gap-2">
        <button data-tm="dark" class="chip-btn py-3 rounded-2xl text-xs font-extrabold flex items-center justify-center gap-2 ${state.theme === 'dark' ? 'active' : ''}">${icon('moon')}${t('dark')}</button>
        <button data-tm="light" class="chip-btn py-3 rounded-2xl text-xs font-extrabold flex items-center justify-center gap-2 ${state.theme === 'light' ? 'active' : ''}">${icon('sun')}${t('light')}</button>
      </div>
    `;
    themeSec.querySelector('[data-tm="dark"]').addEventListener('click', () => {
      state.theme = 'dark';
      applyThemeAndLocale();
      openSettingsModal();
    });
    themeSec.querySelector('[data-tm="light"]').addEventListener('click', () => {
      state.theme = 'light';
      applyThemeAndLocale();
      openSettingsModal();
    });
    body.appendChild(themeSec);

    // Keyboard Shortcuts Cheat Sheet
    const kbdSec = document.createElement('div');
    kbdSec.className = 'space-y-1.5 pt-3 border-t';
    kbdSec.style.borderColor = 'var(--line)';
    kbdSec.innerHTML = `
      <div class="text-xs font-extrabold" style="color: var(--text-2);">${t('shortcuts')}</div>
      <div class="grid grid-cols-2 gap-1.5 text-xs">
        <div class="surface-alt p-2 rounded-xl flex justify-between"><span>${t('playPause')}</span><span class="kbd-pill">Space</span></div>
        <div class="surface-alt p-2 rounded-xl flex justify-between"><span>${t('split')}</span><span class="kbd-pill">S</span></div>
        <div class="surface-alt p-2 rounded-xl flex justify-between"><span>${t('duplicate')}</span><span class="kbd-pill">D</span></div>
        <div class="surface-alt p-2 rounded-xl flex justify-between"><span>${t('delete')}</span><span class="kbd-pill">Del</span></div>
        <div class="surface-alt p-2 rounded-xl flex justify-between"><span>${t('undoBtn')} / ${t('redoBtn')}</span><span class="kbd-pill">Ctrl+Z / Y</span></div>
        <div class="surface-alt p-2 rounded-xl flex justify-between"><span>${t('marker')}</span><span class="kbd-pill">M</span></div>
      </div>
    `;
    body.appendChild(kbdSec);

    // Browser capability check (real checks, nothing hard-coded)
    const diagSec = document.createElement('div');
    diagSec.className = 'space-y-1.5 pt-3 border-t';
    diagSec.style.borderColor = 'var(--line)';
    diagSec.innerHTML = `<div class="text-xs font-extrabold" style="color: var(--text-2);">${t('browserCheck')}</div>`;
    let storageKb = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('novacut_')) storageKb += ((localStorage.getItem(key) || '').length * 2) / 1024;
      }
    } catch (e) {}
    const canRecord = typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;
    const swActive = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
    [
      [t('checkExport'), canRecord],
      [t('checkMedia'), MediaDB.supported()],
      [t('checkAudio'), !!(window.AudioContext || window.webkitAudioContext)],
      [t('checkOffline'), isNativeApp() || swActive],
      [t('checkSaved'), true, `${Math.round(storageKb)} KB`]
    ].forEach(([k, ok, v]) => {
      const r = document.createElement('div');
      r.className = 'surface-alt px-3 py-2 rounded-xl flex justify-between text-xs font-bold';
      r.innerHTML = `<span>${k}</span><span class="${ok ? 'text-emerald-400' : 'text-rose-400'} mono">${v || (ok ? '✓' : t('notAvailable'))}</span>`;
      diagSec.appendChild(r);
    });
    body.appendChild(diagSec);

    // About
    const aboutSec = document.createElement('div');
    aboutSec.className = 'pt-3 border-t text-xs font-bold space-y-1';
    aboutSec.style.borderColor = 'var(--line)';
    aboutSec.innerHTML = `
      <div>NovaCut Pro <span class="mono text-accent">v${APP_VERSION}</span> · MIT License · © CC DESIGN</div>
      <a class="text-accent" href="https://github.com/office212/novacut" target="_blank" rel="noopener">github.com/office212/novacut</a>
    `;
    body.appendChild(aboutSec);
  });
}

function openRenameProjectModal(p) {
  openModal(t('rename'), (body) => {
    body.innerHTML = `
      <input id="renInput" type="text" value="${esc(p.name)}" class="surface-input w-full px-3.5 py-2.5 rounded-xl text-sm font-bold outline-none" />
      <button id="btnRenSave" class="brand-grad w-full py-3 rounded-2xl text-xs font-extrabold mt-2">✓</button>
    `;
    body.querySelector('#btnRenSave').addEventListener('click', () => {
      const val = body.querySelector('#renInput').value.trim();
      if (val) {
        p.name = val;
        saveProjects();
        renderHomeProjects();
        closeModal();
      }
    });
  });
}

function createNewProjectWithRatio(w, h) {
  const p = {
    id: uid(),
    name: (state.lang === 'he' ? 'פרויקט חדש ' : 'New Project ') + (state.projects.length + 1),
    createdAt: Date.now(),
    outW: w,
    outH: h,
    fps: 30,
    clips: [
      {
        id: uid(), type: 'scene', scenePreset: 'neonCity', name: 'Scene 1',
        startMs: 0, durationMs: 4000, srcStartMs: 0, speed: 1.0, volume: 1.0, muted: false,
        scale: 1.0, rotation: 0, posX: 0, posY: 0, flipH: false, flipV: false,
        brightness: 0, contrast: 1.0, saturation: 1.0, warmth: 0, opacity: 1.0,
        filter: 'none', transitionIn: 'none', transitionMs: 600,
        reversed: false, freezeFrame: false, chromaKey: false, pip: false, splitMode: 'none', pipCorner: 0
      }
    ],
    textLayers: [],
    shapes: [],
    audioTracks: [],
    markers: []
  };
  state.projects.unshift(p);
  saveProjects();
  openProjectInEditor(p.id);
}
