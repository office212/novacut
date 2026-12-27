/********************************************************************
 * BRAND: the logo, a branded opening and ending, and the before and after pair
 ********************************************************************/
const CARD_MS = 3000; // how long the opening, the ending and each photo of a pair are shown
const BRAND_WHITE = '#FFFFFF';
const BRAND_ACCENT = '#FF7A1A';

/** The media key of the logo, or '' if there is none or its file is gone. */
function brandLogo() {
  return missingMedia.has(state.brand.logoKey) ? '' : state.brand.logoKey;
}

/** Keeps a picture as the logo of every project. */
async function setBrandLogo(file) {
  const key = uid();
  const url = URL.createObjectURL(file);
  try {
    const kept = await keepImage(key, file, url);
    // Without its file it would be gone the next time.
    if (kept.imgData) throw new Error('not stored');
    const old = state.brand.logoKey;
    state.brand.logoKey = key;
    saveBrand();
    deleteUnusedMediaKey(old);
    showToast(t('logoSaved'));
  } catch (e) {
    deleteUnusedMediaKey(key);
    showToast(t('logoFailed'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function saveBrand() {
  try { localStorage.setItem('novacut_brand', JSON.stringify(state.brand)); } catch (e) {}
}

function brandLine(text, startMs, endMs, posY, sizeSp, color, animIn, extra) {
  return Object.assign({
    id: uid(), text, startMs, durationMs: endMs - startMs, posX: 0.5, posY, sizeSp, color, bgColor: 'transparent',
    font: 'sans', animIn, animOut: 'none'
  }, extra);
}

/**
 * The logo, right above the name. It has the whole frame (see isFreeOverlay in render.js), of which it takes `size`,
 * or less if it is tall. `bottom` is where it ends, from 0 (top of the frame) to 1. `shape` is its width / height.
 */
function logoClip(p, imgKey, shape, startMs, size, bottom) {
  const round = (v) => Math.round(v * 1000) / 1000;
  const tall = Math.min(1, p.outW / p.outH / shape); // the height of the whole logo in the frame, at full size
  const scale = Math.min(size, 0.24 / tall);
  return newMediaClip('image', { name: t('logo') }, {
    imgKey, pip: true, pipCorner: 4, fit: 'fit', startMs, durationMs: CARD_MS, transitionIn: 'none',
    scale: round(scale), posY: round(2 * bottom - scale * tall - 1)
  });
}

/** The name over the beginning of the video, and a dark card with everything at its end. */
async function addOpeningAndEnding() {
  const { name, phone, website } = state.brand;
  const logo = brandLogo();
  const url = logo && await mediaUrl(logo);
  const picture = url && await loadElement(new Image(), 'load', url).catch(() => null);
  const p = activeProject();
  commitEdit(() => {
    const over = { fx: 'shadow' }; // to be read over any picture
    p.textLayers.push(brandLine(name, 0, CARD_MS, 0.48, 34, BRAND_WHITE, 'zoom', over));
    if (phone) p.textLayers.push(brandLine(phone, 300, CARD_MS, 0.62, 22, BRAND_ACCENT, 'fade', over));

    const card = newMediaClip('color', { name }, { src: '#0A0A0A', durationMs: CARD_MS, transitionIn: 'none' });
    p.clips.push(card);
    relayoutMainClips(p);
    const from = card.startMs;
    const to = from + CARD_MS;
    p.textLayers.push(brandLine(name, from, to, 0.42, 32, BRAND_WHITE, 'fade'));
    if (phone) p.textLayers.push(brandLine(phone, from + 200, to, 0.56, 28, BRAND_ACCENT, 'slide-up'));
    if (website) p.textLayers.push(brandLine(website, from + 400, to, 0.68, 22, BRAND_WHITE, 'fade'));
    if (picture) {
      const shape = picture.naturalWidth / picture.naturalHeight || 1;
      p.clips.push(logoClip(p, logo, shape, 0, 0.35, 0.42), logoClip(p, logo, shape, from, 0.4, 0.36));
    }
  });
  showToast(t('brandAdded'));
}

/** Compares two photos and puts them on the timeline one after the other, each with its label. */
function openBeforeAfterModal() {
  pausePlayback();
  refreshEditorUI();
  // Each is { imgKey, imgData } of a clip, or { file } that was just chosen; `url` is what shows it.
  const photos = (activeProject().clips || []).filter(c => c.type === 'image' && !c.pip && c.imgKey).slice(0, 2)
    .map(({ imgKey, imgData }) => ({ imgKey, imgData }));
  const labels = [t('beforeLabel'), t('afterLabel')];

  openModal(t('beforeAfter'), (body) => {
    body.innerHTML = `
      <div class="compare" dir="ltr">
        <img alt="" hidden /><img alt="" hidden />
        <span class="compare-line"><span>${icon('chevrons-left-right')}</span></span>
        <span class="compare-name" dir="auto">${labels[0]}</span><span class="compare-name" dir="auto">${labels[1]}</span>
        <input type="range" min="0" max="100" value="50" aria-label="${t('compareSlider')}" />
      </div>
      <div class="btn-row"></div>
    `;
    const box = body.querySelector('.compare');
    const [after, before] = box.querySelectorAll('img');
    const slider = box.querySelector('input');
    slider.addEventListener('input', () => {
      box.style.setProperty('--at', `${slider.value}%`);
      slider.setAttribute('aria-valuetext', `${slider.value}%`);
    });

    const add = makeButton('btn primary block large', icon('plus') + t('addToTimeline'), async () => {
      add.disabled = true;
      if (await addBeforeAfter(photos, labels)) closeModal();
      else add.disabled = false;
    });
    add.id = 'btnAddPair';
    const pickers = ['beforePhoto', 'afterPhoto'].map((label, i) => {
      const b = makeButton('btn', `${icon('image')}${t(label)}`, () => pickFiles('image/*', false, ([file]) => show(i, { file })));
      b.dataset.photo = String(i);
      return b;
    });
    body.querySelector('.btn-row').append(...pickers);
    body.appendChild(add);

    const show = async (i, photo) => {
      const url = photo.file ? URL.createObjectURL(photo.file) : await mediaUrl(photo.imgKey) || photo.imgData;
      const img = i ? after : before;
      try {
        await loadElement(new Image(), 'load', url); // a file that can't be opened leaves the photo that is there
        await loadElement(img, 'load', url);
        photos[i] = photo;
        img.hidden = false;
      } catch (e) {
        if (photo.file) showToast(t('imageLoadFailed') + ': ' + photo.file.name);
        if (!photos[i] || photos[i] === photo) { photos[i] = null; img.hidden = true; }
      } finally {
        if (photo.file) URL.revokeObjectURL(url);
      }
      pickers[i].querySelector('.icon').outerHTML = icon(photos[i] ? 'check' : 'image');
      add.disabled = !photos[0] || !photos[1];
    };
    add.disabled = true;
    photos.forEach((photo, i) => show(i, photo));
  });
}

async function addBeforeAfter(photos, labels) {
  const p = activeProject();
  const clips = [];
  for (const [i, { file, imgKey, imgData }] of photos.entries()) {
    let picture = imgData ? { imgKey, imgData } : { imgKey };
    if (file) {
      const url = URL.createObjectURL(file);
      try {
        picture = await keepImage(uid(), file, url);
      } catch (e) {
        showToast(t('imageLoadFailed') + ': ' + file.name);
        return false;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    clips.push(newMediaClip('image', { name: t(i ? 'afterName' : 'beforeName') },
      Object.assign({ durationMs: CARD_MS, transitionIn: i ? 'fade' : 'none' }, picture)));
  }
  if (activeProject() !== p) return false;
  commitEdit(() => {
    dropStarterScene(p);
    p.clips.push(...clips);
    relayoutMainClips(p);
    clips.forEach((c, i) => p.textLayers.push(
      brandLine(labels[i], c.startMs, c.startMs + CARD_MS, 0.12, 30, i ? BRAND_ACCENT : BRAND_WHITE, 'none', { bgColor: '#000000CC' })));
    state.selectedType = 'clip';
    state.selectedId = clips[0].id;
  });
  showToast(t('beforeAfterAdded'));
  return true;
}
