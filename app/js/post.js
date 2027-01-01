/********************************************************************
 * WHAT GOES WITH THE VIDEO: a cover picture, a title, and the text of the post. Kept in the project as `post`.
 * Nothing is sent anywhere from here: the picture is saved and the text is copied.
 ********************************************************************/
function cleanPost(raw) {
  const from = raw && typeof raw === 'object' ? raw : {};
  const { title, text, coverAtMs } = from;
  const number = (key, min, max) => (typeof from[key] === 'number' && isFinite(from[key]) ? { [key]: Math.max(min, Math.min(max, from[key])) } : {});
  const color = (key) => (/^#[0-9a-f]{6}$/i.test(from[key]) ? { [key]: from[key] } : {});
  return {
    title: String(title || '').slice(0, 100), text: String(text || '').slice(0, 5000),
    ...(COVER_DESIGNS.includes(from.coverDesign) ? { coverDesign: from.coverDesign } : {}), ...number('coverY', 0, 1), ...number('coverSize', 0.5, 1.6), ...color('coverMain'), ...color('coverInk'),
    ...(typeof coverAtMs === 'number' && coverAtMs >= 0 && isFinite(coverAtMs) ? { coverAtMs: Math.round(coverAtMs) } : {})
  };
}

/** How sharp a picture is, and whether it is well lit: more is better. */
function sharpnessOf(canvas) {
  const W = 160;
  const H = Math.max(1, Math.round(W * canvas.height / canvas.width));
  const small = document.createElement('canvas');
  small.width = W;
  small.height = H;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, W, H);
  const { data } = ctx.getImageData(0, 0, W, H);
  const light = new Float32Array(W * H);
  let mean = 0;
  for (let i = 0; i < light.length; i++) { light[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]; mean += light[i] / light.length; }
  let edges = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; edges += Math.abs(4 * light[i] - light[i - 1] - light[i + 1] - light[i - W] - light[i + W]); }
  return edges / light.length * (mean < 35 || mean > 225 ? 0.4 : 1);
}

/** The video without its words: those of the cover are its own. */
const withoutWords = (p) => ({ ...p, textLayers: [], shapes: [] });

/** The moments with the sharpest pictures, the best first, looked for at up to `looks` places. */
async function sharpMoments(p, looks = 12, signal) {
  const total = videoDurationMs(p);
  const out = [];
  for (let i = 0; i < looks; i++) {
    if (signal && signal.aborted) throw stopped();
    const atMs = Math.round(total * (i + 0.5) / looks);
    const { prev } = mainTrackAt(p, atMs);
    if (prev) continue; // in the middle of a transition
    out.push({ atMs, score: sharpnessOf(await pictureAt(withoutWords(p), atMs, 180)) });
  }
  return out.sort((a, b) => b.score - a.score).map(x => x.atMs);
}

async function sharpestMoment(p) {
  const [best] = await sharpMoments(p, 8);
  return best === undefined ? null : best;
}

function openPostModal(projectId = activeProject().id) {
  pausePlayback();
  const p = state.projects.find(x => x.id === projectId);
  openModal(t('postTitle'), (body) => {
    const titles = coverTitles(p);
    const post = { text: '', ...(p.post ? cleanPost(p.post) : {}) };
    if (!post.title) post.title = titles[0] || '';
    let sharp = null;
    let turn = 0;
    body.innerHTML = `<div class="cover-view"><canvas role="img" aria-label="${t('postCover')}"></canvas></div>`;
    const view = body.querySelector('canvas');
    const draw = () => {
      const mine = ++turn;
      coverPicture(p, post, 540).then((made) => {
        if (mine !== turn || !view.isConnected) return;
        Object.assign(view, { width: made.width, height: made.height });
        view.getContext('2d').drawImage(made, 0, 0);
      }).catch((e) => { if (!(e instanceof OperationError)) console.warn('NovaCut: no cover', e); });
    };
    view.addEventListener('pointerdown', (e) => { // the title goes up and down with the finger
      if (e.button) return;
      const { top, height } = view.getBoundingClientRect();
      const from = post.coverY === undefined ? COVER_Y[post.coverDesign || 'shade'] : post.coverY;
      const start = (e.clientY - top) / height;
      view.setPointerCapture(e.pointerId);
      view.onpointermove = (m) => { post.coverY = Math.round(Math.max(0, Math.min(1, from + (m.clientY - top) / height - start)) * 100) / 100; draw(); };
      view.onpointerup = view.onpointercancel = () => { view.onpointermove = view.onpointerup = view.onpointercancel = null; if (post.coverY !== undefined && post.coverY !== from) { keep({ coverY: post.coverY }); drawDesign(); } };
    });
    const keep = (fields) => { if (!p.post || Object.keys(fields).some(k => p.post[k] !== fields[k])) edit('setPost', fields, { projectId: p.id }); };
    const buttons = document.createElement('div');
    buttons.className = 'btn-row';
    const other = makeButton('btn', `${icon('image')}${t('postOther')}`, async () => {
      other.disabled = true;
      sharp = sharp || await sharpMoments(p).catch(() => [0]);
      other.disabled = false;
      post.coverAtMs = sharp[(sharp.indexOf(post.coverAtMs) + 1) % sharp.length] || 0;
      keep({ coverAtMs: post.coverAtMs });
      draw();
    });
    other.id = 'btnCoverOther';
    const here = makeButton('btn', `${icon('camera')}${t('postHere')}`, () => { post.coverAtMs = Math.round(state.timeMs); keep({ coverAtMs: post.coverAtMs }); draw(); });
    here.id = 'btnCoverHere';
    buttons.append(other, here);
    body.appendChild(buttons);
    const change = (fields) => { Object.assign(post, fields); keep(fields); draw(); drawDesign(); };
    const slide = (fields, how) => { Object.assign(post, fields); edit('setPost', fields, { ...how, projectId: p.id }); draw(); };
    const design = document.createElement('div');
    design.className = 'stack';
    const drawDesign = () => keepFocus(design, () => {
      design.innerHTML = '';
      const now = post.coverDesign || 'shade';
      addSegmented(addGroup(design, t('coverDesign')), COVER_DESIGNS.map(id => [id, t('coverDesign_' + id)]), now, id => change({ coverDesign: id })).id = 'coverDesigns';
      const look = coverLook(p, post);
      if (now !== 'shade') addColorRow(addGroup(design, t('coverColors')), [...new Set([look.kit.main, '#FF7A1A', '#6366F1', '#10B981', '#EF4444', '#FFD60A'])], look.main, color => change({ coverMain: color }));
      addSliderControl(design, t('coverPlace'), 0, 100, 1, Math.round((post.coverY === undefined ? COVER_Y[now] : post.coverY) * 100), COVER_Y[now] * 100, '%', (v, how) => slide({ coverY: v / 100 }, how));
      addSliderControl(design, t('coverSize'), 50, 160, 5, Math.round((post.coverSize || 1) * 100), 100, '%', (v, how) => slide({ coverSize: v / 100 }, how));
    });
    const title = addField(body, 'postName', t('postName'), post.title);
    Object.assign(title, { maxLength: 100, dir: 'auto' });
    title.addEventListener('input', () => { post.title = title.value; draw(); });
    title.addEventListener('change', () => keep({ title: title.value.trim() }));
    if (titles.length > 1) {
      const next = makeButton('btn block', `${icon('dices')}${t('coverTitleOther')}`, () => {
        title.value = post.title = titles[(titles.indexOf(post.title) + 1) % titles.length];
        keep({ title: post.title });
        draw();
      });
      next.id = 'btnCoverTitle';
      body.appendChild(next);
    }
    body.appendChild(design);
    drawDesign();
    const field = document.createElement('div');
    field.className = 'field';
    field.innerHTML = `<label for="postText">${t('postText')}</label><textarea id="postText" class="input" rows="7" maxlength="5000" dir="auto"></textarea>`;
    const text = field.querySelector('textarea');
    text.value = post.text;
    text.addEventListener('change', () => keep({ text: text.value.trim() }));
    body.appendChild(field);
    const save = makeButton('btn primary block large', `${icon('download')}${t('postSave')}`, async () => {
      save.disabled = true;
      try {
        const made = await coverPicture(p, post, 1080);
        const blob = await new Promise(resolve => made.toBlob(resolve, 'image/png'));
        downloadBlob(blob, `${safeFileName(post.title || p.name)}.png`);
        showToast(t('frameSaved'));
      } catch (e) { showToast(e instanceof OperationError ? e.reason[state.lang === 'he' ? 'he' : 'en'] : t('mediaLoadFailed')); }
      save.disabled = false;
    });
    save.id = 'btnCoverSave';
    const copy = makeButton('btn block', `${icon('copy')}${t('postCopy')}`, async () => {
      const copied = navigator.clipboard ? await navigator.clipboard.writeText(text.value).then(() => true, () => false) : false;
      if (copied) showToast(t('creditsCopied')); else { text.focus(); text.select(); }
    });
    copy.id = 'btnPostCopy';
    body.append(copy, save);
    hint(body, t('postHint'));
    if (post.coverAtMs === undefined) sharpestMoment(p).then((at) => { if (post.coverAtMs === undefined && view.isConnected) { post.coverAtMs = at || 0; draw(); } }).catch(() => {});
    draw();
  });
}
