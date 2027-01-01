// NovaCut Pro service worker: keeps a complete copy of the editor, so it opens instantly and works offline.
// All files come from the same copy, so a page never mixes two versions. When this file changes, the
// browser downloads the new copy in the background and the next visit uses it.

// <generated> by tools/build-sw.mjs (npm run build). Don't edit by hand.
const CACHE_VERSION = 'novacut-v96.10.0-b74f9cda67';
const PRECACHE = [
  './',
  './connected.html',
  './css/editor.css',
  './css/tailwind.css',
  './fonts/anton-latin-400-normal.woff2',
  './fonts/anton-latin-ext-400-normal.woff2',
  './fonts/fonts.css',
  './fonts/frank-ruhl-libre-hebrew-wght-normal.woff2',
  './fonts/frank-ruhl-libre-latin-ext-wght-normal.woff2',
  './fonts/frank-ruhl-libre-latin-wght-normal.woff2',
  './fonts/heebo-hebrew-wght-normal.woff2',
  './fonts/heebo-latin-ext-wght-normal.woff2',
  './fonts/heebo-latin-wght-normal.woff2',
  './fonts/inter-latin-ext-wght-normal.woff2',
  './fonts/inter-latin-wght-normal.woff2',
  './fonts/jetbrains-mono-latin-ext-wght-normal.woff2',
  './fonts/jetbrains-mono-latin-wght-normal.woff2',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './index.html',
  './js/actions.js',
  './js/agent-api.js',
  './js/agent-link.js',
  './js/agent-tools.js',
  './js/audio.js',
  './js/auto.js',
  './js/brand-kits.js',
  './js/brand.js',
  './js/caption-editor.js',
  './js/caption-words.js',
  './js/captions.js',
  './js/cover.js',
  './js/cutout.js',
  './js/cuts.js',
  './js/edit-ops.js',
  './js/export-dialog.js',
  './js/export.js',
  './js/fast-export.js',
  './js/home.js',
  './js/i18n-ui.js',
  './js/i18n.js',
  './js/icons.js',
  './js/inspector.js',
  './js/locale.js',
  './js/looks.js',
  './js/magic.js',
  './js/main.js',
  './js/media.js',
  './js/modals.js',
  './js/moments.js',
  './js/motion.js',
  './js/music.js',
  './js/names.js',
  './js/narration.js',
  './js/notes.js',
  './js/operations.js',
  './js/places.js',
  './js/plans.js',
  './js/platform.js',
  './js/post.js',
  './js/publish-ui.js',
  './js/publish.js',
  './js/reframe.js',
  './js/render.js',
  './js/results.js',
  './js/review.js',
  './js/rules.js',
  './js/say-text.js',
  './js/shelf.js',
  './js/speech-cloud.js',
  './js/speech-editor.js',
  './js/speech-models.js',
  './js/speech-ui.js',
  './js/speech.js',
  './js/stage.js',
  './js/state.js',
  './js/stock.js',
  './js/takes.js',
  './js/templates.js',
  './js/timeline.js',
  './js/transcript.js',
  './js/translate.js',
  './js/ui.js',
  './js/version.js',
  './js/vision.js',
  './js/voice-clean.js',
  './js/voice-dsp.js',
  './js/voice-tones.js',
  './js/zooms.js',
  './manifest.webmanifest',
  './vendor/aac-encoder.js',
  './vendor/capacitor.js',
  './vendor/face-finder.onnx',
  './vendor/media-engine.js',
  './vendor/speech-engine.js',
  './vendor/vision-engine.js',
  './vendor/voice-engine.js',
];
// </generated>

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      // "reload" skips the browser's own cache, which may still hold old files.
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION && k !== 'novacut-speech').map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/**
 * A page gets several threads only when it is isolated: nothing of another site can be shown inside it. The editor
 * shows nothing of other sites anyway, and turning speech into text is several times faster that way.
 */
function isolated(response) {
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const back = new URL(request.url).pathname.endsWith('/connected.html'); // where a sign-in comes back to: a page of its own
  const wanted = back ? './connected.html' : request.mode === 'navigate' ? './index.html' : request;
  event.respondWith(caches.open(CACHE_VERSION).then((cache) => cache.match(wanted)).then((cached) => {
    if (!cached) return fetch(request);
    return request.mode === 'navigate' || request.destination === 'worker' ? isolated(cached) : cached;
  }));
});
