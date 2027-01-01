/********************************************************************
 * CLEANING A VOICE: hum and hiss out, quiet and loud parts nearer to each other, and one loudness for all of it.
 *
 * Plain arithmetic on samples, without the page: the export calls it directly, and for playing it is also loaded
 * as an audio worklet. Both hear the same.
 ********************************************************************/

/** A second-order filter that goes on from one block to the next. */
class VoiceFilter {
  constructor([b0, b1, b2, a1, a2]) { Object.assign(this, { b0, b1, b2, a1, a2, x1: 0, x2: 0, y1: 0, y2: 0 }); }

  run(data) {
    let { x1, x2, y1, y2 } = this;
    const { b0, b1, b2, a1, a2 } = this;
    for (let i = 0; i < data.length; i++) {
      const x = data[i];
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      data[i] = y;
    }
    if (Math.abs(y1) < 1e-20) y1 = 0; // tiny numbers are slow
    Object.assign(this, { x1, x2, y1, y2 });
  }

  static highPass(rate, hz, q = Math.SQRT1_2) {
    const w = 2 * Math.PI * hz / rate;
    const alpha = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    const a0 = 1 + alpha;
    return new VoiceFilter([(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, -2 * c / a0, (1 - alpha) / a0]);
  }

  static notch(rate, hz, q) {
    const w = 2 * Math.PI * hz / rate;
    const alpha = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    const a0 = 1 + alpha;
    return new VoiceFilter([1 / a0, -2 * c / a0, 1 / a0, -2 * c / a0, (1 - alpha) / a0]);
  }

  static highShelf(rate, hz, gainDb, q) {
    const a = 10 ** (gainDb / 40);
    const w = 2 * Math.PI * hz / rate;
    const c = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const s = 2 * Math.sqrt(a) * alpha;
    const a0 = (a + 1) - (a - 1) * c + s;
    return new VoiceFilter([a * ((a + 1) + (a - 1) * c + s) / a0, -2 * a * ((a - 1) + (a + 1) * c) / a0, a * ((a + 1) + (a - 1) * c - s) / a0,
      2 * ((a - 1) - (a + 1) * c) / a0, ((a + 1) - (a - 1) * c - s) / a0]);
  }
}

/** The Fourier transform of `size` samples, in place. */
class VoiceFourier {
  constructor(size) {
    this.size = size;
    this.cos = new Float32Array(size / 2);
    this.sin = new Float32Array(size / 2);
    for (let i = 0; i < size / 2; i++) { this.cos[i] = Math.cos(2 * Math.PI * i / size); this.sin[i] = Math.sin(2 * Math.PI * i / size); }
    this.order = new Uint32Array(size);
    const bits = Math.log2(size);
    for (let i = 0; i < size; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); this.order[i] = r; }
  }

  run(re, im, inverse = false) {
    const { size, cos, sin, order } = this;
    for (let i = 0; i < size; i++) {
      const j = order[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half);
      for (let start = 0; start < size; start += 2 * half) {
        for (let k = 0; k < half; k++) {
          const c = cos[k * step];
          const s = inverse ? sin[k * step] : -sin[k * step];
          const a = start + k;
          const b = a + half;
          const tr = re[b] * c - im[b] * s;
          const ti = re[b] * s + im[b] * c;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
    if (inverse) for (let i = 0; i < size; i++) { re[i] /= size; im[i] /= size; }
  }
}

const VOICE_BANDS = 40; // the noise of a recording is kept as so many numbers, from 60 Hz to 16 kHz
const voiceBandHz = (i) => 60 * (16000 / 60) ** (i / (VOICE_BANDS - 1));
const voiceWindowSize = (rate) => (rate > 30000 ? 1024 : 512);
const VOICE_HUM_TONES = 8;

/** Keeps every peak under a ceiling, in place, and `ahead` samples later. */
class PeakLimiter {
  constructor(rate) {
    this.rate = rate;
    this.ahead = Math.round(rate * 0.004); // how far it looks ahead
    this.tail = [0, 1].map(() => new Float32Array(this.ahead));
    this.tailAt = 0;
    this.limit = 1;
    this.goal = 1;
    this.held = 0;
  }

  /** Keeps every peak under -1.5 dB, so that no player clips. As soon as a peak comes in sight it turns down, and is there when the peak is. */
  run(left, right) {
    const [tailLeft, tailRight] = this.tail;
    const { ahead } = this;
    const ceiling = 0.84;
    const release = 1 - Math.exp(-1 / (this.rate * 0.08));
    const attack = 1 - Math.exp(-4 / ahead);
    let { limit, goal, held, tailAt } = this;
    for (let i = 0; i < left.length; i++) {
      const a = left[i];
      const b = right[i];
      const peak = Math.max(a, -a, b, -b);
      const need = peak > ceiling ? ceiling / peak : 1;
      if (need <= goal || held <= 0) { goal = need; held = ahead; } else held--;
      limit += (goal - limit) * (goal < limit ? attack : release);
      left[i] = Math.max(-0.98, Math.min(0.98, tailLeft[tailAt] * limit));
      right[i] = Math.max(-0.98, Math.min(0.98, tailRight[tailAt] * limit));
      tailLeft[tailAt] = a;
      tailRight[tailAt] = b;
      tailAt = tailAt + 1 === ahead ? 0 : tailAt + 1;
    }
    Object.assign(this, { limit, goal, held, tailAt });
  }
}

/**
 * Cleans the two channels of a voice, block by block. What goes in comes out `delay` samples later.
 * settings: { noise: 0 to 1, hum: 0, 50 or 60, level: true or false, gainDb, speechDb, profile: [dB of the noise in each band] }
 */
class VoiceCleaner {
  constructor(rate, settings) {
    this.rate = rate;
    this.settings = settings;
    const size = this.size = voiceWindowSize(rate);
    this.hop = size / 4;
    this.limiter = new PeakLimiter(rate);
    this.delay = size + this.limiter.ahead;
    this.fourier = new VoiceFourier(size);
    this.window = Float32Array.from({ length: size }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * i / size)));
    this.filters = [0, 1].map(() => [VoiceFilter.highPass(rate, 75)].concat(settings.hum
      ? Array.from({ length: VOICE_HUM_TONES }, (_, k) => settings.hum * (k + 1)).filter(hz => hz < rate * 0.45).map(hz => VoiceFilter.notch(rate, hz, 6 + hz / 12)) : []));
    this.input = [0, 1].map(() => new Float32Array(size));
    this.output = [0, 1].map(() => new Float32Array(size));
    this.filled = 0;
    this.ready = [0, 1].map(() => new Float32Array(this.hop));
    this.re = [0, 1].map(() => new Float32Array(size));
    this.im = new Float32Array(size);
    this.bins = size / 2 + 1;
    this.gains = new Float32Array(this.bins).fill(1);
    this.before = new Float32Array(this.bins);
    this.smooth = new Float32Array(this.bins);
    this.noise = this.noisePower(settings.profile);
    this.floor = 10 ** (-(6 + 18 * settings.noise) / 20);
    this.strict = 1 + 2 * settings.noise;
    this.gain = 10 ** ((settings.gainDb || 0) / 20);
    this.speech = 10 ** ((Number.isFinite(settings.speechDb) ? settings.speechDb : -24) / 10);
    this.power = this.speech;
    this.ride = 1;
  }

  /** How strong the noise is in every bin of a window. */
  noisePower(profile) {
    const out = new Float32Array(this.bins);
    if (!profile || !this.settings.noise) return out;
    const sum = this.window.reduce((s, w) => s + w * w, 0);
    for (let k = 0; k < this.bins; k++) {
      const hz = Math.max(60, Math.min(16000, k * this.rate / this.size));
      const at = Math.log(hz / 60) / Math.log(16000 / 60) * (VOICE_BANDS - 1);
      const i = Math.min(VOICE_BANDS - 2, Math.floor(at));
      const db = profile[i] + (profile[i + 1] - profile[i]) * (at - i);
      out[k] = 10 ** (db / 10) * this.rate * sum;
    }
    return out;
  }

  /** Takes a window out of the input, lowers what is not voice, and adds it to the output. */
  step() {
    const { size, hop, window, bins, gains, before, smooth, noise, floor, strict } = this;
    const [r, x] = this.re;
    const m = this.im;
    const [left, right] = this.input;
    for (let i = 0; i < size; i++) { r[i] = left[i] * window[i]; m[i] = right[i] * window[i]; }
    if (this.settings.noise) {
      // Both channels at once: two real signals are the real and the imaginary part of one.
      this.fourier.run(r, m);
      for (let k = 0; k < bins; k++) {
        const j = k ? size - k : 0;
        const power = (r[k] * r[k] + m[k] * m[k] + r[j] * r[j] + m[j] * m[j]) / 4; // the mean of both channels
        const over = power / (noise[k] * strict + 1e-20);
        const likely = 0.92 * before[k] + 0.08 * (over > 1 ? over - 1 : 0);
        const g = Math.max(floor, likely / (1 + likely));
        gains[k] = g;
        before[k] = Math.min(1e4, g * g * over);
      }
      for (let k = 0; k < bins; k++) {
        const g = (gains[k ? k - 1 : 0] + 2 * gains[k] + gains[k < bins - 1 ? k + 1 : k]) / 4;
        smooth[k] = g;
        r[k] *= g; m[k] *= g;
        if (k && k < size / 2) { r[size - k] *= g; m[size - k] *= g; }
      }
      this.fourier.run(r, m, true);
    }
    x.set(m);
    for (let ch = 0; ch < 2; ch++) {
      const out = this.output[ch];
      const made = this.re[ch];
      for (let i = 0; i < size; i++) out[i] += made[i] * window[i] * 0.5; // four windows over each other add up to 2
      this.ready[ch].set(out.subarray(0, hop));
      out.copyWithin(0, hop);
      out.fill(0, size - hop);
      this.input[ch].copyWithin(0, hop);
    }
    this.even();
    this.limiter.run(...this.ready);
  }

  /** Brings quiet and loud sentences nearer to each other. In a pause it waits. */
  even() {
    const [left, right] = this.ready;
    const { hop, rate } = this;
    let goal = 1;
    if (this.settings.level) {
      let sum = 0;
      for (let i = 0; i < hop; i++) sum += left[i] * left[i] + right[i] * right[i];
      const now = sum / (2 * hop);
      if (now > this.speech * 0.01) this.power += (now - this.power) * (1 - Math.exp(-hop / rate / 0.4));
      goal = Math.max(0.3, Math.min(3.2, (this.speech / Math.max(this.power, 1e-9)) ** 0.35)); // 70% of the difference
    }
    const before = this.ride;
    this.ride += (goal - before) * (1 - Math.exp(-hop / rate / (goal < before ? 0.15 : 0.6)));
    for (let i = 0; i < hop; i++) {
      const g = (before + (this.ride - before) * (i + 1) / hop) * this.gain;
      left[i] *= g;
      right[i] *= g;
    }
  }

  /** Cleans a block of both channels, in place. */
  process(left, right) {
    for (const f of this.filters[0]) f.run(left);
    for (const f of this.filters[1]) f.run(right);
    const { size, hop, input, ready } = this;
    for (let i = 0; i < left.length;) {
      const at = this.filled;
      const n = Math.min(hop - at, left.length - i);
      for (let k = 0; k < n; k++) {
        input[0][size - hop + at + k] = left[i + k];
        input[1][size - hop + at + k] = right[i + k];
        left[i + k] = ready[0][at + k];
        right[i + k] = ready[1][at + k];
      }
      i += n;
      this.filled += n;
      if (this.filled === hop) { this.filled = 0; this.step(); }
    }
  }
}

/** Loudness as broadcasters measure it (ITU-R BS.1770), in LUFS: what is much quieter than the rest doesn't count. */
class VoiceLoudness {
  constructor(rate) {
    this.filters = [0, 1].map(() => [VoiceFilter.highShelf(rate, 1681.97, 4, 0.7072), VoiceFilter.highPass(rate, 38.135, 0.5003)]);
    this.quarter = Math.round(rate * 0.1);
    this.sums = [];
    this.sum = 0;
    this.count = 0;
  }

  add(left, right) {
    const data = [left.slice(), right.slice()];
    for (let ch = 0; ch < 2; ch++) for (const f of this.filters[ch]) f.run(data[ch]);
    for (let i = 0; i < left.length; i++) {
      this.sum += data[0][i] ** 2 + data[1][i] ** 2;
      if (++this.count === this.quarter) { this.sums.push(this.sum / this.quarter); this.sum = this.count = 0; }
    }
  }

  get value() {
    const blocks = [];
    for (let i = 0; i + 4 <= this.sums.length; i++) blocks.push((this.sums[i] + this.sums[i + 1] + this.sums[i + 2] + this.sums[i + 3]) / 4);
    const mean = (list) => list.reduce((s, x) => s + x, 0) / list.length;
    const lufs = (x) => -0.691 + 10 * Math.log10(x);
    const loud = blocks.filter(x => lufs(x) > -70);
    if (!loud.length) return -70;
    const gate = lufs(mean(loud)) - 10;
    return lufs(mean(loud.filter(x => lufs(x) > gate)));
  }
}

/** Gets to know a recording: how loud its voice is, the noise behind it, and whether the mains hum is in it. */
class VoiceSurvey {
  constructor(rate) {
    this.rate = rate;
    this.size = voiceWindowSize(rate);
    this.fourier = new VoiceFourier(this.size);
    this.window = Float32Array.from({ length: this.size }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * i / this.size)));
    this.power = this.window.reduce((s, w) => s + w * w, 0);
    this.frames = []; // { energy, bands }
    this.bandOf = Array.from({ length: this.size / 2 + 1 }, (_, k) => {
      const hz = k * rate / this.size;
      return hz < 40 || hz > 17000 ? -1 : Math.max(0, Math.min(VOICE_BANDS - 1, Math.round(Math.log(hz / 60) / Math.log(16000 / 60) * (VOICE_BANDS - 1))));
    });
    this.every = Math.max(1, Math.round(rate / 2000)); // the hum is low: a slow copy of the sound is enough
    this.slow = [];
    this.hums = [];
    this.deep = new VoiceFourier(2048);
  }

  add(left, right) {
    const { size, window, bandOf } = this;
    for (let at = 0; at + size <= left.length; at += size) {
      const re = new Float32Array(size);
      const im = new Float32Array(size);
      let energy = 0;
      for (let i = 0; i < size; i++) { const x = (left[at + i] + right[at + i]) / 2; energy += x * x; re[i] = x * window[i]; }
      this.fourier.run(re, im);
      const sums = new Float32Array(VOICE_BANDS);
      const counts = new Float32Array(VOICE_BANDS);
      bandOf.forEach((b, k) => { if (b >= 0) { sums[b] += re[k] * re[k] + im[k] * im[k]; counts[b]++; } });
      this.frames.push({ energy: energy / size, bands: sums.map((x, b) => (counts[b] ? x / counts[b] / this.power / this.rate : -1)) });
    }
    for (let i = 0; i + this.every <= left.length; i += this.every) {
      let sum = 0;
      for (let j = 0; j < this.every; j++) sum += left[i + j] + right[i + j];
      this.slow.push(sum / (2 * this.every));
      if (this.slow.length < 2048) continue;
      const re = Float32Array.from(this.slow, (x, n) => x * (0.5 - 0.5 * Math.cos(2 * Math.PI * n / 2048)));
      const im = new Float32Array(2048);
      this.deep.run(re, im);
      this.hums.push(Float32Array.from({ length: 1024 }, (_, k) => re[k] * re[k] + im[k] * im[k]));
      this.slow = this.slow.slice(1024);
    }
  }

  /** { speechDb, noiseDb, profile, hum } */
  get facts() {
    const middle = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];
    const heard = this.frames.filter(f => f.energy > 1e-11).sort((a, b) => a.energy - b.energy); // a file can have real silence in it: that is not its noise
    if (!heard.length) return { speechDb: -24, noiseDb: -100, profile: new Array(VOICE_BANDS).fill(-160), hum: 0 };
    const top = heard[Math.floor(heard.length * 0.95)].energy;
    const spoken = heard.filter(f => f.energy > top / 100);
    const speech = spoken.reduce((s, f) => s + f.energy, 0) / spoken.length;
    const quiet = heard.slice(0, Math.max(1, Math.ceil(heard.length * 0.1)));
    const noise = quiet.reduce((s, f) => s + f.energy, 0) / quiet.length;
    const less = Math.min(1, speech / 16 / noise); // without any pause the quietest moments are voice too: never take all of that for noise
    const profile = Array.from({ length: VOICE_BANDS }, (_, b) => {
      const list = quiet.map(f => f.bands[b]).filter(x => x >= 0);
      return list.length ? 10 * Math.log10(list.reduce((s, x) => s + x, 0) / list.length * less + 1e-16) : null;
    });
    profile.forEach((x, b) => { if (x === null) profile[b] = (profile.slice(0, b).filter(y => y !== null).at(-1)) ?? profile.find(y => y !== null) ?? -160; });
    // The hum goes on all the time, so it is in the middle one of all windows; a voice is not.
    let hum = 0;
    if (this.hums.length) {
      const steady = Array.from({ length: 1024 }, (_, k) => middle(this.hums.map(h => h[k])));
      const perBin = this.rate / this.every / 2048;
      const stands = (hz) => {
        const k = Math.round(hz / perBin);
        const around = middle([...steady.slice(k - 14, k - 4), ...steady.slice(k + 5, k + 15)]);
        return 10 * Math.log10((Math.max(...steady.slice(k - 2, k + 3)) + 1e-14) / (around + 1e-14));
      };
      const score = [50, 60].map(hz => [hz, [1, 2, 3, 4, 5].map(n => stands(hz * n)).filter(db => db > 12)]).filter(([, tones]) => tones.length >= 2).sort((a, b) => b[1].reduce((s, x) => s + x, 0) - a[1].reduce((s, x) => s + x, 0))[0];
      if (score) hum = score[0];
    }
    return { speechDb: 10 * Math.log10(speech), noiseDb: 10 * Math.log10(noise), profile: profile.map(x => Math.round(x * 10) / 10), hum };
  }
}

if (typeof registerProcessor === 'function') {
  registerProcessor('voice-cleaner', class extends AudioWorkletProcessor {
    constructor({ processorOptions }) {
      super();
      this.cleaner = new VoiceCleaner(sampleRate, processorOptions);
      this.quiet = 0;
    }

    process([input], [output]) {
      const [left, right] = [output[0], output[1] || new Float32Array(output[0].length)];
      const a = input[0];
      if (a) { left.set(a); right.set(input[1] || a); }
      // A player that stands still gives silence: there is nothing to do then.
      this.quiet = a && a.some(x => x !== 0) ? 0 : this.quiet + left.length;
      if (this.quiet < sampleRate / 2) this.cleaner.process(left, right);
      return true;
    }
  });
}

/** Gives a finished mix a standard loudness: turns all of it up or down by the same, and holds its peaks. */
class SoundMaster {
  constructor(rate, gainDb) {
    this.gain = 10 ** (gainDb / 20);
    this.limiter = new PeakLimiter(rate);
    this.heard = new VoiceLoudness(rate);
  }

  /** In place. */
  process(left, right) {
    for (let i = 0; i < left.length; i++) { left[i] *= this.gain; right[i] *= this.gain; }
    this.limiter.run(left, right);
    this.heard.add(left, right);
  }
}
