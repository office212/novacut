package com.novacut.mobile.render;

import static org.junit.Assert.assertEquals;

import com.novacut.mobile.models.Clip;

import org.junit.Test;

public class MediaTimeTest {
    private static Clip clip(long from, long ms, double speed) {
        Clip c = new Clip();
        c.type = "video";
        c.srcStartMs = from;
        c.durationMs = ms;
        c.speed = speed;
        return c;
    }

    @Test
    public void aClipGoesOnWhileTheNextOneComesIn() {
        Clip c = clip(1000, 2000, 2);
        assertEquals(1000, TimelineRenderer.mediaTime(c, 0, 10000));
        assertEquals(4998, TimelineRenderer.mediaTime(c, 1999, 10000));
        assertEquals(5000, TimelineRenderer.mediaTime(c, 2000, 10000), 2);
        assertEquals(6000, TimelineRenderer.mediaTime(c, 2500, 10000), 2);
        // The file is over: its last picture stays.
        assertEquals(5499, TimelineRenderer.mediaTime(c, 2500, 5500));
    }

    @Test
    public void backwardsItGoesOnTowardsTheStart() {
        Clip c = clip(300, 1000, 1);
        c.reversed = true;
        assertEquals(1300, TimelineRenderer.mediaTime(c, 0, 5000));
        assertEquals(300, TimelineRenderer.mediaTime(c, 1000, 5000));
        assertEquals(100, TimelineRenderer.mediaTime(c, 1200, 5000));
        assertEquals(0, TimelineRenderer.mediaTime(c, 1600, 5000));
    }

    @Test
    public void speedKeepsTheSamePartOfTheVideo() {
        Clip c = clip(500, 4000, 1);
        c.changeSpeed(2);
        assertEquals(2000, c.durationMs);
        c.changeSpeed(0.5);
        assertEquals(8000, c.durationMs);
        assertEquals(500, c.srcStartMs);
    }
}
