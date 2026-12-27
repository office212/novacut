package com.novacut.mobile.audio;

import com.novacut.mobile.StudioData;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * The built-in music and sound effects. The notes, patterns and instruments come from the web editor
 * (app/js/music.js); this plays them the way the browser does, so a project sounds the same in both.
 * Nothing is recorded or downloaded, so everything is free to use in any video.
 */
public final class Synth {
    public static final int RATE = SoundFiles.RATE;
    public static final int BARS = 8;

    /** A track of the library. */
    public static final class Track {
        public final String id, name, category;
        public final int bpm;
        public final int[] colors = new int[2];
        final JSONObject data;

        Track(JSONObject o) throws JSONException {
            data = o;
            id = o.getString("id");
            name = o.getString("name");
            category = o.getString("cat");
            bpm = o.getInt("bpm");
            for (int i = 0; i < 2; i++) colors[i] = 0xFF000000 | Integer.parseInt(o.getJSONArray("colors").getString(i).substring(1), 16);
        }

        /** How long it is before it starts again. */
        public long ms() {
            return Math.round(BARS * 4 * 60000.0 / bpm);
        }

        public double beatMs() {
            return 60000.0 / bpm;
        }
    }

    /** A sound effect of the library. */
    public static final class Effect {
        public final String id;
        public final int ms;

        Effect(JSONObject o) throws JSONException {
            id = o.getString("id");
            ms = o.getInt("ms");
        }
    }

    public static final List<Track> TRACKS = new ArrayList<>();
    public static final List<Effect> EFFECTS = new ArrayList<>();
    public static final List<String> CATEGORIES = new ArrayList<>();
    private static final JSONObject SCALES, KITS, VOICES;

    static {
        try {
            SCALES = new JSONObject(StudioData.SCALES);
            KITS = new JSONObject(StudioData.KITS);
            VOICES = new JSONObject(StudioData.VOICES);
            JSONArray all = new JSONArray(StudioData.TRACKS);
            for (int i = 0; i < all.length(); i++) TRACKS.add(new Track(all.getJSONObject(i)));
            all = new JSONArray(StudioData.EFFECTS);
            for (int i = 0; i < all.length(); i++) EFFECTS.add(new Effect(all.getJSONObject(i)));
            all = new JSONArray(StudioData.CATEGORIES);
            for (int i = 0; i < all.length(); i++) CATEGORIES.add(all.getString(i));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    public static Track track(String id) {
        for (Track t : TRACKS) if (t.id.equals(id)) return t;
        return null;
    }

    public static Effect effect(String id) {
        for (Effect e : EFFECTS) if (e.id.equals(id)) return e;
        return null;
    }

    // ---------- What sounds are made of ----------

    /** The same row of "random" numbers as on the web, so the tunes are the same too. */
    static final class Dice {
        private int seed;

        Dice(long seed) {
            this.seed = (int) seed;
        }

        double next() {
            seed += 0x6D2B79F5;
            int v = (seed ^ (seed >>> 15)) * (1 | seed);
            v = (v + (v ^ (v >>> 7)) * (61 | v)) ^ v;
            return ((v ^ (v >>> 14)) & 0xFFFFFFFFL) / 4294967296.0;
        }
    }

    private static final int LOW = 0, HIGH = 1, BAND = 2;

    /** The filter of the browser's sound system. */
    private static final class Filter {
        private final int type;
        private final double q;
        private double b0, b1, b2, a1, a2, x1, x2, y1, y2;

        Filter(int type, double hz, double q) {
            this.type = type;
            this.q = q;
            tune(hz);
        }

        void tune(double hz) {
            double w = 2 * Math.PI * Math.min(hz, RATE * 0.49) / RATE, cos = Math.cos(w);
            // The sharpness of low and high passes is in decibels there, of band passes it isn't.
            double alpha = Math.sin(w) / (2 * (type == BAND ? q : Math.pow(10, q / 20))), a0 = 1 + alpha;
            b0 = (type == LOW ? (1 - cos) / 2 : type == HIGH ? (1 + cos) / 2 : alpha) / a0;
            b1 = (type == LOW ? 1 - cos : type == HIGH ? -(1 + cos) : 0) / a0;
            b2 = type == BAND ? -b0 : b0;
            a1 = -2 * cos / a0;
            a2 = (1 - alpha) / a0;
        }

        double next(double x) {
            double y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
            x2 = x1;
            x1 = x;
            y2 = y1;
            y1 = y;
            return y;
        }
    }

    /** One place in the mix: a mono sound goes to both ears with these strengths. */
    private static final class Bus {
        final float[] left, right;
        final float toLeft, toRight;

        Bus(float[] left, float[] right, double toLeft, double toRight) {
            this.left = left;
            this.right = right;
            this.toLeft = (float) toLeft;
            this.toRight = (float) toRight;
        }

        void add(int at, double v) {
            if (at < 0 || at >= left.length) return;
            left[at] += (float) v * toLeft;
            right[at] += (float) v * toRight;
        }

        Bus times(double k) {
            return new Bus(left, right, toLeft * k, toRight * k);
        }

        /** The same bus, with the sound moved to one side: -1 is left, 1 is right. */
        Bus pan(double value) {
            double x = (value + 1) * Math.PI / 4;
            return new Bus(left, right, Math.cos(x), Math.sin(x));
        }
    }

    /** One second of hiss, always the same. */
    private static float[] noise(int seed) {
        Dice rnd = new Dice(seed);
        float[] n = new float[RATE];
        for (int i = 0; i < n.length; i++) n[i] = (float) (rnd.next() * 2 - 1);
        return n;
    }

    /** A burst of filtered noise: snares, hats, claps, shakers and wind. With {@code toHz}, the filter moves there. */
    private static void noiseHit(Bus out, float[] noise, double t, double len, int type, double hz, double level, double attack, double q, double toHz, double sweep) {
        Filter f = new Filter(type, hz, q);
        int from = (int) Math.round(t * RATE), n = (int) ((attack + len + 0.02) * RATE), at = (int) ((t * 0.37) % 0.9 * RATE);
        double fall = Math.log(0.0001 / level) / len;
        for (int i = 0; i < n; i++) {
            double s = i / (double) RATE;
            if (toHz > 0 && i % 32 == 0) f.tune(hz * Math.pow(toHz / hz, Math.min(1, s / sweep)));
            double gain = s < attack ? level * s / attack : level * Math.exp(fall * Math.min(len, s - attack));
            out.add(from + i, f.next(noise[(at + i) % noise.length]) * gain);
        }
    }

    private static void noiseHit(Bus out, float[] noise, double t, double len, int type, double hz, double level, double attack) {
        noiseHit(out, noise, t, len, type, hz, level, attack, 1, 0, 0);
    }

    private static void noiseHit(Bus out, float[] noise, double t, double len, int type, double hz, double level) {
        noiseHit(out, noise, t, len, type, hz, level, 0.001);
    }

    /** A drum made of a falling tone: kicks, toms and booms. */
    private static void thump(Bus out, double t, double from, double to, double len, double level) {
        int start = (int) Math.round(t * RATE), n = (int) ((len + 0.02) * RATE);
        double drop = Math.min(0.12, len / 2), fall = Math.log(0.0001 / level) / len, bend = Math.log(to / from) / drop, phase = 0;
        for (int i = 0; i < n; i++) {
            double s = i / (double) RATE;
            out.add(start + i, Math.sin(phase) * level * Math.exp(fall * Math.min(len, s)));
            phase += 2 * Math.PI * from * Math.exp(bend * Math.min(drop, s)) / RATE;
        }
    }

    /** What rounds off the corners of a sharp wave, so high notes don't whistle. */
    private static double corner(double phase, double step) {
        if (phase < step) {
            double x = phase / step;
            return x + x - x * x - 1;
        }
        if (phase > 1 - step) {
            double x = (phase - 1) / step;
            return x * x + x + x + 1;
        }
        return 0;
    }

    /** Browsers make these two a little quieter, to leave room for the overshoot at their corners. */
    private static final double SHARP = 0.848;

    private static double wave(char type, double phase, double step) {
        switch (type) {
            case 't': return phase < 0.25 ? 4 * phase : phase < 0.75 ? 2 - 4 * phase : 4 * phase - 4;
            case 'q': return SHARP * ((phase < 0.5 ? 1 : -1) + corner(phase, step) - corner((phase + 0.5) % 1, step));
            case 'w': {
                double p = (phase + 0.5) % 1;
                return SHARP * (2 * p - 1 - corner(p, step));
            }
            default: return Math.sin(2 * Math.PI * phase);
        }
    }

    /** One note of an instrument. */
    private static void note(Bus out, double t, double hz, double dur, String voice, double level) {
        JSONObject v = VOICES.optJSONObject(voice);
        double attack = v.optDouble("attack"), decay = v.optDouble("decay", 0), release = v.optDouble("release", 0), cutoff = v.optDouble("cutoff", 0);
        double peak = v.optDouble("gain") * level, detune = v.optDouble("detune", 0), harmonic = v.optDouble("harmonic", 0);
        boolean sweep = v.optBoolean("sweep");
        String wave = v.optString("wave");
        char type = "triangle".equals(wave) ? 't' : "square".equals(wave) ? 'q' : "sawtooth".equals(wave) ? 'w' : 's';
        double off = decay > 0 ? attack : Math.max(attack, dur), tau = (decay > 0 ? decay : release) / 4, end = off + (decay > 0 ? decay : release) * 1.6;
        double[] step = detune > 0 ? new double[]{hz * Math.pow(2, -detune / 1200) / RATE, hz * Math.pow(2, detune / 1200) / RATE} : new double[]{hz / RATE};
        double[] phase = new double[step.length];
        double high = 0, highStep = hz * harmonic / RATE;
        Filter f = cutoff > 0 ? new Filter(LOW, sweep ? cutoff * 2.4 : cutoff, 1) : null;
        int from = (int) Math.round(t * RATE), n = (int) (end * RATE);
        for (int i = 0; i < n; i++) {
            double s = i / (double) RATE, x = 0;
            for (int o = 0; o < step.length; o++) {
                x += wave(type, phase[o], step[o]);
                phase[o] = (phase[o] + step[o]) % 1;
            }
            if (harmonic > 0) {
                x += 0.3 * Math.sin(2 * Math.PI * high);
                high = (high + highStep) % 1;
            }
            if (f != null) {
                if (sweep && i % 32 == 0) f.tune(cutoff * 2.4 * Math.pow(0.5 / 2.4, Math.min(1, s / (decay > 0 ? decay : dur))));
                x = f.next(x);
            }
            out.add(from + i, x * peak * (s < attack ? s / attack : s < off ? 1 : Math.exp((off - s) / tau)));
        }
    }

    private static double hz(int midi) {
        return 440 * Math.pow(2, (midi - 69) / 12.0);
    }

    // ---------- The room ----------

    /** Turns a sound into its frequencies, or back. The length is a power of two. */
    private static void fft(double[] re, double[] im, boolean back) {
        int n = re.length;
        for (int i = 1, j = 0; i < n; i++) {
            int bit = n >> 1;
            for (; (j & bit) != 0; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i >= j) continue;
            double r = re[i], m = im[i];
            re[i] = re[j];
            im[i] = im[j];
            re[j] = r;
            im[j] = m;
        }
        double[] cos = new double[n / 2], sin = new double[n / 2];
        for (int i = 0; i < n / 2; i++) {
            cos[i] = Math.cos(2 * Math.PI * i / n);
            sin[i] = (back ? 1 : -1) * Math.sin(2 * Math.PI * i / n);
        }
        for (int len = 2; len <= n; len <<= 1) {
            int half = len / 2, skip = n / len;
            for (int i = 0; i < n; i += len) {
                for (int k = 0, w = 0; k < half; k++, w += skip) {
                    int a = i + k, b = a + half;
                    double r = re[b] * cos[w] - im[b] * sin[w], m = re[b] * sin[w] + im[b] * cos[w];
                    re[b] = re[a] - r;
                    im[b] = im[a] - m;
                    re[a] += r;
                    im[a] += m;
                }
            }
        }
        if (back) {
            for (int i = 0; i < n; i++) {
                re[i] /= n;
                im[i] /= n;
            }
        }
    }

    /** The echo of a sound in a room of {@code seconds}, for one ear, added to {@code out}. */
    private static void echo(float[] in, double level, double seconds, int ear, float[] out) {
        int len = (int) Math.round(RATE * seconds), n = Integer.highestOneBit(len) * 4, block = n - len;
        double power = 0;
        double[] roomRe = new double[n], roomIm = new double[n];
        for (int ch = 0; ch < 2; ch++) {
            Dice rnd = new Dice(91 + ch);
            for (int i = 0; i < len; i++) {
                double v = (rnd.next() * 2 - 1) * Math.pow(1 - i / (double) len, 2.6);
                power += v * v;
                if (ch == ear) roomRe[i] = v;
            }
        }
        double k = level * 0.00125 / Math.sqrt(power / (2.0 * len)); // as loud as the browser makes it
        fft(roomRe, roomIm, false);
        // Two parts of the sound go through at once, one as the real and one as the imaginary half.
        for (int at = 0; at < in.length; at += 2 * block) {
            double[] re = new double[n], im = new double[n];
            for (int i = 0; i < block; i++) {
                if (at + i < in.length) re[i] = in[at + i] * k;
                if (at + block + i < in.length) im[i] = in[at + block + i] * k;
            }
            fft(re, im, false);
            for (int i = 0; i < n; i++) {
                double r = re[i] * roomRe[i] - im[i] * roomIm[i];
                im[i] = re[i] * roomIm[i] + im[i] * roomRe[i];
                re[i] = r;
            }
            fft(re, im, true);
            for (int i = 0; i < n; i++) {
                if (at + i < out.length) out[at + i] += (float) re[i];
                if (at + block + i < out.length) out[at + block + i] += (float) im[i];
            }
        }
    }

    /** Makes loud moments quieter, as the browser's compressor does: from -14 dB, softly, up to 3 to 1. */
    private static void squeeze(float[] left, float[] right) {
        final double from = -14, knee = 30, ratio = 3, linear = Math.pow(10, from / 20);
        // How strongly the soft part bends, so that it ends with the slope of the ratio.
        double lo = 0.1, hi = 10000;
        for (int i = 0; i < 40; i++) {
            double k = Math.sqrt(lo * hi), x = Math.pow(10, (from + knee) / 20), y = bent(x, linear, k), y2 = bent(x * 1.001, linear, k);
            double slope = Math.log(y2 / y) / Math.log(1.001);
            if (slope < 1 / ratio) hi = k;
            else lo = k;
        }
        double k = Math.sqrt(lo * hi), down = 1 - Math.exp(-1 / (0.003 * RATE)), up = 1 - Math.exp(-1 / (0.25 * RATE)), gain = 1;
        for (int i = 0; i < left.length; i++) {
            double x = Math.max(Math.abs(left[i]), Math.abs(right[i])), want = x <= linear ? 1 : bent(x, linear, k) / x;
            gain += (want - gain) * (want < gain ? down : up);
            left[i] *= (float) gain;
            right[i] *= (float) gain;
        }
    }

    private static double bent(double x, double from, double k) {
        return x < from ? x : from + (1 - Math.exp(-k * (x - from))) / k;
    }

    // ---------- Music ----------

    private interface Hit {
        void at(double t, int bar, int step, char how);
    }

    private static void hits(String pattern, double step, double swing, Hit hit) {
        if (pattern == null || pattern.isEmpty()) return;
        for (int bar = 0; bar < BARS; bar++) {
            for (int s = 0; s < 16; s++) {
                char how = pattern.charAt(s % pattern.length());
                if (how != '.') hit.at(time(bar, s, step, swing), bar, s, how);
            }
        }
    }

    private static double time(int bar, int s, double step, double swing) {
        return (bar * 16 + s) * step + (s % 2 == 1 ? swing * step : 0);
    }

    private static double[] numbers(JSONObject from, String key) throws JSONException {
        JSONArray a = from.getJSONArray(key);
        double[] out = new double[a.length()];
        for (int i = 0; i < out.length; i++) out[i] = a.getDouble(i);
        return out;
    }

    /** A step of the scale as a note: 0 is the root, 7 the root an octave up. */
    private static int noteOf(int root, double[] scale, int degree, int octave) {
        return root + (int) scale[Math.floorMod(degree, 7)] + 12 * (Math.floorDiv(degree, 7) + octave);
    }

    /** Plays a track, in stereo. It repeats without a seam: what rings past the end is added to the start. */
    public static float[] music(Track track) throws JSONException {
        final JSONObject o = track.data;
        final double beat = 60.0 / track.bpm, step = beat / 4, loopSec = BARS * 4 * beat, swing = o.optDouble("swing", 0);
        final int loop = (int) Math.round(loopSec * RATE), length = loop + (int) Math.round(2.5 * RATE), root = o.getInt("root");
        final float[] noise = noise(7), bandL = new float[length], bandR = new float[length], outL = new float[length], outR = new float[length];
        final Bus master = new Bus(outL, outR, 1, 1), drums = master.times(0.9), band = new Bus(bandL, bandR, 1, 1), left = band.pan(-0.35), right = band.pan(0.35);
        final double[] scale = numbers(SCALES, o.getString("scale")), prog = numbers(o, "prog");
        final JSONObject kit = KITS.getJSONObject(o.getString("kit"));
        final double[] kick = numbers(kit, "kick"), snare = numbers(kit, "snare"), hat = numbers(kit, "hat");
        long seed = 7;
        for (char c : track.id.toCharArray()) seed = seed * 31 + c;
        final Dice rnd = new Dice(seed);

        hits(o.optString("kick"), step, swing, (t, bar, s, how) -> thump(drums, t, kick[0], kick[1], kick[2], kick[3] * (how == 'X' ? 1.15 : 1)));
        hits(o.optString("snare"), step, swing, (t, bar, s, how) -> {
            noiseHit(drums, noise, t, snare[0], HIGH, snare[1], snare[2]);
            thump(drums, t, 220, 160, 0.09, snare[2] * 0.5);
        });
        hits(o.optString("clap"), step, swing, (t, bar, s, how) -> {
            noiseHit(drums, noise, t, 0.02, BAND, 1300, 0.5);
            noiseHit(drums, noise, t + 0.011, 0.02, BAND, 1300, 0.5);
            noiseHit(drums, noise, t + 0.023, 0.2, BAND, 1300, 0.5);
        });
        hits(o.optString("hat"), step, swing, (t, bar, s, how) -> {
            double level = hat[1] * (s % 4 == 0 ? 1 : 0.7);
            noiseHit(drums, noise, t, hat[0], HIGH, 8200, level);
            if (how == 'r') noiseHit(drums, noise, t + step / 2, hat[0], HIGH, 8200, level * 0.8);
        });
        hits(o.optString("open"), step, swing, (t, bar, s, how) -> noiseHit(drums, noise, t, 0.28, HIGH, 7400, hat[1] * 0.9));
        hits(o.optString("shaker"), step, swing, (t, bar, s, how) -> noiseHit(drums, noise, t, 0.05, HIGH, 6000, 0.07 * (s % 2 == 1 ? 0.6 : 1), 0.012));
        hits(o.optString("rim"), step, swing, (t, bar, s, how) -> {
            noiseHit(drums, noise, t, 0.03, BAND, 2400, 0.3);
            thump(drums, t, 820, 780, 0.04, 0.25);
        });
        hits(o.optString("tom"), step, swing, (t, bar, s, how) -> {
            thump(drums, t, 110 - (s % 4) * 8, 60, 0.7, 0.9);
            noiseHit(drums, noise, t, 0.25, LOW, 500, 0.5);
        });
        if (o.optBoolean("vinyl")) {
            // The crackle of a record: quiet hiss with a tick now and then.
            for (int i = 0; i < length; i++) master.add(i, noise[i % noise.length] * 0.012);
            for (int i = 0; i < loopSec * 5; i++) {
                double t = rnd.next() * loopSec;
                noiseHit(master, noise, t, 0.004, HIGH, 3000, 0.04 + rnd.next() * 0.05);
            }
        }

        JSONArray part = o.optJSONArray("bass");
        if (part != null) {
            final String voice = part.getString(0);
            final boolean walk = "walk".equals(part.optString(2));
            hits(part.getString(1), step, swing, (t, bar, s, how) -> {
                // A walking bass steps through the chord; the others stay on its root, with a fifth now and then.
                int moved = walk ? new int[]{0, 2, 4, 5}[s / 4] : s >= 12 && rnd.next() < 0.3 ? 4 : 0;
                int note = noteOf(root, scale, (int) prog[bar % prog.length] + moved, -1);
                while (note > 50) note -= 12;
                while (note < 31) note += 12;
                note(master, t, hz(note), step * 2.4, voice, 1);
            });
        }
        part = o.optJSONArray("chords");
        if (part != null) {
            final String voice = part.getString(0), pattern = part.getString(1);
            final int[] thirds = part.optInt(2) == 7 ? new int[]{0, 2, 4, 6} : new int[]{0, 2, 4};
            final boolean held = !VOICES.getJSONObject(voice).has("decay");
            hits(pattern, step, swing, (t, bar, s, how) -> {
                // A held chord lasts until the next one starts.
                int steps = held ? 1 : 2;
                while (held && s + steps < 16 && pattern.charAt((s + steps) % pattern.length()) == '.') steps++;
                for (int i = 0; i < thirds.length; i++) {
                    int note = noteOf(root, scale, (int) prog[bar % prog.length] + thirds[i], 0);
                    while (note > root + 16) note -= 12; // keep the chords close together
                    note(i % 2 == 1 ? right : left, t + ("guitar".equals(voice) ? i * 0.012 : 0), hz(note), steps * step * 0.95, voice, 0.85);
                }
            });
        }
        part = o.optJSONArray("arp");
        if (part != null) {
            final String voice = part.getString(0);
            final int[] shape = {0, 2, 4, 7, 4, 2}, n = {0};
            hits(part.getString(1), step, swing, (t, bar, s, how) -> {
                int note = noteOf(root, scale, (int) prog[bar % prog.length] + shape[n[0]++ % shape.length], 1);
                note(n[0] % 2 == 1 ? left : right, t, hz(note), step * 1.6, voice, 0.8);
            });
        }
        part = o.optJSONArray("lead");
        if (part != null) lead(part, rnd, band, step, swing, root, scale, prog);

        if (o.optBoolean("pump")) {
            // The instruments duck on every beat, as dance music does.
            for (int i = 0; i < length; i++) {
                double in = i / (double) RATE % beat;
                float gain = (float) Math.min(1, 0.35 + 0.65 * in / (beat * 0.7));
                bandL[i] *= gain;
                bandR[i] *= gain;
            }
        }
        double wet = o.optDouble("wet", 0.22);
        echo(bandL, wet, 2.2, 0, outL);
        echo(bandR, wet, 2.2, 1, outR);
        for (int i = 0; i < length; i++) {
            outL[i] = (outL[i] + bandL[i]) * 0.8f;
            outR[i] = (outR[i] + bandR[i]) * 0.8f;
        }
        squeeze(outL, outR);
        if (o.has("tone")) {
            for (float[] ear : new float[][]{outL, outR}) {
                Filter dull = new Filter(LOW, o.getDouble("tone"), 1);
                for (int i = 0; i < length; i++) ear[i] = (float) dull.next(ear[i]);
            }
        }
        float[] out = new float[loop * 2];
        for (int i = 0; i < length; i++) {
            out[i % loop * 2] += outL[i];
            out[i % loop * 2 + 1] += outR[i];
        }
        return loud(out, 0.85f);
    }

    /** A two-bar tune, written once and repeated over the changing chords with a new ending. */
    private static void lead(JSONArray part, Dice rnd, Bus out, double step, double swing, int root, double[] scale, double[] prog) throws JSONException {
        String voice = part.getString(0);
        double density = part.getDouble(1);
        List<int[]> tune = new ArrayList<>();
        int at = 0;
        for (int s = 0; s < 32; s += 2) {
            if (rnd.next() > density * (s % 8 == 0 ? 1.7 : 1)) continue;
            at = Math.max(-2, Math.min(6, at + new int[]{-2, -1, -1, 0, 1, 1, 2}[(int) (rnd.next() * 7)]));
            int degree = s % 8 == 0 ? new int[]{0, 2, 4}[(int) (rnd.next() * 3)] : at;
            tune.add(new int[]{s, degree, rnd.next() < 0.35 ? 4 : 2});
        }
        for (int bar = 0; bar < BARS; bar += 2) {
            for (int i = 0; i < tune.size(); i++) {
                int[] n = tune.get(i);
                int in = bar + (n[0] >= 16 ? 1 : 0);
                boolean ending = bar == BARS - 2 && i == tune.size() - 1;
                int note = noteOf(root, scale, (int) prog[in % prog.length] + (ending ? 0 : n[1]), part.getInt(2));
                note(out, time(in, n[0] % 16, step, swing), hz(note), n[2] * step * 0.9, voice, 0.9);
            }
        }
    }

    /** As loud as it can be without distorting. */
    private static float[] loud(float[] s, float to) {
        float peak = 0;
        for (float v : s) peak = Math.max(peak, Math.abs(v));
        if (peak > 0) for (int i = 0; i < s.length; i++) s[i] *= to / peak;
        return s;
    }

    // ---------- Sound effects ----------

    public static float[] effect(Effect e) {
        final double sec = e.ms / 1000.0;
        final int n = (int) Math.round(sec * RATE);
        final float[] mono = new float[n], unused = new float[n], noise = noise(3);
        final Bus out = new Bus(mono, unused, 1, 0);
        switch (e.id) {
            case "whoosh": wind(out, noise, sec, 300, 3600, 0.9); break;
            case "swipe": wind(out, noise, sec, 2400, 500, 0.8); break;
            case "riser": {
                wind(out, noise, sec, 200, 7000, 0.7);
                double phase = 0;
                for (int i = 0; i < n; i++) {
                    double s = i / (double) RATE, step = 110 * Math.pow(8, s / sec) / RATE, top = sec * 0.95;
                    out.add(i, wave('w', phase, step) * (s < top ? 0.0001 * Math.pow(1800, s / top) : 0.18 * (sec - s) / (sec - top)));
                    phase = (phase + step) % 1;
                }
                break;
            }
            case "impact":
                thump(out, 0, 120, 30, 1.4, 1);
                noiseHit(out, noise, 0, 0.9, LOW, 900, 0.7);
                break;
            case "pop": thump(out, 0, 900, 300, 0.12, 0.9); break;
            case "ding": bell(out, 0, 1318.5, 1); break;
            case "sparkle": {
                double[] tones = {1568, 1976, 2349, 3136, 2637, 3951};
                for (int i = 0; i < tones.length; i++) bell(out, i * 0.07, tones[i], 0.6);
                break;
            }
            case "click":
                noiseHit(out, noise, 0, 0.02, HIGH, 3000, 0.7);
                thump(out, 0, 1800, 1200, 0.03, 0.5);
                break;
            case "shutter":
                noiseHit(out, noise, 0, 0.03, HIGH, 2500, 0.8);
                noiseHit(out, noise, 0.11, 0.06, BAND, 1800, 0.9);
                break;
            case "glitch": {
                Dice rnd = new Dice(5);
                for (int i = 0; i < 9; i++) {
                    if (rnd.next() < 0.5) noiseHit(out, noise, i * 0.045, 0.03, BAND, 500 + rnd.next() * 5000, 0.7);
                    else note(out, i * 0.045, 200 + rnd.next() * 1800, 0.03, "lead", 3);
                }
                break;
            }
            case "notify":
                bell(out, 0, 1046.5, 0.8);
                bell(out, 0.16, 1568, 0.8);
                break;
            default: // heartbeat
                thump(out, 0, 90, 40, 0.22, 1);
                thump(out, 0.28, 80, 38, 0.25, 0.8);
        }
        loud(mono, 0.8f);
        int fade = Math.min(n, (int) (0.025 * RATE)); // none stops with a click
        for (int i = 0; i < fade; i++) mono[n - 1 - i] *= i / (float) fade;
        float[] stereo = new float[n * 2];
        for (int i = 0; i < n; i++) stereo[i * 2] = stereo[i * 2 + 1] = mono[i];
        return stereo;
    }

    private static void wind(Bus out, float[] noise, double len, double from, double to, double level) {
        noiseHit(out, noise, 0, len * 0.55, BAND, from, level, len * 0.45, 1.2, to, len);
    }

    private static void bell(Bus out, double t, double hz, double level) {
        note(out, t, hz, 0.1, "bell", level * 2.2);
    }

    private Synth() {
    }
}
