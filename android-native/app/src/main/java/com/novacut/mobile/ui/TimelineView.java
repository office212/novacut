package com.novacut.mobile.ui;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.widget.HorizontalScrollView;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.util.AttributeSet;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.View;
import android.view.ViewParent;

import com.novacut.mobile.export.AudioMixer;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.ShapeLayer;
import com.novacut.mobile.models.TextLayer;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Pro-grade interactive multi-track timeline for NovaCut:
 * - Unified time <-> X coordinate mapping (fixes tap/scrub/trim/reorder misalignment)
 * - Track header gutter with lane icons (Video, PIP, Text, Shapes, Music, Voice, SFX)
 * - Two-finger pinch-to-zoom (ScaleGestureDetector) + Fit-to-screen zoom
 * - Magnetic snapping to playhead, markers, and clip boundaries with visual snap guide
 * - Generous 22dp edge trim handles with parent scroll interception control
 * - Full Dark & Light mode support via ThemeHelper tokens
 */
public class TimelineView extends View {

    public interface TimeSource {
        long getTimeMs();
        boolean isPlaying();
    }

    public interface TimelineListener {
        void onSeek(long ms);
        void onClipTap(Clip clip);
        void onAudioTap(AudioClip clip);
        void onTextTap(TextLayer layer);
        default void onShapeTap(ShapeLayer shape) {}
        void onBlockDragStart(Object target);
        void onBlockDrag(Object target, int edge, long newStartMs, long newDurMs, long newSrcOffMs);
        void onBlockDragEnd();
        void onVideoReorder(Clip clip, long dropMs);
        long probeNaturalMs(Object target);
        void onEmptyTap();
        default void onZoomChanged(float pxPerSec) {}
    }

    public interface ThumbProvider {
        Bitmap thumbFor(Clip c);
    }

    private Project project;
    private TimeSource timeSource;
    private TimelineListener listener;
    private ThumbProvider thumbProvider;

    private String selectedClipId;
    private String selectedAudioId;
    private String selectedTextId;
    private String selectedShapeId;

    private final Map<String, float[]> waveCache = new HashMap<>();
    private final Set<String> waveLoading = new HashSet<>();

    private static final String[][] AUDIO_LANES = {
            {"music"},
            {"voice", "tts"},
            {"sfx"},
    };
    private static final int[] AUDIO_LANE_COLORS = {
            0xFF10B981, 0xFF3B82F6, 0xFFF59E0B,
    };
    private static final String[] AUDIO_LANE_ICONS = {
            "\u266B MUS", "\uD83C\uDF99 VOX", "\u26A1 SFX"
    };

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint badgePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF rect = new RectF();
    private final Path playheadCap = new Path();

    private ScaleGestureDetector scaleDetector;
    private boolean snapEnabled = true;
    private long activeSnapMs = -1;

    private float downX = -1;
    private float downY = -1;
    private long downTime = 0;
    private boolean scrubbing = false;
    private boolean rulerScrub = false;
    private Object dragTarget;
    private int dragEdge;
    private boolean dragging;
    private boolean reorderDrag;
    private float dragStartX;
    private float dragX;
    private long snapStart;
    private long snapDur;
    private long snapOff;
    private String dragLabel;
    private float dragFingerX;
    private float dragFingerY;
    private float lastPxPerMs;
    /** Zoom: pixels per second. Default 48 px/s for comfortable touch targets. */
    private float pxPerSec = 48f;

    private float headerW;
    private float rulerH;
    private float lastVideoTop = 0;
    private float lastMainH = 0;
    private float lastPipTop = 0;
    private float lastPipH = 0;
    private float lastTextTop = 0;
    private float lastTextH = 0;
    private float lastShapeTop = 0;
    private float lastShapeH = 0;
    private float lastAudioTop = 0;
    private float lastAudioH = 0;
    private int lastW = 0;

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            if (timeSource != null && timeSource.isPlaying()) {
                autoScrollPlayhead();
                invalidate();
                postDelayed(this, 40);
            }
        }
    };

    private void autoScrollPlayhead() {
        if (timeSource == null || lastPxPerMs <= 0) return;
        ViewParent vp = getParent();
        if (vp instanceof HorizontalScrollView) {
            HorizontalScrollView hsv = (HorizontalScrollView) vp;
            float px = timeToX(timeSource.getTimeMs());
            int scrollX = hsv.getScrollX();
            int vw = hsv.getWidth();
            if (vw > 0) {
                if (px > scrollX + vw - dp(48)) {
                    hsv.smoothScrollTo(Math.max(0, (int) (px - vw * 0.35f)), 0);
                } else if (px < scrollX + headerW) {
                    hsv.smoothScrollTo(Math.max(0, (int) (px - headerW - dp(16))), 0);
                }
            }
        }
    }

    public TimelineView(Context context) {
        super(context);
        init(context);
    }

    public TimelineView(Context context, AttributeSet attrs) {
        super(context, attrs);
        init(context);
    }

    private void init(Context context) {
        headerW = dp(52);
        rulerH = dp(24);
        textPaint.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        textPaint.setTextSize(dp(10));
        badgePaint.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        badgePaint.setTextSize(dp(9));

        scaleDetector = new ScaleGestureDetector(context,
                new ScaleGestureDetector.SimpleOnScaleGestureListener() {
                    @Override
                    public boolean onScale(ScaleGestureDetector detector) {
                        float factor = detector.getScaleFactor();
                        if (Math.abs(factor - 1f) > 0.01f) {
                            setZoom(pxPerSec * factor);
                            if (listener != null) listener.onZoomChanged(pxPerSec);
                        }
                        return true;
                    }
                });
    }

    public void setSelectedClipId(String id) {
        selectedClipId = id;
        invalidate();
    }

    public void setSelectedAudioId(String id) {
        selectedAudioId = id;
        invalidate();
    }

    public void setSelectedTextId(String id) {
        selectedTextId = id;
        invalidate();
    }

    public void setSelectedShapeId(String id) {
        selectedShapeId = id;
        invalidate();
    }

    public void setSnapEnabled(boolean snap) {
        snapEnabled = snap;
        invalidate();
    }

    public boolean isSnapEnabled() {
        return snapEnabled;
    }

    public void setThumbProvider(ThumbProvider p) {
        thumbProvider = p;
        invalidate();
    }

    public void setProject(Project p) {
        project = p;
        requestLayout();
        invalidate();
    }

    public void setTimeSource(TimeSource ts) {
        timeSource = ts;
        removeCallbacks(ticker);
        post(ticker);
    }

    public void setListener(TimelineListener l) {
        listener = l;
    }

    public void sync() {
        removeCallbacks(ticker);
        post(ticker);
        invalidate();
    }

    private float dp(float v) {
        return v * getResources().getDisplayMetrics().density;
    }

    private long totalMs() {
        if (project == null) return 1000;
        return Math.max(project.durationMs(), 1000);
    }

    private float timeToX(long ms) {
        return headerW + ms * lastPxPerMs;
    }

    private long xToTime(float x) {
        if (lastPxPerMs <= 0) return 0;
        long ms = Math.round((x - headerW) / lastPxPerMs);
        return Math.max(0, ms);
    }

    private boolean hasPipClips() {
        if (project == null || project.clips == null) return false;
        for (Clip c : project.clips) {
            if (c != null && c.pip) return true;
        }
        return false;
    }

    private boolean hasTextLayers() {
        return project != null && project.textLayers != null && !project.textLayers.isEmpty();
    }

    private boolean hasShapeLayers() {
        return project != null && project.shapes != null && !project.shapes.isEmpty();
    }

    private ArrayList<Integer> activeAudioLanes() {
        ArrayList<Integer> out = new ArrayList<>();
        if (project == null || project.audioTracks == null) return out;
        for (int i = 0; i < AUDIO_LANES.length; i++) {
            for (AudioClip a : project.audioTracks) {
                if (a == null || a.type == null) continue;
                for (String t : AUDIO_LANES[i]) {
                    if (t.equals(a.type)) {
                        out.add(i);
                        break;
                    }
                }
                if (out.contains(i)) break;
            }
        }
        return out;
    }

    /** Snaps rawMs to nearby landmarks (0, playhead, markers, clip edges) if within 8dp. */
    private long snapTime(long rawMs, Object excludeTarget) {
        activeSnapMs = -1;
        if (!snapEnabled || project == null || lastPxPerMs <= 0) return Math.max(0, rawMs);
        long thresholdMs = Math.max(40, (long) (dp(8) / lastPxPerMs));
        long bestMs = rawMs;
        long bestDist = thresholdMs + 1;

        long[] fixed = {0, timeSource != null ? timeSource.getTimeMs() : -1};
        for (long f : fixed) {
            if (f < 0) continue;
            long d = Math.abs(rawMs - f);
            if (d < bestDist) {
                bestDist = d;
                bestMs = f;
                activeSnapMs = f;
            }
        }
        if (project.markers != null) {
            for (Long m : project.markers) {
                if (m == null) continue;
                long d = Math.abs(rawMs - m);
                if (d < bestDist) {
                    bestDist = d;
                    bestMs = m;
                    activeSnapMs = m;
                }
            }
        }
        if (project.clips != null) {
            for (Clip c : project.clips) {
                if (c == null || c == excludeTarget) continue;
                long[] pts = {c.startMs, c.endMs()};
                for (long pt : pts) {
                    long d = Math.abs(rawMs - pt);
                    if (d < bestDist) {
                        bestDist = d;
                        bestMs = pt;
                        activeSnapMs = pt;
                    }
                }
            }
        }
        return Math.max(0, bestMs);
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int W = getWidth();
        int H = getHeight();
        if (W <= 0 || H <= 0) return;

        Context ctx = getContext();
        boolean light = ThemeHelper.isLight(ctx);
        canvas.drawColor(ThemeHelper.timelineBg(ctx));

        long total = totalMs();
        float pxPerMs = pxPerSec / 1000f;
        lastPxPerMs = pxPerMs;
        lastW = W;

        // ---- Left Track Header Column Background ----
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(ThemeHelper.timelineHeaderBg(ctx));
        canvas.drawRect(0, 0, headerW, H, paint);

        // ---- Top Ruler Strip ----
        paint.setColor(ThemeHelper.timelineRulerBg(ctx));
        canvas.drawRect(headerW, 0, W, rulerH, paint);

        paint.setColor(ThemeHelper.border(ctx));
        paint.setStrokeWidth(dp(1));
        canvas.drawLine(headerW, 0, headerW, H, paint);
        canvas.drawLine(0, rulerH, W, rulerH, paint);

        // Ruler time icon in top-left corner
        textPaint.setColor(ThemeHelper.text2(ctx));
        textPaint.setTextSize(dp(10));
        textPaint.setTextAlign(Paint.Align.CENTER);
        textPaint.setTextAlign(Paint.Align.LEFT);

        // Ruler ticks & time labels
        long labelStep = 1;
        while (labelStep * 1000 * pxPerMs < dp(48) && labelStep < 120) {
            if (labelStep == 1) labelStep = 2;
            else if (labelStep == 2) labelStep = 5;
            else labelStep *= 2;
        }
        long maxSec = Math.max(total / 1000 + 5, (long) ((W - headerW) / (1000f * pxPerMs)));
        for (long s = 0; s <= maxSec; s++) {
            float x = timeToX(s * 1000);
            if (x > W) break;
            boolean major = (s % labelStep == 0);
            paint.setColor(ThemeHelper.timelineGrid(ctx));
            paint.setStrokeWidth(major ? dp(1.2f) : dp(0.8f));
            canvas.drawLine(x, major ? dp(5) : dp(13), x, rulerH, paint);
            if (major && x + dp(34) < W) {
                textPaint.setColor(ThemeHelper.text2(ctx));
                textPaint.setTextSize(dp(9.5f));
                canvas.drawText(fmt(s * 1000), x + dp(4), dp(14), textPaint);
            }
        }

        // Markers on ruler
        if (project != null && project.markers != null) {
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(ThemeHelper.coral());
            for (Long m : project.markers) {
                if (m == null) continue;
                float mx = timeToX(m);
                if (mx < headerW || mx > W) continue;
                float mr = dp(5);
                float my = rulerH / 2f;
                Path path = new Path();
                path.moveTo(mx, my - mr);
                path.lineTo(mx + mr, my);
                path.lineTo(mx, my + mr);
                path.lineTo(mx - mr, my);
                path.close();
                canvas.drawPath(path, paint);
            }
        }

        // ---- Compute Multi-Lane Vertical Layout ----
        boolean hasPip = hasPipClips();
        boolean hasText = hasTextLayers();
        boolean hasShape = hasShapeLayers();
        ArrayList<Integer> lanes = activeAudioLanes();

        float y = rulerH + dp(5);
        float remaining = H - y - dp(4);
        int extraTracks = (hasPip ? 1 : 0) + (hasText ? 1 : 0) + (hasShape ? 1 : 0) + lanes.size();
        float mainRatio = extraTracks == 0 ? 0.72f : (extraTracks == 1 ? 0.54f : (extraTracks == 2 ? 0.44f : 0.36f));
        lastVideoTop = y;
        lastMainH = Math.max(dp(42), remaining * mainRatio);
        float cursorY = lastVideoTop + lastMainH + dp(4);

        float subRemaining = Math.max(dp(24), H - cursorY - dp(4));
        int subCount = Math.max(1, extraTracks);
        float subTrackH = Math.max(dp(22), Math.min(dp(30), (subRemaining - (subCount - 1) * dp(3)) / subCount));

        if (hasPip) {
            lastPipTop = cursorY;
            lastPipH = subTrackH;
            cursorY += lastPipH + dp(3);
        } else {
            lastPipTop = 0;
            lastPipH = 0;
        }

        if (hasText) {
            lastTextTop = cursorY;
            lastTextH = subTrackH;
            cursorY += lastTextH + dp(3);
        } else {
            lastTextTop = 0;
            lastTextH = 0;
        }

        if (hasShape) {
            lastShapeTop = cursorY;
            lastShapeH = subTrackH;
            cursorY += lastShapeH + dp(3);
        } else {
            lastShapeTop = 0;
            lastShapeH = 0;
        }

        lastAudioTop = cursorY;
        lastAudioH = lanes.isEmpty() ? 0 : Math.max(dp(22) * lanes.size(), H - cursorY - dp(3));

        // ---- Draw Main Video Track Background + Header ----
        drawTrackBackground(canvas, lastVideoTop, lastMainH, I18n.t(ctx, "Video", "\u05D5\u05D9\u05D3\u05D0\u05D5", "Video", "Vid\u00E9o", "Video"), W, ctx);

        boolean hasContent = (project != null && !project.clips.isEmpty())
                || hasText || hasShape || !lanes.isEmpty();

        if (project != null && project.clips != null) {
            int vi = 0;
            for (Clip c : project.clips) {
                if (c == null || c.pip) continue;
                float x = timeToX(c.startMs);
                float w = Math.max(dp(12), c.durationMs * pxPerMs);
                if (reorderDrag && c == dragTarget) {
                    x = Math.max(headerW, dragX - w / 2f);
                }
                drawVideoBlock(canvas, c, vi++, x, w, lastVideoTop, lastMainH, W, ctx);
            }
            // Transition badges between main clips
            for (Clip c : project.clips) {
                if (c == null || c.pip) continue;
                if (c.transitionIn != null && !"none".equals(c.transitionIn) && c.startMs > 0) {
                    float tx = timeToX(c.startMs);
                    float ty = lastVideoTop + lastMainH / 2f;
                    float br = dp(8);
                    paint.setStyle(Paint.Style.FILL);
                    paint.setColor(ThemeHelper.brand());
                    rect.set(tx - br, ty - br, tx + br, ty + br);
                    canvas.drawRoundRect(rect, dp(5), dp(5), paint);
                    paint.setStyle(Paint.Style.STROKE);
                    paint.setStrokeWidth(dp(1.5f));
                    paint.setColor(0xFFFFFFFF);
                    canvas.drawRoundRect(rect, dp(5), dp(5), paint);
                    paint.setStyle(Paint.Style.FILL);
                    badgePaint.setColor(0xFFFFFFFF);
                    badgePaint.setTextAlign(Paint.Align.CENTER);
                    canvas.drawText("\u2726", tx, ty + dp(3), badgePaint);
                }
            }
            // PIP lane
            if (hasPip) {
                drawTrackBackground(canvas, lastPipTop, lastPipH, "PIP", W, ctx);
                for (Clip c : project.clips) {
                    if (c == null || !c.pip) continue;
                    float x = timeToX(c.startMs);
                    float w = Math.max(dp(10), c.durationMs * pxPerMs);
                    drawVideoBlock(canvas, c, -1, x, w, lastPipTop, lastPipH, W, ctx);
                }
            }
        }

        // ---- Draw Text Lane ----
        if (hasText) {
            drawTrackBackground(canvas, lastTextTop, lastTextH, I18n.t(ctx, "Text", "\u05D8\u05E7\u05E1\u05D8", "Texto", "Texte", "Text"), W, ctx);
            for (TextLayer t : project.textLayers) {
                if (t == null) continue;
                float x = timeToX(t.startMs);
                float w = Math.max(dp(10), t.durationMs * pxPerMs);
                rect.set(x + 1, lastTextTop + 2, Math.min(W - 1, x + w - 1), lastTextTop + lastTextH - 2);
                paint.setStyle(Paint.Style.FILL);
                paint.setColor(0xFF0D9488);
                canvas.drawRoundRect(rect, dp(6), dp(6), paint);
                boolean sel = selectedTextId != null && selectedTextId.equals(t.id);
                if (sel) {
                    paint.setStyle(Paint.Style.STROKE);
                    paint.setStrokeWidth(dp(2.5f));
                    paint.setColor(ThemeHelper.coral());
                    canvas.drawRoundRect(rect, dp(6), dp(6), paint);
                    paint.setStyle(Paint.Style.FILL);
                }
                if (w > dp(26) && t.text != null && !t.text.isEmpty()) {
                    String sn = t.text.replace("\n", " ");
                    if (sn.length() > 16) sn = sn.substring(0, 16) + "\u2026";
                    textPaint.setColor(0xFFFFFFFF);
                    textPaint.setTextSize(dp(10));
                    drawLabel(canvas, sn, x + dp(8), lastTextTop + lastTextH / 2f + dp(3.5f));
                }
                if (sel) {
                    drawTrimHandles(canvas, rect.left, rect.top, rect.right, rect.bottom);
                }
            }
        }

        // ---- Draw Shape Lane ----
        if (hasShape) {
            drawTrackBackground(canvas, lastShapeTop, lastShapeH, I18n.t(ctx, "Shapes", "\u05E6\u05D5\u05E8\u05D5\u05EA", "Formas", "Formes", "Formen"), W, ctx);
            for (ShapeLayer sh : project.shapes) {
                if (sh == null) continue;
                float x = timeToX(sh.startMs);
                float w = Math.max(dp(10), sh.durationMs * pxPerMs);
                rect.set(x + 1, lastShapeTop + 2, Math.min(W - 1, x + w - 1), lastShapeTop + lastShapeH - 2);
                paint.setStyle(Paint.Style.FILL);
                paint.setColor(0xFF8B5CF6);
                canvas.drawRoundRect(rect, dp(6), dp(6), paint);
                boolean sel = selectedShapeId != null && selectedShapeId.equals(sh.id);
                if (sel) {
                    paint.setStyle(Paint.Style.STROKE);
                    paint.setStrokeWidth(dp(2.5f));
                    paint.setColor(ThemeHelper.coral());
                    canvas.drawRoundRect(rect, dp(6), dp(6), paint);
                    paint.setStyle(Paint.Style.FILL);
                }
                if (w > dp(26)) {
                    textPaint.setColor(0xFFFFFFFF);
                    textPaint.setTextSize(dp(10));
                    drawLabel(canvas, shapeName(ctx, sh.shape),
                            x + dp(8), lastShapeTop + lastShapeH / 2f + dp(3.5f));
                }
                if (sel) {
                    drawTrimHandles(canvas, rect.left, rect.top, rect.right, rect.bottom);
                }
            }
        }

        // ---- Draw Audio Lanes ----
        if (!lanes.isEmpty()) {
            float laneH = lastAudioH / lanes.size();
            for (int li = 0; li < lanes.size(); li++) {
                int laneIdx = lanes.get(li);
                float lt = lastAudioTop + li * laneH;
                drawTrackBackground(canvas, lt + 1, laneH - 2, audioLaneName(ctx, laneIdx), W, ctx);
                for (AudioClip a : project.audioTracks) {
                    if (a == null || a.type == null) continue;
                    boolean inLane = false;
                    for (String t : AUDIO_LANES[laneIdx]) {
                        if (t.equals(a.type)) {
                            inLane = true;
                            break;
                        }
                    }
                    if (!inLane) continue;
                    long aEnd = a.durationMs > 0 ? a.startMs + a.durationMs : total;
                    float x = timeToX(a.startMs);
                    float w = Math.max(dp(10), (aEnd - a.startMs) * pxPerMs);
                    rect.set(x + 1, lt + 2, Math.min(W - 1, x + w - 1), lt + laneH - 2);
                    paint.setStyle(Paint.Style.FILL);
                    paint.setColor(a.muted ? (light ? 0xFF94A3B8 : 0xFF475569) : AUDIO_LANE_COLORS[laneIdx]);
                    canvas.drawRoundRect(rect, dp(6), dp(6), paint);
                    drawWaveform(canvas, a, rect);
                    if (w > dp(36)) {
                        String aname = (a.name != null && !a.name.isEmpty()) ? a.name : a.type;
                        if (aname.length() > 14) aname = aname.substring(0, 14) + "\u2026";
                        textPaint.setColor(0xFFFFFFFF);
                        textPaint.setTextSize(dp(9.5f));
                        drawLabel(canvas, (a.muted ? "\uD83D\uDD07 " : "") + aname,
                                x + dp(8), lt + laneH / 2f + dp(3.5f));
                    }
                    boolean sel = selectedAudioId != null && selectedAudioId.equals(a.id);
                    if (sel) {
                        paint.setStyle(Paint.Style.STROKE);
                        paint.setStrokeWidth(dp(2.5f));
                        paint.setColor(ThemeHelper.coral());
                        canvas.drawRoundRect(rect, dp(6), dp(6), paint);
                        paint.setStyle(Paint.Style.FILL);
                        drawTrimHandles(canvas, rect.left, rect.top, rect.right, rect.bottom);
                    }
                }
            }
        }

        if (!hasContent) {
            textPaint.setColor(ThemeHelper.text2(ctx));
            textPaint.setTextSize(dp(12));
            String emptyMsg = I18n.t(ctx,
                    "Timeline is empty — tap + Media to add clips",
                    "\u05E6\u05D9\u05E8 \u05D4\u05D6\u05DE\u05DF \u05E8\u05D9\u05E7 \u2014 \u05DC\u05D7\u05E5 \u05E2\u05DC + \u05DE\u05D3\u05D9\u05D4 \u05DC\u05D4\u05D5\u05E1\u05E4\u05EA \u05E7\u05DC\u05D9\u05E4\u05D9\u05DD",
                    "L\u00EDnea de tiempo vac\u00EDa — toca + Medios",
                    "Timeline vide — appuyez sur + M\u00E9dias",
                    "Timeline ist leer — tippe auf + Medien");
            canvas.drawText(emptyMsg, headerW + dp(14), lastVideoTop + lastMainH / 2f + dp(4), textPaint);
        }

        // ---- Magnetic Snap Line ----
        if (dragging && activeSnapMs >= 0) {
            float sx = timeToX(activeSnapMs);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(dp(1.5f));
            paint.setColor(ThemeHelper.warning());
            canvas.drawLine(sx, rulerH, sx, H, paint);
            paint.setStyle(Paint.Style.FILL);
        }

        // ---- Drag Value Readout Pill ----
        if (dragging && dragLabel != null && !reorderDrag) {
            textPaint.setTextSize(dp(11.5f));
            float tw = textPaint.measureText(dragLabel);
            float px = Math.max(headerW + tw / 2 + dp(12), Math.min(W - tw / 2 - dp(12), dragFingerX));
            float py = Math.max(dp(26), dragFingerY - dp(28));
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(0xEE0F172A);
            rect.set(px - tw / 2 - dp(10), py - dp(12), px + tw / 2 + dp(10), py + dp(12));
            canvas.drawRoundRect(rect, dp(12), dp(12), paint);
            textPaint.setColor(0xFFFFFFFF);
            canvas.drawText(dragLabel, px - tw / 2, py + dp(4), textPaint);
        }

        // ---- Playhead Line & Cap ----
        long now = timeSource != null ? timeSource.getTimeMs() : 0;
        float px = Math.min(W - dp(2), Math.max(headerW, timeToX(now)));
        paint.setColor(ThemeHelper.playhead(ctx));
        paint.setStrokeWidth(dp(2.2f));
        paint.setStyle(Paint.Style.STROKE);
        canvas.drawLine(px, 0, px, H, paint);

        paint.setStyle(Paint.Style.FILL);
        paint.setColor(ThemeHelper.brand());
        float hs = dp(7);
        playheadCap.reset();
        playheadCap.moveTo(px - hs, 0);
        playheadCap.lineTo(px + hs, 0);
        playheadCap.lineTo(px + hs, dp(8));
        playheadCap.lineTo(px, dp(14));
        playheadCap.lineTo(px - hs, dp(8));
        playheadCap.close();
        canvas.drawPath(playheadCap, paint);

        if (rulerScrub || scrubbing) {
            String tc = fmtTime(now);
            textPaint.setTextSize(dp(10.5f));
            float tw = textPaint.measureText(tc);
            float bx = Math.max(headerW + tw / 2f + dp(10), Math.min(W - tw / 2f - dp(10), px));
            paint.setColor(ThemeHelper.brand());
            rect.set(bx - tw / 2f - dp(8), dp(2), bx + tw / 2f + dp(8), dp(20));
            canvas.drawRoundRect(rect, dp(9), dp(9), paint);
            textPaint.setColor(0xFFFFFFFF);
            canvas.drawText(tc, bx - tw / 2f, dp(14.5f), textPaint);
        }
    }

    private static String shapeName(Context ctx, String shape) {
        if ("circle".equals(shape)) return I18n.t(ctx, "Circle", "\u05E2\u05D9\u05D2\u05D5\u05DC", "C\u00EDrculo", "Cercle", "Kreis");
        if ("arrow".equals(shape)) return I18n.t(ctx, "Arrow", "\u05D7\u05E5", "Flecha", "Fl\u00E8che", "Pfeil");
        if ("rect".equals(shape)) return I18n.t(ctx, "Box", "\u05DE\u05DC\u05D1\u05DF", "Caja", "Cadre", "Rechteck");
        if ("line".equals(shape)) return I18n.t(ctx, "Line", "\u05E7\u05D5", "L\u00EDnea", "Ligne", "Linie");
        return shape;
    }

    private static String audioLaneName(Context ctx, int lane) {
        if (lane == 0) return I18n.t(ctx, "Music", "\u05DE\u05D5\u05D6\u05D9\u05E7\u05D4", "M\u00FAsica", "Musique", "Musik");
        if (lane == 1) return I18n.t(ctx, "Voice", "\u05E7\u05D5\u05DC", "Voz", "Voix", "Stimme");
        return "SFX";
    }

    /** Draws a block's label, cut off at the block's edge so it never runs into its neighbour. */
    private void drawLabel(Canvas canvas, String s, float x, float y) {
        canvas.save();
        canvas.clipRect(rect.left, rect.top, rect.right - dp(4), rect.bottom);
        canvas.drawText(s, x, y, textPaint);
        canvas.restore();
    }

    private void drawTrackBackground(Canvas canvas, float top, float h, String icon, int W, Context ctx) {
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(ThemeHelper.timelineTrackBg(ctx));
        rect.set(headerW + dp(3), top, W - dp(2), top + h);
        canvas.drawRoundRect(rect, dp(7), dp(7), paint);

        textPaint.setColor(ThemeHelper.text2(ctx));
        textPaint.setTextSize(dp(10));
        textPaint.setTextAlign(Paint.Align.CENTER);
        canvas.drawText(icon, headerW / 2f, top + h / 2f + dp(3.2f), textPaint);
        textPaint.setTextAlign(Paint.Align.LEFT);
    }

    private int colorFor(Clip c) {
        String t = c.type != null ? c.type : "image";
        if ("scene".equals(t) || (c.src != null && c.src.startsWith("scene:"))) {
            if (c.src != null && c.src.contains("sunset")) return 0xFFEA580C;
            if (c.src != null && c.src.contains("aurora")) return 0xFF0D9488;
            if (c.src != null && c.src.contains("cyber")) return 0xFF2563EB;
            if (c.src != null && c.src.contains("gold")) return 0xFFD97706;
            return 0xFF6366F1;
        }
        switch (t) {
            case "video":
                return 0xFF2563EB;
            case "color":
                try {
                    return android.graphics.Color.parseColor(c.src);
                } catch (Exception e) {
                    return 0xFFEF4444;
                }
            default:
                return 0xFF059669;
        }
    }

    private String fmt(long ms) {
        long s = ms / 1000;
        return (s / 60) + ":" + String.format(Locale.US, "%02d", s % 60);
    }

    private float[] blockBounds(Object target) {
        float[] b = new float[2];
        long total = totalMs();
        if (target instanceof Clip) {
            Clip c = (Clip) target;
            b[0] = timeToX(c.startMs);
            b[1] = timeToX(c.startMs + c.durationMs);
        } else if (target instanceof AudioClip) {
            AudioClip a = (AudioClip) target;
            long end = a.durationMs > 0 ? a.startMs + a.durationMs : total;
            b[0] = timeToX(a.startMs);
            b[1] = timeToX(end);
        } else if (target instanceof TextLayer) {
            TextLayer t = (TextLayer) target;
            b[0] = timeToX(t.startMs);
            b[1] = timeToX(t.startMs + t.durationMs);
        } else if (target instanceof ShapeLayer) {
            ShapeLayer s = (ShapeLayer) target;
            b[0] = timeToX(s.startMs);
            b[1] = timeToX(s.startMs + s.durationMs);
        }
        return b;
    }

    /** -1 = left edge, +1 = right edge, 0 = middle. Generous 22dp handle zone. */
    private int edgeAt(Object target, float x) {
        float[] b = blockBounds(target);
        float w = b[1] - b[0];
        if (w < dp(32)) return 0;
        float z = Math.min(dp(22), w * 0.33f);
        if (Math.abs(x - b[0]) <= z) return -1;
        if (Math.abs(b[1] - x) <= z) return 1;
        return 0;
    }

    private Object blockAt(float x, float y) {
        if (x < headerW) return null;
        AudioClip ac = audioAt(x, y);
        if (ac != null) return ac;
        ShapeLayer sl = shapeAt(x, y);
        if (sl != null) return sl;
        TextLayer tl = textAt(x, y);
        if (tl != null) return tl;
        return clipAt(x, y);
    }

    private void snapshotDragTarget() {
        if (dragTarget instanceof Clip) {
            Clip c = (Clip) dragTarget;
            snapStart = c.startMs;
            snapDur = c.durationMs;
            snapOff = c.srcStartMs;
        } else if (dragTarget instanceof AudioClip) {
            AudioClip a = (AudioClip) dragTarget;
            snapStart = a.startMs;
            snapDur = a.durationMs;
            if (snapDur <= 0 && listener != null) {
                long nat = listener.probeNaturalMs(dragTarget);
                if (nat > 0) snapDur = nat;
            }
            snapOff = a.srcOffsetMs;
        } else if (dragTarget instanceof TextLayer) {
            TextLayer t = (TextLayer) dragTarget;
            snapStart = t.startMs;
            snapDur = t.durationMs;
            snapOff = 0;
        } else if (dragTarget instanceof ShapeLayer) {
            ShapeLayer s = (ShapeLayer) dragTarget;
            snapStart = s.startMs;
            snapDur = s.durationMs;
            snapOff = 0;
        }
    }

    private void fireBlockDrag(float x) {
        if (lastPxPerMs <= 0) return;
        long deltaMs = (long) ((x - dragStartX) / lastPxPerMs);
        long dStart = snapStart;
        long dDur = snapDur;
        long dOff = snapOff;
        if (dragEdge == 0) {
            dStart = snapTime(Math.max(0, snapStart + deltaMs), dragTarget);
        } else if (dragEdge > 0) {
            long rawEnd = snapStart + Math.max(500, snapDur + deltaMs);
            long snappedEnd = snapTime(rawEnd, dragTarget);
            dDur = Math.max(500, snappedEnd - snapStart);
        } else if (dragTarget instanceof TextLayer || dragTarget instanceof ShapeLayer) {
            long shift = Math.max(-snapStart, Math.min(snapDur - 500, deltaMs));
            long newStart = snapTime(snapStart + shift, dragTarget);
            shift = newStart - snapStart;
            dStart = snapStart + shift;
            dDur = Math.max(500, snapDur - shift);
        } else {
            long shift = Math.max(-snapOff, Math.min(snapDur - 500, deltaMs));
            dStart = Math.max(0, snapStart + shift);
            dDur = Math.max(500, snapDur - shift);
            dOff = Math.max(0, snapOff + shift);
        }
        if (dragEdge == 0) {
            dragLabel = fmtTime(dStart);
        } else {
            dragLabel = fmtDur(dDur);
        }
        if (listener != null) {
            listener.onBlockDrag(dragTarget, dragEdge, dStart, dDur, dOff);
        }
    }

    private String fmtTime(long ms) {
        long s = ms / 1000;
        long tenths = (ms % 1000) / 100;
        return (s / 60) + ":" + String.format(Locale.US, "%02d.%d", s % 60, tenths);
    }

    private String fmtDur(long ms) {
        return String.format(Locale.US, "%.1fs", ms / 1000f);
    }

    private void resetDrag() {
        dragTarget = null;
        dragging = false;
        reorderDrag = false;
        activeSnapMs = -1;
    }

    @Override
    protected void onMeasure(int widthSpec, int heightSpec) {
        int h = MeasureSpec.getSize(heightSpec);
        int minW = MeasureSpec.getSize(widthSpec);
        int contentW = minW;
        if (project != null) {
            long total = Math.max(1000, project.durationMs());
            contentW = (int) (headerW + (total / 1000f * pxPerSec) + dp(140));
        }
        setMeasuredDimension(Math.max(minW, contentW), h);
    }

    public void setZoom(float pxPerSec) {
        this.pxPerSec = Math.max(15f, Math.min(240f, pxPerSec));
        requestLayout();
        invalidate();
    }

    public float getZoom() {
        return pxPerSec;
    }

    /** Fits the entire project duration comfortably inside the given viewport width. */
    public void zoomToFit(int viewportWidthPx) {
        long total = totalMs();
        float availPx = Math.max(dp(120), viewportWidthPx - headerW - dp(48));
        float targetZoom = (availPx / Math.max(1f, total / 1000f));
        setZoom(targetZoom);
        if (listener != null) listener.onZoomChanged(pxPerSec);
    }

    private void disallowParentIntercept(boolean disallow) {
        ViewParent parent = getParent();
        if (parent != null) {
            parent.requestDisallowInterceptTouchEvent(disallow);
        }
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (project == null) return false;
        if (scaleDetector != null) {
            scaleDetector.onTouchEvent(e);
            if (scaleDetector.isInProgress()) {
                disallowParentIntercept(true);
                resetDrag();
                return true;
            }
        }

        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                downX = e.getX();
                downY = e.getY();
                downTime = System.currentTimeMillis();
                scrubbing = false;
                rulerScrub = e.getY() <= rulerH + dp(4);
                resetDrag();
                dragLabel = null;
                if (!rulerScrub && lastPxPerMs > 0) {
                    dragTarget = blockAt(e.getX(), e.getY());
                    if (dragTarget != null) {
                        dragEdge = edgeAt(dragTarget, e.getX());
                        dragStartX = e.getX();
                        snapshotDragTarget();
                        if (dragEdge != 0) {
                            // Immediately lock parent scroll when touching trim handles!
                            disallowParentIntercept(true);
                        }
                    }
                }
                if (rulerScrub) {
                    disallowParentIntercept(true);
                    seekToX(e.getX());
                } else if (dragTarget == null && e.getX() >= headerW) {
                    seekToX(e.getX());
                }
                return true;

            case MotionEvent.ACTION_MOVE:
                if (rulerScrub) {
                    disallowParentIntercept(true);
                    scrubbing = true;
                    seekToX(e.getX());
                    return true;
                }
                if (dragTarget != null && !dragging) {
                    float dx = Math.abs(e.getX() - downX);
                    float dy = Math.abs(e.getY() - downY);
                    boolean shouldStartDrag = (dragEdge != 0 && dx > dp(4))
                            || (dragEdge == 0 && (dx > dp(10) || dy > dp(10)));
                    if (shouldStartDrag) {
                        dragging = true;
                        disallowParentIntercept(true);
                        reorderDrag = dragEdge == 0
                                && dragTarget instanceof Clip
                                && !((Clip) dragTarget).pip;
                        if (listener != null) {
                            listener.onBlockDragStart(dragTarget);
                        }
                    }
                }
                if (dragging) {
                    disallowParentIntercept(true);
                    dragFingerX = e.getX();
                    dragFingerY = e.getY();
                    if (reorderDrag) {
                        dragX = e.getX();
                        invalidate();
                    } else {
                        fireBlockDrag(e.getX());
                    }
                    return true;
                }
                if (Math.abs(e.getX() - downX) > dp(10)) {
                    scrubbing = true;
                }
                if (dragTarget == null && e.getX() >= headerW) {
                    seekToX(e.getX());
                }
                return true;

            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                disallowParentIntercept(false);
                if (dragging) {
                    if (reorderDrag && dragTarget instanceof Clip && listener != null) {
                        long dropMs = xToTime(dragX);
                        listener.onVideoReorder((Clip) dragTarget, dropMs);
                    }
                    if (listener != null) {
                        listener.onBlockDragEnd();
                    }
                    resetDrag();
                    downX = -1;
                    scrubbing = false;
                    rulerScrub = false;
                    invalidate();
                    return true;
                }
                if (!scrubbing && !rulerScrub && System.currentTimeMillis() - downTime < 450) {
                    AudioClip ac = audioAt(e.getX(), e.getY());
                    if (ac != null) {
                        if (listener != null) listener.onAudioTap(ac);
                    } else {
                        ShapeLayer sl = shapeAt(e.getX(), e.getY());
                        if (sl != null) {
                            if (listener != null) listener.onShapeTap(sl);
                        } else {
                            TextLayer tl = textAt(e.getX(), e.getY());
                            if (tl != null) {
                                if (listener != null) listener.onTextTap(tl);
                            } else {
                                Clip c = clipAt(e.getX(), e.getY());
                                if (listener != null) {
                                    if (c != null) listener.onClipTap(c);
                                    else listener.onEmptyTap();
                                }
                            }
                        }
                    }
                }
                downX = -1;
                scrubbing = false;
                rulerScrub = false;
                return true;

            default:
                break;
        }
        return super.onTouchEvent(e);
    }

    private void seekToX(float x) {
        long ms = Math.min(totalMs(), xToTime(x));
        if (listener != null) listener.onSeek(ms);
        invalidate();
    }

    private AudioClip audioAt(float x, float y) {
        if (project == null || x < headerW || lastAudioH <= 0) return null;
        if (y < lastAudioTop || y > lastAudioTop + lastAudioH) return null;
        ArrayList<Integer> lanes = activeAudioLanes();
        if (lanes.isEmpty()) return null;
        float laneH = lastAudioH / lanes.size();
        int li = (int) ((y - lastAudioTop) / laneH);
        if (li < 0 || li >= lanes.size()) return null;
        int laneIdx = lanes.get(li);
        long total = totalMs();
        long ms = xToTime(x);
        for (AudioClip a : project.audioTracks) {
            if (a == null || a.type == null) continue;
            boolean inLane = false;
            for (String t : AUDIO_LANES[laneIdx]) {
                if (t.equals(a.type)) {
                    inLane = true;
                    break;
                }
            }
            if (!inLane) continue;
            long aEnd = a.durationMs > 0 ? a.startMs + a.durationMs : total;
            if (ms >= a.startMs && ms <= aEnd) return a;
        }
        return null;
    }

    private void drawVideoBlock(Canvas canvas, Clip c, int index, float x,
                                float w, float top, float h, int W, Context ctx) {
        rect.set(x + 1, top + 1, Math.min(W - 1, x + w - 1), top + h - 1);
        Bitmap th = null;
        if (thumbProvider != null && !"color".equals(c.type)) {
            try {
                th = thumbProvider.thumbFor(c);
            } catch (Exception ignored) {}
        }
        if (th != null && !th.isRecycled() && th.getWidth() > 0 && th.getHeight() > 0) {
            BitmapShader shader = new BitmapShader(th, Shader.TileMode.REPEAT, Shader.TileMode.CLAMP);
            Matrix m = new Matrix();
            float sc = rect.height() / (float) th.getHeight();
            m.setScale(sc, sc);
            m.postTranslate(rect.left, rect.top);
            shader.setLocalMatrix(m);
            // Full opacity: a leftover translucent paint made every clip after the first look dim.
            paint.setColor(0xFFFFFFFF);
            paint.setShader(shader);
            canvas.drawRoundRect(rect, dp(9), dp(9), paint);
            // Dark fade at the top and bottom only, under the labels.
            paint.setShader(new LinearGradient(0, rect.top, 0, rect.bottom,
                    new int[]{0x99000000, 0x00000000, 0x00000000, 0x80000000},
                    new float[]{0f, 0.42f, 0.6f, 1f}, Shader.TileMode.CLAMP));
            canvas.drawRoundRect(rect, dp(9), dp(9), paint);
            paint.setShader(null);
        } else {
            int baseCol = colorFor(c);
            paint.setColor(0xFFFFFFFF);
            paint.setShader(new LinearGradient(rect.left, rect.top, rect.left, rect.bottom,
                    baseCol, (baseCol & 0x00FFFFFF) | 0xCC000000, Shader.TileMode.CLAMP));
            canvas.drawRoundRect(rect, dp(7), dp(7), paint);
            paint.setShader(null);

            // Filmstrip frame dividers
            paint.setColor(0x24FFFFFF);
            paint.setStrokeWidth(dp(1));
            for (float fx = rect.left + dp(34); fx < rect.right - dp(10); fx += dp(34)) {
                canvas.drawLine(fx, rect.top + dp(3), fx, rect.bottom - dp(3), paint);
            }
        }

        if (c.pip) {
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(dp(1.8f));
            paint.setColor(0xFFFFFFFF);
            canvas.drawRoundRect(rect, dp(7), dp(7), paint);
            paint.setStyle(Paint.Style.FILL);
        }

        boolean sel = selectedClipId != null && selectedClipId.equals(c.id);
        if (sel) {
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(dp(3f));
            paint.setColor(ThemeHelper.coral());
            canvas.drawRoundRect(rect, dp(7), dp(7), paint);
            paint.setStyle(Paint.Style.FILL);
        }

        if (w > dp(22)) {
            String label = index >= 0 ? String.valueOf(index + 1) : "PIP";
            if (w > dp(64) && c.name != null && !c.name.isEmpty()) {
                String nm = c.name.length() > 10 ? c.name.substring(0, 10) + "\u2026" : c.name;
                label += " " + nm;
            }
            if (Math.abs(c.speed - 1.0) > 0.05) {
                label += " (" + String.format(Locale.US, "%.1fx", c.speed) + ")";
            }
            textPaint.setColor(0xFFFFFFFF);
            textPaint.setTextSize(dp(10));
            drawLabel(canvas, label, x + dp(8), top + dp(15));
            if (h > dp(34) && w > dp(44)) {
                textPaint.setColor(0xFFE2E8F0);
                textPaint.setTextSize(dp(9));
                String sub = fmtDur(c.durationMs);
                if (c.filter != null && !"none".equals(c.filter) && w > dp(76)) {
                    sub += " \u2022 " + UiText.tr(ctx, "vhs".equals(c.filter) ? "VHS" : "film8mm".equals(c.filter) ? "8mm"
                            : "bw".equals(c.filter) ? "B&W" : c.filter.substring(0, 1).toUpperCase(Locale.US) + c.filter.substring(1));
                }
                drawLabel(canvas, sub, x + dp(8), top + h - dp(6));
            }
        }

        if (sel) {
            drawTrimHandles(canvas, rect.left, rect.top, rect.right, rect.bottom);
        }
    }

    private void drawWaveform(Canvas canvas, AudioClip a, RectF r) {
        if (a == null || a.id == null) return;
        float[] peaks = waveCache.get(a.id);
        if (peaks == null) {
            loadWaveform(a);
            return;
        }
        if (peaks.length == 0) return;
        paint.setColor(0xFFFFFFFF);
        paint.setAlpha(105);
        float bw = r.width() / peaks.length;
        float cy = r.centerY();
        float maxH = r.height() / 2f - dp(2);
        for (int i = 0; i < peaks.length; i++) {
            float h = Math.max(dp(1), peaks[i] * maxH);
            float x = r.left + i * bw;
            canvas.drawRect(x, cy - h, x + bw * 0.68f, cy + h, paint);
        }
        paint.setAlpha(255);
    }

    private void loadWaveform(AudioClip a) {
        if (a.id == null || waveLoading.contains(a.id)) return;
        waveLoading.add(a.id);
        final String aid = a.id;
        final String src = a.src;
        new Thread(() -> {
            try {
                AudioMixer mixer = new AudioMixer();
                AudioMixer.Decoded d = mixer.decodeRange(src, 0, Long.MAX_VALUE);
                float[] peaks = new float[0];
                if (d != null && d.pcm != null && d.pcm.length > 0) {
                    int ch = Math.max(1, d.channels);
                    int frames = d.pcm.length / ch;
                    int nPeaks = 64;
                    peaks = new float[nPeaks];
                    int perPeak = Math.max(1, frames / nPeaks);
                    for (int i = 0; i < nPeaks; i++) {
                        int s0 = i * perPeak;
                        int s1 = Math.min(frames, s0 + perPeak);
                        int max = 0;
                        for (int f = s0; f < s1; f++) {
                            for (int c = 0; c < ch; c++) {
                                int v = Math.abs(d.pcm[f * ch + c]);
                                if (v > max) max = v;
                            }
                        }
                        peaks[i] = max / 32768f;
                    }
                }
                final float[] fp = peaks;
                post(() -> {
                    waveCache.put(aid, fp);
                    waveLoading.remove(aid);
                    invalidate();
                });
            } catch (Exception e) {
                post(() -> waveLoading.remove(aid));
            }
        }).start();
    }

    private void drawTrimHandles(Canvas canvas, float l, float t, float r, float b) {
        float hw = dp(7);
        float cy = (t + b) / 2f;
        float hh = Math.min(dp(22), (b - t) * 0.72f);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(0xFFFFFFFF);
        rect.set(l - hw / 2f, cy - hh / 2f, l + hw / 2f, cy + hh / 2f);
        canvas.drawRoundRect(rect, dp(3.5f), dp(3.5f), paint);
        rect.set(r - hw / 2f, cy - hh / 2f, r + hw / 2f, cy + hh / 2f);
        canvas.drawRoundRect(rect, dp(3.5f), dp(3.5f), paint);

        // Dark grip line inside each handle
        paint.setColor(0xFF0F172A);
        paint.setStrokeWidth(dp(1.2f));
        canvas.drawLine(l, cy - hh * 0.25f, l, cy + hh * 0.25f, paint);
        canvas.drawLine(r, cy - hh * 0.25f, r, cy + hh * 0.25f, paint);
    }

    private Clip clipAt(float x, float y) {
        if (project == null || x < headerW) return null;
        boolean inMain = y >= lastVideoTop && y <= lastVideoTop + lastMainH;
        boolean inPip = lastPipH > 0 && y >= lastPipTop && y <= lastPipTop + lastPipH;
        if (!inMain && !inPip) return null;
        long ms = xToTime(x);
        for (Clip c : project.clips) {
            if (c == null || c.pip != inPip) continue;
            if (ms >= c.startMs && ms <= c.startMs + c.durationMs) {
                return c;
            }
        }
        return null;
    }

    private TextLayer textAt(float x, float y) {
        if (project == null || project.textLayers == null || lastTextH <= 0 || x < headerW) {
            return null;
        }
        if (y < lastTextTop || y > lastTextTop + lastTextH) return null;
        long ms = xToTime(x);
        for (TextLayer t : project.textLayers) {
            if (t == null) continue;
            if (ms >= t.startMs && ms <= t.startMs + t.durationMs) {
                return t;
            }
        }
        return null;
    }

    private ShapeLayer shapeAt(float x, float y) {
        if (project == null || project.shapes == null || lastShapeH <= 0 || x < headerW) {
            return null;
        }
        if (y < lastShapeTop || y > lastShapeTop + lastShapeH) return null;
        long ms = xToTime(x);
        for (ShapeLayer s : project.shapes) {
            if (s == null) continue;
            if (ms >= s.startMs && ms <= s.startMs + s.durationMs) {
                return s;
            }
        }
        return null;
    }
}
