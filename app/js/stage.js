/********************************************************************
 * THE STAGE: taking hold of what is seen on the preview. Drag to move, a corner to resize, the round handle to
 * turn, and a double click to write in a title where it stands.
 ********************************************************************/
const STAGE_COLOR = '#FF7A1A';
const TURN_HANDLE_PX = 26; // how far from its box the handle for turning is, in the renderer's units

/** The size that the picture of a clip takes in the frame, before its own zoom. */
function pictureSize(c, W, H) {
  const media = c.type === 'image' ? clipImage(c) : c.type === 'video' ? (videoEntry(c) || {}).el : null;
  const mw = media && (media.videoWidth || media.naturalWidth || media.width);
  const mh = media && (media.videoHeight || media.naturalHeight || media.height);
  if (!mw || !mh) return { w: W, h: H };
  const k = c.fit === 'fit' || hasBackdrop(c) ? Math.min(W / mw, H / mh) : c.fit === 'blur' ? 0 : Math.max(W / mw, H / mh);
  return k ? { w: mw * k, h: mh * k } : { w: W, h: H };
}

/** How far a clip can be moved each way: until its edge is at the edge of the frame, or its middle is, if that is farther. */
function clipReach(p, c, scale) {
  const { w: W, h: H } = previewSize(p);
  const size = c.pip ? { w: W, h: H } : pictureSize(c, W, H);
  return { x: Math.min(8, Math.max(1, size.w * scale / W - 1)), y: Math.min(8, Math.max(1, size.h * scale / H - 1)) };
}

const canBeHeld = (c) => c.pip || (state.activeClipTab === 'transform' && state.selectedType === 'clip' && state.selectedId === c.id); // the main picture only while its place is worked on

/** The box around something on the stage, in the renderer's units: { type, item, cx, cy, w, h, angle, pose }, or null if it can't be held. */
function boxOnStage(p, type, item, timeMs) {
  const { w: W, h: H } = previewSize(p);
  const localMs = timeMs - item.startMs;
  if (localMs < 0 || localMs >= item.durationMs) return null;
  if (type === 'clip' && (!canBeHeld(item) || (item.splitMode && item.splitMode !== 'none' && item.pip))) return null;
  const pose = isCornerWindow({ type, item }) ? { ...cornerPlace(item.pipCorner || 0, W, H), scale: 1, rotation: 0, opacity: 1 } : clipPose(item, localMs);
  const angle = type === 'shape' && item.shape === 'pixelate' ? 0 : (pose.rotation * Math.PI) / 180;
  if (type === 'clip') {
    const size = item.pip && !isFreeOverlay(item) ? { w: W * PIP_PART, h: H * PIP_PART } : pictureSize(item, W, H);
    return { type, item, pose, angle, cx: W / 2 + pose.posX * (W / 2), cy: H / 2 + pose.posY * (H / 2), w: size.w * pose.scale, h: size.h * pose.scale };
  }
  if (type === 'shape') {
    const size = (item.size || 0.22) * Math.min(W, H) * pose.scale + 16;
    return { type, item, pose, angle, cx: pose.posX * W, cy: pose.posY * H, w: size, h: size };
  }
  const m = measureTextLayer(document.getElementById('previewCanvas').getContext('2d'), item, H);
  return { type, item, pose, angle, cx: pose.posX * W, cy: pose.posY * H, w: m.w * pose.scale + 36, h: m.h * pose.scale + 16 };
}

function selectedOnStage(p, timeMs) {
  const list = { text: p.textLayers, shape: p.shapes, clip: p.clips }[state.selectedType];
  const item = list && list.find(x => x.id === state.selectedId);
  return item ? boxOnStage(p, state.selectedType, item, timeMs) : null;
}

/** Where a point of a box is in the frame. u and v go from -1 to 1. */
function cornerOf(box, u, v, out = 0) {
  const x = u * box.w / 2;
  const y = v * (box.h / 2 + out);
  return [box.cx + x * Math.cos(box.angle) - y * Math.sin(box.angle), box.cy + x * Math.sin(box.angle) + y * Math.cos(box.angle)];
}

const BOX_CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

/** The handle for turning is above the box, or below or inside it where there is no room. */
function turnHandle(box, W, H) {
  const inFrame = ([x, y]) => x > 6 && x < W - 6 && y > 6 && y < H - 6;
  const places = [cornerOf(box, 0, -1, TURN_HANDLE_PX), cornerOf(box, 0, 1, TURN_HANDLE_PX), cornerOf(box, 0, -1, -TURN_HANDLE_PX)];
  return places.find(inFrame) || [W / 2, TURN_HANDLE_PX];
}

/** The box and the handles around what is selected. */
function drawStageBox(ctx, p, timeMs, W, H) {
  const canvas = document.getElementById('previewCanvas');
  if (ctx.canvas === canvas) canvas.parentElement.classList.remove('holds');
  if (state.playing || state.typingOn || (state.trackMuted[{ clip: 'video', text: 'text', shape: 'shape' }[state.selectedType]])) return;
  const box = selectedOnStage(p, timeMs);
  if (!box) return;
  if (ctx.canvas === canvas) canvas.parentElement.classList.add('holds'); // the big Play button would be in the way
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = STAGE_COLOR;
  ctx.save();
  ctx.translate(box.cx, box.cy);
  ctx.rotate(box.angle);
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(-box.w / 2, -box.h / 2, box.w, box.h);
  ctx.restore();
  ctx.fillStyle = '#FFFFFF';
  const dot = ([x, y], r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); };
  BOX_CORNERS.forEach(([u, v]) => dot(cornerOf(box, u, v), 5));
  if (box.item.shape !== 'pixelate') {
    ctx.fillStyle = STAGE_COLOR;
    ctx.strokeStyle = '#FFFFFF';
    dot(turnHandle(box, W, H), 6);
  }
  ctx.restore();
}

/** Whether a point is in a box, or as near to it as a finger needs. */
function inBox(box, x, y, room = 0) {
  const dx = x - box.cx;
  const dy = y - box.cy;
  return Math.abs(dx * Math.cos(box.angle) + dy * Math.sin(box.angle)) < box.w / 2 + room && Math.abs(dy * Math.cos(box.angle) - dx * Math.sin(box.angle)) < box.h / 2 + room;
}

/** What is under a point of the stage, from the top down. */
function findOnStage(p, x, y) {
  const { w: W, h: H } = previewSize(p);
  const first = (type, list) => {
    for (let i = list.length - 1; i >= 0; i--) {
      if (type === 'text' && !list[i].text) continue;
      const box = boxOnStage(p, type, list[i], state.timeMs);
      // A picture over the whole frame can be held once it is selected. Until then a click plays, as it does everywhere.
      if (box && type === 'clip' && box.w * box.h > W * H * 0.7 && !(state.selectedType === 'clip' && state.selectedId === list[i].id)) continue;
      if (box && inBox(box, x, y, Math.max(0, 18 - box.h / 2))) return box;
    }
    return null;
  };
  return (state.trackMuted.text ? null : first('text', p.textLayers || [])) || (state.trackMuted.shape ? null : first('shape', p.shapes || [])) || (state.trackMuted.video ? null : first('clip', p.clips || []));
}

/** A small picture that is still in its corner. Once it is moved it becomes a window that can be anywhere. */
const isCornerWindow = ({ type, item }) => type === 'clip' && item.pip && !isFreeOverlay(item) && !isWindow(item);

/** The operations that give something on the stage another place, size or turn: at this moment only, if it moves by itself. */
function poseSteps({ type, item, was }, change) {
  const offsetMs = Math.max(0, Math.min(item.durationMs, Math.round(state.timeMs - item.startMs)));
  const step = (operation, args) => ({ operation, args });
  if (isCornerWindow({ type, item })) return [step('updateClip', { clipId: item.id, pipCorner: 5 }), step('setClipPose', { clipId: item.id, ...change })];
  if (type === 'clip') return [step('setClipPose', { clipId: item.id, offsetMs, ...change })];
  if (item.keyframes) return [step('setLayerPose', { layerId: item.id, offsetMs, ...change })];
  const { scale, ...rest } = change;
  const size = scale === undefined ? {} : type === 'text' ? { sizeSp: Math.round(Math.max(8, Math.min(120, was.sizeSp * scale)) * 10) / 10 } : { size: Math.round(Math.max(0.05, Math.min(1, was.size * scale)) * 1000) / 1000 };
  return [type === 'text' ? step('updateText', { textId: item.id, ...rest, ...size }) : step('updateShape', { shapeId: item.id, ...rest, ...size })];
}

let nudging = null; // what the presses of the keys that move something share, until they rest: { step, timer, held, start, change }

/** Moves, resizes or turns what is selected on the stage with the keyboard. Returns whether the key did something. */
function stageKey(e) {
  const p = activeProject();
  const box = p && selectedOnStage(p, state.timeMs);
  if (!box || state.playing || e.ctrlKey || e.metaKey || e.altKey) return false;
  if (nudging && !(nudging.held.item.id === box.item.id && gesture && gesture.token === nudging.step)) { clearTimeout(nudging.timer); nudging = null; } // something else was done meanwhile
  const { type, item } = nudging ? nudging.held : box;
  const change = { ...(nudging ? nudging.change : {}) };
  const pose = { ...(nudging ? nudging.start : box.pose), ...change };
  if (e.key === 'Enter' && type === 'text') { typeOnStage(item.id); return true; }
  const far = (type === 'clip' ? 2 : 1) * (e.shiftKey ? 0.05 : 0.01);
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (arrows[e.key]) {
    const reach = type === 'clip' ? clipReach(p, item, pose.scale) : null;
    const keep = (v, most) => (reach ? Math.max(-most, Math.min(most, v)) : Math.max(0.02, Math.min(0.98, v)));
    Object.assign(change, { posX: keep(pose.posX + arrows[e.key][0] * far, reach && reach.x), posY: keep(pose.posY + arrows[e.key][1] * far, reach && reach.y) });
  } else if (e.key === '+' || e.key === '=' || e.key === '-') {
    const k = e.key === '-' ? 1 / 1.05 : 1.05;
    change.scale = type !== 'clip' && !item.keyframes ? (change.scale || 1) * k : Math.max(0.05, Math.min(type === 'clip' ? 4 : 10, pose.scale * k));
  } else if (e.key === '[' || e.key === ']') {
    change.rotation = (pose.rotation + (e.key === ']' ? 1 : -1) * (e.shiftKey ? 15 : 1)) % 360;
  } else return false;
  if (!nudging) nudging = { step: {}, start: { ...box.pose }, held: { type, item: JSON.parse(JSON.stringify(item)), was: { sizeSp: item.sizeSp || 30, size: item.size || 0.22 } } };
  nudging.change = change;
  clearTimeout(nudging.timer);
  nudging.timer = setTimeout(() => { nudging = null; endGesture(); refreshEditorUI(); }, 700);
  editTogether(poseSteps(nudging.held, change), { gesture: nudging.step, save: false });
  return true;
}

function initStage(togglePlay) {
  const canvas = document.getElementById('previewCanvas');
  canvas.addEventListener('keydown', (e) => { if (stageKey(e)) { e.preventDefault(); e.stopPropagation(); } });
  let held = null; // { mode, box, … } while something is held
  let tap = { id: '', at: 0 };
  const place = (e) => {
    const r = canvas.getBoundingClientRect();
    const size = previewSize(activeProject());
    return { x: (e.clientX - r.left) / r.width * size.w, y: (e.clientY - r.top) / r.height * size.h, unit: size.w / r.width, W: size.w, H: size.h };
  };
  const handleAt = (e) => {
    const { x, y, unit, W, H } = place(e);
    const box = selectedOnStage(activeProject(), state.timeMs);
    if (!box || state.playing) return null;
    const near = ([hx, hy]) => Math.hypot(hx - x, hy - y) < (e.pointerType === 'touch' ? 22 : 11) * unit;
    if (box.item.shape !== 'pixelate' && near(turnHandle(box, W, H))) return { mode: 'turn', box };
    return BOX_CORNERS.some(([u, v]) => near(cornerOf(box, u, v))) ? { mode: 'size', box } : null;
  };

  canvas.addEventListener('pointerdown', (e) => {
    const p = activeProject();
    if (!p || (e.button !== undefined && e.button > 0)) return;
    const { x, y, W } = place(e);
    if (state.splitCompareMode && Math.abs(x / W - state.splitCompareRatio) < 0.08) { held = { mode: 'curtain' }; return; }
    const grip = handleAt(e);
    const box = grip ? grip.box : findOnStage(p, x, y);
    if (!box) { togglePlay(); return; }
    const { type, item } = box;
    const chosen = state.selectedType === type && state.selectedId === item.id;
    if (!grip && type === 'text' && tap.id === item.id && e.timeStamp - tap.at < 450) {
      tap = { id: '', at: 0 };
      e.preventDefault(); // the field keeps the focus
      typeOnStage(item.id);
      return;
    }
    tap = { id: item.id, at: e.timeStamp };
    state.selectedType = type;
    state.selectedId = item.id;
    const main = type === 'text' && item.under && p.textLayers.find(tl => tl.id === item.under); // a translation moves with its caption
    held = {
      mode: grip ? grip.mode : 'move', box, x, y, type, moved: false, plays: type === 'clip' && !item.pip,
      was: { sizeSp: item.sizeSp || 30, size: item.size || 0.22, ...box.pose }, ...(main && !grip ? { was: { ...clipPose(main, state.timeMs - main.startMs) } } : {}), step: {},
      item: JSON.parse(JSON.stringify(main && !grip ? main : item)) // as it was: each step of a drag starts from there
    };
    if (!chosen) refreshEditorUI();
  });

  window.addEventListener('pointermove', (e) => {
    if (!held) {
      if (e.target === canvas && e.pointerType === 'mouse' && activeProject()) {
        const grip = handleAt(e);
        const { x, y } = place(e);
        canvas.style.cursor = grip ? (grip.mode === 'turn' ? 'grab' : 'nwse-resize') : findOnStage(activeProject(), x, y) ? 'move' : '';
      }
      return;
    }
    const { x, y, unit, W, H } = place(e);
    if (held.mode === 'curtain') {
      state.splitCompareRatio = Math.max(0.05, Math.min(0.95, x / W));
      renderPreviewFrame();
      return;
    }
    if (!held.moved && Math.hypot(x - held.x, y - held.y) < 3 * unit) return;
    held.moved = true;
    const { was, box, type } = held;
    const change = {};
    if (held.mode === 'move') {
      const isClip = type === 'clip';
      const at = (now, from, size, start) => start + (now - from) / (isClip ? size / 2 : size);
      const middle = isClip ? 0 : 0.5;
      const reach = isClip ? clipReach(activeProject(), held.item, was.scale) : null;
      const keep = (v, most) => (isClip ? Math.max(-most, Math.min(most, v)) : Math.max(0.02, Math.min(0.98, v)));
      let posX = keep(at(x, held.x, W, was.posX), reach && reach.x);
      let posY = keep(at(y, held.y, H, was.posY), reach && reach.y);
      state.snapGuideX = Math.abs(posX - middle) < (isClip ? 0.05 : 0.025);
      state.snapGuideY = Math.abs(posY - middle) < (isClip ? 0.05 : 0.025);
      if (state.snapGuideX) posX = middle;
      if (state.snapGuideY) posY = middle;
      Object.assign(change, { posX, posY });
    } else if (held.mode === 'size') {
      const grown = Math.max(0.02, Math.hypot(x - box.cx, y - box.cy) / Math.max(1, Math.hypot(held.x - box.cx, held.y - box.cy)));
      const keyed = type !== 'clip' && !held.item.keyframes;
      change.scale = keyed ? grown : Math.max(0.05, Math.min(type === 'clip' ? 4 : 10, was.scale * grown));
    } else {
      const turned = (Math.atan2(y - box.cy, x - box.cx) - Math.atan2(held.y - box.cy, held.x - box.cx)) * 180 / Math.PI;
      let rotation = was.rotation + turned;
      rotation -= Math.round(rotation / 360) * 360;
      const straight = Math.round(rotation / 90) * 90;
      change.rotation = Math.abs(rotation - straight) < 4 ? straight : Math.round(rotation);
    }
    editTogether(poseSteps(held, change), { gesture: held.step, save: false });
  });

  const letGo = () => {
    if (!held) return;
    const { moved, plays, mode } = held;
    held = null;
    state.snapGuideX = state.snapGuideY = false;
    if (moved) endGesture();
    if (!moved && plays && mode === 'move') togglePlay();
    else if (moved && state.selectedType === 'clip') refreshEditorUI();
    else renderPreviewFrame();
  };
  window.addEventListener('pointerup', letGo);
  window.addEventListener('pointercancel', letGo);
}

/** Lets a person write in a title right where it stands on the picture. */
function typeOnStage(textId) {
  const p = activeProject();
  const tl = p.textLayers.find(x => x.id === textId);
  const box = tl && boxOnStage(p, 'text', tl, state.timeMs);
  if (!box) return;
  pausePlayback();
  const canvas = document.getElementById('previewCanvas');
  const field = document.createElement('textarea');
  field.id = 'stageText';
  field.value = tl.text;
  field.maxLength = TEXT_MAX;
  field.setAttribute('aria-label', t('textContent'));
  field.dir = lineDirection(tl.text, tl.lang);
  const before = tl.text;
  const gesture = {};
  const fit = () => {
    const now = activeProject().textLayers.find(x => x.id === textId) || tl;
    const size = previewSize(p);
    const k = canvas.offsetWidth / size.w;
    const m = measureTextLayer(canvas.getContext('2d'), now, size.h, field.value || ' ');
    const shown = m.fontPx * box.pose.scale * k;
    Object.assign(field.style, {
      left: `${canvas.offsetLeft + box.cx * k}px`, top: `${canvas.offsetTop + box.cy * k}px`, font: textFont(now, shown), lineHeight: '1.25', color: now.color || '#FFFFFF',
      background: now.card ? '#FFFFFF' : now.bgColor && now.bgColor !== 'transparent' ? now.bgColor : 'rgba(5,7,11,0.45)',
      width: `${Math.max(shown * 3, m.w * box.pose.scale * k + shown * 1.2)}px`, height: `${Math.max(1, field.value.split('\n').length) * shown * 1.25 + 8}px`, transform: `translate(-50%, -50%) rotate(${box.angle}rad)`
    });
    field.dir = lineDirection(field.value, now.lang);
  };
  let done = false;
  const end = () => {
    if (done) return;
    done = true;
    state.typingOn = null;
    endGesture();
    field.remove();
    if (!field.value.trim()) edit('updateText', { textId, text: before }, { gesture }); // nothing to see could never be found again
    endGesture();
    refreshEditorUI();
  };
  field.addEventListener('input', () => { edit('updateText', { textId, text: field.value }, { gesture }); fit(); });
  field.addEventListener('blur', end);
  field.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); end(); canvas.focus(); }
  });
  state.selectedType = 'text';
  state.selectedId = textId;
  state.typingOn = textId;
  canvas.parentElement.appendChild(field);
  refreshEditorUI();
  fit();
  field.focus();
  field.select();
}
