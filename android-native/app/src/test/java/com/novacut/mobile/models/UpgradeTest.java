package com.novacut.mobile.models;

import static org.junit.Assert.assertEquals;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;

import com.novacut.mobile.render.TimelineRenderer;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.GraphicsMode;

import java.io.File;
import java.io.FileOutputStream;

/** Projects made before format 2 keep looking as they did. */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class UpgradeTest {
    private File photo;

    /** A wide picture: its left half is red, its right half blue, with a green line on top. */
    @Before
    public void aPhoto() throws Exception {
        Bitmap b = Bitmap.createBitmap(320, 180, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.drawColor(Color.RED);
        Paint p = new Paint();
        p.setColor(Color.BLUE);
        c.drawRect(160, 0, 320, 180, p);
        p.setColor(Color.GREEN);
        c.drawRect(0, 0, 320, 20, p);
        photo = new File(RuntimeEnvironment.getApplication().getFilesDir(), "photo.png");
        try (FileOutputStream out = new FileOutputStream(photo)) {
            b.compress(Bitmap.CompressFormat.PNG, 100, out);
        }
    }

    private Project old(String canvasMode, String clip) throws Exception {
        JSONArray clips = new JSONArray().put(new JSONObject("{type: 'color', src: '#101010', durationMs: 2000}"));
        JSONObject c = new JSONObject(clip).put("type", "image").put("src", photo.getPath()).put("durationMs", 2000);
        if (c.has("pip") || c.has("splitMode")) clips.put(c);
        else clips = new JSONArray().put(c);
        return Project.fromJson(new JSONObject().put("outW", 1080).put("outH", 1920).put("canvasMode", canvasMode).put("clips", clips));
    }

    /** The colors at some places of the picture, each as x and y in percent. */
    private static String colors(Project p, int... places) {
        Bitmap b = Bitmap.createBitmap(270, 480, Bitmap.Config.ARGB_8888);
        TimelineRenderer r = new TimelineRenderer();
        r.setExportMode(true);
        final Bitmap[] done = new Bitmap[1];
        Thread t = new Thread(() -> { // files are not read on the main thread
            r.drawFrame(new Canvas(b), p, 500, 270, 480);
            done[0] = b;
        });
        new Canvas(Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888)).drawColor(Color.BLACK); // loads the native code
        t.start();
        try {
            t.join();
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < places.length; i += 2) {
            int c = done[0].getPixel(places[i] * 269 / 100, places[i + 1] * 479 / 100);
            out.append(Color.red(c) > 180 ? 'r' : Color.blue(c) > 180 ? 'b' : Color.green(c) > 180 ? 'g' : '-');
        }
        return out.toString();
    }

    @Test
    public void aTurnedClipFillsTheFrameAsBefore() throws Exception {
        for (String mode : new String[]{"fit", "fill", "blur"}) {
            Project p = old(mode, "{rotation: 90}");
            assertEquals("fit", p.clips.get(0).fit);
            // Turned to the right, its left is on top and its upper edge on the right.
            assertEquals(mode, "rrbbg", colors(p, 5, 3, 50, 40, 50, 60, 5, 97, 97, 50));
        }
        // It was moved along its own sides: to its right, which is down now.
        assertEquals("-rrb", colors(old("fit", "{rotation: 90, posX: 0.5}"), 50, 10, 50, 40, 50, 55, 50, 80));
    }

    @Test
    public void aClipThatWasNotTurnedIsPlacedAsBefore() throws Exception {
        Project p = old("fill", "{scale: 1.5, posX: 0.2, flipH: true}");
        assertEquals("fill", p.clips.get(0).fit);
        assertEquals(1.5, p.clips.get(0).scale, 0.001);
        assertEquals("mirrored after it was moved", -0.2, p.clips.get(0).posX, 0.001);
    }

    @Test
    public void aSmallWindowKeepsItsShapeAndPlace() throws Exception {
        // 36% wide, as high as its picture, 4% of the width from the edges: from 60% to 96% across and 86.4% to 97.7% down.
        Project p = old("fit", "{pip: true, pipCorner: 0, rotation: 90}");
        assertEquals("rb--", colors(p, 65, 94, 92, 94, 57, 94, 78, 83));
        assertEquals("--", colors(p, 98, 94, 78, 99));
        assertEquals("on the left on top, half the size", "rb--", colors(old("fit", "{pip: true, pipCorner: 3, scale: 0.5}"), 7, 6, 19, 6, 25, 6, 13, 10));
    }

    @Test
    public void halfAScreenShowsTheMiddleOfItsPicture() throws Exception {
        assertEquals("rb--", colors(old("fit", "{splitMode: 'left', scale: 2}"), 15, 50, 35, 50, 60, 50, 90, 50));
        assertEquals("rb--", colors(old("fit", "{splitMode: 'bottom'}"), 30, 75, 70, 75, 30, 25, 70, 25));
    }
}
