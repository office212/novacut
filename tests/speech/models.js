// @ts-check
// For the tests with the real models: where they are, and how the words of two texts are compared.
const fs = require('fs');
const path = require('path');

const folder = process.env.NOVACUT_MODELS || '';

/** The words of a text without signs, as they are compared. */
const plain = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(Boolean);
/** In how many words two texts differ. */
function distance(a, b) {
  let row = b.map((_, i) => i + 1);
  a.forEach((word, i) => {
    let corner = i;
    let left = i + 1;
    row = row.map((up, j) => {
      const here = Math.min(up + 1, left + 1, corner + (word === b[j] ? 0 : 1));
      corner = up;
      left = here;
      return here;
    });
  });
  return b.length ? row[b.length - 1] : a.length;
}

/** Gives the page the models from the folder, and downloads into it what is missing. */
async function serveModels(page) {
  await page.route('https://huggingface.co/**', async (route) => {
    const [, repo, name] = /huggingface\.co\/(.+?)\/resolve\/[^/]+\/(.+)$/.exec(route.request().url()) || [];
    const file = path.join(folder, repo, name);
    if (!fs.existsSync(file)) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const response = await fetch(route.request().url());
      if (!response.ok || !response.body) throw new Error(`${response.status} for ${name}`);
      await require('stream/promises').pipeline(require('stream').Readable.fromWeb(/** @type {any} */ (response.body)), fs.createWriteStream(file + '.part'));
      fs.renameSync(file + '.part', file);
    }
    const range = /bytes=(\d+)-(\d+)/.exec(route.request().headers().range || '');
    const from = range ? +range[1] : 0;
    const size = range ? +range[2] - from + 1 : fs.statSync(file).size;
    const body = Buffer.alloc(size);
    const fd = fs.openSync(file, 'r');
    fs.readSync(fd, body, 0, size, from);
    fs.closeSync(fd);
    await route.fulfill({ status: range ? 206 : 200, headers: { 'access-control-allow-origin': '*' }, body });
  });
}

module.exports = { folder, plain, distance, serveModels };
