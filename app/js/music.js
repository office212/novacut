/********************************************************************
 * MUSIC AND SOUND EFFECTS, MADE IN CODE
 *
 * Every track and effect here is written as notes and drum patterns and played by a small
 * synthesizer when it is first needed. Nothing is recorded or downloaded, so everything is covered
 * by the project's own license and is free to use in any video.
 ********************************************************************/
const MUSIC_RATE = 48000;
const MUSIC_BARS = 8;
const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11], mixo: [0, 2, 4, 5, 7, 9, 10]
};

// Drums: kick [start Hz, end Hz, length, level], snare [length, brightness Hz, level], hat [length, level].
const KITS = {
  soft: { kick: [120, 48, 0.26, 0.85], snare: [0.13, 1900, 0.4], hat: [0.035, 0.13] },
  punchy: { kick: [160, 50, 0.3, 1], snare: [0.18, 1500, 0.6], hat: [0.045, 0.2] },
  club: { kick: [175, 44, 0.36, 1.1], snare: [0.16, 1700, 0.5], hat: [0.04, 0.22] },
  eight: { kick: [135, 37, 0.85, 1.1], snare: [0.2, 2100, 0.6], hat: [0.028, 0.2] },
  live: { kick: [140, 55, 0.24, 0.95], snare: [0.2, 1300, 0.6], hat: [0.05, 0.18] },
  big: { kick: [95, 34, 0.9, 1.2], snare: [0.45, 800, 0.7], hat: [0.05, 0.1] }
};

// Instruments. With `decay` a note rings out like a plucked string; without it, it is held and released.
const VOICES = {
  keys: { wave: 'triangle', attack: 0.006, decay: 1.3, cutoff: 2400, gain: 0.2 },
  epiano: { wave: 'sine', attack: 0.004, decay: 1.5, harmonic: 4, gain: 0.2 },
  piano: { wave: 'triangle', attack: 0.004, decay: 1.8, cutoff: 3600, harmonic: 2, gain: 0.22 },
  pad: { wave: 'sawtooth', attack: 0.5, release: 0.9, cutoff: 1300, detune: 9, gain: 0.07 },
  warm: { wave: 'triangle', attack: 0.7, release: 1.2, cutoff: 1800, detune: 6, gain: 0.13 },
  strings: { wave: 'sawtooth', attack: 0.32, release: 0.7, cutoff: 2600, detune: 7, gain: 0.075 },
  brass: { wave: 'sawtooth', attack: 0.05, release: 0.2, cutoff: 1700, detune: 5, gain: 0.1 },
  stab: { wave: 'sawtooth', attack: 0.004, decay: 0.3, cutoff: 3200, detune: 12, gain: 0.1 },
  supersaw: { wave: 'sawtooth', attack: 0.01, release: 0.12, cutoff: 5200, detune: 16, gain: 0.07 },
  pluck: { wave: 'sawtooth', attack: 0.003, decay: 0.34, cutoff: 2400, sweep: true, gain: 0.15 },
  guitar: { wave: 'triangle', attack: 0.003, decay: 0.8, cutoff: 3200, harmonic: 2, gain: 0.17 },
  muted: { wave: 'square', attack: 0.003, decay: 0.13, cutoff: 1500, gain: 0.12 },
  power: { wave: 'sawtooth', attack: 0.01, release: 0.06, cutoff: 1900, detune: 8, gain: 0.085 },
  bell: { wave: 'sine', attack: 0.002, decay: 1, harmonic: 3.01, gain: 0.15 },
  cowbell: { wave: 'square', attack: 0.002, decay: 0.22, cutoff: 4200, harmonic: 1.5, gain: 0.1 },
  lead: { wave: 'square', attack: 0.012, release: 0.09, cutoff: 2800, gain: 0.075 },
  sawlead: { wave: 'sawtooth', attack: 0.012, release: 0.1, cutoff: 3600, detune: 7, gain: 0.07 },
  flute: { wave: 'sine', attack: 0.05, release: 0.15, harmonic: 2, gain: 0.14 },
  sub: { wave: 'sine', attack: 0.006, release: 0.07, gain: 0.46 },
  long808: { wave: 'sine', attack: 0.004, decay: 1.1, gain: 0.55 },
  sawbass: { wave: 'sawtooth', attack: 0.005, release: 0.05, cutoff: 520, gain: 0.3 },
  sqbass: { wave: 'square', attack: 0.004, decay: 0.3, cutoff: 760, sweep: true, gain: 0.26 },
  reese: { wave: 'sawtooth', attack: 0.01, release: 0.08, cutoff: 620, detune: 24, gain: 0.2 },
  upright: { wave: 'triangle', attack: 0.006, decay: 0.55, cutoff: 900, gain: 0.42 }
};

/**
 * The tracks. Patterns have 16 steps to the bar: x is a hit, X a loud one, r a quick double hit.
 * `prog` is the chord of each bar, as a step of the scale. bass, chords and lead name an instrument.
 */
const MUSIC_TRACKS = [
  { id: 'lofi', name: 'Lo-fi Study', cat: 'chill', bpm: 80, root: 57, scale: 'minor', prog: [0, 5, 2, 6], swing: 0.14, kit: 'soft',
    kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', bass: ['sub', 'x.......x.x.....'],
    chords: ['epiano', 'x.....x.........', 7], lead: ['bell', 0.3, 1], vinyl: true, tone: 4800, colors: ['#7C3AED', '#F472B6'] },
  { id: 'chillhop', name: 'Chill Hop', cat: 'chill', bpm: 90, root: 53, scale: 'dorian', prog: [0, 3, 0, 4], swing: 0.16, kit: 'soft',
    kick: 'x..x......x.....', snare: '....x.......x..x', hat: 'x.xxx.x.x.xxx.x.', rim: '..........x.....', bass: ['upright', 'x..x......x.x...'],
    chords: ['keys', 'x.........x.....', 7], lead: ['flute', 0.32, 1], vinyl: true, tone: 5600, colors: ['#0EA5E9', '#22D3EE'] },
  { id: 'sunset', name: 'Sunset Drive', cat: 'chill', bpm: 96, root: 55, scale: 'major', prog: [0, 4, 5, 3], kit: 'soft',
    kick: 'x.......x.x.....', snare: '....x.......x...', hat: '..x...x...x...x.', shaker: 'x.x.x.x.x.x.x.x.', bass: ['sub', 'x.....x.x.......'],
    chords: ['warm', 'x...............', 7], arp: ['pluck', 'x..x..x.x..x..x.'], colors: ['#FB923C', '#F43F5E'] },
  { id: 'ambient', name: 'Ambient Space', cat: 'chill', bpm: 70, root: 50, scale: 'lydian', prog: [0, 1, 0, 4], kit: 'soft',
    bass: ['sub', 'x...............'], chords: ['warm', 'x...............', 7], arp: ['bell', 'x.....x.....x...'], wet: 0.5, colors: ['#1E3A8A', '#22D3EE'] },

  { id: 'pop', name: 'Bright Pop', cat: 'pop', bpm: 118, root: 60, scale: 'major', prog: [0, 4, 5, 3], kit: 'punchy',
    kick: 'x.....x.x.....x.', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', clap: '....x.......x...', bass: ['sawbass', 'x.x...x.x.x...x.'],
    chords: ['stab', 'x..x..x...x..x..'], lead: ['lead', 0.42, 1], colors: ['#F472B6', '#FACC15'] },
  { id: 'dance', name: 'Dance Pop', cat: 'pop', bpm: 126, root: 57, scale: 'minor', prog: [0, 5, 3, 4], kit: 'club',
    kick: 'x...x...x...x...', clap: '....x.......x...', hat: '..x...x...x...x.', open: '..............x.', bass: ['sqbass', '..x...x...x...x.'],
    chords: ['supersaw', 'x..x..x...x..x..'], lead: ['sawlead', 0.4, 1], pump: true, colors: ['#EC4899', '#8B5CF6'] },
  { id: 'corporate', name: 'Upbeat Corporate', cat: 'pop', bpm: 120, root: 62, scale: 'major', prog: [0, 3, 5, 4], kit: 'punchy',
    kick: 'x.......x.......', clap: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', bass: ['sub', 'x.......x.......'],
    chords: ['warm', 'x...............'], arp: ['muted', 'x.x.x.x.x.x.x.x.'], lead: ['bell', 0.25, 1], colors: ['#38BDF8', '#34D399'] },
  { id: 'feelgood', name: 'Feel Good', cat: 'pop', bpm: 112, root: 65, scale: 'mixo', prog: [0, 6, 3, 0], swing: 0.08, kit: 'live',
    kick: 'x.....x...x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', clap: '....x.......x.x.', bass: ['sqbass', 'x..x..x.x...x.x.'],
    chords: ['guitar', 'x.x..x.x..x.x.x.'], lead: ['flute', 0.3, 1], colors: ['#FACC15', '#FB923C'] },

  { id: 'trap', name: 'Trap Night', cat: 'hiphop', bpm: 140, root: 49, scale: 'minor', prog: [0, 0, 5, 4], kit: 'eight',
    kick: 'x.........x..x..', snare: '........x.......', hat: 'x.x.x.x.x.rrx.x.', open: '..............x.', bass: ['long808', 'x.........x..x..'],
    chords: ['pad', 'x...............'], lead: ['bell', 0.36, 1], colors: ['#111827', '#DC2626'] },
  { id: 'boombap', name: 'Boom Bap', cat: 'hiphop', bpm: 92, root: 52, scale: 'minor', prog: [0, 3, 5, 4], swing: 0.18, kit: 'punchy',
    kick: 'x..x....x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', bass: ['upright', 'x..x....x.x...x.'],
    chords: ['piano', 'x.....x...x.....', 7], lead: ['keys', 0.28, 1], vinyl: true, tone: 6500, colors: ['#78350F', '#F59E0B'] },
  { id: 'phonk', name: 'Phonk Drive', cat: 'hiphop', bpm: 130, root: 47, scale: 'phrygian', prog: [0, 0, 1, 0], kit: 'eight',
    kick: 'x..x..x...x..x..', clap: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', bass: ['long808', 'x..x..x...x..x..'],
    arp: ['cowbell', 'x.x.xx.x.x.xx.x.'], chords: ['pad', 'x...............'], colors: ['#4C1D95', '#EF4444'] },
  { id: 'drill', name: 'Night Drill', cat: 'hiphop', bpm: 142, root: 50, scale: 'minor', prog: [0, 5, 6, 4], kit: 'eight',
    kick: 'x.....x....x....', snare: '......x.......x.', hat: 'x.rx.xx.x.rx.xx.', bass: ['long808', 'x.....x....x..x.'],
    chords: ['piano', 'x.....x.........', 7], lead: ['bell', 0.3, 1], colors: ['#0F172A', '#38BDF8'] },

  { id: 'house', name: 'House Party', cat: 'electronic', bpm: 124, root: 57, scale: 'minor', prog: [0, 5, 2, 6], kit: 'club',
    kick: 'x...x...x...x...', clap: '....x.......x...', hat: '..x...x...x...x.', shaker: 'x.x.x.x.x.x.x.x.', bass: ['sqbass', '..x..x....x..x..'],
    chords: ['stab', '..x..x....x..x..', 7], pump: true, colors: ['#F97316', '#DB2777'] },
  { id: 'deephouse', name: 'Deep House', cat: 'electronic', bpm: 120, root: 53, scale: 'dorian', prog: [0, 3, 0, 4], kit: 'club',
    kick: 'x...x...x...x...', clap: '....x.......x...', hat: '..x...x...x...x.', open: '......x.......x.', bass: ['sub', '..x...x...x..x..'],
    chords: ['pad', 'x...............', 7], arp: ['pluck', '...x..x....x..x.'], pump: true, colors: ['#0F766E', '#6366F1'] },
  { id: 'festival', name: 'Festival Drop', cat: 'electronic', bpm: 128, root: 54, scale: 'minor', prog: [0, 5, 2, 4], kit: 'club',
    kick: 'x...x...x...x...', clap: '....x.......x...', hat: '..x...x...x...x.', open: '..x...x...x...x.', bass: ['sawbass', 'x.xxx.xxx.xxx.xx'],
    chords: ['supersaw', 'x.xxx.xxx.xxx.xx'], lead: ['sawlead', 0.5, 1], pump: true, colors: ['#2563EB', '#D946EF'] },
  { id: 'synthwave', name: 'Synthwave', cat: 'electronic', bpm: 100, root: 52, scale: 'minor', prog: [0, 5, 2, 6], kit: 'big',
    kick: 'x.......x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', bass: ['sawbass', 'x.x.x.x.x.x.x.x.'],
    chords: ['pad', 'x...............'], arp: ['pluck', 'x.x.x.x.x.x.x.x.'], lead: ['sawlead', 0.3, 1], wet: 0.35, colors: ['#DB2777', '#7C3AED'] },
  { id: 'dnb', name: 'Drum & Bass', cat: 'electronic', bpm: 174, root: 53, scale: 'minor', prog: [0, 0, 5, 6], kit: 'punchy',
    kick: 'x.........x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', rim: '.......x.x......', bass: ['reese', 'x.......x.x.....'],
    chords: ['pad', 'x...............', 7], lead: ['bell', 0.22, 1], colors: ['#16A34A', '#0EA5E9'] },
  { id: 'futurebass', name: 'Future Bass', cat: 'electronic', bpm: 150, root: 56, scale: 'major', prog: [3, 4, 5, 0], kit: 'eight',
    kick: 'x.......x..x....', snare: '........x.......', hat: 'x.x.x.x.x.rrx.x.', bass: ['sub', 'x.......x..x....'],
    chords: ['supersaw', 'x..x..x.x..x.x..', 7], lead: ['bell', 0.3, 1], pump: true, colors: ['#06B6D4', '#F472B6'] },

  { id: 'reggaeton', name: 'Reggaeton', cat: 'world', bpm: 95, root: 50, scale: 'minor', prog: [0, 5, 6, 4], kit: 'punchy',
    kick: 'x...x...x...x...', snare: '...x..x....x..x.', hat: 'x.x.x.x.x.x.x.x.', bass: ['sub', 'x..x..x.x..x..x.'],
    chords: ['pluck', 'x..x..x.x..x..x.'], lead: ['flute', 0.3, 1], colors: ['#DC2626', '#F59E0B'] },
  { id: 'afro', name: 'Afro Vibes', cat: 'world', bpm: 108, root: 55, scale: 'major', prog: [0, 5, 3, 4], kit: 'live',
    kick: 'x.....x...x.....', snare: '....x..x.....x..', rim: '..x..x....x.x...', shaker: 'x.xxx.xxx.xxx.xx', bass: ['sub', 'x..x....x.x..x..'],
    chords: ['guitar', '..x..x.x..x..x.x'], lead: ['flute', 0.34, 1], colors: ['#16A34A', '#FACC15'] },
  { id: 'latin', name: 'Latin Heat', cat: 'world', bpm: 104, root: 57, scale: 'minor', prog: [0, 3, 4, 0], kit: 'live',
    kick: 'x..x..x.x..x..x.', rim: 'x..x..x...x.x...', shaker: 'x.x.x.x.x.x.x.x.', clap: '....x.......x...', bass: ['upright', 'x..x..x.x..x..x.'],
    chords: ['piano', 'x.x..x.x.x..x.x.'], lead: ['brass', 0.3, 1], colors: ['#EA580C', '#BE123C'] },
  { id: 'funk', name: 'Funky Groove', cat: 'world', bpm: 110, root: 52, scale: 'dorian', prog: [0, 0, 3, 0], swing: 0.1, kit: 'live',
    kick: 'x..x......x..x..', snare: '....x..x.x..x...', hat: 'x.xxx.xxx.xxx.xx', bass: ['sqbass', 'x.xx..x..xx.x.x.'],
    chords: ['muted', '..x.x..x..x.x..x', 7], lead: ['brass', 0.3, 1], colors: ['#9333EA', '#F59E0B'] },

  { id: 'cinematic', name: 'Cinematic Rise', cat: 'cinematic', bpm: 90, root: 50, scale: 'minor', prog: [0, 5, 2, 4], kit: 'big',
    kick: 'x...............', tom: '..........x.x...', bass: ['sub', 'x...............'],
    chords: ['strings', 'x...............'], arp: ['piano', 'x...x...x...x...'], lead: ['strings', 0.2, 1], wet: 0.45, colors: ['#0F172A', '#B45309'] },
  { id: 'epic', name: 'Epic Trailer', cat: 'cinematic', bpm: 110, root: 48, scale: 'minor', prog: [0, 5, 3, 4], kit: 'big',
    kick: 'x..x..x.x..x..x.', snare: '........x.......', tom: '......x.......xx', bass: ['sawbass', 'x..x..x.x..x..x.'],
    chords: ['brass', 'x..x..x.x..x..x.'], arp: ['strings', 'x.x.x.x.x.x.x.x.'], wet: 0.4, colors: ['#7F1D1D', '#F59E0B'] },
  { id: 'suspense', name: 'Suspense', cat: 'cinematic', bpm: 84, root: 49, scale: 'phrygian', prog: [0, 1, 0, 6], kit: 'big',
    kick: 'x.......x.......', rim: '..x...x...x...x.', bass: ['sub', 'x.......x.......'],
    chords: ['strings', 'x...............'], arp: ['muted', 'x.xx.x.xx.xx.x.x'], wet: 0.4, colors: ['#111827', '#475569'] },
  { id: 'wonder', name: 'Wonder', cat: 'cinematic', bpm: 100, root: 60, scale: 'lydian', prog: [0, 1, 5, 4], kit: 'soft',
    shaker: '..x...x...x...x.', bass: ['sub', 'x.......x.......'], chords: ['strings', 'x...............'], arp: ['bell', 'x.x.x.x.x.x.x.x.'],
    lead: ['flute', 0.26, 1], wet: 0.45, colors: ['#0EA5E9', '#A78BFA'] },

  { id: 'acoustic', name: 'Acoustic Morning', cat: 'acoustic', bpm: 96, root: 55, scale: 'major', prog: [0, 4, 5, 3], kit: 'live',
    kick: 'x.......x.x.....', rim: '....x.......x...', shaker: 'x.x.x.x.x.x.x.x.', bass: ['upright', 'x.......x.x.....'],
    chords: ['guitar', 'x..xx.x.x..xx.x.'], lead: ['flute', 0.24, 1], colors: ['#65A30D', '#FDE047'] },
  { id: 'piano', name: 'Piano Moments', cat: 'acoustic', bpm: 72, root: 60, scale: 'major', prog: [0, 5, 3, 4], kit: 'soft',
    bass: ['piano', 'x.......x.......'], chords: ['piano', 'x...............', 7], arp: ['piano', '..x.x.x...x.x.x.'], lead: ['piano', 0.22, 1], wet: 0.35,
    colors: ['#334155', '#CBD5E1'] },
  { id: 'jazz', name: 'Late Night Jazz', cat: 'acoustic', bpm: 104, root: 53, scale: 'dorian', prog: [1, 4, 0, 5], swing: 0.3, kit: 'soft',
    kick: 'x.........x.....', hat: 'x...x.x.x...x.x.', rim: '....x.......x...', bass: ['upright', 'x...x...x...x...', 'walk'],
    chords: ['epiano', '..x.......x.....', 7], lead: ['keys', 0.34, 1], colors: ['#1E293B', '#F59E0B'] },
  { id: 'indie', name: 'Indie Drive', cat: 'acoustic', bpm: 126, root: 52, scale: 'major', prog: [0, 3, 5, 4], kit: 'live',
    kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', bass: ['sawbass', 'x.x.x.x.x.x.x.x.'],
    chords: ['power', 'x.x.x.x.x.x.x.x.'], lead: ['guitar', 0.36, 1], colors: ['#B91C1C', '#1E3A8A'] }
];
const MUSIC_CATEGORIES = ['all', 'chill', 'pop', 'hiphop', 'electronic', 'world', 'cinematic', 'acoustic'];

function musicTrack(id) {
  return MUSIC_TRACKS.find(tr => tr.id === id) || null;
}

/** Length of one beat of a built-in track, in ms. */
function musicBeatMs(id) {
  const track = musicTrack(id);
  return track ? 60000 / track.bpm : 480;
}

function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let v = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

/** One second of hiss, always the same, for drums, wind and crackle. */
function noiseBuffer(ctx, seed = 7) {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const rnd = seededRandom(seed);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
  return buf;
}

/** A burst of filtered noise: snares, hats, claps, shakers and wind are all made of this. */
function noiseHit(ctx, dest, noise, t, len, type, hz, level, attack = 0.001) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = hz;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(level, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + len);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  src.start(t, (t * 0.37) % 0.9);
  src.stop(t + attack + len + 0.02);
  return { filter, gain };
}

/** A drum made of a falling tone: kicks, toms and booms. */
function thump(ctx, dest, t, from, to, len, level) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + Math.min(0.12, len / 2));
  gain.gain.setValueAtTime(level, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(t);
  osc.stop(t + len + 0.02);
}

/** One note of an instrument. */
function playNote(ctx, dest, t, hz, dur, voice, level = 1) {
  const v = VOICES[voice] || VOICES.keys;
  const peak = v.gain * level;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(peak, t + v.attack);
  let end;
  if (v.decay) {
    gain.gain.setTargetAtTime(0, t + v.attack, v.decay / 4);
    end = t + v.attack + v.decay * 1.6;
  } else {
    const off = Math.max(t + v.attack, t + dur);
    gain.gain.setValueAtTime(peak, off);
    gain.gain.setTargetAtTime(0, off, v.release / 4);
    end = off + v.release * 1.6;
  }
  let input = gain;
  if (v.cutoff) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = v.cutoff;
    if (v.sweep) {
      filter.frequency.setValueAtTime(v.cutoff * 2.4, t);
      filter.frequency.exponentialRampToValueAtTime(v.cutoff * 0.5, t + (v.decay || dur));
    }
    filter.connect(gain);
    input = filter;
  }
  const add = (freq, detune, share) => {
    const osc = ctx.createOscillator();
    osc.type = share < 1 ? 'sine' : v.wave;
    osc.frequency.value = freq;
    osc.detune.value = detune;
    if (share < 1) {
      const part = ctx.createGain();
      part.gain.value = share;
      osc.connect(part);
      part.connect(input);
    } else {
      osc.connect(input);
    }
    osc.start(t);
    osc.stop(end);
  };
  if (v.detune) { add(hz, -v.detune, 1); add(hz, v.detune, 1); } else add(hz, 0, 1);
  if (v.harmonic) add(hz * v.harmonic, 0, 0.3);
  gain.connect(dest);
}

/** An echoing room, made of fading noise. */
function reverbOf(ctx, seconds) {
  const len = Math.round(ctx.sampleRate * seconds);
  const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
  [0, 1].forEach((ch) => {
    const rnd = seededRandom(91 + ch);
    const d = impulse.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (rnd() * 2 - 1) * Math.pow(1 - i / len, 2.6);
  });
  const node = ctx.createConvolver();
  node.buffer = impulse;
  return node;
}

/** Plays a track into a buffer that repeats without a seam: what rings past the end is added to the start. */
async function renderMusic(track) {
  const beat = 60 / track.bpm;
  const step = beat / 4;
  const loopSec = MUSIC_BARS * 4 * beat;
  const loopLen = Math.round(loopSec * MUSIC_RATE);
  const tailLen = Math.round(2.5 * MUSIC_RATE);
  const ctx = new OfflineAudioContext(2, loopLen + tailLen, MUSIC_RATE);
  const noise = noiseBuffer(ctx);
  const scale = SCALES[track.scale] || SCALES.minor;
  const kit = KITS[track.kit] || KITS.punchy;
  const rnd = seededRandom(track.id.split('').reduce((sum, ch) => sum * 31 + ch.charCodeAt(0), 7));

  // Mixer: drums and bass go straight out, the instruments also through the room.
  const master = ctx.createGain();
  master.gain.value = 0.8;
  const squeeze = ctx.createDynamicsCompressor();
  squeeze.threshold.value = -14;
  squeeze.ratio.value = 3;
  let out = squeeze;
  if (track.tone) {
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = track.tone;
    squeeze.connect(dull);
    out = dull;
  }
  master.connect(squeeze);
  out.connect(ctx.destination);
  const drums = ctx.createGain();
  drums.gain.value = 0.9;
  drums.connect(master);
  const band = ctx.createGain();
  band.connect(master);
  const room = reverbOf(ctx, 2.2);
  const send = ctx.createGain();
  send.gain.value = track.wet !== undefined ? track.wet : 0.22;
  band.connect(send);
  send.connect(room);
  room.connect(master);
  const pan = (value) => {
    const node = ctx.createStereoPanner();
    node.pan.value = value;
    node.connect(band);
    return node;
  };
  const left = pan(-0.35);
  const right = pan(0.35);

  // A step of the scale as a note: 0 is the root, 7 the root an octave up.
  const noteOf = (degree, octave = 0) => track.root + scale[((degree % 7) + 7) % 7] + 12 * (Math.floor(degree / 7) + octave);
  const timeOf = (bar, s) => (bar * 16 + s) * step + (s % 2 ? (track.swing || 0) * step : 0);
  const hits = (pattern, play) => {
    if (!pattern) return;
    for (let bar = 0; bar < MUSIC_BARS; bar++) {
      for (let s = 0; s < 16; s++) {
        const ch = pattern[s % pattern.length];
        if (ch !== '.') play(timeOf(bar, s), bar, s, ch);
      }
    }
  };
  const chordOf = (bar) => track.prog[bar % track.prog.length];

  hits(track.kick, (t, bar, s, ch) => thump(ctx, drums, t, kit.kick[0], kit.kick[1], kit.kick[2], kit.kick[3] * (ch === 'X' ? 1.15 : 1)));
  hits(track.snare, (t) => {
    noiseHit(ctx, drums, noise, t, kit.snare[0], 'highpass', kit.snare[1], kit.snare[2]);
    thump(ctx, drums, t, 220, 160, 0.09, kit.snare[2] * 0.5);
  });
  hits(track.clap, (t) => [0, 0.011, 0.023].forEach((d, i) => noiseHit(ctx, drums, noise, t + d, i === 2 ? 0.2 : 0.02, 'bandpass', 1300, 0.5)));
  hits(track.hat, (t, bar, s, ch) => {
    const level = kit.hat[1] * (s % 4 === 0 ? 1 : 0.7);
    noiseHit(ctx, drums, noise, t, kit.hat[0], 'highpass', 8200, level);
    if (ch === 'r') noiseHit(ctx, drums, noise, t + step / 2, kit.hat[0], 'highpass', 8200, level * 0.8);
  });
  hits(track.open, (t) => noiseHit(ctx, drums, noise, t, 0.28, 'highpass', 7400, kit.hat[1] * 0.9));
  hits(track.shaker, (t, bar, s) => noiseHit(ctx, drums, noise, t, 0.05, 'highpass', 6000, 0.07 * (s % 2 ? 0.6 : 1), 0.012));
  hits(track.rim, (t) => {
    noiseHit(ctx, drums, noise, t, 0.03, 'bandpass', 2400, 0.3);
    thump(ctx, drums, t, 820, 780, 0.04, 0.25);
  });
  hits(track.tom, (t, bar, s) => {
    thump(ctx, drums, t, 110 - (s % 4) * 8, 60, 0.7, 0.9);
    noiseHit(ctx, drums, noise, t, 0.25, 'lowpass', 500, 0.5);
  });
  if (track.vinyl) {
    // The crackle of a record: quiet hiss with a tick now and then.
    const hiss = ctx.createBufferSource();
    hiss.buffer = noise;
    hiss.loop = true;
    const level = ctx.createGain();
    level.gain.value = 0.012;
    hiss.connect(level);
    level.connect(master);
    hiss.start(0);
    for (let i = 0; i < loopSec * 5; i++) noiseHit(ctx, master, noise, rnd() * loopSec, 0.004, 'highpass', 3000, 0.04 + rnd() * 0.05);
  }
  if (track.pump) {
    // The instruments duck on every beat, as dance music does.
    for (let b = 0; b < MUSIC_BARS * 4 + 4; b++) {
      band.gain.setValueAtTime(0.35, b * beat);
      band.gain.linearRampToValueAtTime(1, b * beat + beat * 0.7);
    }
  }

  if (track.bass) {
    const [voice, pattern, style] = track.bass;
    hits(pattern, (t, bar, s) => {
      const degree = chordOf(bar);
      // A walking bass steps through the chord; the others stay on its root, with a fifth now and then.
      const moved = style === 'walk' ? [0, 2, 4, 5][(s / 4) | 0] : (s >= 12 && rnd() < 0.3 ? 4 : 0);
      let note = noteOf(degree + moved, -1);
      while (note > 50) note -= 12;
      while (note < 31) note += 12;
      playNote(ctx, master, t, midiHz(note), step * 2.4, voice);
    });
  }
  if (track.chords) {
    const [voice, pattern, seventh] = track.chords;
    const held = !VOICES[voice].decay;
    hits(pattern, (t, bar, s) => {
      const degree = chordOf(bar);
      // A held chord lasts until the next one starts.
      let stepsHeld = 2;
      if (held) {
        stepsHeld = 1;
        while (s + stepsHeld < 16 && pattern[(s + stepsHeld) % pattern.length] === '.') stepsHeld++;
      }
      (seventh ? [0, 2, 4, 6] : [0, 2, 4]).forEach((third, i) => {
        let note = noteOf(degree + third);
        while (note > track.root + 16) note -= 12; // keep the chords close together
        playNote(ctx, i % 2 ? right : left, t + (voice === 'guitar' ? i * 0.012 : 0), midiHz(note), stepsHeld * step * 0.95, voice, 0.85);
      });
    });
  }
  if (track.arp) {
    const [voice, pattern] = track.arp;
    let n = 0;
    hits(pattern, (t, bar) => {
      const shape = [0, 2, 4, 7, 4, 2];
      const note = noteOf(chordOf(bar) + shape[n++ % shape.length], 1);
      playNote(ctx, n % 2 ? left : right, t, midiHz(note), step * 1.6, voice, 0.8);
    });
  }
  if (track.lead) {
    const [voice, density, octave] = track.lead;
    // A two-bar tune, written once and repeated over the changing chords with a new ending.
    const tune = [];
    let at = 0;
    for (let s = 0; s < 32; s += 2) {
      if (rnd() > density * (s % 8 === 0 ? 1.7 : 1)) continue;
      at = Math.max(-2, Math.min(6, at + [-2, -1, -1, 0, 1, 1, 2][Math.floor(rnd() * 7)]));
      tune.push({ s, degree: s % 8 === 0 ? [0, 2, 4][Math.floor(rnd() * 3)] : at, len: rnd() < 0.35 ? 4 : 2 });
    }
    for (let bar = 0; bar < MUSIC_BARS; bar += 2) {
      tune.forEach((n, i) => {
        const inBar = bar + (n.s >= 16 ? 1 : 0);
        const ending = bar === MUSIC_BARS - 2 && i === tune.length - 1;
        const note = noteOf(chordOf(inBar) + (ending ? 0 : n.degree), octave);
        playNote(ctx, band, timeOf(inBar, n.s % 16), midiHz(note), n.len * step * 0.9, voice, 0.9);
      });
    }
  }

  return foldLoop(await ctx.startRendering(), loopLen);
}

/** Makes a rendered sound repeat cleanly, and as loud as it can be without distorting. */
function foldLoop(rendered, loopLen) {
  const out = new AudioBuffer({ length: loopLen, numberOfChannels: 2, sampleRate: rendered.sampleRate });
  let peak = 0;
  const channels = [0, 1].map((ch) => {
    const src = rendered.getChannelData(ch);
    const d = out.getChannelData(ch);
    d.set(src.subarray(0, loopLen));
    for (let i = loopLen; i < src.length; i++) d[i - loopLen] += src[i];
    for (let i = 0; i < loopLen; i++) peak = Math.max(peak, Math.abs(d[i]));
    return d;
  });
  const k = peak > 0 ? 0.85 / peak : 1;
  channels.forEach((d) => { for (let i = 0; i < loopLen; i++) d[i] *= k; });
  return out;
}

/********************************************************************
 * SOUND EFFECTS
 ********************************************************************/
const SFX_CATEGORIES = ['all', 'move', 'hit', 'sign', 'place'];
const SFX_LIST = [
  { id: 'whoosh', ms: 700, cat: 'move' }, { id: 'swipe', ms: 350, cat: 'move' }, { id: 'riser', ms: 2000, cat: 'move' }, { id: 'impact', ms: 1600, cat: 'hit' }, { id: 'pop', ms: 220, cat: 'hit' },
  { id: 'ding', ms: 1400, cat: 'sign' }, { id: 'sparkle', ms: 1300, cat: 'sign' }, { id: 'click', ms: 120, cat: 'hit' }, { id: 'shutter', ms: 300, cat: 'hit' }, { id: 'glitch', ms: 450, cat: 'move' },
  { id: 'notify', ms: 800, cat: 'sign' }, { id: 'heartbeat', ms: 1000, cat: 'hit' },
  { id: 'rewind', ms: 900, cat: 'move' }, { id: 'swell', ms: 1800, cat: 'move' }, { id: 'drop', ms: 1800, cat: 'move' }, { id: 'laser', ms: 400, cat: 'move' },
  { id: 'clap', ms: 350, cat: 'hit' }, { id: 'drumroll', ms: 2200, cat: 'hit' }, { id: 'typing', ms: 1500, cat: 'hit' }, { id: 'tick', ms: 2000, cat: 'hit' }, { id: 'bubble', ms: 600, cat: 'hit' },
  { id: 'success', ms: 1400, cat: 'sign' }, { id: 'error', ms: 600, cat: 'sign' }, { id: 'coin', ms: 700, cat: 'sign' }, { id: 'beep', ms: 900, cat: 'sign' },
  { id: 'rain', ms: 6000, cat: 'place' }, { id: 'wind', ms: 6000, cat: 'place' }, { id: 'sea', ms: 8000, cat: 'place' }, { id: 'applause', ms: 4000, cat: 'place' }
];

async function renderSfx(kind) {
  const def = SFX_LIST.find(x => x.id === kind) || SFX_LIST[0];
  const sec = def.ms / 1000;
  const ctx = new OfflineAudioContext(2, Math.round(sec * MUSIC_RATE), MUSIC_RATE);
  const noise = noiseBuffer(ctx, 3);
  const out = ctx.destination;
  const sweep = (len, from, to, level, when = 0) => {
    const hit = noiseHit(ctx, out, noise, when, len * 0.55, 'bandpass', from, level, len * 0.45);
    hit.filter.Q.value = 1.2;
    hit.filter.frequency.setValueAtTime(from, when);
    hit.filter.frequency.exponentialRampToValueAtTime(to, when + len);
  };
  /** A tone that slides from one pitch to another. */
  const slide = (when, len, from, to, type, level) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, when);
    osc.frequency.exponentialRampToValueAtTime(to, when + len);
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(level, when + 0.006);
    gain.gain.setValueAtTime(level, when + len * 0.6);
    gain.gain.linearRampToValueAtTime(0, when + len);
    osc.connect(gain);
    gain.connect(out);
    osc.start(when);
    osc.stop(when + len + 0.02);
  };
  /** Noise that goes on and rises and falls: levels is a list of [second, level, Hz]. */
  const air = (type, q, levels) => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    const gain = ctx.createGain();
    levels.forEach(([when, level, hz], i) => {
      gain.gain[i ? 'linearRampToValueAtTime' : 'setValueAtTime'](level, when);
      filter.frequency[i ? 'linearRampToValueAtTime' : 'setValueAtTime'](hz, when);
    });
    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(0);
  };
  const rnd = seededRandom(11);
  const bell = (t, hz, level = 1) => playNote(ctx, out, t, hz, 0.1, 'bell', level * 2.2);
  if (kind === 'whoosh') sweep(sec, 300, 3600, 0.9);
  else if (kind === 'swipe') sweep(sec, 2400, 500, 0.8);
  else if (kind === 'riser') {
    sweep(sec, 200, 7000, 0.7);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, 0);
    osc.frequency.exponentialRampToValueAtTime(880, sec);
    gain.gain.setValueAtTime(0.0001, 0);
    gain.gain.exponentialRampToValueAtTime(0.18, sec * 0.95);
    gain.gain.linearRampToValueAtTime(0, sec);
    osc.connect(gain);
    gain.connect(out);
    osc.start(0);
  } else if (kind === 'impact') {
    thump(ctx, out, 0, 120, 30, 1.4, 1);
    noiseHit(ctx, out, noise, 0, 0.9, 'lowpass', 900, 0.7);
  } else if (kind === 'pop') thump(ctx, out, 0, 900, 300, 0.12, 0.9);
  else if (kind === 'ding') bell(0, 1318.5);
  else if (kind === 'sparkle') [1568, 1976, 2349, 3136, 2637, 3951].forEach((hz, i) => bell(i * 0.07, hz, 0.6));
  else if (kind === 'click') {
    noiseHit(ctx, out, noise, 0, 0.02, 'highpass', 3000, 0.7);
    thump(ctx, out, 0, 1800, 1200, 0.03, 0.5);
  } else if (kind === 'shutter') {
    noiseHit(ctx, out, noise, 0, 0.03, 'highpass', 2500, 0.8);
    noiseHit(ctx, out, noise, 0.11, 0.06, 'bandpass', 1800, 0.9);
  } else if (kind === 'glitch') {
    const chance = seededRandom(5);
    for (let i = 0; i < 9; i++) {
      const t = i * 0.045;
      if (chance() < 0.5) noiseHit(ctx, out, noise, t, 0.03, 'bandpass', 500 + chance() * 5000, 0.7);
      else playNote(ctx, out, t, 200 + chance() * 1800, 0.03, 'lead', 3);
    }
  } else if (kind === 'notify') { bell(0, 1046.5, 0.8); bell(0.16, 1568, 0.8); }
  else if (kind === 'heartbeat') { thump(ctx, out, 0, 90, 40, 0.22, 1); thump(ctx, out, 0.28, 80, 38, 0.25, 0.8); }
  else if (kind === 'rewind') { for (let i = 0; i < 9; i++) slide(i * 0.1, 0.09, 500 + i * 130, 1100 + i * 190, 'sawtooth', 0.3); air('bandpass', 1, [[0, 0.1, 900], [sec, 0.5, 4200]]); }
  else if (kind === 'swell') air('highpass', 0.7, [[0, 0, 6000], [sec * 0.6, 0.15, 4500], [sec * 0.97, 1, 2500], [sec, 0, 2500]]);
  else if (kind === 'drop') { slide(0, sec, 190, 28, 'sine', 1); noiseHit(ctx, out, noise, 0, 0.3, 'lowpass', 1400, 0.35); }
  else if (kind === 'laser') slide(0, sec, 2600, 160, 'square', 0.5);
  else if (kind === 'clap') [0, 0.011, 0.024, 0.036].forEach((when, i) => noiseHit(ctx, out, noise, when, i === 3 ? 0.22 : 0.02, 'bandpass', 1500, 0.9));
  else if (kind === 'drumroll') {
    for (let when = 0; when < sec - 0.45; when += 0.045) noiseHit(ctx, out, noise, when, 0.06, 'bandpass', 1700 + rnd() * 500, 0.2 + 0.5 * (when / sec));
    thump(ctx, out, sec - 0.42, 190, 60, 0.4, 1);
    noiseHit(ctx, out, noise, sec - 0.42, 0.35, 'highpass', 5000, 0.6);
  } else if (kind === 'typing') {
    for (let when = 0.02; when < sec - 0.08; when += 0.07 + rnd() * 0.11) { noiseHit(ctx, out, noise, when, 0.02, 'bandpass', 2200 + rnd() * 1800, 0.5 + rnd() * 0.4); thump(ctx, out, when, 420, 180, 0.03, 0.25); }
  } else if (kind === 'tick') [0, 0.5, 1, 1.5].forEach((when, i) => { noiseHit(ctx, out, noise, when, 0.018, 'bandpass', i % 2 ? 2400 : 3400, 1); thump(ctx, out, when, i % 2 ? 1300 : 1700, 900, 0.04, 0.4); });
  else if (kind === 'bubble') [0, 0.16, 0.27, 0.42].forEach((when, i) => slide(when, 0.09, 300 + i * 90, 900 + i * 210, 'sine', 0.8));
  else if (kind === 'success') [523.3, 659.3, 784, 1046.5].forEach((hz, i) => bell(i * 0.11, hz, 0.8));
  else if (kind === 'error') { slide(0, 0.2, 220, 208, 'square', 0.4); slide(0.26, 0.3, 165, 156, 'square', 0.4); }
  else if (kind === 'coin') { bell(0, 1975.5, 0.7); bell(0.08, 2637, 1); }
  else if (kind === 'beep') slide(0, sec, 1000, 1000, 'sine', 0.8);
  else if (kind === 'rain') {
    air('highpass', 0.5, [[0, 0.16, 2600], [sec, 0.16, 2600]]);
    for (let when = 0; when < sec - 0.05; when += 0.012 + rnd() * 0.03) noiseHit(ctx, out, noise, when, 0.012, 'bandpass', 2500 + rnd() * 4500, 0.1 + rnd() * 0.5);
  } else if (kind === 'wind') air('bandpass', 2.2, [[0, 0.25, 380], [1.3, 0.9, 720], [2.4, 0.4, 430], [3.7, 1, 860], [4.9, 0.45, 480], [sec, 0.25, 380]]);
  else if (kind === 'sea') air('lowpass', 0.6, [[0, 0.1, 500], [1.9, 1, 2100], [3.8, 0.12, 520], [5.9, 0.9, 1900], [sec, 0.1, 500]]);
  else if (kind === 'applause') {
    for (let when = 0; when < sec - 0.06; when += 0.003 + rnd() * 0.011) noiseHit(ctx, out, noise, when, 0.03, 'bandpass', 900 + rnd() * 1700, (0.25 + rnd() * 0.6) * Math.min(1, when * 2.5, (sec - when) * 1.2));
  }
  const rendered = await ctx.startRendering();
  // All effects are equally loud, and the end fades out so none stops with a click.
  let peak = 0;
  [0, 1].forEach((ch) => { const d = rendered.getChannelData(ch); for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i])); });
  const k = peak > 0 ? 0.8 / peak : 1;
  [0, 1].forEach((ch) => {
    const d = rendered.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] *= k;
    const fade = Math.min(d.length, 1200);
    for (let i = 0; i < fade; i++) d[d.length - 1 - i] *= i / fade;
  });
  return rendered;
}

/********************************************************************
 * THE SOUNDS OF THE AUDIO LANE: files, built-in tracks and effects, by one key
 ********************************************************************/
const BUILT_IN = 'builtin:';

/** The key of the sound of an item on the audio lane, or null for the simple tones of older projects. */
function soundKeyOf(a) {
  if (a.type === 'file') return a.mediaKey || null;
  if (a.type === 'music' && musicTrack(a.genre)) return `${BUILT_IN}music:${a.genre}`;
  if (a.type === 'sfx' && SFX_LIST.some(x => x.id === a.sfx)) return `${BUILT_IN}sfx:${a.sfx}`;
  return null;
}

/** Makes a built-in sound, once. Resolves when it can be played. */
function loadBuiltInSound(key) {
  if (uploadedAudioBuffers[key]) return Promise.resolve(uploadedAudioBuffers[key]);
  if (!loadBuiltInSound.pending.has(key)) {
    const [, kind, id] = key.split(':');
    const job = (kind === 'music' ? renderMusic(musicTrack(id)) : renderSfx(id)).then((buffer) => {
      // Tracks take memory: keep the ones on the timeline and the last few that were played.
      const used = new Set((activeProject().audioTracks || []).map(soundKeyOf));
      const spare = Object.keys(uploadedAudioBuffers).filter(k => k.startsWith(BUILT_IN + 'music:') && !used.has(k));
      spare.slice(0, Math.max(0, spare.length - 3)).forEach((k) => { delete uploadedAudioBuffers[k]; delete audioPeaks[k]; });
      uploadedAudioBuffers[key] = buffer;
      if (state.view === 'editor') renderTimeline();
      return buffer;
    }).finally(() => loadBuiltInSound.pending.delete(key));
    loadBuiltInSound.pending.set(key, job);
  }
  return loadBuiltInSound.pending.get(key);
}
loadBuiltInSound.pending = new Map();

/** The decoded sound of an item, or null while it is being loaded or made. */
function soundBuffer(a) {
  const key = soundKeyOf(a);
  if (!key) return null;
  if (uploadedAudioBuffers[key]) return uploadedAudioBuffers[key];
  if (key.startsWith(BUILT_IN)) loadBuiltInSound(key).catch(() => {});
  else hydrateAudioBuffer(key);
  return null;
}

let soundPreview = null; // { key, src }: the sound that is being tried out in the library

function stopSoundPreview() {
  if (!soundPreview) return;
  try { soundPreview.src.stop(); } catch (e) {}
  soundPreview = null;
}

/** Plays a built-in sound from the library, or stops it if it is the one playing. Resolves when it starts. */
async function toggleSoundPreview(key) {
  const same = soundPreview && soundPreview.key === key;
  stopSoundPreview();
  if (same) return false;
  pausePlayback();
  ensureAudioCtx();
  if (!audioCtx) return false;
  soundPreview = { key, src: null };
  const mine = soundPreview;
  const buffer = await loadBuiltInSound(key);
  if (soundPreview !== mine) return false; // another one was asked for meanwhile
  const src = audioCtx.createBufferSource();
  src.buffer = buffer;
  const gain = audioCtx.createGain();
  gain.gain.value = 0.9;
  src.connect(gain);
  gain.connect(mixer.input);
  src.onended = () => { if (soundPreview === mine) { soundPreview = null; if (state.activeShelf === 'audio') renderShelf(); } };
  src.start();
  mine.src = src;
  return true;
}
