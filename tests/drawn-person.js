// A drawn person that the vision models take for a real one, so the tests need no picture of anybody.
// @ts-check

/** Runs in the page. Gives window.drawPerson(ctx, x, y, r), where r is half the height of the face, and window.drawnVideo(). */
function drawnPerson() {
  window.drawPerson = (ctx, x, y, r) => {
    const oval = (color, cx, cy, rx, ry, turn = 0) => { ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x + cx * r, y + cy * r, rx * r, ry * r, turn, 0, 7); ctx.fill(); };
    const skin = ctx.createRadialGradient(x - r * 0.2, y - r * 0.3, r * 0.1, x, y, r * 1.1);
    skin.addColorStop(0, '#F2C9A5');
    skin.addColorStop(1, '#B9835A');
    oval('#3A2417', 0, -0.25, 0.86, 1);
    ctx.fillStyle = '#C08A60';
    ctx.fillRect(x - r * 0.3, y + r * 0.7, r * 0.6, r * 0.6);
    oval('#35507A', 0, 2.1, 1.7, 1.1);
    oval(skin, 0, 0, 0.72, 1);
    [-1, 1].forEach((side) => {
      oval('#4A2E1C', side * 0.3, -0.36, 0.19, 0.05, side * 0.12);
      oval('rgba(90, 50, 30, 0.35)', side * 0.3, -0.17, 0.2, 0.13);
      oval('#FFFFFF', side * 0.3, -0.16, 0.14, 0.07);
      oval('#2A1A10', side * 0.3, -0.16, 0.065, 0.065);
      oval('rgba(60, 25, 15, 0.7)', side * 0.08, 0.22, 0.045, 0.025);
    });
    ctx.fillStyle = 'rgba(120, 70, 40, 0.45)';
    ctx.beginPath();
    ctx.moveTo(x - r * 0.05, y - r * 0.15);
    ctx.lineTo(x - r * 0.15, y + r * 0.22);
    ctx.lineTo(x + r * 0.15, y + r * 0.22);
    ctx.lineTo(x + r * 0.05, y - r * 0.15);
    ctx.fill();
    oval('#A8483F', 0, 0.5, 0.27, 0.08);
    ctx.fillStyle = '#6E2A25';
    ctx.fillRect(x - r * 0.24, y + r * 0.49, r * 0.48, r * 0.025);
  };
  /** A video made of what draw(ctx, seconds) draws. */
  window.drawnVideo = async (width, height, seconds, fps, draw) => {
    const ME = await window.loadMediaEngine();
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d');
    const target = new ME.BufferTarget();
    const output = new ME.Output({ format: new ME.WebMOutputFormat(), target });
    const picture = new ME.CanvasSource(canvas, { codec: 'vp8', bitrate: 3e6, keyFrameInterval: 1 });
    output.addVideoTrack(picture);
    await output.start();
    for (let i = 0; i < seconds * fps; i++) {
      draw(ctx, i / fps);
      await picture.add(i / fps, 1 / fps);
    }
    await output.finalize();
    return new File([target.buffer], 'talk.webm', { type: 'video/webm' });
  };
}

module.exports = { drawnPerson };
