// @ts-check
// The operations that change a project: each one, all or nothing, undo and redo, and what is said when one can't be done.
const { test, expect } = require('@playwright/test');

test.beforeEach(({ isMobile }) => test.skip(isMobile, 'there is no screen in this: once is enough'));

/** Opens the editor on a project whose ids are known. */
async function open(page) {
  await page.addInitScript(() => { if (!sessionStorage.started) { localStorage.clear(); localStorage.setItem('novacut_lang', 'en'); sessionStorage.started = '1'; } });
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => document.fonts.load(textFont({}, 30), 'אa').then(() => {})); // lines are broken by their width in this font
  await page.evaluate(() => {
    Object.assign(state.brand, { name: 'Studio', phone: '050-0000000', website: 'example.com' });
    const p = activeProject();
    const clip = (id, type, durationMs, extra) => Object.assign(newMediaClip(type, { name: id }, { durationMs, transitionIn: 'none' }, {}), { id }, extra);
    Object.assign(p, {
      name: 'Test', outW: 1080, outH: 1920, markers: [1000, 5000], transcripts: {}, voices: {}, credits: {}, notes: [{ id: 'n1', atMs: 2000, text: 'one', state: 'draft' }, { id: 'n2', atMs: 3000, text: 'two', state: 'draft' }],
        takes: [{ id: 't1', slot: 't1', mediaKey: 'say1', name: 'Voice-over', startMs: 3000, durationMs: 4000 }, { id: 't2', slot: 't1', mediaKey: 'say2', name: 'Voice-over', startMs: 3000, durationMs: 5000 }],
      clips: [
        clip('scene', 'scene', 4000, { scenePreset: 'neonCity' }),
        clip('video', 'video', 6000, { mediaKey: 'film', srcStartMs: 2000, sourceDurationMs: 10000 }),
        clip('photo', 'image', 2000, { imgKey: 'pic' }),
        clip('small', 'scene', 3000, { scenePreset: 'aurora', pip: true, startMs: 5000 })
      ],
      textLayers: [
        Object.assign(captionLayer(0, 1000, 'Hello word'), { id: 'cap1' }), Object.assign(captionLayer(1000, 1000, 'שלום עולם'), { id: 'cap2' }),
        Object.assign(captionLayer(8000, 1000, 'last'), { id: 'cap3' }),
        { id: 'title', text: 'Title', startMs: 500, durationMs: 3000, posX: 0.5, posY: 0.3, sizeSp: 30, color: '#FFFFFF' }
      ],
      shapes: [{ id: 'arrow', shape: 'arrow', startMs: 4500, durationMs: 2000, posX: 0.5, posY: 0.5, size: 0.3, color: '#FF0000' }],
      audioTracks: [
        { id: 'music', type: 'music', genre: 'lofi', name: 'Lo-fi', startMs: 0, durationMs: 12000, volume: 0.8 },
        { id: 'voice', type: 'file', mediaKey: 'speech', name: 'Voice', startMs: 1000, srcStartMs: 500, durationMs: 8000, sourceDurationMs: 9000, volume: 1 }
      ]
    });
    relayoutMainClips(p);
    // The files themselves don't matter here, except for a second of sound between two of silence.
    const buffer = new AudioBuffer({ length: 9 * 8000, sampleRate: 8000 });
    buffer.getChannelData(0).fill(0.5, 2 * 8000, 7 * 8000);
    uploadedAudioBuffers.speech = buffer;
    clearUndo();
    saveProjects();
    refreshEditorUI();
  });
}

const project = (page) => page.evaluate(() => JSON.parse(JSON.stringify(activeProject())));
/** Does operations, and gives the results or the error as plain data. */
const perform = (page, steps, opts = {}) => page.evaluate(([list, o]) => {
  try {
    return { ok: true, ...performEdit(list, o) };
  } catch (e) {
    if (!(e instanceof OperationError)) throw e;
    return { ok: false, message: e.message, code: e.code, operation: e.operation, step: e.step, argument: e.argument, reason: e.reason };
  }
}, [steps, opts]);
const one = (page, operation, args = {}, opts = {}) => perform(page, [{ operation, args }], opts);
const byId = (p, id) => [...p.clips, ...p.textLayers, ...p.shapes, ...p.audioTracks].find((x) => x.id === id);
const times = (list) => list.map((x) => [x.id, x.startMs, x.durationMs]);

// Every operation once: its arguments, and what must be true afterwards.
const CASES = {
  moveItem: [{ itemId: 'small', startMs: 1234 }, (p) => expect(byId(p, 'small').startMs).toBe(1234)],
  trimItem: [{ itemId: 'video', edge: 'start', durationMs: 5000 }, (p) => expect(byId(p, 'video')).toMatchObject({ srcStartMs: 3000, durationMs: 5000, startMs: 4000 })],
  setSourceStart: [{ itemId: 'video', srcStartMs: 7000 }, (p) => expect(byId(p, 'video')).toMatchObject({ srcStartMs: 7000, durationMs: 3000 })],
  splitItem: [{ itemId: 'video', atMs: 6000 }, (p) => {
    expect(p.clips.slice(1, 3)).toMatchObject([{ id: 'video', srcStartMs: 2000, durationMs: 2000 }, { srcStartMs: 4000, durationMs: 4000, startMs: 6000, transitionIn: 'none' }]);
  }],
  duplicateItem: [{ itemId: 'photo' }, (p) => expect(p.clips.filter((c) => c.imgKey === 'pic').map((c) => c.startMs)).toEqual([10000, 12000])],
  deleteItems: [{ itemIds: ['scene', 'title', 'arrow'] }, (p) => {
    expect(times(p.clips)).toEqual([['video', 0, 6000], ['photo', 6000, 2000], ['small', 5000, 3000]]);
    expect(p.shapes).toEqual([]);
  }],
  cutRange: [{ fromMs: 5000, toMs: 7000 }, (p) => expect(p.clips.filter((c) => !c.pip).reduce((sum, c) => sum + c.durationMs, 0)).toBe(10000)],
  cutRanges: [{ ranges: [{ fromMs: 9000, toMs: 9500 }, { fromMs: 5000, toMs: 7000 }, { fromMs: 6500, toMs: 7500 }] }, (p) => {
    expect(p.clips.filter((c) => !c.pip).map((c) => [c.startMs, c.durationMs])).toEqual([[0, 4000], [4000, 1000], [5000, 1500], [6500, 500], [7000, 2000]]);
    expect(p.markers).toEqual([1000, 5000]);
  }],
  cutWords: [{ words: [{ itemId: 'video', index: 1 }] }, (p) => {
    expect(p.clips.filter((c) => c.type === 'video')).toMatchObject([{ durationMs: 1000, srcStartMs: 2000 }, { srcStartMs: 4000, startMs: 5000 }]);
  }, [{ operation: 'setTranscript', args: { mediaKey: 'film', language: 'en', words: [{ text: 'one', startMs: 2100, endMs: 2900 }, { text: 'two', startMs: 3000, endMs: 3900 }, { text: 'three', startMs: 4000, endMs: 5000 }] } }]],
  cleanVoice: [{ mediaKey: 'film', noise: 0.5, hum: 50, level: true, target: -16, gainDb: 4, speechDb: -20, profile: new Array(40).fill(-90) }, (p) => expect(p.voices.film).toMatchObject({ noise: 0.5, hum: 50, gainDb: 4 })],
  stopCleaningVoice: [{ mediaKey: 'film' }, (p) => expect(p.voices).toEqual({}), [{ operation: 'cleanVoice', args: { mediaKey: 'film', noise: 0.5, hum: 0, level: true, target: -16, gainDb: 4, speechDb: -20, profile: new Array(40).fill(-90) } }]],
  creditFile: [{ mediaKey: 'film', title: 'A film', author: 'Someone', license: 'CC BY 4.0', page: 'https://commons.wikimedia.org/wiki/File:A' }, (p) => expect(p.credits.film).toMatchObject({ title: 'A film', license: 'CC BY 4.0', licenseUrl: '' })],
  cutOnBeats: [{ soundId: 'music', every: 0 }, (p) => {
    const beat = 60000 / 80; // the built-in lo-fi has 80 a minute
    p.clips.filter((c) => !c.pip).slice(1).forEach((c) => expect(Math.abs(c.startMs / beat - Math.round(c.startMs / beat))).toBeLessThan(0.02));
  }],
  addClip: [{ type: 'color', color: '#112233', index: 1, durationMs: 1500 }, (p) => expect(p.clips[1]).toMatchObject({ type: 'color', src: '#112233', startMs: 4000, durationMs: 1500 })],
  updateClip: [{ clipId: 'scene', filter: 'noir', brightness: 0.2, flipH: true }, (p) => expect(byId(p, 'scene')).toMatchObject({ filter: 'noir', brightness: 0.2, flipH: true })],
  setClipPose: [{ clipId: 'scene', scale: 1.5, posX: -0.2 }, (p) => expect(byId(p, 'scene')).toMatchObject({ scale: 1.5, posX: -0.2 })],
  rotateClip: [{ clipId: 'scene', degrees: 90 }, (p) => expect(byId(p, 'scene').rotation).toBe(90)],
  setClipSpeed: [{ clipId: 'video', speed: 2 }, (p) => expect(byId(p, 'video')).toMatchObject({ speed: 2, durationMs: 3000 })],
  resetClipAdjustments: [{ clipId: 'video' }, (p) => expect(byId(p, 'video')).toMatchObject({ brightness: 0, contrast: 1, hue: 0, opacity: 1 })],
  setLookForAll: [{ filter: 'vhs' }, (p) => expect(new Set(p.clips.map((c) => c.filter))).toEqual(new Set(['vhs']))],
  setTransitionForAll: [{ transitionIn: 'wipe', transitionMs: 400 }, (p) => expect(p.clips.map((c) => c.transitionIn)).toEqual(['none', 'wipe', 'wipe', 'none'])],
  setKeyframe: [{ clipId: 'scene', offsetMs: 1000, scale: 2 }, (p) => expect(byId(p, 'scene').keyframes).toEqual([{ t: 1000, posX: 0, posY: 0, scale: 2, rotation: 0, opacity: 1 }])],
  removeKeyframe: [{ clipId: 'scene', offsetMs: 500 }, (p) => expect(byId(p, 'scene').keyframes).toBeUndefined(), [{ operation: 'setKeyframe', args: { clipId: 'scene', offsetMs: 500 } }]],
  applyMotion: [{ clipId: 'scene', motion: 'zoomIn' }, (p) => expect(byId(p, 'scene').keyframes.map((k) => [k.t, k.scale])).toEqual([[0, 1], [4000, 1.28]])],
  addZoom: [{ clipId: 'scene', fromMs: 1000, toMs: 3000, scale: 1.4 }, (p) => {
    expect(byId(p, 'scene').keyframes.map((k) => [k.t, k.scale])).toEqual([[1000, 1], [1300, 1.4], [2700, 1.4], [3000, 1]]);
  }],
  setLayerPose: [{ layerId: 'title', posX: 0.2, scale: 2, rotation: 15 }, (p) => expect(byId(p, 'title')).toMatchObject({ posX: 0.2, sizeSp: 60, rotation: 15 })],
  setLayerKeyframe: [{ layerId: 'arrow', offsetMs: 1000, posX: 0.9, ease: 'out' }, (p) => expect(byId(p, 'arrow').keyframes).toEqual([{ t: 1000, posX: 0.9, posY: 0.5, scale: 1, rotation: 0, opacity: 1, ease: 'out' }])],
  removeLayerKeyframe: [{ layerId: 'title' }, (p) => { expect(byId(p, 'title').keyframes).toBeUndefined(); expect(byId(p, 'title').posX).toBe(0.1); }, [{ operation: 'setLayerKeyframe', args: { layerId: 'title', offsetMs: 0, posX: 0.1 } }, { operation: 'setLayerKeyframe', args: { layerId: 'title', offsetMs: 900, posX: 0.7 } }]],
  addText: [{ text: 'שלום 2027!', startMs: 300 }, (p) => expect(p.textLayers.at(-1)).toMatchObject({ text: 'שלום 2027!', startMs: 300, durationMs: 3000, font: 'sans' })],
  updateText: [{ textId: 'title', text: 'New', color: '#00FF00' }, (p) => expect(byId(p, 'title')).toMatchObject({ text: 'New', color: '#00FF00', sizeSp: 30 })],
  addCaptions: [{ captions: [{ text: 'one', startMs: 2000, durationMs: 300 }, { text: 'שתיים', startMs: 2300, durationMs: 400 }] }, (p) => {
    expect(p.textLayers.slice(-2)).toMatchObject([{ text: 'one', startMs: 2000, durationMs: 300, caption: true }, { text: 'שתיים', caption: true }]);
  }],
  mergeCaptions: [{ captionIds: ['cap2', 'cap1'] }, (p) => {
    expect(byId(p, 'cap1')).toMatchObject({ text: 'Hello word שלום עולם', startMs: 0, durationMs: 2000 });
    expect(byId(p, 'cap2')).toBeUndefined();
  }],
  replaceInCaptions: [{ find: 'WORD', replace: 'world', wholeWords: true }, (p) => expect(byId(p, 'cap1').text).toBe('Hello world')],
  correctCaptions: [{ corrections: [{ captionId: 'cap1', fromWord: 1, toWord: 1, text: 'world!' }, { captionId: 'cap2', fromWord: 0, toWord: 1, text: 'שלום לכולם' }] }, (p) => {
    expect([byId(p, 'cap1').text, byId(p, 'cap2').text]).toEqual(['Hello world!', 'שלום לכולם']);
  }],
  addTranslation: [{ language: 'he', from: 'en', lines: [{ captionId: 'cap1', text: 'שלום עולם' }] }, (p) => {
    const under = p.textLayers.find((l) => l.under === 'cap1');
    expect(under).toMatchObject({ text: 'שלום עולם', lang: 'he', caption: true, startMs: byId(p, 'cap1').startMs, durationMs: byId(p, 'cap1').durationMs });
    expect(under.sizeSp).toBeLessThan(byId(p, 'cap1').sizeSp);
    expect(byId(p, 'cap1').lang).toBe('en');
  }],
  removeCaptionLanguage: [{ language: 'en' }, (p) => expect(p.textLayers.filter((l) => l.caption && l.startMs === 0 && !l.under).map((l) => l.text)).not.toContain('Hello word')],
  splitCaption: [{ captionId: 'cap2', atWord: 1 }, (p) => {
    const made = p.textLayers.filter((l) => l.caption).slice(1, 3);
    expect(made.map((l) => [l.text, l.startMs, l.durationMs])).toEqual([['שלום', 1000, 500], ['עולם', 1500, 500]]);
  }],
  captionSpeech: [{ color: '#FFD60A' }, (p) => {
    expect(p.textLayers.filter((l) => l.words)).toMatchObject([{ text: 'שלום לכולם.', startMs: 2000, lang: 'he', color: '#FFD60A', caption: true, words: [[0, 400], [500, 1000]] }]);
    expect(byId(p, 'cap1').text).toBe('Hello word'); // what was typed stays
  }, [{ operation: 'setTranscript', args: { mediaKey: 'speech', language: 'he', words: [{ text: 'אה,', startMs: 700, endMs: 900 }, { text: 'שלום', startMs: 1500, endMs: 1900 }, { text: 'לכולם.', startMs: 2000, endMs: 2500 }] } }]],
  removeTranscript: [{ mediaKey: 'speech' }, (p) => expect(p.transcripts).toEqual({}), [{ operation: 'setTranscript', args: { mediaKey: 'speech', language: 'en', words: [] } }]],
  setTranscript: [{ mediaKey: 'speech', language: 'he', words: [{ text: 'שלום', startMs: 900, endMs: 1300 }, { text: 'אז', startMs: 600, endMs: 800 }] }, (p) => {
    expect(p.transcripts).toEqual({ speech: { language: 'he', engine: '', words: [[600, 800, 'אז'], [900, 1300, 'שלום']] } });
  }],
  setCaptionStyle: [{ color: '#FFD60A', posY: 0.7 }, (p) => {
    expect(p.textLayers.filter((l) => l.caption).every((l) => l.color === '#FFD60A' && l.posY === 0.7)).toBe(true);
    expect(byId(p, 'title').color).toBe('#FFFFFF');
  }],
  addShape: [{ shape: 'pixelate', startMs: 100, size: 0.2 }, (p) => expect(p.shapes.at(-1)).toMatchObject({ shape: 'pixelate', startMs: 100, size: 0.2 })],
  updateShape: [{ shapeId: 'arrow', shape: 'circle', filled: true }, (p) => expect(byId(p, 'arrow')).toMatchObject({ shape: 'circle', filled: true })],
  addSound: [{ type: 'sfx', effect: 'whoosh', startMs: 4000 }, (p) => expect(p.audioTracks.at(-1)).toMatchObject({ type: 'sfx', sfx: 'whoosh', startMs: 4000, volume: 0.9 })],
  updateSound: [{ soundId: 'music', volume: 0.3, duck: true, fadeInMs: 500 }, (p) => expect(byId(p, 'music')).toMatchObject({ volume: 0.3, duck: true, fadeInMs: 500 })],
  trimSilence: [{ soundId: 'voice' }, (p) => expect(byId(p, 'voice')).toMatchObject({ srcStartMs: 2000, durationMs: 5000, startMs: 1000 })],
  markBeats: [{ soundId: 'music' }, (p) => expect(p.markers.length).toBeGreaterThan(5)],
  fitClipsToSound: [{}, (p) => expect(times(p.clips)[1]).toEqual(['video', 4000, 6000]), [{ operation: 'trimItem', args: { itemId: 'scene', edge: 'end', durationMs: 2000 } }], (p) => {
    expect(p.clips.filter((c) => !c.pip).reduce((sum, c) => sum + c.durationMs, 0)).toBe(12000);
  }],
  addMarker: [{ atMs: 2500 }, (p) => expect(p.markers).toEqual([1000, 5000, 2500])],
  setFormat: [{ format: '16:9' }, (p) => expect([p.outW, p.outH]).toEqual([1920, 1080])],
  renameProject: [{ name: ' שיעור 5 ' }, (p) => expect(p.name).toBe('שיעור 5')],
  removeAsset: [{ mediaKey: 'film' }, (p) => expect(p.clips.map((c) => c.id)).toEqual(['scene', 'photo', 'small'])],
  followFace: [{ clipId: 'video', shape: 1, points: [{ offsetMs: 0, x: 0.2, y: 0.5 }, { offsetMs: 2000, x: 0.8, y: 0.5 }] }, (p) => {
    const c = p.clips.find((x) => x.id === 'video');
    expect(c.fit).toBe('fill');
    expect(c.keyframes.map((k) => [k.t, Math.sign(k.posX)])).toEqual([[0, 1], [2000, 1], [2700, -1]]);
  }],
  setBackground: [{ clipId: 'photo', back: 'color', color: '#112233' }, (p) => expect(p.clips.find((x) => x.id === 'photo')).toMatchObject({ back: 'color', backColor: '#112233' })],
  useTemplate: [{ template: 'podcast', title: 'על מה מדברים' }, (p) => {
    expect([p.outW, p.outH, p.template]).toEqual([1080, 1080, 'podcast']);
    expect(p.textLayers.find((l) => l.part === 'title')).toMatchObject({ text: 'על מה מדברים', startMs: 0, whole: true });
    expect(p.captionLook).toMatchObject({ animIn: 'none', posY: 0.84 }); // the brand has captions of its own
    expect(p.clips.find((c) => c.type === 'video' && !c.pip).fit).toBe('blur');
  }],
  applyBrand: [{}, (p) => {
    expect(p.brand).toMatchObject({ main: '#FF7A1A', text: '#FFFFFF', font: 'sans' });
    expect(byId(p, 'title')).toMatchObject({ color: '#FFFFFF', font: 'sans' });
    expect(p.captionLook).toMatchObject({ color: '#FFFFFF', stroke: 2.5 });
  }],
  addBrandCards: [{}, (p) => {
    expect(p.clips.at(-1)).toMatchObject({ type: 'color', startMs: 12000, durationMs: 3000 });
    expect(p.textLayers.filter((l) => l.startMs >= 12000).map((l) => l.startMs)).toEqual([12000, 12200, 12400]);
  }],
  addBeforeAfter: [{ beforeKey: 'pic', afterKey: 'pic' }, (p) => {
    expect(p.clips.slice(-2)).toMatchObject([{ imgKey: 'pic', startMs: 12000 }, { imgKey: 'pic', startMs: 15000, transitionIn: 'fade' }]);
    expect(p.textLayers.slice(-2).map((l) => [l.text, l.startMs])).toEqual([['BEFORE', 12000], ['AFTER', 15000]]);
  }],
  keepRanges: [{ ranges: [{ fromMs: 8000, toMs: 9000 }, { fromMs: 500, toMs: 3000 }, { fromMs: 8000, toMs: 9000 }] }, (p) => {
    expect(p.clips.filter((c) => !c.pip).map((c) => [c.name, c.startMs, c.durationMs, c.srcStartMs || 0])).toEqual([['video', 0, 1000, 6000], ['scene', 1000, 2500, 500], ['video', 3500, 1000, 6000]]);
    expect(p.textLayers.filter((x) => x.text === 'last').map((x) => x.startMs)).toEqual([0, 3500]);
    expect(new Set([...p.clips, ...p.textLayers, ...p.audioTracks].map((x) => x.id)).size).toBe(p.clips.length + p.textLayers.length + p.audioTracks.length);
    expect(p.markers).toEqual([1500]);
  }],
  styleClips: [{ filter: 'cinema', warmth: 0.2, transitionIn: 'fade', transitionMs: 400 }, (p) => {
    expect(p.clips.filter((c) => !c.pip).map((c) => [c.filter, c.warmth, c.transitionIn])).toEqual([['cinema', 0.2, 'none'], ['cinema', 0.2, 'fade'], ['cinema', 0.2, 'fade']]);
    expect(p.clips.find((c) => c.pip).filter).not.toBe('cinema');
  }],
  addQuestionCard: [{ text: 'מה עושים אם there is no time?', from: 'viewer' }, (p) => expect(p.textLayers.at(-1)).toMatchObject({ card: 'viewer', startMs: 0, posY: 0.3 })],
  setPost: [{ title: 'כותרת', text: 'text #tag', coverAtMs: 1500 }, (p) => expect(p.post).toEqual({ title: 'כותרת', text: 'text #tag', coverAtMs: 1500 })],
  addNote: [{ atMs: 5000, text: 'להזיז למעלה, please', mark: { shape: 'box', points: [[0.1, 0.1], [0.5, 0.4]] } }, (p) => {
    expect(p.notes.at(-1)).toMatchObject({ atMs: 5000, text: 'להזיז למעלה, please', state: 'draft', mark: { shape: 'box' } });
  }],
  clearOfButtons: [{ places: ['reel'] }, (p) => {
    expect(byId(p, 'cap1').posY).toBeLessThan(0.8);
  }],
  addNarration: [{ mediaKey: 'speech', text: 'שלום, this is a test.', voice: 'yonatan', pace: 1.1, soundId: 'voice' }, (p) => {
    expect(byId(p, 'voice')).toMatchObject({ mediaKey: 'speech', text: 'שלום, this is a test.', sayVoice: 'yonatan', sayPace: 1.1, startMs: 1000, srcStartMs: 0 });
  }],
  setScript: [{ text: 'שלום לכולם, this is part 2.' }, (p) => expect(p.script).toBe('שלום לכולם, this is part 2.')],
  addTake: [{ mediaKey: 'speech', ofTake: 't1' }, (p) => {
    expect(p.takes.map((x) => x.slot)).toEqual(['t1', 't1', 't1']);
    expect(p.audioTracks.at(-1)).toMatchObject({ take: p.takes[2].id, mediaKey: 'speech', startMs: 3000, voice: true });
  }],
  useTake: [{ takeId: 't2' }, (p) => expect(p.audioTracks.at(-1)).toMatchObject({ take: 't2', mediaKey: 'say2', startMs: 3000, durationMs: 5000 })],
  deleteTake: [{ takeId: 't1' }, (p) => expect(p.takes.map((x) => x.id)).toEqual(['t2'])],
  updateNote: [{ noteId: 'n1', text: 'changed' }, (p) => expect(p.notes[0]).toMatchObject({ id: 'n1', text: 'changed', state: 'draft' })],
  removeNote: [{ noteId: 'n1' }, (p) => expect(p.notes.map((n) => n.id)).toEqual(['n2'])],
  sendNotes: [{}, (p) => expect(p.notes.map((n) => n.state)).toEqual(['sent', 'sent'])],
  answerNote: [{ noteId: 'n1', reply: 'הורדתי' }, (p) => expect(p.notes[0]).toMatchObject({ state: 'done', reply: 'הורדתי' })],
  magicEdit: [{ style: 'calm', targetMs: 15000 }, (p) => {
    expect(p.clips.filter((c) => !c.pip).every((c) => c.filter === 'fade' && c.keyframes.length === 2)).toBe(true);
  }]
};

test('every operation does what it says, can be undone and redone exactly, and is in the log in Hebrew and English', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  const names = await page.evaluate(() => [...OPERATIONS.keys()]);
  expect(names.filter((n) => !CASES[n]), 'operations without a test').toEqual([]);
  const start = await project(page);
  for (const name of names) {
    const [args, check, before, checkAfterSetup] = CASES[name];
    if (before) expect(await perform(page, before)).toMatchObject({ ok: true });
    const was = await project(page);
    if (name === 'resetClipAdjustments') await page.evaluate(() => { Object.assign(activeProject().clips[1], { brightness: 0.5, hue: 20, opacity: 0.3 }); });
    const from = await project(page);
    const done = await one(page, name, args, { source: 'automatic' }); // an agent needs a plan for the large ones
    expect(done, name).toMatchObject({ ok: true, changed: true, change: { source: 'automatic', steps: [{ operation: name }] } });
    expect(done.change.summary.en, name).toMatch(/[a-z]/i);
    expect(done.change.summary.he, name).toMatch(/[א-ת]/);
    expect(done.change.summary.en, name).not.toMatch(/undefined|NaN|\[object/);
    expect(done.change.summary.he, name).not.toMatch(/undefined|NaN|\[object/);
    const after = await project(page);
    (checkAfterSetup || check)(after);
    await page.evaluate(() => undo());
    expect(await project(page), `${name}, undone`).toEqual(from);
    await page.evaluate(() => redo());
    expect(await project(page), `${name}, redone`).toEqual(after);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('novacut_projects_v96'))[0]), `${name}, saved`).toEqual(after);
    // What was done is still a project that a backup can bring back unchanged.
    expect(await page.evaluate(() => JSON.parse(JSON.stringify(normalizeProject(activeProject())))), `${name}, read again`).toEqual(after);
    // An answer to a note is no change of the video: it doesn't wait in the review.
    if (name === 'answerNote') expect(await page.evaluate(() => pendingReview(activeProject()))).toEqual([]);
    // Taken back from the review: the project is built again without it. That works only if doing it again gives the same.
    else {
      expect(await page.evaluate((id) => takeBack(activeProject().id, id).change.summary.en, done.change.id), `${name}, taken back`).toContain(done.change.summary.en);
      expect(await project(page), `${name}, taken back`).toEqual(from);
    }
    await page.evaluate((p) => { restoreProject(activeProject(), p); clearUndo(); forgetReview(p.id); }, name === 'resetClipAdjustments' ? was : start);
  }
});

test('when one operation of several fails, none is done, and the error names it', async ({ page }) => {
  await open(page);
  await one(page, 'addMarker', { atMs: 10 });
  const before = await project(page);
  const stored = await page.evaluate(() => [localStorage.getItem('novacut_projects_v96'), localStorage.getItem('novacut_changes_' + activeProject().id), state.undoStack.length].join());
  const result = await perform(page, [
    { operation: 'addText', args: { text: 'x', startMs: 0 } },
    { operation: 'deleteItems', args: { itemIds: ['scene'] } },
    { operation: 'splitItem', args: { itemId: 'nobody', atMs: 100 } },
    { operation: 'addMarker', args: { atMs: 5 } }
  ]);
  expect(result).toMatchObject({ ok: false, code: 'notFound', operation: 'splitItem', step: 2, argument: 'itemId' });
  expect(result.message).toBe('Step 3 of 4, splitItem: there is no item with the id "nobody"');
  expect(result.reason.he).toContain('אין פריט');
  expect(await project(page)).toEqual(before);
  expect(await page.evaluate(() => [localStorage.getItem('novacut_projects_v96'), localStorage.getItem('novacut_changes_' + activeProject().id), state.undoStack.length].join())).toBe(stored);
  // The same when an operation breaks half way, and for one inside another.
  const broken = await page.evaluate(() => {
    defineOperation('breaks', { about: '', run(p) { p.clips.pop(); p.textLayers[0].text = 'gone'; throw new TypeError('bug'); } });
    defineOperation('nests', { about: '', run(p, args, call) { call('addMarker', { atMs: 1 }); call('addMarker', { atMs: -1 }); } });
    const errors = ['breaks', 'nests'].map((operation) => { try { performEdit([{ operation: 'addMarker', args: { atMs: 7 } }, { operation }]); } catch (e) { return [e.code, e.operation, e.step]; } });
    OPERATIONS.delete('breaks');
    OPERATIONS.delete('nests');
    return errors;
  });
  expect(broken).toEqual([['internal', 'breaks', 1], ['badArgument', 'addMarker', 1]]);
  expect(await project(page)).toEqual(before);
});

test('several operations are one undo step and one change, with a name', async ({ page }) => {
  await open(page);
  const before = await project(page);
  const { change } = await perform(page, [
    { operation: 'addMarker', args: { atMs: 1 } }, { operation: 'addMarker', args: { atMs: 2 } }, { operation: 'renameProject', args: { name: 'B' } }
  ], { source: 'automatic', label: ['Two markers and a name', 'שתי סימניות ושם'] });
  expect(change).toMatchObject({ source: 'automatic', summary: { en: 'Two markers and a name', he: 'שתי סימניות ושם' } });
  expect(change.steps.map((s) => s.operation)).toEqual(['addMarker', 'addMarker', 'renameProject']);
  await page.evaluate(() => undo());
  expect(await project(page)).toEqual(before);
  const noName = await perform(page, [{ operation: 'addMarker', args: { atMs: 1000 } }, { operation: 'addMarker', args: { atMs: 2 } }, { operation: 'addMarker', args: { atMs: 3 } }]);
  expect(noName.change.summary.en).toMatch(/^Marker at .*, and 2 more changes$/);
  expect(noName.change.summary.he).toMatch(/ועוד 2 שינויים$/);
});

test('arguments that are wrong are refused with a clear reason, and nothing changes', async ({ page }) => {
  await open(page);
  const before = await project(page);
  const refused = [
    ['noSuchThing', {}, 'unknownOperation', null],
    ['addMarker', {}, 'missingArgument', 'atMs', '"atMs" is missing'],
    ['addMarker', { atMs: '5' }, 'badArgument', 'atMs', '"atMs" must be a whole number'],
    ['addMarker', { atMs: 1.5 }, 'badArgument', 'atMs'],
    ['addMarker', { atMs: -1 }, 'badArgument', 'atMs', 'from 0 to 86400000, not -1'],
    ['addMarker', { atMs: 5, when: 1 }, 'unknownArgument', 'when'],
    ['addMarker', null, 'badArgument', null],
    ['addMarker', [5], 'badArgument', null],
    ['updateClip', { clipId: 'scene', filter: 'sparkly' }, 'badArgument', 'filter', 'must be one of: none, '],
    ['updateClip', { clipId: 'scene', brightness: 7 }, 'badArgument', 'brightness'],
    ['updateClip', { clipId: 'scene' }, 'nothingToChange', null],
    ['updateClip', { clipId: 'scene', __proto__: null, constructor: 1 }, 'unknownArgument', 'constructor'],
    ['updateClip', { clipId: 'title', filter: 'noir' }, 'notFound', 'clipId'],
    ['updateText', { textId: 'title', color: 'red"><script>' }, 'badArgument', 'color', 'must be a color such as #FF7A1A'],
    ['updateText', { textId: 'title', color: '#12345' }, 'badArgument', 'color'],
    ['addText', { text: '', startMs: 0 }, 'badArgument', 'text', 'must not be empty'],
    ['addText', { text: 'a'.repeat(5001), startMs: 0 }, 'badArgument', 'text', 'up to 5000 characters'],
    ['addCaptions', { captions: [{ text: 'a', startMs: 0, durationMs: 500 }, { text: 'b', startMs: 0 }] }, 'missingArgument', 'captions[1].durationMs'],
    ['addCaptions', { captions: [] }, 'badArgument', 'captions'],
    ['deleteItems', { itemIds: ['scene', 'video', 'photo', 'small'] }, 'lastClip', null, 'at least one clip must stay'],
    ['moveItem', { itemId: 'scene', startMs: 500 }, 'needsIndex', 'index'],
    ['moveItem', { itemId: 'scene', index: 3 }, 'badIndex', 'index'],
    ['moveItem', { itemId: 'title', index: 1 }, 'needsStart', 'startMs'],
    ['trimItem', { itemId: 'video', edge: 'end', durationMs: 8001 }, 'tooLong', 'durationMs', 'at most 8000 ms long'],
    ['trimItem', { itemId: 'video', edge: 'start', durationMs: 8001 }, 'tooLong', 'durationMs', 'at most 8000 ms long'],
    ['trimItem', { itemId: 'title', edge: 'start', durationMs: 3501 }, 'tooLong', 'durationMs', 'at most 3500 ms long'],
    ['trimItem', { itemId: 'video', edge: 'end', durationMs: 50 }, 'badArgument', 'durationMs'],
    ['setSourceStart', { itemId: 'photo', srcStartMs: 100 }, 'noFile', 'itemId'],
    ['setSourceStart', { itemId: 'video', srcStartMs: 9950 }, 'pastTheEnd', 'srcStartMs'],
    ['splitItem', { itemId: 'video', atMs: 4050 }, 'outside', 'atMs', 'from 4100 to 9900 ms'],
    ['splitItem', { itemId: 'title', atMs: 1000 }, 'notFound', 'itemId'],
    ['cutRange', { fromMs: 500, toMs: 500 }, 'emptyRange', 'toMs'],
    ['cutRange', { fromMs: 0, toMs: 60000 }, 'lastClip', null],
    ['cutRanges', { ranges: [{ fromMs: 0, toMs: 10 }, { fromMs: 5, toMs: 5 }] }, 'emptyRange', 'ranges[1].toMs'],
    ['cutWords', { words: [{ itemId: 'video', index: 7 }] }, 'notFound', 'words[0]'],
    ['cutRange', { fromMs: 60000, toMs: 61000 }, 'pastTheEnd', 'fromMs'],
    ['addClip', { type: 'scene' }, 'missingArgument', 'scene'],
    ['addClip', { type: 'color', color: '#000', scene: 'aurora' }, 'unknownArgument', 'scene'],
    ['addClip', { type: 'video', mediaKey: 'never' }, 'unknownAsset', 'mediaKey'],
    ['addClip', { type: 'image', mediaKey: 'film' }, 'wrongAsset', 'mediaKey'],
    ['addClip', { type: 'video', mediaKey: 'film', srcStartMs: 4000, durationMs: 6001 }, 'tooLong', 'durationMs'],
    ['addClip', { type: 'color', color: '#000', startMs: 9 }, 'needsIndex', 'startMs'],
    ['setKeyframe', { clipId: 'scene', offsetMs: 4001 }, 'pastTheEnd', 'offsetMs'],
    ['removeKeyframe', { clipId: 'scene', offsetMs: 0 }, 'notFound', 'offsetMs'],
    ['addZoom', { clipId: 'scene', fromMs: 0, toMs: 500, scale: 2 }, 'tooShort', 'toMs'],
    ['setClipSpeed', { clipId: 'video', speed: 0 }, 'badArgument', 'speed'],
    ['mergeCaptions', { captionIds: ['cap1', 'cap1'] }, 'tooFew', 'captionIds'],
    ['mergeCaptions', { captionIds: ['cap1', 'cap3'] }, 'notNeighbours', 'captionIds'],
    ['setCaptionStyle', { captionIds: ['title'], color: '#000' }, 'notFound', 'captionIds'],
    ['addSound', { type: 'music' }, 'missingArgument', 'track'],
    ['addSound', { type: 'file', mediaKey: 'film' }, 'wrongAsset', 'mediaKey'],
    ['trimSilence', { soundId: 'music' }, 'noFile', 'soundId'],
    ['removeAsset', { mediaKey: 'never' }, 'unknownAsset', 'mediaKey'],
    ['setFormat', { format: '3:2' }, 'badArgument', 'format'],
    ['renameProject', { name: '   ' }, 'badArgument', 'name']
  ];
  for (const [operation, args, code, argument, text] of refused) {
    const result = await one(page, operation, args);
    expect(result, `${operation} ${JSON.stringify(args).slice(0, 90)}`).toMatchObject({ ok: false, code, argument, operation });
    expect(result.message.startsWith(`${operation}: `)).toBe(true);
    if (text) expect(result.message).toContain(text);
    expect(result.reason.he, operation).toMatch(/[א-ת]/);
  }
  expect((await perform(page, [])).code).toBe('noSteps');
  expect(await project(page)).toEqual(before);
  expect(await page.evaluate(() => state.undoStack.length)).toBe(0);
});

test('a change that changes nothing leaves no undo step and no line in the log', async ({ page }) => {
  await open(page);
  expect(await one(page, 'setFormat', { format: '9:16' })).toMatchObject({ ok: true, changed: false, change: null });
  expect(await one(page, 'replaceInCaptions', { find: 'nothing like it', replace: 'x' })).toMatchObject({ changed: false, results: [{ replaced: 0 }] });
  expect(await page.evaluate(() => [state.undoStack.length, changesOf(activeProject().id).length])).toEqual([0, 0]);
});

test('a drag is one operation from where it began: one undo step, one change, nothing adds up', async ({ page }) => {
  await open(page);
  const before = await project(page);
  const state1 = await page.evaluate(() => {
    const clip = activeProject().clips[1];
    clip.speed = 1.25; // 1 ms of the timeline is not a whole ms of the file
    clip.durationMs = 5000;
    saveProjects();
    const token = {};
    for (let ms = 4990; ms >= 3000; ms -= 7) performEdit([{ operation: 'trimItem', args: { itemId: 'video', edge: 'start', durationMs: ms } }], { gesture: token, save: false });
    let refused = null;
    try { performEdit([{ operation: 'trimItem', args: { itemId: 'video', edge: 'start', durationMs: 50000 } }], { gesture: token, save: false }); } catch (e) { refused = e.code; }
    const stillThere = clip === activeProject().clips[1]; // what holds the clip goes on with the same one
    const now = { durationMs: clip.durationMs, srcStartMs: clip.srcStartMs };
    const savedMeanwhile = JSON.parse(localStorage.getItem('novacut_projects_v96'))[0].clips[1].durationMs;
    endGesture();
    return { now, refused, stillThere, savedMeanwhile, steps: state.undoStack.length, log: changesOf(activeProject().id), saved: JSON.parse(localStorage.getItem('novacut_projects_v96'))[0].clips[1].durationMs };
  });
  const last = 4990 - 7 * Math.floor(1990 / 7);
  expect(state1).toMatchObject({ refused: 'tooLong', stillThere: true, savedMeanwhile: 5000, steps: 1, saved: last });
  expect(state1.now).toEqual({ durationMs: last, srcStartMs: 2000 + Math.round((5000 - last) * 1.25) });
  expect(state1.log).toHaveLength(1);
  await page.evaluate(() => undo());
  expect((await project(page)).clips[1]).toEqual({ ...before.clips[1], speed: 1.25, durationMs: 5000 });
  // A drag that ends where it began was no change, and another edit ends a drag.
  const after = await page.evaluate(() => {
    clearUndo();
    const count = changesOf(activeProject().id).length;
    const token = {};
    [700, 500].forEach((startMs) => performEdit([{ operation: 'moveItem', args: { itemId: 'title', startMs } }], { gesture: token }));
    endGesture();
    const nothing = [state.undoStack.length, changesOf(activeProject().id).length - count];
    performEdit([{ operation: 'moveItem', args: { itemId: 'title', startMs: 900 } }], { gesture: token });
    performEdit([{ operation: 'addMarker', args: { atMs: 1 } }], { source: 'agent' });
    performEdit([{ operation: 'moveItem', args: { itemId: 'title', startMs: 1000 } }], { gesture: token });
    endGesture();
    return { nothing, steps: state.undoStack.length, markers: activeProject().markers };
  });
  expect(after).toEqual({ nothing: [0, 0], steps: 3, markers: [1000, 5000, 1] });
});

test('undo keeps 40 steps, tells the log, and does not clear what can be redone when it runs out', async ({ page }) => {
  await open(page);
  const result = await page.evaluate(() => {
    for (let i = 0; i < 45; i++) edit('addMarker', { atMs: i });
    const kept = state.undoStack.length;
    while (undo());
    const undone = changesOf(activeProject().id).filter(c => c.undone).length;
    const markers = activeProject().markers.length;
    undo();
    while (redo());
    return { kept, undone, markers, back: activeProject().markers.length, log: changesOf(activeProject().id).map(c => c.undone || false).filter(Boolean).length };
  });
  expect(result).toEqual({ kept: 40, undone: 40, markers: 7, back: 47, log: 0 });
});

test('the log is kept after a reload, with the time and who did it, and goes with its project', async ({ page }) => {
  await open(page);
  const id = (await project(page)).id;
  const from = Date.now();
  await one(page, 'addMarker', { atMs: 100 });
  await one(page, 'renameProject', { name: 'שיעור a 12' }, { source: 'agent' });
  await one(page, 'addMarker', { atMs: 200 }, { source: 'automatic' });
  await page.evaluate(() => undo());
  await page.reload();
  const log = await page.evaluate(() => changesOf(activeProject().id));
  expect(log.map((c) => [c.source, !!c.undone])).toEqual([['user', false], ['agent', false], ['automatic', true]]);
  expect(log.every((c) => c.at >= from - 1000 && c.at <= Date.now() + 1000)).toBe(true);
  // Names are kept apart from the sentence, so they stay in order in both directions.
  expect(log[1].summary).toEqual({ en: 'Renamed the project to “\u2068שיעור a 12\u2069”', he: 'שם חדש לפרויקט: “\u2068שיעור a 12\u2069”' });
  await page.evaluate((key) => localStorage.setItem(key, '[1,{"id":"x"},{"id":"y","at":1,"source":"user","summary":{"en":"a","he":"b"},"steps":[null]}]'), 'novacut_changes_' + id);
  await page.reload();
  expect(await page.evaluate(() => changesOf(activeProject().id))).toEqual([]); // not ours: left out
  await one(page, 'addMarker', { atMs: 100 });
  page.on('dialog', (d) => d.accept());
  await page.evaluate((pid) => { returnToHome(); deleteProjects([pid], 'sure?'); }, id);
  expect(await page.evaluate((key) => localStorage.getItem(key), 'novacut_changes_' + id)).toBe(null);
});

test('nothing is changed while a video is exported', async ({ page }) => {
  await open(page);
  await one(page, 'addMarker', { atMs: 100 });
  const before = await project(page);
  const result = await page.evaluate(() => {
    exportInProgress = true;
    try { performEdit([{ operation: 'addMarker', args: { atMs: 1 } }], { source: 'agent' }); } catch (e) { return [e.code, undo()]; } finally { exportInProgress = false; }
  });
  expect(result).toEqual(['exporting', null]);
  expect(await project(page)).toEqual(before);
});

test('a project that is not open can be changed too, without touching the undo of the open one', async ({ page }) => {
  await open(page);
  const result = await page.evaluate(() => {
    const other = state.projects[1];
    performEdit([{ operation: 'renameProject', args: { name: 'Other' } }], { projectId: other.id });
    return [other.name, state.undoStack.length, changesOf(other.id).length, changesOf(activeProject().id).length];
  });
  expect(result).toEqual(['Other', 0, 1, 0]);
  expect(await perform(page, [{ operation: 'addMarker', args: { atMs: 1 } }], { projectId: 'nope' })).toMatchObject({ ok: false, code: 'noProject' });
});

test.describe('cutting time out of the video', () => {
  test('what is inside goes, what comes later moves up, and the picture and the voice stay together', async ({ page }) => {
    await open(page);
    const result = await one(page, 'cutRange', { fromMs: 5000, toMs: 7000 });
    expect(result.results[0]).toMatchObject({ fromMs: 5000, toMs: 7000, removedMs: 2000 });
    const p = await project(page);
    // The video is cut in two around the gap, and goes on 2 seconds later in its file.
    const main = p.clips.filter((c) => !c.pip);
    expect(main.map((c) => [c.name, c.startMs, c.durationMs, c.srcStartMs])).toEqual([['scene', 0, 4000, 0], ['video', 4000, 1000, 2000], ['video', 5000, 3000, 5000], ['photo', 8000, 2000, 0]]);
    expect(new Set(p.clips.map((c) => c.id)).size).toBe(p.clips.length);
    // The picture in picture began inside the cut: it loses its first two seconds.
    expect(byId(p, 'small')).toMatchObject({ startMs: 5000, durationMs: 1000 });
    expect(times(p.textLayers)).toEqual([['cap1', 0, 1000], ['cap2', 1000, 1000], ['cap3', 6000, 1000], ['title', 500, 3000]]);
    expect(times(p.shapes)).toEqual([['arrow', 4500, 500]]);
    expect(p.markers).toEqual([1000, 5000]);
    // Music goes on and is only shorter. A voice is cut where the picture is.
    expect(byId(p, 'music')).toMatchObject({ startMs: 0, durationMs: 10000 });
    const voice = p.audioTracks.filter((a) => a.mediaKey === 'speech');
    expect(voice.map((a) => [a.startMs, a.durationMs, a.srcStartMs])).toEqual([[1000, 4000, 500], [5000, 2000, 6500]]);
    // At every moment that is left, the voice is at the same moment of its file as before.
    for (const ms of [1500, 4900, 5100, 6900]) {
      const a = voice.find((v) => ms >= v.startMs && ms < v.startMs + v.durationMs);
      const originalMs = ms < 5000 ? ms : ms + 2000;
      expect(a.srcStartMs + ms - a.startMs).toBe(500 + originalMs - 1000);
    }
  });

  test('speed, reverse, keyframes and freeze frames are followed', async ({ page }) => {
    await open(page);
    const source = (p, ms) => page.evaluate((t) => {
      const c = activeProject().clips.find((x) => !x.pip && t >= x.startMs && t < x.startMs + x.durationMs);
      return [Math.round(clipSourceMs(c, t - c.startMs)), +clipPose(c, t - c.startMs).scale.toFixed(3)];
    }, ms);
    for (const extra of [{ speed: 2, durationMs: 4000 }, { reversed: true }, { reversed: true, speed: 0.5, srcStartMs: 1000 }, { freezeFrame: true }, {}]) {
      await page.evaluate((more) => {
        Object.assign(activeProject().clips[1], { speed: 1, durationMs: 6000, srcStartMs: 2000, reversed: false, freezeFrame: false }, more);
        applyMotionPreset(activeProject().clips[1], 'zoomIn');
        relayoutMainClips(activeProject());
      }, extra);
      const p = await project(page);
      const want = [await source(p, 4500), await source(p, 7000), await source(p, 7900)];
      await one(page, 'cutRange', { fromMs: 5000, toMs: 6500 });
      const got = [await source(p, 4500), await source(p, 5500), await source(p, 6400)];
      // A still picture stays one clip: its zoom is shorter, and is right at both ends.
      if (extra.freezeFrame) expect(got.map((x) => x[0])).toEqual(want.map((x) => x[0]));
      else expect(got, JSON.stringify(extra)).toEqual(want);
      await page.evaluate(() => undo());
    }
  });

  test('a piece too short to keep goes with the cut, and everything else still fits', async ({ page }) => {
    await open(page);
    const result = await one(page, 'cutRange', { fromMs: 4060, toMs: 9950 });
    expect(result.results[0]).toMatchObject({ fromMs: 4000, toMs: 10000, removedMs: 6000 });
    const p = await project(page);
    expect(times(p.clips.filter((c) => !c.pip))).toEqual([['scene', 0, 4000], ['photo', 4000, 2000]]);
    expect(byId(p, 'music').durationMs).toBe(6000);
  });

  test('deleting a clip with ripple keeps what comes after it in its place in the picture', async ({ page }) => {
    await open(page);
    await one(page, 'deleteItems', { itemIds: ['scene'], ripple: true });
    const p = await project(page);
    expect(times(p.clips)).toEqual([['video', 0, 6000], ['photo', 6000, 2000], ['small', 1000, 3000]]);
    expect(times(p.textLayers)).toEqual([['cap3', 4000, 1000]]); // the others were over the clip that is gone
    expect(p.markers).toEqual([1000]);
    await page.evaluate(() => undo());
    await one(page, 'deleteItems', { itemIds: ['scene', 'photo'], ripple: true });
    expect(times((await project(page)).clips)).toEqual([['video', 0, 6000], ['small', 1000, 3000]]);
  });
});

test('the clips of the main track can change places', async ({ page }) => {
  await open(page);
  await one(page, 'moveItem', { itemId: 'photo', index: 0 });
  expect(times((await project(page)).clips.filter((c) => !c.pip))).toEqual([['photo', 0, 2000], ['scene', 2000, 4000], ['video', 6000, 6000]]);
  await one(page, 'moveItem', { itemId: 'photo', index: 2 });
  expect(times((await project(page)).clips.filter((c) => !c.pip))).toEqual([['scene', 0, 4000], ['video', 4000, 6000], ['photo', 10000, 2000]]);
});

test('a split video goes on without a jump, also in reverse and at another speed', async ({ page }) => {
  await open(page);
  for (const extra of [{}, { reversed: true }, { speed: 2, durationMs: 4000 }, { reversed: true, speed: 2, durationMs: 4000 }]) {
    const jump = await page.evaluate((more) => {
      const c = activeProject().clips[1];
      Object.assign(c, { speed: 1, durationMs: 6000, srcStartMs: 2000, reversed: false }, more);
      const sourceAt = (ms) => { const x = activeProject().clips.find((k) => !k.pip && ms >= k.startMs && ms < k.startMs + k.durationMs); return clipSourceMs(x, ms - x.startMs); };
      const ms = [4100, 5400, 5600, 7800];
      const before = ms.map(sourceAt);
      performEdit([{ operation: 'splitItem', args: { itemId: 'video', atMs: 5500 } }]);
      const after = ms.map(sourceAt);
      undo();
      return before.map((v, i) => v - after[i]);
    }, extra);
    expect(jump, JSON.stringify(extra)).toEqual([0, 0, 0, 0]);
  }
});

test('words are replaced in Hebrew, English and mixed captions, whole words only when asked', async ({ page }) => {
  await open(page);
  // Only the words count here: whether the longer one still fits in the line depends on the machine's text rendering by a hair.
  const texts = async () => (await project(page)).textLayers.filter((l) => l.caption).map((l) => l.text.replace(/\n/g, ' '));
  await page.evaluate(() => edit('addCaptions', { captions: [
    { text: 'הרב כהנא, הרב כהן ו־USA 2027', startMs: 20000, durationMs: 500 }, { text: 'um', startMs: 21000, durationMs: 500 }, { text: 'So, um, a $5 (test)', startMs: 22000, durationMs: 500 }
  ] }));
  await one(page, 'replaceInCaptions', { find: 'כהן', replace: 'קאהן', wholeWords: true });
  expect((await texts())[3]).toBe('הרב כהנא, הרב קאהן ו־USA 2027');
  await one(page, 'replaceInCaptions', { find: 'כה', replace: '$&$1', wholeWords: true });
  expect((await texts())[3]).toContain('כהנא');
  await one(page, 'replaceInCaptions', { find: '$5 (test)', replace: '$& .*' }); // signs are only signs
  expect((await texts())[5]).toBe('So, um, a $& .*');
  const gone = await one(page, 'replaceInCaptions', { find: 'um', replace: '', wholeWords: true });
  expect(gone.results[0]).toEqual({ replaced: 2, removed: 1 });
  expect((await texts()).slice(-1)).toEqual(['So, a $& .*']);
  const closed = { 'um, yes': 'yes', 'yes um': 'yes', 'I um um think': 'I think', 'Wait, um.': 'Wait.', 'drum': 'drum', 'זה אה um, טוב': 'זה אה, טוב' };
  expect(await page.evaluate((all) => all.map((text) => {
    const { results: [{ captionIds: [id] }] } = edit('addCaptions', { captions: [{ text, startMs: 30000, durationMs: 500 }] });
    edit('replaceInCaptions', { find: 'um', replace: '', wholeWords: true, captionIds: [id] });
    return activeProject().textLayers.find((l) => l.id === id).text;
  }), Object.keys(closed))).toEqual(Object.values(closed));
  await one(page, 'replaceInCaptions', { find: 'usa', replace: 'x', matchCase: true });
  expect((await texts())[3]).toContain('USA');
});

test('every argument is described for an agent, and every field has a name in the summaries', async ({ page }) => {
  await open(page);
  const gaps = await page.evaluate(() => {
    const out = [];
    OPERATIONS.forEach((op) => {
      const schema = inputSchema(op);
      if (!op.about) out.push(op.name);
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(op.name)) out.push(op.name + ': not a name for a tool');
      if (/titleHe|"optional"/.test(JSON.stringify(schema))) out.push(op.name + ': not plain JSON Schema');
      Object.entries(schema.properties).forEach(([key, s]) => { if (!s.description) out.push(`${op.name}.${key}`); });
    });
    [CLIP_FIELDS, POSE_FIELDS, TEXT_LOOK_FIELDS, SHAPE_FIELDS, SOUND_FIELDS].forEach((fields) => Object.keys(fields).forEach((key) => {
      const word = FIELD_WORDS[key];
      if (!word || (!Array.isArray(word) && ['en', 'he'].some((lang) => !I18N[lang][word]))) out.push('no word for ' + key);
    }));
    return out;
  });
  expect(gaps).toEqual([]);
});

test('a long project stays quick to edit', async ({ page }) => {
  await open(page);
  const ms = await page.evaluate(() => {
    // An hour and a half of a class, with a caption every three seconds.
    performEdit([{ operation: 'addCaptions', args: { captions: Array.from({ length: 1800 }, (_, i) => ({ text: `כתובית מספר ${i} with some English`, startMs: 15000 + i * 3000, durationMs: 2900 })) } }]);
    const time = (run) => { const from = performance.now(); run(); return performance.now() - from; };
    const token = {};
    const drag = Array.from({ length: 30 }, (_, i) => time(() => performEdit([{ operation: 'moveItem', args: { itemId: 'title', startMs: 100 + i } }], { gesture: token, save: false })));
    endGesture();
    return { drag: drag.sort((a, b) => a - b)[15], cut: time(() => performEdit([{ operation: 'cutRange', args: { fromMs: 20000, toMs: 21000 } }])) };
  });
  console.log(`a step of a drag: ${ms.drag.toFixed(1)} ms, a cut: ${ms.cut.toFixed(1)} ms`);
  expect(ms.drag).toBeLessThan(60);
  expect(ms.cut).toBeLessThan(600);
});
