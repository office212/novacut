package com.novacut.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.os.Looper;
import android.view.MotionEvent;
import android.view.View;

import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.TextLayer;
import com.novacut.mobile.ui.TimelineView;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import java.util.concurrent.TimeUnit;

/** Gestures on the timeline. 400 px wide at 1x, 54 px per second, playhead at x = 200. */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = 36, qualifiers = "w400dp-h800dp-mdpi")
public class TimelineTest implements TimelineView.TimelineListener, TimelineView.TimeSource {
    private static final float VIDEO = 63, MID = 200;
    private final Project p = new Project();
    private final Clip a = clip(3000), b = clip(2000);
    private TimelineView t;
    private long now = 0, t0 = 1000;
    private long natural;
    private String log = "";

    private static Clip clip(long ms) {
        Clip c = new Clip();
        c.type = "scene";
        c.src = "scene:neon";
        c.durationMs = ms;
        return c;
    }

    @Before
    public void setUp() {
        p.appendClip(a);
        p.appendClip(b);
        t = new TimelineView(Robolectric.buildActivity(Activity.class).setup().get());
        ((Activity) t.getContext()).setContentView(t);
        t.measure(View.MeasureSpec.makeMeasureSpec(400, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(214, View.MeasureSpec.EXACTLY));
        t.layout(0, 0, 400, 214);
        t.setListener(this);
        t.setTimeSource(this);
        t.setProject(p);
    }

    private void touch(int action, float x, float y) {
        t0 += 40;
        t.dispatchTouchEvent(MotionEvent.obtain(1000, t0, action, x, y, 0));
    }

    private void tap(float x, float y) {
        touch(MotionEvent.ACTION_DOWN, x, y);
        touch(MotionEvent.ACTION_UP, x, y);
    }

    private void slide(float x0, float x1, float y) {
        touch(MotionEvent.ACTION_DOWN, x0, y);
        for (int i = 1; i <= 5; i++) touch(MotionEvent.ACTION_MOVE, x0 + (x1 - x0) * i / 5, y);
        for (int i = 0; i < 4; i++) touch(MotionEvent.ACTION_MOVE, x1, y);
        touch(MotionEvent.ACTION_UP, x1, y);
    }

    @Test
    public void draggingMovesTimeAndNeverLeavesTheProject() {
        slide(300, 246, VIDEO); // one second to the left
        assertEquals(1000, now, 20);
        slide(100, 390, VIDEO);
        assertEquals(0, now);
        assertTrue(log.startsWith("scrub"));
    }

    @Test
    public void tapSelectsAndEmptySpaceDeselects() {
        tap(MID + 40, VIDEO);
        assertEquals("clip0 ", log);
        log = "";
        tap(20, VIDEO);
        assertEquals("empty ", log);
    }

    @Test
    public void handleTrimsTheSelectedClip() {
        t.setSelectedClipId(a.id);
        float end = MID + 3 * 54 + 6;
        slide(end, end - 54, VIDEO);
        assertEquals(2000, a.durationMs, 60);
        assertTrue(log, log.contains("dragStart") && log.endsWith("dragEnd "));
    }

    @Test
    public void trimmingAFastVideoKeepsThePicturesInPlace() {
        a.type = "video";
        a.speed = 2;
        a.srcStartMs = 1000;
        natural = 8000; // half a second is left after the clip, at this speed
        t.setSelectedClipId(a.id);
        float start = MID - 6, end = MID + 3 * 54 + 6;
        slide(end, end + 108, VIDEO);
        assertEquals(3500, a.durationMs);
        slide(start, start + 54, VIDEO); // a second of the clip is two of the video
        assertEquals(2500, a.durationMs, 60);
        assertEquals(1000 + 2 * (3500 - a.durationMs), a.srcStartMs, 2);
    }

    @Test
    public void trimmingAReversedVideoCutsTheOtherSideOfTheFile() {
        a.type = "video";
        a.reversed = true;
        a.srcStartMs = 500;
        natural = 3600;
        t.setSelectedClipId(a.id);
        float start = MID - 6, end = MID + 3 * 54 + 6;
        slide(end, end - 54, VIDEO);
        assertEquals(2000, a.durationMs, 60);
        assertEquals(500 + 3000 - a.durationMs, a.srcStartMs, 2);
        long from = a.srcStartMs;
        slide(start, start - 54, VIDEO); // only 100 ms of the file are left there
        assertEquals(from, a.srcStartMs);
        assertEquals(3600, a.srcStartMs + a.durationMs, 2);
    }

    @Test
    public void aPhotoCanBeMadeLongerFromItsStart() {
        now = 1000;
        t.setSelectedClipId(a.id);
        float start = MID - 54 - 6;
        slide(start, start - 54, VIDEO);
        assertEquals(4000, a.durationMs, 60);
    }

    @Test
    public void holdAndDragReordersClips() {
        touch(MotionEvent.ACTION_DOWN, MID + 40, VIDEO);
        Shadows.shadowOf(Looper.getMainLooper()).idleFor(700, TimeUnit.MILLISECONDS);
        touch(MotionEvent.ACTION_MOVE, MID + 60, VIDEO);
        touch(MotionEvent.ACTION_MOVE, 395, VIDEO);
        touch(MotionEvent.ACTION_UP, 395, VIDEO);
        assertTrue(log, log.contains("reorder0@36"));
    }

    @Test
    public void holdAndDragMovesText() {
        TextLayer x = new TextLayer();
        x.text = "Hi";
        x.durationMs = 2000;
        p.textLayers.add(x);
        float y = 118;
        touch(MotionEvent.ACTION_DOWN, MID + 40, y);
        Shadows.shadowOf(Looper.getMainLooper()).idleFor(700, TimeUnit.MILLISECONDS);
        touch(MotionEvent.ACTION_MOVE, MID + 40 + 27, y);
        touch(MotionEvent.ACTION_UP, MID + 40 + 27, y);
        assertEquals(500, x.startMs, 20);
    }

    @Test
    public void buttonOnTheCutOpensTransitions() {
        now = 2000;
        tap(MID + 54, VIDEO);
        assertEquals("transition1 ", log);
    }

    @Test
    public void invitationsAddMediaTextAndMusic() {
        tap(MID + 40, 118);
        tap(MID + 40, 156);
        tap(380, VIDEO);
        assertEquals("addText addAudio addMedia ", log);
    }

    // ---- what the editor would do
    private int index(Object o) {
        return p.clips.indexOf(o);
    }

    @Override
    public long getTimeMs() {
        return now;
    }

    @Override
    public boolean isPlaying() {
        return false;
    }

    @Override
    public void onSeek(long ms) {
        now = ms;
    }

    @Override
    public void onClipTap(Clip c) {
        log += "clip" + index(c) + " ";
    }

    @Override
    public void onAudioTap(AudioClip c) {
        log += "audio ";
    }

    @Override
    public void onTextTap(TextLayer x) {
        log += "text ";
    }

    @Override
    public void onBlockDragStart(Object o) {
        log += "dragStart ";
    }

    @Override
    public void onBlockDrag(Object o, int edge, long start, long dur, long off) {
        if (o instanceof TextLayer) ((TextLayer) o).startMs = start;
        else {
            ((Clip) o).durationMs = dur;
            ((Clip) o).srcStartMs = off;
        }
    }

    @Override
    public void onBlockDragEnd() {
        log += "dragEnd ";
    }

    @Override
    public void onVideoReorder(Clip c, long at) {
        log += "reorder" + index(c) + "@" + at + " ";
    }

    @Override
    public long probeNaturalMs(Object o) {
        return natural;
    }

    @Override
    public void onEmptyTap() {
        log += "empty ";
    }

    @Override
    public void onScrubStart() {
        log += "scrub ";
    }

    @Override
    public void onAddMedia() {
        log += "addMedia ";
    }

    @Override
    public void onAddAudio() {
        log += "addAudio ";
    }

    @Override
    public void onAddText() {
        log += "addText ";
    }

    @Override
    public void onTransitionTap(Clip c) {
        log += "transition" + index(c) + " ";
    }
}
