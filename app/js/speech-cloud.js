/********************************************************************
 * A SPEECH SERVICE OF THE PERSON'S OWN, IN PLACE OF A MODEL ON THE DEVICE
 *
 * NovaCut has no service and no key. Whoever has an account with one, or runs one on their own machine, can name it
 * here. Then the sound leaves the device, so it is never chosen by itself, and the dialog says where the sound goes.
 *
 * The interface is the common one: POST <address>/audio/transcriptions, answering with the time of every word.
 * The key is never put in a project, a backup or the list of changes, and agents can't read it. It is forgotten when
 * the page is closed, unless the person asks to keep it on this device.
 ********************************************************************/
const CLOUD_KEY = 'novacut_speech_service';

const speechService = (() => {
  const text = (v) => (typeof v === 'string' ? v : '');
  try {
    const { address, model, key } = JSON.parse(localStorage.getItem(CLOUD_KEY)) || {};
    return { address: text(address), model: text(model), key: text(key), keep: !!key };
  } catch (e) { return { address: '', model: '', key: '', keep: false }; }
})();

function keepSpeechService() {
  const { address, model, key, keep } = speechService;
  try {
    if (address || model) localStorage.setItem(CLOUD_KEY, JSON.stringify({ address, model, ...(keep ? { key } : {}) }));
    else localStorage.removeItem(CLOUD_KEY);
  } catch (e) {}
}

/** The address as it is called, or null if it can't be one. Without encryption, only this device itself will do. */
function serviceAddress(text) {
  let url;
  try { url = new URL(text.trim()); } catch (e) { return null; }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) return null;
  url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/audio\/transcriptions$/, '') + '/audio/transcriptions';
  url.search = url.hash = '';
  return { href: url.href, host: url.host, local };
}

/** What is missing before the service can be used: a key of the dictionary, or null. */
function serviceProblem() {
  const at = serviceAddress(speechService.address);
  return !at ? 'cloudBadAddress' : !speechService.model.trim() ? 'cloudNoModel' : !speechService.key.trim() && !at.local ? 'cloudNoKey' : null;
}

/** 16-bit sound at 16,000 samples a second, as a WAV file. */
function speechWav(samples) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const sign = (at, letters) => [...letters].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  sign(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); sign(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, SPEECH_RATE, true); view.setUint32(28, SPEECH_RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  sign(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return new Blob([view], { type: 'audio/wav' });
}

/** The words with their times come without commas and periods, which are only in the text. This puts them back. */
function withSigns(words, text) {
  const written = wordsIn(text);
  let at = 0;
  return words.map((w) => {
    const bare = bareWord(w.text);
    for (let i = at; bare && i < Math.min(written.length, at + 6); i++) {
      if (bareWord(written[i]) === bare) { at = i + 1; return { ...w, text: written[i] }; }
    }
    return w;
  });
}

/** The service, as `hear` for listenToRecordings(). */
function cloudHearing({ language }) {
  const { href } = serviceAddress(speechService.address);
  const { model, key } = speechService;
  return async (samples, before, signal) => {
    const form = new FormData();
    form.append('file', speechWav(samples), 'speech.wav'); // no name of a file or a project goes along
    Object.entries({ model: model.trim(), language, response_format: 'verbose_json', 'timestamp_granularities[]': 'word', ...(before ? { prompt: before } : {}) })
      .forEach(([name, value]) => form.append(name, value));
    let answer = null;
    for (let tries = 1; ; tries++) {
      answer = await fetch(href, {
        method: 'POST', body: form, signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
        headers: key.trim() ? { Authorization: `Bearer ${key.trim()}` } : {}
      }).catch((e) => { throw e.name === 'AbortError' ? e : new SpeechError('cloudUnreachable'); });
      if (!(answer.status === 429 || answer.status >= 500) || tries === 4) break;
      await new Promise(resolve => setTimeout(resolve, Math.min(20, +answer.headers.get('retry-after') || tries * 2) * 1000)); // busy
      if (signal && signal.aborted) throw stopped();
    }
    if (answer.status === 401 || answer.status === 403) throw new SpeechError('cloudKeyRefused');
    if (!answer.ok) throw new SpeechError('cloudFailed', String(answer.status));
    const said = await answer.json().catch(() => ({}));
    const words = (Array.isArray(said.words) ? said.words : []).filter(w => w && typeof w.word === 'string' && w.word.trim() && w.start >= 0 && w.end >= w.start)
      .map(w => ({ text: w.word.trim().slice(0, 100), startMs: Math.round(w.start * 1000), endMs: Math.round(w.end * 1000) }));
    if (!words.length && String(said.text || '').trim()) throw new SpeechError('cloudNoTimes');
    return withSigns(words, String(said.text || ''));
  };
}

/** The fields for it in the dialog, and what it means to use it. changed() is called when the switch is pressed: while the fields are filled in they have to stay. */
function addServiceFields(body, changed) {
  const group = document.createElement('form');
  group.addEventListener('submit', e => e.preventDefault());
  group.className = 'grid gap-4';
  group.id = 'speechService';
  const notice = document.createElement('p');
  notice.className = 'notice';
  const tell = () => {
    const at = serviceAddress(speechService.address);
    notice.innerHTML = `<b>${t('cloudLeaves')}</b> ${t('cloudWhat').replace('{host}', at ? `<bdi dir="ltr">${esc(at.host)}</bdi>` : t('cloudThere'))}`;
  };
  tell();
  group.appendChild(notice);
  [['address', 'cloudAddress', 'https://api.openai.com/v1'], ['model', 'cloudModel', 'whisper-1'], ['key', 'cloudKey', '']].forEach(([field, label, example]) => {
    const input = addField(group, label, t(label), speechService[field]);
    Object.assign(input, { dir: 'ltr', placeholder: example, autocomplete: 'off', spellcheck: false, maxLength: 500, ...(field === 'key' ? { type: 'password' } : {}) });
    input.addEventListener('input', () => { speechService[field] = input.value; if (field === 'address') tell(); });
    input.addEventListener('change', keepSpeechService);
  });
  const keep = makeSwitch('save', t('cloudKeep'), speechService.keep, () => { speechService.keep = !speechService.keep; keepSpeechService(); changed(); });
  keep.id = 'btnCloudKeep';
  group.appendChild(keep);
  body.appendChild(group);
}
