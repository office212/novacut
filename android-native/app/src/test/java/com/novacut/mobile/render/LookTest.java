package com.novacut.mobile.render;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;

import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.GraphicsMode;

/** Colors, movement and transitions come out as in a browser. */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class LookTest {
    /** What Chrome makes of #E68C28 and #3C5AC8 with each look of the web editor. */
    private static final Object[][] CHROME = {
            {"none", 0xE68C28, 0x3C5AC8}, {"vivid", 0xFF8400, 0x1953FF}, {"cinema", 0xF4872E, 0x265BBC}, {"warm", 0xF59524, 0x4961C2},
            {"golden", 0xFFA21D, 0x5167CB}, {"cool", 0x48A2FF, 0x756100}, {"fade", 0xDA9952, 0x5369B8}, {"bw", 0x989898, 0x5C5C5C},
            {"noir", 0x929292, 0x444444}, {"sepia", 0xD1B17F, 0x78706B}, {"neon", 0xCD8F00, 0x3E3DFF}, {"dream", 0xF49413, 0x3D65F2},
            {"vignette", 0xE68C28, 0x3C5AC8}, {"vhs", 0xFF883B, 0x1A58BC}, {"film8mm", 0xDDA35D, 0x626D9C}};

    private static void same(String what, int wanted, int got, int off) {
        for (int shift = 0; shift < 24; shift += 8) {
            int d = Math.abs((wanted >> shift & 255) - (got >> shift & 255));
            assertTrue(what + ": " + Integer.toHexString(got & 0xFFFFFF) + " instead of " + Integer.toHexString(wanted), d <= off);
        }
    }

    private static Clip plain(int color, long startMs) {
        Clip c = new Clip();
        c.type = "color";
        c.src = String.format("#%06X", color);
        c.startMs = startMs;
        c.durationMs = 2000;
        return c;
    }

    private static int[] picture(long timeMs, Clip... clips) {
        Project p = new Project();
        p.outW = p.outH = 1080;
        for (Clip c : clips) p.clips.add(c);
        Bitmap b = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888);
        new TimelineRenderer().drawFrame(new Canvas(b), p, timeMs, 96, 96);
        int[] all = new int[96 * 96];
        b.getPixels(all, 0, 96, 0, 0, 96, 96);
        return all;
    }

    private static final int MIDDLE = 48 * 96 + 48;

    @Test
    public void everyLookHasTheColorsThatABrowserShows() {
        assertEquals("a look of the web editor is not checked here", Look.IDS.size(), CHROME.length);
        for (Object[] look : CHROME) {
            for (int i = 0; i < 2; i++) {
                int color = i == 0 ? 0xE68C28 : 0x3C5AC8;
                Clip c = plain(color, 0);
                c.filter = (String) look[0];
                same(c.filter, (int) look[i + 1], Look.color(color, Look.steps(c, false, 1)), 2);
                // On the picture there can be grain and a darker edge too: look at its middle where there are none.
                if (Look.grain(c) == 0) same(c.filter + " in the picture", (int) look[i + 1], picture(500, c)[MIDDLE], 2);
            }
        }
    }

    @Test
    public void sliderAndLookWorkTogetherAsInABrowser() {
        Clip c = plain(0xE68C28, 0);
        c.brightness = 0.3f;
        c.contrast = 1.3f;
        c.saturation = 1.6f;
        c.warmth = 0.5f;
        c.hue = 30;
        c.filter = "vivid";
        same("all", 0x9DE109, picture(500, c)[MIDDLE], 2);
        same("all", 0x4C64FF, Look.color(0x3C5AC8, Look.steps(c, false, 1)), 4); // seven roundings
    }

    @Test
    public void transitionsShowBothClipsOnTheWay() {
        int red = 0xFF0000, blue = 0x0000FF, left = 48 * 96 + 5, right = 48 * 96 + 90;
        Object[][] half = { // the middle of the picture, its left and its right, half-way
                {"fade", 0x800080, 0x800080, 0x800080}, {"slide", blue, red, blue}, {"push", blue, red, blue}, {"wipe", null, blue, red},
                {"iris", blue, blue, blue}, {"dip", 0, 0, 0}, {"flash", 0xFFFFFF, 0xFFFFFF, 0xFFFFFF}};
        for (Object[] t : half) {
            Clip second = plain(blue, 2000);
            second.transitionIn = (String) t[0];
            second.transitionMs = 600;
            int[] got = picture(2300, plain(red, 0), second);
            int[] at = {MIDDLE, left, right};
            for (int i = 0; i < 3; i++) if (t[i + 1] != null) same(t[0] + " " + i, (int) t[i + 1], got[at[i]], 3);
            same(t[0] + " is over", blue, picture(2700, plain(red, 0), second)[MIDDLE], 0);
        }
    }

    @Test
    public void aClipMovesBetweenItsKeyframes() {
        Clip c = plain(0xFFFFFF, 0);
        c.addKeyframe(0).scale = 0.5f;
        c.addKeyframe(1000).posX = 1;
        c.keyframes.get(1).scale = 0.5f;
        assertEquals("in the middle at first", Color.WHITE, picture(0, c)[MIDDLE]);
        int[] end = picture(1000, c);
        same("then it has left it", 0x05070B, end[48 * 96 + 20], 1);
        assertEquals(Color.WHITE, end[48 * 96 + 90]);
        assertEquals("half-way", 0.5, c.pose(500).posX, 0.001);
        c.keyEase = "smooth";
        assertTrue("slower at the start", c.pose(250).posX < 0.2);
    }
}
