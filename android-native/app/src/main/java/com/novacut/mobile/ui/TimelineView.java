package com.novacut.mobile.ui;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.widget.OverScroller;

import com.novacut.mobile.R;
import com.novacut.mobile.audio.BuiltIn;
import com.novacut.mobile.audio.SoundFiles;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.ShapeLayer;
import com.novacut.mobile.models.TextLayer;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * The timeline, drawn like the web editor's (app/js/timeline.js): a ruler, four tracks whose names stay
 * in place, and a playhead that moves over them.
 *
 * <ul>
 *   <li>Drag along the ruler to move the playhead; tap an empty place to put it there.</li>
 *   <li>Drag the tracks sideways to see more of the project, pinch to zoom.</li>
 *   <li>Tap a block to select it, then drag its ends to trim it, or all of it to move it.</li>
 *   <li>Touch and hold any block to move it, or to change the order of clips.</li>
 *   <li>Tap a track's name to hide or mute the track.</li>
 * </ul>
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
        /** The user took hold of the timeline: playback should stop. */
        default void onScrubStart() {}
        /** The invitation in a project without clips. */
        default void onAddMedia() {}
        /** The mark of the transition into {@code clip}. */
        default void onTransitionTap(Clip clip) {}
        /** A track was hidden or shown: see {@link #isHidden}. */
        default void onTracksChanged() {}
    }

    public interface ThumbProvider {
        /** A small square frame of the clip's source at {@code srcMs}, or null while it loads. */
        Bitmap thumbAt(Clip c, long srcMs);
    }

    public static final int VIDEO = 0, TEXT = 1, SHAPE = 2, AUDIO = 3;
    private static final int[] LANE_COLORS = {Tokens.ACCENT, Tokens.BLOCK_TEXT, Tokens.BLOCK_SHAPE, Tokens.BLOCK_AUDIO};
    private static final int[] STEPS = {1, 2, 5, 10, 15, 30, 60, 120, 300, 600};
    private static final int IDLE = 0, PENDING = 1, SCRUB = 2, TRIM = 3, MOVE = 4, PAN = 5;
    private static final float ZOOM = 64, ZOOM_MIN = 2, ZOOM_MAX = 200;
    /** One waveform bar per this many milliseconds of sound. */
    private static final int WAVE_MS = 40;

    private Project project;
    private TimeSource timeSource;
    private TimelineListener listener;
    private ThumbProvider thumbs;
    private String selClip, selAudio, selText, selShape;
    private final boolean[] hidden = new boolean[4];
    private boolean snapping = true;

    private final Tokens t;
    private final float density;
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint text = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
    private final RectF r = new RectF();
    private final RectF tile = new RectF();
    private final Rect src = new Rect();
    private final Path path = new Path();
    private final Map<String, float[]> waves = new HashMap<>();
    private final Set<String> wavesLoading = new HashSet<>();

    /** Zoom in dp per second. */
    private float zoom = ZOOM;
    private float scrollX;
    private final OverScroller scroller;
    private final ScaleGestureDetector scale;
    private VelocityTracker velocity;
    private final int slop;

    private int mode = IDLE;
    private float downX, downY, lastX, downScroll;
    private Object target;
    private int edge;
    private boolean dragStarted;
    private long baseStart, baseDur, baseOff;
    private long snapMs = -1;

    private final Runnable longPress = () -> {
        if (mode != PENDING) return;
        Object b = blockAt(downX, downY);
        if (b == null) return;
        target = b;
        edge = 0;
        mode = MOVE;
        performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
        getParent().requestDisallowInterceptTouchEvent(true);
        beginDrag();
        invalidate();
    };

    public TimelineView(Context ctx) {
        super(ctx);
        t = Tokens.of(ctx);
        density = getResources().getDisplayMetrics().density;
        slop = ViewConfiguration.get(ctx).getScaledTouchSlop();
        scroller = new OverScroller(ctx);
        scale = new ScaleGestureDetector(ctx, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
            @Override
            public boolean onScale(ScaleGestureDetector d) {
                zoomTo(zoom * d.getScaleFactor(), d.getFocusX());
                return true;
            }
        });
        setLayoutDirection(LAYOUT_DIRECTION_LTR); // time runs from left to right in every language
        setHapticFeedbackEnabled(true);
        setContentDescription(ctx.getString(R.string.timelineLabel));
    }

    @Override
    protected void onMeasure(int w, int h) {
        setMeasuredDimension(MeasureSpec.getSize(w), Math.round(dp(Tokens.TL_HEIGHT)));
    }

    // ---------------------------------------------------------------- state

    public void setSelectedClipId(String id) {
        selClip = id;
        invalidate();
    }

    public void setSelectedAudioId(String id) {
        selAudio = id;
        invalidate();
    }

    public void setSelectedTextId(String id) {
        selText = id;
        invalidate();
    }

    public void setSelectedShapeId(String id) {
        selShape = id;
        invalidate();
    }

    public void setThumbProvider(ThumbProvider p) {
        thumbs = p;
    }

    public void setProject(Project p) {
        project = p;
        scrollTo(scrollX);
        invalidate();
    }

    public void setTimeSource(TimeSource ts) {
        timeSource = ts;
        invalidate();
    }

    public void setListener(TimelineListener l) {
        listener = l;
    }

    /** Playback started or stopped, or the playhead was moved by something else. */
    public void sync() {
        if (mode == IDLE && getWidth() > 0) follow();
        invalidate();
    }

    public void setSnapping(boolean on) {
        snapping = on;
    }

    public boolean isSnapping() {
        return snapping;
    }

    public boolean isHidden(int track) {
        return hidden[track];
    }

    /** Takes over what the user set in a timeline that this one replaces. */
    void like(TimelineView old) {
        zoom = old.zoom;
        scrollX = old.scrollX;
        snapping = old.snapping;
        System.arraycopy(old.hidden, 0, hidden, 0, hidden.length);
    }

    /** Zooms around the playhead. */
    public void zoomBy(float factor) {
        zoomTo(zoom * factor, Math.max(dp(Tokens.TL_HEADER), Math.min(getWidth() - dp(24), x(now()))));
    }

    /** Shows all of the project. */
    public void fit() {
        if (project == null) return;
        float room = Math.max(120, getWidth() / density - Tokens.TL_HEADER - 60);
        zoom = Math.max(ZOOM_MIN, Math.min(180, room / Math.max(0.5f, project.durationMs() / 1000f)));
        scrollX = 0;
        invalidate();
    }

    private void zoomTo(float to, float aroundX) {
        long at = Math.round((aroundX - dp(Tokens.TL_HEADER) + scrollX) / pxPerMs());
        zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, to));
        scrollTo(dp(Tokens.TL_HEADER) + at * pxPerMs() - aroundX);
        invalidate();
    }

    // ------------------------------------------------------------- geometry

    private float dp(float v) {
        return v * density;
    }

    private float pxPerMs() {
        return dp(zoom) / 1000f;
    }

    private long now() {
        return timeSource != null ? timeSource.getTimeMs() : 0;
    }

    private float x(long ms) {
        return dp(Tokens.TL_HEADER) + ms * pxPerMs() - scrollX;
    }

    private long ms(float x) {
        return Math.max(0, Math.round((x - dp(Tokens.TL_HEADER) + scrollX) / pxPerMs()));
    }

    private void scrollTo(float to) {
        float end = project == null || getWidth() == 0 ? to
                : dp(Tokens.TL_HEADER) + project.durationMs() * pxPerMs() + dp(180) - getWidth();
        scrollX = Math.max(0, Math.min(Math.max(0, end), to));
    }

    /** Keeps the playhead on the screen. */
    private void follow() {
        float at = x(now());
        if (at < dp(Tokens.TL_HEADER) || at > getWidth() - dp(24)) scrollTo(now() * pxPerMs() - dp(40));
    }

    private float top(int lane) {
        return dp(Tokens.TL_LANES[lane][0] + 1);
    }

    private float height(int lane) {
        return dp(Tokens.TL_LANES[lane][1] - 2);
    }

    private static int laneOf(Object o) {
        return o instanceof Clip ? VIDEO : o instanceof TextLayer ? TEXT : o instanceof ShapeLayer ? SHAPE : AUDIO;
    }

    private long startOf(Object o) {
        return o instanceof Clip ? ((Clip) o).startMs : o instanceof TextLayer ? ((TextLayer) o).startMs
                : o instanceof ShapeLayer ? ((ShapeLayer) o).startMs : ((AudioClip) o).startMs;
    }

    private long durOf(Object o) {
        if (o instanceof Clip) return ((Clip) o).durationMs;
        if (o instanceof TextLayer) return ((TextLayer) o).durationMs;
        if (o instanceof ShapeLayer) return ((ShapeLayer) o).durationMs;
        AudioClip a = (AudioClip) o;
        if (a.durationMs > 0) return a.durationMs;
        long natural = listener != null ? listener.probeNaturalMs(a) : 0;
        return natural > 0 ? natural : Math.max(500, project.durationMs() - a.startMs);
    }

    private static boolean isMain(Object o) {
        return o instanceof Clip && !((Clip) o).pip;
    }

    private Object selected() {
        if (project == null) return null;
        if (selClip != null) for (Clip c : project.clips) if (c != null && selClip.equals(c.id)) return c;
        if (selText != null) for (TextLayer x : project.textLayers) if (x != null && selText.equals(x.id)) return x;
        if (selAudio != null) for (AudioClip a : project.audioTracks) if (a != null && selAudio.equals(a.id)) return a;
        if (selShape != null && project.shapes != null) {
            for (ShapeLayer s : project.shapes) if (s != null && selShape.equals(s.id)) return s;
        }
        return null;
    }

    /** The blocks of a track in the order they are drawn: short ones lie on top of long ones, and overlays on clips. */
    private List<Object> itemsIn(int lane) {
        List<Object> out = new ArrayList<>();
        List<?> all = lane == VIDEO ? project.clips : lane == TEXT ? project.textLayers : lane == SHAPE ? project.shapes
                : project.audioTracks;
        if (all != null) for (Object o : all) if (o != null) out.add(o);
        out.sort((a, b) -> isMain(a) != isMain(b) ? (isMain(a) ? -1 : 1) : isMain(a) ? 0 : Long.compare(durOf(b), durOf(a)));
        return out;
    }

    private int laneAt(float py) {
        for (int i = 0; i < 4; i++) if (py >= top(i) - dp(1) && py <= top(i) + height(i) + dp(1)) return i;
        return -1;
    }

    /** The block under a finger. Tapping again reaches the one that the selected block covers. */
    private Object blockAt(float px, float py) {
        int lane = laneAt(py);
        if (lane < 0 || px < dp(Tokens.TL_HEADER)) return null;
        Object hit = null, sel = selected();
        for (Object o : itemsIn(lane)) {
            float a = x(startOf(o));
            if (px >= a && px <= a + Math.max(dp(16), durOf(o) * pxPerMs()) && (o != sel || hit == null)) hit = o;
        }
        return hit;
    }

    /** -1 / +1 when the finger is on the left / right end of the selected block, 0 when it is on the rest of it. */
    private Integer partOfSelected(float px, float py) {
        Object o = selected();
        if (o == null || laneAt(py) != laneOf(o) || px < dp(Tokens.TL_HEADER)) return null;
        float a = x(startOf(o)), b = a + Math.max(dp(16), durOf(o) * pxPerMs());
        float in = Math.min(dp(12), Math.max(dp(4), (b - a) / 4)), out = dp(16);
        if (px < a - out || px > b + out) return null;
        return px - a <= in ? -1 : b - px <= in ? 1 : 0;
    }

    // -------------------------------------------------------------- drawing

    @Override
    protected void onDraw(Canvas c) {
        if (project == null || getWidth() == 0) return;
        boolean playing = timeSource != null && timeSource.isPlaying();
        if (playing && mode == IDLE) follow();
        float w = getWidth(), h = getHeight(), names = dp(Tokens.TL_HEADER), ruler = dp(Tokens.TL_RULER);
        c.clipRect(0, 0, w, h); // the page does not clip what is in it
        c.drawColor(t.tlBg);
        fill.setColor(t.tlRuler);
        c.drawRect(0, 0, w, ruler, fill);
        for (int i = 0; i < 4; i++) {
            fill.setColor(hidden[i] ? t.tlLaneOff : t.tlLane);
            c.drawRect(names, top(i) - dp(2), w, top(i) + height(i) + dp(2), fill);
        }

        c.save();
        c.clipRect(names, 0, w, h);
        drawRuler(c, w, ruler);
        if (project.clips.isEmpty()) drawInvitation(c, w);
        boolean reorder = mode == MOVE && isMain(target);
        for (int i = 0; i < 4; i++) {
            for (Object o : itemsIn(i)) if (!reorder || o != target) drawBlock(c, i, o, 0);
            if (i == VIDEO) drawTransitions(c, w);
        }
        if (reorder) {
            drawBlock(c, VIDEO, target, lastX - downX);
            drawDropMark(c);
        }
        if (snapMs >= 0) {
            line.setColor(Tokens.ACCENT);
            line.setStrokeWidth(dp(1.8f));
            c.drawLine(x(snapMs), ruler, x(snapMs), h, line);
        }
        drawPlayhead(c, h);
        c.restore();
        drawNames(c, w, h);
        if (playing) postInvalidateOnAnimation();
    }

    private void drawRuler(Canvas c, float w, float ruler) {
        int step = STEPS[STEPS.length - 1];
        for (int s : STEPS) {
            if (s * zoom >= 56) {
                step = s;
                break;
            }
        }
        int tick = step >= 5 ? step / 5 : 1;
        text.setTypeface(ThemeHelper.font(Ui.MONO));
        text.setTextSize(dp(12));
        text.setColor(t.tlText2);
        line.setColor(t.tlTick);
        line.setStrokeWidth(dp(1));
        for (long s = Math.max(0, ms(dp(Tokens.TL_HEADER)) / 1000 / step * step - step); x(s * 1000) < w; s += tick) {
            float at = x(s * 1000);
            boolean major = s % step == 0;
            c.drawLine(at, dp(major ? 8 : 19), at, ruler, line);
            if (major) c.drawText(String.format(Locale.US, "%d:%02d", s / 60, s % 60), at + dp(4), dp(16), text);
        }
        if (project.markers == null) return;
        fill.setColor(Tokens.ACCENT);
        for (Long m : project.markers) if (m != null) diamond(c, x(m), dp(11), dp(5), dp(7));
    }

    private void diamond(Canvas c, float cx, float cy, float rx, float ry) {
        path.reset();
        path.moveTo(cx, cy - ry);
        path.lineTo(cx + rx, cy);
        path.lineTo(cx, cy + ry);
        path.lineTo(cx - rx, cy);
        path.close();
        c.drawPath(path, fill);
    }

    /** In a project without clips: tap here to add some. */
    private void drawInvitation(Canvas c, float w) {
        float left = Math.max(x(0), dp(Tokens.TL_HEADER)) + dp(1);
        r.set(left, top(VIDEO), w - dp(8), top(VIDEO) + height(VIDEO));
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeWidth(dp(1));
        line.setColor(t.lineStrong);
        line.setPathEffect(new android.graphics.DashPathEffect(new float[]{dp(4), dp(3)}, 0));
        c.drawRoundRect(r, dp(6), dp(6), line);
        line.setPathEffect(null);
        line.setStyle(Paint.Style.FILL);
        label(t.tlText2);
        String s = I18n.t(getContext(), "Tap to add photos and videos",
                "\u05D4\u05E7\u05D9\u05E9\u05D5 \u05DC\u05D4\u05D5\u05E1\u05E4\u05EA \u05EA\u05DE\u05D5\u05E0\u05D5\u05EA \u05D5\u05E1\u05E8\u05D8\u05D5\u05E0\u05D9\u05DD",
                "Toca para a\u00F1adir fotos y videos", "Touchez pour ajouter photos et vid\u00E9os",
                "Tippen, um Fotos und Videos hinzuzuf\u00FCgen");
        c.drawText(s, r.left + dp(12), r.centerY() + dp(4), text);
    }

    private void label(int color) {
        text.setTypeface(ThemeHelper.font(Ui.SEMI));
        text.setTextSize(dp(12));
        text.setColor(color);
    }

    private void drawBlock(Canvas c, int lane, Object o, float dx) {
        float left = x(startOf(o)) + dx, w = Math.max(dp(16), durOf(o) * pxPerMs());
        if (left + w < dp(Tokens.TL_HEADER) - dp(20) || left > getWidth() + dp(20)) return;
        float top = top(lane), h = height(lane), rad = dp(6);
        r.set(left + dp(1), top, left + w - dp(1), top + h);
        fill.setColor(colorOf(o));
        c.drawRoundRect(r, rad, rad, fill);
        c.save();
        path.reset();
        path.addRoundRect(r, rad, rad, Path.Direction.CW);
        c.clipPath(path);
        if (o instanceof AudioClip) {
            drawWave(c, (AudioClip) o, left, w, top, h);
            drawFades(c, (AudioClip) o, left, w, top, h);
        } else if (o instanceof Clip) {
            drawStrip(c, (Clip) o, left, w, top, h);
        }
        // The name stays readable when the start of a long block is scrolled away.
        float at = Math.max(left + dp(8), Math.min(Math.max(left + dp(10), dp(Tokens.TL_HEADER + 8)), left + w - dp(24)));
        label(0xFFFFFFFF);
        c.drawText(nameOf(o), at, o instanceof Clip ? top + dp(21) : top + h / 2 + dp(4), text);
        if (o instanceof Clip) {
            text.setTypeface(ThemeHelper.font(Ui.MONO));
            text.setColor(0xD9FFFFFF);
            c.drawText(details((Clip) o), at, top + dp(39), text);
        }
        c.restore();
        if (o instanceof Clip) drawKeyframes(c, (Clip) o, left, w, top + h - dp(8));
        if (o != selected()) return;
        line.setStyle(Paint.Style.STROKE);
        line.setColor(Tokens.ACCENT);
        line.setStrokeWidth(dp(2.5f));
        c.drawRoundRect(r, rad, rad, line);
        line.setStyle(Paint.Style.FILL);
        fill.setColor(Tokens.ACCENT);
        for (float side : new float[]{left - dp(2), left + w - dp(5)}) {
            tile.set(side, top + h * 0.16f, side + dp(7), top + h * 0.84f);
            c.drawRoundRect(tile, dp(3), dp(3), fill);
        }
    }

    /** A small diamond where a clip has a keyframe. */
    private void drawKeyframes(Canvas c, Clip k, float left, float w, float y) {
        if (w < dp(12)) return;
        for (Clip.Pose key : k.keyframes) {
            float at = Math.max(left + dp(6), Math.min(left + w - dp(6), left + Math.min(key.t, k.durationMs) * pxPerMs()));
            fill.setColor(0xFFFFFFFF);
            diamond(c, at, y, dp(4.25f), dp(4.25f));
            line.setStyle(Paint.Style.STROKE);
            line.setColor(Tokens.ACCENT);
            line.setStrokeWidth(dp(1.5f));
            c.drawPath(path, line);
            line.setStyle(Paint.Style.FILL);
        }
    }

    private String details(Clip k) {
        String filter = k.filter == null || "none".equals(k.filter) ? "" : " \u2022 " + Names.filter(getContext(), k.filter);
        return String.format(Locale.US, "%.1fs \u2022 %sx%s", k.durationMs / 1000f, Names.number(k.speed), filter);
    }

    private static int colorOf(Object o) {
        if (o instanceof Clip) return ((Clip) o).pip ? Tokens.BLOCK_PIP : Tokens.BLOCK_VIDEO;
        if (o instanceof TextLayer) return Tokens.BLOCK_TEXT;
        if (o instanceof ShapeLayer) return Tokens.BLOCK_SHAPE;
        AudioClip a = (AudioClip) o;
        return a.muted ? Tokens.BLOCK_OFF : "sfx".equals(a.type) ? Tokens.BLOCK_SFX : Tokens.BLOCK_AUDIO;
    }

    private String nameOf(Object o) {
        if (o instanceof Clip) return (((Clip) o).pip ? "PIP \u00B7 " : "") + Names.clip(getContext(), (Clip) o);
        if (o instanceof ShapeLayer) return Names.shape(getContext(), ((ShapeLayer) o).shape);
        if (o instanceof AudioClip) return Names.audio(getContext(), (AudioClip) o);
        String s = ((TextLayer) o).text;
        return s == null || s.isEmpty() ? getContext().getString(R.string.shelfText) : s.replace('\n', ' ');
    }

    /** Small pictures along the clip, darker at the top where its name is. */
    private void drawStrip(Canvas c, Clip k, float left, float w, float top, float h) {
        if ("color".equals(k.type)) {
            fill.setColor(parseColor(k.src));
            c.drawRect(left, top, left + w, top + h, fill);
        } else if (thumbs != null) {
            float side = Math.max(dp(26), h * project.outW / Math.max(1, project.outH));
            fill.setColor(0xFFFFFFFF);
            for (int i = Math.max(0, (int) ((dp(Tokens.TL_HEADER) - left) / side)); left + i * side < Math.min(left + w, getWidth()); i++) {
                double local = Math.min(k.durationMs, (i + 0.5) * side / pxPerMs());
                if (k.reversed) local = k.durationMs - local;
                long at = k.srcStartMs + (k.freezeFrame ? 0 : Math.round(local * Math.max(0.1, k.speed)));
                Bitmap b = thumbs.thumbAt(k, at);
                if (b == null || b.isRecycled()) continue;
                float fit = Math.max(side / b.getWidth(), h / b.getHeight());
                int sw = Math.round(side / fit), sh = Math.round(h / fit), sx = (b.getWidth() - sw) / 2, sy = (b.getHeight() - sh) / 2;
                src.set(sx, sy, sx + sw, sy + sh);
                tile.set(left + i * side, top, left + (i + 1) * side, top + h);
                c.drawBitmap(b, src, tile, fill);
            }
        }
        fill.setColor(0xFFFFFFFF);
        fill.setShader(new LinearGradient(0, top, 0, top + h, 0xB8000000, 0x4D000000, Shader.TileMode.CLAMP));
        c.drawRect(left, top, left + w, top + h, fill);
        fill.setShader(null);
    }

    private void drawWave(Canvas c, AudioClip a, float left, float w, float top, float h) {
        float[] p = waves.get(a.src);
        if (p == null) {
            loadWave(a.src);
            return;
        }
        fill.setColor(0x57FFFFFF);
        for (int i = Math.max(0, (int) ((dp(Tokens.TL_HEADER) - left) / dp(4))); left + i * dp(4) < Math.min(left + w, getWidth()); i++) {
            int at = (int) ((a.srcOffsetMs + i * dp(4) / pxPerMs()) / WAVE_MS);
            // A sound that is longer than its file begins again.
            float bar = Math.max(dp(2), (p.length > 0 ? Math.min(1, p[at % p.length]) : 0) * (h - dp(6)));
            c.drawRect(left + i * dp(4), top + (h - bar) / 2, left + i * dp(4) + dp(2.2f), top + (h + bar) / 2, fill);
        }
    }

    /** The slopes of a sound that fades in or out. */
    private void drawFades(Canvas c, AudioClip a, float left, float w, float top, float h) {
        fill.setColor(0x61000000);
        for (int side = 0; side < 2; side++) {
            float len = Math.min(w, (side == 0 ? a.fadeInMs : a.fadeOutMs) * pxPerMs());
            if (len <= 0) continue;
            float from = side == 0 ? left : left + w;
            path.reset();
            path.moveTo(from, top);
            path.lineTo(side == 0 ? from + len : from - len, top);
            path.lineTo(from, top + h);
            path.close();
            c.drawPath(path, fill);
        }
    }

    private static boolean hasTransition(Clip k) {
        return !k.pip && k.startMs > 0 && k.transitionIn != null && !"none".equals(k.transitionIn);
    }

    private void drawTransitions(Canvas c, float w) {
        fill.setColor(Tokens.ACCENT);
        for (Clip k : project.clips) if (k != null && hasTransition(k)) diamond(c, x(k.startMs), dp(59), dp(9), dp(9));
    }

    private void drawDropMark(Canvas c) {
        long at = ms(lastX), mark = 0;
        for (Clip k : project.clips) if (k != null && !k.pip && k != target && at >= k.startMs + k.durationMs / 2) mark = k.endMs();
        fill.setColor(Tokens.ACCENT);
        tile.set(x(mark) - dp(2), top(VIDEO) - dp(4), x(mark) + dp(2), top(VIDEO) + height(VIDEO) + dp(4));
        c.drawRoundRect(tile, dp(2), dp(2), fill);
    }

    private void drawPlayhead(Canvas c, float h) {
        float at = x(now());
        line.setColor(t.tlPlayhead);
        line.setStrokeWidth(dp(2.2f));
        c.drawLine(at, 0, at, h, line);
        fill.setColor(Tokens.ACCENT);
        path.reset();
        path.moveTo(at - dp(7), 0);
        path.lineTo(at + dp(7), 0);
        path.lineTo(at + dp(7), dp(10));
        path.lineTo(at, dp(16));
        path.lineTo(at - dp(7), dp(10));
        path.close();
        c.drawPath(path, fill);
    }

    /** The names of the tracks, each with the color of its blocks. */
    private void drawNames(Canvas c, float w, float h) {
        float names = dp(Tokens.TL_HEADER), room = names - dp(26);
        fill.setColor(t.tlHeader);
        c.drawRect(0, 0, names, h, fill);
        fill.setColor(t.tlLine);
        c.drawRect(names - dp(1), 0, names, h, fill);
        c.drawRect(0, dp(Tokens.TL_RULER), w, dp(Tokens.TL_RULER + 1), fill);
        int[] labels = {R.string.laneVideo, R.string.shelfText, R.string.laneShapes, R.string.shelfAudio};
        for (int i = 0; i < 4; i++) {
            float top = dp(Tokens.TL_LANES[i][0]), lane = dp(Tokens.TL_LANES[i][1]);
            fill.setColor(hidden[i] ? t.tlTick : LANE_COLORS[i]);
            tile.set(dp(8), top + dp(7), dp(11), top + lane - dp(7));
            c.drawRoundRect(tile, dp(1.5f), dp(1.5f), fill);
            label(hidden[i] ? t.tlOff : t.tlText);
            String s = getContext().getString(labels[i]);
            float width = text.measureText(s);
            if (width > room) text.setTextScaleX(room / width);
            c.drawText(s, dp(18), top + lane / 2 + dp(4), text);
            text.setTextScaleX(1);
            if (!hidden[i]) continue;
            fill.setColor(t.tlOff);
            c.drawRect(dp(18), top + lane / 2, dp(18) + Math.min(room, width), top + lane / 2 + dp(1.5f), fill);
        }
    }

    private static int parseColor(String s) {
        try {
            return android.graphics.Color.parseColor(s);
        } catch (Exception e) {
            return 0xFF6366F1;
        }
    }

    private void loadWave(String src) {
        if (src == null || !wavesLoading.add(src)) return;
        new Thread(() -> {
            // It reads whole songs: playback comes first.
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND);
            float[] peaks = new float[0];
            try {
                peaks = SoundFiles.peaks(BuiltIn.is(src) ? BuiltIn.file(src).getPath() : src, 0, 0, WAVE_MS);
            } catch (Exception ignored) {
                // No waveform; the block is still usable.
            }
            final float[] out = peaks;
            post(() -> {
                waves.put(src, out);
                invalidate();
            });
        }, "novacut-wave").start();
    }

    // -------------------------------------------------------------- gestures

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (project == null) return false;
        if (velocity == null) velocity = VelocityTracker.obtain();
        velocity.addMovement(e);
        scale.onTouchEvent(e);
        if (scale.isInProgress() || e.getPointerCount() > 1) {
            removeCallbacks(longPress);
            getParent().requestDisallowInterceptTouchEvent(true);
            if (mode == PENDING || mode == PAN || mode == SCRUB) mode = IDLE;
            return true;
        }
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                scroller.forceFinished(true);
                downX = lastX = e.getX();
                downY = e.getY();
                downScroll = scrollX;
                dragStarted = false;
                target = null;
                if (downY <= dp(Tokens.TL_RULER + 4) && downX >= dp(Tokens.TL_HEADER)) {
                    // Drags up and down scroll the page, except here.
                    getParent().requestDisallowInterceptTouchEvent(true);
                    mode = SCRUB;
                    if (listener != null) listener.onScrubStart();
                    seek(ms(downX));
                    return true;
                }
                mode = PENDING;
                postDelayed(longPress, ViewConfiguration.getLongPressTimeout());
                return true;
            case MotionEvent.ACTION_MOVE:
                lastX = e.getX();
                float dx = lastX - downX;
                if (mode == PENDING && Math.abs(dx) > slop && Math.abs(dx) > Math.abs(e.getY() - downY)) {
                    removeCallbacks(longPress);
                    getParent().requestDisallowInterceptTouchEvent(true);
                    Integer part = partOfSelected(downX, downY);
                    boolean movable = part != null && (part != 0 || !isMain(selected()));
                    mode = !movable ? PAN : part != 0 ? TRIM : MOVE;
                    if (movable) {
                        target = selected();
                        edge = part;
                        beginDrag();
                    }
                }
                if (mode == SCRUB) seek(ms(Math.max(dp(Tokens.TL_HEADER), lastX)));
                else if (mode == PAN) {
                    scrollTo(downScroll - dx);
                    invalidate();
                } else if (mode == TRIM || mode == MOVE) {
                    if (isMain(target) && mode == MOVE) invalidate();
                    else drag(dx);
                }
                return true;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                removeCallbacks(longPress);
                boolean up = e.getActionMasked() == MotionEvent.ACTION_UP;
                if (mode == PENDING && up) tap(e.getX(), e.getY());
                else if (mode == PAN && up) {
                    velocity.computeCurrentVelocity(1000);
                    int v = (int) -velocity.getXVelocity();
                    if (Math.abs(v) > dp(120)) {
                        scroller.fling(Math.round(scrollX), 0, v, 0, 0, Integer.MAX_VALUE, 0, 0);
                        postInvalidateOnAnimation();
                    }
                } else if ((mode == TRIM || mode == MOVE) && dragStarted && listener != null) {
                    if (mode == MOVE && isMain(target)) listener.onVideoReorder((Clip) target, ms(lastX));
                    listener.onBlockDragEnd();
                }
                mode = IDLE;
                target = null;
                snapMs = -1;
                velocity.recycle();
                velocity = null;
                invalidate();
                return true;
            default:
                return true;
        }
    }

    @Override
    public void computeScroll() {
        if (scroller.computeScrollOffset() && mode == IDLE) {
            float before = scrollX;
            scrollTo(scroller.getCurrX());
            if (scrollX == before && scroller.getCurrX() != Math.round(before)) scroller.forceFinished(true);
            postInvalidateOnAnimation();
        }
    }

    private void seek(long at) {
        if (listener != null) listener.onSeek(Math.max(0, Math.min(project.durationMs(), snap(at, false))));
        invalidate();
    }

    private void tap(float px, float py) {
        if (listener == null) return;
        int lane = laneAt(py);
        if (px < dp(Tokens.TL_HEADER)) {
            if (lane < 0) return;
            hidden[lane] = !hidden[lane];
            listener.onTracksChanged();
            invalidate();
            return;
        }
        if (lane == VIDEO && project.clips.isEmpty()) {
            listener.onAddMedia();
            return;
        }
        if (lane == VIDEO) {
            for (Clip k : project.clips) {
                if (k != null && hasTransition(k) && Math.abs(px - x(k.startMs)) < dp(14)) {
                    listener.onTransitionTap(k);
                    return;
                }
            }
        }
        Object b = blockAt(px, py);
        if (b instanceof Clip) listener.onClipTap((Clip) b);
        else if (b instanceof AudioClip) listener.onAudioTap((AudioClip) b);
        else if (b instanceof TextLayer) listener.onTextTap((TextLayer) b);
        else if (b instanceof ShapeLayer) listener.onShapeTap((ShapeLayer) b);
        else {
            listener.onScrubStart();
            seek(ms(px));
        }
    }

    private void beginDrag() {
        dragStarted = true;
        baseStart = startOf(target);
        baseDur = durOf(target);
        baseOff = target instanceof Clip ? ((Clip) target).srcStartMs
                : target instanceof AudioClip ? ((AudioClip) target).srcOffsetMs : 0;
        if (listener != null) {
            listener.onScrubStart();
            listener.onBlockDragStart(target);
        }
    }

    private void drag(float dx) {
        long d = Math.round(dx / pxPerMs());
        long start = baseStart, dur = baseDur, off = baseOff;
        // How much further the file goes on beyond each edge, and how fast it plays.
        double pace = 1;
        boolean backwards = false;
        long roomBefore = Long.MAX_VALUE / 4, roomAfter = roomBefore;
        boolean hasSource = target instanceof AudioClip || (target instanceof Clip && !isStill(target));
        if (hasSource && edge != 0) {
            if (target instanceof Clip) {
                pace = ((Clip) target).speed > 0 ? ((Clip) target).speed : 1;
                backwards = ((Clip) target).reversed;
            }
            long file = listener == null ? 0 : listener.probeNaturalMs(target);
            long before = Math.round(baseOff / pace);
            // Sounds begin again when their file is over, so only pictures end with it.
            long after = file > 0 && target instanceof Clip ? Math.max(0, Math.round((file - baseOff) / pace) - baseDur) : roomAfter;
            roomBefore = backwards ? after : before;
            roomAfter = backwards ? before : after;
        }
        if (edge == 0) {
            start = snap(Math.max(0, baseStart + d), true);
        } else if (edge > 0) {
            dur = Math.max(300, snap(baseStart + Math.max(300, baseDur + d), true) - baseStart);
            dur = Math.min(dur, baseDur + roomAfter);
            if (hasSource && backwards) off = Math.max(0, baseOff + Math.round((baseDur - dur) * pace));
        } else {
            long lo = hasSource ? -roomBefore : -baseStart;
            if (isMain(target) && isStill(target)) lo = -600_000;
            long shift = Math.max(lo, Math.min(baseDur - 300, d));
            if (!isMain(target)) shift = Math.max(shift, -baseStart);
            start = Math.max(0, baseStart + shift);
            dur = baseDur - shift;
            if (hasSource && !backwards) off = Math.max(0, baseOff + Math.round(shift * pace));
        }
        if (listener != null) listener.onBlockDrag(target, edge, start, dur, off);
        invalidate();
    }

    /** Photos, scenes and frozen pictures have no source position, so they can be stretched freely. */
    private static boolean isStill(Object o) {
        return o instanceof Clip && (!"video".equals(((Clip) o).type) || ((Clip) o).freezeFrame);
    }

    /** Sticks to the start, the playhead, markers and the edges of other clips. */
    private long snap(long at, boolean toPlayhead) {
        long before = snapMs;
        snapMs = -1;
        if (!snapping) return at;
        long best = at, dist = Math.max(45, Math.round(8 / zoom * 1000));
        List<Long> points = new ArrayList<>();
        points.add(0L);
        if (toPlayhead) points.add(now()); // the playhead can't stick to itself
        if (project.markers != null) points.addAll(project.markers);
        for (Clip k : project.clips) {
            if (k == null || k == target) continue;
            points.add(k.startMs);
            points.add(k.endMs());
        }
        for (Long p : points) {
            if (p != null && Math.abs(at - p) <= dist) {
                dist = Math.abs(at - p) - 1;
                best = p;
                snapMs = p;
            }
        }
        if (snapMs >= 0 && snapMs != before) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        return best;
    }

    @Override
    protected void onDetachedFromWindow() {
        removeCallbacks(longPress);
        super.onDetachedFromWindow();
    }
}
