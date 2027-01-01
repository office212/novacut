/********************************************************************
 * NOTES ON THE PICTURE: mark a place in a frame, write or say what should be different there, and send a few together.
 * The agent gets when, where, and what is under the mark, and an edit for a note can touch nothing else.
 *
 * A note belongs to the footage and not to the clock: after a cut it is where that picture went.
 ********************************************************************/
const NOTES_MAX = 100;
const NOTE_POINTS_MAX = 200;
const NOTE_NEAR_MS = 3000; // an edit for a note reaches this far from it in time
const NOTE_COLOR = '#38BDF8';
const NOTE_STATES = ['draft', 'sent', 'done'];

function cleanNotes(raw) {
  const part = (v) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
  const time = (v) => (typeof v === 'number' && isFinite(v) && v > 0 ? Math.round(v) : 0);
  const key = (v) => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : null);
  return (Array.isArray(raw) ? raw : []).filter(n => n && key(n.id)).slice(0, NOTES_MAX).map(n => ({
    id: n.id, atMs: time(n.atMs), text: String(n.text || '').slice(0, 2000), state: NOTE_STATES.includes(n.state) ? n.state : 'draft',
    ...(n.on && (key(n.on.mediaKey) || key(n.on.clipId)) ? { on: { ...(key(n.on.mediaKey) ? { mediaKey: n.on.mediaKey } : { clipId: n.on.clipId }), ms: time(n.on.ms) } } : {}),
    ...(n.mark && ['box', 'arrow', 'pen'].includes(n.mark.shape) && Array.isArray(n.mark.points) && n.mark.points.length > 1 && n.mark.points.every(Array.isArray)
      ? { mark: { shape: n.mark.shape, points: n.mark.points.slice(0, NOTE_POINTS_MAX).map(([x, y]) => [part(x), part(y)]) } } : {}),
    ...(key(n.voiceKey) ? { voiceKey: n.voiceKey } : {}), ...(typeof n.reply === 'string' && n.reply ? { reply: n.reply.slice(0, 1000) } : {})
  }));
}

const notesOf = (p) => p.notes || [];

/** What footage is seen at a moment: { mediaKey, ms } of the file, or { clipId, ms } for a clip that is drawn. */
function noteAnchor(p, atMs) {
  const { active } = mainTrackAt(p, atMs);
  if (!active) return null;
  return active.type === 'video' && mediaKeyOf(active) ? { mediaKey: mediaKeyOf(active), ms: Math.round(clipSourceMs(active, atMs - active.startMs)) } : { clipId: active.id, ms: Math.round(atMs - active.startMs) };
}

/** Where a note is in the video now: { atMs, gone }. `gone` when its picture was cut out. */
function noteTime(p, n) {
  const last = Math.max(0, videoDurationMs(p) - 1);
  if (!n.on) return { atMs: Math.min(n.atMs, last), gone: false };
  for (const c of p.clips || []) {
    if (n.on.clipId ? c.id !== n.on.clipId : mediaKeyOf(c) !== n.on.mediaKey) continue;
    if (n.on.clipId) { if (n.on.ms < c.durationMs) return { atMs: c.startMs + n.on.ms, gone: false }; continue; }
    const [from, to] = sourceSpan(c);
    if (n.on.ms < from || n.on.ms > to) continue;
    const into = (n.on.ms - from) / (c.speed || 1);
    return { atMs: Math.round(c.startMs + Math.min(c.durationMs - 1, c.reversed ? c.durationMs - into : into)), gone: false };
  }
  return { atMs: Math.min(n.atMs, last), gone: true };
}

/** The mark as a box: { x, y, w, h } in parts of the picture, or null for a note about all of it. */
function markBox(mark) {
  if (!mark) return null;
  const xs = mark.points.map(pt => pt[0]);
  const ys = mark.points.map(pt => pt[1]);
  // An arrow is about what it points at.
  if (mark.shape === 'arrow') { const [x, y] = mark.points[mark.points.length - 1]; return { x: Math.max(0, x - 0.06), y: Math.max(0, y - 0.05), w: 0.12, h: 0.1 }; }
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** What is under a note: the ids of texts and shapes that the mark touches, and of the clips that are seen. */
function underNote(p, n) {
  const { atMs } = noteTime(p, n);
  const box = markBox(n.mark);
  const size = previewSize(p);
  const ctx = document.getElementById('previewCanvas').getContext('2d');
  const seen = (x) => atMs >= x.startMs && atMs < x.startMs + x.durationMs;
  const touches = (cx, cy, w, h) => !box || (Math.abs(cx - box.x - box.w / 2) < (w + box.w) / 2 && Math.abs(cy - box.y - box.h / 2) < (h + box.h) / 2);
  const out = [];
  (p.textLayers || []).filter(tl => tl.text && seen(tl)).forEach((tl) => {
    const m = measureTextLayer(ctx, tl, size.h);
    const at = clipPose(tl, atMs - tl.startMs);
    if (touches(at.posX, at.posY, m.w * at.scale / size.w, m.h * at.scale / size.h)) out.push({ id: tl.id, kind: tl.caption ? 'caption' : 'text', text: tl.text.slice(0, 80) });
  });
  (p.shapes || []).filter(seen).forEach((s) => { const at = clipPose(s, atMs - s.startMs); const k = (s.size || 0.22) * at.scale * Math.min(size.w, size.h); if (touches(at.posX, at.posY, k / size.w, k / size.h)) out.push({ id: s.id, kind: 'shape', shape: s.shape }); });
  visibleClips(p, atMs).forEach(({ c }) => out.push({ id: c.id, kind: c.pip ? 'overlay' : 'clip', name: String(c.name || '').slice(0, 80) }));
  return out;
}

/** A note as an agent gets it. */
function noteForAgent(p, n) {
  const { atMs, gone } = noteTime(p, n);
  const round = (v) => Math.round(v * 1000) / 1000;
  const box = markBox(n.mark);
  return {
    note: n.id, state: n.state, atMs, text: n.text, ...(gone ? { gone: 'The picture of this note was cut out of the video.' } : {}), ...(n.voiceKey && !n.text ? { voiceOnly: 'This was spoken and is not written yet. Ask the person what it says.' } : {}),
    ...(box ? { mark: n.mark.shape, area: { left: round(box.x), top: round(box.y), width: round(box.w), height: round(box.h) } } : {}), under: underNote(p, n), ...(n.reply ? { reply: n.reply } : {})
  };
}

/** Throws when an edit for a note touches something that isn't there. */
function checkNote(before, after, noteId) {
  const n = notesOf(before).find(x => x.id === noteId);
  if (!n) fail('noNote', 'there is no such note', 'אין הערה כזאת', 'note');
  if (n.state === 'draft') fail('notSent', 'the person did not send this note yet', 'ההערה הזאת עוד לא נשלחה', 'note');
  const { atMs } = noteTime(before, n);
  const under = new Set(underNote(before, n).map(x => x.id));
  const far = touchedItems(before, after).items.find(x => !under.has(x.id) && (x.startMs > atMs + NOTE_NEAR_MS || x.endMs < atMs - NOTE_NEAR_MS || (x.what !== 'added' && ['textLayers', 'shapes'].includes(x.list))));
  if (far) fail('outsideNote', `this also touches ${far.id}, which is not where the note is. Change only what is under the note`, 'השינוי נוגע גם במה שלא נמצא במקום ההערה', 'note');
}

/** Draws the marks of the notes at this moment over the preview. Never in an export. */
function drawNotes(ctx, p, timeMs, W, H) {
  notesOf(p).forEach((n, i) => {
    if (n.state === 'done' || Math.abs(noteTime(p, n).atMs - timeMs) > 250) return;
    if (n.mark) drawMark(ctx, n.mark, W, H);
    const box = markBox(n.mark) || { x: 0.02, y: 0.02 };
    ctx.save();
    ctx.fillStyle = NOTE_COLOR;
    ctx.beginPath();
    ctx.arc(Math.max(12, box.x * W), Math.max(12, box.y * H), 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#05070B';
    ctx.font = '700 12px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), Math.max(12, box.x * W), Math.max(12, box.y * H) + 4);
    ctx.restore();
  });
}

function drawMark(ctx, { shape, points }, W, H) {
  const at = points.map(([x, y]) => [x * W, y * H]);
  const path = () => {
    ctx.beginPath();
    if (shape === 'box') { const [[x, y], [x2, y2]] = [at[0], at[at.length - 1]]; ctx.rect(Math.min(x, x2), Math.min(y, y2), Math.abs(x2 - x), Math.abs(y2 - y)); return; }
    ctx.moveTo(...at[0]);
    at.slice(1).forEach(pt => ctx.lineTo(...pt));
    if (shape !== 'arrow') return;
    const [[x, y], [x2, y2]] = [at[0], at[at.length - 1]];
    const turn = Math.atan2(y2 - y, x2 - x);
    [0.5, -0.5].forEach((side) => { ctx.moveTo(x2, y2); ctx.lineTo(x2 - 18 * Math.cos(turn + side), y2 - 18 * Math.sin(turn + side)); });
  };
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  [['rgba(5,7,11,0.7)', 7], [NOTE_COLOR, 3.5]].forEach(([color, width]) => { ctx.strokeStyle = color; ctx.lineWidth = width; path(); ctx.stroke(); });
  ctx.restore();
}

/********************************************************************
 * MARKING
 ********************************************************************/
let marking = null; // { shape, points, end }

/** Lays a sheet over the preview to draw on. then(mark) gets the mark, or null for a note about the whole picture. */
function startMarking(then) {
  if (marking) { marking.end(); return; }
  pausePlayback();
  refreshEditorUI();
  const preview = document.getElementById('previewCanvas');
  const stage = preview.parentElement;
  const sheet = document.createElement('canvas');
  sheet.id = 'noteSheet';
  const bar = document.createElement('div');
  bar.id = 'noteBar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', t('noteNew'));
  const size = previewSize(activeProject());
  const fit = () => {
    Object.assign(sheet.style, { left: `${preview.offsetLeft}px`, top: `${preview.offsetTop}px`, width: `${preview.offsetWidth}px`, height: `${preview.offsetHeight}px` });
    const k = Math.min(3, (preview.offsetWidth * (window.devicePixelRatio || 1)) / size.w) || 1;
    sheet.width = Math.round(size.w * k);
    sheet.height = Math.round(size.h * k);
    sheet.getContext('2d').setTransform(k, 0, 0, k, 0, 0);
  };
  const watch = new ResizeObserver(() => { fit(); });
  const keys = (e) => { if (e.key === 'Escape') { e.stopPropagation(); marking.end(); document.getElementById('btnNote').focus(); } };
  marking = { shape: 'box', points: null, end: () => { marking = null; watch.disconnect(); sheet.remove(); bar.remove(); window.removeEventListener('keydown', keys, true); setOn(document.getElementById('btnNote'), false); } };
  const place = (e) => { const r = sheet.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; };
  sheet.addEventListener('pointerdown', (e) => { sheet.setPointerCapture(e.pointerId); marking.points = [place(e)]; });
  sheet.addEventListener('pointermove', (e) => {
    if (!marking || !marking.points) return;
    const pt = place(e);
    if (marking.shape === 'pen') { if (marking.points.length < NOTE_POINTS_MAX) marking.points.push(pt); } else marking.points = [marking.points[0], pt];
    const ctx = sheet.getContext('2d');
    ctx.clearRect(0, 0, size.w, size.h);
    drawMark(ctx, marking, size.w, size.h);
  });
  sheet.addEventListener('pointerup', () => {
    const { shape, points } = marking || {};
    if (!points) return;
    marking.points = null;
    const xs = points.map(pt => pt[0]);
    const ys = points.map(pt => pt[1]);
    if (Math.max(...xs) - Math.min(...xs) < 0.02 && Math.max(...ys) - Math.min(...ys) < 0.02) return; // a touch and no mark
    marking.end();
    then({ shape, points });
  });
  [['box', 'square'], ['arrow', 'move-up-right'], ['pen', 'pencil']].forEach(([shape, iconName]) => {
    const b = makeButton('btn icon-only', icon(iconName), () => { marking.shape = shape; bar.querySelectorAll('[data-mark]').forEach(x => setOn(x, x === b)); });
    b.dataset.mark = shape;
    b.title = t(`note_${shape}`);
    b.setAttribute('aria-label', t(`note_${shape}`));
    bar.appendChild(setOn(b, shape === marking.shape));
  });
  const whole = makeButton('btn', t('noteWhole'), () => { marking.end(); then(null); });
  whole.id = 'btnNoteWhole';
  const stop = makeButton('btn icon-only', icon('x'), () => marking.end());
  stop.setAttribute('aria-label', t('noteStop'));
  bar.append(whole, stop);
  stage.append(sheet, bar);
  fit();
  watch.observe(preview);
  window.addEventListener('keydown', keys, true);
  setOn(document.getElementById('btnNote'), true);
  bar.querySelector('button').focus();
}

/********************************************************************
 * WRITING OR SAYING IT
 ********************************************************************/
/** Writes down what was said in a voice note, with a speech model that is on this device already. Null if there is none. */
async function writeDownNote(key, ms, signal) {
  const language = state.lang;
  let model = null;
  if (longWorkNow) return null; // the engine is busy
  for (const id of modelsFor(language)) if (!model && await ModelStore.has(id)) model = id;
  if (!model) return null;
  const hear = await localHearing(model, { language, gpu: false, signal });
  const [heard] = await listenToRecordings([{ mediaKey: key, spans: [[0, ms]], ms }], { language, engine: SPEECH_MODELS[model].from, hear, terms: namesForListening(), signal });
  return heard.words.map(w => w.text).join(' ');
}

/** Opens a note to write in: a new one with its mark, or one that is there. */
function openNoteModal({ note = null, mark = null }) {
  const p = activeProject();
  const atMs = Math.round(note ? noteTime(p, note).atMs : state.timeMs);
  openModal(t(note ? 'noteTitle' : 'noteNew'), (body) => {
    let voice = note && note.voiceKey ? { key: note.voiceKey } : null;
    let recording = null;
    const stop = new AbortController();
    modalClosed = () => { stop.abort(); if (recording) { recording.cancelled = true; recording.recorder.stop(); } };
    body.innerHTML = `<canvas class="note-picture" role="img" aria-label="${t('notePlace')}"></canvas>`;
    const canvas = body.querySelector('canvas');
    const size = previewSize(p);
    renderPreviewFrame({ canvas, clean: true, scale: Math.min(1, 420 / size.w), timeMs: atMs });
    const shown = note ? note.mark : mark;
    if (shown) drawMark(canvas.getContext('2d'), shown, size.w, size.h);
    const form = document.createElement('form');
    form.className = 'grid gap-4';
    form.innerHTML = `<div class="field"><label for="noteText">${t('noteWhat')}</label><textarea id="noteText" class="input" rows="3" maxlength="2000" dir="auto" data-first></textarea></div>`;
    const field = form.querySelector('textarea');
    field.value = note ? note.text : '';
    field.placeholder = t('noteExample');
    const say = document.createElement('div');
    say.className = 'stack';
    const drawSay = (message = '') => {
      say.innerHTML = '';
      if (canRecordVoice()) {
        const b = makeButton(`btn block${recording ? ' danger' : ''}`, `${icon(recording ? 'square' : 'mic')}${t(recording ? 'noteStopSaying' : voice ? 'noteSayAgain' : 'noteSay')}`, () => (recording ? recording.recorder.stop() : record()));
        b.id = 'btnNoteSay';
        say.appendChild(b);
      }
      if (voice) {
        const sound = document.createElement('audio');
        sound.controls = true;
        mediaUrl(voice.key).then((url) => { if (url) sound.src = url; });
        say.appendChild(sound);
      }
      if (message) { const line = hint(say, message); line.setAttribute('role', 'status'); }
    };
    const record = async () => {
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { showToast(t('micDenied')); return; }
      const recorder = new MediaRecorder(stream);
      const parts = [];
      const started = performance.now();
      const mine = { recorder, cancelled: stop.signal.aborted };
      recorder.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop());
        recording = null;
        if (mine.cancelled || !parts.length) return;
        const blob = new Blob(parts, { type: recorder.mimeType.replace(/^video\//, 'audio/') || 'audio/webm' });
        voice = { key: uid() };
        registerMedia(voice.key, blob);
        await saveMediaBlob(voice.key, blob);
        drawSay(t('noteWriting'));
        const text = await writeDownNote(voice.key, performance.now() - started, stop.signal).catch(() => null);
        if (stop.signal.aborted) return;
        if (text) field.value = [field.value.trim(), text].filter(Boolean).join(' ');
        drawSay(t(text ? 'noteWritten' : 'noteNotWritten'));
      };
      if (mine.cancelled) { stream.getTracks().forEach(track => track.stop()); return; }
      recording = mine;
      recorder.start(250);
      drawSay();
    };
    drawSay();
    form.appendChild(say);
    const save = makeButton('btn primary block large', t('noteSave'), () => {});
    save.id = 'btnNoteSave';
    save.type = 'submit';
    form.appendChild(save);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = field.value.trim();
      if (!text && !voice) { field.focus(); return; }
      const said = voice ? { voiceKey: voice.key } : {};
      const done = note ? edit('updateNote', { noteId: note.id, text, ...said }) : edit('addNote', { atMs, text, ...said, ...(mark ? { mark } : {}) });
      if (done) openNotesModal();
    });
    body.appendChild(form);
  });
}

/** All notes: what waits to be sent, what the agent has, and what it answered. */
function openNotesModal() {
  const p = activeProject();
  openModal(t('notesTitle'), (body) => {
    const draw = () => keepFocus(body, () => {
      const notes = notesOf(p);
      body.innerHTML = '';
      hint(body, t(notes.length ? 'notesIntro' : 'notesEmpty'));
      const list = document.createElement('ol');
      list.className = 'review-list';
      notes.forEach((n, i) => {
        const { atMs, gone } = noteTime(p, n);
        const row = document.createElement('li');
        row.innerHTML = `<b dir="auto">${esc(n.text || t('noteSpoken'))}</b><small>${i + 1} · <bdi dir="ltr" class="mono">${fmtTimeShort(atMs)}</bdi> · ${t('note_' + n.state)}${gone ? ` · ${t('noteGone')}` : ''}</small>${n.reply ? `<p dir="auto" class="note-reply">${icon('bot')}<span>${esc(n.reply)}</span></p>` : ''}`;
        const buttons = document.createElement('div');
        buttons.className = 'btn-row three';
        buttons.append(
          makeButton('btn', t('noteGo'), () => { state.timeMs = atMs; closeModal(); refreshEditorUI(); followPlayhead(); }),
          makeButton('btn', t('noteEdit'), () => openNoteModal({ note: n })),
          makeButton('btn danger', t('delete'), () => { edit('removeNote', { noteId: n.id }); draw(); })
        );
        row.appendChild(buttons);
        list.appendChild(row);
      });
      body.appendChild(list);
      const add = makeButton('btn block', `${icon('plus')}${t('noteNew')}`, () => { closeModal(); startMarking(mark => openNoteModal({ mark })); });
      add.id = 'btnNoteAdd';
      body.appendChild(add);
      const drafts = notes.filter(n => n.state === 'draft').length;
      if (drafts) {
        const send = makeButton('btn primary block large', `${icon('send')}<span>${t('notesSend').replace('{n}', drafts)}</span>`, () => {
          edit('sendNotes', {});
          noteWaiters.forEach(look => look());
          showToast(t(agentLink ? 'notesSent' : 'notesSentAlone'));
          draw();
        });
        send.id = 'btnNotesSend';
        body.appendChild(send);
      }
      if (notes.some(n => n.state === 'sent') && !agentLink) {
        hint(body, t('notesNoAgent'));
        const connect = makeButton('btn block', `${icon('bot')}${t('agentTitle')}`, () => openAgentModal());
        body.appendChild(connect);
      }
    });
    const answered = ({ projectId, change }) => { if (projectId === p.id && change.source === 'agent') draw(); };
    editListeners.add(answered);
    modalClosed = () => editListeners.delete(answered);
    draw();
  });
}

const noteWaiters = new Set(); // called when notes are sent

/** The notes that were sent and not answered. Waits for some for up to waitMs. */
async function sentNotes(p, waitMs) {
  const sent = () => notesOf(p).filter(n => n.state === 'sent');
  if (!sent().length && waitMs) {
    await new Promise((resolve) => {
      const end = () => { noteWaiters.delete(end); clearTimeout(timer); resolve(); };
      const timer = setTimeout(end, waitMs);
      noteWaiters.add(end);
    });
  }
  return sent().map(n => noteForAgent(p, n));
}

/** The button over the preview says how many notes there are. */
function showNotes() {
  const p = activeProject();
  const count = p ? notesOf(p).filter(n => n.state !== 'done').length : 0;
  const button = document.getElementById('btnNote');
  button.innerHTML = `${icon('message-circle')}<span class="btn-label wide-only">${t('noteBtn')}</span>${count ? `<bdi class="count">${count}</bdi>` : ''}`;
  button.title = t('noteBtn');
  button.setAttribute('aria-label', count ? `${t('noteBtn')}: ${count}` : t('noteBtn'));
}
