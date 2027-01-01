/********************************************************************
 * FREE PICTURES AND FILMS from Wikimedia Commons, to lay over what is said.
 *
 * Nothing is asked from there until someone presses Search. What is sent is the words of the search, and, as with any
 * download, the network address of the device; nothing about the project. Only files that may be changed and used for
 * anything are offered, and who made each of them is kept in the project, because most licenses ask to say so.
 ********************************************************************/
const STOCK_API = 'https://commons.wikimedia.org/w/api.php';
const STOCK_MAX_BYTES = 400e6;
const STOCK_ALLOWED_KEY = 'novacut_stock_allowed'; // whether someone has searched here on this device; agents wait for that
const STOCK_LENGTH_MS = 4000;

/** The kind of license, or null for one that doesn't allow everything: 'free' asks for nothing, 'by' for a credit, 'sa' also that the video is shared alike. */
function licenseKind(code) {
  const id = String(code || '').toLowerCase();
  if (/^(cc0|pd\b|cc-pd|cc-zero)/.test(id)) return 'free';
  if (/-n[cd]\b/.test(id)) return null;
  if (/^cc-by-sa-/.test(id)) return 'sa';
  return /^cc-by-\d/.test(id) ? 'by' : null;
}

/** What is written in a piece of HTML, without opening anything in it. */
function plainWords(html, most = 200) {
  return (new DOMParser().parseFromString(String(html || ''), 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim().slice(0, most);
}

const fromCommons = (url) => { try { const u = new URL(url); return u.protocol === 'https:' && /(^|\.)wikimedia\.org$/.test(u.hostname) ? u.href : ''; } catch (e) { return ''; } };
const webPage = (url) => { try { const u = new URL(url); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : ''; } catch (e) { return ''; } };

async function askCommons(params, signal) {
  const query = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', prop: 'videoinfo', viprop: 'url|size|mime|extmetadata|derivatives', ...params });
  const response = await fetch(`${STOCK_API}?${query}`, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' }).catch((e) => { if (e.name === 'AbortError') throw e; throw new SpeechError('stockOffline'); });
  if (!response.ok) throw new SpeechError(response.status === 429 ? 'stockBusy' : 'stockOffline', response.status);
  const answer = await response.json().catch(() => { throw new SpeechError('stockOffline'); });
  if (answer.error) throw new SpeechError(/busy|ratelimit|maxlag/.test(answer.error.code) ? 'stockBusy' : 'stockOffline', answer.error.code); // it says so with an ordinary status
  return answer;
}

/** A page of the answer as { id, kind, title, width, height, durationMs, thumb, file, author, license, … }, or null if it can't be offered. */
function stockFile(page) {
  const info = (page.videoinfo || [])[0];
  if (!info) return null;
  const meta = (key) => (info.extmetadata && info.extmetadata[key] ? info.extmetadata[key].value : '');
  const kind = /^image\/(jpeg|png|webp)$/.test(info.mime) ? 'image' : /^video\/|^application\/ogg$/.test(info.mime) && info.duration > 0 ? 'video' : null;
  const terms = licenseKind(meta('License'));
  if (!kind || !terms) return null;
  let file = info.url;
  if (kind === 'image') file = info.width > 1920 && info.thumburl ? info.thumburl : info.url;
  else {
    // Of a film there are smaller copies: the nearest to full HD is enough, and a browser can play all of them.
    const copies = (info.derivatives || []).filter(d => /^video\/(webm|mp4)/.test(d.type || '') && d.height).sort((a, b) => Math.abs(Math.min(a.width, a.height) - 1080) - Math.abs(Math.min(b.width, b.height) - 1080));
    if (copies.length) file = copies[0].src;
    else if (!/webm|mp4/.test(info.mime)) return null;
  }
  file = fromCommons(file);
  if (!file) return null;
  return {
    id: String(page.pageid), kind, title: String(page.title || '').replace(/^File:/, '').replace(/\.\w{2,5}$/, '').slice(0, 200), width: info.width, height: info.height,
    ...(kind === 'video' ? { durationMs: Math.round(info.duration * 1000) } : {}), thumb: fromCommons(info.thumburl), file,
    author: plainWords(meta('Artist')) || plainWords(meta('Attribution')) || '—', license: plainWords(meta('LicenseShortName'), 60), licenseUrl: webPage(meta('LicenseUrl')), terms,
    page: fromCommons(info.descriptionurl)
  };
}

/** Looks for pictures or films. Returns { files, next }: `next` brings the following ones. */
async function searchStock(words, { kind = 'video', shareAlike = false, from = 0, signal } = {}) {
  const type = kind === 'video' ? 'filetype:video' : 'filetype:bitmap';
  const found = await askCommons({ generator: 'search', gsrsearch: `${words.replace(/[\r\n]+/g, ' ').trim()} ${type}`, gsrnamespace: '6', gsrlimit: '50', viurlwidth: '320', ...(from ? { gsroffset: String(from) } : {}) }, signal);
  const pages = ((found.query || {}).pages || []).sort((a, b) => a.index - b.index);
  return { files: pages.map(stockFile).filter(f => f && f.kind === kind && (shareAlike || f.terms !== 'sa')), next: (found.continue || {}).gsroffset || null };
}

/** Brings a file and keeps it on the device. Returns { mediaKey, kind, durationMs, credit }. */
async function fetchStock(id, { signal, onProgress = () => {} } = {}) {
  const found = await askCommons({ pageids: id, viurlwidth: '1920' }, signal);
  const file = ((found.query || {}).pages || []).map(stockFile)[0];
  if (!file) throw new SpeechError('stockGone');
  const response = await fetch(file.file, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' }).catch((e) => { if (e.name === 'AbortError') throw e; throw new SpeechError('stockOffline'); });
  if (!response.ok) throw new SpeechError(response.status === 429 ? 'stockBusy' : 'stockOffline', response.status);
  const size = Number(response.headers.get('content-length')) || 0;
  if (size > STOCK_MAX_BYTES) { if (response.body) response.body.cancel(); throw new SpeechError('stockTooBig'); }
  const parts = [];
  let got = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read().catch((e) => { if (e.name === 'AbortError') throw e; throw new SpeechError('stockOffline'); });
    if (done) break;
    parts.push(value);
    got += value.length;
    if (got > STOCK_MAX_BYTES) { reader.cancel(); throw new SpeechError('stockTooBig'); }
    onProgress(size ? got / size : 0, got);
  }
  const type = (response.headers.get('content-type') || '').split(';')[0];
  const blob = new File(parts, file.title, { type: type.startsWith(file.kind + '/') ? type : file.kind === 'image' ? 'image/jpeg' : 'video/webm' });
  const step = await keepFile(blob, file.kind).catch(() => { throw new SpeechError('stockGone'); });
  const { title, author, license, licenseUrl, page } = file;
  const { mediaKey } = step.args;
  return { mediaKey, kind: file.kind, ...(file.kind === 'video' ? { durationMs: (sessionAssets.get(mediaKey) || {}).durationMs || file.durationMs } : {}), credit: { title, author, license, licenseUrl, page } };
}

/** The operations that put such a file over what is there from a moment on, without its sound, or in the row of clips. */
function stockSteps({ mediaKey, kind, durationMs, credit }, { startMs, lengthMs = STOCK_LENGTH_MS, over = true }) {
  const long = Math.max(MIN_PART_MS, Math.round(kind === 'video' ? Math.min(lengthMs, durationMs || lengthMs) : lengthMs));
  return [
    { operation: 'addClip', args: { type: kind, mediaKey, name: credit.title, durationMs: long, ...(kind === 'video' ? { muted: true } : {}), ...(over ? { pip: true, pipCorner: 4, startMs: Math.max(0, Math.round(startMs)) } : {}) } },
    { operation: 'creditFile', args: { mediaKey, ...credit } }
  ];
}

/********************************************************************
 * CREDITS
 ********************************************************************/
function cleanCredits(raw) {
  const words = (v, most) => (typeof v === 'string' ? v.slice(0, most) : '');
  return Object.fromEntries(Object.entries(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {})
    .filter(([mediaKey, c]) => /^[\w-]{1,64}$/.test(mediaKey) && c && typeof c === 'object' && typeof c.title === 'string' && c.title)
    .map(([mediaKey, c]) => [mediaKey, { title: words(c.title, 200), author: words(c.author, 200), license: words(c.license, 60), licenseUrl: words(webPage(c.licenseUrl), 500), page: words(webPage(c.page), 1000) }]));
}

/** Who made the files that the video uses now. */
function creditsOf(p) {
  const used = new Set(assetsOf(p).map(a => a.mediaKey));
  return Object.entries(p.credits || {}).filter(([mediaKey]) => used.has(mediaKey)).map(([mediaKey, c]) => ({ mediaKey, ...c }));
}

/** The credits as they can stand under a published video. */
const creditLines = (p) => creditsOf(p).map(c => [`"${c.title}"`, c.author, c.license, c.page].filter(Boolean).join(', ')).join('\n');

function openCreditsModal() {
  openModal(t('creditsTitle'), (body) => {
    hint(body, t('creditsIntro'));
    const box = document.createElement('textarea');
    Object.assign(box, { id: 'creditLines', className: 'input', readOnly: true, rows: 8, value: creditLines(activeProject()), dir: 'auto' });
    box.setAttribute('aria-label', t('creditsTitle'));
    body.appendChild(box);
    const copy = makeButton('btn primary block', t('creditsCopy'), async () => {
      const copied = navigator.clipboard ? await navigator.clipboard.writeText(box.value).then(() => true, () => false) : false;
      if (copied) showToast(t('creditsCopied')); else { box.focus(); box.select(); }
    });
    copy.id = 'btnCopyCredits';
    body.appendChild(copy);
  });
}

/********************************************************************
 * THE DIALOG
 ********************************************************************/
const stockChoice = { kind: 'video', shareAlike: false };

/** `over` is the part of the video to cover: { fromMs, toMs }. `words` are what to begin the search with. */
function openStockModal({ words = '', range = null } = {}) {
  pausePlayback();
  const p = activeProject();
  const place = range || { fromMs: state.timeMs, toMs: state.timeMs + STOCK_LENGTH_MS };
  const started = p.clips.length && !p.clips.every(c => c.starter);
  let over = !!range || !!started;
  let found = null;
  let next = null;
  let busy = null; // the search or the download that goes on
  let problem = '';
  openModal(t('stockTitle'), (body) => {
    modalClosed = () => { if (busy) busy.abort(); };
    hint(body, t('stockIntro'));
    const form = document.createElement('form');
    form.className = 'stock-search';
    const input = document.createElement('input');
    Object.assign(input, { type: 'search', id: 'stockWords', className: 'input', value: words, maxLength: 200, placeholder: t('stockWhat'), dir: 'auto', enterKeyHint: 'search', autocomplete: 'off' });
    input.setAttribute('aria-label', t('stockWhat'));
    const go = makeButton('btn primary', `${icon('search')}${t('stockSearch')}`, () => {});
    go.type = 'submit';
    go.id = 'btnStockSearch';
    form.append(input, go);
    body.appendChild(form);
    const options = document.createElement('div');
    options.className = 'stack';
    const results = document.createElement('div');
    results.className = 'stack';
    body.append(options, results);

    const look = async (more = false) => {
      if (!input.value.trim()) { input.focus(); return; }
      if (busy) busy.abort();
      const mine = busy = new AbortController();
      problem = '';
      if (!more) { found = null; next = null; }
      draw();
      try {
        const answer = await searchStock(input.value, { ...stockChoice, from: more ? next : 0, signal: mine.signal });
        if (busy !== mine) return;
        try { localStorage.setItem(STOCK_ALLOWED_KEY, '1'); } catch (e) { /* only agents need it */ }
        found = (more ? found : []).concat(answer.files);
        ({ next } = answer);
      } catch (e) {
        if (busy !== mine) return;
        problem = t(e instanceof SpeechError ? e.key : 'stockOffline');
      }
      busy = null;
      draw();
    };
    const use = async (file, tile) => {
      if (busy) return;
      const mine = busy = new AbortController();
      tile.classList.add('active');
      const label = tile.querySelector('.stock-state');
      label.setAttribute('role', 'status');
      label.textContent = t('stockBringing');
      try {
        const kept = await fetchStock(file.id, { signal: mine.signal, onProgress: (k, bytes) => { label.textContent = `${t('stockBringing')} ${k ? `${Math.floor(k * 100)}%` : `${(bytes / 1e6).toFixed(1)} MB`}`; } });
        if (busy !== mine || mine.signal.aborted || activeProject() !== p) { deleteUnusedMediaKey(kept.mediaKey); return; }
        busy = null;
        const done = editTogether(stockSteps(kept, { startMs: place.fromMs, lengthMs: place.toMs - place.fromMs, over }), { label: [`Added ${quoted(kept.credit.title)} from Wikimedia Commons`, `הוספת ${quoted(kept.credit.title)} מוויקישיתוף`] });
        if (!done) { deleteUnusedMediaKey(kept.mediaKey); return; }
        closeModal();
        showToast(t('stockAdded'));
      } catch (e) {
        if (busy !== mine) return;
        busy = null;
        problem = t(e instanceof SpeechError ? e.key : 'stockGone');
        draw();
      }
    };
    const draw = () => keepFocus(body, () => {
      options.innerHTML = '';
      const kinds = addSegmented(options, [['video', `${icon('film')}${t('stockVideos')}`], ['image', `${icon('image')}${t('stockPhotos')}`]], stockChoice.kind, (v) => { stockChoice.kind = v; if (found || busy) look(); else draw(); });
      kinds.id = 'stockKind';
      const where = addSegmented(addGroup(options, t('stockPlace')), [['over', t('stockOver')], ['row', t('stockRow')]], over ? 'over' : 'row', (v) => { over = v === 'over'; draw(); });
      where.id = 'stockPlace';
      const alike = makeSwitch('share-2', t('stockAlike'), stockChoice.shareAlike, () => { stockChoice.shareAlike = !stockChoice.shareAlike; if (found || busy) look(); else draw(); });
      alike.id = 'btnStockAlike';
      options.appendChild(alike);
      results.innerHTML = '';
      if (problem) hint(results, problem, 'notice').setAttribute('role', 'alert');
      if (busy) hint(results, t('stockLooking')).setAttribute('role', 'status');
      if (!found) return;
      if (!found.length && !busy) { hint(results, t(stockChoice.shareAlike ? 'stockNone' : 'stockNoneAlike'), 'notice'); }
      const grid = document.createElement('div');
      grid.className = 'tile-grid wide stock-grid';
      found.forEach((file) => {
        const card = document.createElement('div');
        card.className = 'stock-card';
        const tile = makeButton('tile', '', () => use(file, tile));
        const img = document.createElement('img');
        Object.assign(img, { alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', src: file.thumb });
        const name = document.createElement('span');
        name.innerHTML = `<bdi>${esc(file.title)}</bdi>${file.durationMs ? ` · <bdi dir="ltr" class="mono">${fmtTimeShort(file.durationMs)}</bdi>` : ''}`;
        const at = document.createElement('span');
        at.className = 'stock-state';
        tile.append(img, name, at);
        const by = document.createElement('a');
        Object.assign(by, { href: file.page, target: '_blank', rel: 'noopener noreferrer', className: 'stock-by' });
        by.innerHTML = `<bdi>${esc(file.author)}</bdi> · <bdi dir="ltr">${esc(file.license)}</bdi>`;
        card.append(tile, by);
        grid.appendChild(card);
      });
      results.appendChild(grid);
      if (next && !busy) { const more = makeButton('btn block', t('stockMore'), () => look(true)); more.id = 'btnStockMore'; results.appendChild(more); }
    });
    form.addEventListener('submit', (e) => { e.preventDefault(); look(); });
    draw();
    input.focus();
  });
}
