package com.novacut.mobile.export;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** Exported frames must land on their timeline time however slowly the phone renders. */
public class FrameClockTest {
    @Test
    public void slowRenderingDoesNotStretchTheVideo() {
        int frames = 144;
        VideoExporter.FrameClock c = new VideoExporter.FrameClock(frames, 4800);
        long last = 0;
        for (int i = 0; i < frames; i++) c.posting(i, i * 105_000L); // about 3x too slow
        for (int i = 0; i < frames; i++) {
            last = c.timelineUs(i * 105_000L + 900);
            assertEquals(i * 4_800_000L / frames, last);
        }
        assertTrue(last < 4_800_000L);
    }

    @Test
    public void droppedFramesKeepLaterFramesInPlace() {
        VideoExporter.FrameClock c = new VideoExporter.FrameClock(5, 500);
        for (int i = 0; i < 5; i++) c.posting(i, i * 33_000L);
        assertEquals(0, c.timelineUs(100));
        assertEquals(100_000, c.timelineUs(33_100));
        assertEquals(400_000, c.timelineUs(132_100)); // frames 2 and 3 were dropped
    }

    @Test
    public void timesAlwaysIncrease() {
        VideoExporter.FrameClock c = new VideoExporter.FrameClock(3, 90);
        for (int i = 0; i < 3; i++) c.posting(i, 1000 + i);
        long prev = -1;
        for (int i = 0; i < 3; i++) {
            long t = c.timelineUs(5); // useless stamps still give a valid file
            assertTrue(t > prev);
            prev = t;
        }
    }
}
