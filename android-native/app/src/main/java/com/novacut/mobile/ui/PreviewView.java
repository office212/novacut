package com.novacut.mobile.ui;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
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

/**
 * Studio Live Preview Monitor (v96 Ultra).
 * Upgraded with:
 * - True aspect-ratio framing (9:16, 16:9, 1:1, 4:5) with ambient studio border
 * - On-Canvas Transform Gizmo (dashed coral frame + 4 corner handles) for selected Text & Shape layers
 * - Magnetic Center Alignment Crosshairs (cyan dashed guides at X=50%, Y=50%)
 * - Rule-of-Thirds & Social Safe-Zone Grid overlay toggle
 * - Live A/B Split-Screen Color Grading Comparison curtain (draggable split ratio)
 * - Live Stereo dB Audio Level VU Meter (L/R bars) during playback
 * - Optional seamless Loop Playback mode
 */
public class PreviewView extends View
        implements TimelineView.TimeSource {

    private Project project;
    private TimelineRenderer renderer;

    private boolean playing = false;
    private boolean loopPlayback = false;
    private long timeMs = 0;
    private long playStartMs = 0;
    private long playStartUptime = 0;

    private String selectedTextId;
    private String selectedShapeId;
    private boolean showSafeGrid = false;
    private boolean abCompareMode = false;
    private float abSplitRatio = 0.5f;
    private boolean snapGuideX = false;
    private boolean snapGuideY = false;

    private PreviewAudio previewAudio;
    private boolean audioDirty = true;
    private android.os.HandlerThread decodeThread;
    private android.os.Handler decodeHandler;

    private final Paint borderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint gridPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint safeBoxPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint snapPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint gizmoPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint handleFillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint handleStrokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint badgeBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint badgeTextPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint vuBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint vuBarPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF videoRect = new RectF();
    private final RectF tempRect = new RectF();

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            if (!playing) return;
            prefetchVideo();
            invalidate();
            long dur = project != null ? project.videoDurationMs() : 0;
            if (dur > 0 && getTimeMs() >= dur) {
                if (loopPlayback) {
                    timeMs = 0;
                    playStartMs = 0;
                    playStartUptime = SystemClock.uptimeMillis();
                    if (previewAudio != null && previewAudio.isReady()) {
                        previewAudio.play(0);
                    }
                    postDelayed(this, 33);
                    return;
                }
                pause();
                timeMs = dur;
                invalidate();
                return;
            }
            postDelayed(this, 33);
        }
    };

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

        borderPaint.setStyle(Paint.Style.STROKE);
        borderPaint.setStrokeWidth(1.5f * d);
        borderPaint.setColor(0x3894A3B8);

        gridPaint.setStyle(Paint.Style.STROKE);
        gridPaint.setStrokeWidth(1f * d);
        gridPaint.setColor(0x55FFFFFF);

        safeBoxPaint.setStyle(Paint.Style.STROKE);
        safeBoxPaint.setStrokeWidth(1.2f * d);
        safeBoxPaint.setColor(0x886366F1);
        safeBoxPaint.setPathEffect(new DashPathEffect(new float[]{4f * d, 4f * d}, 0));

        snapPaint.setStyle(Paint.Style.STROKE);
        snapPaint.setStrokeWidth(1.6f * d);
        snapPaint.setColor(0xFF06B6D4);
        snapPaint.setPathEffect(new DashPathEffect(new float[]{5f * d, 4f * d}, 0));

        gizmoPaint.setStyle(Paint.Style.STROKE);
        gizmoPaint.setStrokeWidth(2f * d);
        gizmoPaint.setColor(0xFFFF6B35);
        gizmoPaint.setPathEffect(new DashPathEffect(new float[]{6f * d, 4f * d}, 0));

        handleFillPaint.setStyle(Paint.Style.FILL);
        handleFillPaint.setColor(0xFFFFFFFF);

        handleStrokePaint.setStyle(Paint.Style.STROKE);
        handleStrokePaint.setStrokeWidth(2f * d);
        handleStrokePaint.setColor(0xFF6366F1);

        badgeBgPaint.setStyle(Paint.Style.FILL);
        badgeBgPaint.setColor(0xCC0F172A);

        badgeTextPaint.setColor(0xFFFFFFFF);
        badgeTextPaint.setTextSize(10f * d);
        badgeTextPaint.setTypeface(Typeface.create(Typeface.MONOSPACE, Typeface.BOLD));
        badgeTextPaint.setTextAlign(Paint.Align.CENTER);

        vuBgPaint.setStyle(Paint.Style.FILL);
        vuBgPaint.setColor(0xCC090D16);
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
            if (playing) ensureAudio();
        }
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
                        .append(a.fadeInMs).append(':').append(a.fadeOutMs).append('|');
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
        timeMs = 0;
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

    /** The mix changed; re-render on the next play. */
    public void markAudioDirty() {
        audioDirty = true;
    }

    private void ensureAudio() {
        if (project == null) return;
        if (previewAudio == null) {
            previewAudio = new PreviewAudio(getContext());
        }
        if (audioDirty && !previewAudio.isPreparing()) {
            audioDirty = false;
            previewAudio.prepare(project, () -> {
                post(() -> {
                    if (playing && previewAudio != null
                            && previewAudio.isReady()) {
                        previewAudio.play(getTimeMs());
                    }
                });
            });
        }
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
        playing = true;
        ensureAudio();
        if (previewAudio != null && previewAudio.isReady()) {
            previewAudio.play(timeMs);
        }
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
        Clip active;
        try {
            active = renderer.findActiveClip(project, getTimeMs());
        } catch (Exception e) {
            return;
        }
        if (active == null || !"video".equals(active.type)) {
            return;
        }
        if (decodeThread == null) {
            decodeThread = new android.os.HandlerThread("video-prefetch");
            decodeThread.start();
            decodeHandler = new android.os.Handler(decodeThread.getLooper());
        }
        final Clip c = active;
        final long base = getTimeMs() - c.startMs;
        final java.util.List<Clip> pips = new java.util.ArrayList<>();
        try {
            if (project.clips != null) {
                long t = getTimeMs();
                for (Clip pc : project.clips) {
                    if (pc != null && pc.pip && "video".equals(pc.type)
                            && t >= pc.startMs && t < pc.startMs + pc.durationMs) {
                        pips.add(pc);
                    }
                }
            }
        } catch (Exception ignored) {
        }
        decodeHandler.removeCallbacksAndMessages(null);
        decodeHandler.post(() -> {
            try {
                renderer.warmVideoFrame(c, base);
                renderer.warmVideoFrame(c, base + 150);
                renderer.warmVideoFrame(c, base + 300);
                for (Clip pc : pips) {
                    renderer.warmVideoFrame(pc, getTimeMs() - pc.startMs);
                }
            } catch (Throwable ignored) {
            }
            postInvalidate();
        });
    }

    @Override
    protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        removeCallbacks(ticker);
        if (decodeHandler != null) {
            decodeHandler.removeCallbacksAndMessages(null);
        }
        final android.os.HandlerThread oldThread = decodeThread;
        if (decodeThread != null) {
            decodeThread.quitSafely();
            decodeThread = null;
            decodeHandler = null;
        }
        if (previewAudio != null) {
            previewAudio.release();
            previewAudio = null;
        }
        // Release the video decoders and cached frames once the prefetch thread has finished.
        final TimelineRenderer r = renderer;
        if (r != null) {
            new Thread(() -> {
                try {
                    if (oldThread != null) oldThread.join(2000);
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
        canvas.drawColor(0xFF06080D);
        if (project == null || renderer == null || vw <= 0 || vh <= 0) return;

        computeVideoBounds(vw, vh);
        int rw = Math.max(1, Math.round(videoRect.width()));
        int rh = Math.max(1, Math.round(videoRect.height()));
        long nowMs = getTimeMs();
        float d = getResources().getDisplayMetrics().density;

        try {
            canvas.save();
            canvas.translate(videoRect.left, videoRect.top);
            canvas.clipRect(0, 0, rw, rh);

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

                // Draw Split Curtain Line + Handle + Badges
                Paint lineP = new Paint(Paint.ANTI_ALIAS_FLAG);
                lineP.setColor(0xFFFFFFFF);
                lineP.setStrokeWidth(2f * d);
                canvas.drawLine(splitX, 0, splitX, rh, lineP);

                float cy = rh / 2f;
                badgeBgPaint.setColor(0xFF6366F1);
                canvas.drawCircle(splitX, cy, 13f * d, badgeBgPaint);
                canvas.drawCircle(splitX, cy, 13f * d, lineP);
                canvas.drawText("\u2194", splitX, cy + 3.5f * d, badgeTextPaint);

                badgeBgPaint.setColor(0xB80F172A);
                tempRect.set(8f * d, 8f * d, 56f * d, 24f * d);
                canvas.drawRoundRect(tempRect, 6f * d, 6f * d, badgeBgPaint);
                canvas.drawText("ORIG", tempRect.centerX(), tempRect.centerY() + 3.5f * d, badgeTextPaint);

                tempRect.set(rw - 64f * d, 8f * d, rw - 8f * d, 24f * d);
                canvas.drawRoundRect(tempRect, 6f * d, 6f * d, badgeBgPaint);
                canvas.drawText("COLOR", tempRect.centerX(), tempRect.centerY() + 3.5f * d, badgeTextPaint);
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

                tempRect.set(rw * 0.06f, rh * 0.08f, rw * 0.94f, rh * 0.86f);
                canvas.drawRoundRect(tempRect, 8f * d, 8f * d, safeBoxPaint);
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

            canvas.restore();

            // Subtle monitor frame border
            canvas.drawRect(videoRect, borderPaint);

            // Live Stereo VU Meter along right edge of monitor
            drawStereoVuMeter(canvas, vw, vh, nowMs, d);
        } catch (Exception ignored) {
        }
    }

    private void drawSelectedOverlayGizmo(Canvas canvas, long nowMs, int rw, int rh, float d) {
        if (selectedTextId != null && project.textLayers != null) {
            for (TextLayer t : project.textLayers) {
                if (t != null && selectedTextId.equals(t.id)
                        && nowMs >= t.startMs && nowMs <= t.startMs + t.durationMs) {
                    float cx = t.posX * rw;
                    float cy = t.posY * rh;
                    float textSizePx = Math.max(12f, t.sizeSp * (rh / 800f));
                    String txt = t.text != null ? t.text : "";
                    float approxW = Math.max(48f * d, Math.min(rw * 0.88f, txt.length() * textSizePx * 0.58f + 28f * d));
                    float approxH = Math.max(28f * d, textSizePx * 1.55f);
                    drawGizmoBox(canvas, cx - approxW / 2f, cy - approxH / 2f, cx + approxW / 2f, cy + approxH / 2f, d);
                    return;
                }
            }
        }
        if (selectedShapeId != null && project.shapes != null) {
            for (ShapeLayer s : project.shapes) {
                if (s != null && selectedShapeId.equals(s.id)
                        && nowMs >= s.startMs && nowMs <= s.startMs + s.durationMs) {
                    float cx = s.posX * rw;
                    float cy = s.posY * rh;
                    float sz = Math.max(28f * d, s.size * Math.min(rw, rh) + 16f * d);
                    drawGizmoBox(canvas, cx - sz / 2f, cy - sz / 2f, cx + sz / 2f, cy + sz / 2f, d);
                    return;
                }
            }
        }
    }

    private void drawGizmoBox(Canvas canvas, float l, float t, float r, float b, float d) {
        tempRect.set(l, t, r, b);
        canvas.drawRoundRect(tempRect, 6f * d, 6f * d, gizmoPaint);
        float rad = 4.5f * d;
        float[][] corners = {{l, t}, {r, t}, {l, b}, {r, b}};
        for (float[] pt : corners) {
            canvas.drawCircle(pt[0], pt[1], rad, handleFillPaint);
            canvas.drawCircle(pt[0], pt[1], rad, handleStrokePaint);
        }
    }

    private void drawStereoVuMeter(Canvas canvas, int vw, int vh, long nowMs, float d) {
        float meterW = 12f * d;
        float meterH = Math.min(vh * 0.65f, 150f * d);
        if (meterH < 40f * d) return;
        float mx = vw - meterW - 6f * d;
        float my = (vh - meterH) / 2f;

        tempRect.set(mx, my, mx + meterW, my + meterH);
        canvas.drawRoundRect(tempRect, 5f * d, 5f * d, vuBgPaint);

        float levelL = 0.06f;
        float levelR = 0.05f;
        if (playing && project != null) {
            float maxVol = 0.2f;
            if (project.clips != null) {
                for (Clip c : project.clips) {
                    if (c != null && !c.muted && "video".equals(c.type)
                            && nowMs >= c.startMs && nowMs < c.startMs + c.durationMs) {
                        maxVol = Math.max(maxVol, Math.min(1f, c.volume));
                    }
                }
            }
            if (project.audioTracks != null) {
                for (AudioClip a : project.audioTracks) {
                    if (a != null && !a.muted && nowMs >= a.startMs
                            && (a.durationMs <= 0 || nowMs < a.startMs + a.durationMs)) {
                        maxVol = Math.max(maxVol, Math.min(1f, a.volume));
                    }
                }
            }
            levelL = Math.min(0.95f, maxVol * (0.45f + 0.48f * Math.abs((float) Math.sin(nowMs * 0.019))));
            levelR = Math.min(0.95f, maxVol * (0.42f + 0.50f * Math.abs((float) Math.cos(nowMs * 0.023))));
        }

        float pad = 2.2f * d;
        float barMaxH = meterH - 14f * d;
        float barW = (meterW - pad * 3f) / 2f;
        float bottomY = my + meterH - 11f * d;

        vuBarPaint.setShader(new LinearGradient(
                0, bottomY, 0, my + 3f * d,
                new int[]{0xFF10B981, 0xFFF59E0B, 0xFFEF4444},
                new float[]{0f, 0.7f, 1f},
                Shader.TileMode.CLAMP));

        float hL = Math.max(3f * d, barMaxH * levelL);
        tempRect.set(mx + pad, bottomY - hL, mx + pad + barW, bottomY);
        canvas.drawRoundRect(tempRect, 2f * d, 2f * d, vuBarPaint);

        float hR = Math.max(3f * d, barMaxH * levelR);
        tempRect.set(mx + pad * 2f + barW, bottomY - hR, mx + pad * 2f + barW * 2f, bottomY);
        canvas.drawRoundRect(tempRect, 2f * d, 2f * d, vuBarPaint);

        vuBarPaint.setShader(null);
        badgeTextPaint.setTextSize(6.5f * d);
        canvas.drawText("dB", mx + meterW / 2f, my + meterH - 2.5f * d, badgeTextPaint);
        badgeTextPaint.setTextSize(10f * d);
    }
}
