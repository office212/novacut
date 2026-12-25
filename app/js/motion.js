/********************************************************************
 * MOTION: keyframes move, zoom, turn and fade a clip over time
 ********************************************************************/
const KEY_PROPS = ['posX', 'posY', 'scale', 'rotation', 'opacity'];
const KEY_NEAR_MS = 90; // a keyframe this close to the playhead is the one being edited

/** Where the clip is without keyframes. */
function basePose(c) {
  return {
    posX: c.posX || 0, posY: c.posY || 0, scale: c.scale || 1, rotation: c.rotation || 0,
    opacity: c.opacity !== undefined ? c.opacity : 1
  };
}

/** Position, zoom, rotation and opacity of a clip at a moment inside it. */
function clipPose(c, localMs) {
  const keys = c.keyframes;
  if (!keys || !keys.length) return basePose(c);
  if (localMs <= keys[0].t) return keys[0];
  const last = keys[keys.length - 1];
  if (localMs >= last.t) return last;
  let i = 1;
  while (keys[i].t < localMs) i++;
  const a = keys[i - 1];
  const b = keys[i];
  let k = (localMs - a.t) / Math.max(1, b.t - a.t);
  if (c.keyEase === 'smooth') k = k * k * (3 - 2 * k);
  const pose = {};
  KEY_PROPS.forEach((prop) => { pose[prop] = a[prop] + (b[prop] - a[prop]) * k; });
  return pose;
}

/** Time inside the clip that the playhead is at, kept within the clip. */
function clipLocalMs(c) {
  return Math.max(0, Math.min(c.durationMs, Math.round(state.timeMs - c.startMs)));
}

function keyframeNear(c, localMs) {
  return (c.keyframes || []).find(k => Math.abs(k.t - localMs) <= KEY_NEAR_MS) || null;
}

/** Adds a keyframe at the playhead, holding the clip as it looks there, or returns the one already there. */
function addKeyframe(c) {
  const localMs = clipLocalMs(c);
  let key = keyframeNear(c, localMs);
  if (key) return key;
  key = Object.assign({}, clipPose(c, localMs), { t: localMs });
  c.keyframes = (c.keyframes || []).concat(key).sort((a, b) => a.t - b.t);
  return key;
}

function removeKeyframe(c, key) {
  c.keyframes = (c.keyframes || []).filter(k => k !== key);
  if (!c.keyframes.length) delete c.keyframes;
}

/** Changes one value: on the keyframe at the playhead when the clip moves, on the clip itself when it doesn't. */
function setPoseValue(c, prop, value) {
  if (c.keyframes && c.keyframes.length) addKeyframe(c)[prop] = value;
  else c[prop] = value;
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
  const edge = (ms) => Object.assign({}, clipPose(c, ms), { t: ms - fromMs });
  const inside = c.keyframes.filter(k => k.t > fromMs && k.t < toMs).map(k => Object.assign({}, k, { t: k.t - fromMs }));
  c.keyframes = [edge(fromMs), ...inside, edge(toMs)];
}

/** Keyframes from a saved or imported project, with every value a number. */
function cleanKeyframes(list) {
  if (!Array.isArray(list)) return undefined;
  const num = (v, fallback) => (typeof v === 'number' && isFinite(v) ? v : fallback);
  const keys = list.filter(k => k && typeof k === 'object').slice(0, 200).map(k => ({
    t: Math.max(0, Math.round(num(k.t, 0))), posX: num(k.posX, 0), posY: num(k.posY, 0),
    scale: Math.max(0.05, num(k.scale, 1)), rotation: num(k.rotation, 0), opacity: Math.max(0, Math.min(1, num(k.opacity, 1)))
  })).sort((a, b) => a.t - b.t);
  return keys.length ? keys : undefined;
}
