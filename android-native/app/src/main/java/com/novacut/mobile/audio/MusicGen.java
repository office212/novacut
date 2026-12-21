package com.novacut.mobile.audio;

import android.content.Context;

import java.io.File;

/**
 * Procedural background music: royalty-free style loops
 * synthesized in code (no assets, no network). Three moods,
 * each a ~24s stereo WAV ready to become a music AudioClip.
 */
public class MusicGen {

    private static final int RATE = 44100;

    public static class Mood {
        public final String id;
        public final String name;
        public final String desc;

        Mood(String id, String name, String desc) {
            this.id = id;
            this.name = name;
            this.desc = desc;
        }
    }

    public static final Mood[] MOODS = {
            new Mood("calm", "Calm",
                    "Soft piano-like pads"),
            new Mood("upbeat", "Upbeat",
                    "Bright arpeggio, 120 BPM"),
            new Mood("dramatic", "Dramatic",
                    "Deep pulse with dark pads"),
    };

    /** Generates the mood loop and returns its WAV file. */
    public static File make(Context ctx, String moodId)
            throws Exception {
        float[] s;
        switch (moodId) {
            case "upbeat":
                s = upbeat();
                break;
            case "dramatic":
                s = dramatic();
                break;
            case "calm":
            default:
                s = calm();
                break;
        }
        normalize(s, 0.8f);
        File out = new File(ctx.getFilesDir(),
                "music_" + moodId + "_"
                        + System.currentTimeMillis()
                        + ".wav");
        WavWriter.writeStereoWav(out, s, RATE);
        return out;
    }

    // ---------------- primitives ----------------

    private static double freq(int midi) {
        return 440.0 * Math.pow(2, (midi - 69) / 12.0);
    }

    /** Adds a soft pad chord. */
    private static void pad(float[] s, int[] midis,
                            double startSec, double durSec,
                            float vol) {
        int start = (int) (startSec * RATE);
        int n = (int) (durSec * RATE);
        double atk = 1.5, rel = 1.5;
        for (int i = 0; i < n; i++) {
            int idx = start + i;
            if (idx < 0 || idx >= s.length / 2) continue;
            double t = (double) i / RATE;
            float env = 1f;
            if (t < atk) env = (float) (t / atk);
            double remain = durSec - t;
            if (remain < rel) {
                env = Math.min(env,
                        (float) (remain / rel));
            }
            float v = 0;
            for (int m : midis) {
                double f = freq(m);
                v += Math.sin(2 * Math.PI * f * t)
                        + 0.25 * Math.sin(
                                2 * Math.PI * f * 2 * t);
            }
            v *= vol * env / midis.length;
            s[idx * 2] += v;
            s[idx * 2 + 1] += v;
        }
    }

    /** Adds a plucked note (fast attack, exp decay). */
    private static void pluck(float[] s, int midi,
                              double startSec, double durSec,
                              float vol) {
        int start = (int) (startSec * RATE);
        int n = (int) (durSec * RATE);
        double f = freq(midi);
        for (int i = 0; i < n; i++) {
            int idx = start + i;
            if (idx < 0 || idx >= s.length / 2) continue;
            double t = (double) i / RATE;
            float env = (float) Math.exp(-t * 5)
                    * Math.min(1, (float) (t / 0.01));
            float v = (float) (Math.sin(2 * Math.PI * f * t)
                    + 0.3 * Math.sin(
                            2 * Math.PI * f * 2 * t))
                    * env * vol * 0.5f;
            s[idx * 2] += v;
            s[idx * 2 + 1] += v;
        }
    }

    /** Adds a low bass pulse. */
    private static void bass(float[] s, int midi,
                             double startSec, double durSec,
                             float vol) {
        int start = (int) (startSec * RATE);
        int n = (int) (durSec * RATE);
        double f = freq(midi);
        for (int i = 0; i < n; i++) {
            int idx = start + i;
            if (idx < 0 || idx >= s.length / 2) continue;
            double t = (double) i / RATE;
            float env = (float) Math.exp(-t * 6);
            float v = (float) Math.sin(2 * Math.PI * f * t)
                    * env * vol * 0.7f;
            s[idx * 2] += v;
            s[idx * 2 + 1] += v;
        }
    }

    private static void normalize(float[] s, float peak) {
        float max = 0;
        for (float v : s) {
            float a = Math.abs(v);
            if (a > max) max = a;
        }
        if (max < 0.01f) return;
        float k = peak / max;
        for (int i = 0; i < s.length; i++) s[i] *= k;
    }

    // ---------------- moods ----------------

    /** 24s: 4 soft pad chords x 6s + sparkles. */
    private static float[] calm() {
        float[] s = new float[(int) (RATE * 24) * 2];
        int[][] chords = {
                {48, 52, 55, 59}, // Cmaj7
                {45, 48, 52, 55}, // Am7
                {41, 45, 48, 52}, // Fmaj7
                {43, 47, 50, 57}, // Gadd9
        };
        for (int i = 0; i < 4; i++) {
            pad(s, chords[i], i * 6, 7.5, 0.5f);
            // sparse sparkle an octave+ up
            pluck(s, chords[i][2] + 12, i * 6 + 2.5, 2,
                    0.25f);
            pluck(s, chords[i][3] + 12, i * 6 + 4.2, 2,
                    0.2f);
        }
        return s;
    }

    /** 24s: I-V-vi-IV x3 at 120 BPM, arp 8ths + bass. */
    private static float[] upbeat() {
        float[] s = new float[(int) (RATE * 24) * 2];
        int[][] chords = {
                {48, 52, 55}, // C
                {43, 47, 50}, // G
                {45, 48, 52}, // Am
                {41, 45, 48}, // F
        };
        double bar = 2.0; // 120 BPM
        double eighth = 0.25;
        for (int rep = 0; rep < 3; rep++) {
            for (int ci = 0; ci < 4; ci++) {
                double t0 = (rep * 4 + ci) * bar;
                int[] ch = chords[ci];
                pad(s, ch, t0, bar + 0.3, 0.22f);
                // arpeggio 8ths: chord tones + octave
                int[] seq = {ch[0] + 12, ch[1] + 12,
                        ch[2] + 12, ch[1] + 12,
                        ch[0] + 12, ch[1] + 12,
                        ch[2] + 12, ch[2] + 24};
                for (int k = 0; k < 8; k++) {
                    pluck(s, seq[k], t0 + k * eighth,
                            0.35, 0.5f);
                }
                // bass on beats 1 and 3
                bass(s, ch[0] - 12, t0, 0.5, 0.5f);
                bass(s, ch[0] - 12, t0 + 1.0, 0.5, 0.4f);
            }
        }
        return s;
    }

    /** 24s: dark pads x 6s + low 8th pulses. */
    private static float[] dramatic() {
        float[] s = new float[(int) (RATE * 24) * 2];
        int[][] chords = {
                {45, 52, 55, 60}, // Am
                {41, 48, 53, 57}, // F
                {48, 52, 55, 60}, // C
                {43, 47, 50, 59}, // G
        };
        for (int i = 0; i < 4; i++) {
            double t0 = i * 6;
            pad(s, chords[i], t0, 7.5, 0.45f);
            // low pulse 8ths on the root
            for (int k = 0; k < 12; k++) {
                bass(s, chords[i][0] - 12,
                        t0 + k * 0.5, 0.4,
                        k % 2 == 0 ? 0.55f : 0.35f);
            }
        }
        return s;
    }
}
