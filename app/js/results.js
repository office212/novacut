/********************************************************************
 * RESULTS: how the videos that were published did, against the person's own usual and nobody else's. Only numbers that were
 * counted are shown: those that YouTube gives the person, or that they typed in. Where there are too few, that is what it says.
 *
 * Usual is the median, so one video that went far doesn't change it. Videos are compared with others of the same network, and short
 * ones with short ones.
 ********************************************************************/
const HISTORY_KEY = 'novacut_results';
const SETTLED_DAYS = 7;   // before that, it is too early to compare a video
const USUAL_NEEDS = 5;    // other videos, to know what is usual
const IDEAS_NEED = 8;     // videos, before anything is said about what to post next
const GROUP_NEEDS = 3;    // of them with something in common, and as many without it
const CLEAR = 1.25;       // how many times as many views make a difference worth telling
const SHORT_MS = 180000;

/** Videos of the person that were not published from here: { network, remoteId, title, publishedAt, durationMs, counts }. */
function readHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return (Array.isArray(list) ? list : []).map(x => cleanPostItem({ ...x, id: `h-${x && x.remoteId}`, status: 'published' })).filter(x => x && x.remoteId && x.publishedAt).slice(0, 300);
  } catch (e) { return []; }
}

function keepHistory(list) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 300).map(({ network, remoteId, title, publishedAt, durationMs, counts, url }) => ({ network, remoteId, title, publishedAt, durationMs, counts, url })))); } catch (e) { showToast(t('storageFull')); }
  postListeners.forEach(tell => tell());
}

/** Everything that is out, the newest first. */
function publishedVideos(now = Date.now()) {
  const posts = readPosts().filter(x => x.status === 'published' && x.publishedAt && x.publishedAt <= now);
  const known = new Set(posts.map(x => `${x.network} ${x.remoteId}`));
  return posts.concat(readHistory().filter(x => !known.has(`${x.network} ${x.remoteId}`))).sort((a, b) => b.publishedAt - a.publishedAt);
}

const median = (list) => { const s = [...list].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const viewsOf = (v) => (v.counts.length ? v.counts.at(-1).views : null);
/** The views a video had when it was a week old, if somebody looked then. */
const viewsAtWeek = (v) => { const c = v.counts.find(x => x.at - v.publishedAt >= 6.5 * DAY_MS && x.at - v.publishedAt <= 9 * DAY_MS); return c ? c.views : null; };
/** How old it was when it was counted last, in days. */
const countedDays = (v) => (v.counts.length ? (v.counts.at(-1).at - v.publishedAt) / DAY_MS : 0);
const isSettled = (v) => viewsOf(v) !== null && countedDays(v) >= SETTLED_DAYS;
const sameKind = (a, b) => a.network === b.network && (a.durationMs <= SHORT_MS) === (b.durationMs <= SHORT_MS);

/**
 * How one video did: { views, days } and one of
 *   { state: 'uncounted' }, { state: 'early' }, { state: 'few', have } when there are too few others to know what is usual, or
 *   { state: 'compared', usual, times, others, atWeek }: times as many views as usual.
 */
function howItDid(video, all = publishedVideos()) {
  const views = viewsOf(video);
  const days = Math.floor(countedDays(video));
  if (views === null) return { state: 'uncounted', views, days };
  if (!isSettled(video)) return { state: 'early', views, days };
  const others = all.filter(v => v.id !== video.id && sameKind(v, video) && isSettled(v));
  if (others.length < USUAL_NEEDS) return { state: 'few', views, days, have: others.length };
  const weeks = others.map(viewsAtWeek).filter(v => v !== null);
  const atWeek = viewsAtWeek(video) !== null && weeks.length >= USUAL_NEEDS; // the fairest: all at the same age
  const usual = median(atWeek ? weeks : others.map(viewsOf));
  const mine = atWeek ? viewsAtWeek(video) : views;
  return { state: 'compared', views, days, usual, times: usual ? mine / usual : null, others: atWeek ? weeks.length : others.length, atWeek };
}

/** What videos can have in common: a name, and the value of a video, or null. */
const TRAITS = {
  length: v => (v.durationMs ? ['30s', '1m', '3m', '10m', 'long'][[30e3, 60e3, 180e3, 600e3, Infinity].findIndex(max => v.durationMs <= max)] : null),
  question: v => (v.title ? (/[?؟]/.test(v.title) ? 'yes' : null) : null),
  number: v => (v.title ? (/\d/.test(v.title) ? 'yes' : null) : null),
  day: v => String(new Date(v.publishedAt).getDay()),
  hour: (v) => { const h = new Date(v.publishedAt).getHours(); return h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'noon' : h >= 17 && h < 23 ? 'evening' : 'night'; }
};

/**
 * What the videos that did better have in common, for the network and the length, short or long, with the most of them:
 * { network, short, have, enough, ideas: [{ trait, value, views, count, others, otherCount, times }] }.
 */
function whatWorked(all = publishedVideos()) {
  const settled = all.filter(isSettled);
  const videos = settled.map(v => settled.filter(x => sameKind(x, v))).sort((a, b) => b.length - a.length)[0] || [];
  const about = { network: videos.length ? videos[0].network : null, short: !!videos.length && videos[0].durationMs <= SHORT_MS, have: videos.length };
  if (videos.length < IDEAS_NEED) return { ...about, enough: false, ideas: [] };
  const ideas = Object.entries(TRAITS).map(([trait, of]) => {
    const values = [...new Set(videos.map(of))].filter(v => v !== null);
    return values.map((value) => {
      const inside = videos.filter(v => of(v) === value).map(viewsOf);
      const outside = videos.filter(v => of(v) !== value).map(viewsOf);
      if (inside.length < GROUP_NEEDS || outside.length < GROUP_NEEDS) return null;
      const [views, others] = [median(inside), median(outside)];
      return { trait, value, views, count: inside.length, others, otherCount: outside.length, times: others ? views / others : null };
    }).filter(x => x && x.times >= CLEAR).sort((a, b) => b.times - a.times)[0];
  }).filter(Boolean).sort((a, b) => b.times - a.times).slice(0, 3);
  return { ...about, enough: true, ideas };
}

/** Adds a count, in place of an older one of the same day. */
function withCount(counts, count) {
  const same = counts.length && count.at - counts.at(-1).at < DAY_MS / 2;
  return [...(same ? counts.slice(0, -1) : counts), count].slice(-60);
}

const secondsOf = (iso) => { const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || ''); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0; };

/** Asks YouTube for the person's own videos, the last 200, and how often each was seen. Called from a press of a button. Gives how many. */
async function countOnYouTube(signal) {
  const token = await signInToGoogle(signal);
  const ask = async (what, params) => {
    const url = new URL(`https://www.googleapis.com/youtube/v3/${what}`);
    Object.entries(params).forEach(([k, v]) => v && url.searchParams.set(k, v));
    const answer = await sendRequest('GET', url.href, { headers: { Authorization: `Bearer ${token}` }, signal });
    if (answer.status !== 200 || !answer.body) throw refusal(answer);
    return answer.body;
  };
  const channels = await ask('channels', { part: 'contentDetails', mine: 'true' });
  const list = channels.items && channels.items[0] && channels.items[0].contentDetails.relatedPlaylists.uploads;
  const ids = new Set(readPosts().filter(x => x.network === 'youtube' && x.remoteId).map(x => x.remoteId));
  for (let page = '', n = 0; list && n < 4; n++) {
    const found = await ask('playlistItems', { part: 'contentDetails', playlistId: list, maxResults: '50', pageToken: page });
    (found.items || []).forEach(x => ids.add(x.contentDetails.videoId));
    page = found.nextPageToken;
    if (!page) break;
  }
  const at = Date.now();
  const before = new Map(readHistory().map(x => [x.remoteId, x]));
  const counted = new Map();
  for (const some of Array.from({ length: Math.ceil(ids.size / 50) }, (_, i) => [...ids].slice(i * 50, i * 50 + 50))) {
    const { items = [] } = await ask('videos', { part: 'snippet,statistics,contentDetails,status', id: some.join(','), maxResults: '50' });
    items.filter(x => x.status.privacyStatus === 'public' && x.statistics.viewCount !== undefined).forEach((x) => {
      counted.set(x.id, { title: x.snippet.title, publishedAt: Date.parse(x.snippet.publishedAt), durationMs: secondsOf(x.contentDetails.duration) * 1000, count: { at, views: +x.statistics.viewCount, likes: x.statistics.likeCount === undefined ? null : +x.statistics.likeCount, comments: x.statistics.commentCount === undefined ? null : +x.statistics.commentCount } });
    });
  }
  const posts = readPosts();
  const ours = new Set();
  posts.filter(x => x.network === 'youtube' && counted.has(x.remoteId)).forEach((x) => { const c = counted.get(x.remoteId); ours.add(x.remoteId); Object.assign(x, { publishedAt: c.publishedAt, counts: withCount(x.counts, c.count) }); });
  keepPosts(posts);
  keepHistory([...counted].filter(([id]) => !ours.has(id)).map(([remoteId, { count, ...x }]) => ({ network: 'youtube', remoteId, ...x, url: `https://www.youtube.com/watch?v=${remoteId}`, counts: withCount((before.get(remoteId) || { counts: [] }).counts, count) })).concat(readHistory().filter(x => x.network !== 'youtube')));
  return counted.size;
}

/** What the person read off the network themselves. */
function typeCount(id, views) {
  const post = readPosts().find(x => x.id === id);
  return post && changePost(id, { counts: withCount(post.counts, { at: Date.now(), views, likes: null, comments: null }) });
}
