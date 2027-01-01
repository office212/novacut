/********************************************************************
 * CLIPS FROM A TALK: parts of a long recording that stand alone, each a video of its own.
 *
 * They are found on this device, by how things are said: a question, a turn, a stressed sentence, a conclusion, a
 * pause, and words that lean on what came before. It doesn't know what is true or important, so each one says why it
 * was picked, and an agent that reads the transcript can bring its own.
 ********************************************************************/
const MOMENT_LENGTHS = { short: [12000, 30000], usual: [25000, 60000], long: [55000, 150000] };
const HOOK_LONGEST_MS = 9000;

// Words that begin, turn or close a thought, as they are said. Whole words only.
const MOMENT_CUES = {
  question: { he: 'למה|מדוע|איך|האם|מה הסיבה|מי אמר|מה קורה אם|מה עושים', en: 'why|how|what if|what happens|who said|have you ever', es: 'por qué|cómo|qué pasa si', fr: 'pourquoi|comment|que se passe', de: 'warum|wieso|wie kann|was passiert' },
  turn: {
    he: 'דווקא|להפך|ההפך|בניגוד|הטעות|טעות|הסוד|האמת היא|אף אחד לא|רוב האנשים|חידוש|מפתיע|לא נכון|הבעיה היא', en: 'actually|the truth|the opposite|nobody|no one|most people|mistake|secret|surprising|the problem is|wrong',
    es: 'en realidad|la verdad|al contrario|nadie|la mayoría|error|secreto|el problema es', fr: 'en fait|la vérité|au contraire|personne ne|la plupart|erreur|secret|le problème', de: 'eigentlich|die wahrheit|im gegenteil|niemand|die meisten|fehler|geheimnis|das problem'
  },
  address: { he: 'תחשבו|תחשוב|דמיינו|תדמיינו|שימו לב|תשימו לב|בואו', en: 'imagine|think about|listen|look at|you need to|let me tell you', es: 'imagina|piensa|fíjate|mira', fr: 'imaginez|pensez|écoutez|regardez', de: 'stell dir|denk mal|hör zu|stellt euch' },
  closing: {
    he: 'המסקנה|לסיכום|בסופו של דבר|בסוף|לכן|הנקודה היא|זאת אומרת|כלומר|וזה הסוד|זה היסוד|ללמדנו|למדנו', en: 'the point is|in the end|that is why|that\'s why|which means|so remember|bottom line|the lesson|in conclusion|therefore',
    es: 'la conclusión|al final|por eso|es decir|en resumen|la lección', fr: 'la conclusion|au final|c\'est pourquoi|c\'est-à-dire|en résumé|la leçon', de: 'das fazit|am ende|deshalb|das heißt|zusammengefasst|die lehre'
  },
  // At the beginning: it can't be understood without what came before.
  leaning: {
    he: 'וזה|והוא|והיא|והם|ולכן|ואז|אז|אבל|הוא|היא|הם|הן|זה|זאת|כי|וכן|וגם|לכן|כמו שאמרנו|כמו שאמרתי|ככה|ועל זה|שם', en: 'and|but|so|then|because|he|she|it|they|this|that|these|those|which|as i said|like i said|there',
    es: 'y|pero|entonces|porque|él|ella|eso|esto|ellos|como dije', fr: 'et|mais|donc|alors|parce que|il|elle|ils|elles|ça|cela|comme je', de: 'und|aber|also|dann|weil|er|sie|es|das|diese|wie gesagt'
  },
  next: { he: 'עכשיו|נעבור|הדבר הבא|שאלה נוספת|הנקודה הבאה|דבר שני', en: 'now|next|let\'s move on|another thing|secondly', es: 'ahora|pasemos|otra cosa', fr: 'maintenant|passons|autre chose', de: 'jetzt|weiter|nächster punkt' }
};
const momentCues = new Map(); // 'kind/language' -> RegExp

const plainText = (words) => ` ${words.map(w => bareWord(w.text).toLowerCase()).filter(Boolean).join(' ')} `;

/** Whether a text has one of the words of a kind in it, or begins with one. */
function hasCue(kind, language, text, atStart = false) {
  const key = `${kind}/${language}/${atStart}`;
  if (!momentCues.has(key)) {
    const list = MOMENT_CUES[kind][language];
    // In Hebrew a word can have "and", "that" or "the" in front of it, as a letter.
    momentCues.set(key, list ? new RegExp(`${atStart ? '^' : ''} ${language === 'he' && !atStart ? '[ושה]{0,2}' : ''}(?:${list}) `, 'u') : null);
  }
  const cue = momentCues.get(key);
  return !!cue && cue.test(text);
}

/** What is said, in thoughts: whole sentences where there are signs, or what is said in one go. */
function spokenThoughts(words) {
  const out = [];
  spokenSentences(words).forEach((s) => {
    const last = out[out.length - 1];
    const lastWord = last && last.words[last.words.length - 1];
    if (last && !endsSentence(lastWord) && s.pauseMs < 1200 && s.endMs - last.startMs < 20000) {
      last.words.push(...s.words);
      last.endMs = s.endMs;
    } else out.push({ ...s, words: s.words.slice() });
  });
  return out;
}

const thoughtText = (s) => s.words.map(w => w.text).join(' ');

// Words that are said often in any talk, and tell nothing about this one.
const PLAIN_WORDS = new Set(('אפשר צריך יכול יכולה יכולים רוצה רוצים יודע יודעים אומר אומרת אומרים אמר שלנו שלכם שלהם שלו שלה אותו אותה אותם הזה הזאת האלה כאן שום דבר דברים הדבר משהו מישהו תמיד עכשיו היום אחרי לפני בתוך אצל יותר פחות מאוד הרבה קצת פעם הזמן אדם אנשים ' +
  'כאשר כשאין שאין שיש שהוא שהיא אלא אפילו בעצם כאילו באמת ואת ועל ולא שלא כבר עוד רגע ראינו ' +
  'really very much many some thing things something someone people going know think want said says just like about would could should there their them then than what when where which while more most other into over from have been being does were will your know make made time today always never').split(' '));

/** Words that a part is about: said more than once in it, and not everywhere. The most telling first. */
function keyWords(words, all, most = 4) {
  const count = (list) => list.reduce((m, w) => { const word = sameWord(w); return word.length > 3 && !SMALL_WORDS.has(word) && !PLAIN_WORDS.has(word) && !/^\d+$/.test(word) ? m.set(word, (m.get(word) || 0) + 1) : m; }, new Map());
  const here = count(words);
  const everywhere = count(all);
  const share = Math.max(0.02, words.length / Math.max(1, all.length));
  const cues = ['turn', 'closing', 'address', 'leaning', 'next', 'question'].flatMap(kind => Object.values(MOMENT_CUES[kind]).flatMap(x => x.split('|')));
  const plain = new Set(cues.flatMap(x => x.split(' ')));
  return [...here].filter(([word, n]) => n > 1 && !plain.has(word)).map(([word, n]) => [word, n * (n / everywhere.get(word)) / share]).sort((a, b) => b[1] - a[1]).slice(0, most).map(([word]) => word);
}

/** A sentence as a title: without the word it hangs on, and not too long. */
function asTitle(text, most = 62) {
  let title = text.replace(/\s+/g, ' ').trim().replace(/[.,;:…]+$/, '');
  if (title.length > most) title = `${title.slice(0, most).replace(/\s+\S*$/, '').replace(/[.,;:–-]+$/, '')}…`;
  return title.charAt(0).toUpperCase() + title.slice(1);
}

/**
 * Parts of a talk that can stand alone: [{ fromMs, toMs, hookFromMs, hookToMs, title, hook, closing, question, reasons, score }],
 * the best first. The hook is the strongest sentence in it. reasons: names of what was found, see `moment_…` in i18n-ui.js.
 */
function findMoments(p, { length = 'usual', count = 8, words = spokenWords(p).filter(w => !w.hesitation) } = {}) {
  const [minMs, maxMs] = MOMENT_LENGTHS[length];
  const items = new Map(heardItems(p).map(x => [x.id, x]));
  const all = spokenThoughts(words).map((s) => {
    const language = ((p.transcripts || {})[s.words[0].mediaKey] || {}).language;
    const text = plainText(s.words);
    const last = s.words[s.words.length - 1].text;
    const is = (kind, atStart) => hasCue(kind, language, text, atStart);
    return {
      ...s, db: loudestIn(p, items.get(s.words[0].itemId), s.startMs, s.endMs), ends: endsSentence(s.words[s.words.length - 1]),
      question: /\?/.test(last) || (is('question', true) && !/[.!]/.test(last)), turn: is('turn'), address: is('address'), closing: is('closing'), leaning: is('leaning', true), next: is('next', true), number: /\d/.test(text)
    };
  });
  const levels = all.map(s => s.db).filter(x => x !== null);
  const mean = levels.reduce((sum, x) => sum + x, 0) / (levels.length || 1);
  const spread = Math.max(2, Math.sqrt(levels.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (levels.length || 1)));
  all.forEach((s, i) => {
    s.force = s.db === null ? 0 : Math.max(0, Math.min(1, (s.db - mean) / spread / 2));
    s.pauseAfter = all[i + 1] ? all[i + 1].startMs - s.endMs : 5000;
    const n = s.words.length;
    s.pull = (s.question ? 1 : 0) + (s.turn ? 0.8 : 0) + (s.address ? 0.4 : 0) + (s.number ? 0.2 : 0) + s.force * 0.8 + (n >= 4 && n <= 20 ? 0.3 : n < 3 ? -1 : n > 35 ? -0.4 : 0);
  });

  const found = [];
  all.forEach((first, i) => {
    let best = null;
    let hook = i;
    for (let j = i; j < all.length; j++) {
      const last = all[j];
      const ms = last.endMs - first.startMs;
      if (ms > maxMs) break;
      if (all[j].pull > all[hook].pull + 0.3 && last.endMs - last.startMs <= HOOK_LONGEST_MS) hook = j;
      if (ms < minMs) continue;
      const after = all[j + 1];
      const end = (last.ends ? 0.5 : 0) + (last.closing ? 0.9 : all[j - 1] && j > i && all[j - 1].closing ? 0.5 : 0) + (last.pauseAfter > 900 ? 0.4 : 0) + (!after || after.next ? 0.4 : 0) - (after && after.leaning && !last.closing ? 0.4 : 0) - (last.question ? 0.8 : 0);
      const score = first.pull * 0.9 + all[hook].pull * 0.7 + end - (first.leaning ? 1.1 : 0) + (first.pauseMs > 900 ? 0.3 : 0);
      if (!best || score > best.score) best = { j, hook, score, end };
    }
    if (best) found.push({ i, ...best });
  });

  const chosen = [];
  found.sort((a, b) => b.score - a.score).forEach((m) => {
    if (chosen.length < count && m.score > 0.8 && chosen.every(x => m.j < x.i || m.i > x.j)) chosen.push(m);
  });
  return chosen.map(({ i, j, hook, score }) => {
    const [first, last, strong] = [all[i], all[j], all[hook]];
    const fromMs = Math.round(Math.max(i ? all[i - 1].endMs : 0, first.startMs - 200));
    const toMs = Math.round(Math.min(all[j + 1] ? all[j + 1].startMs : Infinity, last.endMs + 400, videoDurationMs(p)));
    const inside = all.slice(i, j + 1);
    const question = inside.slice(0, 3).find(s => s.question) || (strong.question ? strong : null);
    return {
      fromMs, toMs, hookFromMs: Math.round(Math.max(hook ? all[hook - 1].endMs : 0, strong.startMs - 120)), hookToMs: Math.round(Math.min(strong.endMs + 200, all[hook + 1] ? all[hook + 1].startMs : Infinity)),
      title: asTitle(thoughtText(question || strong)), hook: thoughtText(strong), closing: thoughtText(last), question: question ? thoughtText(question) : null,
      reasons: [first.question && 'opensWithQuestion', strong.turn && 'turn', strong.force > 0.5 && 'force', strong.number && 'number', (last.closing || (all[j - 1] || {}).closing) && 'conclusion', last.pauseAfter > 900 && 'pause', !first.leaning && 'alone'].filter(Boolean),
      score: Math.round(score * 100) / 100
    };
  });
}

/** The text of a post for a part, from its own words: [title, text]. */
function postFor(moment, words, all) {
  const same = (a, b) => bareWord(a) === bareWord(b);
  const tags = keyWords(words, all).map(word => `#${word.replace(/[^\p{L}\p{N}]+/gu, '_')}`);
  const lines = [moment.title, same(moment.hook, moment.title) || same(asTitle(moment.hook), moment.title) ? '' : moment.hook, same(moment.closing, moment.hook) ? '' : moment.closing].filter(Boolean);
  return lines.join('\n\n') + (tags.length ? `\n\n${tags.join(' ')}` : '');
}

/********************************************************************
 * A CLIP AS A PROJECT
 ********************************************************************/
/** The stretches of a clip in order: with its strongest sentence first, if that is further in. */
function clipRanges({ fromMs, toMs, hookFromMs, hookToMs }, hookFirst = true) {
  const whole = { fromMs, toMs };
  const far = hookFromMs !== undefined && hookToMs > hookFromMs && hookFromMs - fromMs > 4000 && hookToMs - hookFromMs <= HOOK_LONGEST_MS + 1000 && hookToMs <= toMs;
  return hookFirst && far ? [{ fromMs: hookFromMs, toMs: hookToMs }, whole] : [whole];
}

/**
 * Makes a new project of a part of this one, which stays as it is. Captions, card and the post are changes of the new
 * project, so each can be taken back there. Returns the project, or null if there is no room to keep it.
 */
async function makeClip(p, moment, { format = '9:16', hookFirst = true, card = null, pace = 'fast', captions = true, tidy = true, voices = {}, signal } = {}) {
  const all = spokenWords(p);
  const copy = JSON.parse(JSON.stringify(p));
  Object.assign(copy, { id: uid(), name: (moment.title || p.name).slice(0, 120), createdAt: Date.now(), notes: [] });
  delete copy.post;
  OPERATIONS.get('keepRanges').run(copy, { ranges: clipRanges(moment, hookFirst) });
  OPERATIONS.get('setFormat').run(copy, { format });
  // Hours of transcript for a minute of video would fill the storage.
  const used = new Map(heardRecordings(copy).map(r => [r.mediaKey, r.spans]));
  Object.entries(copy.transcripts || {}).forEach(([key, x]) => {
    if (used.has(key)) x.words = x.words.filter(([from, to]) => used.get(key).some(([a, b]) => to > a - 10000 && from < b + 10000));
    else delete copy.transcripts[key];
  });
  const files = new Set(assetsOf(copy).map(a => a.mediaKey));
  ['voices', 'credits'].forEach((list) => { copy[list] = Object.fromEntries(Object.entries(copy[list] || {}).filter(([key]) => files.has(key))); });
  const made = addProject(copy);
  if (!made) return null;
  const words = all.filter(w => w.startMs >= moment.fromMs && w.endMs <= moment.toMs && !w.hesitation);
  const following = draftEdit(made);
  (await followIfNarrow(made, signal)).forEach(x => following.do(x.operation, x.args));
  following.commit(['Followed the speaker', 'מעקב אחרי הדובר']);
  const draft = draftEdit(made);
  polishSpeech(draft, pace, { voices, captions, tidy, small: format !== '16:9' });
  if (card && card.text) draft.do('addQuestionCard', { text: card.text.slice(0, 300), from: card.from });
  const coverAtMs = await sharpestMoment(draft.project).catch(() => null);
  draft.do('setPost', {
    title: (moment.title || '').slice(0, 100), text: (moment.post || postFor({ title: '', hook: '', closing: '', ...moment }, words, all)).slice(0, 5000), ...(coverAtMs === null ? {} : { coverAtMs })
  });
  draft.commit(['Finished the clip', 'גימור הקליפ']);
  return made;
}
