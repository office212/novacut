/********************************************************************
 * 11. MODALS (SETTINGS + SHORTCUTS + REAL WEBM VIDEO EXPORT)
 ********************************************************************/
let modalReturnFocus = null;

/** Opens a dialog, or replaces what the open one shows. */
function openModal(title, renderFn) {
  const backdrop = document.getElementById('modalBackdrop');
  document.getElementById('modalTitle').textContent = title;
  const body = document.getElementById('modalBody');
  body.innerHTML = '';
  renderFn(body);
  if (backdrop.classList.contains('hidden')) modalReturnFocus = document.activeElement;
  backdrop.classList.remove('hidden');
  setPageInert(true);
  (body.querySelector('[data-first]') || document.getElementById('modalDialog')).focus();
}

/** While a dialog is open, nothing behind it can be reached with the keyboard or a screen reader. */
function setPageInert(inert) {
  document.querySelectorAll('body > header, body > main').forEach((el) => { el.inert = inert; });
}

function closeModal() {
  if (exportInProgress) return; // only Cancel stops an export
  stopSoundPreview();
  document.getElementById('modalBackdrop').classList.add('hidden');
  setPageInert(false);
  // The panel with the button that opened the dialog may have been drawn again since.
  const back = modalReturnFocus && (modalReturnFocus.isConnected ? modalReturnFocus : document.getElementById(modalReturnFocus.id));
  if (back) back.focus();
  modalReturnFocus = null;
}

function showToast(msg) {
  const box = document.getElementById('toastBox');
  box.textContent = msg;
  box.classList.add('show');
  clearTimeout(box._timer);
  box._timer = setTimeout(() => box.classList.remove('show'), 2600);
}

const LANGUAGES = { he: 'עברית', en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch' };

/** A dialog with one button per choice. `choices` are { html, on, pick }. */
function openChoiceModal(title, choices) {
  openModal(title, (body) => {
    const list = document.createElement('div');
    list.className = 'stack';
    choices.forEach(({ html, on, pick }) => {
      const b = makeButton('btn pick-row', `<span>${html}</span>${on ? icon('check') : ''}`, () => { pick(); closeModal(); });
      if (on) b.dataset.first = '';
      list.appendChild(setOn(b, on));
    });
    body.appendChild(list);
  });
}

function openLanguageModal() {
  openChoiceModal(t('language'), Object.keys(LANGUAGES).map(code => ({
    html: `<span lang="${code}">${LANGUAGES[code]}</span>`,
    on: state.lang === code,
    pick: () => {
      state.lang = code;
      applyThemeAndLocale();
      showToast(LANGUAGES[code]);
    }
  })));
}

function openRatioModal() {
  const p = activeProject();
  if (!p) return;
  openChoiceModal(t('ratioBtn'), FORMATS.map(([w, h, where]) => ({
    html: `<span class="ratio-slot"><span class="ratio-shape" style="--ratio: ${w} / ${h}"></span></span><b class="mono" dir="ltr">${ratioString(w, h)}</b><small dir="ltr">${where}</small>`,
    on: p.outW === w && p.outH === h,
    pick: () => {
      if (p.outW === w && p.outH === h) return;
      commitEdit(() => { p.outW = w; p.outH = h; });
      showToast(ratioString(w, h));
    }
  })));
}

function openSettingsModal() {
  openModal(t('settingsBtn'), (body) => {
    const theme = addSegmented(addGroup(body, t('appearance')), [['dark', `${icon('moon')}${t('dark')}`], ['light', `${icon('sun')}${t('light')}`]], state.theme, (name) => {
      state.theme = name;
      applyThemeAndLocale();
      theme.querySelectorAll('button').forEach(b => setOn(b, b.dataset.value === name));
    });
    addGroup(body, t('language')).appendChild(
      makeButton('btn pick-row', `<span>${LANGUAGES[state.lang]}</span>${icon('globe')}`, openLanguageModal));

    const facts = (label, rows) => {
      const list = document.createElement('dl');
      list.className = 'facts';
      list.innerHTML = rows.map(([name, value]) => `<div><dt>${name}</dt>${value}</div>`).join('');
      addGroup(body, label).appendChild(list);
    };
    facts(t('shortcuts'), [
      [t('playPause'), ['Space']], [t('stepKeys'), ['←', '→']], [t('split'), ['S']], [t('duplicate'), ['D']], [t('delete'), ['Del']],
      [t('marker'), ['M']], [t('undoBtn'), ['Ctrl+Z']], [t('redoBtn'), ['Ctrl+Y']]
    ].map(([name, keys]) => [name, `<dd dir="ltr">${keys.map(k => `<kbd>${k}</kbd>`).join(' ')}</dd>`]));

    // Browser capability check (real checks, nothing hard-coded)
    let storageKb = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('novacut_')) storageKb += ((localStorage.getItem(key) || '').length * 2) / 1024;
      }
    } catch (e) {}
    const canRecord = typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;
    const swActive = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
    facts(t('browserCheck'), [
      [t('checkExport'), canRecord],
      [t('checkMedia'), MediaDB.supported()],
      [t('checkAudio'), !!(window.AudioContext || window.webkitAudioContext)],
      [t('checkOffline'), isNativeApp() || swActive]
    ].map(([name, ok]) => [name, `<dd class="${ok ? 'ok' : 'bad'}">${t(ok ? 'available' : 'notAvailable')}</dd>`])
      .concat([[t('checkSaved'), `<dd class="mono" dir="ltr">${Math.round(storageKb)} KB</dd>`]]));

    const about = document.createElement('p');
    about.className = 'hint';
    about.innerHTML = `NovaCut Pro <span class="mono" dir="ltr">v${APP_VERSION}</span> · MIT License · © CC DESIGN<br />
      <a class="text-accent underline" href="https://github.com/office212/novacut" target="_blank" rel="noopener" dir="ltr">github.com/office212/novacut</a>`;
    body.appendChild(about);
  });
}

function openRenameProjectModal(p) {
  openModal(t('rename'), (body) => {
    const form = document.createElement('form');
    form.className = 'grid gap-4';
    const input = addField(form, 'renInput', t('projectNameLabel'), p.name);
    input.dataset.first = '';
    input.required = true;
    const save = makeButton('btn primary block large', t('saveBtn'), () => {});
    save.id = 'btnRenSave';
    form.appendChild(save);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      p.name = name;
      saveProjects();
      closeModal();
      renderHomeProjects();
      document.querySelector(`[data-open="${CSS.escape(p.id)}"]`).focus();
    });
    body.appendChild(form);
  });
  document.getElementById('renInput').select();
}

function createNewProjectWithRatio(w, h) {
  const p = {
    id: uid(),
    name: `${t('newProjectName')} ${state.projects.length + 1}`,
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
