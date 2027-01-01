/********************************************************************
 * THE LIST OF CAPTIONS, in the library panel, so the picture stays in view while they are fixed.
 *
 * It is brought up to date row by row and never built again: whoever is typing in one is not disturbed when an
 * agent, an undo or a cut changes the rest.
 ********************************************************************/
const CAPTION_ROWS = 80; // how many are added at a time: a long talk has thousands

let captionList = null; // { find, replace, limit, root, rows: Map(id -> row) } while it is open

function openCaptionList() {
  const at = mainCaptions(activeProject()).findIndex(tl => tl.startMs + tl.durationMs > state.timeMs);
  captionList = { find: '', replace: '', limit: Math.max(0, at) + CAPTION_ROWS, rows: new Map() };
  state.activeShelf = 'text';
  renderShelf();
  const row = at > 0 && captionList.root.children[at];
  if (row) row.scrollIntoView({ block: 'center' });
}

function closeCaptionList() {
  captionList = null;
  renderShelf();
  const button = document.getElementById('btnEditCaptions');
  if (button) button.focus();
}

function renderCaptionList(body) {
  const list = captionList;
  list.rows.clear();
  const back = makeButton('btn ghost', `${icon(state.lang === 'he' ? 'arrow-right' : 'arrow-left')}${t('captionsBack')}`, closeCaptionList);
  back.id = 'btnCaptionsBack';
  const find = document.createElement('input');
  const replace = document.createElement('input');
  [[find, 'captionFind', 'find'], [replace, 'captionReplace', 'replace']].forEach(([input, id, name]) => {
    Object.assign(input, { type: 'text', id, className: 'input', value: list[name], maxLength: 200, placeholder: t(id), autocomplete: 'off', dir: 'auto' });
    input.setAttribute('aria-label', t(id));
  });
  find.addEventListener('input', () => { list.find = find.value; list.limit = CAPTION_ROWS; updateCaptionList(); });
  replace.addEventListener('input', () => { list.replace = replace.value; });
  const swap = makeButton('btn', t('captionReplaceAll'), () => {
    const done = edit('replaceInCaptions', { find: list.find.trim(), replace: list.replace.trim() });
    if (done) showToast(t('captionsReplaced').replace('{n}', done.changed ? done.results[0].replaced : 0));
  });
  swap.id = 'btnReplaceAll';
  const tools = document.createElement('div');
  tools.className = 'caption-tools';
  const count = document.createElement('p');
  count.className = 'hint';
  count.id = 'captionCount';
  count.setAttribute('role', 'status');
  const names = makeButton('btn', `${icon('badge-check')}${t('namesTitle')}`, () => openNamesModal());
  names.id = 'btnNames';
  const other = makeButton('btn', `${icon('languages')}${t('translateTitle')}`, () => openTranslateModal());
  other.id = 'btnListTranslate';
  tools.append(back, find, replace, swap, names, other, count);
  list.root = document.createElement('ol');
  list.root.className = 'caption-list';
  list.root.setAttribute('aria-label', t('captionsEdit'));
  const more = document.createElement('div'); // more rows are added when this comes into view
  more.className = 'caption-more';
  list.seen = new IntersectionObserver((entries) => {
    if (captionList !== list || !entries.some(x => x.isIntersecting) || list.limit >= list.found) return;
    list.limit += CAPTION_ROWS;
    updateCaptionList();
    list.seen.unobserve(more); // it may still be in view: then it is told again
    list.seen.observe(more);
  }, { rootMargin: '600px' });
  list.seen.observe(more);
  body.append(tools, list.root, more);
  updateCaptionList();
}

/** Makes the rows show the captions as they are now. */
function updateCaptionList() {
  const list = captionList;
  if (!list || !list.root || !list.root.isConnected || !activeProject()) return;
  const wanted = list.find.trim().toLowerCase().replace(/\s+/g, ' ');
  const all = mainCaptions(activeProject());
  const layers = layersByMain(activeProject());
  const has = (tl) => tl.text.toLowerCase().replace(/\s+/g, ' ').includes(wanted);
  const found = wanted ? all.filter(tl => has(tl) || (layers.get(tl.id) || []).some(has)) : all;
  list.found = found.length;
  document.getElementById('captionCount').textContent = all.length ? t('captionsFound').replace('{n}', found.length) : t('captionsNone');
  document.getElementById('btnReplaceAll').disabled = !wanted || !found.length;
  const shown = found.slice(0, list.limit);
  const ids = new Set(shown.map(tl => tl.id));
  list.rows.forEach((row, id) => { if (!ids.has(id)) { row.remove(); list.rows.delete(id); } });
  let after = null;
  shown.forEach((tl) => {
    let row = list.rows.get(tl.id);
    if (!row) { row = captionRow(tl.id); list.rows.set(tl.id, row); }
    fillCaptionRow(row, tl, all);
    fillTranslations(row, tl, layers.get(tl.id) || []);
    const place = after ? after.nextSibling : list.root.firstChild;
    if (place !== row) list.root.insertBefore(row, place);
    after = row;
  });
  markCurrentCaption();
}

/** The number of words before a place in a text. Inside a word, the nearer end of it counts. */
function wordsBefore(text, at) {
  let words = 0;
  for (const m of text.matchAll(/\S+/g)) if (m.index + m[0].length / 2 <= at) words++;
  return words;
}

/** A field for the words of a caption or of a translation. */
function captionInput(id, label, show) {
  const input = document.createElement('textarea');
  input.className = 'input';
  input.maxLength = TEXT_MAX;
  input.setAttribute('aria-label', label);
  let typing = {}; // one undo step for all that is typed at once
  input.addEventListener('focus', show);
  input.addEventListener('input', () => { edit('updateText', { textId: id, text: input.value }, { gesture: typing }); sizeCaptionInput(input); });
  input.addEventListener('change', () => { typing = {}; endGesture(); });
  return input;
}

/** The translations of a caption, below it. One of words that were changed since says so. */
function fillTranslations(row, main, layers) {
  const ids = layers.map(tl => tl.id).join();
  if ((row.dataset.layers || '') !== ids) {
    row.dataset.layers = ids;
    row.querySelectorAll('.caption-under').forEach(x => x.remove());
    layers.forEach((tl) => {
      const under = document.createElement('div');
      under.className = 'caption-under';
      const label = document.createElement('span');
      label.className = 'hint';
      const input = captionInput(tl.id, `${t('textContent')}, ${SPOKEN[tl.lang] || tl.lang}`, row.showCaption);
      input.lang = tl.lang;
      under.append(label, input);
      row.appendChild(under);
    });
  }
  row.querySelectorAll('.caption-under').forEach((under, i) => {
    const tl = layers[i];
    const old = tl.source !== printOf(main.text);
    const words = `${SPOKEN[tl.lang] || tl.lang}${old ? ` · ${t('translateOld')}` : ''}`;
    const label = under.querySelector('.hint');
    if (label.textContent !== words) label.textContent = words;
    under.classList.toggle('old', old);
    fillCaptionInput(under.querySelector('textarea'), tl);
  });
}

function captionRow(id) {
  const row = document.createElement('li');
  row.className = 'caption-row';
  row.dataset.caption = id;
  const caption = () => activeProject().textLayers.find(tl => tl.id === id);
  const play = makeButton('btn ghost caption-time', '', () => {
    const tl = caption();
    [state.selectedType, state.selectedId] = ['text', id];
    const again = state.playing && state.playUntilMs === tl.startMs + tl.durationMs;
    pausePlayback();
    if (!again) {
      state.timeMs = tl.startMs;
      state.playing = true;
      state.playUntilMs = tl.startMs + tl.durationMs;
      state.lastFrameTs = performance.now();
      ensureAudioCtx();
    }
    refreshEditorUI();
  });
  const show = () => { // the picture shows the caption that is being fixed
    const tl = caption();
    if (!tl || state.playing || (state.timeMs >= tl.startMs && state.timeMs < tl.startMs + tl.durationMs)) return;
    state.timeMs = tl.startMs + Math.min(tl.durationMs - 1, 400);
    [state.selectedType, state.selectedId] = ['text', id];
    refreshEditorUI();
  };
  row.showCaption = show;
  const input = captionInput(id, t('textContent'), show);
  const split = () => {
    const at = document.activeElement === input || row.dataset.at !== undefined ? wordsBefore(input.value, +(row.dataset.at ?? input.selectionStart)) : 0;
    const count = wordsIn(input.value).length;
    input.dispatchEvent(new Event('change'));
    const done = edit('splitCaption', { captionId: id, atWord: at > 0 && at < count ? at : Math.max(1, Math.round(count / 2)) });
    const next = done && captionList.rows.get(done.results[0].captionIds[1]);
    if (next) { const field = next.querySelector('textarea'); field.focus(); field.setSelectionRange(0, 0); }
  };
  input.addEventListener('blur', () => { row.dataset.at = input.selectionStart; }); // a click on "split" takes the cursor away
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); split(); }
  });
  const merge = () => {
    const all = mainCaptions(activeProject());
    const next = all[all.findIndex(tl => tl.id === id) + 1];
    if (next) edit('mergeCaptions', { captionIds: [id, next.id] });
  };
  const remove = () => {
    const near = row.nextElementSibling || row.previousElementSibling;
    if (edit('deleteItems', { itemIds: [id] }) && near) near.querySelector('.caption-delete').focus();
  };
  const head = document.createElement('div');
  head.className = 'caption-head';
  head.appendChild(play);
  [['scissors', 'captionSplit', split], ['fold-horizontal', 'captionMerge', merge], ['trash-2', 'captionDelete', remove]].forEach(([sign, key, run]) => {
    const b = makeButton(`btn ghost icon-only caption-${key.slice(7).toLowerCase()}`, icon(sign), run);
    b.setAttribute('aria-label', t(key));
    b.title = t(key);
    head.appendChild(b);
  });
  row.append(head, input);
  return row;
}

/** As high as its text, without a look at the layout: that would be slow for thousands of them. */
function sizeCaptionInput(input) {
  input.rows = Math.max(1, Math.min(8, input.value.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 27)), 0)));
}

/** Shows the words as they are now, unless somebody is typing them. Returns whether they changed. */
function fillCaptionInput(input, tl) {
  const direction = lineDirection(tl.text, tl.lang);
  if (input.dir !== direction) input.dir = direction;
  if (document.activeElement === input || input.value === tl.text) return false;
  input.value = tl.text;
  sizeCaptionInput(input);
  return true;
}

function fillCaptionRow(row, tl, all) {
  const time = `${tl.startMs}-${tl.durationMs}`;
  if (row.dataset.time !== time) {
    row.dataset.time = time;
    const play = row.querySelector('.caption-time');
    play.innerHTML = `${icon('play')}<span class="mono" dir="ltr">${fmtTimeShort(tl.startMs)}</span>`;
    play.setAttribute('aria-label', `${t('captionPlay')} ${fmtTimeShort(tl.startMs)}`);
  }
  if (fillCaptionInput(row.querySelector('textarea'), tl)) delete row.dataset.at;
  row.querySelector('.caption-merge').disabled = all[all.length - 1] === tl;
}

/** Marks the row of the caption that is shown now. Called for every frame that is played. */
function markCurrentCaption() {
  if (!captionList || !captionList.root) return;
  const p = activeProject();
  const was = captionList.current && p.textLayers.find(tl => tl.id === captionList.current);
  const shows = (tl) => tl.caption && !tl.under && state.timeMs >= tl.startMs && state.timeMs < tl.startMs + tl.durationMs;
  if (was && shows(was) && captionList.rows.has(was.id) && captionList.rows.get(was.id).classList.contains('current')) return;
  captionList.root.querySelectorAll('.current').forEach((row) => { row.classList.remove('current'); row.removeAttribute('aria-current'); });
  const now = p.textLayers.find(shows);
  captionList.current = now ? now.id : null;
  const row = now && captionList.rows.get(now.id);
  if (!row) return;
  row.classList.add('current');
  row.setAttribute('aria-current', 'true');
  // Only inside the panel: on a phone the whole page would jump.
  const box = document.getElementById('shelfBody');
  if (state.playing && box.scrollHeight > box.clientHeight && !typingIn('.caption-list')) box.scrollTo({ top: row.offsetTop - box.offsetTop - box.clientHeight / 2, behavior: 'smooth' });
}

editListeners.add(() => { if (state.view === 'editor') updateCaptionList(); });
