package com.novacut.mobile.audio;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Project;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;

import java.util.List;

/** The music and the effects that the app makes itself. */
@RunWith(RobolectricTestRunner.class)
public class LibraryTest {
    private static float peak(float[] s, int from, int to) {
        float most = 0;
        for (int i = from; i < to; i++) most = Math.max(most, Math.abs(s[i]));
        return most;
    }

    @Test
    public void aTrackRepeatsWithoutAGapOrAClick() throws Exception {
        for (String id : new String[]{"lofi", "trap", "cinematic"}) {
            Synth.Track t = Synth.track(id);
            float[] s = Synth.music(t);
            assertEquals(id, t.ms() / 1000.0 * Synth.RATE, s.length / 2.0, Synth.RATE / 1000.0);
            assertTrue(id + " is too quiet or too loud: " + peak(s, 0, s.length), peak(s, 0, s.length) > 0.4 && peak(s, 0, s.length) <= 1);
            float largest = 0;
            for (int i = 2; i < s.length; i++) largest = Math.max(largest, Math.abs(s[i] - s[i - 2]));
            assertTrue(id + " clicks where it begins again", Math.abs(s[0] - s[s.length - 2]) <= largest);
            for (int at = 0; at + Synth.RATE * 8 < s.length; at += Synth.RATE * 8) assertTrue(id + " is silent at " + at, peak(s, at, at + Synth.RATE * 8) > 0.05);
        }
    }

    @Test
    public void everyEffectIsHeardAndEndsInSilence() {
        assertEquals(12, Synth.EFFECTS.size());
        for (Synth.Effect e : Synth.EFFECTS) {
            float[] s = Synth.effect(e);
            assertEquals(e.id, Math.round(e.ms / 1000.0 * Synth.RATE), s.length / 2);
            assertEquals(e.id, 0.8, peak(s, 0, s.length), 0.01);
            assertTrue(e.id, Math.abs(s[s.length - 1]) < 0.01);
        }
    }

    @Test
    public void markersGoOnTheBeatOfTheMusic() throws Exception {
        AudioClip a = new AudioClip();
        a.src = BuiltIn.music("house");
        a.startMs = 1000;
        List<Long> beats = Beats.of(a, 8000);
        assertEquals(1000, beats.get(0), 1);
        assertEquals("every second one of 124 beats a minute", 120_000 / 124.0, (beats.get(beats.size() - 1) - beats.get(0)) / (beats.size() - 1.0), 1);
        Project p = new Project();
        assertEquals(beats.size(), Beats.mark(p, beats));
        assertEquals("not twice at one place", 0, Beats.mark(p, beats));
    }
}
