/********************************************************************
 * "EDIT BY TEXT": what is said, in the library panel. Words are marked and cut, and the video with them.
 *
 * The panel has the text, and three lists of things that can be found in the speech: pauses, hesitations and
 * repetitions, and places for a zoom. Each is a proposal (see cuts.js): it shows on the timeline and can be heard
 * before anything changes, and what is ticked is done in one step that one Undo takes back.
 ********************************************************************/
const TEXT_PAUSE_MS = 700;        // a pause this long is shown between the words
const PARAGRAPH_PAUSE_MS = 1500;
const PARAGRAPH_WORDS = 70;
const PARAGRAPHS_AT_ONCE = 12;
const PROPOSALS_AT_ONCE = 100;

let speechPanel = null; // { tab, units, paras, from, to, limit, … } while it is open
const cutChoice = { level: null, minMs: PAUSE_USUAL.minMs, keepMs: PAUSE_USUAL.keepMs, also: '', zoom: 'calm' };

function openSpeechPanel(tab = 'text') {
  captionList = null;
  proposal = null;
  speechPanel = { tab, units: [], paras: [], from: -1, to: -1, find: '', limit: PARAGRAPHS_AT_ONCE, shown: PROPOSALS_AT_ONCE, rows: [] };
  state.activeShelf = 'text';
  renderShelf();
  const back = document.getElementById('btnSpeechBack');
  if (back) back.focus({ preventScroll: true });
}

/** Closes the panel, with what it proposed. */
function leaveSpeechPanel() {
  if (speechPanel && speechPanel.stop) speechPanel.stop.abort();
  speechPanel = null;
  if (proposal) { proposal = null; renderTimeline(); }
  if (state.skip) pausePlayback();
}

const SPEECH_TABS = { text: ['text-cursor', 'editText'], pauses: ['clock', 'editPauses'], fillers: ['message-circle', 'editFillers'], zooms: ['zoom-in', 'editZooms'] };

function renderSpeechPanel(body) {
  const panel = speechPanel;
  const back = makeButton('btn ghost', `${icon(state.lang === 'he' ? 'arrow-right' : 'arrow-left')}${t('captionsBack')}`, () => {
    leaveSpeechPanel();
    renderShelf();
    const button = document.getElementById('btnEditByText');
    if (button) button.focus();
  });
  back.id = 'btnSpeechBack';
  body.appendChild(back);
  const tabs = addSegmented(body, Object.entries(SPEECH_TABS).map(([id, [sign, key]]) => [id, `${icon(sign)}${t(key)}`]), panel.tab, (tab) => {
    if (tab === panel.tab) return;
    proposal = null;
    if (panel.stop) panel.stop.abort();
    Object.assign(panel, { tab, shown: PROPOSALS_AT_ONCE });
    renderShelf();
    renderTimeline();
  });
  tabs.id = 'speechTabs';
  panel.root = document.createElement('div');
  panel.root.className = 'speech-panel';
  panel.root.dataset.tab = panel.tab;
  body.appendChild(panel.root);
  if (panel.tab === 'text') drawTextTab(panel);
  else drawProposalTab(panel);
}

const hint = (root, text, className = 'hint') => {
  const line = document.createElement('p');
  line.className = className;
  line.textContent = text;
  root.appendChild(line);
  return line;
};

/** What to show when nothing was listened to yet. */
function askToListen(root, key) {
  hint(root, t(key));
  const go = makeButton('btn primary block', `${icon('captions')}${t('speechStart')}`, () => openSpeechModal());
  go.id = 'btnListenFirst';
  root.appendChild(go);
}

/********************************************************************
 * THE TEXT
 ********************************************************************/
/** What can be marked: the words, and the pauses between them. In paragraphs. */
function readUnits(panel) {
  const words = spokenWords(activeProject());
  const units = [];
  const paras = [];
  let count = 0;
  words.forEach((w, i) => {
    const last = words[i - 1];
    const gap = last ? w.startMs - last.endMs : w.startMs;
    if (gap >= TEXT_PAUSE_MS) units.push({ pause: true, startMs: last ? last.endMs : 0, endMs: w.startMs });
    if (!last || gap >= PARAGRAPH_PAUSE_MS || (count >= PARAGRAPH_WORDS && endsSentence(last))) { paras.push({ from: units.length }); count = 0; }
    units.push({ ...w, word: i });
    count++;
  });
  paras.forEach((para, i) => { para.to = (paras[i + 1] ? paras[i + 1].from : units.length) - 1; });
  if (paras.length) paras[0].from = 0;
  Object.assign(panel, { words, units, paras });
}

function drawTextTab(panel) {
  const { root } = panel;
  readUnits(panel);
  if (!panel.words.length) { askToListen(root, 'editTextEmpty'); return; }
  const tools = document.createElement('div');
  tools.className = 'text-tools';
  const cut = makeButton('btn primary', '', () => cutMarked());
  cut.id = 'btnCutWords';
  const play = makeButton('btn', `${icon('play')}${t('editListen')}`, () => playMarked());
  play.id = 'btnPlayWords';
  const more = makeButton('btn', t('editExtend'), () => { panel.extend = !panel.extend; markUnits(); }); // for fingers, and for whoever can't drag
  more.id = 'btnExtendWords';
  const cover = makeButton('btn icon-only', icon('image'), () => {
    const [from, to] = markedUnits(panel);
    const words = panel.units.slice(from, to + 1).filter(u => !u.pause);
    openStockModal({ words: words.slice(0, 6).map(u => u.text.replace(/[.,!?:;"״“”]/g, '')).join(' '), range: { fromMs: Math.max(0, panel.units[from].startMs - 100), toMs: panel.units[to].endMs + 300 } });
  });
  cover.id = 'btnCoverWords';
  cover.setAttribute('aria-label', t('stockCover'));
  cover.title = t('stockCover');
  const find = document.createElement('input');
  Object.assign(find, { type: 'text', id: 'textFind', className: 'input', value: panel.find, maxLength: 200, placeholder: t('editFind'), autocomplete: 'off', dir: 'auto' });
  find.setAttribute('aria-label', t('editFind'));
  find.addEventListener('input', () => { panel.find = find.value; });
  find.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findInText(panel); } });
  const next = makeButton('btn icon-only', icon('search'), () => findInText(panel));
  next.id = 'btnFindNext';
  next.setAttribute('aria-label', t('editFindNext'));
  next.title = t('editFindNext');
  tools.append(cut, play, more, cover, find, next);
  const text = document.createElement('div');
  Object.assign(text, { id: 'spokenText', className: 'spoken-text', tabIndex: 0, lang: Object.values(activeProject().transcripts || {}).map(x => x.language)[0] || '' });
  text.setAttribute('role', 'listbox');
  text.setAttribute('aria-multiselectable', 'true');
  text.setAttribute('aria-label', t('editByText'));
  panel.text = text;
  root.append(tools, text);
  const more2 = document.createElement('div');
  more2.className = 'caption-more';
  panel.seen = new IntersectionObserver((entries) => {
    if (speechPanel !== panel || !entries.some(x => x.isIntersecting) || panel.limit >= panel.paras.length) return;
    panel.limit += PARAGRAPHS_AT_ONCE;
    drawParagraphs(panel);
    panel.seen.unobserve(more2);
    panel.seen.observe(more2);
  }, { rootMargin: '800px' });
  panel.seen.observe(more2);
  root.appendChild(more2);
  const at = panel.units.findIndex(u => u.endMs > state.timeMs);
  panel.limit = Math.max(panel.limit, panel.paras.findIndex(x => x.to >= at) + PARAGRAPHS_AT_ONCE);
  drawParagraphs(panel);
  listenForMarks(panel);
  measureLevels(activeProject()).catch(() => {}); // so that cuts are made where it is quiet
}

/** Writes the paragraphs that changed, and only those. */
function drawParagraphs(panel) {
  const { text, units } = panel;
  panel.paras.slice(0, panel.limit).forEach((para, n) => {
    const html = `<button class="para-time mono" tabindex="-1" aria-hidden="true" dir="ltr">${fmtTimeShort(units[para.from].startMs)}</button>` + units.slice(para.from, para.to + 1).map(u => (u.pause
      ? `<span class="u pause" role="option" aria-label="${esc(t('editPause'))} ${((u.endMs - u.startMs) / 1000).toFixed(1)}"><bdi dir="ltr">${((u.endMs - u.startMs) / 1000).toFixed(1)}</bdi></span>`
      : `<span class="u${u.hesitation ? ' um' : ''}" role="option">${esc(u.text)}</span>`)).join(' ');
    let row = text.children[n];
    if (!row) { row = document.createElement('p'); text.appendChild(row); }
    if (row.written === html) return;
    row.innerHTML = html;
    row.written = html;
    const words = units.slice(para.from, para.to + 1).filter(u => !u.pause).map(u => u.text).join(' ');
    row.dir = lineDirection(words);
  });
  while (text.children.length > Math.min(panel.limit, panel.paras.length)) text.lastChild.remove();
  markUnits();
}

/** The element of a unit, if it is written. */
function unitElement(panel, i) {
  const n = panel.paras.findIndex(x => i <= x.to);
  const row = panel.text.children[n];
  return row ? row.querySelectorAll('.u')[i - panel.paras[n].from] : null;
}

function unitOf(panel, el) {
  const span = el && el.closest && el.closest('.u');
  if (!span || !panel.text.contains(span)) return -1;
  const row = span.parentElement;
  return panel.paras[[...panel.text.children].indexOf(row)].from + [...row.querySelectorAll('.u')].indexOf(span);
}

/** Shows what is marked, and what the buttons would do with it. */
function markUnits() {
  const panel = speechPanel;
  if (!panel || !panel.text) return;
  const [from, to] = markedUnits(panel);
  panel.text.querySelectorAll('[aria-selected="true"]').forEach((el) => { el.removeAttribute('aria-selected'); el.removeAttribute('id'); });
  panel.paras.slice(0, panel.limit).forEach((para, n) => {
    if (from < 0 || para.to < from || para.from > to) return;
    const all = panel.text.children[n].querySelectorAll('.u');
    for (let i = Math.max(from, para.from); i <= Math.min(to, para.to); i++) all[i - para.from].setAttribute('aria-selected', 'true');
  });
  const now = panel.to >= 0 && unitElement(panel, panel.to);
  if (now) { now.id = 'wordNow'; panel.text.setAttribute('aria-activedescendant', 'wordNow'); } else panel.text.removeAttribute('aria-activedescendant');
  const cut = document.getElementById('btnCutWords');
  const range = rangeMarked(panel);
  cut.disabled = !range;
  cut.innerHTML = `${icon('scissors')}<span>${t('editCut')}${range ? ` · <bdi dir="ltr">${((range.toMs - range.fromMs) / 1000).toFixed(1)}</bdi> ${t('secondsShort')}` : ''}</span>`;
  document.getElementById('btnPlayWords').disabled = !range;
  document.getElementById('btnCoverWords').disabled = !range;
  const more = setOn(document.getElementById('btnExtendWords'), panel.extend);
  more.disabled = !range;
}

const markedUnits = (panel) => (panel.to < 0 ? [-1, -1] : [Math.min(panel.from, panel.to), Math.max(panel.from, panel.to)]);

/** The time that goes if what is marked is cut. */
function rangeMarked(panel) {
  const [from, to] = markedUnits(panel);
  if (from < 0) return null;
  const words = panel.units.slice(from, to + 1).filter(u => !u.pause);
  if (!words.length) { // a pause alone: a little of it is left
    const { startMs, endMs } = panel.units[from];
    return { fromMs: startMs ? startMs + 100 : 0, toMs: endMs - 100 };
  }
  return rangeOfWords(activeProject(), panel.words, words[0].word, words[words.length - 1].word);
}

function cutMarked() {
  const panel = speechPanel;
  const [from, to] = markedUnits(panel);
  const range = rangeMarked(panel);
  if (!range) return;
  const words = panel.units.slice(from, to + 1).filter(u => !u.pause);
  const done = words.length ? edit('cutWords', { words: words.map(({ itemId, index }) => ({ itemId, index })) }) : edit('cutRanges', { ranges: [range] });
  if (!done) return;
  panel.extend = false;
  const at = Math.min(from, panel.units.length - 1);
  [panel.from, panel.to] = [at, at];
  markUnits();
  showToast(t('editCutDone').replace('{s}', (done.results[0].removedMs / 1000).toFixed(1)));
}

function playMarked() {
  const panel = speechPanel;
  const [from, to] = markedUnits(panel);
  if (from < 0) return;
  playWithout([], panel.units[from].startMs, Math.max(...panel.units.slice(from, to + 1).map(u => u.endMs)));
}

/** Marks the next place where the words in the field are said. */
function findInText(panel) {
  const wanted = wordsIn(panel.find).map(x => bareWord(x).toLowerCase()).filter(Boolean);
  const { units } = panel;
  const at = units.map((u, i) => i).filter(i => !units[i].pause);
  const start = at.findIndex(i => i > Math.max(panel.from, panel.to));
  const turned = start < 0 ? at.map((_, k) => k) : at.map((_, k) => (k + start) % at.length);
  const hit = wanted.length ? turned.find(k => wanted.every((x, n) => at[k + n] !== undefined && (n < wanted.length - 1 ? sameWord(units[at[k + n]]) === x : sameWord(units[at[k + n]]).startsWith(x)))) : undefined;
  if (hit === undefined) { showToast(t('editNotFound')); return; }
  setMark(at[hit], at[hit + wanted.length - 1]);
}

/** Marks from one unit to another, and brings the last one and its picture into view. */
function setMark(from, to, { seek = true } = {}) {
  const panel = speechPanel;
  Object.assign(panel, { from, to });
  const n = panel.paras.findIndex(x => to <= x.to);
  if (n >= panel.limit) { panel.limit = n + PARAGRAPHS_AT_ONCE; drawParagraphs(panel); } else markUnits();
  const el = unitElement(panel, to);
  if (el) el.scrollIntoView({ block: 'nearest' });
  if (!seek) return;
  if (state.playing) pausePlayback();
  state.timeMs = panel.units[to].startMs;
  refreshEditorUI();
}

/** Marking with a mouse, a finger and the keyboard. */
function listenForMarks(panel) {
  const { text } = panel;
  let drag = null;
  text.addEventListener('pointerdown', (e) => {
    const time = e.target.closest('.para-time');
    const i = time ? panel.paras[[...text.children].indexOf(time.parentElement)].from : unitOf(panel, e.target);
    if (i < 0 || e.button) return;
    const on = e.shiftKey || (panel.extend && panel.from >= 0);
    if (e.pointerType === 'touch') return; // it may be the start of a scroll: see click
    e.preventDefault();
    text.focus({ preventScroll: true });
    drag = { id: e.pointerId };
    text.setPointerCapture(e.pointerId);
    setMark(on ? panel.from : i, i, { seek: !on });
  });
  text.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const i = unitOf(panel, document.elementFromPoint(e.clientX, e.clientY));
    if (i >= 0 && i !== panel.to) setMark(panel.from, i, { seek: false });
  });
  ['pointerup', 'pointercancel'].forEach(name => text.addEventListener(name, () => { drag = null; }));
  text.addEventListener('click', (e) => {
    if (e.pointerType !== 'touch') return;
    const i = unitOf(panel, e.target);
    if (i >= 0) setMark(panel.extend && panel.from >= 0 ? panel.from : i, i);
  });
  text.addEventListener('keydown', (e) => {
    const last = panel.units.length - 1;
    const now = panel.to < 0 ? Math.max(0, panel.units.findIndex(u => u.endMs > state.timeMs)) : panel.to;
    const para = panel.paras.findIndex(x => now <= x.to);
    const rtl = text.children[para] && text.children[para].dir === 'rtl';
    const go = {
      ArrowRight: now + (rtl ? -1 : 1), ArrowLeft: now + (rtl ? 1 : -1), Home: 0, End: last,
      ArrowDown: panel.paras[para + 1] ? panel.paras[para + 1].from : last, ArrowUp: now > panel.paras[para].from ? panel.paras[para].from : panel.paras[Math.max(0, para - 1)].from
    }[e.key];
    if (go !== undefined && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const i = panel.to < 0 && !['Home', 'End'].includes(e.key) ? now : Math.max(0, Math.min(last, go));
      setMark(e.shiftKey && panel.from >= 0 ? panel.from : i, i);
    } else if (e.key === 'Delete' || e.key === 'Backspace') cutMarked();
    else if (e.key === 'Enter') playMarked();
    else if (e.key === 'Escape' && panel.to >= 0) setMark(panel.to, panel.to);
    else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyA') setMark(0, last, { seek: false });
    else return;
    e.preventDefault();
    e.stopPropagation(); // these keys mean other things in the rest of the editor
  });
}

/** Marks the word that is heard now. Called for every frame that plays. */
function followSpokenWord() {
  const panel = speechPanel;
  if (!panel || !panel.text || !panel.text.isConnected) return;
  const { units } = panel;
  let i = panel.heard || 0;
  if (!units[i] || units[i].startMs > state.timeMs) i = 0;
  while (i < units.length - 1 && units[i + 1].startMs <= state.timeMs) i++;
  if (i === panel.heard && panel.heardElement && panel.heardElement.isConnected) return;
  if (panel.heardElement) panel.heardElement.classList.remove('heard');
  Object.assign(panel, { heard: i, heardElement: unitElement(panel, i) });
  const el = panel.heardElement;
  if (!el) return;
  el.classList.add('heard');
  const box = document.getElementById('shelfBody');
  if (state.playing && box.scrollHeight > box.clientHeight) {
    const [inner, outer] = [el.getBoundingClientRect(), box.getBoundingClientRect()];
    if (inner.top < outer.top + 90 || inner.bottom > outer.bottom - 30) box.scrollBy({ top: inner.top - outer.top - outer.height / 2, behavior: 'smooth' });
  }
}

/********************************************************************
 * WHAT IS PROPOSED
 ********************************************************************/
function drawProposalTab(panel) {
  const { root, tab } = panel;
  const p = activeProject();
  const words = spokenWords(p);
  if (tab !== 'pauses' && !words.length) { askToListen(root, tab === 'zooms' ? 'editZoomsEmpty' : 'editFillersEmpty'); return; }
  if (!heardRecordings(p).length) { hint(root, t('speechNoSound'), 'notice'); return; }
  const options = document.createElement('div');
  options.className = 'stack';
  panel.list = document.createElement('div');
  panel.list.className = 'stack';
  root.append(options, panel.list);
  const look = () => findProposal(panel);
  if (tab === 'pauses') {
    hint(options, t('pausesIntro'));
    const level = cutChoice.level === null ? usualPauseLevel(p) : cutChoice.level;
    addSliderControl(options, t('pausesLevel'), -60, -15, 1, level, usualPauseLevel(p), ' dB', (v) => { cutChoice.level = v === usualPauseLevel(p) ? null : v; look(); });
    addSliderControl(options, t('pausesMin'), 0.2, 3, 0.1, cutChoice.minMs / 1000, PAUSE_USUAL.minMs / 1000, ' ' + t('secondsShort'), (v) => { cutChoice.minMs = Math.round(v * 1000); look(); });
    addSliderControl(options, t('pausesKeep'), 0, 1, 0.05, cutChoice.keepMs / 1000, PAUSE_USUAL.keepMs / 1000, ' ' + t('secondsShort'), (v) => { cutChoice.keepMs = Math.round(v * 1000); look(); });
  } else if (tab === 'zooms') {
    hint(options, t('zoomsIntro'));
    const styles = addSegmented(options, Object.keys(ZOOM_STYLES).map(id => [id, t('zooms_' + id)]), cutChoice.zoom, (id) => { cutChoice.zoom = id; renderShelf(true); });
    styles.id = 'zoomStyles';
  } else {
    hint(options, t('fillersIntro'));
    const field = addField(options, 'fillersAlso', t('fillersAlso'), cutChoice.also);
    Object.assign(field, { placeholder: t('fillersAlsoExample'), maxLength: 500, dir: 'auto' });
    field.addEventListener('change', () => { cutChoice.also = field.value; look(); });
  }
  const wait = hint(panel.list, t('measuring'));
  wait.setAttribute('role', 'status');
  panel.stop = new AbortController();
  const { signal } = panel.stop;
  measureLevels(p, { signal, onProgress: (done) => { if (wait.isConnected) wait.textContent = `${t('measuring')} ${Math.floor(done * 100)}%`; } }).then(() => {
    if (signal.aborted || speechPanel !== panel || !panel.list.isConnected) return;
    if (tab === 'pauses' && cutChoice.level === null && !panel.measured) { panel.measured = true; renderShelf(true); return; } // the slider starts at what fits this voice
    look();
  }).catch((e) => {
    if (e.name === 'AbortError' || speechPanel !== panel) return;
    if (tab === 'fillers') { look(); return; } // the cuts are only a little less exact
    wait.textContent = e instanceof SpeechError ? t(e.key) : t('speechCannotHear');
    wait.className = 'notice';
  });
}

/** Looks for what the tab is about, and shows it. */
function findProposal(panel) {
  const p = activeProject();
  const was = proposal && proposal.kind === panel.tab ? new Map(proposal.items.map(x => [x.key, x.on])) : new Map();
  const words = spokenWords(p);
  let items;
  if (panel.tab === 'pauses') {
    items = findPauses(p, { quieterThanDb: cutChoice.level, minMs: cutChoice.minMs, keepMs: cutChoice.keepMs }).map((x) => {
      const after = words.find(w => w.startMs >= x.fromMs - 200);
      const before = words.filter(w => w.endMs <= x.fromMs + 200).slice(-3);
      const next = after ? words.slice(words.indexOf(after), words.indexOf(after) + 3) : [];
      return { ...x, key: x.fromMs, on: true, before, next };
    });
  } else if (panel.tab === 'zooms') {
    items = findZooms(p, { style: cutChoice.zoom, words }).map(x => ({ zoom: x, fromMs: x.startMs, toMs: x.endMs, key: x.startMs, on: true, before: [], said: x.text, next: [] }));
  } else {
    items = findFillers(p, { also: cutChoice.also.split(/[,،;\n]/).map(x => x.trim()).filter(Boolean), words })
      .map(x => ({ ...x, key: `${x.from}-${x.to}`, on: x.sure, before: words.slice(Math.max(0, x.from - 4), x.from), said: x.text, next: words.slice(x.to + 1, x.to + 5) }));
  }
  items.forEach((x) => { if (was.has(x.key)) x.on = was.get(x.key); });
  proposal = { kind: panel.tab, items };
  drawProposal(panel);
  renderTimeline();
}

/** The list of what was found. */
function drawProposal(panel) {
  const { list } = panel;
  list.innerHTML = '';
  const { items } = proposal;
  const zooms = panel.tab === 'zooms';
  const play = (list, from, until) => { playWithout(zooms ? [] : list, from, until); if (zooms) tryZooms(activeProject(), list.map(x => x.zoom)); };
  if (!items.length) { hint(list, t('proposalNone')).setAttribute('role', 'status'); return; }
  const total = hint(list, '');
  total.setAttribute('role', 'status');
  total.id = 'proposalTotal';
  const buttons = document.createElement('div');
  buttons.className = 'stack';
  const all = makeSwitch('check', t('proposalAll'), false, () => {
    const on = !items.every(x => x.on);
    items.forEach((x) => { x.on = on; });
    list.querySelectorAll('.proposal-row input').forEach((box) => { box.checked = on; });
    tell();
  });
  all.id = 'btnProposalAll';
  const hear = makeButton('btn block', `${icon('play')}${t(zooms ? 'zoomsWatch' : 'proposalListen')}`, () => {
    if (state.playing) { pausePlayback(); refreshEditorUI(); return; }
    play(items.filter(x => x.on), state.timeMs >= videoDurationMs(activeProject()) - 500 ? 0 : state.timeMs);
  });
  hear.id = 'btnProposalListen';
  const go = makeButton('btn primary block large', '', () => cutProposed(panel));
  go.id = 'btnProposalCut';
  buttons.append(hear, go, all);
  const rows = document.createElement('ul');
  rows.className = 'proposal-list';
  rows.setAttribute('aria-label', t(SPEECH_TABS[panel.tab][1]));
  const tell = () => {
    const on = items.filter(x => x.on);
    const ms = joinRanges(on).reduce((sum, r) => sum + r.toMs - r.fromMs, 0);
    total.textContent = t('proposalTotal').replace('{n}', on.length).replace('{all}', items.length);
    go.disabled = !on.length;
    go.innerHTML = zooms ? `${icon('zoom-in')}<span>${t('zoomsAdd')}</span>` : `${icon('scissors')}<span>${t('proposalCut')} · <bdi dir="ltr">−${fmtTimeShort(ms)}</bdi></span>`;
    setOn(all, on.length === items.length);
    renderTimeline();
  };
  const write = (x) => {
    const row = document.createElement('li');
    row.className = 'proposal-row';
    const say = (words) => esc(words.map(w => w.text).join(' '));
    const length = `<bdi dir="ltr">${((x.pauseMs || x.toMs - x.fromMs) / 1000).toFixed(1)}</bdi> ${t('secondsShort')}${zooms ? ` · <bdi dir="ltr">×${x.zoom.scale}</bdi>` : ''}`;
    const line = `${say(x.before)} ${zooms ? esc(x.said) : `<mark>${x.said ? esc(x.said) : '…'}</mark>`} ${say(x.next)}`.trim();
    const box = `proposal${items.indexOf(x)}`;
    row.innerHTML = `<input type="checkbox" id="${box}" ${x.on ? 'checked' : ''} /><label for="${box}"><span class="mono" dir="ltr">${fmtTimeShort(x.fromMs)}</span> <small>${length}</small>${x.said || x.before.length || x.next.length ? `<span class="proposal-words" dir="${lineDirection([...x.before, ...x.next, { text: x.said || '' }].map(w => w.text).join(' '))}">${line}</span>` : ''}</label>`;
    row.querySelector('input').addEventListener('change', (e) => { x.on = e.target.checked; tell(); });
    const one = makeButton('btn ghost icon-only', icon('play'), () => play([x], x.fromMs - 1500, x.toMs + 1500));
    one.setAttribute('aria-label', `${t(zooms ? 'zoomsSee' : 'proposalHear')} ${fmtTimeShort(x.fromMs)}`);
    one.title = t(zooms ? 'zoomsSee' : 'proposalHear');
    row.appendChild(one);
    rows.appendChild(row);
  };
  items.slice(0, panel.shown).forEach(write);
  list.append(total, buttons, rows);
  if (items.length > panel.shown) {
    const more = makeButton('btn block', t('proposalMore').replace('{n}', items.length - panel.shown), () => {
      items.slice(panel.shown, panel.shown + PROPOSALS_AT_ONCE).forEach(write);
      panel.shown += PROPOSALS_AT_ONCE;
      if (items.length > panel.shown) more.textContent = t('proposalMore').replace('{n}', items.length - panel.shown); else more.remove();
    });
    more.id = 'btnProposalMore';
    list.appendChild(more);
  }
  tell();
}

function cutProposed(panel) {
  if (panel.tab === 'zooms') {
    const list = proposal.items.filter(x => x.on).map(x => x.zoom);
    const done = editTogether(zoomSteps(list), { source: 'automatic', label: [`Added ${list.length} zooms on what is stressed`, `הוספת ${list.length} זומים על מה שמודגש`] });
    if (done) showToast(t('zoomsAdded').replace('{n}', list.length));
    return;
  }
  const ranges = joinRanges(proposal.items.filter(x => x.on)).map(({ fromMs, toMs }) => ({ fromMs: Math.round(fromMs), toMs: Math.round(toMs) }));
  const label = panel.tab === 'pauses' ? [`Cut ${ranges.length} pauses`, `חיתוך ${ranges.length} הפסקות`] : [`Cut ${ranges.length} hesitations and repetitions`, `חיתוך ${ranges.length} גמגומים וחזרות`];
  const done = editTogether([{ operation: 'cutRanges', args: { ranges } }], { source: 'automatic', label });
  if (done) showToast(t('editCutDone').replace('{s}', (done.results[0].removedMs / 1000).toFixed(1)));
}

/** After a change in the project what is shown is no longer true: it is looked for again. */
function updateSpeechPanel() {
  const panel = speechPanel;
  if (!panel || !panel.root || !panel.root.isConnected || !activeProject()) return;
  if (panel.tab !== 'text' || !panel.text) {
    const open = document.getElementById('btnListenFirst');
    if (open || !spokenWords(activeProject()).length) renderShelf(true); else if (proposal) findProposal(panel);
    return;
  }
  readUnits(panel);
  if (!panel.words.length) { renderShelf(true); return; }
  const last = panel.units.length - 1;
  Object.assign(panel, { from: Math.min(panel.from, last), to: Math.min(panel.to, last), heard: 0 });
  drawParagraphs(panel);
  followSpokenWord();
}

editListeners.add(() => { if (state.view === 'editor') updateSpeechPanel(); });
