package com.novacut.mobile.audio;

import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Project;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Finds where music hits, so that cuts can land on it. The same as in app/js/audio.js. */
public final class Beats {
    private static final int HOP = Math.round(SoundFiles.RATE * 0.0116f); // about 86 steps a second
    private static final int MOST_MARKERS = 600;

    private Beats() {
    }

    /** The moments (ms) of a sound where it suddenly gets louder, at most a few a second. Reads all of it. */
    static List<Long> of(String src) throws IOException {
        float[] energy = new float[1024], part = new float[HOP * 2];
        int steps = 0;
        for (long at = 0; SoundFiles.prepare(src, at) && at + HOP <= SoundFiles.length(src); at += HOP) {
            SoundFiles.read(src, at, HOP, part);
            double sum = 0;
            for (int i = 0; i < HOP; i += 2) sum += part[i * 2] * part[i * 2];
            if (steps == energy.length) energy = java.util.Arrays.copyOf(energy, steps * 2);
            energy[steps++] = (float) Math.sqrt(sum / (HOP / 2f));
        }
        return of(energy, steps);
    }

    private static List<Long> of(float[] energy, int steps) {
        // How much louder each step is than the one before it.
        float[] rise = new float[steps + 1];
        for (int i = 1; i < steps; i++) rise[i] = Math.max(0, energy[i] - energy[i - 1]);
        final int around = 43; // half a second each way
        final int gap = Math.round(0.26f * SoundFiles.RATE / HOP);
        List<Long> beats = new ArrayList<>();
        int last = -gap;
        double window = 0;
        for (int i = 0; i < Math.min(steps, around); i++) window += rise[i];
        for (int i = 0; i < steps; i++) {
            if (i + around < steps) window += rise[i + around];
            if (i - around - 1 >= 0) window -= rise[i - around - 1];
            int count = Math.min(steps - 1, i + around) - Math.max(0, i - around) + 1;
            boolean peak = i > 0 && rise[i] > window / count * 2.2 + 0.004 && rise[i] >= rise[i - 1] && rise[i] >= rise[i + 1];
            if (!peak || i - last < gap) continue;
            beats.add(Math.round(i * (double) HOP / SoundFiles.RATE * 1000));
            last = i;
        }
        return beats;
    }

    /** The beats of a sound on the timeline, as moments of the project. Not for the UI thread. */
    public static List<Long> of(AudioClip a, long durationMs) throws IOException {
        long end = a.startMs + durationMs;
        List<Long> out = new ArrayList<>();
        Synth.Track track = BuiltIn.trackOf(a.src);
        if (track != null) {
            // Built-in music has a beat that is known: every second one counts.
            for (double ms = a.startMs; ms < end - 1; ms += track.beatMs() * 2) out.add(Math.round(ms));
        } else if (BuiltIn.is(a.src)) {
            out.add(a.startMs);
        } else {
            for (long ms : of(a.src)) {
                long at = ms - a.srcOffsetMs + a.startMs;
                if (at >= a.startMs && at < end) out.add(at);
            }
        }
        return out;
    }

    /** The usual time between two beats, or 0 if there is no clear one. */
    public static double interval(List<Long> beats) {
        if (beats == null || beats.size() < 6) return 0;
        List<Long> gaps = new ArrayList<>();
        for (int i = 1; i < beats.size(); i++) gaps.add(beats.get(i) - beats.get(i - 1));
        Collections.sort(gaps);
        long mid = gaps.get(gaps.size() / 2);
        return mid >= 250 && mid <= 1500 ? mid : 0;
    }

    /** Adds markers on these moments. Returns how many are new. */
    public static int mark(Project p, List<Long> beats) {
        int added = 0;
        for (long ms : beats) {
            boolean there = false;
            for (long m : p.markers) there |= Math.abs(m - ms) < 60;
            if (there) continue;
            p.markers.add(ms);
            added++;
        }
        Collections.sort(p.markers);
        while (p.markers.size() > MOST_MARKERS) p.markers.remove(p.markers.size() - 1);
        return added;
    }
}
