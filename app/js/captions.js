/********************************************************************
 * CAPTIONS: subtitle files (SRT and WebVTT) become titles, and titles become a subtitle file
 ********************************************************************/
/** "00:01:02,500" or "01:02.500" as milliseconds, or null. */
function parseCaptionTime(text) {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (!m) return null;
  return ((+(m[1] || 0) * 60 + +m[2]) * 60 + +m[3]) * 1000 + +(m[4] || '0').padEnd(3, '0');
}

/** The captions of an SRT or WebVTT file: [{ startMs, endMs, text }]. */
function parseCaptions(source) {
  const out = [];
  String(source).replace(/\r/g, '').split(/\n{2,}/).forEach((block) => {
    const lines = block.split('\n').filter(l => l.trim());
    const at = lines.findIndex(l => l.includes('-->'));
    if (at < 0) return;
    const [from, to] = lines[at].split('-->').map(part => parseCaptionTime(part.trim().split(/\s+/)[0]));
    // Tags such as <i> and {\an8} are for players; the words are what we keep.
    const text = lines.slice(at + 1).join('\n').replace(/<[^>]*>|\{\\[^}]*\}/g, '').trim();
    if (from === null || to === null || to <= from || !text) return;
    out.push({ startMs: from, endMs: to, text: text.slice(0, 300) });
  });
  return out.slice(0, 1000);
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
      const layer = captionLayer(next, CAPTION_MS, text);
      commitEdit(() => {
        activeProject().textLayers.push(layer);
        state.selectedType = 'text';
        state.selectedId = layer.id;
      });
      next += layer.durationMs;
      showTime();
    });
    body.appendChild(form);
  });
}

function captionLayer(startMs, durationMs, text) {
  return {
    id: uid(), text, startMs, durationMs: Math.max(MIN_ITEM_MS, durationMs), caption: true,
    posX: 0.5, posY: 0.86, sizeSp: 24, color: '#FFFFFF', bgColor: 'transparent', font: 'sans',
    stroke: 2.5, fx: 'shadow', animIn: 'none', animOut: 'none'
  };
}

/** Adds the captions of a subtitle file as titles. Returns how many. */
async function importCaptionFile(file) {
  const p = activeProject();
  const captions = parseCaptions(await file.text());
  if (!captions.length || !p) return 0;
  pushUndo();
  captions.forEach(c => p.textLayers.push(captionLayer(c.startMs, c.endMs - c.startMs, c.text)));
  saveProjects();
  refreshEditorUI();
  return captions.length;
}

function srtTime(ms) {
  const part = (n, len = 2) => String(Math.floor(n)).padStart(len, '0');
  return `${part(ms / 3600000)}:${part(ms / 60000 % 60)}:${part(ms / 1000 % 60)},${part(ms % 1000, 3)}`;
}

/** Every title of the project as an SRT file, in the order they appear. Null when there are none. */
function buildSrt(p) {
  const layers = (p.textLayers || []).filter(tl => (tl.text || '').trim()).sort((a, b) => a.startMs - b.startMs);
  if (!layers.length) return null;
  return layers.map((tl, i) =>
    `${i + 1}\n${srtTime(Math.round(tl.startMs))} --> ${srtTime(Math.round(tl.startMs + tl.durationMs))}\n${tl.text.trim().replace(/\n{2,}/g, '\n')}\n`
  ).join('\n');
}
