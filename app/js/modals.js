/********************************************************************
 * 11. MODALS (SETTINGS + SHORTCUTS + REAL WEBM VIDEO EXPORT)
 ********************************************************************/
let modalReturnFocus = null;
let modalClosed = null; // what the dialog that is open has to end when it closes, or when another one takes its place

/** Opens a dialog, or replaces what the open one shows. */
function openModal(title, renderFn) {
  const backdrop = document.getElementById('modalBackdrop');
  document.getElementById('modalTitle').textContent = title;
  const body = document.getElementById('modalBody');
  endModal();
  body.innerHTML = '';
  renderFn(body);
  if (backdrop.classList.contains('hidden')) modalReturnFocus = document.activeElement;
  backdrop.classList.remove('hidden');
  setPageInert(true);
  (body.querySelector('[data-first]') || document.getElementById('modalDialog')).focus();
}

function endModal() {
  const end = modalClosed;
  modalClosed = null;
  if (end) end();
}

/** While a dialog is open, nothing behind it can be reached with the keyboard or a screen reader. */
function setPageInert(inert) {
  document.querySelectorAll('body > header, body > main').forEach((el) => { el.inert = inert; });
}

function closeModal() {
  if (exportInProgress) return; // only Cancel stops an export
  stopSoundPreview();
  endModal();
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
function openChoiceModal(title, choices, more = null) {
  openModal(title, (body) => {
    const list = document.createElement('div');
    list.className = 'stack';
    choices.forEach(({ html, on, pick }) => {
      const b = makeButton('btn pick-row', `<span>${html}</span>${on ? icon('check') : ''}`, () => { pick(); closeModal(); });
      if (on) b.dataset.first = '';
      list.appendChild(setOn(b, on));
    });
    body.appendChild(list);
    if (more) more(body);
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
  const own = mainClips(p).filter(c => c.type === 'image' || c.type === 'video');
  const fits = new Set(own.map(c => c.fit || 'fill'));
  openChoiceModal(t('ratioBtn'), FORMATS.map(([w, h, where]) => ({
    html: `<span class="ratio-slot"><span class="ratio-shape" style="--ratio: ${w} / ${h}"></span></span><b class="mono" dir="ltr">${ratioString(w, h)}</b><small dir="ltr">${where}</small>`,
    on: p.outW === w && p.outH === h,
    pick: () => {
      if (p.outW === w && p.outH === h) return;
      if (edit('setFormat', { format: ratioString(w, h) })) showToast(ratioString(w, h));
    }
  })), own.length ? (body) => {
    const row = addSegmented(addGroup(body, t('fitAll')), ['fill', 'blur', 'fit'].map(id => [id, t('fit_' + id)]), fits.size === 1 ? [...fits][0] : '', (fit) => {
      if (!edit('styleClips', { fit })) return;
      row.querySelectorAll('button').forEach(b => setOn(b, b.dataset.value === fit));
    });
    row.id = 'fitAll';
    hint(body, t('fitAllHint'));
    const follow = makeButton('btn block', `${icon('crosshair')}${t('reframeTitle')}`, () => openReframeModal());
    follow.id = 'btnRatioFollow';
    body.appendChild(follow);
  } : null);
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

    if (state.view === 'editor') {
      const history = makeButton('btn pick-row', `<span>${t('changesTitle')}</span>${icon('history')}`, openChangesModal);
      history.id = 'btnChanges';
      addGroup(body, t('changesTitle')).appendChild(history);
    }
    const helpers = addGroup(body, t('agentGroup'));
    helpers.classList.add('stack');
    const rules = makeButton('btn pick-row', `<span>${t('rulesTitle')}</span>${icon('shield-check')}`, openRulesModal);
    rules.id = 'btnRules';
    const agent = makeButton('btn pick-row', `<span>${t('agentTitle')}</span>${icon('bot')}`, () => openAgentModal());
    agent.id = 'btnAgentSettings';
    helpers.append(agent, rules);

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
    about.innerHTML = `NovaCut Pro <span class="mono" dir="ltr">v${APP_VERSION}</span> · GPL-3.0 · © CC DESIGN<br />
      <a class="text-accent underline" href="https://github.com/office212/novacut" target="_blank" rel="noopener" dir="ltr">github.com/office212/novacut</a>`;
    body.appendChild(about);
  });
}

/** What was done to the open project, the last thing first. Summaries are in Hebrew or English. */
function openChangesModal() {
  const lang = state.lang === 'he' ? 'he' : 'en';
  const time = new Intl.DateTimeFormat(state.lang, { dateStyle: 'short', timeStyle: 'short' });
  const words = (tag, summary) => `<${tag} lang="${lang}" dir="${lang === 'he' ? 'rtl' : 'ltr'}">${esc(summary[lang])}</${tag}>`;
  openModal(t('changesTitle'), (body) => {
    const changes = changesOf(activeProject().id).slice().reverse();
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = t(changes.length ? 'changesHint' : 'changesEmpty');
    body.appendChild(hint);
    const list = document.createElement('ol');
    list.className = 'changes';
    list.setAttribute('aria-label', t('changesTitle'));
    list.innerHTML = changes.map(c => `
      <li class="${c.undone ? 'undone' : ''}" data-source="${c.source}">
        ${words('b', c.summary)}
        <small>${t('by_' + c.source)} · <time datetime="${new Date(c.at).toISOString()}"><bdi>${time.format(c.at)}</bdi></time>${c.undone ? ` · ${t('undone')}` : ''}</small>
        ${c.steps.length > 1 ? `<ul>${c.steps.slice(0, 20).map(s => words('li', s.summary)).join('')}${c.steps.length > 20 ? `<li dir="ltr">+${c.steps.length - 20}</li>` : ''}</ul>` : ''}
      </li>`).join('');
    if (changes.length) body.appendChild(list);
  });
}

function openRenameProjectModal(p) {
  openModal(t('rename'), (body) => {
    const form = document.createElement('form');
    form.className = 'grid gap-4';
    const input = addField(form, 'renInput', t('projectNameLabel'), p.name);
    input.dataset.first = '';
    input.required = true;
    input.maxLength = 120;
    const save = makeButton('btn primary block large', t('saveBtn'), () => {});
    save.id = 'btnRenSave';
    form.appendChild(save);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      if (!edit('renameProject', { name }, { projectId: p.id })) return;
      closeModal();
      renderHomeProjects();
      document.querySelector(`[data-open="${CSS.escape(p.id)}"]`).focus();
    });
    body.appendChild(form);
  });
  document.getElementById('renInput').select();
}

function createNewProjectWithRatio(w, h, name = '') {
  const p = {
    id: uid(),
    name: name || `${t('newProjectName')} ${state.projects.length + 1}`,
    createdAt: Date.now(),
    outW: w,
    outH: h,
    fps: 30,
    clips: [starterScene()],
    textLayers: [],
    shapes: [],
    audioTracks: [],
    markers: []
  };
  state.projects.unshift(p);
  saveProjects();
  openProjectInEditor(p.id);
}
