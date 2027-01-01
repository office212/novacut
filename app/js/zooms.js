/********************************************************************
 * ZOOMS THAT FOLLOW THE SPEECH: a sentence that is said with more force than those around it can come nearer.
 *
 * They go where the voice says so, from the beginning of a sentence to its end, and never in a steady rhythm. Like
 * cuts they are only proposed. What is added are ordinary keyframes, which can be moved or removed one by one.
 ********************************************************************/
const ZOOM_STYLES = { calm: { apartMs: 20000, least: 1.15, scale: [1.06, 1.14], easeMs: 900 }, lively: { apartMs: 7000, least: 0.8, scale: [1.1, 1.28], easeMs: 450 } };
const ZOOM_SHORTEST_MS = 1200;
const ZOOM_LONGEST_MS = 9000;
let zoomTrial = null; // { ranges, keyframes: Map(clip id -> keyframes) }: shown in the picture before they are added

/** What is said, in sentences: [{ words, startMs, endMs, pauseMs }]. */
function spokenSentences(words) {
  const out = [];
  words.forEach((w, i) => {
    const last = words[i - 1];
    const gap = last ? w.startMs - last.endMs : 1000;
    if (!last || gap > 600 || endsSentence(last) || last.itemId !== w.itemId) out.push({ words: [], startMs: w.startMs, pauseMs: gap });
    const now = out[out.length - 1];
    now.words.push(w);
    now.endMs = w.endMs;
  });
  return out;
}

/** How loud a stretch of the video is where it is loudest, in dB, or null if it wasn't measured. */
function loudestIn(p, item, fromMs, toMs) {
  const known = item && levelsKnown.get(mediaKeyOf(item));
  if (!known) return null;
  const at = (ms) => Math.round(((item.srcStartMs || 0) + (ms - item.startMs) * (item.speed || 1)) / LEVEL_MS);
  const list = [...known.db.subarray(Math.max(0, at(fromMs)), at(toMs) + 1)].filter(x => !Number.isNaN(x)).sort((a, b) => b - a);
  const top = list.slice(0, Math.max(1, Math.ceil(list.length * 0.2)));
  return top.length ? top.reduce((s, x) => s + x, 0) / top.length : null;
}

/**
 * Where to zoom: [{ clipId, fromMs, toMs, scale, easeMs, startMs, endMs, text, force }]. fromMs and toMs are moments
 * inside the clip, ready for the operation addZoom; startMs and endMs are the same in the video.
 */
function findZooms(p, { style = 'calm', words = spokenWords(p) } = {}) {
  const { apartMs, least, scale, easeMs } = ZOOM_STYLES[style];
  const items = new Map(heardItems(p).map(x => [x.id, x]));
  const sentences = spokenSentences(words).map(s => ({ ...s, db: loudestIn(p, items.get(s.words[0].itemId), s.startMs, s.endMs) })).filter(s => s.db !== null);
  const found = [];
  sentences.forEach((s, i) => {
    // Against the minute around it: someone who gets louder over an hour isn't excited all along.
    const near = sentences.slice(Math.max(0, i - 10), i + 11).filter(x => x !== s && Math.abs(x.startMs - s.startMs) < 60000).map(x => x.db);
    if (near.length < 2) return;
    const mean = near.reduce((sum, x) => sum + x, 0) / near.length;
    const spread = Math.max(2, Math.sqrt(near.reduce((sum, x) => sum + (x - mean) ** 2, 0) / near.length));
    const last = s.words[s.words.length - 1].text;
    const force = (s.db - mean) / spread + (/!/.test(last) ? 0.5 : 0) + (s.pauseMs > 900 ? 0.25 : 0);
    if (force < least || s.db < mean) return;
    const clip = mainClips(p).find(c => s.startMs >= c.startMs && s.startMs < c.startMs + c.durationMs);
    if (!clip) return;
    const startMs = Math.max(clip.startMs, s.startMs - 150);
    const endMs = Math.min(clip.startMs + clip.durationMs, startMs + ZOOM_LONGEST_MS, s.endMs + 300);
    if (endMs - startMs < Math.max(ZOOM_SHORTEST_MS, easeMs * 2 + 50)) return;
    const inside = (clip.keyframes || []).some(k => k.t > startMs - clip.startMs - 50 && k.t < endMs - clip.startMs + 50);
    if (inside || ((clip.keyframes || []).length && clip.keyframes[0].t < startMs - clip.startMs && clip.keyframes.at(-1).t > endMs - clip.startMs && moves(clip, startMs - clip.startMs, endMs - clip.startMs))) return; // it moves by itself there
    found.push({ clipId: clip.id, startMs, endMs, fromMs: startMs - clip.startMs, toMs: endMs - clip.startMs, easeMs, force, text: s.words.map(w => w.text).join(' '),
      scale: Math.round((scale[0] + (scale[1] - scale[0]) * Math.min(1, (force - least) / 1.5)) * 100) / 100 });
  });
  const chosen = [];
  found.sort((a, b) => b.force - a.force).forEach((z) => { if (chosen.every(x => z.startMs >= x.endMs + apartMs / 2 || z.endMs + apartMs / 2 <= x.startMs)) chosen.push(z); });
  chosen.sort((a, b) => a.startMs - b.startMs);
  while (isSteady(chosen.map(z => z.startMs))) chosen.splice(chosen.indexOf(chosen.slice(1, -1).sort((a, b) => a.force - b.force)[0]), 1);
  return chosen;
}

/** Whether moments follow each other like a beat. */
function isSteady(moments) {
  if (moments.length < 4) return false;
  const gaps = moments.slice(1).map((x, i) => x - moments[i]);
  const mean = gaps.reduce((s, x) => s + x, 0) / gaps.length;
  return Math.sqrt(gaps.reduce((s, x) => s + (x - mean) ** 2, 0) / gaps.length) / mean < 0.12;
}

function moves(clip, fromMs, toMs) {
  const [a, b] = [clipPose(clip, fromMs), clipPose(clip, toMs)];
  return KEY_PROPS.some(k => Math.abs(a[k] - b[k]) > 0.001);
}

const zoomSteps = (list) => list.map(({ clipId, fromMs, toMs, scale, easeMs }) => ({ operation: 'addZoom', args: { clipId, fromMs: Math.round(fromMs), toMs: Math.round(toMs), scale, easeMs } }));

/** Shows zooms in the picture without adding them. */
function tryZooms(p, list) {
  const copy = JSON.parse(JSON.stringify({ clips: p.clips.filter(c => list.some(z => z.clipId === c.id)) }));
  zoomSteps(list).forEach(({ args }) => OPERATIONS.get('addZoom').run(copy, args));
  zoomTrial = new Map(copy.clips.map(c => [c.id, c.keyframes]));
}

/********************************************************************
 * CUTS ON THE BEAT: what would change is listed first
 ********************************************************************/
const beatChoice = { every: 0, speechToo: false };

function openBeatModal(soundId) {
  pausePlayback();
  const p = activeProject();
  const sound = p.audioTracks.find(a => a.id === soundId);
  const beats = sound && beatsOfTrack(sound);
  if (!beats) { showToast(t('stillLoading')); return; }
  openModal(t('beatCut'), (body) => {
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      if (beats.length < 2) { hint(body, t('beatNone'), 'notice'); return; }
      const gaps = beats.slice(1).map((x, i) => x - beats[i]).sort((a, b) => a - b);
      hint(body, t('beatIntro').replace('{bpm}', `\u2066${Math.round(60000 / gaps[Math.floor(gaps.length / 2)])}\u2069`));
      const every = addSegmented(addGroup(body, t('beatEvery')), [['0', t('beatNear')], ['1', '1'], ['2', '2'], ['4', '4'], ['8', '8']], String(beatChoice.every), (v) => { beatChoice.every = Number(v); draw(); });
      every.id = 'beatEvery';
      const spoken = spokenWords(p);
      if (mainClips(p).some(c => spoken.some(w => w.itemId === c.id))) {
        const speech = makeSwitch('captions', t('beatSpeech'), beatChoice.speechToo, () => { beatChoice.speechToo = !beatChoice.speechToo; draw(); });
        speech.id = 'btnBeatSpeech';
        body.appendChild(speech);
      }
      const plan = clipsOnBeats(p, beats, beatChoice);
      const changed = plan.filter(x => x.durationMs !== x.clip.durationMs);
      const list = document.createElement('ol');
      list.className = 'beat-list';
      plan.slice(0, 200).forEach(({ clip, durationMs }) => {
        const row = document.createElement('li');
        const s = (ms) => (ms / 1000).toFixed(1);
        row.innerHTML = `<bdi>${esc(clip.name || clip.type)}</bdi><bdi dir="ltr" class="mono">${s(clip.durationMs)}${durationMs === clip.durationMs ? '' : ` → <b>${s(durationMs)}</b>`}</bdi>`;
        list.appendChild(row);
      });
      body.appendChild(list);
      const total = plan.reduce((sum, x) => sum + x.durationMs, 0);
      hint(body, t('beatTotal').replace('{was}', `\u2066${fmtTimeShort(mainEndMs(p))}\u2069`).replace('{now}', `\u2066${fmtTimeShort(total)}\u2069`));
      const go = makeButton('btn primary block large', t('beatGo').replace('{n}', changed.length), () => {
        if (!edit('cutOnBeats', { soundId, ...beatChoice }, { source: 'automatic' })) return;
        closeModal();
        showToast(t('beatDone'));
      });
      go.id = 'btnBeatGo';
      go.disabled = !changed.length;
      body.appendChild(go);
    });
    draw();
  });
}
