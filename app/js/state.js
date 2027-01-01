/********************************************************************
 * 2. APPLICATION STATE & DEFAULT STUDIO PROJECTS
 ********************************************************************/
const state = {
  lang: 'he',
  theme: 'dark',
  view: 'editor',
  activeShelf: 'media', // 'media' | 'text' | 'stickers' | 'audio' | 'filters' | 'brand'
  searchQuery: '',
  projects: [],
  activeProjectId: null,
  selectedType: null, // 'clip' | 'text' | 'shape' | 'audio'
  selectedId: null,
  activeClipTab: 'filter', // 'trim' | 'transform' | 'filter' | 'adjust' | 'transition' | 'speed' | 'effects'
  playing: false,
  skip: null, // [{ fromMs, toMs }]: what playing jumps over, to hear a cut before it is made
  playUntilMs: null, // where playing stops by itself, when a part was asked for
  loopPlayback: true,
  showSafeGrid: false,
  splitCompareMode: false,
  splitCompareRatio: 0.5,
  snapGuideX: false,
  snapGuideY: false,
  timeMs: 1200,
  hoverTimelineMs: -1,
  lastFrameTs: 0,
  pxPerSec: 64,
  snapEnabled: true,
  activeSnapMs: -1,
  trackMuted: { video: false, text: false, shape: false, audio: false },
  undoStack: [], // { json: the project before a change, change: its id in the change log, work: what was done, to do it again }
  redoStack: [],
  brands: [], // the brand kits, and
  brand: null // the one in use: see brand-kits.js
};

let idMaker = null; // set while an operation runs: see withIds()

function uid() {
  return idMaker ? idMaker() : 'id_' + Math.random().toString(36).slice(2, 10);
}

function createDefaultProjects() {
  const p1 = {
    id: 'proj_reel_demo',
    name: t('demoReel'),
    createdAt: Date.now() - 3600000,
    outW: 1080,
    outH: 1920,
    fps: 30,
    clips: [
      {
        id: 'c1', type: 'scene', scenePreset: 'neonCity', name: 'Cyber Neon Intro',
        startMs: 0, durationMs: 3600, srcStartMs: 0, speed: 1.0, volume: 1.0, muted: false,
        scale: 1.0, rotation: 0, posX: 0, posY: 0, flipH: false, flipV: false,
        brightness: 0.04, contrast: 1.12, saturation: 1.28, warmth: 0, opacity: 1.0,
        filter: 'vivid', transitionIn: 'none', transitionMs: 600,
        reversed: false, freezeFrame: false, chromaKey: false, pip: false, splitMode: 'none', pipCorner: 0
      },
      {
        id: 'c2', type: 'scene', scenePreset: 'sunsetWaves', name: 'Sunset Horizon',
        startMs: 3600, durationMs: 4000, srcStartMs: 0, speed: 1.0, volume: 1.0, muted: false,
        scale: 1.0, rotation: 0, posX: 0, posY: 0, flipH: false, flipV: false,
        brightness: 0.05, contrast: 1.1, saturation: 1.15, warmth: 0.14, opacity: 1.0,
        filter: 'warm', transitionIn: 'zoom', transitionMs: 700,
        reversed: false, freezeFrame: false, chromaKey: false, pip: false, splitMode: 'none', pipCorner: 0
      },
      {
        id: 'c3', type: 'scene', scenePreset: 'aurora', name: 'Aurora Finale',
        startMs: 7600, durationMs: 3400, srcStartMs: 0, speed: 1.0, volume: 1.0, muted: false,
        scale: 1.0, rotation: 0, posX: 0, posY: 0, flipH: false, flipV: false,
        brightness: 0, contrast: 1.08, saturation: 1.1, warmth: 0, opacity: 1.0,
        filter: 'none', transitionIn: 'slide', transitionMs: 650,
        reversed: false, freezeFrame: false, chromaKey: false, pip: false, splitMode: 'none', pipCorner: 0
      }
    ],
    textLayers: [
      {
        id: 't1', text: 'NOVACUT PRO v96', startMs: 200, durationMs: 3300,
        posX: 0.5, posY: 0.24, sizeSp: 38, color: '#FFFFFF', bgColor: '#6366F1',
        font: 'sans', animIn: 'pop', animOut: 'fade'
      },
      {
        id: 't2', text: t('demoText'), startMs: 3800, durationMs: 3600,
        posX: 0.5, posY: 0.78, sizeSp: 32, color: '#FFD60A', bgColor: '#0F172A',
        font: 'sans', animIn: 'slide-up', animOut: 'fade'
      }
    ],
    shapes: [
      {
        id: 's1', shape: 'circle', startMs: 600, durationMs: 3200,
        posX: 0.5, posY: 0.52, size: 0.28, rotation: 0, color: '#FF6B35', strokeWidth: 5, filled: false
      }
    ],
    audioTracks: [
      {
        id: 'a1', type: 'music', genre: 'synthwave', name: 'Synthwave',
        startMs: 0, durationMs: 11000, srcOffsetMs: 0, volume: 0.85, muted: false, fadeInMs: 500, fadeOutMs: 800
      },
      {
        id: 'a2', type: 'sfx', sfx: 'whoosh', name: 'Whoosh',
        startMs: 3300, durationMs: 700, srcOffsetMs: 0, volume: 1.0, muted: false, fadeInMs: 0, fadeOutMs: 0
      }
    ],
    markers: [3600, 7600]
  };

  const p2 = {
    id: 'proj_yt_demo',
    name: t('demoVideo'),
    createdAt: Date.now() - 86400000,
    outW: 1920,
    outH: 1080,
    fps: 30,
    clips: [
      {
        id: 'c201', type: 'scene', scenePreset: 'cyberGrid', name: 'Matrix Grid Intro',
        startMs: 0, durationMs: 4500, srcStartMs: 0, speed: 1.0, volume: 1.0, muted: false,
        scale: 1.0, rotation: 0, posX: 0, posY: 0, flipH: false, flipV: false,
        brightness: 0, contrast: 1.05, saturation: 1.15, warmth: 0, opacity: 1.0,
        filter: 'none', transitionIn: 'none', transitionMs: 600,
        reversed: false, freezeFrame: false, chromaKey: false, pip: false, splitMode: 'none', pipCorner: 0
      },
      {
        id: 'c202', type: 'scene', scenePreset: 'goldAbstract', name: 'Luxury Gold Showcase',
        startMs: 4500, durationMs: 4500, srcStartMs: 0, speed: 1.0, volume: 1.0, muted: false,
        scale: 1.0, rotation: 0, posX: 0, posY: 0, flipH: false, flipV: false,
        brightness: 0, contrast: 1.1, saturation: 1.0, warmth: 0.1, opacity: 1.0,
        filter: 'vignette', transitionIn: 'fade', transitionMs: 700,
        reversed: false, freezeFrame: false, chromaKey: false, pip: false, splitMode: 'none', pipCorner: 0
      }
    ],
    textLayers: [
      {
        id: 't201', text: '4K CINEMATIC NLE', startMs: 400, durationMs: 4000,
        posX: 0.5, posY: 0.5, sizeSp: 42, color: '#FFFFFF', bgColor: '#000000',
        font: 'sans', animIn: 'zoom', animOut: 'fade'
      }
    ],
    shapes: [],
    audioTracks: [
      {
        id: 'a201', type: 'music', genre: 'piano', name: 'Piano Moments',
        startMs: 0, durationMs: 9000, srcOffsetMs: 0, volume: 0.8, muted: false, fadeInMs: 400, fadeOutMs: 600
      }
    ],
    markers: [4500]
  };

  return [p1, p2];
}

function loadState() {
  readBrands();
  try {
    const savedLang = localStorage.getItem('novacut_lang');
    // First visit: the browser's language, when it is one of ours.
    const wanted = [savedLang, ...(navigator.languages || [])].map(l => String(l || '').toLowerCase().split('-')[0].replace('iw', 'he'));
    state.lang = wanted.find(l => I18N[l]) || 'en';
    const savedTheme = localStorage.getItem('novacut_theme');
    if (savedTheme === 'light' || savedTheme === 'dark') state.theme = savedTheme;
    const savedProjs = localStorage.getItem('novacut_projects_v96');
    if (savedProjs) {
      const parsed = JSON.parse(savedProjs);
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(p => p && typeof p === 'object' && typeof p.id === 'string').map(normalizeProject);
        if (valid.length > 0) state.projects = valid;
        state.loadedCleanly = valid.length === parsed.length && valid.length > 0;
      }
    }
  } catch (e) {
    console.warn('NovaCut: could not read saved data', e);
  }
  if (!state.projects || state.projects.length === 0) {
    state.projects = createDefaultProjects();
  }
  state.activeProjectId = state.projects[0].id;
}

const NUMBER_FIELDS = ['srcStartMs', 'sourceDurationMs', 'speed', 'volume', 'scale', 'rotation', 'posX', 'posY', 'brightness', 'contrast',
  'saturation', 'warmth', 'opacity', 'transitionMs', 'pipCorner', 'sizeSp', 'size', 'strokeWidth', 'hue', 'blur', 'vignette', 'grain', 'stroke',
  'fadeInMs', 'fadeOutMs', 'sayPace', 'homeY', 'source', 'afterMs', 'backBlur'];
const TEXT_FIELDS = ['name', 'type', 'text', 'filter', 'shape', 'mood', 'src', 'scenePreset', 'transitionIn', 'animIn', 'animOut', 'splitMode', 'color',
  'bgColor', 'strokeColor', 'imgKey', 'mediaKey', 'fit', 'font', 'fx', 'keyEase', 'genre', 'sfx', 'lang', 'under', 'blend', 'part', 'back', 'backKey', 'backColor', 'take', 'sayVoice'];
const COLOR_FIELDS = ['color', 'bgColor', 'strokeColor', 'accent', 'backColor'];

/**
 * Makes saved or imported data safe to use. A project file can come from anyone, and its values end
 * up in the page, so everything gets the type the editor expects.
 */
function normalizeProject(raw) {
  const number = (v, fallback, min) => (typeof v === 'number' && isFinite(v) ? Math.max(min, v) : fallback);
  const id = (v) => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : uid());
  const items = (list) => (Array.isArray(list) ? list : []).filter(x => x && typeof x === 'object' && !Array.isArray(x)).map((x) => {
    // Times are whole milliseconds. Earlier versions could save parts of one; the start and the end are rounded, so clips still touch.
    const from = number(x.startMs, 0, 0);
    const startMs = Math.round(from);
    const item = Object.assign({}, x, { id: id(x.id), startMs, durationMs: Math.max(100, Math.round(from + number(x.durationMs, 4000, 100)) - startMs) });
    NUMBER_FIELDS.forEach((k) => { if (k in item && !(typeof item[k] === 'number' && isFinite(item[k]))) delete item[k]; });
    ['srcStartMs', 'sourceDurationMs', 'transitionMs', 'fadeInMs', 'fadeOutMs'].forEach((k) => { if (k in item) item[k] = Math.round(item[k]); });
    TEXT_FIELDS.forEach((k) => { if (k in item && typeof item[k] !== 'string') delete item[k]; });
    if ('imgData' in item && !/^data:image\/[\w+.-]+;base64,/.test(item.imgData)) delete item.imgData;
    if (!(item.speed > 0)) delete item.speed;
    if ('whole' in item && item.whole !== true) delete item.whole;
    if ('behind' in item && item.behind !== true) delete item.behind;
    COLOR_FIELDS.forEach((k) => { if (k in item && !/^(#[0-9a-f]{3,8}|transparent)$/i.test(item[k])) delete item[k]; });
    if ('keyframes' in item) {
      item.keyframes = cleanKeyframes(item.keyframes);
      if (!item.keyframes) delete item.keyframes;
    }
    if ('words' in item) { // when each word of a caption is said
      const words = Array.isArray(item.words) ? item.words.filter(w => Array.isArray(w) && w.length === 2 && w.every(ms => typeof ms === 'number' && isFinite(ms) && ms >= 0)).map(w => w.map(Math.round)) : [];
      if (words.length && words.length === item.words.length) item.words = words;
      else delete item.words;
    }
    return item;
  });
  const p = raw || {};
  const captionLook = cleanCaptionLook(p.captionLook);
  const texts = items(p.textLayers);
  const mains = new Set(texts.filter(tl => tl.caption && !tl.under).map(tl => tl.id));
  texts.forEach((tl) => { if ('under' in tl && !mains.has(tl.under)) delete tl.under; }); // a translation of nothing is a caption
  return Object.assign({}, p, {
    id: id(p.id),
    name: String(p.name || 'Project').slice(0, 120),
    clips: items(p.clips), textLayers: texts, audioTracks: items(p.audioTracks),
    shapes: items(p.shapes).map(s => Object.assign({ shape: 'arrow' }, s)),
    transcripts: cleanTranscripts(p.transcripts), voices: cleanVoices(p.voices), credits: cleanCredits(p.credits), notes: cleanNotes(p.notes), ...('takes' in p ? { takes: cleanTakes(p.takes) } : {}), ...('script' in p ? { script: typeof p.script === 'string' ? p.script.slice(0, SCRIPT_MAX) : '' } : {}), ...(p.post ? { post: cleanPost(p.post) } : {}),
    ...(p.brand ? { brand: cleanProjectBrand(p.brand) } : {}), ...(typeof p.template === 'string' && /^[a-z]{1,20}$/.test(p.template) ? {} : { template: undefined }), ...('captionLook' in p ? { captionLook: captionLook || {} } : {}),
    markers: (Array.isArray(p.markers) ? p.markers : []).filter(m => typeof m === 'number' && isFinite(m)).map(Math.round),
    outW: number(p.outW, 1080, 16), outH: number(p.outH, 1920, 16), fps: number(p.fps, 30, 1)
  });
}

function saveProjects() {
  try {
    localStorage.setItem('novacut_projects_v96', JSON.stringify(state.projects));
    return true;
  } catch (e) {
    console.warn('NovaCut: could not save projects', e);
    showToast(t('storageFull'));
    return false;
  }
}

/**
 * Another tab saved: take its projects over. Without this, the next save here would bring back the
 * list this tab started with, and lose everything done in the other one.
 */
function adoptProjects(json) {
  let saved;
  try { saved = JSON.parse(json); } catch (e) { return; }
  if (!Array.isArray(saved) || exportInProgress) return;
  const projects = saved.filter(p => p && typeof p === 'object' && typeof p.id === 'string').map(normalizeProject);
  const open = state.view === 'editor' ? activeProject() : null;
  if (open && !projects.some(p => p.id === open.id)) projects.unshift(open);
  if (!projects.length) return;
  state.projects = projects;
  if (state.view === 'editor') refreshEditorUI();
  else renderHomeProjects();
}

function t(key) {
  const dict = I18N[state.lang] || I18N.he;
  return dict[key] || I18N.en[key] || key;
}

function activeProject() {
  return state.projects.find(p => p.id === state.activeProjectId) || state.projects[0];
}

function projectDurationMs(p) {
  if (!p) return 1000;
  let d = 0;
  (p.clips || []).forEach(c => { d = Math.max(d, c.startMs + c.durationMs); });
  (p.textLayers || []).forEach(tl => { d = Math.max(d, tl.startMs + tl.durationMs); });
  (p.shapes || []).forEach(s => { d = Math.max(d, s.startMs + s.durationMs); });
  (p.audioTracks || []).forEach(a => { d = Math.max(d, a.startMs + (a.durationMs || 4000)); });
  return Math.max(1000, d);
}

function videoDurationMs(p) {
  if (!p) return 1000;
  let d = 0;
  (p.clips || []).forEach(c => { d = Math.max(d, c.startMs + c.durationMs); });
  (p.textLayers || []).forEach(tl => { d = Math.max(d, tl.startMs + tl.durationMs); });
  (p.shapes || []).forEach(s => { d = Math.max(d, s.startMs + s.durationMs); });
  return Math.max(1000, d);
}

function relayoutMainClips(p) {
  if (!p || !p.clips) return;
  let cursor = 0;
  p.clips.forEach(c => {
    if (!c.pip) {
      c.startMs = cursor;
      cursor += c.durationMs;
    }
  });
}
