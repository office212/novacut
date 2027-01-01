/********************************************************************
 * MAGIC EDIT: makes the first cut. Looks at every recording to find its best parts, cuts them to
 * the beat of a track, and adds movement, transitions, a look, sound and a title.
 * What it leaves is a normal project: everything can be changed afterwards, and one Undo removes it.
 ********************************************************************/
const MAGIC_STYLES = [
  { id: 'energetic', icon: 'zap', genre: 'dance', look: 'vivid', pattern: [2, 2, 4, 2, 2, 4, 2, 4], min: 1, sfx: 'whoosh',
    title: { animIn: 'pop', font: 'display', fx: 'shadow' }, transitions: ['zoom', 'push', 'glitch', 'flash', 'slide'],
    motions: ['zoomIn', 'zoomOut'], colors: ['#FF7A1A', '#FF2D78'] },
  { id: 'cinematic', icon: 'clapperboard', genre: 'cinematic', look: 'cinema', pattern: [8, 4, 4, 8, 6], min: 2,
    title: { animIn: 'fade', font: 'serif', fx: 'shadow' }, transitions: ['fade', 'dip', 'fade', 'none'],
    motions: ['zoomIn', 'panLeft', 'zoomOut', 'panRight'], colors: ['#0F766E', '#B45309'] },
  { id: 'calm', icon: 'feather', genre: 'lofi', look: 'fade', pattern: [8, 6, 8, 4], min: 2,
    title: { animIn: 'slide-up', font: 'sans', fx: 'none' }, transitions: ['fade'],
    motions: ['zoomIn', 'panUp', 'zoomOut'], colors: ['#38BDF8', '#818CF8'] },
  { id: 'memories', icon: 'heart', genre: 'piano', look: 'film8mm', pattern: [6, 6, 4, 8], min: 2,
    title: { animIn: 'typewriter', font: 'serif', fx: 'shadow' }, transitions: ['fade', 'iris', 'fade', 'dip'],
    motions: ['zoomOut', 'panRight', 'zoomIn'], colors: ['#F59E0B', '#7C2D12'] },
  { id: 'travel', icon: 'plane', genre: 'sunset', look: 'golden', pattern: [4, 4, 2, 2, 4, 8], min: 2, sfx: 'swipe',
    title: { animIn: 'slide-up', font: 'display', fx: 'shadow' }, transitions: ['slide', 'fade', 'push', 'wipe', 'zoom'],
    motions: ['panRight', 'zoomIn', 'panLeft', 'zoomOut'], colors: ['#F97316', '#0EA5E9'] },
  { id: 'party', icon: 'party-popper', genre: 'house', look: 'neon', pattern: [2, 2, 2, 2, 4, 1, 1, 2], min: 1, sfx: 'whoosh',
    title: { animIn: 'bounce', font: 'display', fx: 'glow' }, transitions: ['flash', 'spin', 'glitch', 'zoom', 'push'],
    motions: ['zoomIn', 'zoomOut'], colors: ['#DB2777', '#7C3AED'] },
  { id: 'urban', icon: 'building-2', genre: 'trap', look: 'cool', pattern: [4, 2, 2, 4, 4, 2, 1, 1], min: 1, sfx: 'impact',
    title: { animIn: 'zoom', font: 'mono', fx: 'shadow' }, transitions: ['glitch', 'none', 'flash', 'push', 'none'],
    motions: ['zoomIn', 'panLeft', 'zoomOut'], colors: ['#334155', '#0F172A'] },
  { id: 'retro', icon: 'radio', genre: 'synthwave', look: 'vhs', pattern: [4, 4, 8, 4, 2, 2], min: 2, sfx: 'glitch',
    title: { animIn: 'typewriter', font: 'mono', fx: 'glow' }, transitions: ['glitch', 'wipe', 'slide', 'fade'],
    motions: ['zoomIn', 'panRight', 'zoomOut'], colors: ['#9333EA', '#F43F5E'] }
];
const MAGIC_LENGTHS = [0, 15, 30, 60]; // seconds; 0 leaves the length to the clips
const MAGIC_MOVING = ['zoom', 'push', 'slide', 'slideUp', 'spin', 'wipe', 'glitch', 'flash'];
const MAGIC_MAX_BEATS = 16;
const magicScores = new Map(); // media key -> what was found in that recording
let lastMagic = null;          // { projectId, style, opts, seed }: for another take of the same style

/** The usual time between two beats of a sound, or null if it has no clear beat. */
function beatInterval(beats) {
  if (!beats || beats.length < 6) return null;
  const gaps = beats.slice(1).map((ms, i) => ms - beats[i]).sort((a, b) => a - b);
  const mid = gaps[Math.floor(gaps.length / 2)];
  return mid >= 250 && mid <= 1500 ? mid : null;
}

/**
 * Looks at a recording at up to 24 moments and says how much there is to see in each:
 * detail (a sharp, well lit picture) and movement (how much changed since the moment before).
 * Returns [{ ms, score }], or null if the file can't be read.
 */
async function analyzeVideo(key, knownMs = 0) {
  const url = await mediaUrl(key);
  if (!url) return null;
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  const waitFor = (job, ms) => Promise.race([job, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);
  try {
    if (!(await waitFor(loadElement(v, 'loadeddata', url), 5000)) || !v.videoWidth) return null;
    const totalMs = isFinite(v.duration) && v.duration > 0 ? v.duration * 1000 : knownMs; // some recordings don't say how long they are
    if (!(totalMs > 0)) return null;
    const count = Math.max(6, Math.min(24, Math.round(totalMs / 1000)));
    const W = 32, H = 18;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const seen = [];
    let before = null;
    for (let i = 0; i < count; i++) {
      const ms = totalMs * (i + 0.5) / count;
      const arrived = await waitFor(new Promise((resolve) => { v.onseeked = () => resolve(true); v.currentTime = ms / 1000; }), 1500);
      if (!arrived) break;
      ctx.drawImage(v, 0, 0, W, H);
      const px = ctx.getImageData(0, 0, W, H).data;
      const luma = new Float32Array(W * H);
      let sum = 0;
      for (let j = 0; j < luma.length; j++) { luma[j] = 0.299 * px[j * 4] + 0.587 * px[j * 4 + 1] + 0.114 * px[j * 4 + 2]; sum += luma[j]; }
      const mean = sum / luma.length;
      let spread = 0, moved = 0;
      for (let j = 0; j < luma.length; j++) { spread += (luma[j] - mean) ** 2; if (before) moved += Math.abs(luma[j] - before[j]); }
      seen.push({ ms, detail: Math.sqrt(spread / luma.length), motion: moved / luma.length, light: mean });
      before = luma;
    }
    if (seen.length < 3) return null;
    const top = (prop) => Math.max(1e-6, ...seen.map(s => s[prop]));
    const maxDetail = top('detail'), maxMotion = top('motion');
    return seen.map((s, i) => ({
      ms: s.ms,
      // The first and last moments are often the camera being picked up and put down.
      score: (0.45 * s.detail / maxDetail + 0.45 * s.motion / maxMotion + (s.light > 40 && s.light < 220 ? 0.1 : 0)) * (i === 0 || i === seen.length - 1 ? 0.8 : 1)
    }));
  } catch (e) {
    return null;
  } finally {
    v.removeAttribute('src');
    v.load();
  }
}

/**
 * Where to take `count` parts of `lenMs` from a recording: the parts with the most to see, without two
 * of them on the same moment, in the order they were filmed. Without scores, they are spread evenly.
 * `take` picks another choice (the next best) for a different cut.
 */
function bestParts(scores, sourceMs, lenMs, count, take = 0) {
  const room = Math.max(0, sourceMs - lenMs);
  if (!room) return Array(count).fill(0);
  if (!scores || !scores.length) {
    return Array.from({ length: count }, (_, j) => Math.round(room * Math.min(1, (j + 1 + (take % 3) * 0.3) / (count + 1))));
  }
  const step = Math.max(100, Math.min(500, lenMs / 4));
  const options = [];
  for (let start = 0; start <= room; start += step) {
    const inside = scores.filter(s => s.ms >= start && s.ms <= start + lenMs);
    const near = scores.reduce((a, b) => (Math.abs(b.ms - (start + lenMs / 2)) < Math.abs(a.ms - (start + lenMs / 2)) ? b : a));
    const list = inside.length ? inside : [near];
    options.push({ start: Math.round(start), score: list.reduce((sum, s) => sum + s.score, 0) / list.length });
  }
  options.sort((a, b) => b.score - a.score || a.start - b.start);
  const chosen = [];
  const apart = (o, gap) => chosen.every(c => Math.abs(c.start - o.start) >= gap);
  let skip = take % 3; // another take starts from the next best place
  for (const gap of [lenMs * 1.25, lenMs, lenMs / 2, 0]) {
    for (const o of options) {
      if (chosen.length >= count) break;
      if (!apart(o, gap) || chosen.includes(o)) continue;
      if (skip > 0 && gap && options.length > count + skip) { skip--; continue; }
      chosen.push(o);
    }
  }
  return chosen.map(c => c.start).sort((a, b) => a - b);
}

/**
 * Rebuilds the project in a style, for the operation of the same name. Returns how many clips are in the cut.
 * opts: { targetMs: the length to aim for (0 = by the clips), title, sfx, seed: which take, scores: Map }
 */
function magicEdit(p, style, opts = {}) {
  const seed = opts.seed || 0;
  const scores = opts.scores || magicScores;
  // What an earlier Magic Edit added goes first, so a second run starts from the same material.
  p.clips = (p.clips || []).filter(c => !c.magic);
  p.audioTracks = (p.audioTracks || []).filter(a => !a.magic);
  p.textLayers = (p.textLayers || []).filter(tl => !tl.magic);

  const main = p.clips.filter(c => !c.pip && (!c.splitMode || c.splitMode === 'none'));
  const own = main.filter(c => c.type === 'image' || c.type === 'video');
  const picked = own.length ? own : main; // the built-in scenes only when there is nothing else
  const overlays = p.clips.filter(c => !main.includes(c));
  const music = p.audioTracks.find(a => a.type === 'file' && !a.muted);
  const beat = (music && beatInterval(beatsOfTrack(music))) || musicBeatMs(style.genre);
  const beatsAt = (i) => style.pattern[(i + seed) % style.pattern.length];
  const roomOf = (c) => (c.type === 'video' ? sourceLengthMs(c) : Infinity);

  // The plan: one part for every clip, and more parts of long recordings when there is time to fill.
  let plan = picked.map((c, i) => ({ c, beats: beatsAt(i) }));
  const usesOf = (c) => plan.filter(x => x.c === c).length;
  const sumBeats = () => plan.reduce((sum, x) => sum + x.beats, 0);
  const wantBeats = opts.targetMs ? Math.max(4, Math.round(opts.targetMs / beat / 4) * 4) : 0;
  const addParts = (enough) => {
    for (let round = 0; round < 3 && !enough(); round++) {
      let added = false;
      picked.filter(c => c.type === 'video').forEach((c) => {
        const uses = usesOf(c);
        if (enough() || uses >= 4 || roomOf(c) < (uses + 1) * 4 * beat * 1.6) return;
        const at = plan.map(x => x.c).lastIndexOf(c);
        plan.splice(at + 1, 0, { c, beats: beatsAt(plan.length), extra: true });
        added = true;
      });
      if (!added) break;
    }
  };
  if (wantBeats) addParts(() => sumBeats() * Math.min(2, MAGIC_MAX_BEATS / 8) >= wantBeats);
  else if (picked.length <= 3) addParts(() => plan.length >= picked.length * 2);

  if (wantBeats) {
    const k = wantBeats / sumBeats();
    plan.forEach((x) => { x.beats = Math.max(style.min, Math.min(MAGIC_MAX_BEATS, Math.round(x.beats * k))); });
  }
  // No part may be longer than its share of the recording it comes from.
  plan.forEach((x) => {
    const share = roomOf(x.c) / usesOf(x.c);
    if (x.beats * beat > share) x.beats = Math.max(0, Math.floor(share / beat));
  });
  if (wantBeats) {
    // Rounding leaves a beat or two: give them to the shortest parts, or take them from the longest.
    for (let guard = 0; guard < 400 && sumBeats() !== wantBeats; guard++) {
      const dir = sumBeats() < wantBeats ? 1 : -1;
      const able = plan.filter(x => x.beats > 0 && (dir > 0
        ? x.beats < MAGIC_MAX_BEATS && (x.beats + 1) * beat <= roomOf(x.c) / usesOf(x.c)
        : x.beats > style.min));
      if (!able.length) break;
      able.sort((a, b) => dir * (a.beats - b.beats))[0].beats += dir;
    }
  }

  // Recordings: where each part starts.
  const starts = new Map();
  picked.filter(c => c.type === 'video').forEach((c) => {
    const parts = plan.filter(x => x.c === c);
    if (roomOf(c) === Infinity) { // nobody knows how long this one is: it starts where it did
      parts.forEach(x => starts.set(x, { from: c.srcStartMs || 0, window: 0 }));
      return;
    }
    const longest = Math.max(...parts.map(x => Math.max(x.beats * beat, MIN_ITEM_MS)));
    const found = bestParts(scores.get(c.mediaKey), roomOf(c), Math.min(longest, roomOf(c)), parts.length, seed);
    parts.forEach((x, j) => starts.set(x, { from: found[j], window: Math.min(longest, roomOf(c)) }));
  });

  let cursor = 0;
  const cut = plan.map((x, i) => {
    const c = x.extra ? Object.assign(JSON.parse(JSON.stringify(x.c)), { id: uid(), magic: true }) : x.c;
    let dur;
    if (x.beats > 0) {
      dur = Math.round(cursor + x.beats * beat) - Math.round(cursor);
      cursor += x.beats * beat;
    } else { // a recording shorter than a beat is used whole
      dur = Math.max(100, Math.floor(roomOf(x.c) / usesOf(x.c)));
      cursor += dur;
    }
    Object.assign(c, { speed: 1, reversed: false, freezeFrame: false, filter: style.look, durationMs: dur, transitionMs: Math.max(150, Math.min(600, Math.round(dur / 3))) });
    if (c.type === 'video') {
      const place = starts.get(x);
      c.srcStartMs = Math.max(0, Math.min(Math.round(place.from + Math.max(0, place.window - dur) / 2), Math.floor(roomOf(c) - dur)));
    }
    c.transitionIn = i === 0 ? 'none' : style.transitions[(i - 1 + seed) % style.transitions.length];
    applyMotionPreset(c, style.motions[(i + seed) % style.motions.length]);
    return c;
  });
  p.clips = cut.concat(overlays);
  relayoutMainClips(p);
  const total = cut.reduce((sum, c) => sum + c.durationMs, 0);
  p.markers = cut.slice(1).map(c => c.startMs);

  if (music) {
    Object.assign(music, { startMs: 0, durationMs: total, fadeInMs: music.fadeInMs || 300, fadeOutMs: 1200, duck: true });
  } else if (opts.music !== false) {
    const track = musicTrack(style.genre);
    p.audioTracks = p.audioTracks.filter(a => a.type !== 'music');
    p.audioTracks.push({
      id: uid(), type: 'music', genre: track.id, name: track.name, magic: true,
      startMs: 0, durationMs: total, volume: 0.85, muted: false, fadeInMs: 200, fadeOutMs: Math.min(1500, Math.round(total / 3)), duck: true
    });
  }
  if (opts.sfx !== false && style.sfx) {
    const def = SFX_LIST.find(s => s.id === style.sfx);
    const lead = style.sfx === 'impact' ? 0 : Math.round(def.ms * 0.4); // a whoosh starts before the cut it leads to
    cut.slice(1).filter(c => MAGIC_MOVING.includes(c.transitionIn)).slice(0, opts.sfxOnce ? 1 : 12).forEach((c) => {
      p.audioTracks.push({ id: uid(), type: 'sfx', sfx: def.id, name: t('sfx_' + def.id), magic: true, startMs: Math.max(0, c.startMs - lead), durationMs: def.ms, volume: 0.5, muted: false });
    });
  }
  if (opts.title !== false && !p.textLayers.length) {
    p.textLayers = [Object.assign({
      id: uid(), text: p.name, magic: true, startMs: 200, durationMs: Math.max(MIN_ITEM_MS, Math.min(3000, total - 400)),
      posX: 0.5, posY: 0.5, sizeSp: 40, color: '#FFFFFF', bgColor: 'transparent', animOut: 'fade'
    }, style.title)];
  }
  return cut.length;
}

/** Looks at the recordings that were not looked at yet. goesOn() false stops it. */
async function lookAtVideos(p, onStep = () => {}, goesOn = () => true) {
  const videos = (p.clips || []).filter(c => c.type === 'video' && c.mediaKey && !magicScores.has(c.mediaKey));
  const keys = [...new Set(videos.map(c => c.mediaKey))];
  for (const [i, key] of keys.entries()) {
    onStep(i, keys.length);
    magicScores.set(key, await analyzeVideo(key, videos.find(c => c.mediaKey === key).sourceDurationMs));
    if (!goesOn()) return false;
  }
  return true;
}

/** The arguments that keep the standing rules. */
const magicWithRules = (p) => ({ music: !(ruleHolds('noMusicUnderSpeech') && speechSpans(p).length), sfxOnce: ruleHolds('sfxOnce') });

/** Looks at the recordings, then makes the cut. */
async function runMagic(p, style, opts, body) {
  const begin = () => {
    body.innerHTML = `
      <div class="magic-progress" role="status">
        <span class="magic-orb">${icon('wand-sparkles')}</span>
        <b>${t('magicLooking')}</b>
        <span class="hint mono" id="magicStep" dir="ltr"></span>
        <div class="progress"><div id="magicBar"></div></div>
      </div>`;
  };
  const goesOn = await lookAtVideos(p, (i, count) => {
    if (!i) begin();
    body.querySelector('#magicStep').textContent = `${i + 1} / ${count}`;
    body.querySelector('#magicBar').style.width = `${Math.round(100 * (i + 0.5) / count)}%`;
  }, () => body.isConnected && !document.getElementById('modalBackdrop').classList.contains('hidden') && activeProject() === p);
  if (!goesOn) return;
  const done = edit('magicEdit', { style: style.id, targetMs: opts.targetMs, title: opts.title, sfx: opts.sfx, take: opts.seed, ...magicWithRules(p) }, { source: 'automatic' });
  closeModal();
  if (!done) return;
  lastMagic = { projectId: p.id, style: style.id, opts };
  renderShelf();
  loadProjectMedia(p);
  showToast(t('magicDone').replace('{n}', done.results[0].clips));
}

function openMagicModal() {
  pausePlayback();
  const p = activeProject();
  const again = lastMagic && lastMagic.projectId === p.id ? lastMagic : null;
  const opts = Object.assign({ targetMs: 0, title: true, sfx: true, seed: 0 }, again && again.opts);
  openModal(t('magicEdit'), (body) => {
    const draw = () => keepFocus(body, () => {
      const own = (activeProject().clips || []).filter(c => !c.magic && (c.type === 'image' || c.type === 'video')).length;
      const againStyle = again && MAGIC_STYLES.find(s => s.id === again.style);
      body.innerHTML = `
        <p class="hint">${t(own ? 'magicIntro' : 'magicIntroEmpty')}</p>
        ${own ? '' : `<button id="btnMagicFiles" class="btn primary block large">${icon('folder-open')}${t('chooseMedia')}</button>`}
        ${againStyle ? `<button id="btnMagicAgain" class="btn tonal block">${icon('dices')}<span>${t('magicAgain').replace('{style}', t('magic_' + againStyle.id))}</span></button>` : ''}
        <div class="group" role="group" aria-label="${t('magicLength')}">
          <div class="group-label">${t('magicLength')}</div>
          <div class="seg">${MAGIC_LENGTHS.map(s => `<button data-magic-len="${s}" ${onAttrs('', opts.targetMs === s * 1000)}>${s ? s + ' ' + t('secondsShort') : t('magicAuto')}</button>`).join('')}</div>
        </div>
        <div class="btn-row"></div>
        <div class="group">
          <div class="group-label">${t('magicPick')}</div>
          <div class="magic-grid"></div>
        </div>
        <p class="hint">${t('magicUndoHint')}</p>
      `;
      [['title', 'type', 'magicTitle'], ['sfx', 'audio-lines', 'magicSfx']].forEach(([key, iconName, label]) => {
        const b = makeSwitch(iconName, t(label), opts[key], () => { opts[key] = !opts[key]; draw(); });
        b.dataset.magicOpt = key;
        body.querySelector('.btn-row').appendChild(b);
      });
      body.querySelectorAll('[data-magic-len]').forEach(b => b.addEventListener('click', () => { opts.targetMs = Number(b.dataset.magicLen) * 1000; draw(); }));
      if (!own) body.querySelector('#btnMagicFiles').addEventListener('click', () => pickFiles('image/*,video/*', true, async (files) => {
        const b = body.querySelector('#btnMagicFiles');
        if (b) {
          b.disabled = true;
          b.querySelector('.icon').outerHTML = `<span class="spin">${icon('loader-circle')}</span>`;
        }
        await importMediaFiles(files);
        if (body.querySelector('.magic-grid')) draw(); // the dialog is still open: go on with these files
      }));
      const go = (style, seed) => { stopSoundPreview(); runMagic(activeProject(), style, Object.assign({}, opts, { seed }), body); };
      if (againStyle) body.querySelector('#btnMagicAgain').addEventListener('click', () => go(againStyle, (again.opts.seed || 0) + 1));
      const grid = body.querySelector('.magic-grid');
      MAGIC_STYLES.forEach((style) => {
        const track = musicTrack(style.genre);
        const key = `${BUILT_IN}music:${track.id}`;
        const playing = soundPreview && soundPreview.key === key;
        const card = document.createElement('div');
        card.className = 'magic-card';
        card.dataset.magic = style.id;
        card.style.setProperty('--a', style.colors[0]);
        card.style.setProperty('--b', style.colors[1]);
        card.innerHTML = `
          <span class="magic-top">
            ${icon(style.icon)}
            <button class="magic-play" data-magic-play="${style.id}" aria-label="${esc(t('listen'))} ${esc(track.name)}" title="${esc(t('listen'))}">${playing && !soundPreview.src ? `<span class="spin">${icon('loader-circle')}</span>` : icon(playing ? 'pause' : 'play')}</button>
          </span>
          <b><button class="cover-btn">${t('magic_' + style.id)}</button></b>
          <small>${t('magicSub_' + style.id)}</small>
          <span class="magic-track">${icon('music')}<span dir="ltr">${esc(track.name)} · ${track.bpm} BPM</span></span>
        `;
        card.querySelector('.cover-btn').addEventListener('click', () => go(style, 0));
        card.querySelector('.magic-play').addEventListener('click', () => {
          const started = toggleSoundPreview(key);
          if (body.isConnected) draw();
          started.then(() => { if (body.querySelector('.magic-grid')) draw(); });
        });
        grid.appendChild(card);
      });
    });
    draw();
  });
}
