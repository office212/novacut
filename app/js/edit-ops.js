/********************************************************************
 * THE OPERATIONS: everything that can be done to a project, by a person or by an agent.
 *
 * Times are whole milliseconds. `startMs` and `atMs` are moments of the video; `offsetMs` is a moment inside a
 * clip. Clips of the main track always follow one another without gaps, so they have a place in the row
 * (`index`) and not a start of their own. Only pictures in picture (`pip`) start where they are told to.
 ********************************************************************/
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_PART_MS = 100; // the shortest a thing on the timeline can be; normalizeProject() keeps to it too
const CLIP_TYPES = ['scene', 'color', 'image', 'video'];
const SPEEDS = { min: 0.1, max: 8 };

/** Kinds of arguments. */
const ARG = {
  id: (description) => ({ type: 'string', pattern: '^[\\w-]{1,64}$', title: 'an id', titleHe: 'מזהה', description }),
  ms: (description, minimum = 0) => ({ type: 'integer', minimum, maximum: DAY_MS, description }),
  number: (minimum, maximum, description) => ({ type: 'number', minimum, maximum, description }),
  whole: (minimum, maximum, description) => ({ type: 'integer', minimum, maximum, description }),
  flag: (description) => ({ type: 'boolean', description }),
  choice: (values, description) => ({ type: 'string', enum: values, description }),
  text: (maxLength, description, minLength = 1) => ({ type: 'string', minLength, maxLength, description }),
  color: (description) => ({
    type: 'string', pattern: '^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|transparent)$', title: 'a color such as #FF7A1A, or transparent', titleHe: 'צבע כמו ‎#FF7A1A או transparent', description
  }),
  object: (properties, description) => ({ type: 'object', properties, ...(description ? { description } : {}) }),
  list: (items, maxItems, description, minItems = 1) => ({ type: 'array', items, minItems, maxItems, description })
};
const optional = (schema) => Object.assign({}, schema, { optional: true });
const allOptional = (fields) => Object.fromEntries(Object.entries(fields).map(([key, schema]) => [key, optional(schema)]));

/********************************************************************
 * WHAT CAN BE SET
 ********************************************************************/
const EASE_ABOUT = 'How it moves from this keyframe to the next: linear is even, smooth starts and ends softly, in starts slowly, out ends slowly, back goes a little too far and returns, hold stays and then jumps';
const POSE_FIELDS = {
  posX: ARG.number(-8, 8, 'Moves the picture sideways: 0 is the center, 1 half a frame to the right. More than 1 is for a picture that is wider than the frame'),
  posY: ARG.number(-8, 8, 'Moves the picture up or down: 0 is the center, 1 half a frame down'),
  scale: ARG.number(0.05, 4, 'Size of the picture: 1 is its usual size'),
  rotation: ARG.number(-360, 360, 'Turns the picture, in degrees'),
  opacity: ARG.number(0, 1, '0 cannot be seen, 1 is solid')
};
const BLEND_ABOUT = 'How its colors mix with what is under it. normal covers it';
const CLIP_FIELDS = {
  fit: ARG.choice(['fill', 'blur', 'fit'], 'fill crops the picture to the frame, blur shows all of it on a blurred copy, fit shows all of it with empty edges'),
  flipH: ARG.flag('Mirrors it left to right'),
  flipV: ARG.flag('Mirrors it top to bottom'),
  filter: ARG.choice(LOOK_IDS, 'The look'),
  brightness: ARG.number(-1, 1, '0 is unchanged'),
  contrast: ARG.number(0, 2, '1 is unchanged'),
  saturation: ARG.number(0, 2, '1 is unchanged, 0 is black and white'),
  warmth: ARG.number(-1, 1, '0 is unchanged'),
  hue: ARG.number(-180, 180, 'Degrees, 0 is unchanged'),
  blur: ARG.number(0, 12, '0 is sharp'),
  vignette: ARG.number(0, 1, 'Dark edges'),
  grain: ARG.number(0, 1, 'Film grain'),
  transitionIn: ARG.choice(TRANSITIONS, 'How the clip comes in over the one before it'),
  transitionMs: ARG.whole(100, 1800, 'Length of that transition'),
  volume: ARG.number(0, 1.5, 'Loudness of its own sound, 1 is unchanged'),
  muted: ARG.flag('Switches its own sound off'),
  reversed: ARG.flag('Plays it backwards, without sound'),
  freezeFrame: ARG.flag('Holds its first picture, without sound'),
  chromaKey: ARG.flag('Green screen: what is green becomes transparent'),
  pip: ARG.flag('Picture in picture: lies over the main track and does not take a place in it'),
  pipCorner: ARG.whole(0, 5, 'Place of a picture in picture: 0 bottom right, 1 bottom left, 2 top right, 3 top left. 4 gives it the whole frame, for a logo. 5 is a window that is placed, sized and turned with setClipPose'),
  splitMode: ARG.choice(['none', 'left', 'right', 'top', 'bottom'], 'Half of a split screen that it fills'),
  keyEase: ARG.choice(EASE_IDS, 'How it moves between keyframes that do not say it themselves'),
  blend: ARG.choice(BLEND_IDS, BLEND_ABOUT)
};
const TEXT_LOOK_FIELDS = {
  posX: ARG.number(0, 1, 'Center of the text, 0 left to 1 right'),
  posY: ARG.number(0, 1, 'Center of the text, 0 top to 1 bottom'),
  sizeSp: ARG.number(8, 120, 'Size of the letters'),
  color: ARG.color('Color of the letters'),
  bgColor: ARG.color('Color of the box behind them'),
  font: ARG.choice(Object.keys(TEXT_FONTS), 'Typeface'),
  fx: ARG.choice(['none', 'shadow', 'glow'], 'Shadow or glow'),
  stroke: ARG.number(0, 6, 'Width of the outline'),
  strokeColor: ARG.color('Color of the outline'),
  animIn: ARG.choice(['none', 'fade', 'slide-up', 'slide-down', 'zoom', 'pop', 'bounce', 'typewriter', 'karaoke'], 'How it comes in. karaoke lights up word by word'),
  animOut: ARG.choice(['none', 'fade', 'slide-down', 'zoom'], 'How it leaves'),
  rotation: ARG.number(-360, 360, 'Degrees'),
  opacity: ARG.number(0, 1, '0 cannot be seen, 1 is solid'),
  blend: ARG.choice(BLEND_IDS, BLEND_ABOUT),
  behind: ARG.flag('Stands behind the person in the picture, who covers a part of it. The tool cutOutPeople has to look at the recording for that')
};
const TEXT_MAX = 5000;
const TEXT_FIELD = ARG.text(TEXT_MAX, 'The words, in any language. A new line starts a new line on the picture', 0);
const SHAPE_FIELDS = {
  shape: ARG.choice(Object.keys(SHAPE_ICONS), 'pixelate hides what is under it'),
  posX: ARG.number(0, 1, 'Center, 0 left to 1 right'),
  posY: ARG.number(0, 1, 'Center, 0 top to 1 bottom'),
  size: ARG.number(0.05, 1, 'Part of the short side of the frame'),
  rotation: ARG.number(-360, 360, 'Degrees'),
  color: ARG.color('Color'),
  strokeWidth: ARG.number(1, 16, 'Width of the line'),
  filled: ARG.flag('Filled, for a circle or a rectangle'),
  opacity: ARG.number(0, 1, '0 cannot be seen, 1 is solid'),
  blend: ARG.choice(BLEND_IDS, BLEND_ABOUT)
};
const SOUND_FIELDS = {
  volume: ARG.number(0, 1.5, 'Loudness, 1 is unchanged'),
  muted: ARG.flag('Switches it off'),
  fadeInMs: ARG.whole(0, 10000, 'Length of the fade at its start'),
  fadeOutMs: ARG.whole(0, 10000, 'Length of the fade at its end'),
  duck: ARG.flag('Gets quieter while someone speaks')
};
const NAME_FIELD = ARG.text(200, 'Name shown on the timeline');

// What a field is called in summaries: a key of the dictionaries, or [English, Hebrew].
const FIELD_WORDS = {
  posX: 'posX', posY: 'posY', scale: 'zoomScale', rotation: 'rotation', opacity: 'opacity', name: ['Name', 'שם'], fit: 'fitLabel', flipH: 'flipH', flipV: 'flipV',
  filter: 'tabFilter', brightness: 'brightness', contrast: 'contrast', saturation: 'saturation', warmth: 'warmth', hue: 'hue', blur: 'blurAmount',
  vignette: 'vignetteAmount', grain: 'grainAmount', transitionIn: 'tabTransition', transitionMs: 'transitionDur', volume: 'clipVol', muted: 'mute',
  reversed: 'reverse', freezeFrame: 'freeze', chromaKey: 'chroma', pip: 'pip', pipCorner: 'pipCornerLabel', splitMode: 'splitScreen', keyEase: 'smoothMotion',
  text: 'textContent', sizeSp: 'textSize', color: ['Color', 'צבע'], bgColor: 'textBgLabel', font: ['Typeface', 'גופן'], fx: 'textStyleLabel', stroke: 'outline',
  strokeColor: ['Outline color', 'צבע קו המתאר'], animIn: 'animInLabel', animOut: 'animOutLabel', shape: ['Shape', 'צורה'], size: 'shapeSize', strokeWidth: 'strokeWidth',
  filled: 'shapeFilled', blend: 'blendLabel', behind: 'behindSpeaker', fadeInMs: 'fadeIn', fadeOutMs: 'fadeOut', duck: 'duck'
};

/********************************************************************
 * WORDS FOR SUMMARIES, in English and Hebrew
 ********************************************************************/
/** A name inside a sentence. It is kept apart, so a Hebrew name in an English sentence, or the other way round, stays in order. */
function quoted(name) {
  const letters = [...String(name || '').replace(/\s+/g, ' ').trim()];
  return `“\u2068${letters.slice(0, 40).join('')}${letters.length > 40 ? '…' : ''}\u2069”`;
}

function moment(ms) {
  return `\u2066${fmtTimeShort(ms)}\u2069`;
}

/** [English, Hebrew] of a dictionary key. */
function inBoth(key) {
  return [I18N.en[key] || key, I18N.he[key] || key];
}

function fieldWords(args) {
  const words = Object.keys(args).filter(key => FIELD_WORDS[key]).map(key => (Array.isArray(FIELD_WORDS[key]) ? FIELD_WORDS[key] : inBoth(FIELD_WORDS[key])));
  return [0, 1].map(i => words.map(w => w[i]).join(', '));
}

const nameOf = (item) => quoted(item.text || item.name || item.type);

/** [English, Hebrew] name of anything on the timeline. Shapes have none of their own. */
function namesOf(item) {
  return item.shape ? inBoth('shape_' + item.shape).map(quoted) : [nameOf(item), nameOf(item)];
}

function countOf(n, one, many, oneHe, manyHe) {
  return n === 1 ? [`1 ${one}`, oneHe] : [`${n} ${many}`, `${n} ${manyHe}`];
}

/********************************************************************
 * FINDING THINGS
 ********************************************************************/
const ITEM_WORDS = { clip: ['clip', 'קליפ'], text: ['text', 'טקסט'], shape: ['shape', 'צורה'], audio: ['sound', 'צליל'] };

/** Something on the timeline by its id: { item, type, list }. `types` are the kinds that will do. */
function findItem(p, id, argument, types = ['clip', 'text', 'shape', 'audio']) {
  for (const { type, list } of LANES) {
    const item = types.includes(type) && (p[list] || []).find(x => x.id === id);
    if (item) return { item, type, list: p[list] };
  }
  const [en, he] = types.length === 1 ? ITEM_WORDS[types[0]] : ['item', 'פריט'];
  return fail('notFound', `there is no ${en} with the id "${id}"`, `אין ${he} עם המזהה "${id}"`, argument);
}

const clipOf = (p, args) => findItem(p, args.clipId, 'clipId', ['clip']).item;
const soundOf = (p, args) => findItem(p, args.soundId, 'soundId', ['audio']).item;

/** The arguments apart from the ids, which must not be all there is. */
function changesIn(args, ...ids) {
  const fields = Object.fromEntries(Object.entries(args).filter(([key, v]) => !ids.includes(key) && v !== undefined));
  if (!Object.keys(fields).length) fail('nothingToChange', 'say what to change', 'צריך לומר מה לשנות');
  return fields;
}

/** What is known about an imported file: { kind, name, durationMs, imgData }, or null. */
function assetOf(p, mediaKey) {
  return assetsOf(p).find(a => a.mediaKey === mediaKey) || sessionAssets.get(mediaKey) || null;
}

/** The imported files that a project uses, and what uses each of them. */
function assetsOf(p) {
  const assets = new Map();
  (p.clips || []).concat(p.audioTracks || []).forEach((item) => {
    const mediaKey = mediaKeyOf(item);
    if (!mediaKey) return;
    if (!assets.has(mediaKey)) {
      assets.set(mediaKey, {
        mediaKey, kind: item.type === 'file' ? 'audio' : item.type, name: item.name || '', durationMs: item.sourceDurationMs || 0, usedBy: [],
        ...(item.imgData ? { imgData: item.imgData } : {})
      });
    }
    assets.get(mediaKey).usedBy.push(item.id);
  });
  (p.clips || []).forEach((c) => { // a picture behind somebody
    if (c.back !== 'image' || !c.backKey) return;
    if (!assets.has(c.backKey)) assets.set(c.backKey, { mediaKey: c.backKey, kind: 'image', name: (sessionAssets.get(c.backKey) || {}).name || '', durationMs: 0, usedBy: [] });
    (assets.get(c.backKey).behind = assets.get(c.backKey).behind || []).push(c.id);
  });
  return [...assets.values()];
}

function knownAsset(p, mediaKey, kind, argument = 'mediaKey') {
  const asset = mediaKey && assetOf(p, mediaKey);
  if (!asset) fail('unknownAsset', `"${argument}" must be the key of a file that was imported`, `"${argument}" צריך להיות המפתח של קובץ שיובא`, argument);
  if (asset.kind !== kind) fail('wrongAsset', `${quoted(asset.name)} is ${asset.kind}, not ${kind}`, `הקובץ ${quoted(asset.name)} אינו מהסוג המתאים`, argument);
  return asset;
}

/** A video or a sound that the project uses. */
function knownRecording(p, mediaKey) {
  const asset = assetsOf(p).find(a => a.mediaKey === mediaKey && (a.kind === 'video' || a.kind === 'audio'));
  if (!asset) fail('unknownAsset', '"mediaKey" must be the key of a recording that the project uses', '"mediaKey" צריך להיות המפתח של הקלטה שהפרויקט משתמש בה', 'mediaKey');
  return asset;
}

const mainClips = (p) => p.clips.filter(c => !c.pip);
const mainEndMs = (p) => mainClips(p).reduce((sum, c) => sum + c.durationMs, 0);

/** Puts a clip in the row of the main track, at the end or as number `index`, or on top of it. */
function placeClip(p, clip, index) {
  const last = mainClips(p).at(-1);
  const next = clip.pip ? null : index !== undefined ? mainClips(p)[index] : last && last.part === 'brandEnd' ? last : null; // the end slide stays the last one
  if (next) p.clips.splice(p.clips.indexOf(next), 0, clip);
  else p.clips.push(clip);
  relayoutMainClips(p);
}

function keepSomeClip(p) {
  if (!p.clips.length) fail('lastClip', 'at least one clip must stay', 'חייב להישאר לפחות קליפ אחד');
}

/********************************************************************
 * ANYTHING ON THE TIMELINE
 ********************************************************************/
/** Whether an item shows or plays a file from a moment of it on, so cutting it also moves that moment. */
function playsFile(item, type) {
  return type === 'clip' ? item.type === 'video' && !item.freezeFrame : type === 'audio' && item.type === 'file';
}

/** How much longer an item can get by moving its 'start' or its 'end', before its file runs out. */
function roomToGrow(item, type, edge) {
  if (!playsFile(item, type)) return Infinity;
  const before = (item.srcStartMs || 0) / (item.speed || 1);
  if (type === 'audio') return edge === 'start' ? before : Infinity; // past its end a sound repeats
  const after = Math.max(0, maxClipDurationMs(item) - item.durationMs);
  return (edge === 'start') !== !!item.reversed ? before : after;
}

defineOperation('moveItem', {
  about: 'Moves a text, a shape, a sound or a picture in picture to another moment (startMs), or a clip of the main track to another place in the row (index, from 0).',
  args: { itemId: ARG.id('What to move'), startMs: optional(ARG.ms('Where it starts')), index: optional(ARG.whole(0, 10000, 'Its place among the clips of the main track')) },
  run(p, args) {
    const { item, type } = findItem(p, args.itemId, 'itemId');
    const [en, he] = namesOf(item);
    if (type === 'clip' && !item.pip) {
      if (args.index === undefined || args.startMs !== undefined) {
        fail('needsIndex', 'clips of the main track follow one another: give its place in the row as "index", not "startMs"', 'קליפים בפס הראשי באים זה אחרי זה: צריך לתת את המקום בשורה ב־"index" ולא ב־"startMs"', 'index');
      }
      if (args.index >= mainClips(p).length) fail('badIndex', `"index" must be less than ${mainClips(p).length}, the number of clips`, `"index" צריך להיות קטן מ־${mainClips(p).length}, מספר הקליפים`, 'index');
      p.clips.splice(p.clips.indexOf(item), 1);
      placeClip(p, item, args.index);
      return { say: [`Moved ${en} to place ${args.index + 1}`, `העברת ${he} למקום ${args.index + 1}`], result: { startMs: item.startMs } };
    }
    if (args.startMs === undefined || args.index !== undefined) fail('needsStart', 'give the moment it starts as "startMs"', 'צריך לתת את רגע ההתחלה ב־"startMs"', 'startMs');
    leaveBrand(item);
    item.startMs = args.startMs;
    return { say: [`Moved ${en} to ${moment(args.startMs)}`, `העברת ${he} ל־${moment(args.startMs)}`], result: { startMs: item.startMs } };
  }
});

defineOperation('trimItem', {
  about: 'Makes something on the timeline shorter or longer by moving its start or its end. A video shows more or less of its file and cannot get longer than that.',
  args: {
    itemId: ARG.id('What to trim'), edge: ARG.choice(['start', 'end'], 'The side that moves. The other one keeps its picture and sound'),
    durationMs: ARG.ms('How long it is afterwards', MIN_PART_MS)
  },
  run(p, { itemId, edge, durationMs }) {
    const { item, type } = findItem(p, itemId, 'itemId');
    const [en, he] = namesOf(item);
    const seconds = (durationMs / 1000).toFixed(1);
    const was = item.durationMs || 4000;
    const isMain = type === 'clip' && !item.pip;
    const longest = was + Math.min(roomToGrow(item, type, edge), edge === 'start' && !isMain ? item.startMs : Infinity);
    if (durationMs > Math.ceil(longest)) {
      fail('tooLong', `${en} can be at most ${Math.floor(longest)} ms long on this side`, `${he} יכול להימשך לכל היותר ${Math.floor(longest)} מילישניות בצד הזה`, 'durationMs');
    }
    if (playsFile(item, type)) trimSource(item, edge, was - durationMs);
    if (!isMain) leaveBrand(item);
    if (edge === 'start' && !isMain) item.startMs = Math.max(0, item.startMs + was - durationMs);
    if (edge === 'start' && type === 'text' && item.words) item.words = item.words.map(times => times.map(ms => Math.max(0, ms - (was - durationMs)))); // they are said when they were
    if (edge === 'start' && type !== 'clip' && item.keyframes) { // it moves when it did
      const gone = was - durationMs;
      if (gone > 0) sliceKeyframes(item, gone, was); else item.keyframes.forEach((k) => { k.t -= gone; });
    }
    item.durationMs = durationMs;
    if (isMain) relayoutMainClips(p);
    return {
      say: [`Trimmed the ${edge} of ${en}: now ${seconds} s`, `קיצוץ ${edge === 'start' ? 'ההתחלה' : 'הסוף'} של ${he}: עכשיו ${seconds} שניות`],
      result: { startMs: item.startMs, durationMs }
    };
  }
});

defineOperation('setSourceStart', {
  about: 'Chooses the moment of its file that a video or an imported sound starts from. It stays where it is on the timeline.',
  args: {
    itemId: ARG.id('A video clip or an imported sound'), srcStartMs: ARG.ms('The moment in the file'),
    durationMs: optional(ARG.ms('How long it is afterwards. Without this, as long as before or as the file allows', MIN_PART_MS))
  },
  run(p, { itemId, srcStartMs, durationMs }) {
    const { item, type } = findItem(p, itemId, 'itemId', ['clip', 'audio']);
    if (!playsFile(item, type)) fail('noFile', `${nameOf(item)} does not play a file`, `${nameOf(item)} לא מנגן קובץ`, 'itemId');
    const file = item.sourceDurationMs > 0 ? item.sourceDurationMs : Infinity;
    if (srcStartMs > file - MIN_PART_MS) fail('pastTheEnd', `the file is ${file} ms long`, `אורך הקובץ ${file} מילישניות`, 'srcStartMs');
    item.srcStartMs = srcStartMs;
    if (type === 'clip') {
      const longest = maxClipDurationMs(item);
      if (durationMs > longest) fail('tooLong', `from there, the file has only ${longest} ms`, `משם נותרו בקובץ רק ${longest} מילישניות`, 'durationMs');
      item.durationMs = Math.min(durationMs || item.durationMs, longest);
      relayoutMainClips(p);
    } else {
      item.durationMs = durationMs || item.durationMs;
    }
    return { say: [`${nameOf(item)} starts at ${moment(srcStartMs)} of its file`, `${nameOf(item)} מתחיל ב־${moment(srcStartMs)} של הקובץ`], result: { durationMs: item.durationMs } };
  }
});

defineOperation('splitItem', {
  about: 'Cuts a clip or a sound in two at a moment of the video. The cut cannot be seen or heard until one of the parts is changed.',
  args: { itemId: ARG.id('A clip or a sound'), atMs: ARG.ms('The moment of the video to cut at') },
  run(p, { itemId, atMs }) {
    const { item, type, list } = findItem(p, itemId, 'itemId', ['clip', 'audio']);
    const full = item.durationMs || 4000;
    const local = atMs - item.startMs;
    if (local < MIN_PART_MS || local > full - MIN_PART_MS) {
      fail('outside', `${nameOf(item)} can be split from ${item.startMs + MIN_PART_MS} to ${item.startMs + full - MIN_PART_MS} ms`, `אפשר לפצל את ${nameOf(item)} בין ${item.startMs + MIN_PART_MS} ל־${item.startMs + full - MIN_PART_MS} מילישניות`, 'atMs');
    }
    const name = nameOf(item);
    const [, second] = cutInTwo(item, type, local, local);
    list.splice(list.indexOf(item) + 1, 0, second);
    if (type === 'clip') {
      second.name = (item.name || 'Clip') + ' (2)';
      relayoutMainClips(p);
    }
    return { say: [`Split ${name} at ${moment(atMs)}`, `פיצול ${name} ב־${moment(atMs)}`], result: { itemIds: [item.id, second.id] }, select: [type, second.id] };
  }
});

defineOperation('duplicateItem', {
  about: 'Makes a copy of something on the timeline. A copy of a clip comes right after it.',
  args: { itemId: ARG.id('What to copy') },
  run(p, { itemId }) {
    const { item, type, list } = findItem(p, itemId, 'itemId');
    const copy = Object.assign(JSON.parse(JSON.stringify(item)), { id: uid() });
    ['under', 'part', 'afterMs', 'whole'].forEach(key => delete copy[key]);
    if (type === 'clip') {
      if (copy.pip) copy.startMs += item.durationMs;
      list.splice(list.indexOf(item) + 1, 0, copy);
      relayoutMainClips(p);
    } else {
      copy.startMs += type === 'audio' ? item.durationMs || 3000 : 500;
      list.push(copy);
    }
    const [en, he] = namesOf(item);
    return { say: [`Duplicated ${en}`, `שכפול ${he}`], result: { itemId: copy.id }, select: [type, copy.id] };
  }
});

defineOperation('deleteItems', {
  about: 'Deletes clips, texts, shapes and sounds. The clips of the main track always close up. With ripple, everything over a deleted clip is cut with it, so captions and sounds after it keep their places in the picture.',
  args: { itemIds: ARG.list(ARG.id('An id'), 2000, 'What to delete'), ripple: optional(ARG.flag('Also cut that time out of the other tracks. False if not given')) },
  run(p, { itemIds, ripple = false }) {
    const found = [...new Set(itemIds)].map(id => findItem(p, id, 'itemIds'));
    const inRow = ripple ? found.filter(({ item, type }) => type === 'clip' && !item.pip) : [];
    found.filter(f => !inRow.includes(f)).forEach(({ item, list }) => list.splice(list.indexOf(item), 1));
    inRow.sort((a, b) => b.item.startMs - a.item.startMs).forEach(({ item }) => cutTime(p, item.startMs, item.startMs + item.durationMs));
    if (found.some(f => f.type === 'clip')) {
      keepSomeClip(p);
      relayoutMainClips(p);
    }
    const [en, he] = found.length === 1 ? namesOf(found[0].item) : countOf(found.length, 'item', 'items', 'פריט אחד', 'פריטים');
    return { say: [`Deleted ${en}${ripple ? ' and closed the gap' : ''}`, `מחיקת ${he}${ripple ? ' וסגירת הרווח' : ''}`], result: { deleted: found.length } };
  }
});

/********************************************************************
 * CUTTING TIME OUT OF THE WHOLE VIDEO
 ********************************************************************/
/**
 * Takes the part between two moments inside an item out of it, in place. Returns what is before it and what is
 * after it, either of which can be null. With from = to it only splits. What comes after keeps its start: the
 * caller moves it.
 */
function cutInTwo(item, type, from, to) {
  const full = item.durationMs || 4000;
  const after = to < full ? JSON.parse(JSON.stringify(item)) : null;
  const part = (x, start, end) => {
    sliceKeyframes(x, start, end);
    if (type === 'clip' || type === 'audio') { // a scene and built-in music go on from there too
      if (start) trimSource(x, 'start', start);
      if (end < full) trimSource(x, 'end', full - end);
    }
    x.durationMs = end - start;
    return x;
  };
  if (after) {
    part(after, to, full);
    after.startMs = item.startMs + to;
    if (from) {
      after.id = uid();
      if (type === 'clip') after.transitionIn = 'none';
      if (type === 'audio') after.fadeInMs = 0;
    }
  }
  if (!from) return [null, after && Object.assign(item, after)]; // the start is gone: it is still the same item
  part(item, 0, from);
  if (after) { // two of it: each is an item by itself now. Only an end slide goes on, as its first part
    leaveBrand(item);
    ['part', 'afterMs', 'whole'].forEach(key => delete after[key]);
  }
  if (after && type === 'audio') item.fadeOutMs = 0;
  return [item, after];
}

/** Takes the time between two moments out of one item. Returns what is left of it. With `goesOn` a sound plays on over the cut. */
function cutItem(item, type, fromMs, toMs, goesOn) {
  if (item.under) return [item]; // a translation goes with its caption: see keepLayersTogether()
  const start = item.startMs;
  const length = item.durationMs || 4000;
  const end = start + length;
  const gone = toMs - fromMs;
  if (end <= fromMs) return [item];
  if (start >= toMs) {
    item.startMs = start - gone;
    return [item];
  }
  const from = Math.max(0, fromMs - start);
  const to = Math.min(length, toMs - start);
  if (type === 'text' && isTimed(item)) { // the words that are said then go, and the rest stays
    if (!from) item.startMs = fromMs;
    return cutCaption(item, from, to) ? [item] : [];
  }
  if (from > 0 && to < length && (goesOn || !playsFile(item, type))) {
    // A title, a photo or music goes on over the cut: it is only shorter.
    if (item.keyframes) item.keyframes = item.keyframes.filter(k => k.t <= from || k.t >= to).map(k => (k.t >= to ? Object.assign({}, k, { t: k.t - gone }) : k));
    item.durationMs = length - gone;
    return [item];
  }
  const [before, after] = cutInTwo(item, type, from, to);
  if (after) after.startMs = fromMs;
  return [before, after].filter(Boolean);
}

/**
 * Takes the time between two moments out of everything: what is inside goes, what comes later moves up, and
 * what reaches over it gets shorter. Pieces too short to keep go with it. Returns what was really cut.
 * playOn: the ids of sounds that are not cut in two but end earlier.
 */
function cutTime(p, fromMs, toMs, playOn = new Set()) {
  mainClips(p).forEach((c) => {
    const end = c.startMs + c.durationMs;
    if (fromMs > c.startMs && fromMs - c.startMs < MIN_PART_MS) fromMs = c.startMs;
    if (toMs < end && end - toMs < MIN_PART_MS) toMs = end;
  });
  LANES.forEach(({ type, list }) => {
    p[list] = (p[list] || []).flatMap(item => cutItem(item, type, fromMs, toMs, playOn.has(item.id))).filter(item => !(item.durationMs < MIN_PART_MS));
  });
  p.markers = (p.markers || []).filter(m => m <= fromMs || m >= toMs).map(m => (m >= toMs ? m - (toMs - fromMs) : m));
  relayoutMainClips(p);
  return { fromMs, toMs };
}

defineOperation('cutRange', {
  about: 'Cuts a stretch of time out of the whole video and closes the gap. Captions, titles, shapes, sounds and markers follow: what is inside goes, what comes later moves up.',
  args: { fromMs: ARG.ms('Where the cut starts'), toMs: ARG.ms('Where it ends') },
  run(p, { fromMs, toMs }) {
    if (toMs <= fromMs) fail('emptyRange', '"toMs" must be after "fromMs"', '"toMs" צריך להיות אחרי "fromMs"', 'toMs');
    if (fromMs >= projectDurationMs(p)) fail('pastTheEnd', `the video is ${projectDurationMs(p)} ms long`, `אורך הסרטון ${projectDurationMs(p)} מילישניות`, 'fromMs');
    const cut = cutTime(p, fromMs, Math.min(toMs, projectDurationMs(p)));
    keepSomeClip(p);
    return {
      say: [`Cut ${moment(cut.fromMs)} to ${moment(cut.toMs)} out of the video`, `חיתוך ${moment(cut.fromMs)} עד ${moment(cut.toMs)} מהסרטון`],
      result: { ...cut, removedMs: cut.toMs - cut.fromMs, durationMs: videoDurationMs(p) }, seekMs: cut.fromMs
    };
  }
});

const RANGES_MAX = 20000; // a talk of some hours has thousands of pauses

/** Cuts several stretches out, the last one first, so that each is where it was. Music is not cut in two: it ends earlier. */
function cutAll(p, ranges) {
  const total = projectDurationMs(p);
  const inside = joinRanges(ranges.filter(r => r.fromMs < total).map(r => ({ fromMs: r.fromMs, toMs: Math.min(r.toMs, total) })));
  if (!inside.length) fail('pastTheEnd', `the video is ${total} ms long`, `אורך הסרטון ${total} מילישניות`, 'ranges');
  const before = videoDurationMs(p);
  const music = new Set(p.audioTracks.filter(a => !carriesSpeech(p, a)).map(a => a.id));
  for (let i = inside.length - 1; i >= 0; i--) cutTime(p, inside[i].fromMs, inside[i].toMs, music);
  keepSomeClip(p);
  return { cuts: inside.length, removedMs: before - videoDurationMs(p), durationMs: videoDurationMs(p) };
}

defineOperation('cutRanges', {
  about: 'Cuts many stretches of time out of the video in one step, such as pauses, and closes the gaps. The times are those of the video before any of them is cut. Captions, titles and speech follow. Music under the speech is not cut in two: it goes on, and ends earlier.',
  args: { ranges: ARG.list(ARG.object({ fromMs: ARG.ms('Where it starts'), toMs: ARG.ms('Where it ends') }), RANGES_MAX, 'What to cut') },
  run(p, { ranges }) {
    ranges.forEach((r, i) => { if (r.toMs <= r.fromMs) fail('emptyRange', '"toMs" must be after "fromMs"', '"toMs" צריך להיות אחרי "fromMs"', `ranges[${i}].toMs`); });
    const result = cutAll(p, ranges);
    const [en, he] = countOf(result.cuts, 'cut', 'cuts', 'חיתוך אחד', 'חיתוכים');
    return { say: [`${en}: the video is ${moment(result.removedMs)} shorter`, `${he}: הסרטון התקצר ב־${moment(result.removedMs)}`], result, seekMs: Math.min(...ranges.map(r => r.fromMs)) };
  }
});

defineOperation('cutWords', {
  about: 'Cuts words out of the video, as they stand in its transcript: the picture, the voice and the captions of those words go, and the gap closes. Words that stand next to each other are one cut, made where it is quiet.',
  args: { words: ARG.list(ARG.object({ itemId: ARG.id('The clip or sound in which it is said, from the transcript'), index: ARG.whole(0, WORDS_MAX, 'The index of the word, from the transcript') }), RANGES_MAX, 'Which words') },
  run(p, { words }) {
    const all = spokenWords(p);
    const places = new Map(all.map((w, i) => [`${w.itemId} ${w.index}`, i]));
    const chosen = [...new Set(words.map((w, i) => {
      const at = places.get(`${w.itemId} ${w.index}`);
      if (at === undefined) fail('notFound', 'there is no such word in what is heard: read the transcript again', 'אין מילה כזאת במה שנשמע: צריך לקרוא שוב את התמלול', `words[${i}]`);
      return at;
    }))].sort((a, b) => a - b);
    const ranges = [];
    for (let i = 0; i < chosen.length; i++) {
      const from = chosen[i];
      while (chosen[i + 1] === chosen[i] + 1) i++;
      ranges.push(rangeOfWords(p, all, from, chosen[i]));
    }
    const text = chosen.slice(0, 12).map(i => all[i].text).join(' ') + (chosen.length > 12 ? '…' : '');
    return { say: [`Cut the words ${quoted(text)}`, `חיתוך המילים ${quoted(text)}`], result: cutAll(p, ranges), seekMs: ranges[0].fromMs };
  }
});

/********************************************************************
 * CLIPS
 ********************************************************************/
defineOperation('addClip', {
  about: 'Adds a clip: an animated background (scene), a plain color, or an imported photo or video. It goes to the end of the main track, or to a place in it (index), or over it (pip, with startMs).',
  args: {
    type: ARG.choice(CLIP_TYPES, 'What it shows'),
    scene: optional(ARG.choice(SCENES.map(s => s[0]), 'For a scene: which one')),
    color: optional(ARG.color('For a color: which one')),
    mediaKey: optional(ARG.id('For a photo or a video: the key of the file, from the assets of the project')),
    name: optional(NAME_FIELD),
    index: optional(ARG.whole(0, 10000, 'Its place among the clips of the main track, from 0')),
    startMs: optional(ARG.ms('For a picture in picture: where it starts')),
    durationMs: optional(ARG.ms('3500 if not given, and for a video all of it', MIN_PART_MS)),
    srcStartMs: optional(ARG.ms('For a video: the moment of the file it starts from')),
    ...allOptional(POSE_FIELDS), ...allOptional(CLIP_FIELDS)
  },
  run(p, { type, scene, color, mediaKey, index, name, ...fields }) {
    const only = (wanted, argument, value) => {
      if (wanted && value === undefined) fail('missingArgument', `"${argument}" is missing for this type`, `חסר "${argument}" עבור הסוג הזה`, argument);
      if (!wanted && value !== undefined) fail('unknownArgument', `"${argument}" does not go with the type ${type}`, `"${argument}" לא מתאים לסוג ${type}`, argument);
    };
    const own = type === 'image' || type === 'video';
    only(type === 'scene', 'scene', scene);
    only(type === 'color', 'color', color);
    only(own, 'mediaKey', mediaKey);
    if (type !== 'video') only(false, 'srcStartMs', fields.srcStartMs);
    if (!fields.pip && fields.startMs !== undefined) fail('needsIndex', 'only a picture in picture starts at a moment of its own: use "index", or "pip"', 'רק תמונה בתוך תמונה מתחילה ברגע משלה: יש להשתמש ב־"index" או ב־"pip"', 'startMs');
    if (fields.pip && index !== undefined) fail('needsStart', 'a picture in picture has no place in the row: use "startMs"', 'לתמונה בתוך תמונה אין מקום בשורה: יש להשתמש ב־"startMs"', 'index');

    const asset = own ? knownAsset(p, mediaKey, type) : {};
    const source = { scene: { scenePreset: scene }, color: { src: color }, image: { imgKey: mediaKey }, video: { mediaKey } }[type];
    if (type === 'image' && asset.imgData) source.imgData = asset.imgData;
    if (type === 'video' && asset.durationMs) source.sourceDurationMs = asset.durationMs;
    if (own && !fields.pip && !fields.fit && (templateOf(p) || {}).fit === 'blur') fields.fit = 'blur';
    const clip = newMediaClip(type, { name: name || asset.name || (scene && SCENES.find(s => s[0] === scene)[1]) || 'Color' }, { ...source, ...fields });
    if (type === 'video') {
      const longest = maxClipDurationMs(clip);
      if (fields.srcStartMs > asset.durationMs - MIN_PART_MS) fail('pastTheEnd', `the file is ${asset.durationMs} ms long`, `אורך הקובץ ${asset.durationMs} מילישניות`, 'srcStartMs');
      if (fields.durationMs > longest) fail('tooLong', `from there, the file has only ${longest} ms`, `משם נותרו בקובץ רק ${longest} מילישניות`, 'durationMs');
      if (!fields.durationMs && isFinite(longest)) clip.durationMs = longest;
    }
    const first = own && !clip.pip && dropStarterScene(p);
    placeClip(p, clip, index);
    return {
      say: [`Added the clip ${quoted(clip.name)}`, `הוספת הקליפ ${quoted(clip.name)}`],
      result: { clipId: clip.id, startMs: clip.startMs, durationMs: clip.durationMs }, select: ['clip', clip.id],
      ...(first ? { seekMs: 0 } : {}) // what comes instead of the scene can be shorter
    };
  }
});

defineOperation('updateClip', {
  about: 'Changes how a clip looks and sounds. For its size, place, turn and opacity use setClipPose; for its speed, setClipSpeed.',
  args: { clipId: ARG.id('The clip'), name: optional(NAME_FIELD), ...allOptional(CLIP_FIELDS) },
  run(p, args) {
    const c = clipOf(p, args);
    const fields = changesIn(args, 'clipId');
    const [was, wasWindow] = [c.pipCorner || 0, isWindow(c)];
    Object.assign(c, fields);
    if (isWindow(c) !== wasWindow) { // the pose of a window is the window's, and everywhere else it is that of the picture in it
      const { w, h } = previewSize(p);
      delete c.keyframes;
      Object.assign(c, { posX: 0, posY: 0, scale: 1, rotation: 0 }, isWindow(c) && was < 4 ? cornerPlace(was, w, h) : {});
    }
    if (fields.splitMode && fields.splitMode !== 'none') c.pip = false; // it is either half of the screen or a small picture
    relayoutMainClips(p);
    const [en, he] = fieldWords(fields);
    return { say: [`Changed ${nameOf(c)}: ${en}`, `שינוי ${nameOf(c)}: ${he}`] };
  }
});

defineOperation('setClipPose', {
  about: 'Sets the place, size, turn and opacity of a clip. If the clip has keyframes, this changes the one at offsetMs, or adds one there.',
  args: { clipId: ARG.id('The clip'), offsetMs: optional(ARG.ms('For a clip with keyframes: the moment inside it')), ...allOptional(POSE_FIELDS) },
  run(p, args) {
    const c = clipOf(p, args);
    const pose = changesIn(args, 'clipId', 'offsetMs');
    if (c.keyframes && c.keyframes.length) {
      if (args.offsetMs === undefined) fail('missingArgument', 'this clip moves: say at which moment inside it, as "offsetMs"', 'הקליפ הזה זז: צריך לומר באיזה רגע בתוכו, ב־"offsetMs"', 'offsetMs');
      Object.assign(addKeyframe(c, momentInside(c, args.offsetMs)), pose);
    } else {
      Object.assign(c, pose);
    }
    const [en, he] = fieldWords(pose);
    return { say: [`Changed ${nameOf(c)}: ${en}`, `שינוי ${nameOf(c)}: ${he}`] };
  }
});

defineOperation('rotateClip', {
  about: 'Turns a clip by some degrees from how it is now, with all of its keyframes.',
  args: { clipId: ARG.id('The clip'), degrees: ARG.number(-360, 360, 'How far, clockwise') },
  run(p, args) {
    const c = clipOf(p, args);
    [c, ...(c.keyframes || [])].forEach((o) => { o.rotation = ((o.rotation || 0) + args.degrees) % 360; });
    return { say: [`Turned ${nameOf(c)} by \u2066${args.degrees}°\u2069`, `סיבוב ${nameOf(c)} ב־\u2066${args.degrees}°\u2069`] };
  }
});

defineOperation('setClipSpeed', {
  about: 'Plays a clip faster or slower, with its voice at the same pitch. A video keeps the same part of its file, so it gets shorter or longer.',
  args: { clipId: ARG.id('The clip'), speed: ARG.number(SPEEDS.min, SPEEDS.max, '1 is as it was recorded') },
  run(p, args) {
    const c = clipOf(p, args);
    const before = c.durationMs;
    if (c.type === 'video') {
      const wanted = Math.round(c.durationMs * (c.speed || 1) / args.speed);
      c.durationMs = Math.max(MIN_ITEM_MS, Math.min(wanted, maxClipDurationMs(Object.assign({}, c, { speed: args.speed }))));
    }
    (c.keyframes || []).forEach((k) => { k.t = Math.round(k.t * c.durationMs / before); });
    c.speed = args.speed;
    relayoutMainClips(p);
    return { say: [`Speed of ${nameOf(c)}: \u2066${args.speed}x\u2069`, `מהירות ${nameOf(c)}: \u2066${args.speed}x\u2069`], result: { durationMs: c.durationMs } };
  }
});

defineOperation('resetClipAdjustments', {
  about: 'Puts the light, the colors, the finish and the opacity of a clip back to how they were. Its look stays.',
  args: { clipId: ARG.id('The clip') },
  run(p, args) {
    const c = clipOf(p, args);
    Object.assign(c, { brightness: 0, contrast: 1, saturation: 1, warmth: 0, hue: 0, blur: 0, vignette: 0, grain: 0, opacity: 1 });
    (c.keyframes || []).forEach((k) => { k.opacity = 1; });
    return { say: [`Reset the adjustments of ${nameOf(c)}`, `איפוס הכיוונונים של ${nameOf(c)}`] };
  }
});

defineOperation('styleClips', {
  about: 'Gives every clip of the main track the same light, colors and fit, and the same transition between clips of different recordings. Cuts inside one recording, where a pause was taken out, get no transition.',
  args: allOptional(Object.fromEntries(['filter', 'fit', 'brightness', 'contrast', 'saturation', 'warmth', 'hue', 'vignette', 'grain', 'transitionIn', 'transitionMs'].map(key => [key, CLIP_FIELDS[key]]))),
  run(p, args) {
    const { transitionIn, transitionMs, ...look } = changesIn(args);
    const main = mainClips(p);
    if (!main.length) fail('noClips', 'the project has no clips', 'אין קליפים בפרויקט');
    main.forEach((c, i) => {
      Object.assign(c, look);
      if (!i || !joinsOthers(main[i - 1], c)) return;
      if (transitionIn !== undefined) c.transitionIn = transitionIn;
      if (transitionMs !== undefined) c.transitionMs = transitionMs;
    });
    relayoutMainClips(p);
    const [en, he] = fieldWords(args);
    return { say: [`Style of all clips: ${en}`, `סגנון של כל הקליפים: ${he}`], result: { clips: main.length } };
  }
});

defineOperation('setLookForAll', {
  about: 'Gives every clip the same look. A logo stays as it is.',
  args: { filter: CLIP_FIELDS.filter },
  run(p, { filter }) {
    p.clips.filter(c => !isFreeOverlay(c)).forEach((c) => { c.filter = filter; });
    const [en, he] = inBoth('filter_' + filter);
    return { say: [`Gave every clip the look ${quoted(en)}`, `המראה ${quoted(he)} לכל הקליפים`] };
  }
});

defineOperation('setTransitionForAll', {
  about: 'Puts the same transition on every cut of the main track.',
  args: { transitionIn: CLIP_FIELDS.transitionIn, transitionMs: optional(CLIP_FIELDS.transitionMs) },
  run(p, { transitionIn, transitionMs = 600 }) {
    mainClips(p).filter(c => c.startMs > 0).forEach(c => Object.assign(c, { transitionIn, transitionMs }));
    const [en, he] = inBoth('choice_' + transitionIn);
    return { say: [`Put the transition ${quoted(en)} on every cut`, `המעבר ${quoted(he)} בכל החיתוכים`] };
  }
});

/********************************************************************
 * MOVEMENT
 ********************************************************************/
function momentInside(c, offsetMs, argument = 'offsetMs') {
  if (offsetMs > c.durationMs) fail('pastTheEnd', `${nameOf(c)} is ${c.durationMs} ms long`, `האורך של ${nameOf(c)} הוא ${c.durationMs} מילישניות`, argument);
  return offsetMs;
}

defineOperation('setKeyframe', {
  about: 'Adds a keyframe to a clip, or changes the one that is there. What is not given stays as the clip looks at that moment. Between two keyframes the clip moves from one to the other.',
  args: { clipId: ARG.id('The clip'), offsetMs: ARG.ms('The moment inside the clip'), ...allOptional(POSE_FIELDS), ease: optional(ARG.choice(EASE_IDS, EASE_ABOUT)) },
  run(p, { clipId, offsetMs, ...pose }) {
    const c = clipOf(p, { clipId });
    const key = addKeyframe(c, momentInside(c, offsetMs));
    Object.assign(key, pose);
    if (c.keyframes.length > KEYFRAMES_MAX) fail('tooMany', `a clip can have up to ${KEYFRAMES_MAX} keyframes`, `בקליפ יכולים להיות עד ${KEYFRAMES_MAX} קיפריימים`);
    return { say: [`Keyframe at ${moment(key.t)} of ${nameOf(c)}`, `קיפריים ב־${moment(key.t)} של ${nameOf(c)}`], result: { offsetMs: key.t, keyframes: c.keyframes.length } };
  }
});

defineOperation('removeKeyframe', {
  about: 'Removes the keyframe of a clip at a moment inside it.',
  args: { clipId: ARG.id('The clip'), offsetMs: ARG.ms('The moment inside the clip') },
  run(p, args) {
    const c = clipOf(p, args);
    const key = keyframeNear(c, args.offsetMs);
    if (!key) fail('notFound', `${nameOf(c)} has no keyframe at ${args.offsetMs} ms`, `ל${nameOf(c)} אין קיפריים ב־${args.offsetMs} מילישניות`, 'offsetMs');
    removeKeyframe(c, key);
    return { say: [`Removed the keyframe at ${moment(key.t)} of ${nameOf(c)}`, `הסרת הקיפריים ב־${moment(key.t)} של ${nameOf(c)}`] };
  }
});

/** A title or a shape with keyframes that gets another place, turn or opacity: its whole way goes along. */
function carryPath(layer, fields) {
  if (!layer.keyframes) return;
  const was = basePose(layer);
  ['posX', 'posY', 'rotation', 'opacity'].filter(key => key in fields).forEach((key) => {
    layer.keyframes.forEach((k) => { k[key] = key === 'opacity' ? Math.max(0, Math.min(1, k[key] * (was[key] ? fields[key] / was[key] : 1))) : k[key] + fields[key] - was[key]; });
  });
}

const LAYER_POSE_FIELDS = {
  posX: ARG.number(-0.5, 1.5, 'Center, 0 left to 1 right. Outside of that it is past the edge'),
  posY: ARG.number(-0.5, 1.5, 'Center, 0 top to 1 bottom'),
  scale: ARG.number(0.05, 10, 'Size, 1 is its usual size'),
  rotation: ARG.number(-720, 720, 'Degrees'),
  opacity: ARG.number(0, 1, '0 cannot be seen, 1 is solid')
};
const LAYER_ID = ARG.id('A text or a shape');

defineOperation('setLayerPose', {
  about: 'Sets the place, size, turn and opacity of a text or a shape. If it has keyframes, this changes the one at offsetMs, or adds one there. To move its whole way, use updateText or updateShape.',
  args: { layerId: LAYER_ID, offsetMs: optional(ARG.ms('For one with keyframes: the moment inside it')), ...allOptional(LAYER_POSE_FIELDS) },
  run(p, { layerId, offsetMs, ...pose }) {
    const { item, type } = findItem(p, layerId, 'layerId', ['text', 'shape']);
    if (item.keyframes) {
      if (offsetMs === undefined) fail('missingArgument', 'this one moves: say at which moment inside it, as "offsetMs"', 'הפריט הזה זז: צריך לומר באיזה רגע בתוכו, ב־"offsetMs"', 'offsetMs');
      Object.assign(addKeyframe(item, momentInside(item, offsetMs)), pose);
    } else {
      const { scale = 1, ...rest } = pose;
      Object.assign(item, rest);
      if (scale !== 1 && type === 'text') item.sizeSp = Math.round(Math.max(8, Math.min(120, (item.sizeSp || 30) * scale)) * 10) / 10;
      if (scale !== 1 && type === 'shape') item.size = Math.round(Math.max(0.05, Math.min(1, (item.size || 0.22) * scale)) * 1000) / 1000;
    }
    const [en, he] = fieldWords(pose);
    return { say: [`Changed ${nameOf(item)}: ${en}`, `שינוי ${nameOf(item)}: ${he}`] };
  }
});

defineOperation('setLayerKeyframe', {
  about: 'Adds a keyframe to a text or a shape, or changes the one that is there. What is not given stays as it looks at that moment. Between two keyframes it moves from one to the other.',
  args: { layerId: LAYER_ID, offsetMs: ARG.ms('The moment inside it'), ...allOptional(LAYER_POSE_FIELDS), ease: optional(ARG.choice(EASE_IDS, EASE_ABOUT)) },
  run(p, { layerId, offsetMs, ...pose }) {
    const { item } = findItem(p, layerId, 'layerId', ['text', 'shape']);
    const key = addKeyframe(item, momentInside(item, offsetMs));
    Object.assign(key, pose);
    if (item.keyframes.length > KEYFRAMES_MAX) fail('tooMany', `it can have up to ${KEYFRAMES_MAX} keyframes`, `יכולים להיות עד ${KEYFRAMES_MAX} קיפריימים`);
    return { say: [`Keyframe at ${moment(key.t)} of ${nameOf(item)}`, `קיפריים ב־${moment(key.t)} של ${nameOf(item)}`], result: { offsetMs: key.t, keyframes: item.keyframes.length } };
  }
});

defineOperation('removeLayerKeyframe', {
  about: 'Removes the keyframe of a text or a shape at a moment inside it. Without offsetMs, all of them: it stays where the first one is.',
  args: { layerId: LAYER_ID, offsetMs: optional(ARG.ms('The moment inside it')) },
  run(p, { layerId, offsetMs }) {
    const { item } = findItem(p, layerId, 'layerId', ['text', 'shape']);
    const key = offsetMs === undefined ? (item.keyframes || [])[0] : keyframeNear(item, offsetMs);
    if (!key) fail('notFound', `${nameOf(item)} has no keyframe there`, `ל${nameOf(item)} אין שם קיפריים`, 'offsetMs');
    const last = offsetMs === undefined || item.keyframes.length === 1;
    if (last) { delete item.keyframes; ['posX', 'posY', 'rotation', 'opacity'].forEach((prop) => { item[prop] = key[prop]; }); } else removeKeyframe(item, key);
    return { say: [last ? `Removed the keyframes of ${nameOf(item)}` : `Removed the keyframe at ${moment(key.t)} of ${nameOf(item)}`, last ? `הסרת הקיפריימים של ${nameOf(item)}` : `הסרת הקיפריים ב־${moment(key.t)} של ${nameOf(item)}`] };
  }
});

defineOperation('applyMotion', {
  about: 'Gives a clip a ready-made movement over its whole length, instead of the keyframes it has. none removes them.',
  args: { clipId: ARG.id('The clip'), motion: ARG.choice([...Object.keys(MOTION_PRESETS), 'none'], 'The movement') },
  run(p, args) {
    const c = clipOf(p, args);
    applyMotionPreset(c, args.motion);
    const [en, he] = inBoth('motion_' + args.motion);
    return { say: [`Movement of ${nameOf(c)}: ${en}`, `תנועה ב${nameOf(c)}: ${he}`] };
  }
});

defineOperation('addZoom', {
  about: 'Zooms in on a part of a clip and back out, with keyframes that can be changed afterwards. Keyframes inside that part are replaced.',
  args: {
    clipId: ARG.id('The clip'), fromMs: ARG.ms('The moment inside the clip where the zoom starts'), toMs: ARG.ms('Where the picture is back'),
    scale: ARG.number(1, 4, 'How close: 1.3 is a gentle punch-in'),
    posX: optional(POSE_FIELDS.posX), posY: optional(POSE_FIELDS.posY), easeMs: optional(ARG.whole(0, 5000, 'How long it takes to get there, and back. 300 if not given'))
  },
  run(p, { clipId, fromMs, toMs, scale, easeMs = 300, ...place }) {
    const c = clipOf(p, { clipId });
    momentInside(c, toMs, 'toMs');
    const ease = Math.max(1, easeMs);
    if (toMs - fromMs < ease * 2 + 1) fail('tooShort', `the zoom needs more than ${ease * 2} ms to get there and back`, `הזום צריך יותר מ־${ease * 2} מילישניות כדי להגיע ולחזור`, 'toMs');
    const at = (ms, change) => Object.assign({}, basePose(c), clipPose(c, ms), change, { t: ms });
    // What is in the middle of the frame stays there, also when the clip was moved to follow somebody.
    const was = clipPose(c, fromMs + ease);
    const close = { posX: was.posX * scale / was.scale, posY: was.posY * scale / was.scale, ...place, scale };
    const zoom = [at(fromMs), at(fromMs + ease, close), at(toMs - ease, close), at(toMs)];
    c.keyframes = (c.keyframes || []).filter(k => k.t < fromMs || k.t > toMs).concat(zoom).sort((a, b) => a.t - b.t);
    return { say: [`Zoom in ${nameOf(c)}, ${moment(fromMs)} to ${moment(toMs)}`, `זום ב${nameOf(c)}, ${moment(fromMs)} עד ${moment(toMs)}`], result: { keyframes: c.keyframes.length } };
  }
});

defineOperation('followFace', {
  about: 'Moves a clip so that a person in it stays in the frame, with keyframes that can be changed afterwards. `points` say where the person is from each moment on. Between points the picture glides, or jumps where the camera was changed. Zooms that the clip has already stay. The tool followSpeaker finds the points by itself.',
  args: {
    clipId: ARG.id('The clip: a photo or a video of the main track'), shape: ARG.number(0.05, 20, 'Width of the picture of the file divided by its height'),
    points: ARG.list({
      type: 'object', description: 'Where the person is', properties: {
        offsetMs: ARG.ms('The moment inside the clip'), x: ARG.number(0, 1, 'The middle of the face, 0 left to 1 right of the whole picture'), y: ARG.number(0, 1, 'And 0 top to 1 bottom'),
        jump: optional(ARG.flag('The camera was changed here: no glide. False if not given')), glideMs: optional(ARG.whole(1, 10000, `How long it takes to get there. ${GLIDE_MS} if not given`))
      }
    }, KEYFRAMES_MAX / 4, 'In the order of time', 1),
    zoom: optional(ARG.number(1, 3, 'How much closer than filling the frame. 1 if not given'))
  },
  run(p, { clipId, shape, points, zoom = 1 }) {
    const c = clipOf(p, { clipId });
    if (c.pip || (c.type !== 'image' && c.type !== 'video')) fail('wrongType', `${nameOf(c)} is not a photo or a video of the main track`, `${nameOf(c)} אינו תמונה או וידאו של הרצועה הראשית`, 'clipId');
    points.forEach(({ offsetMs }, i) => {
      momentInside(c, offsetMs, 'points');
      if (i && offsetMs < points[i - 1].offsetMs) fail('badArgument', `"points[${i}]" is before the one before it`, `"points[${i}]" מוקדמת מזו שלפניה`, 'points');
    });
    const frame = p.outW / p.outH;
    const size = frame < shape ? { w: shape / frame, h: 1 } : { w: 1, h: frame / shape }; // of the picture, in frames, when it fills the frame
    const poseAt = (x, y, scale) => {
      const move = (at, whole, middle) => { // the middle of the face to this place in the frame, but never so far that an edge shows
        const most = Math.max(0, whole * scale - 1);
        return Math.round(Math.max(-most, Math.min(most, ((0.5 - at) * whole * scale + middle - 0.5) * 2)) * 1000) / 1000 + 0;
      };
      return { posX: move(x, size.w, 0.5), posY: move(y, size.h, 0.42), scale: Math.round(scale * 1000) / 1000 };
    };
    // Zooms that are there go on, each as close as it was.
    const old = c.keyframes ? c.keyframes.map(k => ({ ...k })) : [];
    const before = { ...c, keyframes: old.length ? old : undefined };
    const base = basePose({ ...c, scale: 1 });
    const closer = (ms) => zoom * (old.length ? clipPose(before, ms).scale / Math.min(...old.map(k => k.scale)) : 1);
    const marks = []; // { t, x, y, ease }
    points.forEach((pt, i) => {
      const last = marks.at(-1);
      const here = { t: pt.offsetMs, x: pt.x, y: pt.y };
      if (!i) { marks.push({ ...here, t: 0 }); return; }
      if (Math.abs(last.x - pt.x) < 0.002 && Math.abs(last.y - pt.y) < 0.002) return;
      if (pt.jump) { last.ease = 'hold'; marks.push({ ...here, t: Math.max(last.t + 1, pt.offsetMs) }); return; }
      const nextMs = i + 1 < points.length ? points[i + 1].offsetMs : c.durationMs;
      const from = Math.max(last.t, pt.offsetMs);
      const to = Math.min(c.durationMs, Math.max(from + 1, Math.min(nextMs, from + (pt.glideMs || GLIDE_MS))));
      if (to <= from) return;
      if (from > last.t) marks.push({ x: last.x, y: last.y, t: from, ease: 'smooth' }); else last.ease = 'smooth';
      marks.push({ ...here, t: to });
    });
    const way = { keyframes: marks.map(m => ({ t: m.t, posX: m.x, posY: m.y, scale: 1, rotation: 0, opacity: 1, ...(m.ease ? { ease: m.ease } : {}) })) };
    const moments = new Map(way.keyframes.map(k => [k.t, k.ease]));
    old.forEach((k) => { if (!moments.has(k.t)) moments.set(k.t, k.ease); });
    const keys = [...moments].sort((a, b) => a[0] - b[0]).slice(0, KEYFRAMES_MAX).map(([ms, ease]) => {
      const { posX: x, posY: y } = clipPose(way, ms);
      const was = old.length ? clipPose(before, ms) : base;
      return { t: ms, ...poseAt(x, y, closer(ms)), rotation: was.rotation, opacity: was.opacity, ...(ease ? { ease } : {}) };
    });
    c.fit = 'fill';
    const { posX, posY, scale } = keys[0];
    if (keys.every(k => k.posX === posX && k.posY === posY && k.scale === scale && k.rotation === keys[0].rotation && k.opacity === keys[0].opacity)) {
      delete c.keyframes;
      Object.assign(c, { posX, posY, scale });
    } else c.keyframes = keys;
    return { say: [`${nameOf(c)} follows the speaker`, `${nameOf(c)}: מעקב אחרי הדובר`], result: { keyframes: (c.keyframes || []).length } };
  }
});

const BACK_IDS = ['keep', 'blur', 'color', 'image', 'none'];
const BACK_SAYS = {
  keep: ['the background as it was filmed', 'הרקע כמו שצולם'], blur: ['a blurred background', 'רקע מטושטש'], color: ['a background of one color', 'רקע בצבע אחד'],
  image: ['a picture as the background', 'תמונה במקום הרקע'], none: ['no background', 'בלי רקע']
};

defineOperation('setBackground', {
  about: 'Chooses what is seen behind the person in a photo or a video, without a green screen. The person is found by the tool cutOutPeople, which has to be used once after this. Where a clip has green screen on, that decides instead.',
  args: {
    clipId: ARG.id('The photo or the video'), back: ARG.choice(BACK_IDS, 'keep is what was filmed, blur is the same out of focus, color and image replace it, and none shows what is under a picture in picture'),
    color: optional(ARG.color('For color')), mediaKey: optional(ARG.id('For image: the key of a photo that was imported')), blur: optional(ARG.number(0.05, 1, 'For blur: how strong. 0.5 if not given'))
  },
  run(p, { clipId, back, color, mediaKey, blur }) {
    const c = clipOf(p, { clipId });
    if (c.type !== 'image' && c.type !== 'video') fail('wrongType', `${nameOf(c)} is not a photo or a video`, `${nameOf(c)} אינו תמונה או וידאו`, 'clipId');
    Object.entries({ color: [color, 'color'], mediaKey: [mediaKey, 'image'], blur: [blur, 'blur'] }).forEach(([name, [value, kind]]) => {
      if (value !== undefined && back !== kind) fail('badArgument', `"${name}" is only for the background "${kind}"`, `"${name}" מתאים רק לרקע "${kind}"`, name);
    });
    if (back === 'image') {
      const key = mediaKey || c.backKey;
      knownAsset(p, key, 'image');
      c.backKey = key;
    }
    if (back === 'color') c.backColor = color || c.backColor || '#101827';
    if (back === 'blur') c.backBlur = blur || c.backBlur || 0.5;
    if (back === 'keep') ['back', 'backKey', 'backColor', 'backBlur'].forEach((key) => { delete c[key]; });
    else c.back = back;
    return { say: BACK_SAYS[back].map((words, i) => `${nameOf(c)}: ${words}`), result: { ready: back === 'keep' || isCutOut(c) } };
  }
});

/********************************************************************
 * TEXT AND CAPTIONS
 ********************************************************************/
const SPAN_FIELDS = { startMs: ARG.ms('Where it starts'), durationMs: optional(ARG.ms('How long it is shown. 3000 if not given', MIN_PART_MS)) };

defineOperation('addText', {
  about: 'Puts a title or a sticker on the picture.',
  args: { text: Object.assign({}, TEXT_FIELD, { minLength: 1 }), ...SPAN_FIELDS, ...allOptional(TEXT_LOOK_FIELDS) },
  run(p, args) {
    const layer = Object.assign({
      id: uid(), text: '', startMs: 0, durationMs: 3000, posX: 0.5, posY: 0.5, sizeSp: 32, color: '#FFFFFF', bgColor: 'transparent',
      font: 'sans', animIn: 'none', animOut: 'none'
    }, p.brand ? { color: p.brand.text, font: p.brand.font } : {}, args);
    p.textLayers.push(layer);
    return { say: [`Added the text ${nameOf(layer)}`, `הוספת הטקסט ${nameOf(layer)}`], result: { textId: layer.id }, select: ['text', layer.id] };
  }
});

defineOperation('updateText', {
  about: 'Changes the words or the style of a title or a caption.',
  args: { textId: ARG.id('The text'), text: optional(TEXT_FIELD), ...allOptional(TEXT_LOOK_FIELDS) },
  run(p, args) {
    const layer = findItem(p, args.textId, 'textId', ['text']).item;
    const fields = changesIn(args, 'textId');
    if (layer.card && fields.text) noHandles(fields.text);
    carryPath(layer, fields);
    Object.assign(layer, fields);
    const main = layer.under && 'text' in fields && p.textLayers.find(tl => tl.id === layer.under);
    if (main) Object.assign(layer, { source: printOf(main.text), checked: true }); // somebody looked at it
    const [en, he] = fieldWords(fields);
    return { say: [`Changed ${nameOf(layer)}: ${en}`, `שינוי ${nameOf(layer)}: ${he}`] };
  }
});

/** The captions with these ids, or all of them, in the order they are shown. */
function captionsOf(p, ids) {
  const all = (p.textLayers || []).filter(tl => tl.caption);
  (ids || []).forEach((id) => {
    if (!all.some(tl => tl.id === id)) fail('notFound', `there is no caption with the id "${id}"`, `אין כתובית עם המזהה "${id}"`, 'captionIds');
  });
  return all.filter(tl => !ids || ids.includes(tl.id)).sort((a, b) => a.startMs - b.startMs);
}

const CUT_OUT = '\uE000'; // stands where a word was taken out of a sentence

/** Joins a sentence again where words were taken out of it: one space, and not two commas in a row. */
function closeGaps(text) {
  return text.replace(/[ \t]*([,;:]?)[ \t]*\uE000[ \t\uE000]*([,;:.!?]?)[ \t]*/g, (gap, before, after, at, whole) => {
    if (at === 0) return '';
    const sign = /[.!?]/.test(after) ? after : before || after;
    return sign + (/[ \t]/.test(gap) && at + gap.length < whole.length ? ' ' : '');
  }).trim();
}

const CAPTIONS_MAX = 5000; // in one step. A project can have any number of them
const CAPTION_IDS = ARG.list(ARG.id('An id'), 20000, 'Which captions');

defineOperation('addCaptions', {
  about: 'Adds captions, each at its own time. They are texts with a style of their own, at the bottom of the picture.',
  args: {
    captions: ARG.list({
      type: 'object', description: 'A caption', properties: { text: ARG.text(TEXT_MAX, 'The words'), startMs: ARG.ms('Where it starts'), durationMs: ARG.ms('How long it is shown', MIN_PART_MS) }
    }, CAPTIONS_MAX, 'The captions')
  },
  run(p, { captions }) {
    const layers = captions.map(c => Object.assign(captionLayer(c.startMs, c.durationMs, c.text), p.captionLook));
    if (p.captionLook) layers.filter(tl => !linesFit(p, tl, tl.text)).forEach((tl) => { tl.text = breakLines(p, tl, tl.text); }); // larger letters than usual
    p.textLayers.push(...layers);
    const [en, he] = countOf(layers.length, 'caption', 'captions', 'כתובית אחת', 'כתוביות');
    return { say: [`Added ${en}`, `הוספת ${he}`], result: { captionIds: layers.map(l => l.id) }, ...(layers.length === 1 ? { select: ['text', layers[0].id] } : {}) };
  }
});

defineOperation('mergeCaptions', {
  about: 'Makes one caption of several that follow one another. It has the style of the first and lasts until the end of the last.',
  args: { captionIds: Object.assign({}, CAPTION_IDS, { minItems: 2, maxItems: 100 }) },
  run(p, { captionIds }) {
    const all = mainCaptions(p);
    const some = mainOnly(captionsOf(p, captionIds), 'captionIds');
    if (some.length < 2) fail('tooFew', 'it takes two different captions', 'צריך שתי כתוביות שונות', 'captionIds');
    if (all.indexOf(some[some.length - 1]) - all.indexOf(some[0]) !== some.length - 1) {
      fail('notNeighbours', 'there is another caption between them', 'יש ביניהן כתובית אחרת', 'captionIds');
    }
    const [first] = some;
    const endMs = Math.max(...some.map(tl => tl.startMs + tl.durationMs));
    if (some.every(isTimed)) first.words = some.flatMap(tl => tl.words.map(times => times.map(ms => tl.startMs + ms - first.startMs)));
    else delete first.words;
    const layers = layersByMain(p);
    const fresh = new Map(some.map(tl => [tl, printOf(tl.text)]));
    first.text = some.map(tl => tl.text.trim()).filter(Boolean).join(' ');
    first.durationMs = endMs - first.startMs;
    // Their translations are merged too, each language for itself.
    new Set(some.flatMap(tl => (layers.get(tl.id) || []).map(x => x.lang))).forEach((language) => {
      const parts = some.map(tl => (layers.get(tl.id) || []).find(x => x.lang === language));
      const known = parts.every((x, i) => x && x.source === fresh.get(some[i]));
      const [into] = parts.filter(Boolean);
      Object.assign(into, { under: first.id, text: parts.filter(Boolean).map(x => x.text.trim()).join(' '), source: known ? printOf(first.text) : 0 });
    });
    p.textLayers = p.textLayers.filter(tl => tl === first || !some.includes(tl));
    return { say: [`Merged ${some.length} captions: ${nameOf(first)}`, `מיזוג ${some.length} כתוביות: ${nameOf(first)}`], result: { captionId: first.id }, select: ['text', first.id] };
  }
});

defineOperation('splitCaption', {
  about: 'Makes two captions of one. The second begins with word number `atWord`, when it is said if that is known.',
  args: { captionId: ARG.id('The caption'), atWord: ARG.whole(1, 1000, 'The first word of the second caption, counted from 0') },
  run(p, { captionId, atWord }) {
    const [first] = mainOnly(captionsOf(p, [captionId]), 'captionId');
    const words = wordsIn(first.text);
    if (atWord >= words.length) fail('badIndex', `"atWord" must be less than ${words.length}, the number of words`, `"atWord" צריך להיות קטן מ־${words.length}, מספר המילים`, 'atWord');
    const timed = isTimed(first);
    const letters = (list) => list.join('').length;
    const at = Math.round(timed ? first.words[atWord][0] : first.durationMs * letters(words.slice(0, atWord)) / letters(words));
    if (at < MIN_PART_MS || first.durationMs - at < MIN_PART_MS) fail('tooShort', 'one of the parts would be too short to see', 'אחד החלקים יהיה קצר מכדי לראות אותו', 'atWord');
    const second = Object.assign(JSON.parse(JSON.stringify(first)), { id: uid(), startMs: first.startMs + at, durationMs: first.durationMs - at });
    if (timed) {
      keepWords(second, (_, i) => i >= atWord).words = second.words.map(times => times.map(ms => Math.max(0, ms - at)));
      keepWords(first, (_, i) => i < atWord).words = first.words.map(times => times.map(ms => Math.min(ms, at)));
    } else {
      second.text = words.slice(atWord).join(' ');
      first.text = words.slice(0, atWord).join(' ');
    }
    first.durationMs = at;
    (layersByMain(p).get(first.id) || []).forEach((tl) => { // its translations are divided about where it is
      const known = tl.source === printOf(words.join(' '));
      const [one, two] = divideText(tl.text, [first.text.length, second.text.length]);
      if (two) p.textLayers.push(Object.assign(JSON.parse(JSON.stringify(tl)), { id: uid(), under: second.id, text: two, source: known ? printOf(second.text) : 0 }));
      Object.assign(tl, { text: one, source: known ? printOf(first.text) : 0 });
    });
    p.textLayers.splice(p.textLayers.indexOf(first) + 1, 0, second);
    return { say: [`Split a caption: ${nameOf(first)} and ${nameOf(second)}`, `פיצול כתובית: ${nameOf(first)} ו${nameOf(second)}`], result: { captionIds: [first.id, second.id] } };
  }
});

defineOperation('replaceInCaptions', {
  about: 'Replaces a word or a phrase in the captions, in any language. A caption with nothing left in it is removed.',
  args: {
    find: ARG.text(200, 'What to look for'), replace: ARG.text(200, 'What to put there', 0),
    wholeWords: optional(ARG.flag('Only where it is not a part of a longer word. False if not given')),
    matchCase: optional(ARG.flag('Tell capital letters from small ones. False if not given')),
    captionIds: optional(CAPTION_IDS)
  },
  run(p, { find, replace, wholeWords = false, matchCase = false, captionIds }) {
    // \b knows only English letters: a word ends where no letter, sign or digit of any language follows.
    const edge = '[\\p{L}\\p{M}\\p{N}]';
    const words = (find.trim() || find).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'); // a phrase can go on in the next line
    const pattern = new RegExp(wholeWords ? `(?<!${edge})${words}(?!${edge})` : words, matchCase ? 'gu' : 'giu');
    let replaced = 0;
    const blank = new Set();
    captionsOf(p, captionIds).forEach((tl) => {
      let here = 0;
      const text = tl.text.replace(pattern, () => { here++; return replace.trim() ? replace : CUT_OUT; });
      if (!here) return;
      replaced += here;
      tl.text = replace.trim() ? text : closeGaps(text);
      if (!tl.text) blank.add(tl);
    });
    p.textLayers = p.textLayers.filter(tl => !blank.has(tl));
    return {
      say: [`Replaced ${quoted(find)} with ${quoted(replace)} in the captions, ${countOf(replaced, 'time', 'times')[0]}`, `החלפת ${quoted(find)} ב־${quoted(replace)} בכתוביות, ${replaced === 1 ? 'פעם אחת' : `${replaced} פעמים`}`],
      result: { replaced, removed: blank.size }
    };
  }
});

defineOperation('correctCaptions', {
  about: 'Puts other words in place of some words of captions: the result of proofreading. The rest keeps its time. All the numbers count words as they are before this.',
  args: {
    corrections: ARG.list({
      type: 'object', description: 'A correction', properties: {
        captionId: ARG.id('The caption'), fromWord: ARG.whole(0, 1000, 'The first word to replace, counted from 0'), toWord: ARG.whole(0, 1000, 'The last word to replace'),
        text: ARG.text(200, 'What to put there, with the signs that belong to it')
      }
    }, CAPTIONS_MAX, 'The corrections')
  },
  run(p, { corrections }) {
    const layers = new Map(captionsOf(p).map(tl => [tl.id, tl]));
    const byCaption = new Map();
    corrections.forEach((c, i) => {
      const tl = layers.get(c.captionId);
      if (!tl) fail('notFound', `there is no caption with the id "${c.captionId}"`, `אין כתובית עם המזהה "${c.captionId}"`, 'corrections');
      const count = wordsIn(tl.text).length;
      if (c.toWord < c.fromWord || c.toWord >= count) fail('badIndex', `"corrections[${i}]" must name words from 0 to ${count - 1}`, `"corrections[${i}]" צריך לציין מילים מ־0 עד ${count - 1}`, 'corrections');
      const others = byCaption.get(tl) || [];
      if (others.some(o => o.fromWord <= c.toWord && c.fromWord <= o.toWord)) fail('overlap', `"corrections[${i}]" changes the same words as another one`, `"corrections[${i}]" משנה אותן מילים כמו תיקון אחר`, 'corrections');
      byCaption.set(tl, others.concat(c));
    });
    byCaption.forEach((list, tl) => {
      let n = -1;
      tl.text = tl.text.replace(/(\s*)(\S+)/g, (all, space, word) => {
        n++;
        const c = list.find(x => n >= x.fromWord && n <= x.toWord);
        return !c ? all : n === c.fromWord ? space + c.text.trim() : '';
      }).trim();
    });
    const [en, he] = countOf(corrections.length, 'correction', 'corrections', 'תיקון אחד', 'תיקונים');
    const first = corrections[0].text.trim();
    return { say: [`${en} in the captions: ${quoted(first)}${corrections.length > 1 ? '…' : ''}`, `${he} בכתוביות: ${quoted(first)}${corrections.length > 1 ? '…' : ''}`], result: { captions: byCaption.size } };
  }
});

defineOperation('setCaptionStyle', {
  about: 'Changes the style and the place of all captions, or of some. Translations under them get the same style, but stay smaller and below.',
  args: { captionIds: optional(CAPTION_IDS), ...allOptional(TEXT_LOOK_FIELDS) },
  run(p, args) {
    const fields = changesIn(args, 'captionIds');
    const some = captionsOf(p, args.captionIds);
    if (!some.length) fail('noCaptions', 'the project has no captions', 'אין כתוביות בפרויקט');
    const wider = ['sizeSp', 'font', 'bgColor', 'stroke'].some(key => key in fields);
    some.forEach((tl) => {
      if (tl.under && !args.captionIds) {
        const { posX, posY, ...under } = fields;
        if (under.sizeSp) under.sizeSp = Math.round(under.sizeSp * TRANSLATION_SIZE * 10) / 10;
        if (under.animIn === 'karaoke') under.animIn = 'none'; // when its words are said isn't known
        Object.assign(tl, under);
      } else Object.assign(tl, fields);
      if (wider && !linesFit(p, tl, tl.text)) tl.text = breakLines(p, tl, tl.text);
    });
    const [en, he] = fieldWords(fields);
    const count = countOf(some.length, 'caption', 'captions', 'כתובית אחת', 'כתוביות');
    return { say: [`Style of ${count[0]}: ${en}`, `סגנון של ${count[1]}: ${he}`], result: { changed: some.length } };
  }
});

/********************************************************************
 * WHAT IS SAID
 ********************************************************************/
const LANGUAGE = ARG.choice(Object.keys(SPOKEN), 'The language, as a two-letter code');

defineOperation('setTranscript', {
  about: 'Keeps what is said in a recording, word by word. The times are those of the file, not of the video, so they stay right when its clips are cut or moved. It takes the place of the one before.',
  args: {
    mediaKey: ARG.id('The key of the recording, from the assets of the project'), language: LANGUAGE,
    words: ARG.list({
      type: 'object', description: 'A word', properties: { text: ARG.text(100, 'The word, with the signs that belong to it'), startMs: ARG.ms('Where it starts in the file'), endMs: ARG.ms('Where it ends in the file') }
    }, WORDS_MAX, 'Every word that is said, hesitations too', 0),
    engine: optional(ARG.text(80, 'What wrote it down'))
  },
  run(p, { mediaKey, language, words, engine = '' }) {
    const asset = knownRecording(p, mediaKey);
    words.forEach((w, i) => {
      if (w.endMs < w.startMs) fail('badArgument', `"words[${i}]" ends before it starts`, `"words[${i}]" נגמרת לפני שהיא מתחילה`, `words[${i}]`);
    });
    p.transcripts = { ...p.transcripts, [mediaKey]: { language, engine, words: words.map(w => [w.startMs, w.endMs, w.text.trim()]).filter(w => w[2]).sort((a, b) => a[0] - b[0]) } };
    const [en, he] = countOf(words.length, 'word', 'words', 'מילה אחת', 'מילים');
    return { say: [`Transcript of ${quoted(asset.name)}: ${en}`, `תמלול של ${quoted(asset.name)}: ${he}`], result: { words: p.transcripts[mediaKey].words.length } };
  }
});

defineOperation('captionSpeech', {
  about: 'Makes captions of what is said, from the transcripts, with the time of every word. They take the place of the captions it made before. Hesitations are left out of them, but stay in the transcript.',
  args: {
    maxLines: optional(ARG.whole(1, 3, 'The most lines in one caption. 2 if not given')), maxWords: optional(ARG.whole(1, 30, 'The most words in one caption, for short ones that change fast. As in the template of the video if not given, or else 30')),
    hesitations: optional(ARG.flag('Write "um" and the like too. False if not given')), ...allOptional(TEXT_LOOK_FIELDS)
  },
  run(p, { maxLines = 2, maxWords = (templateOf(p) || { maxWords: 30 }).maxWords, hesitations = false, ...style }) {
    const spoken = spokenWords(p).filter(w => hesitations || !w.hesitation);
    if (!spoken.length) fail('noTranscript', 'nothing that is heard has a transcript: listen to it first, or give one with setTranscript', 'אין תמלול למה שנשמע בסרטון: צריך קודם להאזין לו, או לתת תמלול עם setTranscript');
    const look = Object.assign(captionLayer(0, 1000, ''), p.captionLook, style);
    const layers = groupIntoCaptions(p, spoken, look, { maxLines, maxWords }).map(c => Object.assign({}, look, c, { id: uid() }));
    layers.forEach((tl) => {
      const first = spoken.find(w => w.startMs === tl.startMs);
      tl.lang = p.transcripts[first.mediaKey].language;
    });
    p.textLayers = p.textLayers.filter(tl => !(tl.caption && (tl.words || tl.fromSpeech))).concat(layers); // translations go with them: see keepLayersTogether()
    const [en, he] = countOf(layers.length, 'caption', 'captions', 'כתובית אחת', 'כתוביות');
    return { say: [`Made ${en} from what is said`, `יצירת ${he} ממה שנאמר`], result: { captionIds: layers.map(l => l.id) } };
  }
});

/** Those captions, which must not be translations of others. */
function mainOnly(captions, argument) {
  const tl = captions.find(x => x.under);
  if (tl) fail('isTranslation', `${nameOf(tl)} is a translation: name the caption above it`, `${nameOf(tl)} הוא תרגום: צריך לציין את הכתובית שמעליו`, argument);
  return captions;
}

/** [English, Hebrew] name of a language. */
const languageNames = (code) => ['en', 'he'].map(lang => new Intl.DisplayNames([lang], { type: 'language' }).of(code));

defineOperation('addTranslation', {
  about: 'Puts a translation under captions: smaller, and always there together with them. A translation into the same language that a caption has already is replaced. Translate by the sense of whole sentences, and give each caption its part.',
  args: {
    language: LANGUAGE, from: optional(ARG.choice(Object.keys(SPOKEN), 'The language of the captions themselves, if they have none yet')),
    lines: ARG.list({
      type: 'object', description: 'The translation of one caption', properties: { captionId: ARG.id('The caption'), text: ARG.text(TEXT_MAX, 'What it says, in the other language') }
    }, CAPTIONS_MAX, 'The translations')
  },
  run(p, { language, from, lines }) {
    const mains = new Map(mainCaptions(p).map(tl => [tl.id, tl]));
    const made = new Map(p.textLayers.filter(tl => tl.under && tl.lang === language).map(tl => [tl.under, tl]));
    const fresh = [];
    lines.forEach(({ captionId, text }, i) => {
      const main = mains.get(captionId);
      if (!main) fail('notFound', `"lines[${i}]": there is no main caption with the id "${captionId}"`, `"lines[${i}]": אין כתובית ראשית עם המזהה "${captionId}"`, 'lines');
      if (from && !main.lang) main.lang = from;
      if (main.lang === language) fail('sameLanguage', `"lines[${i}]": that caption is in this language already`, `"lines[${i}]": הכתובית הזו כבר בשפה הזו`, 'lines');
      const layer = made.get(captionId);
      if (!layer) {
        made.set(captionId, translationLayer(p, main, language, text));
        fresh.push(made.get(captionId));
        return;
      }
      Object.assign(layer, { text, source: printOf(main.text) });
      layer.text = breakLines(p, layer, text);
      delete layer.checked;
    });
    p.textLayers.push(...fresh);
    const [en, he] = countOf(lines.length, 'caption', 'captions', 'כתובית אחת', 'כתוביות');
    const [nameEn, nameHe] = languageNames(language);
    return { say: [`Translated ${en} into ${nameEn}`, `תרגום של ${he} ל${nameHe}`], result: { captionIds: lines.map(line => made.get(line.captionId).id) } };
  }
});

defineOperation('removeCaptionLanguage', {
  about: 'Removes the captions of one language. If it is the main one, the translation under it takes its place and its size.',
  args: { language: LANGUAGE },
  run(p, { language }) {
    const some = captionsOf(p).filter(tl => captionLanguage(tl) === language);
    if (!some.length) fail('notFound', 'there are no captions in this language', 'אין כתוביות בשפה הזו', 'language');
    const layers = layersByMain(p);
    some.filter(tl => !tl.under).forEach((main) => {
      const [next, ...others] = layers.get(main.id) || [];
      if (!next) return;
      const known = next.source === printOf(main.text);
      Object.assign(next, { posX: main.posX, posY: main.homeY ?? main.posY, sizeSp: main.sizeSp, ...(isTimed(main) ? { fromSpeech: true } : {}) });
      ['under', 'source', 'checked'].forEach((key) => { delete next[key]; });
      if (!linesFit(p, next, next.text)) next.text = breakLines(p, next, next.text);
      others.forEach((tl) => { Object.assign(tl, { under: next.id, source: known && tl.source === printOf(main.text) ? printOf(next.text) : 0 }); });
    });
    const gone = new Set(some);
    p.textLayers = p.textLayers.filter(tl => !gone.has(tl));
    const [en, he] = countOf(some.length, 'caption', 'captions', 'כתובית אחת', 'כתוביות');
    const [nameEn, nameHe] = languageNames(language);
    return { say: [`Removed ${en} in ${nameEn}`, `הסרת ${he} ב${nameHe}`], result: { removed: some.length } };
  }
});

defineOperation('creditFile', {
  about: 'Keeps who made a file that came from elsewhere, and under which license. All of these credits together can be copied, to stand under the published video.',
  args: {
    mediaKey: ARG.id('The file, from the assets of the project'), title: ARG.text(200, 'What the file is called'), author: ARG.text(200, 'Who made it', 0), license: ARG.text(60, 'The license, such as "CC BY 4.0"', 0),
    licenseUrl: optional(ARG.text(500, 'The address of the license', 0)), page: optional(ARG.text(1000, 'The address of the page it came from', 0))
  },
  run(p, { mediaKey, ...credit }) {
    if (!assetsOf(p).some(a => a.mediaKey === mediaKey)) fail('unknownAsset', '"mediaKey" must be the key of a file that the project uses', '"mediaKey" צריך להיות המפתח של קובץ שהפרויקט משתמש בו', 'mediaKey');
    ['licenseUrl', 'page'].forEach((key) => { if (credit[key] && !webPage(credit[key])) fail('badArgument', `"${key}" must be the address of a page`, `"${key}" צריך להיות כתובת של דף`, key); });
    p.credits = { ...p.credits, ...cleanCredits({ [mediaKey]: credit }) };
    return { say: [`Credit for ${quoted(credit.title)}`, `קרדיט ל${quoted(credit.title)}`] };
  }
});

defineOperation('cleanVoice', {
  about: 'Cleans the voice of a recording: less noise and hum, quiet and loud sentences nearer to each other, and one loudness. It holds for every piece of that recording, and the file itself stays as it is. Take the arguments from novacut.measureVoice(), which listens to the recording.',
  args: {
    mediaKey: ARG.id('The recording, from the assets of the project'), noise: ARG.number(0, 1, 'How much of the noise goes, from none to all that can. More than 0.8 can be heard in the voice'),
    hum: { type: 'integer', enum: [0, 50, 60], description: 'The hum of the mains that was found, in Hz, or 0' }, level: ARG.flag('Bring quiet and loud sentences nearer to each other'),
    target: ARG.number(-40, -8, 'How loud the voice should be, in LUFS: -14 for most sites, -16 for podcasts, -23 for television'), gainDb: ARG.number(-40, 40, 'How much louder that is, as measured'),
    speechDb: ARG.number(-100, 0, 'How loud the speech is, as measured'), profile: ARG.list(ARG.number(-200, 0, 'dB'), VOICE_BANDS, 'The noise in each band, as measured', VOICE_BANDS)
  },
  run(p, { mediaKey, ...settings }) {
    const asset = knownRecording(p, mediaKey);
    p.voices = { ...p.voices, [mediaKey]: settings };
    return { say: [`Cleaned the voice of ${quoted(asset.name)}`, `ניקוי הקול של ${quoted(asset.name)}`], result: { mediaKey } };
  }
});

defineOperation('stopCleaningVoice', {
  about: 'Brings a voice back to how it was recorded.',
  args: { mediaKey: ARG.id('The recording') },
  run(p, { mediaKey }) {
    const asset = knownRecording(p, mediaKey);
    if (!(p.voices || {})[mediaKey]) fail('notCleaned', 'this voice is not cleaned', 'הקול הזה לא עבר ניקוי', 'mediaKey');
    p.voices = Object.fromEntries(Object.entries(p.voices).filter(([key]) => key !== mediaKey));
    return { say: [`The voice of ${quoted(asset.name)} is as it was recorded`, `הקול של ${quoted(asset.name)} חזר למה שהוקלט`] };
  }
});

defineOperation('removeTranscript', {
  about: 'Forgets what is said in a recording. Captions that were made from it stay.',
  args: { mediaKey: ARG.id('The key of the recording') },
  run(p, { mediaKey }) {
    if (!(p.transcripts || {})[mediaKey]) fail('notFound', 'this recording has no transcript', 'להקלטה הזו אין תמלול', 'mediaKey');
    const { [mediaKey]: gone, ...rest } = p.transcripts;
    p.transcripts = rest;
    const { name } = assetsOf(p).find(a => a.mediaKey === mediaKey) || { name: mediaKey };
    return { say: [`Removed the transcript of ${quoted(name)}`, `הסרת התמלול של ${quoted(name)}`], result: { words: gone.words.length } };
  }
});

/********************************************************************
 * SHAPES, SOUNDS AND MARKERS
 ********************************************************************/
defineOperation('addShape', {
  about: 'Draws a shape on the picture, or hides a part of it with pixelate.',
  args: { ...allOptional(SHAPE_FIELDS), shape: SHAPE_FIELDS.shape, ...SPAN_FIELDS },
  run(p, args) {
    const shape = Object.assign({
      id: uid(), shape: 'arrow', startMs: 0, durationMs: 3000, posX: 0.5, posY: 0.5, size: 0.26, rotation: 0, color: '#FF6B35', strokeWidth: 5, filled: false
    }, args);
    p.shapes.push(shape);
    const [en, he] = inBoth('shape_' + shape.shape);
    return { say: [`Added a shape: ${en}`, `הוספת צורה: ${he}`], result: { shapeId: shape.id }, select: ['shape', shape.id] };
  }
});

defineOperation('updateShape', {
  about: 'Changes the kind, the place, the size, the turn or the color of a shape.',
  args: { shapeId: ARG.id('The shape'), ...allOptional(SHAPE_FIELDS) },
  run(p, args) {
    const shape = findItem(p, args.shapeId, 'shapeId', ['shape']).item;
    const fields = changesIn(args, 'shapeId');
    carryPath(shape, fields);
    Object.assign(shape, fields);
    const [en, he] = fieldWords(fields);
    return { say: [`Changed a shape: ${en}`, `שינוי צורה: ${he}`] };
  }
});

defineOperation('addSound', {
  about: 'Adds a track of the music library, a sound effect, or an imported sound.',
  args: {
    type: ARG.choice(['music', 'sfx', 'file'], 'What it is'),
    track: optional(ARG.choice(MUSIC_TRACKS.map(tr => tr.id), 'For music: which track')),
    effect: optional(ARG.choice(SFX_LIST.map(fx => fx.id), 'For sfx: which effect')),
    mediaKey: optional(ARG.id('For a file: its key, from the assets of the project')),
    name: optional(NAME_FIELD),
    startMs: optional(ARG.ms('Where it starts. 0 if not given')),
    durationMs: optional(ARG.ms('Music plays as long as the video if not given, the others once. Longer than it is, a sound repeats', MIN_PART_MS)),
    voice: optional(ARG.flag('It is someone speaking, so music with duck gets quieter under it')),
    ...allOptional(SOUND_FIELDS)
  },
  run(p, { type, track, effect, mediaKey, startMs = 0, ...fields }) {
    Object.entries({ track: ['music', track], effect: ['sfx', effect], mediaKey: ['file', mediaKey] }).forEach(([argument, [wanted, value]]) => {
      if (type === wanted && value === undefined) fail('missingArgument', `"${argument}" is missing for this type`, `חסר "${argument}" עבור הסוג הזה`, argument);
      if (type !== wanted && value !== undefined) fail('unknownArgument', `"${argument}" does not go with the type ${type}`, `"${argument}" לא מתאים לסוג ${type}`, argument);
    });
    const made = {
      music: () => {
        const { name, bpm } = musicTrack(track);
        return { genre: track, name, durationMs: p.clips.length ? videoDurationMs(p) : Math.round(MUSIC_BARS * 4 * 60000 / bpm), volume: 0.85, muted: false, fadeInMs: 0, fadeOutMs: 800 };
      },
      sfx: () => ({ sfx: effect, name: t('sfx_' + effect), durationMs: SFX_LIST.find(fx => fx.id === effect).ms, volume: 0.9, muted: false }),
      file: () => {
        const { name, durationMs } = knownAsset(p, mediaKey, 'audio');
        return { mediaKey, name, srcStartMs: 0, durationMs: durationMs || 4000, sourceDurationMs: durationMs, volume: 0.9, muted: false };
      }
    }[type]();
    const sound = { id: uid(), type, startMs, ...made, ...fields };
    p.audioTracks.push(sound);
    return { say: [`Added the sound ${nameOf(sound)}`, `הוספת הצליל ${nameOf(sound)}`], result: { soundId: sound.id, durationMs: sound.durationMs }, select: ['audio', sound.id] };
  }
});

defineOperation('updateSound', {
  about: 'Changes the loudness and the fades of a sound.',
  args: { soundId: ARG.id('The sound'), name: optional(NAME_FIELD), ...allOptional(SOUND_FIELDS) },
  run(p, args) {
    const sound = soundOf(p, args);
    const fields = changesIn(args, 'soundId');
    Object.assign(sound, fields);
    const [en, he] = fieldWords(fields);
    return { say: [`Changed ${nameOf(sound)}: ${en}`, `שינוי ${nameOf(sound)}: ${he}`] };
  }
});

defineOperation('addNarration', {
  about: 'Puts a text that was read aloud on the timeline, and keeps the text with it. The tool narrate reads it and does this by itself.',
  args: {
    mediaKey: ARG.id('The key of the sound, from the assets'), text: ARG.text(NARRATION_MAX, 'What is said in it'), voice: optional(ARG.text(70, 'The voice that read it, from the tool voices')),
    pace: optional(ARG.number(0.5, 2, 'How fast it was read. 1 is the usual pace')), startMs: optional(ARG.ms('Where it starts. 0 if not given')),
    soundId: optional(ARG.id('It takes the place of this sound, and keeps its loudness and fades'))
  },
  run(p, { mediaKey, text, voice = READER, pace = 1, startMs = 0, soundId }) {
    const { name, durationMs: ms } = knownAsset(p, mediaKey, 'audio');
    const durationMs = ms || 4000;
    const fields = { type: 'file', mediaKey, name, text, sayVoice: voice, sayPace: pace, srcStartMs: 0, durationMs, sourceDurationMs: durationMs };
    const there = soundId && soundOf(p, { soundId });
    if (there) {
      ['genre', 'sfx', 'take'].forEach((k) => { delete there[k]; });
      Object.assign(there, fields);
    } else p.audioTracks.push({ id: uid(), startMs, volume: 1, muted: false, voice: true, ...fields });
    const sound = there || p.audioTracks.at(-1);
    return { say: [`Narration: ${quoted(text.slice(0, 60))}`, `קריינות: ${quoted(text.slice(0, 60))}`], result: { soundId: sound.id, startMs: sound.startMs, durationMs }, select: ['audio', sound.id] };
  }
});

/********************************************************************
 * THE SCRIPT AND ITS TAKES
 ********************************************************************/
defineOperation('setScript', {
  about: 'Writes the script of the video: what the person reads from the teleprompter. It is not seen in the video.',
  args: { text: ARG.text(SCRIPT_MAX, 'All of it. A new line starts a new paragraph. Empty deletes it', 0) },
  run(p, { text }) {
    p.script = text;
    const words = countWords(text);
    return { say: words ? [`Script: ${words} words`, `תסריט: ${words} מילים`] : ['Deleted the script', 'מחיקת התסריט'], result: { words } };
  }
});

const takeOf = (p, { takeId }) => takesOf(p).find(x => x.id === takeId) || fail('unknownTake', `there is no take with the id "${takeId}"`, 'אין הקלטה כזאת', 'takeId');

/** Puts a take on the timeline, in the place and with the loudness of the one that is there. */
function putTake(p, take) {
  const there = soundsOfSlot(p, take.slot).sort((a, b) => a.startMs - b.startMs);
  const sound = {
    ...(there[0] || { id: uid(), startMs: take.startMs, volume: 0.9, muted: false, voice: true }),
    type: 'file', mediaKey: take.mediaKey, name: take.name, srcStartMs: 0, durationMs: take.durationMs, sourceDurationMs: take.durationMs, take: take.id
  };
  p.audioTracks = p.audioTracks.filter(a => !there.includes(a)).concat(sound);
  return sound;
}

defineOperation('addTake', {
  about: 'Keeps a recording of the voice as a take and uses it. The takes that were there are kept, and can be chosen with useTake.',
  args: {
    mediaKey: ARG.id('The key of the recording, from the assets'), startMs: optional(ARG.ms('Where it starts. 0 if not given')),
    ofTake: optional(ARG.id('It is another take of the same place as this one, and takes its place'))
  },
  run(p, { mediaKey, startMs = 0, ofTake }) {
    if (takesOf(p).length >= TAKES_MAX) fail('tooMany', `there can be ${TAKES_MAX} takes`, `אפשר עד ${TAKES_MAX} הקלטות`);
    const { name, durationMs } = knownAsset(p, mediaKey, 'audio');
    const old = ofTake && takeOf(p, { takeId: ofTake });
    const id = uid();
    const take = { id, slot: old ? old.slot : id, mediaKey, name, startMs: old ? old.startMs : startMs, durationMs: durationMs || 4000 };
    p.takes = takesOf(p).concat(take);
    const sound = putTake(p, take);
    return { say: [`Recorded ${quoted(name)}`, `הקלטת ${quoted(name)}`], result: { takeId: id, soundId: sound.id, durationMs: take.durationMs }, select: ['audio', sound.id] };
  }
});

defineOperation('useTake', {
  about: 'Uses another take of the same place: it goes where the one that is used now is, with its loudness and fades.',
  args: { takeId: ARG.id('The take, from the tool script') },
  run(p, args) {
    const take = takeOf(p, args);
    const number = takesOf(p).filter(x => x.slot === take.slot).indexOf(take) + 1;
    const sound = putTake(p, take);
    return { say: [`Use take ${number}`, `שימוש בהקלטה ${number}`], result: { soundId: sound.id }, select: ['audio', sound.id] };
  }
});

defineOperation('deleteTake', {
  about: 'Deletes a take. If it is the one that is used, it leaves the timeline too.',
  args: { takeId: ARG.id('The take, from the tool script') },
  run(p, args) {
    const take = takeOf(p, args);
    const number = takesOf(p).filter(x => x.slot === take.slot).indexOf(take) + 1;
    p.audioTracks = p.audioTracks.filter(a => a.take !== take.id);
    p.takes = takesOf(p).filter(x => x !== take);
    return { say: [`Deleted take ${number}`, `מחיקת הקלטה ${number}`] };
  }
});

/** Sounds are decoded in the background: an operation that has to listen to one may come too early. */
function notLoaded(sound) {
  soundBuffer(sound);
  fail('notReady', `${nameOf(sound)} is still loading. Try again in a moment`, `${nameOf(sound)} עדיין נטען. נסו שוב בעוד רגע`, 'soundId');
}

defineOperation('trimSilence', {
  about: 'Cuts the silence off both ends of an imported sound.',
  args: { soundId: ARG.id('The sound') },
  run(p, args, call) {
    const sound = soundOf(p, args);
    if (sound.type !== 'file') fail('noFile', `${nameOf(sound)} is not an imported sound`, `${nameOf(sound)} הוא לא צליל שיובא`, 'soundId');
    if (!soundBuffer(sound)) notLoaded(sound);
    const loud = loudPart(sound);
    if (!loud) fail('noSilence', 'there is no silence to cut', 'אין שקט לחתוך');
    const srcStartMs = (sound.srcStartMs || 0) + loud.fromMs;
    const repeats = sound.durationMs > soundBuffer(sound).duration * 1000 - (sound.srcStartMs || 0) + 100;
    // A sound that repeats goes on for as long as before.
    call('setSourceStart', { itemId: sound.id, srcStartMs, ...(repeats ? {} : { durationMs: loud.toMs - loud.fromMs }) });
    return { say: [`Cut the silence off ${nameOf(sound)}`, `חיתוך השקט מ${nameOf(sound)}`], result: { durationMs: sound.durationMs } };
  }
});

defineOperation('markBeats', {
  about: 'Puts markers on the beats of a sound, so cuts can land on them.',
  args: { soundId: ARG.id('The sound') },
  run(p, args) {
    const sound = soundOf(p, args);
    const beats = beatsOfTrack(sound);
    if (!beats) notLoaded(sound);
    const added = markBeats(p, beats);
    return { say: [`Marked ${added} beats of ${nameOf(sound)}`, `סימון ${added} פעימות של ${nameOf(sound)}`], result: { added } };
  }
});

/** The clips of the main track whose ends would move so that the cuts land on beats: [{ clip, durationMs }]. */
function clipsOnBeats(p, beats, { every = 0, speechToo = false } = {}) {
  const spoken = spokenWords(p);
  const out = [];
  let cursor = 0;
  mainClips(p).forEach((clip) => {
    const speaks = !speechToo && playsFile(clip, 'clip') && spoken.some(w => w.itemId === clip.id);
    const most = clip.type === 'video' ? maxClipDurationMs(clip) : Infinity;
    const first = beats.findIndex(b => b > cursor + 60);
    let durationMs = clip.durationMs;
    if (!speaks && first >= 0) {
      const possible = beats.slice(first).map(b => b - cursor).filter(ms => ms >= MIN_PART_MS && ms <= most);
      if (possible.length && every) durationMs = possible[Math.min(possible.length - 1, every - 1)];
      else if (possible.length && cursor + clip.durationMs <= beats[beats.length - 1] + 2000) durationMs = possible.reduce((best, ms) => (Math.abs(ms - clip.durationMs) < Math.abs(best - clip.durationMs) ? ms : best));
    }
    out.push({ clip, durationMs });
    cursor += durationMs;
  });
  return out;
}

defineOperation('cutOnBeats', {
  about: 'Makes the clips of the main track a little longer or shorter, so that every cut lands on a beat of a sound. Clips in which someone speaks keep their length, unless asked otherwise, because words would be cut off.',
  args: {
    soundId: ARG.id('The music'), every: optional(ARG.whole(0, 64, 'How many beats each clip lasts. 0, or not given: each cut goes to the nearest beat')),
    speechToo: optional(ARG.flag('Also change clips in which someone speaks. False if not given'))
  },
  run(p, { soundId, every = 0, speechToo = false }) {
    const sound = soundOf(p, { soundId });
    const beats = beatsOfTrack(sound);
    if (!beats) notLoaded(sound);
    if (beats.length < 2) fail('noBeats', 'no beat was found in this sound', 'לא נמצא קצב בצליל הזה', 'soundId');
    const changes = clipsOnBeats(p, beats, { every, speechToo }).filter(x => x.durationMs !== x.clip.durationMs);
    changes.forEach(({ clip, durationMs }) => {
      if (clip.keyframes) clip.keyframes.forEach((k) => { k.t = Math.round(k.t * durationMs / clip.durationMs); });
      clip.durationMs = durationMs;
    });
    relayoutMainClips(p);
    const [en, he] = countOf(changes.length, 'cut', 'cuts', 'חיתוך אחד', 'חיתוכים');
    return { say: [`${en} on the beat of ${nameOf(sound)}`, `${he} לפי הקצב של ${nameOf(sound)}`], result: { changed: changes.length, durationMs: videoDurationMs(p) } };
  }
});

defineOperation('fitClipsToSound', {
  about: 'Makes all clips longer or shorter, in proportion, so that the video is as long as its sound.',
  run(p) {
    if (!p.clips.length || !p.audioTracks.length) fail('nothingToFit', 'this needs a clip and a sound', 'צריך קליפ וצליל');
    const soundMs = Math.max(...p.audioTracks.map(a => a.startMs + (a.durationMs || 4000)));
    const factor = soundMs / videoDurationMs(p);
    if (soundMs > 1000) p.clips.forEach((c) => { c.durationMs = Math.max(MIN_ITEM_MS, Math.round(c.durationMs * factor)); });
    relayoutMainClips(p);
    return { say: ['Fitted the clips to the length of the sound', 'התאמת הקליפים לאורך הצליל'], result: { durationMs: videoDurationMs(p) } };
  }
});

defineOperation('addMarker', {
  about: 'Puts a marker on the timeline. Things that are dragged snap to it.',
  args: { atMs: ARG.ms('The moment of the video') },
  run(p, { atMs }) {
    p.markers = (p.markers || []).concat(atMs);
    return { say: [`Marker at ${moment(atMs)}`, `סימנייה ב־${moment(atMs)}`] };
  }
});

/********************************************************************
 * CLIPS FROM A TALK (see moments.js)
 ********************************************************************/
/** Makes the video of these stretches, one after the other. A stretch can come twice: its second copy gets ids of its own. */
function keepRanges(p, ranges) {
  const total = projectDurationMs(p);
  const source = JSON.stringify(p);
  const used = new Set();
  const made = { clips: [], textLayers: [], shapes: [], audioTracks: [], markers: [] };
  let at = 0;
  ranges.forEach(({ fromMs, toMs }) => {
    const q = JSON.parse(source);
    if (toMs < total) cutTime(q, toMs, total);
    if (fromMs > 0) cutTime(q, 0, fromMs);
    relayoutMainClips(q);
    const names = new Map();
    LANES.forEach(({ list }) => q[list].forEach((item) => { if (used.has(item.id)) names.set(item.id, uid()); used.add(item.id); }));
    const [first] = mainClips(q);
    if (first) first.transitionIn = 'none';
    LANES.forEach(({ list }) => q[list].forEach((item) => {
      item.startMs += at;
      if (names.has(item.id)) item.id = names.get(item.id);
      if (names.has(item.under)) item.under = names.get(item.under);
      made[list].push(item);
    }));
    made.markers.push(...q.markers.map(m => m + at));
    at += mainClips(q).length ? mainEndMs(q) : toMs - fromMs;
  });
  Object.assign(p, made);
  relayoutMainClips(p);
  keepSomeClip(p);
}

defineOperation('keepRanges', {
  about: 'Makes the video of some stretches of it only, in the order they are given: everything else goes. To open on the strongest sentence, give it first, and then the whole part it comes from.',
  args: { ranges: ARG.list(ARG.object({ fromMs: ARG.ms('Where it starts'), toMs: ARG.ms('Where it ends') }), 50, 'What to keep, in the new order') },
  run(p, { ranges }) {
    const total = projectDurationMs(p);
    ranges.forEach((r, i) => {
      if (r.toMs - r.fromMs < MIN_ITEM_MS) fail('emptyRange', '"toMs" must be after "fromMs"', '"toMs" צריך להיות אחרי "fromMs"', `ranges[${i}].toMs`);
      if (r.fromMs >= total) fail('pastTheEnd', `the video is ${total} ms long`, `אורך הסרטון ${total} מילישניות`, `ranges[${i}].fromMs`);
    });
    keepRanges(p, ranges);
    const [en, he] = countOf(ranges.length, 'part', 'parts', 'קטע אחד', 'קטעים');
    return { say: [`Kept ${en} of the video, ${moment(videoDurationMs(p))}`, `נשארו ${he} מהסרטון, ${moment(videoDurationMs(p))}`], result: { durationMs: videoDurationMs(p) }, seekMs: 0 };
  }
});

/** A card shows no name: nobody can say who asked. */
function noHandles(text) {
  if (/(^|\s)@[\p{L}\p{N}_.]{2,}/u.test(text)) fail('noNames', 'a question card shows no user name: give the question alone', 'כרטיס שאלה לא מציג שם משתמש: צריך לתת רק את השאלה', 'text');
}

defineOperation('addQuestionCard', {
  about: 'Puts a question on the picture as a card, usually at the beginning. Its label says what it is and can\'t be taken off. "viewer" is only for a question that a viewer really asked, in their words; for a question that is asked in the talk use "talk". It never shows a user name.',
  args: {
    text: ARG.text(300, 'The question'), from: ARG.choice(['viewer', 'talk'], 'Who asked it'), startMs: optional(ARG.ms('Where it starts. 0 if not given')),
    durationMs: optional(ARG.ms('How long it stays. By its length if not given', MIN_ITEM_MS)), posY: optional(ARG.number(0, 1, 'Its center, 0 top to 1 bottom. 0.3 if not given'))
  },
  run(p, { text, from, startMs = 0, durationMs, posY = 0.3 }) {
    if (!text.trim()) fail('badArgument', '"text" must not be empty', 'השאלה לא יכולה להיות ריקה', 'text');
    noHandles(text);
    const layer = {
      id: uid(), text: '', startMs, durationMs: durationMs || Math.max(2500, Math.min(6000, 1200 + wordsIn(text).length * 350)), posX: 0.5, posY, sizeSp: text.length > 90 ? 18 : 23,
      color: '#131316', bgColor: '#FFFFFF', font: 'sans', animIn: 'pop', animOut: 'fade', card: from, ...(p.brand ? { accent: p.brand.main, font: p.brand.font } : {})
    };
    layer.text = breakLines(p, layer, text.trim());
    p.textLayers.push(layer);
    return { say: [`Question card: ${quoted(text.trim())}`, `כרטיס שאלה: ${quoted(text.trim())}`], result: { textId: layer.id }, select: ['text', layer.id] };
  }
});

defineOperation('setPost', {
  about: 'Keeps what goes with the video when it is published: a title, the text of the post, and the cover: the moment it shows, its design, and where the title is. Nothing is published by this.',
  args: { title: optional(ARG.text(100, 'The title, also on the cover', 0)), text: optional(ARG.text(5000, 'The text of the post', 0)), coverAtMs: optional(ARG.ms('The moment of the video that the cover shows')),
    coverDesign: optional(ARG.choice(COVER_DESIGNS, 'shade is the title over a dark shade, box in a box of the main color, band on a strip of it, side on a panel beside the picture, frame in a frame on a darker picture')),
    coverY: optional(ARG.number(0, 1, 'The middle of the title, 0 top to 1 bottom')), coverSize: optional(ARG.number(0.5, 1.6, 'The size of the title, 1 is usual')),
    coverMain: optional(ARG.color('The main color of the cover. That of the brand if not given')), coverInk: optional(ARG.color('The color of the title'))
  },
  run(p, fields) {
    if (!Object.keys(fields).length) fail('nothingToChange', 'say what to change', 'צריך לומר מה לשנות');
    ['coverMain', 'coverInk'].forEach((key) => { if (key in fields && !/^#[0-9a-f]{6}$/i.test(fields[key])) fail('badArgument', `"${key}" must be like #RRGGBB`, `"${key}" חייב להיות בצורה #RRGGBB`, key); });
    p.post = cleanPost({ ...p.post, ...fields });
    const words = [['title', 'title', 'כותרת'], ['text', 'text', 'טקסט'], ['cover', 'cover', 'תמונת שער']].filter(([key]) => Object.keys(fields).some(x => x.startsWith(key)));
    return { say: [`For the post: ${words.map(w => w[1]).join(', ')}`, `לפוסט: ${words.map(w => w[2]).join(', ')}`] };
  }
});

/********************************************************************
 * NOTES ON THE PICTURE (see notes.js)
 ********************************************************************/
function noteOf(p, { noteId }) {
  return notesOf(p).find(n => n.id === noteId) || fail('noNote', `there is no note with the id "${noteId}"`, 'אין הערה כזאת', 'noteId');
}
const NOTE_WORDS = ARG.text(2000, 'What should be different there', 0);
const NOTE_VOICE = optional(ARG.id('The recording of a spoken note, in the store of this device'));

defineOperation('addNote', {
  about: 'Leaves a note at a moment of the video, with a mark on the picture if it is about one place. It is for whoever edits, and never in the exported video.',
  args: {
    atMs: ARG.ms('The moment of the video'), text: NOTE_WORDS, voiceKey: NOTE_VOICE,
    mark: optional(ARG.object({
      shape: ARG.choice(['box', 'arrow', 'pen'], 'How it is marked'),
      points: ARG.list({ type: 'array', items: ARG.number(0, 1, 'Across, then down, in parts of the picture'), minItems: 2, maxItems: 2, description: 'A point' }, NOTE_POINTS_MAX, 'Two corners of a box, the two ends of an arrow, or a line', 2)
    }, 'The mark on the picture'))
  },
  byPerson: true,
  run(p, { atMs, ...fields }) {
    if (notesOf(p).length >= NOTES_MAX) fail('tooMany', `there can be ${NOTES_MAX} notes`, `אפשר עד ${NOTES_MAX} הערות`);
    if (!fields.text && !fields.voiceKey) fail('badArgument', 'a note needs words', 'הערה צריכה מילים', 'text');
    const on = noteAnchor(p, atMs);
    const note = { id: uid(), atMs, text: fields.text, state: 'draft', ...(on ? { on } : {}), ...(fields.mark ? { mark: fields.mark } : {}), ...(fields.voiceKey ? { voiceKey: fields.voiceKey } : {}) };
    p.notes = notesOf(p).concat(note);
    return { say: [`Note at ${moment(atMs)}`, `הערה ב־${moment(atMs)}`], result: { noteId: note.id } };
  }
});

defineOperation('updateNote', {
  about: 'Changes the words of a note. It waits to be sent again.',
  args: { noteId: ARG.id('The note'), text: NOTE_WORDS, voiceKey: NOTE_VOICE },
  byPerson: true,
  run(p, { noteId, ...fields }) {
    const note = noteOf(p, { noteId });
    if (!fields.text && !fields.voiceKey && !note.voiceKey) fail('badArgument', 'a note needs words', 'הערה צריכה מילים', 'text');
    Object.assign(note, fields, { state: 'draft' });
    delete note.reply;
    return { say: [`Changed the note at ${moment(noteTime(p, note).atMs)}`, `שינוי ההערה ב־${moment(noteTime(p, note).atMs)}`] };
  }
});

defineOperation('removeNote', {
  about: 'Removes a note.',
  args: { noteId: ARG.id('The note') },
  byPerson: true,
  run(p, args) {
    const note = noteOf(p, args);
    p.notes = notesOf(p).filter(n => n !== note);
    return { say: [`Removed the note at ${moment(noteTime(p, note).atMs)}`, `הסרת ההערה ב־${moment(noteTime(p, note).atMs)}`] };
  }
});

defineOperation('sendNotes', {
  about: 'Sends the notes that wait to the agent, all together.',
  byPerson: true,
  run(p) {
    const waiting = notesOf(p).filter(n => n.state === 'draft');
    if (!waiting.length) fail('noNotes', 'no note waits to be sent', 'אין הערות שמחכות לשליחה');
    waiting.forEach((n) => { n.state = 'sent'; });
    return { say: [`Sent ${countOf(waiting.length, 'note', 'notes', 'הערה אחת', 'הערות')[0]}`, `שליחת ${countOf(waiting.length, 'note', 'notes', 'הערה אחת', 'הערות')[1]}`], result: { sent: waiting.length } };
  }
});

defineOperation('answerNote', {
  about: 'Says what was done about a note, or why it can\'t be done, in the language of the note. Call it once for each note, after its edits.',
  args: { noteId: ARG.id('The note'), reply: ARG.text(1000, 'What you did, in a sentence') },
  run(p, { noteId, reply }) {
    const note = noteOf(p, { noteId });
    Object.assign(note, { state: 'done', reply });
    return { say: [`Answered the note at ${moment(noteTime(p, note).atMs)}`, `תשובה להערה ב־${moment(noteTime(p, note).atMs)}`] };
  }
});

/********************************************************************
 * THE PROJECT
 ********************************************************************/
defineOperation('setFormat', {
  about: 'Changes the shape of the picture: 9:16 for Reels, TikTok and Shorts, 16:9 for YouTube, 1:1 or 4:5 for a feed. Titles and captions that are too wide for it get more lines.',
  args: {
    format: ARG.choice(FORMATS.map(([w, h]) => ratioString(w, h)), 'Width to height'),
    fit: optional({ ...CLIP_FIELDS.fit, description: `How every clip of the main track fits in it from now on. ${CLIP_FIELDS.fit.description}` })
  },
  run(p, { format, fit }) {
    if (fit) mainClips(p).filter(c => c.type === 'image' || c.type === 'video').forEach((c) => { c.fit = fit; });
    [p.outW, p.outH] = FORMATS.find(([w, h]) => ratioString(w, h) === format);
    refitTexts(p);
    return { say: [`Format: \u2066${format}\u2069`, `פורמט: \u2066${format}\u2069`] };
  }
});

defineOperation('clearOfButtons', {
  about: 'Moves titles and captions of an upright video out from under the buttons and the text that an app lays over it, in narrower lines where it is needed. What is about covered is measured from the apps, which change.',
  args: { places: optional(ARG.list(ARG.choice(Object.keys(SAFE_AREAS), 'The app'), 4, 'The apps it is for. All of them if not given', 1)) },
  run(p, { places }) {
    const area = safeAreaFor(p, places);
    if (!area) fail('notUpright', 'only an upright video, 9:16, has buttons over it', 'רק על סרטון לאורך, 9:16, יש כפתורים');
    const moved = clearOfButtons(p, area);
    return { say: [`Kept ${moved} texts clear of the buttons`, `הרחקת ${moved} טקסטים מהכפתורים`], result: { moved } };
  }
});

defineOperation('renameProject', {
  about: 'Gives the project another name.',
  args: { name: ARG.text(120, 'The name') },
  run(p, { name }) {
    if (!name.trim()) fail('badArgument', '"name" must not be empty', 'השם לא יכול להיות ריק', 'name');
    p.name = name.trim();
    return { say: [`Renamed the project to ${quoted(p.name)}`, `שם חדש לפרויקט: ${quoted(p.name)}`] };
  }
});

defineOperation('removeAsset', {
  about: 'Removes an imported file from the project, with every clip and sound that uses it.',
  args: { mediaKey: ARG.id('The key of the file, from the assets of the project') },
  run(p, { mediaKey }, call) {
    const asset = assetsOf(p).find(a => a.mediaKey === mediaKey);
    if (!asset) fail('unknownAsset', 'the project does not use a file with this key', 'הפרויקט לא משתמש בקובץ עם המפתח הזה', 'mediaKey');
    (asset.behind || []).forEach(clipId => call('setBackground', { clipId, back: 'keep' }));
    if (asset.usedBy.length) call('deleteItems', { itemIds: asset.usedBy.filter(itemId => findItem(p, itemId)) });
    if (p.takes) p.takes = p.takes.filter(x => x.mediaKey !== mediaKey);
    delete (p.transcripts || {})[mediaKey];
    delete (p.voices || {})[mediaKey];
    delete (p.credits || {})[mediaKey];
    return { say: [`Removed the file ${quoted(asset.name)}`, `הסרת הקובץ ${quoted(asset.name)}`], result: { deleted: asset.usedBy.length } };
  }
});

/********************************************************************
 * SEVERAL THINGS AT ONCE
 ********************************************************************/
const BRAND_ID = optional(ARG.id('The brand kit, from the tool brands. The one in use if not given'));

/** The brand kit that is meant, as it is now. */
function brandKit({ brandId }) {
  return (brandId ? state.brands.find(x => x.id === brandId) : state.brand) || fail('unknownBrand', `there is no brand kit with the id "${brandId}"`, 'אין ערכת מיתוג כזאת', 'brandId');
}

const logoOf = (kit) => (kit.logoKey && kit.logoShape && !missingMedia.has(kit.logoKey) ? kit.logoKey : '');

/** The slide that ends a video: the name, a sentence, and how to get in touch. Returns when it starts. */
function addEndSlide(p, call, kit) {
  const fields = { type: 'color', color: kit.back, name: (kit.name || 'Brand').slice(0, 200), durationMs: CARD_MS, transitionIn: 'none' };
  const { startMs: from, clipId } = call('addClip', fields);
  p.clips.find(c => c.id === clipId).part = 'brandEnd';
  const light = readable(kit.text, kit.back);
  const main = readable(kit.main, kit.back);
  const lines = [
    [kit.name, 32, light, 'fade'], [kit.ending, 24, light, 'fade'], [kit.phone, 28, main, 'slide-up'], [kit.website, 22, light, 'fade'], [kit.social, 22, light, 'fade']
  ].filter(x => x[0]);
  const logo = logoOf(kit);
  const room = lines.length > 3 ? 0.44 / (lines.length - 1) : 0.13;
  lines.forEach(([text, sizeSp, color, animIn], i) => {
    const afterMs = Math.min(i, 4) * 200;
    const layer = { text, sizeSp, color, animIn, font: kit.font, posY: [0.42, 0.56, 0.68][lines.length > 3 ? 9 : i] ?? Math.round((0.42 + i * room) * 1000) / 1000 };
    if (!linesFit(p, layer, text)) layer.text = breakLines(p, layer, text);
    const { textId } = call('addText', { ...layer, startMs: from + afterMs, durationMs: CARD_MS - afterMs });
    Object.assign(p.textLayers.find(tl => tl.id === textId), { part: 'brandEnd', afterMs });
  });
  if (logo) p.clips.push(Object.assign(logoClip(p, logo, kit.logoShape, from, 0.4, 0.36), { part: 'brandEnd', afterMs: 0 }));
  return from;
}

defineOperation('addBrandCards', {
  about: 'Adds the name, the phone and the logo of a brand kit over the beginning, and its end slide at the end.',
  args: { brandId: BRAND_ID },
  run(p, args, call) {
    const kit = brandKit(args);
    const over = { fx: 'shadow', font: kit.font }; // to be read over any picture
    if (kit.name) call('addText', { text: kit.name, startMs: 0, durationMs: CARD_MS, posY: 0.48, sizeSp: 34, color: kit.text, animIn: 'zoom', ...over });
    if (kit.phone) call('addText', { text: kit.phone, startMs: 300, durationMs: CARD_MS - 300, posY: 0.62, sizeSp: 22, color: kit.main, animIn: 'fade', ...over });
    removeBrandParts(p, ['brandEnd']);
    const from = addEndSlide(p, call, kit);
    if (logoOf(kit)) p.clips.splice(-1, 0, logoClip(p, kit.logoKey, kit.logoShape, 0, 0.35, 0.42));
    return { say: ['Added a branded opening and ending', 'הוספת פתיח וסיום ממותגים'], result: { endCardStartMs: from } };
  }
});

function removeBrandParts(p, parts) {
  const out = (x) => parts.includes(x.part);
  p.textLayers = p.textLayers.filter(x => !out(x));
  p.clips = p.clips.filter(x => !out(x));
  relayoutMainClips(p);
}

defineOperation('applyBrand', {
  about: 'Gives the video a brand kit: its colors and letters to the titles and the captions, its logo in its corner for the whole video, the name and the role of the speaker near the beginning, and its end slide. What a kit put there before is replaced, and titles and captions that are added later follow it. Each part can be left out.',
  args: {
    brandId: BRAND_ID, titles: optional(ARG.flag('Restyle the titles. True if not given')), captions: optional(ARG.flag('Restyle the captions. True if not given')),
    logo: optional(ARG.flag('The logo in its corner. True if not given')), speaker: optional(ARG.flag('The name and the role of the speaker. True if not given')),
    ending: optional(ARG.flag('The end slide. True if not given'))
  },
  run(p, { brandId, titles = true, captions = true, logo = true, speaker = true, ending = true }, call) {
    const kit = brandKit({ brandId });
    p.brand = cleanProjectBrand(kit);
    removeBrandParts(p, [...(logo ? ['brandLogo'] : []), ...(speaker ? ['brandName'] : []), ...(ending ? ['brandEnd'] : [])]);
    keepSomeClip(p);
    if (titles) p.textLayers.filter(tl => tl.text && !tl.caption && !isBrandPart(tl)).forEach((tl) => { Object.assign(tl, tl.card ? { accent: kit.main, font: kit.font } : inBrand(p.brand, tl)); });
    if (captions) {
      const look = brandCaptionLook(kit);
      p.captionLook = { ...p.captionLook, ...look };
      if (mainCaptions(p).length) call('setCaptionStyle', look);
    }
    if (ending && (kit.name || kit.ending || kit.phone || kit.website || kit.social || logoOf(kit))) addEndSlide(p, call, kit);
    if (speaker && (kit.speaker || kit.role)) addSpeakerName(p, call, kit);
    if (logo && logoOf(kit) && kit.logoCorner !== 'none') p.clips.push(cornerLogo(p, kit));
    keepBrandTogether(p);
    return { say: [`Gave it the brand ${quoted(kit.name || 'Brand')}`, `מיתוג לפי ${quoted(kit.name || 'הערכה')}`] };
  }
});

defineOperation('useTemplate', {
  about: 'Gives the video a ready template: the shape of the picture, how the clips fit in it, a title in its place, the place and the style of the captions, and the brand kit. Captions and clips that are added later follow it. Another template takes the place of this one.',
  args: {
    template: ARG.choice(Object.keys(TEMPLATES), 'What the video is for. podcast is a square clip of a talk, feed a 4:5 post'),
    title: optional(ARG.text(100, 'The title. Without it, the one that an earlier template put stays')),
    brandId: BRAND_ID, brand: optional(ARG.flag('Whether to apply the brand kit too. True if not given and somebody filled it in'))
  },
  run(p, { template, title, brandId, brand }, call) {
    const { format, fit, captions, title: look, titleMs } = TEMPLATES[template];
    const kit = brandKit({ brandId });
    const old = p.textLayers.find(tl => tl.part === 'title');
    call('setFormat', { format, fit });
    p.template = template;
    const { look: style, ...place } = captions;
    const words = captionLookArgs({ captionLook: {} }, style);
    p.captionLook = { ...words, font: 'sans', ...place };
    if (mainCaptions(p).length) call('setCaptionStyle', { ...p.captionLook, posX: 0.5 });
    const text = (title || (old ? old.text.replace(/\n/g, ' ') : '')).trim();
    p.textLayers = p.textLayers.filter(tl => tl.part !== 'title');
    if (text) {
      const long = mainEndMs(p);
      const { textId } = call('addText', { ...fitTitle(p, look, text), startMs: 0, durationMs: Math.max(MIN_PART_MS, titleMs ? Math.min(titleMs, long || titleMs) : long || 3000) });
      const layer = Object.assign(p.textLayers.find(tl => tl.id === textId), { part: 'title' });
      if (!titleMs) layer.whole = true;
    }
    if (brand === undefined ? brandId || isBrandSet(kit) : brand) call('applyBrand', { brandId: kit.id });
    else if (p.brand) { // the one before is not wanted here
      removeBrandParts(p, ['brandLogo', 'brandName', 'brandEnd']);
      keepSomeClip(p);
      delete p.brand;
    }
    const fitted = p.textLayers.find(tl => tl.part === 'title'); // the letters of a brand may be wider
    if (fitted) Object.assign(fitted, fitTitle(p, { font: fitted.font, sizeSp: look.sizeSp, stroke: fitted.stroke, bgColor: fitted.bgColor }, text));
    const [en, he] = { youtube: ['YouTube', 'יוטיוב'], reel: ['Reel', 'רילס'], short: ['Short', 'שורטס'], tiktok: ['TikTok', 'טיקטוק'], podcast: ['podcast clip', 'קטע מפודקאסט'], tutorial: ['tutorial', 'מדריך'], feed: ['feed post', 'פוסט לפיד'] }[template];
    return { say: [`Template: ${en}`, `תבנית: ${he}`] };
  }
});

/** The name of who speaks in a box, and what they do under it. */
function addSpeakerName(p, call, kit) {
  const { h: H } = previewSize(p);
  const ctx = document.getElementById('previewCanvas').getContext('2d');
  const opening = p.textLayers.find(tl => tl.part === 'title' && !tl.whole); // one after the other
  const startMs = Math.min(opening ? opening.durationMs + 200 : 600, Math.max(0, mainEndMs(p) - 2500));
  const caption = p.captionLook && p.captionLook.posY !== undefined ? measureTextLayer(ctx, { ...captionLayer(0, 1000, ''), ...p.captionLook, text: 'א\nא' }, H).h / H / 2 : 0;
  let posY = caption ? Math.min(0.68, p.captionLook.posY - caption - (kit.speaker && kit.role ? 0.11 : 0.05) * (H > 400 ? 1 : 1.7)) : 0.68; // above the captions
  [[kit.speaker, 25, { bgColor: kit.main, color: inkOn(kit.main) }], [kit.role, 18, { bgColor: kit.back, color: readable(kit.text, kit.back) }]].forEach(([text, sizeSp, look], i) => {
    if (!text) return;
    const layer = { text, sizeSp, font: kit.font, ...look };
    const half = measureTextLayer(ctx, layer, H).h / H / 2;
    if (i && kit.speaker) posY += half;
    const { textId } = call('addText', { ...layer, startMs: startMs + i * 150, durationMs: 4000 - i * 150, posY: Math.round(posY * 1000) / 1000, animIn: 'slide-up', animOut: 'fade' });
    p.textLayers.find(tl => tl.id === textId).part = 'brandName';
    posY += half + 0.008;
  });
}

defineOperation('addBeforeAfter', {
  about: 'Adds two photos one after the other, each with its label.',
  args: {
    beforeKey: ARG.id('The key of the first photo'), afterKey: ARG.id('The key of the second photo'),
    beforeLabel: optional(ARG.text(60, 'Label of the first')), afterLabel: optional(ARG.text(60, 'Label of the second'))
  },
  run(p, { beforeKey, afterKey, beforeLabel = t('beforeLabel'), afterLabel = t('afterLabel') }, call) {
    knownAsset(p, beforeKey, 'image', 'beforeKey');
    knownAsset(p, afterKey, 'image', 'afterKey');
    const clips = [
      { type: 'image', mediaKey: beforeKey, name: t('beforeName'), durationMs: CARD_MS, transitionIn: 'none' },
      { type: 'image', mediaKey: afterKey, name: t('afterName'), durationMs: CARD_MS, transitionIn: 'fade' }
    ].map(clip => call('addClip', clip));
    clips.forEach(({ startMs }, i) => call('addText', {
      text: i ? afterLabel : beforeLabel, startMs, durationMs: CARD_MS, posY: 0.12, sizeSp: 30, color: i ? (p.brand || BRAND_COLORS).main : '#FFFFFF', bgColor: '#000000CC'
    }));
    return { say: ['Added a before and after pair', 'הוספת זוג לפני ואחרי'], result: { clipIds: clips.map(c => c.clipId) }, select: ['clip', clips[0].clipId] };
  }
});

defineOperation('magicEdit', {
  about: 'Makes a first cut from the photos and videos of the project: parts of each recording, cut on the beat of a track, with movement, transitions, a look, music and a title. It replaces the order and the looks of the clips that are there.',
  args: {
    style: ARG.choice(MAGIC_STYLES.map(s => s.id), 'The style'),
    targetMs: optional(ARG.ms('The length to aim for. Without it, or with 0, it follows from the clips')),
    title: optional(ARG.flag('Opens with the name of the project, if there is no text yet. True if not given')),
    sfx: optional(ARG.flag('Sounds on the cuts. True if not given')),
    take: optional(ARG.whole(0, 1000, 'Another number gives another cut')),
    music: optional(ARG.flag('Puts the track of the style under it, if there is no music yet. True if not given')),
    sfxOnce: optional(ARG.flag('Uses a sound effect once only. False if not given'))
  },
  run(p, { style, targetMs = 0, title = true, sfx = true, take = 0, music = true, sfxOnce = false }) {
    if (!p.clips.some(c => !c.magic)) fail('noClips', 'the project has no clips', 'אין קליפים בפרויקט');
    const count = magicEdit(p, MAGIC_STYLES.find(s => s.id === style), { targetMs, title, sfx, seed: take, music, sfxOnce });
    const [en, he] = inBoth('magic_' + style);
    return {
      say: [`Magic Edit, ${en}: ${count} clips`, `עריכת קסם, ${he}: ${count} קליפים`],
      result: { clips: count, durationMs: videoDurationMs(p) }, select: ['clip', p.clips[0].id], seekMs: 0
    };
  }
});
