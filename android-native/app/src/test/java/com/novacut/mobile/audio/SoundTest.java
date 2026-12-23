package com.novacut.mobile.audio;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class SoundTest {
    private static final int RATE = SoundFiles.RATE;

    /** How many times a second the left channel swings, measured where it crosses zero. */
    private static double pitch(float[] stereo, int from, int n) {
        int first = -1, last = -1, count = 0;
        for (int i = from + 1; i < from + n; i++) {
            if (stereo[i * 2 - 2] < 0 && stereo[i * 2] >= 0) {
                if (first < 0) first = i;
                else count++;
                last = i;
            }
        }
        return count * (double) RATE / (last - first);
    }

    /** A tone that goes up by 100 Hz every second of the source. */
    private static void steps(long from, int n, float[] out) {
        for (int i = 0; i < n; i++) {
            long at = from + i;
            float v = at < 0 ? 0 : (float) (0.5 * Math.sin(2 * Math.PI * (300 + 100 * (at / RATE)) * at / RATE));
            out[i * 2] = out[i * 2 + 1] = v;
        }
    }

    @Test
    public void fasterAndSlowerSoundKeepsItsPitchAndItsPlace() throws Exception {
        for (double speed : new double[]{0.25, 0.5, 1.5, 2, 4}) {
            TimeStretch s = new TimeStretch(SoundTest::steps, RATE, speed);
            int n = (int) (RATE * 4 / speed);
            float[] out = new float[n * 2], part = new float[2000];
            for (int at = 0; at < n; at += 1000) {
                s.read(at, 1000, part);
                System.arraycopy(part, 0, out, at * 2, Math.min(1000, n - at) * 2);
            }
            // It starts one second in, so its first second of source is the 400 Hz step.
            for (int sec = 0; sec < 4; sec++) {
                int from = (int) ((sec + 0.25) * RATE / speed), count = (int) (0.5 * RATE / speed);
                assertEquals(speed + "x, second " + sec, 400 + 100 * sec, pitch(out, from, count), 4);
            }
            for (int i = 1; i < n; i++) assertTrue("click at " + i, Math.abs(out[i * 2] - out[i * 2 - 2]) < 0.09);
        }
    }

    @Test
    public void playbackCanStartAnywhereInAStretchedSound() throws Exception {
        TimeStretch s = new TimeStretch(SoundTest::steps, 0, 2);
        float[] out = new float[RATE / 4 * 2];
        s.read(RATE + RATE / 8, RATE / 4, out);
        assertEquals(500, pitch(out, 0, RATE / 4), 5);
        s.read(RATE / 8, RATE / 4, out);
        assertEquals(300, pitch(out, 0, RATE / 4), 5);
    }

    @Test
    public void everyRateAndChannelCountBecomesStereoAt44100() {
        for (int rate : new int[]{8000, 22050, 44100, 48000}) {
            for (int channels : new int[]{1, 2}) {
                SoundFiles.Resampler r = new SoundFiles.Resampler();
                short[] first = new short[RATE * 2], second = new short[RATE * 2];
                r.begin(first, 0);
                int at = 0;
                boolean next = false;
                while (true) {
                    if (r.full()) {
                        if (next) break;
                        next = true;
                        r.begin(second, RATE);
                        continue;
                    }
                    float[] in = new float[1024 * channels];
                    for (int i = 0; i < 1024; i++) {
                        for (int ch = 0; ch < channels; ch++) in[i * channels + ch] = tone(at + i, rate);
                    }
                    r.add(in, channels, rate, at * 1_000_000L / rate);
                    at += 1024;
                }
                for (int i = 0; i < RATE; i++) {
                    assertEquals(rate + " Hz at " + i, tone(i, RATE) * 32768, first[i * 2], 900);
                    assertEquals(rate + " Hz at " + i, tone(i + RATE, RATE) * 32768, second[i * 2 + 1], 900);
                }
            }
        }
    }

    private static float tone(long frame, int rate) {
        return (float) (0.5 * Math.sin(2 * Math.PI * 440 * frame / rate));
    }

    @Test
    public void soundThatStartsLateIsSilentUntilThen() {
        SoundFiles.Resampler r = new SoundFiles.Resampler();
        short[] part = new short[2000];
        r.begin(part, 0);
        float[] loud = new float[2000];
        java.util.Arrays.fill(loud, 0.5f);
        r.add(loud, 2, RATE, 10_000); // 441 frames
        assertEquals(0, part[440 * 2]);
        assertEquals(16384, part[441 * 2]);
        assertTrue(r.full());
    }
}
