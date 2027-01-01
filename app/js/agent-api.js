/********************************************************************
 * FOR AGENTS: window.novacut, the way in for a program that edits together with a person.
 *
 * It does what the buttons do, with the same operations. What it changes is on the timeline right away, is
 * marked as done by an agent in the change history, and is undone with the same Undo. Everything here returns
 * plain copies: { ok: true, ... }, or { ok: false, error } when something can't be done. Nothing leaves the
 * device: only a program that already runs in this page or drives this browser can reach it.
 *
 *   novacut.summary()
 *   novacut.run('splitItem', { itemId: '…', atMs: 4000 })
 *   novacut.batch([{ operation: 'addText', args: { text: 'שלום', startMs: 0 } }, …], { en: 'Opening', he: 'פתיח' })
 ********************************************************************/
const AGENT_LIST_MAX = 200; // the most things of one kind in a summary
const AGENT_TEXT_MAX = 80;  // and the most letters of each text

/**
 * The open project in short: how long it is, its files, its tracks and what is on them, and how many captions.
 * Long lists are cut, and `more` says how many are missing. The captions themselves come from agentCaptions().
 */
function projectSummary(p) {
  const more = {};
  const list = (name, items, describe) => {
    if (items.length > AGENT_LIST_MAX) more[name] = items.length - AGENT_LIST_MAX;
    return items.slice(0, AGENT_LIST_MAX).map(describe);
  };
  const short = (text) => {
    const letters = [...String(text || '')];
    return letters.length > AGENT_TEXT_MAX ? letters.slice(0, AGENT_TEXT_MAX).join('') + '…' : letters.join('');
  };
  const inOrder = (items) => items.slice().sort((a, b) => a.startMs - b.startMs);
  const span = (item) => {
    const durationMs = item.durationMs || 4000;
    return { startMs: item.startMs, endMs: item.startMs + durationMs, durationMs };
  };
  // Only what is not as usual, so that a summary stays short.
  const unusual = (item, usual) => Object.fromEntries(Object.entries(usual).filter(([key, v]) => item[key] !== undefined && item[key] !== v).map(([key]) => [key, item[key]]));
  const main = mainClips(p);
  const captions = captionsOf(p);
  const summary = {
    project: { id: p.id, name: p.name, format: ratioString(p.outW, p.outH), width: p.outW, height: p.outH, fps: p.fps || 30 },
    durationMs: p.clips.length ? videoDurationMs(p) : 0,
    assets: list('assets', assetsOf(p), ({ mediaKey, kind, name, durationMs, usedBy }) => ({ mediaKey, kind, name: short(name), ...(durationMs ? { durationMs } : {}), uses: usedBy.length })),
    tracks: LANES.map(({ key, type, list: items }) => ({ track: key, holds: type, items: (p[items] || []).length, hidden: !!state.trackMuted[key] })),
    clips: list('clips', main.concat(inOrder(p.clips.filter(c => c.pip))), c => ({
      id: c.id, type: c.type, name: short(c.name), ...(c.pip ? { pip: true } : { index: main.indexOf(c) }), ...span(c),
      ...(playsFile(c, 'clip') ? { srcStartMs: c.srcStartMs || 0 } : {}), ...(mediaKeyOf(c) ? { mediaKey: mediaKeyOf(c) } : {}),
      ...unusual(c, { speed: 1, volume: 1, muted: false, filter: 'none', transitionIn: 'none', splitMode: 'none', reversed: false, freezeFrame: false, chromaKey: false }),
      ...(c.keyframes && c.keyframes.length ? { keyframes: c.keyframes.length } : {})
    })),
    texts: list('texts', inOrder((p.textLayers || []).filter(tl => !tl.caption)), tl => ({ id: tl.id, text: short(tl.text), ...span(tl) })),
    captions: captions.length ? { count: captions.length, firstMs: captions[0].startMs, lastMs: captions.reduce((last, tl) => Math.max(last, tl.startMs + tl.durationMs), 0), languages: captionLanguages(p) } : { count: 0 },
    transcripts: Object.entries(p.transcripts || {}).map(([mediaKey, { language, words }]) => ({ mediaKey, language, words: words.length })),
    cleanedVoices: Object.entries(p.voices || {}).map(([mediaKey, { noise, level, target }]) => ({ mediaKey, noise, level, target })),
    shapes: list('shapes', inOrder(p.shapes || []), s => ({ id: s.id, shape: s.shape, ...span(s) })),
    sounds: list('sounds', inOrder(p.audioTracks || []), a => ({
      id: a.id, type: a.type, name: short(a.name), ...span(a), ...(mediaKeyOf(a) ? { mediaKey: mediaKeyOf(a) } : {}), ...unusual(a, { volume: 1, muted: false, duck: false })
    })),
    markers: list('markers', (p.markers || []).slice().sort((a, b) => a - b), ms => ms),
    playheadMs: Math.round(state.timeMs),
    selected: state.selectedId || null
  };
  if (Object.keys(more).length) summary.more = more;
  return summary;
}

const FIND_PAUSES = {
  quieterThanDb: optional(ARG.number(-90, 0, 'How loud a pause may be. Chosen to fit the recording if not given')),
  minMs: optional(ARG.ms('The shortest pause to find. 700 if not given')), keepMs: optional(ARG.ms('How much of each pause to leave. 250 if not given'))
};
const MEASURE_VOICE = {
  mediaKey: ARG.id('The recording, from the assets of the project'), noise: optional(ARG.number(0, 1, 'How much of the noise goes. 0.6 if not given')),
  level: optional(ARG.flag('Bring quiet and loud sentences nearer to each other. True if not given')), target: optional(ARG.number(-40, -8, 'How loud, in LUFS. -16 if not given'))
};
const FIND_FILLERS = { also: optional(ARG.list(ARG.text(100, 'A word or a few'), 200, 'More words to find, such as "you know"', 0)) };

window.novacut = (() => {
  const copy = (value) => JSON.parse(JSON.stringify(value));
  /** Runs something for the agent and answers with plain data, also when it can't be done. */
  const answer = (run) => (...args) => {
    try {
      // The person has to be able to see what happens, so the project must be the one on the screen.
      if (state.view !== 'editor') fail('notOpen', 'no project is open: open one in the editor first', 'אין פרויקט פתוח: צריך לפתוח פרויקט בעורך');
      return copy({ ok: true, ...run(...args) });
    } catch (e) {
      if (!(e instanceof OperationError)) console.error('NovaCut: agent call failed', e);
      const known = e instanceof OperationError ? e : new OperationError('internal', 'something went wrong', 'משהו השתבש');
      const { code, message, reason, operation, step, argument } = known;
      return copy({ ok: false, error: { code, message, reason, operation, step, argument } });
    }
  };
  /** The same for what takes time: answers with a promise. */
  const later = (run) => async (...args) => {
    let found = null;
    let problem = null;
    try { found = await (answer(() => ({}))().ok ? run(...args) : {}); } catch (e) { problem = e; }
    return answer(() => { if (problem) throw problem; return found; })();
  };
  const measure = () => measureLevels(activeProject()).catch((e) => { fail('cannotHear', 'the sound of a file could not be read', 'אי אפשר לקרוא את הצליל של אחד הקבצים'); });
  const perform = (steps, label) => {
    const { changed, change, results } = performEdit(steps, { source: 'agent', label });
    if (change) showToast(`${t('by_agent')}: ${change.summary[state.lang === 'he' ? 'he' : 'en']}`);
    return { changed, results, change };
  };

  return Object.freeze({
    version: APP_VERSION,
    /** The operations there are: { name, description, inputSchema }, as tools are described to an agent. */
    operations: () => copy([...OPERATIONS.values()].map(op => ({ name: op.name, description: op.about, inputSchema: inputSchema(op) }))),
    summary: answer(() => ({ summary: projectSummary(activeProject()) })),
    /** The captions shown between two moments, or all of them, in full. `under` is the caption that one translates, `outdated` that it changed since. */
    captions: answer(({ fromMs = 0, toMs = Infinity } = {}) => ({
      captions: captionsOf(activeProject()).filter(tl => tl.startMs < toMs && tl.startMs + tl.durationMs > fromMs).map((tl) => {
        const { id, text, startMs, durationMs, under } = tl;
        const main = under && activeProject().textLayers.find(x => x.id === under);
        return { id, text, startMs, durationMs, language: captionLanguage(tl), ...(main ? { under, ...(tl.source !== printOf(main.text) ? { outdated: true } : {}) } : {}) };
      })
    })),
    /**
     * What is said between two moments, or in all of the video, word by word, where it is now. `index` is the place of
     * the word in the transcript of its recording. `hesitation` marks an "um".
     */
    transcript: answer(({ fromMs = 0, toMs = Infinity } = {}) => ({
      words: spokenWords(activeProject()).filter(w => w.startMs < toMs && w.endMs > fromMs).map(({ hesitation, ...w }) => (hesitation ? { ...w, hesitation } : w))
    })),
    /** How the person spells names and terms. Keep to it in everything you write. */
    names: answer(() => ({ names: readNames() })),
    /** Where those names are written otherwise in the captions, ready for the operation correctCaptions. `sure` is from 0 to 1. */
    proofread: answer(() => ({ corrections: proofreadCaptions(captionsOf(activeProject()), readNames()) })),
    /**
     * The pauses in what is said, and hesitations and words said twice, ready for the operation cutRanges. Nothing is cut
     * yet. Both answer with a promise, because the recordings are measured first. `sure` is false for what may be said on purpose.
     */
    findPauses: later(async (options = {}) => {
      checkFields(FIND_PAUSES, options);
      await measure();
      return { pauses: findPauses(activeProject(), options) };
    }),
    findFillers: later(async (options = {}) => {
      checkFields(FIND_FILLERS, options);
      await measure();
      return { fillers: findFillers(activeProject(), options).map(({ kind, text, sure, fromMs, toMs }) => ({ kind, text, sure, fromMs, toMs })) };
    }),
    /** Sentences that are said with more force than those around them, as arguments for the operation addZoom. style: 'calm' or 'lively'. */
    findZooms: later(async (options = {}) => {
      checkFields({ style: optional(ARG.choice(Object.keys(ZOOM_STYLES), 'How often, and how near')) }, options);
      await measure();
      return { zooms: findZooms(activeProject(), options).map(({ text, startMs, clipId, fromMs, toMs, scale, easeMs }) => ({ text, startMs, args: { clipId, fromMs: Math.round(fromMs), toMs: Math.round(toMs), scale, easeMs } })) };
    }),
    /** Listens to a recording and says how to clean its voice: `settings` are the arguments for the operation cleanVoice, and `before` and `after` what was measured. */
    measureVoice: later(async (options = {}) => {
      checkFields(MEASURE_VOICE, options);
      const { mediaKey, ...wanted } = options;
      knownRecording(activeProject(), mediaKey);
      const { settings, before, after } = await measureVoice(activeProject(), mediaKey, wanted).catch((e) => fail('cannotHear', 'there is no sound in this file that could be read', 'אין בקובץ הזה צליל שאפשר לקרוא', 'mediaKey'));
      return { settings: { mediaKey, ...settings }, before, after };
    }),
    run: answer((operation, args = {}) => {
      const { changed, results, change } = perform([{ operation, args }]);
      return { changed, result: results[0], change };
    }),
    /** All of the steps, or none, as one undo step. label: what they do together, { en, he }. */
    batch: answer((steps, label) => {
      const named = label && [label.en, label.he].every(s => typeof s === 'string' && s.trim());
      if (label && !named) fail('badLabel', 'the label must be { en, he }, both with words', 'השם צריך להיות { en, he }, ושניהם עם מילים');
      return perform(steps, named ? [label.en.slice(0, 200), label.he.slice(0, 200)] : null);
    }),
    /** Undo and redo step through the same history as the person's. `change` says what it was and who did it. */
    undo: answer(() => ({ change: undo() })),
    redo: answer(() => ({ change: redo() })),
    /** What was done to the project, the last thing first. */
    changes: answer((limit = 20) => ({ changes: changesOf(activeProject().id).slice(-Math.max(1, Math.min(CHANGES_KEPT, Math.round(limit) || 20))).reverse() }))
  });
})();
