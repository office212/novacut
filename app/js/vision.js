/********************************************************************
 * VISION: looking at the pictures of a recording, on this device. Two models come with the editor: one finds faces, and
 * one tells a person from what is behind them. Pictures never leave the device, and nothing is downloaded.
 ********************************************************************/
const VisionEngine = workerEngine('vendor/vision-engine.js');

/** Gets one of the two models ready: 'faces' or 'person'. */
async function loadVision(name, signal) {
  if (VisionEngine.loaded.has(name)) return;
  const model = name === 'faces' ? await fetch('vendor/face-finder.onnx').then(r => (r.ok ? r.arrayBuffer() : null), () => null) : await keptFile('vendor/person-cutout.onnx', CUTOUT_MODEL);
  if (!model) throw new SpeechError('speechNoEngine');
  const runtime = VisionEngine.loaded.size ? null : await speechRuntime();
  await VisionEngine.run('load', { name, model, runtime, threads: engineThreads() }, signal);
  VisionEngine.loaded.add(name);
}

/**
 * Pictures of a recording at some moments of it, in order, small enough to fit in `most` by `most`:
 * yields { ms, canvas, width, height }, where width and height are those of the file. A photo gives one.
 */
async function* picturesOf(key, type, times, most) {
  const small = document.createElement('canvas');
  const ctx = small.getContext('2d', { willReadFrequently: true });
  const shrink = (media, width, height) => {
    const k = Math.min(1, most / Math.max(width, height));
    const [w, h] = [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))];
    if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
    ctx.drawImage(media, 0, 0, w, h);
    return small;
  };
  if (type === 'image') {
    const url = await mediaUrl(key);
    const picture = url && await loadElement(new Image(), 'load', url).catch(() => null);
    if (!picture) throw new SpeechError('visionUnreadable');
    yield { ms: 0, canvas: shrink(picture, picture.naturalWidth, picture.naturalHeight), width: picture.naturalWidth, height: picture.naturalHeight };
    return;
  }
  const blob = await mediaBlob(key);
  if (!blob) throw new SpeechError('visionUnreadable');
  const ME = await loadMediaEngine();
  const input = new ME.Input({ source: new ME.BlobSource(blob), formats: [ME.MP4, ME.QTFF, ME.WEBM, ME.MATROSKA] });
  try {
    const track = await openTrack(input, 'video').catch(() => null);
    if (!track) { yield* soughtPictures(key, times, shrink); return; }
    const [width, height, first] = [await track.getDisplayWidth(), await track.getDisplayHeight(), await track.getFirstTimestamp()];
    const k = Math.min(1, most / Math.max(width, height));
    const sink = new ME.CanvasSink(track, { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), fit: 'fill', poolSize: 2 });
    let i = 0;
    for await (const picture of sink.canvasesAtTimestamps(times.map(ms => Math.max(first, ms / 1000)))) {
      const ms = times[i++];
      if (picture) yield { ms, canvas: picture.canvas, width, height };
    }
  } finally {
    input.dispose();
  }
}

/** The same with the video element, which plays files that can't be decoded one picture at a time. */
async function* soughtPictures(key, times, shrink) {
  const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' });
  try {
    await loadElement(v, 'loadeddata', await mediaUrl(key)).catch(() => { throw new SpeechError('visionUnreadable'); });
    for (const ms of times) {
      const there = await Promise.race([new Promise((resolve) => { v.onseeked = () => resolve(true); v.currentTime = ms / 1000; }), new Promise(resolve => setTimeout(resolve, 3000))]);
      if (there) yield { ms, canvas: shrink(v, v.videoWidth, v.videoHeight), width: v.videoWidth, height: v.videoHeight };
    }
  } finally {
    v.removeAttribute('src');
    v.load();
  }
}

const pixelsOf = (canvas) => canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data.buffer;

/** The faces in a picture: [{ x, y, w, h, sure }], where x and y are the middle, all in parts of the picture. */
async function facesIn(canvas, signal) {
  const { width, height } = canvas;
  const pixels = pixelsOf(canvas);
  const found = await VisionEngine.run('faces', { pixels, width, height }, signal, [pixels]);
  return found.map(f => ({ x: (f.x + f.w / 2) / width, y: (f.y + f.h / 2) / height, w: f.w / width, h: f.h / height, sure: f.sure }));
}
