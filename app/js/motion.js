/********************************************************************
 * MOTION: keyframes move, zoom, turn and fade a clip, a title or a shape over time
 ********************************************************************/
const KEY_PROPS = ['posX', 'posY', 'scale', 'rotation', 'opacity'];
const KEY_NEAR_MS = 90; // a keyframe this close to the playhead is the one being edited

// How something gets from one keyframe to the next: from 0 to 1, as the time between them goes from 0 to 1.
const EASES = {
  linear: k => k,
  smooth: k => k * k * (3 - 2 * k),
  in: k => k * k * k,
  out: k => 1 - (1 - k) ** 3,
  back: k => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2,
  hold: k => (k < 1 ? 0 : 1)
};
const EASE_IDS = Object.keys(EASES);

const isLayer = (item) => 'text' in item || 'shape' in item;

/** Where something is without keyframes. A clip is placed from the center of the frame, a title or a shape from its top left corner. */
function basePose(c) {
  return {
    posX: c.posX ?? (isLayer(c) ? 0.5 : 0), posY: c.posY ?? (isLayer(c) ? 0.5 : 0), scale: isLayer(c) ? 1 : c.scale || 1, rotation: c.rotation || 0,
    opacity: c.opacity !== undefined ? c.opacity : 1
  };
}

/** Position, size, rotation and opacity of a clip, a title or a shape at a moment inside it. */
function clipPose(c, localMs) {
  const keys = (zoomTrial && !exportInProgress && zoomTrial.get(c.id)) || c.keyframes;
  if (!keys || !keys.length) return basePose(c);
  if (localMs <= keys[0].t) return keys[0];
  const last = keys[keys.length - 1];
  if (localMs >= last.t) return last;
  let i = 1;
  while (keys[i].t < localMs) i++;
  const a = keys[i - 1];
  const b = keys[i];
  const ease = a.ease || c.keyEase;
  const k = (Object.hasOwn(EASES, ease) ? EASES[ease] : EASES.linear)((localMs - a.t) / Math.max(1, b.t - a.t));
  const pose = {};
  KEY_PROPS.forEach((prop) => { pose[prop] = a[prop] + (b[prop] - a[prop]) * k; });
  pose.opacity = Math.max(0, Math.min(1, pose.opacity)); // `back` goes a little too far
  return pose;
}

const KEYFRAMES_MAX = 4000; // in one clip, which can be a talk of hours

/** Time inside the clip that the playhead is at, kept within the clip. */
function clipLocalMs(c) {
  return Math.max(0, Math.min(c.durationMs, Math.round(state.timeMs - c.startMs)));
}

function keyframeNear(c, localMs) {
  return (c.keyframes || []).find(k => Math.abs(k.t - localMs) <= KEY_NEAR_MS) || null;
}

/** Adds a keyframe at a moment inside the clip, holding it as it looks there, or returns the one already there. */
function addKeyframe(c, localMs) {
  let key = keyframeNear(c, localMs);
  if (key) return key;
  key = Object.assign({}, clipPose(c, localMs), { t: localMs });
  const before = (c.keyframes || []).filter(k => k.t < localMs).at(-1);
  delete key.ease;
  if (before && before.ease) key.ease = before.ease; // both halves of the way go on as the whole did
  c.keyframes = (c.keyframes || []).concat(key).sort((a, b) => a.t - b.t);
  return key;
}

function removeKeyframe(c, key) {
  c.keyframes = (c.keyframes || []).filter(k => k !== key);
  if (!c.keyframes.length) delete c.keyframes;
}

const MOTION_PRESETS = {
  zoomIn: [{ scale: 1 }, { scale: 1.28 }],
  zoomOut: [{ scale: 1.28 }, { scale: 1 }],
  panLeft: [{ scale: 1.22, posX: 0.18 }, { scale: 1.22, posX: -0.18 }],
  panRight: [{ scale: 1.22, posX: -0.18 }, { scale: 1.22, posX: 0.18 }],
  panUp: [{ scale: 1.22, posY: 0.18 }, { scale: 1.22, posY: -0.18 }],
  fadeIn: [{ opacity: 0 }, { opacity: 1, at: 0.25 }]
};

/** Replaces the clip's keyframes with a ready-made movement over its whole length. */
function applyMotionPreset(c, name) {
  const steps = MOTION_PRESETS[name];
  if (!steps) { delete c.keyframes; return; }
  const still = Object.assign(basePose(c), { posX: 0, posY: 0, scale: 1 });
  c.keyframes = steps.map((step, i) => {
    const key = Object.assign({ t: Math.round(c.durationMs * (step.at !== undefined ? step.at : i)) }, still, step);
    delete key.at;
    return key;
  });
}

/** Keeps the keyframes of the part of a clip between two moments, with one on each cut. */
function sliceKeyframes(c, fromMs, toMs) {
  if (!c.keyframes || !c.keyframes.length) return;
  const keys = c.keyframes;
  // A way that is cut in the middle and is not even gets steps, so that each part of it looks as it did.
  const steps = [fromMs, toMs].flatMap((cut) => {
    const i = keys.findIndex((k, n) => n && keys[n - 1].t < cut && k.t > cut);
    const ease = i > 0 && (keys[i - 1].ease || c.keyEase || 'linear');
    if (!ease || ease === 'linear') return [];
    const [a, b] = [keys[i - 1].t, keys[i].t];
    const parts = ease === 'hold' ? 1 : Math.max(2, Math.min(24, Math.ceil((b - a) / 60)));
    return Array.from({ length: parts }, (_, n) => Math.round(a + (b - a) * n / parts)).map(ms => Object.assign({}, clipPose(c, ms), { t: ms, ease: ease === 'hold' ? 'hold' : 'linear' }));
  });
  const all = new Map([...keys, ...steps].map(k => [k.t, k])); // a step where a keyframe is takes its place
  const inside = [...all.values()].filter(k => k.t > fromMs && k.t < toMs);
  const edge = (ms) => {
    const before = [...all.values()].filter(k => k.t <= ms).sort((a, b) => a.t - b.t).at(-1);
    const { ease, ...pose } = clipPose(c, ms);
    return Object.assign(pose, { t: ms }, before && before.ease ? { ease: before.ease } : {});
  };
  c.keyframes = [edge(fromMs), ...inside, edge(toMs)].sort((a, b) => a.t - b.t).map(k => Object.assign({}, k, { t: k.t - fromMs }));
}

/** Keyframes from a saved or imported project, with every value a number. */
function cleanKeyframes(list) {
  if (!Array.isArray(list)) return undefined;
  const num = (v, fallback) => (typeof v === 'number' && isFinite(v) ? v : fallback);
  const keys = list.filter(k => k && typeof k === 'object').slice(0, KEYFRAMES_MAX).map(k => ({
    t: Math.max(0, Math.round(num(k.t, 0))), posX: num(k.posX, 0), posY: num(k.posY, 0),
    scale: Math.max(0.05, num(k.scale, 1)), rotation: num(k.rotation, 0), opacity: Math.max(0, Math.min(1, num(k.opacity, 1))),
    ...(EASE_IDS.includes(k.ease) ? { ease: k.ease } : {})
  })).sort((a, b) => a.t - b.t);
  return keys.length ? keys : undefined;
}
