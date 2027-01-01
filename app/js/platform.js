if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    const rad = Math.min(typeof r === 'number' ? r : 6, w / 2, h / 2);
    this.moveTo(x + rad, y);
    this.arcTo(x + w, y, x + w, y + h, rad);
    this.arcTo(x + w, y + h, x, y + h, rad);
    this.arcTo(x, y + h, x, y, rad);
    this.arcTo(x, y, x + w, y, rad);
    this.closePath();
    return this;
  };
}

/** How to scroll somewhere: gliding, or at once for whoever asked their device for less motion. */
const glide = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

// Escapes user text before it goes into an HTML template.
function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

// Turns a project name into a download file name that every browser accepts (ASCII only).
function safeFileName(name) {
  const ascii = String(name || '').normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_').replace(/^[_.]+|[_.]+$/g, '').slice(0, 60);
  return ascii ? 'NovaCut_' + ascii : 'NovaCut';
}

// Native plugin proxies (Android app only), created once through the bundled Capacitor runtime.
const capPlugins = {};
function capPlugin(name) {
  if (!capPlugins[name]) capPlugins[name] = window.Capacitor.registerPlugin(name);
  return capPlugins[name];
}

// True inside the Android app (Capacitor); false in a normal browser.
function isNativeApp() {
  return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// In the Android app, browser downloads don't exist: write the file to the app cache
// and open the system share sheet so the user can save it to Files, Drive, Gallery, etc.
async function nativeSaveBlob(blob, fileName) {
  const Filesystem = capPlugin('Filesystem');
  const Share = capPlugin('Share');
  try {
    const written = await Filesystem.writeFile({ path: fileName, data: await blobToBase64(blob), directory: 'CACHE' });
    await Share.share({ title: fileName, files: [written.uri], dialogTitle: fileName });
  } catch (e) {
    if (!/cancel/i.test(String(e && e.message))) {
      console.warn('NovaCut: could not save file', e);
      showToast(t('saveFailed'));
    }
  }
}

function downloadBlob(blob, fileName) {
  if (isNativeApp()) {
    nativeSaveBlob(blob, fileName);
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const MediaDB = (() => {
  const DB_NAME = 'novacut_media_v1';
  const STORE = 'blobs';
  let dbPromise = null;
  function open() {
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
    return dbPromise;
  }
  async function put(key, blob) {
    const db = await open();
    if (!db || !key || !blob) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(blob, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }
  async function get(key) {
    const db = await open();
    if (!db || !key) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }
  async function del(key) {
    const db = await open();
    if (!db || !key) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }
  async function keys() {
    const db = await open();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAllKeys();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (e) { resolve([]); }
    });
  }
  return { open, put, get, del, keys, supported: () => typeof indexedDB !== 'undefined' };
})();

// Without this the browser may delete imported media when the disk gets full.
let persistAsked = false;
function keepStorage() {
  if (persistAsked || !navigator.storage || !navigator.storage.persist) return;
  persistAsked = true;
  navigator.storage.persist().catch(() => {});
}

async function saveMediaBlob(key, blob) {
  keepStorage();
  const ok = await MediaDB.put(key, blob);
  if (!ok) {
    console.warn('NovaCut: MediaDB.put failed for', key);
    showToast(t('mediaSaveFailed'));
  }
  return ok;
}

