package com.novacut.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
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

/** Gestures on the timeline. 400 px wide at 1x, 64 px per second, and time begins at x = 76. */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = 36, qualifiers = "w400dp-h800dp-mdpi")
public class TimelineTest implements TimelineView.TimelineListener, TimelineView.TimeSource {
    private static final float RULER = 13, VIDEO = 59, TEXT = 109, ZERO = 76, SECOND = 64;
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
                View.MeasureSpec.makeMeasureSpec(208, View.MeasureSpec.EXACTLY));
        t.layout(0, 0, 400, 208);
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
    public void theRulerMovesTimeAndNeverLeavesTheProject() {
        slide(ZERO + SECOND, ZERO + 2 * SECOND, RULER);
        assertEquals(2000, now, 20);
        slide(ZERO + SECOND, 10, RULER);
        assertEquals(0, now);
        for (int i = 0; i < 6; i++) slide(ZERO + SECOND, 399, RULER);
        assertTrue("at " + now, now <= 5000);
        assertTrue(log.startsWith("scrub"));
    }

    @Test
    public void draggingTheTracksShowsWhatComesLater() {
        slide(ZERO + 3 * SECOND, ZERO + SECOND, VIDEO); // two seconds to the left
        assertEquals("time stays where it is", 0, now);
        assertEquals("", log);
        tap(ZERO + SECOND / 2, RULER);
        assertEquals(2500, now, 40);
    }

    @Test
    public void tapSelectsAndEmptySpaceMovesTime() {
        tap(ZERO + 40, VIDEO);
        assertEquals("clip0 ", log);
        log = "";
        tap(ZERO + SECOND, TEXT);
        assertEquals("scrub ", log);
        assertEquals(1000, now, 20);
    }

    @Test
    public void theNameOfATrackHidesAndShowsIt() {
        tap(30, TEXT);
        assertEquals("tracks ", log);
        assertTrue(t.isHidden(TimelineView.TEXT));
        assertFalse(t.isHidden(TimelineView.VIDEO));
        tap(30, TEXT);
        assertFalse(t.isHidden(TimelineView.TEXT));
    }

    @Test
    public void handleTrimsTheSelectedClip() {
        t.setSelectedClipId(a.id);
        float end = ZERO + 3 * SECOND + 2;
        slide(end, end - SECOND, VIDEO);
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
        float start = ZERO + 2, end = ZERO + 3 * SECOND + 2;
        slide(end, end + 2 * SECOND, VIDEO);
        assertEquals(3500, a.durationMs);
        slide(start, start + SECOND, VIDEO); // a second of the clip is two of the video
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
        float start = ZERO + 2, end = ZERO + 3 * SECOND + 2;
        slide(end, end - SECOND, VIDEO);
        assertEquals(2000, a.durationMs, 60);
        assertEquals(500 + 3000 - a.durationMs, a.srcStartMs, 2);
        long from = a.srcStartMs;
        slide(start, start - SECOND, VIDEO); // only 100 ms of the file are left there
        assertEquals(from, a.srcStartMs);
        assertEquals(3600, a.srcStartMs + a.durationMs, 2);
    }

    @Test
    public void aPhotoCanBeMadeLongerFromItsStart() {
        t.setSelectedClipId(a.id);
        float start = ZERO + 2;
        slide(start, start - SECOND, VIDEO);
        assertEquals(4000, a.durationMs, 60);
    }

    @Test
    public void holdAndDragReordersClips() {
        touch(MotionEvent.ACTION_DOWN, ZERO + 40, VIDEO);
        Shadows.shadowOf(Looper.getMainLooper()).idleFor(700, TimeUnit.MILLISECONDS);
        touch(MotionEvent.ACTION_MOVE, ZERO + 60, VIDEO);
        touch(MotionEvent.ACTION_MOVE, 395, VIDEO);
        touch(MotionEvent.ACTION_UP, 395, VIDEO);
        assertTrue(log, log.contains("reorder0@49"));
    }

    @Test
    public void holdAndDragMovesText() {
        TextLayer x = new TextLayer();
        x.text = "Hi";
        x.durationMs = 2000;
        p.textLayers.add(x);
        touch(MotionEvent.ACTION_DOWN, ZERO + 40, TEXT);
        Shadows.shadowOf(Looper.getMainLooper()).idleFor(700, TimeUnit.MILLISECONDS);
        touch(MotionEvent.ACTION_MOVE, ZERO + 40 + SECOND / 2, TEXT);
        touch(MotionEvent.ACTION_UP, ZERO + 40 + SECOND / 2, TEXT);
        assertEquals(500, x.startMs, 20);
    }

    @Test
    public void theMarkOnACutOpensItsTransition() {
        b.transitionIn = "fade";
        b.transitionMs = 500;
        tap(ZERO + 3 * SECOND, VIDEO);
        assertEquals("transition1 ", log);
    }

    @Test
    public void aProjectWithoutClipsInvitesToAddSome() {
        p.clips.clear();
        tap(ZERO + 40, VIDEO);
        assertEquals("addMedia ", log);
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
    public void onScrubStart() {
        log += "scrub ";
    }

    @Override
    public void onAddMedia() {
        log += "addMedia ";
    }

    @Override
    public void onTracksChanged() {
        log += "tracks ";
    }

    @Override
    public void onTransitionTap(Clip c) {
        log += "transition" + index(c) + " ";
    }
}
