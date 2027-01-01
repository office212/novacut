/********************************************************************
 * WHAT GOES WITH THE VIDEO: a cover picture, a title, and the text of the post. Kept in the project as `post`.
 * Nothing is sent anywhere from here: the picture is saved and the text is copied.
 ********************************************************************/
function cleanPost(raw) {
  const { title, text, coverAtMs } = raw && typeof raw === 'object' ? raw : {};
  return {
    title: String(title || '').slice(0, 100), text: String(text || '').slice(0, 5000),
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

/** The cover as a canvas: a picture of the video with the title over it. */
async function coverPicture(p, { title, coverAtMs = 0 }, shortSide = 1080) {
  const canvas = await pictureAt(withoutWords(p), Math.min(coverAtMs, Math.max(0, videoDurationMs(p) - 1)), shortSide);
  if (!title) return canvas;
  const { w: W, h: H } = previewSize(p);
  const layer = { text: title, startMs: 0, durationMs: 10000, posX: 0.5, posY: 0.5, color: '#FFFFFF', bgColor: 'transparent', font: 'display', stroke: 0, fx: 'shadow', sizeSp: 52 };
  await document.fonts.load(textFont(layer, 30), 'אa').catch(() => {});
  let lines = null;
  for (; !lines && layer.sizeSp >= 20; layer.sizeSp -= 3) lines = breakLines(p, layer, title, 4);
  layer.sizeSp += 3;
  layer.text = lines || title;
  const ctx = canvas.getContext('2d');
  const k = canvas.width / W;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  const box = measureTextLayer(ctx, layer, H);
  const top = H * 0.9 - box.h;
  layer.posY = (top + box.h / 2) / H;
  const shade = ctx.createLinearGradient(0, top - H * 0.16, 0, H);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(0.45, 'rgba(0,0,0,0.62)');
  shade.addColorStop(1, 'rgba(0,0,0,0.82)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, top - H * 0.16, W, H - top + H * 0.16);
  drawTextLayer(ctx, layer, 5000, W, H, false);
  return canvas;
}

function openPostModal(projectId = activeProject().id) {
  pausePlayback();
  const p = state.projects.find(x => x.id === projectId);
  openModal(t('postTitle'), (body) => {
    const post = { title: p.name, text: '', ...(p.post ? cleanPost(p.post) : {}) };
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
    const title = addField(body, 'postName', t('postName'), post.title);
    Object.assign(title, { maxLength: 100, dir: 'auto' });
    title.addEventListener('input', () => { post.title = title.value; draw(); });
    title.addEventListener('change', () => keep({ title: title.value.trim() }));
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
