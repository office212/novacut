// @ts-check
// The rules of the design: readable in both themes, usable with a keyboard, and the preview in view on phones.
const { test, expect } = require('@playwright/test');

async function open(page, theme = 'dark', lang = 'en') {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(([t, l]) => { localStorage.setItem('novacut_theme', t); localStorage.setItem('novacut_lang', l); }, [theme, lang]);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  return errors;
}

/** Runs in the page: texts that are too faint (under 4.5:1) or too small (under 12px), and controls without a name. */
function findUnreadable() {
  const rgba = (s) => { const m = (s.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number); return [m[0], m[1], m[2], m[3] === undefined ? 1 : m[3]]; };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const light = (c) => {
    const [r, g, b] = c.slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  /** The color behind an element, or null when that is a picture. */
  const behind = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const style = getComputedStyle(e);
      if (style.backgroundImage !== 'none') return null;
      layers.push(rgba(style.backgroundColor));
      if (rgba(style.backgroundColor)[3] === 1) break;
    }
    return layers.reverse().reduce((below, c) => over(c, below), [0, 0, 0, 1]);
  };
  const out = [];
  const dialog = document.querySelector('.modal-backdrop:not(.hidden)');
  (dialog || document.body).querySelectorAll('*').forEach((el) => {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
    if (el.matches('button, a, input, textarea') && !(el.getAttribute('aria-label') || el.textContent.trim() || (el.labels || []).length)) out.push(`no name: ${el.outerHTML.slice(0, 80)}`);
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
    if (!text || el.closest('.text-sample')) return;
    const style = getComputedStyle(el);
    if (parseFloat(style.fontSize) < 12) out.push(`${style.fontSize}: ${text}`);
    const back = behind(el);
    if (!back || el.closest(':disabled')) return;
    const [a, b] = [light(over(rgba(style.color), back)), light(back)];
    const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (contrast < 4.5) out.push(`${contrast.toFixed(2)}:1: ${text}`);
  });
  return out;
}

for (const theme of ['dark', 'light']) {
  test(`every panel and dialog can be read in the ${theme} theme`, async ({ page }) => {
    const errors = await open(page, theme);
    const check = async (name) => expect(await page.evaluate(findUnreadable), name).toEqual([]);
    for (const shelf of ['media', 'text', 'stickers', 'audio', 'filters', 'brand']) {
      await page.evaluate((s) => { state.activeShelf = s; renderShelf(); }, shelf);
      await check(`library: ${shelf}`);
    }
    for (const tab of ['filter', 'adjust', 'trim', 'transform', 'transition', 'speed', 'effects']) {
      await page.evaluate((s) => { state.activeClipTab = s; refreshEditorUI(); }, tab);
      await check(`clip: ${tab}`);
    }
    for (const [type, list] of [['text', 'textLayers'], ['shape', 'shapes'], ['audio', 'audioTracks']]) {
      await page.evaluate(([ty, li]) => { state.selectedType = ty; state.selectedId = activeProject()[li][0].id; refreshEditorUI(); }, [type, list]);
      await check(`inspector: ${type}`);
    }
    for (const dialog of ['openSettingsModal', 'openExportModal', 'openMagicModal', 'openLanguageModal', 'openRatioModal', 'openPublishModal']) {
      await page.evaluate((fn) => window[fn](), dialog);
      await page.locator('.dialog').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      await check(dialog);
      await page.evaluate(() => closeModal());
    }
    await page.evaluate(() => returnToHome());
    await check('projects');
    expect(errors).toEqual([]);
  });
}

test('a dialog keeps the keyboard inside and gives it back when it closes', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard only');
  await open(page);
  await page.locator('#btnSettingsOpen').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#modalDialog')).toBeFocused();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !document.activeElement.closest('header, main'))).toBe(true);
  }
  // Settings leads on to the languages; closing that goes back to the button that started it.
  await page.locator('#modalBody .pick-row', { hasText: 'English' }).click();
  await expect(page.locator('#modalTitle')).toHaveText('Interface Language');
  await page.keyboard.press('Escape');
  await expect(page.locator('#modalBackdrop')).toBeHidden();
  await expect(page.locator('#btnSettingsOpen')).toBeFocused();
});

test('a choice in a panel keeps the keyboard where it was', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard only');
  await open(page);
  await page.locator('#inspectorTabs button', { hasText: 'Speed' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#inspectorTabs button', { hasText: 'Speed' })).toBeFocused();
  await page.locator('#inspectorBody button', { hasText: /^2x$/ }).focus();
  await page.keyboard.press('Enter');
  const picked = page.locator('#inspectorBody button', { hasText: /^2x$/ });
  await expect(picked).toBeFocused();
  await expect(picked).toHaveAttribute('aria-pressed', 'true');
});

test('no button is cut off, in any language and at any width', async ({ page, isMobile }) => {
  test.skip(isMobile, 'it sets its own sizes');
  await open(page);
  const cut = () => page.evaluate(() => [...document.querySelectorAll('header button, .panel-bar button, .transport button, .dock button')].filter((b) => {
    const r = b.getBoundingClientRect();
    if (!r.width) return false;
    const room = b.closest('.panel, .dock, header').getBoundingClientRect();
    return r.left < room.left - 1 || r.right > room.right + 1 || b.scrollWidth > b.clientWidth + 1;
  }).map((b) => `${b.id}: ${b.textContent}`));
  for (const lang of ['he', 'en', 'es', 'fr', 'de']) {
    await page.evaluate((l) => { state.lang = l; applyThemeAndLocale(); }, lang);
    for (const width of [320, 360, 411, 700, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await cut(), `${lang} at ${width}`).toEqual([]);
    }
  }
});

test('the format is picked from a list, and one Undo brings the old one back', async ({ page }) => {
  await open(page);
  const size = () => page.evaluate(() => [activeProject().outW, activeProject().outH]);
  const before = await size();
  await page.locator('#btnRatioTop').click();
  await page.locator('#modalBody .pick-row', { hasText: '1:1' }).click();
  await expect(page.locator('#modalBackdrop')).toBeHidden();
  expect(await size()).toEqual([1080, 1080]);
  await expect(page.locator('#lblRatioBadge')).toHaveText('1:1');
  await page.locator('#btnUndo').click();
  expect(await size()).toEqual(before);
});

test('a slider that was moved can be reset with the button beside its name', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { const c = activeProject().clips[0]; c.warmth = 0; state.activeClipTab = 'adjust'; refreshEditorUI(); });
  const slider = page.getByRole('slider', { name: 'Warmth' });
  const reset = page.getByRole('button', { name: 'Reset: Warmth' });
  await expect(reset).toBeDisabled();
  await slider.fill('40');
  await expect(reset).toHaveText('40');
  await reset.click();
  await expect(slider).toHaveValue('0');
  await expect(reset).toBeDisabled();
  expect(await page.evaluate(() => activeProject().clips[0].warmth)).toBe(0);
  await page.locator('#btnUndo').click();
  expect(await page.evaluate(() => activeProject().clips[0].warmth)).toBe(0.4);
});

test('projects show a picture, open with the keyboard, and are renamed with Enter', async ({ page }) => {
  await open(page);
  await page.locator('#btnNavBack').click();
  const lit = await page.locator('#projectsGrid canvas').first().evaluate((el) => {
    const canvas = /** @type {HTMLCanvasElement} */ (el);
    return Math.max(...canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data.slice(0, 3));
  });
  expect(lit).toBeGreaterThan(40);

  await page.locator('#inputSearchProjects').fill('no such project');
  await expect(page.locator('[data-open]')).toHaveCount(0);
  await page.locator('#projectsGrid button').click(); // clears the search
  await expect(page.locator('[data-open]')).toHaveCount(2);

  await page.locator('.project-foot button').first().click();
  await expect(page.locator('#renInput')).toBeFocused();
  await page.locator('#renInput').fill('My trip');
  await page.keyboard.press('Enter');
  const card = page.locator('[data-open]').first();
  await expect(card).toHaveText('My trip');
  await expect(card).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await expect(page.locator('#topTitle')).toHaveText('My trip');
});

test('mobile: the picture stays in view above the panel that is being used', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile only');
  // Without gliding: on a busy computer the glide to the library can begin after this test has scrolled in it, and takes it back.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.locator('#dockBtnText').click();
  // The library scrolled up to just below the picture, with its title showing.
  await expect.poll(async () => {
    const picture = await page.locator('.stage').boundingBox();
    const title = await page.locator('#shelfTitle').boundingBox();
    const header = await page.locator('header').boundingBox();
    return picture.y >= header.y + header.height && title.y >= picture.y + picture.height && title.y < picture.y + picture.height + 60;
  }).toBe(true);
  await expect(page.locator('#shelfBody .list-row').first()).toBeInViewport();
  // Adding something selects it, and the panel above the library gets another height. The library stays where it is.
  await page.evaluate(() => { state.activeClipTab = 'transform'; state.selectedType = 'clip'; state.selectedId = activeProject().clips[0].id; refreshEditorUI(); });
  await page.locator('#dockBtnAudio').click();
  const add = page.locator('[data-sound-add]').nth(8);
  await add.scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => new Promise((done) => { const y = scrollY; setTimeout(() => done(scrollY === y), 150); }))).toBe(true);
  const before = await add.boundingBox();
  await add.click();
  await expect(page.locator('#inspectorTabs')).toBeHidden();
  expect(Math.abs((await add.boundingBox()).y - before.y)).toBeLessThan(2);
});
