/********************************************************************
 * TOOLS FOR AN AGENT OUTSIDE THE BROWSER: what window.novacut can do, each with a name, a description and its
 * arguments. agent-link.js lets a program on this computer call them, and mcp/tools.json is the same list for it
 * (made by `npm run build:mcp`, and a test compares the two).
 ********************************************************************/
const AGENT_ANSWER_MAX = 60000; // letters of a list in one answer. The rest is asked for with fromMs
const AGENT_WAIT_MAX = 50000;   // programs give up on a tool after about a minute
const SPAN = { fromMs: optional(ARG.ms('From this moment of the video. The start if not given')), toMs: optional(ARG.ms('Up to this one. The end if not given')) };
const WAIT = optional(ARG.whole(0, AGENT_WAIT_MAX, 'How long to wait for it, in milliseconds. 45000 if not given'));
const STEP = ARG.object({ operation: ARG.text(60, 'The name of one of the editing tools'), args: { type: 'object', properties: {}, anything: true, description: 'Its arguments' } });
const NOTE_OF = optional(ARG.id('The note of the person that this is for, if it is: then it can only change what is there'));
const PLAN_OF = optional(ARG.id('The approved plan that this belongs to, if it does'));

/** As many of a list as fit in one answer, and where to go on from. */
function fitting(name, items) {
  let size = 0;
  const n = items.findIndex((x) => { size += JSON.stringify(x).length + 1; return size > AGENT_ANSWER_MAX; });
  return n < 1 ? { [name]: items } : { [name]: items.slice(0, n), more: items.length - n, goOnFromMs: items[n].startMs };
}

/** What is said, in lines of a sentence or a few seconds: [{ startMs, endMs, text }]. */
function spokenLines(words) {
  const out = [];
  words.forEach((w) => {
    const last = out[out.length - 1];
    if (last && !last.ends && w.startMs - last.endMs < 1200 && w.startMs - last.startMs < 15000) {
      last.text += ` ${w.text}`;
      last.endMs = w.endMs;
    } else out.push({ startMs: w.startMs, endMs: w.endMs, text: w.text });
    out[out.length - 1].ends = endsSentence(w);
  });
  return out.map(({ ends, ...line }) => line);
}

/** One moment of the video as it will be exported, on a canvas whose short side is `shortSide` pixels. Nothing in the editor moves. */
async function pictureAt(p, timeMs, shortSide) {
  const still = { clips: stillMediaOf(p), audioTracks: [] };
  await Promise.all([loadProjectMedia(still), loadTitleFonts(p)]);
  const canvas = document.createElement('canvas');
  const scale = exportScale(p, shortSide);
  const size = previewSize(p);
  const videos = visibleClips(p, timeMs).filter(({ c }) => c.type === 'video');
  const now = new Map();
  const open = [];
  const ME = videos.length ? await loadMediaEngine() : null;
  const files = ME && openClipFiles(ME, p);
  try {
    for (const { c, localMs } of videos) {
      const input = await files.inputOf(c);
      if (!input) continue;
      const all = clipPictures(ME, input, c, [clipSourceMs(c, localMs)], size.w * scale, size.h * scale);
      open.push(all);
      const { value } = await all.next();
      if (value) now.set(c.id, value.canvas);
    }
    await outlinesReady(p, visibleClips(p, timeMs));
    if (exportInProgress) fail('exporting', 'a video is being exported. Try again when it is done', 'מתבצע ייצוא של וידאו. נסו שוב כשיסתיים');
    exportPictures = now;
    try { renderPreviewFrame({ project: p, canvas, clean: true, scale, timeMs }); } finally { exportPictures = null; }
    return canvas;
  } finally {
    for (const all of open) await all.return().catch(() => {});
    if (files) await files.close();
  }
}

let agentExport = null; // { status: 'working' | 'done' | 'failed' | 'cancelled', share, files: [{ fileName, sizeBytes, format, places, path }] }
const agentExportWaiters = new Set();

/** Starts an export in the export dialog, where the person sees it and can cancel it. */
function exportForAgent({ quality = '1080p', mp4 = true, fps = 30, places = [], fit }) {
  if (!document.getElementById('modalBackdrop').classList.contains('hidden') || exportInProgress) fail('busy', 'the person has a dialog open. Try again in a moment', 'יש חלון פתוח בעורך. נסו שוב עוד רגע');
  if (!activeProject().clips.length) fail('noClips', 'the project has no clips', 'אין קליפים בפרויקט');
  agentExport = { status: 'working', share: 0 };
  const mine = agentExport;
  const project = activeProject();
  openExportModal({
    quality, mp4, fps: Number(fps), places: [...new Set(places)], fit,
    onProgress: (share) => { mine.share = share; },
    onEnd: async (status, made = []) => {
      mine.files = [];
      mine.made = made;
      mine.projectName = project.name;
      mine.durationMs = videoDurationMs(project);
      for (const { video, fileName, format, places: list } of made) mine.files.push({ fileName, sizeBytes: video.size, format, ...(list.length ? { places: list } : {}), path: await saveForAgent(video, fileName).catch(() => null) });
      mine.status = status;
      agentExportWaiters.forEach(look => look());
    }
  });
  return exportState();
}

function exportState() {
  const { status, share, files = [] } = agentExport || fail('noExport', 'no export was started', 'לא התחיל ייצוא');
  const shown = files.map(({ path, ...file }) => ({ ...file, ...(path ? { path } : { note: 'The file is in the downloads of the browser.' }) }));
  return { status, percent: Math.round(status === 'done' ? 100 : share * 100), ...shown[0], ...(shown.length > 1 ? { files: shown } : {}) };
}

/**
 * name -> { about, args, reads, run(args) }. `reads` marks what changes nothing. Every operation is a tool too (see agentTools()).
 * run answers as window.novacut does, and may add `picture`, which is sent as an image.
 */
const AGENT_TOOLS = {
  summary: { about: 'The open project: its length, files, tracks, clips, texts, sounds, and the standing rules of the person. Start here. Times are in milliseconds of the video.', reads: true, run: () => window.novacut.summary() },
  transcript: {
    about: 'What is said in the video, with times. It has to be transcribed first, by the person, under Captions. words: true gives each word, with its index for cutWords.', reads: true,
    args: { ...SPAN, words: optional(ARG.flag('Each word by itself. Lines if not given')) },
    run({ words, ...span }) {
      const found = window.novacut.transcript(span);
      return found.ok ? { ok: true, ...(words ? fitting('words', found.words) : fitting('lines', spokenLines(found.words))) } : found;
    }
  },
  captions: {
    about: 'The captions in full, with their ids.', reads: true, args: SPAN,
    run(span) { const found = window.novacut.captions(span); return found.ok ? { ok: true, ...fitting('captions', found.captions) } : found; }
  },
  names: { about: 'How the person spells names and terms. Keep to it in everything you write.', reads: true, run: () => window.novacut.names() },
  proofread: { about: 'Where those names are spelled otherwise in the captions, ready for correctCaptions.', reads: true, run: () => window.novacut.proofread() },
  rules: { about: 'The standing rules of the person, which hold in everything you do. An edit that breaks a checked one is refused.', reads: true, run: () => window.novacut.rules() },
  findPauses: { about: 'Pauses in the speech, ready for cutRanges. Cuts nothing.', reads: true, args: FIND_PAUSES, run: (args) => window.novacut.findPauses(args) },
  findFillers: { about: 'Hesitations and words said twice, ready for cutRanges. Cuts nothing. What is not `sure` may be said on purpose.', reads: true, args: FIND_FILLERS, run: (args) => window.novacut.findFillers(args) },
  findZooms: { about: 'Sentences said with force, as arguments for addZoom.', reads: true, args: { style: optional(ARG.choice(Object.keys(ZOOM_STYLES), 'How often, and how near')) }, run: (args) => window.novacut.findZooms(args) },
  findMoments: {
    about: 'Parts of a talk that may stand alone, found by how they are said. It does not understand them: read the transcript, and bring your own to makeClip when you find better ones. Each has a title, its strongest sentence (hook), how it ends, and why it was picked.', reads: true,
    args: { length: optional(ARG.choice(Object.keys(MOMENT_LENGTHS), 'short: 12 to 30 seconds, usual: 25 to 60, long: 55 to 150')), count: optional(ARG.whole(1, 20, 'The most to find. 8 if not given')) },
    async run(args) {
      if (!spokenWords(activeProject()).length) fail('noTranscript', 'nothing that is heard has a transcript: the person has to have it written first, under Captions', 'אין תמלול');
      await measureLevels(activeProject()).catch(() => {});
      return { ok: true, moments: findMoments(activeProject(), args) };
    }
  },
  makeClip: {
    about: 'Makes a new project of one part of the open one, which stays as it is: vertical, with the speaker in the frame, without pauses and hesitations, with captions, zooms, a cover and the text of a post. Keep the point and its conclusion inside. Start and end between sentences. hookFromMs and hookToMs are a sentence of the part that is strong enough to open with.',
    args: {
      fromMs: ARG.ms('Where the part starts'), toMs: ARG.ms('Where it ends'), title: ARG.text(100, 'Its title, in the language of the talk, true to what is said'),
      hookFromMs: optional(ARG.ms('Where the sentence to open with starts')), hookToMs: optional(ARG.ms('Where it ends')), post: optional(ARG.text(5000, 'The text of the post')),
      question: optional(ARG.text(300, 'A question that is asked in the talk, for a card at the beginning')), viewerQuestion: optional(ARG.text(300, 'A question that a viewer really sent, given to you by the person. Never your own')),
      pace: optional(ARG.choice(Object.keys(AUTO_PACES), 'fast if not given')), format: optional(ARG.choice(FORMATS.map(([w, h]) => ratioString(w, h)), '9:16 if not given'))
    },
    async run({ question, viewerQuestion, pace, format, ...moment }) {
      const p = activeProject();
      if (moment.toMs - moment.fromMs < 3000 || moment.fromMs >= videoDurationMs(p)) fail('emptyRange', 'the part must be at least 3 seconds long, and inside the video', 'הקטע קצר מדי, או מחוץ לסרטון', 'toMs');
      await measureLevels(p).catch(() => {});
      const text = viewerQuestion || question;
      if (text) noHandles(text);
      const made = await makeClip(p, { ...moment, toMs: Math.min(moment.toMs, videoDurationMs(p)) }, { pace, format, card: text ? { text, from: viewerQuestion ? 'viewer' : 'talk' } : null });
      if (!made) fail('storageFull', 'there is no room for another project in this browser', 'אין מקום לעוד פרויקט');
      showToast(`${t('by_agent')}: ${t('clipMade')}`);
      return { ok: true, project: { id: made.id, name: made.name, durationMs: videoDurationMs(made) }, note: 'It is a new project in the list of projects. The open project did not change.' };
    }
  },
  followSpeaker: {
    about: 'Changes the shape of the picture and moves every clip so that the speaker stays in it, like a camera operator: still while they are still, gliding when they move, jumping where the camera was changed. It looks for faces on this device, which takes a while for a long recording. It is one change that can be undone, made of ordinary keyframes.',
    args: {
      format: optional(ARG.choice(FORMATS.map(([w, h]) => ratioString(w, h)), 'The new shape. As it is if not given')),
      follow: optional(ARG.choice(['main', 'left', 'right'], 'Whom: the largest face that is there the longest, or the one on the left or on the right. main if not given')),
      zoom: optional(ARG.number(1, 3, 'How much closer than filling the frame. 1 if not given')), clipIds: optional(ARG.list(ARG.id('A clip'), 2000, 'Only these clips', 1))
    },
    async run(how) {
      if (longWorkNow) fail('busy', 'the editor is listening or looking at a video. Try again when it is done', 'העורך באמצע עבודה אחרת. נסו שוב כשתסתיים');
      const p = activeProject();
      if (!followable(p).length) fail('noClips', 'the main track has no photos or videos', 'אין ברצועה הראשית תמונות או סרטונים');
      try {
        await loadVision('faces');
        const { steps, clips, without } = await followSteps(p, how);
        if (state.projects.find(x => x.id === p.id) !== p || activeProject() !== p) fail('closed', 'another project was opened meanwhile', 'נפתח בינתיים פרויקט אחר');
        return { ...window.novacut.batch(steps, { en: 'Followed the speaker', he: 'מעקב אחרי הדובר' }), clips, clipsWithoutAFace: without };
      } finally { VisionEngine.stop(); }
    }
  },
  cutOutPeople: {
    about: 'Looks at the recordings in which a person has to be told from the background: after setBackground, or for a text that is behind the speaker. It works on this device, about two to five times as long as the video is, and does not change the project. What was looked at before is not looked at again.',
    args: {},
    async run() {
      if (longWorkNow) fail('busy', 'the editor is listening or looking at a video. Try again when it is done', 'העורך באמצע עבודה אחרת. נסו שוב כשתסתיים');
      const p = activeProject();
      const clips = await clipsNotCutOut(p);
      if (clips.length) await runCutOut(p);
      const left = await clipsNotCutOut(p);
      return { ok: true, looked: clips.length - left.length, needed: clipsToCutOut(p).length, left: left.map(c => c.id) };
    }
  },
  styles: {
    about: 'The looks that the person saved from videos they liked. `steps` give the open project that look, ready for the tool batch. `house` marks their house style: use it unless they say otherwise.', reads: true,
    run() {
      const { list, house } = readStyles();
      return { ok: true, styles: list.map(x => ({ name: x.name, house: x.id === house, steps: styleSteps(activeProject(), x.look) })) };
    }
  },
  voices: {
    about: 'The voices that can read a text aloud, for narrate. Each reads Hebrew and English. `own` are voices that the person made of their own. `ready` says whether what it needs is on this device: if not, the person has to download it, in Audio, Narration from text.', reads: true,
    run: async () => {
      const here = { voice: await ModelStore.has('voice'), tone: await ModelStore.has('tone') };
      return { ok: true, voices: [...LIBRARY_VOICES.map(id => ({ id, name: voiceName(id), about: t('sayKind_' + id) })), ...ownVoices().map(v => ({ id: v.id, name: v.name, own: true }))].map(v => ({ ...v, ready: modelsOfVoice(v.id).every(m => here[m]) })) };
    }
  },
  narrate: {
    about: 'Reads a text aloud in Hebrew or English, on this device, and puts it on the timeline with the time of its words, ready for captionSpeech. noa reads a minute of speech in about ten seconds. The other voices take about as long as they speak, and twice that on a slow device: give them a long text in parts. Write numbers as digits, and English words in Latin letters: it reads them right. It is one change that can be undone.',
    args: {
      text: ARG.text(NARRATION_MAX, 'What to say. A new line is a longer rest'), voice: optional(ARG.text(70, 'The id of a voice, from voices. noa if not given')), pace: optional(ARG.number(PACE.min, PACE.max, 'How fast. 1 is the usual pace')),
      startMs: optional(ARG.ms('Where it starts. 0 if not given')), soundId: optional(ARG.id('A narration that is on the timeline: this takes its place'))
    },
    async run({ voice = READER, ...how }) {
      if (longWorkNow) fail('busy', 'the editor is listening or looking at a video. Try again when it is done', 'העורך באמצע עבודה אחרת. נסו שוב כשתסתיים');
      if (!voiceKnown(voice)) fail('unknownVoice', `there is no voice with the id "${voice}"`, 'אין קול כזה', 'voice');
      const p = activeProject();
      if (how.soundId) soundOf(p, { soundId: how.soundId });
      for (const id of modelsOfVoice(voice)) if (!await ModelStore.has(id)) fail('noModel', 'this voice is not on the device yet. Ask the person to download it: Audio, Narration from text', 'הקול הזה עוד לא במכשיר. אפשר להוריד אותו בשמע, קריינות מטקסט');
      if (longWorkNow) fail('busy', 'the editor is listening or looking at a video. Try again when it is done', 'העורך באמצע עבודה אחרת. נסו שוב כשתסתיים');
      let made = null;
      let done = null;
      await longWork(p, t('narrationTitle'), (problem) => { closeModal(); if (problem) showToast(problem); }, async (now) => {
        made = await narrationSteps(p, { voice, ...how }, now);
        if (activeProject() !== p) fail('closed', 'another project was opened meanwhile', 'נפתח בינתיים פרויקט אחר');
        done = window.novacut.batch(made.steps, { en: made.label[0], he: made.label[1] });
        return null;
      });
      if (!done && made) deleteUnusedMediaKey(made.mediaKey);
      if (!done) fail('notDone', 'the text could not be read', 'לא היה אפשר להקריא את הטקסט');
      return { ...done, durationMs: made.durationMs };
    }
  },
  brands: {
    about: 'The brand kits of the person, one for each client: names, colors, letters, and what is on the end slide. Give one to the video with applyBrand.', reads: true,
    run: () => ({ ok: true, inUse: state.brand.id, ofThisVideo: (activeProject().brand || {}).id || null, brands: state.brands.map(({ logoKey, logoShape, logoCorner, logoSize, ...kit }) => ({ ...kit, logo: logoKey ? logoCorner : 'none' })) })
  },
  measureVoice: { about: 'Listens to a recording and says how to clean its voice: `settings` are the arguments for cleanVoice.', reads: true, args: MEASURE_VOICE, run: (args) => window.novacut.measureVoice(args) },
  findStock: { about: 'Looks for free films and pictures on Wikimedia Commons. The words of the search go there.', reads: true, outside: true, args: FIND_STOCK, run: (args) => window.novacut.findStock(args) },
  getStock: { about: 'Brings a file that findStock found, and answers with `steps` for the tool batch, which lay it over the video with its credit.', outside: true, args: GET_STOCK, run: (args) => window.novacut.getStock(args) },
  coverIdeas: {
    about: 'For the cover of the video: the moments with the sharpest pictures, the best first, and titles from what is said in it. `steps` keep the best of them, ready for the tool batch. To see it, call picture with cover.', reads: true,
    async run() {
      const p = activeProject();
      const moments = (await sharpMoments(p)).slice(0, 5);
      const titles = coverTitles(p);
      return { ok: true, moments, titles, designs: COVER_DESIGNS, steps: [{ operation: 'setPost', args: { ...(titles[0] ? { title: titles[0] } : {}), coverAtMs: moments[0] || 0 } }] };
    }
  },
  picture: {
    about: 'One moment of the video as it will look when exported. Only if the person allowed pictures.', reads: true,
    args: { atMs: ARG.ms('The moment'), cover: optional(ARG.flag('The cover instead, with its title. False if not given')), notes: optional(ARG.flag('With the marks of the notes at that moment. False if not given')), size: optional(ARG.whole(120, 1080, 'The short side in pixels. 480 if not given')) },
    async run({ atMs, cover, notes, size = 480 }) {
      if (!agentMaySee()) fail('notAllowed', 'the person did not allow pictures of the video. They can, in the editor: the robot button at the top', 'אין הרשאה לראות תמונות מהווידאו');
      const canvas = cover ? await coverPicture(activeProject(), cleanPost(activeProject().post), size) : await pictureAt(activeProject(), Math.min(atMs, Math.max(0, videoDurationMs(activeProject()) - 1)), size);
      if (notes && !cover) {
        const ctx = canvas.getContext('2d');
        const drawn = previewSize(activeProject());
        ctx.setTransform(canvas.width / drawn.w, 0, 0, canvas.height / drawn.h, 0, 0);
        drawNotes(ctx, activeProject(), atMs, drawn.w, drawn.h);
      }
      return { ok: true, atMs, width: canvas.width, height: canvas.height, picture: { mimeType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.82).split(',')[1] } };
    }
  },
  proposePlan: {
    about: 'Shows the person what you want to do, in plain words and in their language, and lets them approve each step. Needed before a large edit: one that cuts out much or touches many things. Give each step its operations where you can: the editor does them as soon as they are approved. Then call planStatus.',
    args: PLAN, run: (args) => window.novacut.proposePlan(args)
  },
  planStatus: { about: 'How the plan stands. Waits for the answer of the person. Call it again while the status is waiting.', reads: true, args: { plan: ARG.id('The plan'), waitMs: WAIT }, run: ({ plan, waitMs = 45000 }) => window.novacut.plan({ plan, waitMs }) },
  batch: {
    about: 'Does several editing tools as one change: all of them, or none if one can\'t be done.',
    args: { steps: ARG.list(STEP, 200, 'The steps, in order'), label: optional(ARG.object({ en: ARG.text(200, 'What they do together, in English'), he: ARG.text(200, 'And in Hebrew') })), plan: PLAN_OF, note: NOTE_OF },
    run: ({ steps, label, plan, note }) => window.novacut.batch(steps, label, plan, note)
  },
  notes: {
    about: 'What the person marked on the picture and sent: when, where (area, in parts of the picture), what is under the mark, and what should be different. For each, edit with its id as `note`, and then call answerNote. Waits for some if there are none.', reads: true,
    args: { waitMs: WAIT }, run: ({ waitMs = 0 }) => window.novacut.notes({ waitMs })
  },
  script: {
    about: 'The script that the person reads from the teleprompter, and the takes that were recorded of it. Write it with setScript.', reads: true,
    run: () => { const p = activeProject(); return { script: p.script || '', takes: takesOf(p).map(({ id, slot, mediaKey, startMs, durationMs }) => ({ id, slot, mediaKey, startMs, durationMs, used: isTakeUsed(p, takesOf(p).find(x => x.id === id)) })) }; }
  },
  changes: { about: 'What was done to the project and by whom, the last first.', reads: true, args: { limit: optional(ARG.whole(1, CHANGES_KEPT, 'How many. 20 if not given')) }, run: ({ limit }) => window.novacut.changes(limit) },
  takeBack: { about: 'Takes back one change of yours and leaves everything that came after.', args: { change: ARG.id('The id of the change, from changes') }, run: ({ change }) => window.novacut.takeBack(change) },
  undo: { about: 'Undoes the last change, if it was yours.', run: () => window.novacut.undo() },
  redo: { about: 'Does again what was undone last.', run: () => window.novacut.redo() },
  exportVideo: {
    about: 'Makes the video file. The person sees it in the editor and can cancel. Answers at once: then call exportStatus. Ask before you call this.',
    args: { quality: optional(ARG.choice(['720p', '1080p', '4K'], '1080p if not given')), mp4: optional(ARG.flag('MP4. False gives what this browser does best. True if not given')), fps: optional(ARG.choice(['30', '60'], 'Frames per second. 30 if not given')),
      places: optional(ARG.list(ARG.choice(Object.keys(PLACES), 'Where it goes'), 7, 'Where it goes: one file for each shape that they need, such as youtube and reel for 16:9 and 9:16 together. The project as it is if not given')),
      fit: optional(ARG.choice(EXPORT_FITS, 'How the picture goes into another shape than that of the project. blur if not given')) },
    run: (args) => ({ ok: true, ...exportForAgent(args) })
  },
  queuePost: {
    about: 'Puts a file of your last export in the publishing queue of the person, with its title and its text. Nothing is published: the person looks at it and approves it, or not. Hashtags and links go in the text.',
    args: {
      network: ARG.choice(Object.keys(NETWORKS), 'Where it should go'), format: optional(ARG.choice(FORMATS.map(([w, h]) => ratioString(w, h)), 'Which file, if there were several. The first if not given')),
      title: optional(ARG.text(255, 'The title. YouTube takes up to 100 characters. Instagram and TikTok have none')), text: optional(ARG.text(5000, 'The description, or the text of the post'))
    },
    async run({ network, format, title = '', text = '' }) {
      const made = agentExport && agentExport.status === 'done' ? agentExport.made : [];
      const file = format ? made.find(x => x.format === format) : made[0];
      if (!file) fail('noExport', 'there is no finished export with this file. Call exportVideo first', 'אין ייצוא שהסתיים עם הקובץ הזה');
      const post = await addPost({ ...file, projectName: agentExport.projectName, durationMs: agentExport.durationMs, network, title, text, by: 'agent' });
      if (!post) fail('storageFull', 'the browser has no room left', 'אין מקום בדפדפן');
      return { ok: true, post: post.id, status: 'waiting', note: 'It waits for the person, who approves it under Publishing.' };
    }
  },
  posts: {
    about: 'The publishing queue, and the videos that are out with how they did: views that were counted, against what is usual for this person. ideas is what their better videos have in common, or how many videos are missing before that can be said. Only the person can approve, publish and remove.', reads: true,
    run() {
      const all = publishedVideos();
      const day = (ms) => (ms ? new Date(ms).toISOString() : null);
      return {
        ok: true, waiting: readPosts().filter(x => x.status !== 'published').map(x => ({ id: x.id, network: x.network, status: x.status, title: x.title, text: x.text, format: x.format, ...(x.at ? { at: day(x.at) } : {}) })),
        published: all.slice(0, 100).map((x) => { const { state: result, ...r } = howItDid(x, all); return { network: x.network, title: x.title, publishedAt: day(x.publishedAt), durationMs: x.durationMs, ...(x.url ? { url: x.url } : {}), result, ...r }; }), ideas: whatWorked(all)
      };
    }
  },
  exportStatus: {
    about: 'How far the export is, and where the file is when it is done. Waits for it.', reads: true, args: { waitMs: WAIT },
    async run({ waitMs = 45000 }) {
      exportState();
      if (agentExport.status === 'working' && waitMs) {
        await new Promise((resolve) => {
          const end = () => { agentExportWaiters.delete(end); clearTimeout(timer); resolve(); };
          const timer = setTimeout(end, waitMs);
          agentExportWaiters.add(end);
        });
      }
      return { ok: true, ...exportState() };
    }
  }
};

/** All tools as they are described to a program: { name, description, inputSchema, annotations }. */
function agentTools() {
  const own = Object.entries(AGENT_TOOLS).map(([name, { about, args = {}, reads, outside }]) => ({
    name, description: about, inputSchema: inputSchema({ args }), annotations: { readOnlyHint: !!reads, destructiveHint: false, openWorldHint: !!outside }
  }));
  const edits = [...OPERATIONS.values()].filter(op => !op.byPerson).map(op => ({
    name: op.name, description: op.about, inputSchema: inputSchema({ args: { ...op.args, plan: PLAN_OF, note: NOTE_OF } }), annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }));
  return own.concat(edits);
}

/** Calls a tool by its name. Always answers: { ok: true, … } or { ok: false, error }. */
async function callAgentTool(name, args = {}) {
  try {
    if (!ARGUMENT_TYPES.object[0](args)) fail('badArgument', 'the arguments must be an object', 'הארגומנטים צריכים להיות אובייקט');
    if (Object.hasOwn(AGENT_TOOLS, name)) {
      if (state.view !== 'editor') fail('notOpen', 'no project is open: ask the person to open one in the editor', 'אין פרויקט פתוח בעורך');
      const tool = AGENT_TOOLS[name];
      checkFields(tool.args || {}, args);
      return await tool.run(args);
    }
    const { plan, note, ...rest } = args;
    const done = window.novacut.batch([{ operation: name, args: rest }], undefined, plan, note);
    return done.ok ? { ok: true, changed: done.changed, result: done.results[0], change: done.change && done.change.id } : done;
  } catch (e) {
    if (!(e instanceof OperationError)) console.error('NovaCut: agent tool failed', name, e);
    const { code, message, argument } = e instanceof OperationError ? e : new OperationError('internal', 'something went wrong', 'משהו השתבש');
    return { ok: false, error: { code, message, ...(argument ? { argument } : {}) } };
  }
}
