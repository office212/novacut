/********************************************************************
 * CAPTIONS: subtitle files (SRT and WebVTT) become titles, and titles become a subtitle file
 ********************************************************************/
/** "00:01:02,500" or "01:02.500" as milliseconds, or null. */
function parseCaptionTime(text) {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (!m) return null;
  return ((+(m[1] || 0) * 60 + +m[2]) * 60 + +m[3]) * 1000 + +(m[4] || '0').padEnd(3, '0');
}

/**
 * The captions of an SRT or WebVTT file, all of them: [{ startMs, endMs, text }], and in `unread` the lines
 * with times that make no sense, such as an end before the start.
 */
function parseCaptions(source) {
  const out = [];
  const unread = [];
  String(source).replace(/\r/g, '').split(/\n{2,}/).forEach((block) => {
    const lines = block.split('\n').filter(l => l.trim());
    const at = lines.findIndex(l => l.includes('-->'));
    if (at < 0) return;
    const [from, to] = lines[at].split('-->').map(part => parseCaptionTime(part.trim().split(/\s+/)[0]));
    // Tags such as <i> and {\an8} are for players; the words are what we keep.
    const text = lines.slice(at + 1).join('\n').replace(/<[^>]*>|\{\\[^}]*\}/g, '').trim();
    if (!text) return;
    if (from === null || to === null || to <= from || to > DAY_MS || text.length > TEXT_MAX) unread.push(lines[at].trim());
    else out.push({ startMs: from, endMs: to, text });
  });
  return { captions: out, unread };
}

const CAPTION_MS = 2500;

/** Captions typed one after another: each begins where the one before it ends. */
function openCaptionsModal() {
  pausePlayback();
  refreshEditorUI();
  let next = Math.round(state.timeMs);
  openModal(t('typeCaptions'), (body) => {
    const form = document.createElement('form');
    form.className = 'grid gap-4';
    const input = addField(form, 'captionLine', t('textContent'), '');
    input.placeholder = t('newCaption');
    input.autocomplete = 'off';
    input.dataset.first = '';
    const at = document.createElement('p');
    at.className = 'hint';
    at.id = 'captionAt';
    at.setAttribute('role', 'status');
    const showTime = () => { at.innerHTML = t('appearsAt').replace('{time}', `<span class="mono" dir="ltr">${fmtTimeShort(next)}</span>`); };
    showTime();
    form.append(at, makeButton('btn primary block large', icon('plus') + t('addToTimeline'), () => {}));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      input.value = '';
      input.focus();
      if (!text) return;
      if (!edit('addCaptions', { captions: [{ text, startMs: next, durationMs: CAPTION_MS }] })) return;
      next += CAPTION_MS;
      showTime();
    });
    body.appendChild(form);
  });
}

function captionLayer(startMs, durationMs, text) {
  return {
    id: uid(), text, startMs, durationMs, caption: true,
    posX: 0.5, posY: 0.86, sizeSp: 24, color: '#FFFFFF', bgColor: 'transparent', font: 'sans',
    stroke: 2.5, fx: 'shadow', animIn: 'none', animOut: 'none'
  };
}

/** Adds the captions of a subtitle file, however many there are, as one edit, and says how it went. */
async function importCaptionFile(file) {
  const { captions, unread } = parseCaptions(await file.text());
  if (!activeProject()) return;
  if (!captions.length) {
    showToast(t('notCaptions'));
    return;
  }
  const all = captions.map(c => ({ text: c.text, startMs: c.startMs, durationMs: Math.max(MIN_ITEM_MS, c.endMs - c.startMs) }));
  const steps = [];
  for (let i = 0; i < all.length; i += CAPTIONS_MAX) steps.push({ operation: 'addCaptions', args: { captions: all.slice(i, i + CAPTIONS_MAX) } });
  const done = editTogether(steps, { label: [`Imported ${captions.length} captions from a file`, `ייבוא ${captions.length} כתוביות מקובץ`] });
  if (!done || !done.saved) return; // a message already says why
  const added = t('captionsImported').replace('{n}', captions.length);
  if (!unread.length) {
    showToast(added);
    return;
  }
  // Nothing is left out in silence.
  openModal(t('importCaptions'), (body) => {
    body.innerHTML = `<p>${added}</p><p class="hint">${t('captionsUnread').replace('{n}', unread.length)}</p>
      <ul class="unread mono" dir="ltr">${unread.slice(0, 50).map(line => `<li>${esc(line)}</li>`).join('')}</ul>`;
  });
}

function srtTime(ms) {
  const part = (n, len = 2) => String(Math.floor(n)).padStart(len, '0');
  return `${part(ms / 3600000)}:${part(ms / 60000 % 60)}:${part(ms / 1000 % 60)},${part(ms % 1000, 3)}`;
}

/** Every title of the project as an SRT file, in the order they appear, without translations; or only those into `language`. Null when there are none. */
function buildSrt(p, language) {
  const layers = (p.textLayers || []).filter(tl => (tl.text || '').trim() && (language ? tl.under && tl.lang === language : !tl.under)).sort((a, b) => a.startMs - b.startMs);
  if (!layers.length) return null;
  // A player lets the first letter decide where a line begins. This sign says it for a Hebrew line that begins with an English name.
  const lines = (tl) => tl.text.trim().replace(/\n{2,}/g, '\n').split('\n').map(line => (lineDirection(line, tl.lang) === 'rtl' && lineDirection(line) === 'ltr' ? '\u200F' : '') + line).join('\n');
  return layers.map((tl, i) =>
    `${i + 1}\n${srtTime(Math.round(tl.startMs))} --> ${srtTime(Math.round(tl.startMs + tl.durationMs))}\n${lines(tl)}\n`
  ).join('\n');
}
