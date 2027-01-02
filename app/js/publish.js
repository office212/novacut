/********************************************************************
 * PUBLISHING: finished videos wait here with their text, until the person approves each one. Nothing is sent before that, and
 * whatever is changed after an approval has to be approved again.
 *
 * NovaCut has no server and no app of its own at any network. YouTube and Facebook take a video straight from a browser, with a
 * key of the person's own, and both can keep it until a time of their choice, so the editor doesn't have to stay open. The others
 * don't take one from a web page: for them the file and the text are made ready, and the person posts them.
 *
 * A post goes from waiting to ready (approved, for the person to post it by hand), or to sending and published. failed: it was approved
 * and didn't arrive. The queue is kept on this device only. An agent can add to it, and can't approve.
 ********************************************************************/
const POSTS_KEY = 'novacut_posts';
const SLOTS_KEY = 'novacut_slots';
const POST_FILE = 'post:'; // before the id of a post: where its video is in MediaDB
const POSTS_MAX = 500;
const NETWORKS = {
  youtube: { icon: 'monitor', direct: true, titleMax: 100, textMax: 5000, page: 'https://studio.youtube.com/' },
  facebook: { icon: 'thumbs-up', direct: true, titleMax: 255, textMax: 5000, page: 'https://www.facebook.com/' },
  instagram: { icon: 'smartphone', titleMax: 0, textMax: 2200, page: 'https://www.instagram.com/' },
  tiktok: { icon: 'music', titleMax: 0, textMax: 2200, page: 'https://www.tiktok.com/upload' },
  other: { icon: 'globe', titleMax: 100, textMax: 5000, page: null }
};
const AHEAD_MS = 15 * 60000; // a time to publish at has to be at least so far ahead: Facebook asks for ten minutes

/********************************************************************
 * THE QUEUE
 ********************************************************************/
/** Makes a saved post safe to use. */
function cleanPostItem(raw) {
  if (!raw || typeof raw !== 'object' || !/^[\w-]{1,80}$/.test(raw.id) || !Object.hasOwn(NETWORKS, raw.network || '')) return null;
  const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const number = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
  const link = (v) => { try { const u = new URL(v); return ['https:', 'http:'].includes(u.protocol) ? u.href.slice(0, 500) : ''; } catch (e) { return ''; } };
  return {
    id: raw.id, network: raw.network, createdAt: number(raw.createdAt) || Date.now(), by: raw.by === 'agent' ? 'agent' : 'user',
    projectName: text(raw.projectName, 120), title: text(raw.title, 255), text: text(raw.text, 5000), format: text(raw.format, 5), place: Object.hasOwn(PLACES, raw.place || '') ? raw.place : null,
    fileName: text(raw.fileName, 200), sizeBytes: number(raw.sizeBytes) || 0, durationMs: number(raw.durationMs) || 0,
    privacy: ['public', 'unlisted', 'private'].includes(raw.privacy) ? raw.privacy : 'public', forKids: raw.forKids === true,
    status: ['waiting', 'ready', 'sending', 'failed', 'published'].includes(raw.status) ? raw.status : 'waiting',
    at: number(raw.at), // the time it was given, or null for now
    problem: text(raw.problem, 300), remoteId: text(raw.remoteId, 100), url: link(raw.url), publishedAt: number(raw.publishedAt),
    counts: (Array.isArray(raw.counts) ? raw.counts : []).map(c => ({ at: number(c && c.at), views: number(c && c.views), likes: number(c && c.likes), comments: number(c && c.comments) })).filter(c => c.at && c.views !== null && c.views >= 0).slice(-60)
  };
}

function readPosts() {
  try {
    const list = JSON.parse(localStorage.getItem(POSTS_KEY) || '[]');
    return (Array.isArray(list) ? list : []).map(cleanPostItem).filter(Boolean).slice(0, POSTS_MAX);
  } catch (e) { return []; }
}

const sendingNow = new Map(); // post id -> { stop, share }: what is on its way in this tab
const postListeners = new Set();

function keepPosts(list) {
  try { localStorage.setItem(POSTS_KEY, JSON.stringify(list.slice(0, POSTS_MAX))); } catch (e) { showToast(t('storageFull')); return false; }
  showPostCount();
  postListeners.forEach(tell => tell());
  return true;
}

/** Changes one post in the list as it is now: another tab may have changed the others. */
function changePost(id, fields) {
  const list = readPosts();
  const post = list.find(x => x.id === id);
  if (!post) return null;
  Object.assign(post, fields);
  return keepPosts(list) ? post : null;
}

/** Puts a finished video in the queue. Nothing is sent. Returns the post, or null if there is no room for it. */
async function addPost({ video, fileName, format, places = [], projectName, durationMs, network, title = '', text = '', by = 'user' }) {
  const id = uid();
  sessionBlobs.set(POST_FILE + id, video);
  if (!await MediaDB.put(POST_FILE + id, video)) showToast(t('postOnlyNow')); // it is there until the page is closed
  const place = places.find(x => PLACES[x].network === network) || null;
  const post = cleanPostItem({ id, network, by, createdAt: Date.now(), projectName, title, text, format, place, fileName, sizeBytes: video.size, durationMs, status: 'waiting' });
  return keepPosts([post, ...readPosts()]) ? post : null;
}

function removePost(id) {
  if (sendingNow.has(id)) return;
  dropPostFile(id);
  keepPosts(readPosts().filter(x => x.id !== id));
}

function dropPostFile(id) {
  sessionBlobs.delete(POST_FILE + id);
  MediaDB.del(POST_FILE + id);
}

/** Whether a file is the video of a post that still waits. */
const isPostFile = (key) => String(key).startsWith(POST_FILE) && readPosts().some(x => POST_FILE + x.id === key && x.status !== 'published');
const postFile = async (id) => sessionBlobs.get(POST_FILE + id) || await MediaDB.get(POST_FILE + id) || null;

/** What is missing before a post can be sent: a key of the dictionary, or null. */
function postProblem(post) {
  const { titleMax, textMax } = NETWORKS[post.network];
  if (titleMax && !post.title.trim()) return 'postNoTitle';
  if ((titleMax && post.title.length > titleMax) || post.text.length > textMax) return 'postTooLong';
  if (post.network === 'youtube' && /[<>]/.test(post.title + post.text)) return 'postSigns';
  return null;
}

/********************************************************************
 * WEEKLY TIMES
 ********************************************************************/
/** The times of a week at which the person likes to publish: [{ day: 0 to 6, from Sunday, time: 'HH:MM' }], on the clock of this device. */
function readSlots() {
  try {
    const list = JSON.parse(localStorage.getItem(SLOTS_KEY) || '[]');
    const good = (Array.isArray(list) ? list : []).filter(s => s && Number.isInteger(s.day) && s.day >= 0 && s.day <= 6 && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)).map(({ day, time }) => ({ day, time }));
    return good.filter((s, i) => good.findIndex(x => x.day === s.day && x.time === s.time) === i).sort((a, b) => a.day - b.day || (a.time < b.time ? -1 : 1)).slice(0, 50);
  } catch (e) { return []; }
}

function keepSlots(list) {
  try { localStorage.setItem(SLOTS_KEY, JSON.stringify(list)); } catch (e) { showToast(t('storageFull')); }
}

/** The next weekly time that no other post of this network has, in ms, or null if there are none. */
function nextSlot(network, now = Date.now()) {
  const taken = new Set(readPosts().filter(x => x.network === network && x.at).map(x => x.at));
  const slots = readSlots();
  for (let week = 0; slots.length && week < 52; week++) {
    const times = slots.map(({ day, time }) => {
      const d = new Date(now);
      const [h, m] = time.split(':').map(Number);
      d.setDate(d.getDate() + (day - d.getDay() + 7) % 7 + week * 7); // by the calendar, so a change of the clock moves nothing
      d.setHours(h, m, 0, 0);
      return d.getTime();
    }).sort((a, b) => a - b);
    const free = times.find(at => at >= now + AHEAD_MS && !taken.has(at));
    if (free) return free;
  }
  return null;
}

/********************************************************************
 * THE KEYS OF THE PERSON
 ********************************************************************/
const CONNECT_KEY = 'novacut_connections';
const googleToken = { value: '', until: 0 }; // never saved: it is good for about an hour

/** What is kept on this device: { youtubeClient, facebookPage, facebookKey, keepKey }. The id of a Google app is no secret, the key of a page is. */
const connections = (() => {
  const text = (v) => (typeof v === 'string' ? v.slice(0, 500) : '');
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(CONNECT_KEY)) || {}; } catch (e) { /* none */ }
  return { youtubeClient: text(saved.youtubeClient), facebookPage: text(saved.facebookPage), facebookKey: text(saved.facebookKey), keepKey: !!saved.facebookKey };
})();

function keepConnections() {
  const { youtubeClient, facebookPage, facebookKey, keepKey } = connections;
  try { localStorage.setItem(CONNECT_KEY, JSON.stringify({ youtubeClient, facebookPage, ...(keepKey ? { facebookKey } : {}) })); } catch (e) { /* it is asked for again */ }
}

/** Whether a network can be sent to from here: it takes videos from a web page, and the person gave it their key. */
function canSend(network) {
  if (network === 'youtube') return !isNativeApp() && /^[\w.-]+\.apps\.googleusercontent\.com$/.test(connections.youtubeClient.trim());
  if (network === 'facebook') return /^\d{3,30}$/.test(connections.facebookPage.trim()) && !!connections.facebookKey.trim();
  return false;
}

const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'];
/** The page that Google sends the person back to. It has to be written in their Google app, letter by letter. */
const returnAddress = () => new URL('connected.html', location.href).href.split(/[?#]/)[0];

/**
 * Signs in at Google in a window of its own, for the app whose id the person gave. Has to be called from a press of a button.
 * The answer comes back through connected.html: this page is isolated, so it can't see that window itself.
 */
function signInToGoogle(signal) {
  if (googleToken.value && googleToken.until > Date.now() + 60000) return Promise.resolve(googleToken.value);
  const mine = crypto.randomUUID();
  const address = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  Object.entries({ client_id: connections.youtubeClient.trim(), redirect_uri: returnAddress(), response_type: 'token', scope: GOOGLE_SCOPES.join(' '), state: mine, include_granted_scopes: 'false' })
    .forEach(([name, value]) => address.searchParams.set(name, value));
  return new Promise((resolve, reject) => {
    const channel = new BroadcastChannel('novacut-connected');
    const end = (then, value) => { channel.close(); signal.removeEventListener('abort', stop); then(value); };
    const stop = () => end(reject, stopped());
    signal.addEventListener('abort', stop);
    channel.onmessage = ({ data }) => {
      if (!data || data.state !== mine) return;
      if (!data.token) { end(reject, new SpeechError('postSignInRefused')); return; }
      const granted = String(data.scope || '').split(' ');
      if (!granted.includes(GOOGLE_SCOPES[0])) { end(reject, new SpeechError('postSignInPart')); return; }
      Object.assign(googleToken, { value: data.token, until: Date.now() + (Number(data.seconds) || 3000) * 1000 });
      end(resolve, data.token);
    };
    if (!window.open(address.href, '_blank', 'popup,width=520,height=680')) end(reject, new SpeechError('postNoWindow'));
  });
}

/********************************************************************
 * SENDING
 ********************************************************************/
/** One request that says how much of it was sent. Gives { status, body, header(name) }, or throws if there was no answer. */
function sendRequest(method, url, { headers = {}, body = null, signal, onProgress = () => {} }) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(stopped()); return; }
    const x = new XMLHttpRequest();
    x.open(method, url);
    Object.entries(headers).forEach(([name, value]) => x.setRequestHeader(name, value));
    const stop = () => x.abort();
    signal.addEventListener('abort', stop);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onloadend = () => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) { reject(stopped()); return; }
      if (!x.status) { reject(new SpeechError('postNoAnswer')); return; }
      let data = null;
      try { data = JSON.parse(x.responseText); } catch (e) { /* not every answer has a body */ }
      resolve({ status: x.status, body: data, header: name => x.getResponseHeader(name) });
    };
    x.send(body);
  });
}

/** Why a network said no, in its own words if it gave any. */
function refusal({ status, body }) {
  const told = body && body.error && (body.error.message || body.error);
  if (status === 401) { googleToken.value = ''; return new SpeechError('postSignInAgain'); }
  return new SpeechError('postRefused', `${status}${typeof told === 'string' ? ` · ${told.replace(/<[^>]*>/g, '').slice(0, 200)}` : ''}`);
}

const retryWaits = [2000, 5000, 15000, 40000]; // ms

/** Uploads to YouTube, and goes on from where it was when the connection is lost. Gives { remoteId, url }. */
async function sendToYouTube(post, video, { token, signal, onProgress }) {
  const type = video.type.split(';')[0] || 'video/mp4';
  const about = {
    snippet: { title: post.title.trim(), description: post.text },
    status: { selfDeclaredMadeForKids: post.forKids, ...(post.at ? { privacyStatus: 'private', publishAt: new Date(post.at).toISOString() } : { privacyStatus: post.privacy }) }
  };
  const headers = { Authorization: `Bearer ${token}` };
  const place = 'https://www.googleapis.com/upload/youtube/v3/videos';
  const done = (answer) => {
    if (answer.status !== 200 && answer.status !== 201) throw refusal(answer);
    if (!answer.body || !/^[\w-]{5,20}$/.test(answer.body.id)) throw new SpeechError('postNoAnswer');
    return { remoteId: answer.body.id, url: `https://www.youtube.com/watch?v=${answer.body.id}` };
  };
  const began = await sendRequest('POST', `${place}?uploadType=resumable&part=snippet,status`, {
    headers: { ...headers, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type }, body: JSON.stringify(about), signal
  });
  if (began.status !== 200) throw refusal(began);
  const session = began.header('Location');
  if (!session || new URL(session).hostname.split('.').slice(-2).join('.') !== 'googleapis.com') { // the browser may not show it: then all at once
    const edge = `novacut-${post.id}`;
    const all = new Blob([`--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(about)}\r\n--${edge}\r\nContent-Type: ${type}\r\n\r\n`, video, `\r\n--${edge}--`]);
    return done(await sendRequest('POST', `${place}?uploadType=multipart&part=snippet,status`, { headers: { ...headers, 'Content-Type': `multipart/related; boundary=${edge}` }, body: all, signal, onProgress }));
  }
  let from = 0;
  for (let tries = 0; ; tries++) {
    let answer = null;
    try {
      answer = await sendRequest('PUT', session, {
        headers: { 'Content-Type': type, ...(from ? { 'Content-Range': `bytes ${from}-${video.size - 1}/${video.size}` } : {}) }, body: video.slice(from), signal,
        onProgress: k => onProgress((from + k * (video.size - from)) / video.size)
      });
    } catch (e) { if (e.name === 'AbortError' || tries >= retryWaits.length) throw e; }
    if (answer && ![308, 500, 502, 503, 504].includes(answer.status)) return done(answer);
    if (tries >= retryWaits.length) throw refusal(answer);
    await new Promise(resolve => setTimeout(resolve, retryWaits[tries]));
    // How much of it arrived.
    const now = await sendRequest('PUT', session, { headers: { 'Content-Range': `bytes */${video.size}` }, signal }).catch((e) => { if (e.name === 'AbortError') throw e; return null; });
    if (now && (now.status === 200 || now.status === 201)) return done(now);
    if (now && now.status === 308) { const got = /bytes=0-(\d+)/.exec(now.header('Range') || ''); from = got ? +got[1] + 1 : 0; }
  }
}

const FACEBOOK = 'https://graph-video.facebook.com/v27.0';
/** Uploads to a page at Facebook. Gives { remoteId, url }. */
async function sendToFacebook(post, video, { signal, onProgress }) {
  const form = new FormData();
  const fields = { access_token: connections.facebookKey.trim(), title: post.title.trim(), description: post.text, ...(post.at ? { published: 'false', unpublished_content_type: 'SCHEDULED', scheduled_publish_time: String(Math.round(post.at / 1000)) } : {}) };
  Object.entries(fields).forEach(([name, value]) => form.append(name, value));
  form.append('source', video, post.fileName);
  const answer = await sendRequest('POST', `${FACEBOOK}/${connections.facebookPage.trim()}/videos`, { body: form, signal, onProgress });
  if (answer.status !== 200) throw answer.body && answer.body.error && answer.body.error.code === 190 ? new SpeechError('postKeyRefused') : refusal(answer);
  if (!answer.body || !/^\d{3,40}$/.test(answer.body.id)) throw new SpeechError('postNoAnswer');
  return { remoteId: answer.body.id, url: `https://www.facebook.com/${connections.facebookPage.trim()}/videos/${answer.body.id}` };
}

/** Tells other tabs that something is being sent, for as long as it is. */
const whileSending = (work) => (navigator.locks ? navigator.locks.request('novacut-sending', { mode: 'shared' }, work) : work());

/**
 * Sends a post that the person just approved. `approved` is the post as they saw it, and it is sent only if it is still like that.
 * at: when the network publishes it, or null for now.
 */
async function publishPost(approved, at) {
  const { id } = approved;
  const now = readPosts().find(x => x.id === id);
  const seen = ({ network, title, text, privacy, forKids, fileName, sizeBytes }) => JSON.stringify([network, title, text, privacy, forKids, fileName, sizeBytes]);
  if (!now || seen(now) !== seen(approved)) throw new SpeechError('postChanged');
  if (sendingNow.has(id) || !['waiting', 'failed'].includes(now.status)) return null;
  const missing = postProblem(now);
  if (missing) throw new SpeechError(missing);
  if (at !== null && at < Date.now() + 10 * 60000) throw new SpeechError('postTooSoon');
  if (at !== null && now.network === 'youtube' && now.privacy !== 'public') throw new SpeechError('postTimeIsPublic'); // YouTube shows it to everyone at that time
  const stop = new AbortController();
  const mine = { stop, share: 0 };
  sendingNow.set(id, mine);
  const { signal } = stop;
  try {
    // First, while the press of the button still counts: a browser opens no window later.
    const token = now.network === 'youtube' ? await signInToGoogle(signal) : null;
    const video = await postFile(id);
    if (!video) throw new SpeechError('postNoFile');
    const post = changePost(id, { status: 'sending', at, problem: '' });
    if (!post) return null;
    const send = { youtube: sendToYouTube, facebook: sendToFacebook }[post.network];
    const sent = await whileSending(() => send(post, video, { token, signal, onProgress: (k) => { mine.share = k; postListeners.forEach(tell => tell(id)); } }));
    sendingNow.delete(id);
    dropPostFile(id);
    return changePost(id, { status: 'published', ...sent, publishedAt: at || Date.now() });
  } catch (e) {
    sendingNow.delete(id);
    const problem = e.name === 'AbortError' ? '' : e instanceof SpeechError ? t(e.key).replace('{detail}', e.message) : t('postNoAnswer');
    if (!(e.name === 'AbortError' || e instanceof SpeechError)) console.warn('NovaCut: a post could not be sent', e);
    changePost(id, { status: problem ? 'failed' : 'waiting', problem, at: null });
    return null;
  } finally { sendingNow.delete(id); }
}

/** Changes what a post says. Whatever was approved about it is not any more. */
function rewritePost(id, fields) {
  if (sendingNow.has(id)) return null;
  const post = readPosts().find(x => x.id === id);
  return post && post.status !== 'published' ? changePost(id, { ...fields, status: 'waiting', at: null, problem: '' }) : null;
}

/** For a network that takes nothing from a web page: approved, for the person to post now or at a time. */
function makeReady(approved, at) {
  const now = readPosts().find(x => x.id === approved.id);
  const missing = now && postProblem(now);
  if (!now || now.title !== approved.title || now.text !== approved.text || now.network !== approved.network) throw new SpeechError('postChanged');
  if (missing) throw new SpeechError(missing);
  return changePost(approved.id, { status: 'ready', at });
}

/** The person posted it themselves. */
function markPublished(id, url = '') {
  dropPostFile(id);
  return changePost(id, { status: 'published', url, publishedAt: Date.now(), problem: '' });
}

/** What was being sent when the page was closed: nobody knows whether it arrived. Another tab may be sending right now. */
async function recoverPosts() {
  const alone = !navigator.locks || await navigator.locks.request('novacut-sending', { ifAvailable: true }, lock => !!lock).catch(() => false);
  const list = alone ? readPosts() : [];
  if (!list.some(x => x.status === 'sending')) return;
  list.filter(x => x.status === 'sending').forEach(x => Object.assign(x, { status: 'failed', problem: t('postInterrupted'), at: null }));
  keepPosts(list);
}

addEventListener('beforeunload', (e) => { if (sendingNow.size) e.preventDefault(); }); // a video is on its way

/** How many wait for the person, on the buttons that open the queue. */
function showPostCount() {
  const n = readPosts().filter(x => ['waiting', 'failed'].includes(x.status) || (x.status === 'ready' && (!x.at || x.at <= Date.now()))).length;
  document.querySelectorAll('[data-post-count]').forEach((el) => { el.textContent = n || ''; el.hidden = !n; });
}
