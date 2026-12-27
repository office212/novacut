package com.novacut.mobile.ui;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.SystemClock;
import android.util.AttributeSet;
import android.view.View;

import com.novacut.mobile.audio.PreviewAudio;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.ShapeLayer;
import com.novacut.mobile.models.TextLayer;
import com.novacut.mobile.render.TimelineRenderer;

import java.util.ArrayList;
import java.util.List;

/**
 * The picture at the playhead, with what helps to place things: a frame around the selected text or
 * shape, a grid, guides through the middle, and a curtain that compares the picture with its original.
 */
public class PreviewView extends View
        implements TimelineView.TimeSource {

    private Project project;
    private TimelineRenderer renderer;

    private boolean playing = false;
    private boolean once;
    private boolean loopPlayback = true; // as in the web editor
    private long timeMs = 0;
    private volatile long playStartMs = 0;
    private volatile long playStartUptime = 0;

    private String selectedTextId;
    private String selectedShapeId;
    private boolean showSafeGrid = false;
    private boolean abCompareMode = false;
    private float abSplitRatio = 0.5f;
    private boolean snapGuideX = false;
    private boolean snapGuideY = false;

    private PreviewAudio previewAudio;
    private boolean audioDirty = true;
    /** Decodes the pictures around the playhead, and those of the clip that comes next. */
    private Worker nowWorker, nextWorker;
    private long preparedAt, tickedAt;
    private int retries;
    /** Pictures decoded ahead of the playhead, and how far apart. */
    private static final int AHEAD = 5;
    private static final long STEP_MS = 33;
    /** A clip is opened this long before it starts: opening a video takes a moment. */
    private static final long NEXT_CLIP_MS = 1500;

    private final Paint gridPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint safeBoxPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint snapPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint gizmoPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint handleFillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint handleStrokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint curtainPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF videoRect = new RectF();
    private final android.graphics.Path roundClip = new android.graphics.Path();
    private final RectF tempRect = new RectF();

    /** How loud the sound is right now, of the left (0) or right (1) channel. */
    float level(int channel) {
        return playing && previewAudio != null ? previewAudio.level(channel) : 0;
    }

    private Runnable onEnded;

    /** Called when playback reaches the end and stops by itself. */
    public void setOnEnded(Runnable r) {
        onEnded = r;
    }

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            if (!playing) return;
            long now = SystemClock.uptimeMillis();
            if (now - tickedAt < 10) { // fast screens: more often than this can't be seen
                postOnAnimation(this);
                return;
            }
            tickedAt = now;
            if (audioDirty) ensureAudio();
            followSound();
            if (now - preparedAt >= STEP_MS - 5) prefetchVideo();
            invalidate();
            long dur = project != null ? project.videoDurationMs() : 0;
            if (dur > 0 && getTimeMs() >= dur) {
                if (loopPlayback && !once) {
                    timeMs = 0;
                    playStartMs = 0;
                    playStartUptime = SystemClock.uptimeMillis();
                    if (previewAudio != null) previewAudio.play(PreviewView.this::clockMs);
                    postOnAnimation(this);
                    return;
                }
                pause();
                timeMs = dur;
                invalidate();
                if (onEnded != null) onEnded.run();
                return;
            }
            postOnAnimation(this);
        }

        /**
         * Sound reaches the ear later than it is played, with wireless headphones a lot later.
         * Moves the picture gently until it shows what is heard.
         */
        private void followSound() {
            long heard = previewAudio == null ? -1 : previewAudio.heardMs();
            if (heard < 0) return;
            long off = heard - clockMs();
            if (Math.abs(off) > 5 && Math.abs(off) < 2000) playStartMs += Math.max(-8, Math.min(8, off / 4));
        }
    };

    /** Where the playhead is, for the sound's own thread. */
    private long clockMs() {
        return playStartMs + (SystemClock.uptimeMillis() - playStartUptime);
    }

    public PreviewView(Context context) {
        super(context);
        initPaints();
    }

    public PreviewView(Context context, AttributeSet attrs) {
        super(context, attrs);
        initPaints();
    }

    private void initPaints() {
        float d = getResources().getDisplayMetrics().density;

        gridPaint.setStyle(Paint.Style.STROKE);
        gridPaint.setStrokeWidth(d);
        gridPaint.setColor(0x52FFFFFF);

        safeBoxPaint.setStyle(Paint.Style.STROKE);
        safeBoxPaint.setStrokeWidth(d);
        safeBoxPaint.setColor(0xBFFF7A1A);
        safeBoxPaint.setPathEffect(new DashPathEffect(new float[]{4 * d, 4 * d}, 0));

        snapPaint.setStyle(Paint.Style.STROKE);
        snapPaint.setStrokeWidth(1.5f * d);
        snapPaint.setColor(0xFF06B6D4);
        snapPaint.setPathEffect(new DashPathEffect(new float[]{4 * d, 4 * d}, 0));

        gizmoPaint.setStyle(Paint.Style.STROKE);
        gizmoPaint.setStrokeWidth(2 * d);
        gizmoPaint.setColor(Tokens.ACCENT);
        gizmoPaint.setPathEffect(new DashPathEffect(new float[]{5 * d, 4 * d}, 0));

        handleFillPaint.setColor(0xFFFFFFFF);
        handleStrokePaint.setStyle(Paint.Style.STROKE);
        handleStrokePaint.setStrokeWidth(2 * d);
        handleStrokePaint.setColor(Tokens.ACCENT);
    }

    /** Takes over what the user set in a preview that this one replaces. */
    void like(PreviewView old) {
        showSafeGrid = old.showSafeGrid;
        abCompareMode = old.abCompareMode;
        abSplitRatio = old.abSplitRatio;
        loopPlayback = old.loopPlayback;
    }

    public void setSelectedOverlay(String textId, String shapeId) {
        this.selectedTextId = textId;
        this.selectedShapeId = shapeId;
        invalidate();
    }

    public void setSnapGuides(boolean snapX, boolean snapY) {
        if (this.snapGuideX != snapX || this.snapGuideY != snapY) {
            this.snapGuideX = snapX;
            this.snapGuideY = snapY;
            invalidate();
        }
    }

    public boolean isShowSafeGrid() {
        return showSafeGrid;
    }

    public void setShowSafeGrid(boolean show) {
        this.showSafeGrid = show;
        invalidate();
    }

    public boolean toggleSafeGrid() {
        this.showSafeGrid = !this.showSafeGrid;
        invalidate();
        return this.showSafeGrid;
    }

    public boolean isAbCompareMode() {
        return abCompareMode;
    }

    public void setAbCompareMode(boolean enabled) {
        this.abCompareMode = enabled;
        invalidate();
    }

    public boolean toggleAbCompareMode() {
        this.abCompareMode = !this.abCompareMode;
        invalidate();
        return this.abCompareMode;
    }

    public float getAbSplitRatio() {
        return abSplitRatio;
    }

    public void setAbSplitRatio(float ratio) {
        this.abSplitRatio = Math.max(0.08f, Math.min(0.92f, ratio));
        invalidate();
    }

    /** While something is recorded, playback ends with the project even if it is looped. */
    void playOnce(boolean on) {
        once = on;
    }

    public boolean isLoopPlayback() {
        return loopPlayback;
    }

    public boolean toggleLoopPlayback() {
        this.loopPlayback = !this.loopPlayback;
        return this.loopPlayback;
    }

    /** Swap the project without resetting playback position. */
    public void updateProject(Project p) {
        if (project != p) {
            project = p;
            lastAudioSignature = audioSignature(p);
            markAudioDirty();
            ensureAudio();
            prefetchVideo();
            invalidate();
            return;
        }
        // Same project object, but edits (new music, mute, split, delete...) may have
        // changed what should be heard: re-render the preview mix when they did.
        String sig = audioSignature(p);
        if (!sig.equals(lastAudioSignature)) {
            lastAudioSignature = sig;
            markAudioDirty();
            ensureAudio();
        }
        retries = 0;
    }

    private String lastAudioSignature = "";

    /** Everything that affects the preview audio mix, as a compact string. */
    private static String audioSignature(Project p) {
        if (p == null) return "";
        StringBuilder sb = new StringBuilder(256);
        if (p.audioTracks != null) {
            for (com.novacut.mobile.models.AudioClip a : p.audioTracks) {
                if (a == null) continue;
                sb.append(a.id).append(':').append(a.src).append(':').append(a.startMs).append(':')
                        .append(a.durationMs).append(':').append(a.srcOffsetMs).append(':').append(a.volume)
                        .append(':').append(a.muted).append(':').append(a.solo).append(':')
                        .append(a.fadeInMs).append(':').append(a.fadeOutMs).append(':').append(a.duck).append('|');
            }
        }
        sb.append('#');
        if (p.clips != null) {
            for (com.novacut.mobile.models.Clip c : p.clips) {
                if (c == null) continue;
                sb.append(c.id).append(':').append(c.src).append(':').append(c.startMs).append(':')
                        .append(c.durationMs).append(':').append(c.srcStartMs).append(':').append(c.speed)
                        .append(':').append(c.volume).append(':').append(c.muted).append(':')
                        .append(c.reversed).append(':').append(c.freezeFrame).append('|');
            }
        }
        return sb.toString();
    }

    public void setProject(Project p) {
        project = p;
        timeMs = p == null ? 0 : Math.min(1200, p.videoDurationMs()); // past the first title's entrance, as on the web
        playing = false;
        removeCallbacks(ticker);
        if (previewAudio != null) {
            previewAudio.release();
            previewAudio = null;
        }
        audioDirty = true;
        invalidate();
        ensureAudio();
        prefetchVideo();
    }

    /** The sound changed. It is heard right away while playing, or else on the next play. */
    public void markAudioDirty() {
        audioDirty = true;
    }

    private void ensureAudio() {
        if (project == null) return;
        if (previewAudio == null) {
            previewAudio = new PreviewAudio();
            audioDirty = true;
        }
        if (!audioDirty) return;
        audioDirty = false;
        previewAudio.setProject(project);
        if (!playing) previewAudio.prepare(timeMs);
        else if (!previewAudio.isPlaying()) previewAudio.play(this::clockMs);
    }

    public void setRenderer(TimelineRenderer r) {
        renderer = r;
        invalidate();
    }

    public void play() {
        if (project == null) return;
        long dur = project.videoDurationMs();
        if (dur <= 0) return;
        if (timeMs >= dur) timeMs = 0;
        playStartMs = timeMs;
        playStartUptime = SystemClock.uptimeMillis();
        ensureAudio();
        playing = true;
        if (previewAudio != null) previewAudio.play(this::clockMs);
        tickedAt = 0;
        removeCallbacks(ticker);
        post(ticker);
        invalidate();
    }

    public void pause() {
        playing = false;
        removeCallbacks(ticker);
        timeMs = getTimeMs();
        if (previewAudio != null) {
            previewAudio.pause();
        }
        invalidate();
    }

    public boolean isPlaying() {
        return playing;
    }

    public void seekTo(long ms) {
        pause();
        long dur = project != null ? project.videoDurationMs() : 0;
        timeMs = Math.max(0, Math.min(dur, ms));
        retries = 0;
        prefetchVideo();
        invalidate();
    }

    public long getTimeMs() {
        if (playing) {
            long now = SystemClock.uptimeMillis();
            long t = playStartMs + (now - playStartUptime);
            long dur = project != null ? project.videoDurationMs() : 0;
            if (dur > 0 && t >= dur) {
                return dur;
            }
            return t;
        }
        return timeMs;
    }

    private void prefetchVideo() {
        if (renderer == null || project == null) return;
        preparedAt = SystemClock.uptimeMillis();
        long t = shownMs();
        List<TimelineRenderer.Shot> now = new ArrayList<>(), next = new ArrayList<>();
        renderer.addShots(project, t, now);
        if (playing) {
            for (int i = 1; i <= AHEAD; i++) renderer.addShots(project, t + i * STEP_MS, now);
            long start = Long.MAX_VALUE;
            for (Clip c : project.clips) if (c != null && c.startMs > t) start = Math.min(start, c.startMs);
            if (start < t + NEXT_CLIP_MS) {
                for (int i = 0; i < 3; i++) renderer.addShots(project, start + i * STEP_MS, next);
            }
        }
        if (nowWorker == null) {
            nowWorker = new Worker("video-now");
            nextWorker = new Worker("video-next");
        }
        nowWorker.prepare(now, !playing);
        if (!next.isEmpty()) nextWorker.prepare(next, false);
    }

    /** The moment on the screen: at the very end it is still the last picture. */
    private long shownMs() {
        long now = getTimeMs(), end = project == null ? 0 : project.videoDurationMs();
        return end > 0 && now >= end ? end - 1 : now;
    }

    /**
     * Prepares pictures on its own thread. A newer wish replaces the pictures it hasn't started on:
     * a phone that can't keep up shows fewer pictures, but not older ones.
     */
    private final class Worker {
        final android.os.HandlerThread thread;
        private final android.os.Handler handler;
        private volatile List<TimelineRenderer.Shot> newest;

        Worker(String name) {
            thread = new android.os.HandlerThread(name);
            thread.start();
            handler = new android.os.Handler(thread.getLooper());
        }

        void prepare(List<TimelineRenderer.Shot> shots, boolean thenDraw) {
            final TimelineRenderer r = renderer;
            android.util.DisplayMetrics screen = getResources().getDisplayMetrics();
            final int size = Math.min(screen.widthPixels, screen.heightPixels);
            newest = shots;
            handler.removeCallbacksAndMessages(null);
            handler.post(() -> {
                for (TimelineRenderer.Shot shot : shots) {
                    if (newest != shots) return;
                    try {
                        r.prepare(shot, size, size);
                    } catch (Throwable e) {
                        android.util.Log.w("NovaCutPreview", "no picture", e);
                    }
                }
                r.closeIdleVideos();
                if (thenDraw) postInvalidate();
            });
        }

        void quit() {
            handler.removeCallbacksAndMessages(null);
            thread.quitSafely();
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        removeCallbacks(ticker);
        final Worker[] old = {nowWorker, nextWorker};
        for (Worker w : old) if (w != null) w.quit();
        nowWorker = nextWorker = null;
        if (previewAudio != null) {
            previewAudio.release();
            previewAudio = null;
        }
        // Release the video decoders and cached frames once the prefetch thread has finished.
        final TimelineRenderer r = renderer;
        if (r != null) {
            new Thread(() -> {
                try {
                    for (Worker w : old) if (w != null) w.thread.join(2000);
                } catch (InterruptedException ignored) {
                }
                r.clearCache();
            }, "novacut-preview-release").start();
        }
    }

    public RectF getVideoBounds() {
        computeVideoBounds(getWidth(), getHeight());
        return videoRect;
    }

    private void computeVideoBounds(int vw, int vh) {
        if (vw <= 0 || vh <= 0) {
            videoRect.set(0, 0, 1, 1);
            return;
        }
        float videoAspect = (project != null && project.outW > 0 && project.outH > 0)
                ? (float) project.outW / project.outH
                : 9f / 16f;
        float viewAspect = (float) vw / vh;
        float dw, dh, ox, oy;
        if (viewAspect > videoAspect) {
            dh = vh;
            dw = vh * videoAspect;
            ox = (vw - dw) / 2f;
            oy = 0;
        } else {
            dw = vw;
            dh = vw / videoAspect;
            ox = 0;
            oy = (vh - dh) / 2f;
        }
        videoRect.set(ox, oy, ox + dw, oy + dh);
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int vw = getWidth();
        int vh = getHeight();
        canvas.clipRect(0, 0, vw, vh); // the page does not clip what is in it
        canvas.drawColor(0xFF000000);
        if (project == null || renderer == null || vw <= 0 || vh <= 0) return;

        computeVideoBounds(vw, vh);
        int rw = Math.max(1, Math.round(videoRect.width()));
        int rh = Math.max(1, Math.round(videoRect.height()));
        long nowMs = shownMs();
        float d = getResources().getDisplayMetrics().density;

        try {
            canvas.save();
            canvas.translate(videoRect.left, videoRect.top);
            roundClip.reset();
            roundClip.addRoundRect(0, 0, rw, rh, 2 * d, 2 * d, android.graphics.Path.Direction.CW);
            canvas.clipPath(roundClip);

            if (abCompareMode) {
                int splitX = Math.round(rw * abSplitRatio);
                // Right half: Full Color-Graded & Filtered output
                canvas.save();
                canvas.clipRect(splitX, 0, rw, rh);
                renderer.setBypassColorGrading(false);
                renderer.drawFrame(canvas, project, nowMs, rw, rh);
                canvas.restore();

                // Left half: Original ungraded clip
                canvas.save();
                canvas.clipRect(0, 0, splitX, rh);
                renderer.setBypassColorGrading(true);
                renderer.drawFrame(canvas, project, nowMs, rw, rh);
                renderer.setBypassColorGrading(false);
                canvas.restore();

                BeforeAfterSliderView.drawCurtain(canvas, splitX, rw, rh, null, null, curtainPaint, d);
            } else {
                renderer.setBypassColorGrading(false);
                renderer.drawFrame(canvas, project, nowMs, rw, rh);
            }

            // Rule-of-Thirds & Social Safe-Zone Grid Overlay
            if (showSafeGrid) {
                canvas.drawLine(rw / 3f, 0, rw / 3f, rh, gridPaint);
                canvas.drawLine((2f * rw) / 3f, 0, (2f * rw) / 3f, rh, gridPaint);
                canvas.drawLine(0, rh / 3f, rw, rh / 3f, gridPaint);
                canvas.drawLine(0, (2f * rh) / 3f, rw, (2f * rh) / 3f, gridPaint);

                canvas.drawRect(rw * 0.07f, rh * 0.08f, rw * 0.93f, rh * 0.86f, safeBoxPaint);
            }

            // Magnetic Center Alignment Crosshairs
            if (snapGuideX) {
                canvas.drawLine(rw / 2f, 0, rw / 2f, rh, snapPaint);
            }
            if (snapGuideY) {
                canvas.drawLine(0, rh / 2f, rw, rh / 2f, snapPaint);
            }

            // On-Canvas Transform Gizmo around Selected Text or Shape Layer
            drawSelectedOverlayGizmo(canvas, nowMs, rw, rh, d);

            // An edit can need a picture that nobody asked for yet, e.g. without its green background.
            if (renderer.wasIncomplete() && !playing && retries < 3) {
                retries++;
                prefetchVideo();
            }

            canvas.restore();


        } catch (Exception ignored) {
        }
    }

    private void drawSelectedOverlayGizmo(Canvas canvas, long nowMs, int rw, int rh, float d) {
        for (TextLayer t : project.textLayers) {
            if (t == null || !t.id.equals(selectedTextId) || nowMs < t.startMs || nowMs > t.endMs()) continue;
            tempRect.set(TimelineRenderer.textBounds(t, rw, rh));
            tempRect.inset(-6 * d, -6 * d);
            drawGizmoBox(canvas, d);
        }
        for (ShapeLayer s : project.shapes) {
            if (s == null || !s.id.equals(selectedShapeId) || nowMs < s.startMs || nowMs > s.endMs()) continue;
            float reach = s.size * Math.min(rw, rh) / 2 + 8 * d;
            tempRect.set(s.posX * rw - reach, s.posY * rh - reach, s.posX * rw + reach, s.posY * rh + reach);
            drawGizmoBox(canvas, d);
        }
    }

    private void drawGizmoBox(Canvas canvas, float d) {
        canvas.drawRect(tempRect, gizmoPaint);
        for (float x : new float[]{tempRect.left, tempRect.right}) {
            for (float y : new float[]{tempRect.top, tempRect.bottom}) {
                canvas.drawCircle(x, y, 5 * d, handleFillPaint);
                canvas.drawCircle(x, y, 5 * d, handleStrokePaint);
            }
        }
    }

    /** Whether a place of the picture (0 to 1) is on a text, or so close that a finger meant it. */
    boolean isOnText(TextLayer t, float x, float y) {
        RectF video = getVideoBounds(), at = TimelineRenderer.textBounds(t, Math.round(video.width()), Math.round(video.height()));
        float d = getResources().getDisplayMetrics().density, w = Math.max(at.width() / 2 + 12 * d, 24 * d), h = Math.max(at.height() / 2 + 8 * d, 24 * d);
        return Math.abs(x * video.width() - at.centerX()) < w && Math.abs(y * video.height() - at.centerY()) < h;
    }
}
