/********************************************************************
 * THE PUBLISHING DIALOG: what waits for the person, what is out and how it did, the weekly times, and the keys.
 ********************************************************************/
const networkName = (id) => t('network_' + id);
const whenWords = (ms) => `<bdi>${esc(new Intl.DateTimeFormat(state.lang, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(ms))}</bdi>`;
const grouped = (n) => `<bdi dir="ltr">${new Intl.NumberFormat(state.lang, { maximumFractionDigits: n < 10 && n % 1 ? 1 : 0 }).format(n)}</bdi>`;
const dayName = (day) => new Intl.DateTimeFormat(state.lang, { weekday: 'long' }).format(new Date(2026, 1, 1 + day)); // the 1st of February 2026 was a Sunday

/** Puts the files of an export in the queue: one post for each network that they were made for. */
async function queueExport(p, made) {
  const title = (p.post && p.post.title) || coverTitles(p)[0] || p.name;
  const text = (p.post && p.post.text) || '';
  let added = 0;
  for (const { video, fileName, format, places } of made) {
    const networks = [...new Set(places.map(id => PLACES[id].network || 'other'))];
    for (const network of networks.length ? networks : [format === '16:9' ? 'youtube' : 'other']) {
      if (await addPost({ video, fileName, format, places, projectName: p.name, durationMs: videoDurationMs(p), network, title, text })) added++;
    }
  }
  return added;
}

let publishTab = 'waiting';
let signingIn = null; // stops a sign-in that is waited for

function openPublishModal(tab = publishTab) {
  pausePlayback();
  publishTab = tab;
  const urls = new Map();
  let notice = '';
  let quiet = false;
  openModal(t('publishTitle'), (body) => {
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      const waiting = readPosts().filter(x => x.status !== 'published').length;
      addSegmented(body, [['waiting', `${t('publishWaiting')}${waiting ? ` (${waiting})` : ''}`], ['results', t('publishResults')], ['times', t('publishTimes')], ['keys', t('publishKeys')]], publishTab, (id) => { publishTab = id; notice = ''; draw(); }).id = 'publishTabs';
      if (notice) hint(body, notice, 'notice').setAttribute('role', 'alert');
      notice = '';
      const panel = document.createElement('div');
      panel.className = 'grid gap-4';
      body.appendChild(panel);
      ({ waiting: drawWaiting, results: drawResults, times: drawTimes, keys: drawKeys })[publishTab](panel, { draw, urls, tell: (words) => { notice = words; draw(); }, quietly: (work) => { quiet = true; work(); quiet = false; } });
    });
    const changed = (id) => { // while something is sent, only its line is drawn again
      if (quiet) return;
      const line = id && body.querySelector(`[data-post="${id}"] .progress > *`);
      if (id) { if (line) { line.style.width = `${sendingNow.get(id).share * 100}%`; line.parentElement.previousElementSibling.textContent = `${Math.round(sendingNow.get(id).share * 100)}%`; } return; }
      if (!body.contains(document.activeElement) || !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) draw(); // nobody loses what they write
    };
    postListeners.add(changed);
    modalClosed = () => { postListeners.delete(changed); urls.forEach(url => URL.revokeObjectURL(url)); if (signingIn) signingIn.abort(); };
    draw();
  });
}

function drawWaiting(root, tools) {
  const posts = readPosts().filter(x => x.status !== 'published');
  hint(root, t('publishIntro'));
  if (!posts.length) { hint(root, t('publishNone'), 'notice'); return; }
  posts.forEach(post => root.appendChild(postCard(post, tools)));
}

/** One post: everything that will be seen of it, and the button that approves it. */
function postCard(post, { draw, urls, tell, quietly }) {
  const card = document.createElement('article');
  card.className = 'post-card';
  card.dataset.post = post.id;
  const { icon: name, direct, titleMax, textMax, page } = NETWORKS[post.network];
  const sending = sendingNow.has(post.id);
  card.innerHTML = `
    <header><span class="list-icon">${icon(name)}</span><span class="list-text"><b>${networkName(post.network)}${post.place ? ` · ${t('place_' + post.place)}` : ''}</b><small><bdi>${esc(post.projectName)}</bdi> · <bdi dir="ltr">${esc(post.format)} · ${fmtTimeShort(post.durationMs)} · ${fmtSize(post.sizeBytes)}</bdi></small></span></header>
    ${post.by === 'agent' ? `<p class="hint">${icon('bot')} ${t('postByAgent')}</p>` : ''}
    ${post.problem ? `<p class="notice" role="alert">${esc(post.problem)}</p>` : ''}
    ${post.status === 'ready' ? `<p class="notice">${t('postReady')}${post.at ? ` ${whenWords(post.at)}` : ''}</p>` : ''}
  `;
  const say = (e) => { if (e instanceof SpeechError) tell(t(e.key).replace('{detail}', e.message)); else throw e; };
  if (sending || post.status === 'sending') {
    card.insertAdjacentHTML('beforeend', `<div class="stack" role="status"><span>${t(post.status === 'sending' ? 'postSending' : 'postSigningIn')}</span><span class="mono" dir="ltr">${Math.round((sending ? sendingNow.get(post.id).share : 0) * 100)}%</span><div class="progress"><div style="width: ${(sending ? sendingNow.get(post.id).share : 0) * 100}%"></div></div></div>`);
    if (sending) {
      const stop = makeButton('btn block', t('postStop'), () => { const now = sendingNow.get(post.id); if (now) now.stop.abort(); });
      stop.dataset.stop = '';
      card.appendChild(stop);
    }
    return card;
  }
  const view = document.createElement('video');
  Object.assign(view, { controls: true, playsInline: true, preload: 'metadata' });
  view.setAttribute('aria-label', t('postWatch'));
  card.appendChild(view);
  const show = (url) => { view.src = url; };
  if (urls.has(post.id)) show(urls.get(post.id));
  else postFile(post.id).then((file) => {
    if (!file) { view.replaceWith(Object.assign(document.createElement('p'), { className: 'notice', textContent: t('postNoFile') })); return; }
    urls.set(post.id, URL.createObjectURL(file));
    show(urls.get(post.id));
  });

  const change = (fields) => {
    Object.assign(post, fields);
    quietly(() => rewritePost(post.id, fields)); // drawing it again now would take away the button that is being pressed
    if (post.status !== 'waiting') setTimeout(() => { if (card.isConnected && !card.contains(document.activeElement)) draw(); }, 400); // it has to be approved again
  };
  addSelect(card, `postNetwork-${post.id}`, t('postNetwork'), Object.keys(NETWORKS).map(id => [id, networkName(id)]), post.network, (network) => { change({ network, place: null }); draw(); });
  const length = (field, max) => {
    const small = document.createElement('small');
    small.className = 'hint';
    const write = () => { small.innerHTML = `<bdi dir="ltr">${field.value.length} / ${max}</bdi>`; small.classList.toggle('over', field.value.length > max); };
    field.addEventListener('input', write);
    field.parentElement.appendChild(small);
    write();
  };
  let title = null;
  if (titleMax) {
    title = addField(card, `postTitle-${post.id}`, t('postName'), post.title);
    Object.assign(title, { dir: 'auto', maxLength: 255 });
    title.addEventListener('change', () => change({ title: title.value.trim() }));
    length(title, titleMax);
  }
  const box = document.createElement('div');
  box.className = 'field';
  box.innerHTML = `<label for="postWords-${post.id}">${t('postText')}</label><textarea id="postWords-${post.id}" class="input" rows="4" maxlength="5000" dir="auto"></textarea>`;
  const text = box.querySelector('textarea');
  text.value = post.text;
  text.addEventListener('change', () => change({ text: text.value.trim() }));
  card.appendChild(box);
  length(text, textMax);
  const written = () => { // what is in the fields now is what is approved
    const fields = { ...(title && title.value.trim() !== post.title ? { title: title.value.trim() } : {}), ...(text.value.trim() !== post.text ? { text: text.value.trim() } : {}) };
    if (Object.keys(fields).length) change(fields);
    return { ...post };
  };

  if (post.network === 'youtube') {
    addSelect(card, `postPrivacy-${post.id}`, t('postPrivacy'), ['public', 'unlisted', 'private'].map(id => [id, t('privacy_' + id)]), post.privacy, (privacy) => { change({ privacy }); });
    const kids = makeSwitch('user-round', t('postForKids'), post.forKids, () => { change({ forKids: !post.forKids }); setOn(kids, post.forKids); });
    kids.dataset.kids = '';
    card.appendChild(kids);
  }

  // When: now, at the next weekly time, or at another one.
  const slot = nextSlot(post.network);
  const when = addGroup(card, t('postWhen'));
  let at = null;
  const chosen = { now: () => null, slot: () => slot, other: () => (other.value ? new Date(other.value).getTime() : NaN) };
  let choice = post.status === 'ready' && post.at ? 'other' : 'now';
  const local = (ms) => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
  const other = document.createElement('input');
  Object.assign(other, { type: 'datetime-local', className: 'input', value: local(post.at || slot || Date.now() + DAY_MS) });
  other.setAttribute('aria-label', t('postOtherTime'));
  const sendable = direct && canSend(post.network);
  const go = makeButton('btn primary block large', '', async () => {
    at = chosen[choice]();
    if (Number.isNaN(at)) { tell(t('postNoTime')); return; }
    const approved = written();
    if (!sendable) {
      try { makeReady(approved, at); } catch (e) { say(e); return; }
      draw();
      return;
    }
    const sent = publishPost(approved, at);
    draw(); // it says now that it waits for the sign-in, or is on its way
    try { if (await sent) showToast(t(at ? 'postPlanned' : 'postOut')); } catch (e) { say(e); return; }
    draw();
  });
  go.dataset.approve = '';
  const label = () => {
    const time = choice === 'slot' && slot ? whenWords(slot) : '';
    go.innerHTML = `${icon(sendable ? 'send' : 'check')}<span>${sendable ? (choice === 'now' ? t('approveNow') : t('approveAt').replace('{time}', time || t('postOtherTime'))) : t('approveReady')}</span>`;
    other.hidden = choice !== 'other';
  };
  const choices = addSegmented(when, [['now', t('whenNow')], ['slot', t('whenSlot')], ['other', t('whenOther')]], choice, (id) => { choice = id; choices.querySelectorAll('button').forEach(b => setOn(b, b.dataset.value === id)); label(); });
  const slotButton = choices.querySelector('[data-value="slot"]');
  slotButton.disabled = !slot;
  hint(when, '').innerHTML = slot ? t('slotNext').replace('{time}', whenWords(slot)) : t('slotNone');
  when.appendChild(other);
  label();
  hint(card, '').innerHTML = (sendable ? t('approveWhat') : direct ? t('approveNoKey') : t('approveByHand')).replaceAll('{network}', networkName(post.network));
  card.appendChild(go);

  if (post.status === 'ready') {
    const row = document.createElement('div');
    row.className = 'btn-row';
    const file = async () => { const blob = await postFile(post.id); return blob && new File([blob], post.fileName, { type: blob.type.split(';')[0] }); };
    const probe = new File([''], post.fileName, { type: 'video/mp4' });
    if (!isNativeApp() && navigator.canShare && navigator.canShare({ files: [probe] })) {
      row.appendChild(makeButton('btn', `${icon('share-2')}${t('share')}`, async () => { const f = await file(); if (f) navigator.share({ files: [f], text: [post.title, post.text].filter(Boolean).join('\n\n') }).catch((e) => { if (e.name !== 'AbortError') showToast(t('shareFailed')); }); }));
    }
    row.appendChild(makeButton('btn', `${icon('download')}${t('postSaveVideo')}`, async () => { const f = await file(); if (f) downloadBlob(f, post.fileName); }));
    row.appendChild(makeButton('btn', `${icon('copy')}${t('postCopy')}`, async () => {
      const copied = navigator.clipboard ? await navigator.clipboard.writeText([titleMax ? post.title : '', post.text].filter(Boolean).join('\n\n')).then(() => true, () => false) : false;
      if (copied) showToast(t('creditsCopied')); else { text.focus(); text.select(); }
    }));
    if (page) {
      const open = document.createElement('a');
      Object.assign(open, { className: 'btn', href: page, target: '_blank', rel: 'noopener noreferrer' });
      open.innerHTML = `${icon('move-up-right')}${t('postOpenSite').replace('{network}', networkName(post.network))}`;
      row.appendChild(open);
    }
    card.appendChild(row);
    const url = addField(card, `postUrl-${post.id}`, t('postUrl'), '');
    Object.assign(url, { dir: 'ltr', type: 'url', placeholder: 'https://' });
    const did = makeButton('btn block', `${icon('badge-check')}${t('postDid')}`, () => { markPublished(post.id, url.value.trim()); draw(); });
    did.dataset.did = '';
    card.appendChild(did);
  }
  const gone = makeButton('btn ghost block danger', `${icon('trash-2')}${t('postRemove')}`, () => { if (confirm(t('postRemoveSure'))) { removePost(post.id); draw(); } });
  gone.dataset.remove = '';
  card.appendChild(gone);
  return card;
}

function drawTimes(root, { draw }) {
  hint(root, t('slotsIntro'));
  const slots = readSlots();
  const list = document.createElement('ul');
  list.className = 'stack plain-list';
  slots.forEach((slot) => {
    const row = document.createElement('li');
    row.className = 'list-row';
    row.innerHTML = `<span class="list-icon">${icon('clock')}</span><span class="list-text"><b>${esc(dayName(slot.day))}</b><small class="mono" dir="ltr">${slot.time}</small></span>`;
    const gone = makeButton('btn ghost icon-only', icon('trash-2'), () => { keepSlots(readSlots().filter(s => !(s.day === slot.day && s.time === slot.time))); draw(); });
    gone.setAttribute('aria-label', `${t('delete')}: ${dayName(slot.day)} ${slot.time}`);
    row.appendChild(gone);
    list.appendChild(row);
  });
  if (slots.length) root.appendChild(list); else hint(root, t('slotsNone'), 'notice');
  const form = document.createElement('div');
  form.className = 'slot-form';
  const chosen = { day: new Date().getDay() };
  addSelect(form, 'slotDay', t('slotDay'), [0, 1, 2, 3, 4, 5, 6].map(d => [String(d), dayName(d)]), String(chosen.day), (d) => { chosen.day = Number(d); });
  const time = addField(form, 'slotTime', t('slotTime'), '19:00');
  Object.assign(time, { type: 'time', value: '19:00' });
  root.appendChild(form);
  const add = makeButton('btn primary block', `${icon('plus')}${t('slotAdd')}`, () => { if (!time.value) return; keepSlots([...slots, { day: chosen.day, time: time.value.slice(0, 5) }]); draw(); });
  add.id = 'btnSlotAdd';
  root.appendChild(add);
  hint(root, t('slotsHint'));
}

function drawKeys(root, { draw }) {
  hint(root, t('keysIntro'));
  const part = (network, intro) => {
    const g = addGroup(root, `${networkName(network)}`);
    const state = hint(g, canSend(network) ? t('keyGiven') : t('keyMissing'), 'notice');
    hint(g, '').innerHTML = intro;
    return [g, () => { state.textContent = canSend(network) ? t('keyGiven') : t('keyMissing'); }];
  };
  const field = (g, key, label, place, changed, more = {}) => {
    const input = addField(g, key, t(label), connections[key]);
    Object.assign(input, { dir: 'ltr', autocomplete: 'off', spellcheck: false, maxLength: 500, placeholder: place, ...more });
    input.addEventListener('input', () => { connections[key] = input.value.trim(); changed(); });
    input.addEventListener('change', keepConnections);
  };
  if (isNativeApp()) hint(addGroup(root, networkName('youtube')), t('keysNotInApp'), 'notice');
  else {
    const [g, changed] = part('youtube', t('keyYouTubeHow').replace('{origin}', `<bdi dir="ltr" class="mono">${esc(location.origin)}</bdi>`).replace('{address}', `<bdi dir="ltr" class="mono">${esc(returnAddress())}</bdi>`));
    field(g, 'youtubeClient', 'keyYouTube', '….apps.googleusercontent.com', () => { googleToken.value = ''; changed(); });
  }
  const [g, changed] = part('facebook', t('keyFacebookHow'));
  field(g, 'facebookPage', 'keyFacebookPage', '1234567890', changed, { inputMode: 'numeric' });
  field(g, 'facebookKey', 'keyFacebook', '', changed, { type: 'password' });
  const keep = makeSwitch('save', t('cloudKeep'), connections.keepKey, () => { connections.keepKey = !connections.keepKey; keepConnections(); setOn(keep, connections.keepKey); });
  keep.id = 'btnFacebookKeep';
  g.appendChild(keep);
  hint(root, t('keysOthers'));
  const forget = makeButton('btn block danger', `${icon('trash-2')}${t('keysForget')}`, () => { Object.assign(connections, { youtubeClient: '', facebookPage: '', facebookKey: '', keepKey: false }); googleToken.value = ''; localStorage.removeItem(CONNECT_KEY); draw(); });
  forget.id = 'btnKeysForget';
  root.appendChild(forget);
}

/** One way in which the better videos are alike, in words. */
function ideaWords({ trait, value, views, count: n, others, otherCount }) {
  const name = trait === 'day' ? t('trait_day').replace('{day}', esc(dayName(Number(value)))) : t(`trait_${trait}_${value}`);
  return t('ideaLine').replace('{what}', `<b>${name}</b>`).replace('{views}', grouped(views)).replace('{n}', n).replace('{others}', grouped(others)).replace('{m}', otherCount);
}

/** How a video did, in words. */
function resultWords(r) {
  if (r.state === 'uncounted') return t('resultUncounted');
  const views = t('resultViews').replace('{views}', grouped(r.views));
  if (r.state === 'early') return `${views} ${t('resultEarly').replace('{days}', r.days)}`;
  if (r.state === 'few') return `${views} ${t('resultFew').replace('{have}', r.have).replace('{need}', USUAL_NEEDS)}`;
  const usual = grouped(r.usual);
  const told = r.times === null ? '' : r.times >= 1.1 ? t('resultMore').replace('{times}', grouped(Math.round(r.times * 10) / 10)) : r.times <= 0.9 ? t('resultLess').replace('{percent}', grouped(Math.round(r.times * 100))) : t('resultUsual');
  return `${views} ${told} ${t(r.atWeek ? 'resultBasisWeek' : 'resultBasis').replace('{usual}', usual).replace('{n}', r.others)}`;
}

function drawResults(root, { draw, tell }) {
  const all = publishedVideos();
  const planned = readPosts().filter(x => x.status === 'published' && x.publishedAt > Date.now()).sort((a, b) => a.publishedAt - b.publishedAt);
  hint(root, t('resultsIntro'));
  if (canSend('youtube')) {
    const ask = makeButton('btn block', `${icon('repeat')}<span>${t(signingIn ? 'postSigningIn' : 'resultsCount')}</span>`, async () => {
      if (signingIn) { signingIn.abort(); return; }
      signingIn = new AbortController();
      const work = countOnYouTube(signingIn.signal);
      draw();
      try { const n = await work; signingIn = null; tell(t('resultsCounted').replace('{n}', n)); } catch (e) {
        signingIn = null;
        if (e.name === 'AbortError') { if (root.isConnected || document.getElementById('publishTabs')) draw(); return; }
        tell(e instanceof SpeechError ? t(e.key).replace('{detail}', e.message) : t('postNoAnswer'));
      }
    });
    ask.id = 'btnCountYouTube';
    root.appendChild(ask);
  } else hint(root, t('resultsNoKey'));

  const next = addGroup(root, t('ideasTitle'));
  next.id = 'whatNext';
  const found = whatWorked(all);
  if (!found.enough) hint(next, t('ideasFew').replace('{have}', found.have).replace('{need}', IDEAS_NEED), 'notice');
  else if (!found.ideas.length) hint(next, t('ideasNone').replace('{n}', found.have), 'notice');
  else {
    const list = document.createElement('ol');
    list.className = 'stack idea-list';
    list.innerHTML = found.ideas.map(x => `<li>${ideaWords(x)}</li>`).join('');
    next.appendChild(list);
    hint(next, t('ideasHint').replace('{n}', found.have).replace('{network}', networkName(found.network)));
  }

  const group = (label, list, words) => {
    if (!list.length) return;
    const g = addGroup(root, label);
    list.slice(0, 100).forEach((post) => {
      const row = document.createElement('article');
      row.className = 'result-row';
      row.dataset.result = post.id;
      row.innerHTML = `<b dir="auto">${esc(post.title || post.projectName || networkName(post.network))}</b><small>${networkName(post.network)} · ${whenWords(post.publishedAt)}</small><p>${words(post)}</p>`;
      if (post.url) row.insertAdjacentHTML('beforeend', `<a href="${esc(post.url)}" target="_blank" rel="noopener noreferrer">${t('resultOpen')}</a>`);
      if (post.publishedAt <= Date.now() && !post.id.startsWith('h-') && !(post.network === 'youtube' && canSend('youtube') && post.remoteId)) {
        const typed = addField(row, `views-${post.id}`, t('resultType'), '');
        Object.assign(typed, { type: 'number', min: 0, inputMode: 'numeric', dir: 'ltr' });
        typed.addEventListener('change', () => { const n = Math.round(Number(typed.value)); if (typed.value && n >= 0 && n < 1e12) { typeCount(post.id, n); typed.blur(); draw(); } });
      }
      if (!post.id.startsWith('h-')) {
        const gone = makeButton('btn ghost icon-only', icon('trash-2'), () => { if (confirm(t('resultRemoveSure'))) { removePost(post.id); draw(); } });
        gone.setAttribute('aria-label', `${t('postRemove')}: ${post.title}`);
        row.appendChild(gone);
      }
      g.appendChild(row);
    });
  };
  group(t('resultsPlanned'), planned, () => t('resultPlanned'));
  group(t('resultsOut'), all, post => resultWords(howItDid(post, all)));
  if (!all.length && !planned.length) hint(root, t('resultsNothing'), 'notice');
}
