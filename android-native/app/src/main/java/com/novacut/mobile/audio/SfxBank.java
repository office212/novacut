package com.novacut.mobile.audio;

import android.content.Context;

import java.io.File;
import java.util.Random;

/**
 * Built-in sound effects, synthesized in code (no assets).
 * Each effect is written as a WAV into private storage and
 * returned as a File ready to become an AudioClip.
 */
public class SfxBank {

    private static final int RATE = 44100;

    public static class Effect {
        public final String name;
        public final String desc;

        Effect(String name, String desc) {
            this.name = name;
            this.desc = desc;
        }
    }

    public static final Effect[] EFFECTS = {
            new Effect("pop", "Short punchy pop"),
            new Effect("ding", "Bright notification ding"),
            new Effect("whoosh", "Fast whoosh sweep"),
            new Effect("click", "Tiny UI click"),
    };

    /** Generates the named effect and returns its WAV file. */
    public static File make(Context ctx, String name)
            throws Exception {
        float[] s;
        switch (name) {
            case "ding":
                s = ding();
                break;
            case "whoosh":
                s = whoosh();
                break;
            case "click":
                s = click();
                break;
            case "pop":
            default:
                s = pop();
                break;
        }
        File out = new File(ctx.getFilesDir(),
                "sfx_" + name + "_" + System.currentTimeMillis()
                        + ".wav");
        WavWriter.writeStereoWav(out, s, RATE);
        return out;
    }

    /** 0.18s pitch-drop pop with fast decay. */
    private static float[] pop() {
        int n = (int) (RATE * 0.18);
        float[] s = new float[n * 2];
        for (int i = 0; i < n; i++) {
            double t = (double) i / RATE;
            double f = 600 - 2200 * t; // 600 -> ~200Hz
            if (f < 120) f = 120;
            float env = (float) Math.exp(-t * 28);
            float v = (float) (Math.sin(2 * Math.PI * f * t)
                    * env * 0.9);
            s[i * 2] = v;
            s[i * 2 + 1] = v;
        }
        return s;
    }

    /** 0.7s two-tone bell. */
    private static float[] ding() {
        int n = (int) (RATE * 0.7);
        float[] s = new float[n * 2];
        for (int i = 0; i < n; i++) {
            double t = (double) i / RATE;
            float env = (float) Math.exp(-t * 6);
            float v = (float) ((Math.sin(2 * Math.PI * 880 * t)
                    + 0.5 * Math
                    .sin(2 * Math.PI * 1318 * t)) * env
                    * 0.45);
            s[i * 2] = v;
            s[i * 2 + 1] = v;
        }
        return s;
    }

    /** 0.5s noise sweep with swell envelope. */
    private static float[] whoosh() {
        int n = (int) (RATE * 0.5);
        float[] s = new float[n * 2];
        Random r = new Random(1234);
        float lp = 0;
        for (int i = 0; i < n; i++) {
            double t = (double) i / RATE;
            // swell up then down
            float env = (float) (Math.sin(Math.PI * t / 0.5));
            // noise through a sweeping lowpass
            float alpha = (float) (0.05 + 0.5 * t / 0.5);
            float noise = r.nextFloat() * 2 - 1;
            lp += alpha * (noise - lp);
            float v = lp * env * 1.4f;
            if (v > 1) v = 1;
            else if (v < -1) v = -1;
            s[i * 2] = v;
            s[i * 2 + 1] = v;
        }
        return s;
    }

    /** 0.06s tiny click. */
    private static float[] click() {
        int n = (int) (RATE * 0.06);
        float[] s = new float[n * 2];
        Random r = new Random(7);
        for (int i = 0; i < n; i++) {
            double t = (double) i / RATE;
            float env = (float) Math.exp(-t * 120);
            float v = (r.nextFloat() * 2 - 1) * env * 0.7f;
            s[i * 2] = v;
            s[i * 2 + 1] = v;
        }
        return s;
    }
}
