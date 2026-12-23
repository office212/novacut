package com.novacut.mobile.ui;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.widget.OverScroller;

import com.novacut.mobile.R;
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
 * The editing timeline. The playhead stays in the middle and the project slides under it.
 *
 * <ul>
 *   <li>Drag to scrub (with momentum), pinch to zoom.</li>
 *   <li>Tap a block to select it, then pull its white handles to trim.</li>
 *   <li>Touch and hold a block to move it or change the order of clips.</li>
 *   <li>Tap the button between two clips to choose a transition.</li>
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
        void onEmptyTap();
        /** The user took hold of the timeline: playback should stop. */
        default void onScrubStart() {}
        default void onAddMedia() {}
        default void onAddAudio() {}
        default void onAddText() {}
        /** The button on the cut before {@code clip}. */
        default void onTransitionTap(Clip clip) {}
    }

    public interface ThumbProvider {
        /** A small square frame of the clip's source at {@code srcMs}, or null while it loads. */
        Bitmap thumbAt(Clip c, long srcMs);
    }

    private static final int MAIN = 0, PIP = 1, TEXT = 2, SHAPE = 3, MUSIC = 4, VOICE = 5, SFX = 6,
            ADD_AUDIO = 7, ADD_TEXT = 8;
    private static final int IDLE = 0, PENDING = 1, SCRUB = 2, TRIM = 3, MOVE = 4, VSCROLL = 5;

    private static final class Lane {
        final int kind;
        final float h;
        float top;

        Lane(int kind, float h) {
            this.kind = kind;
            this.h = h;
        }
    }

    private Project project;
    private TimeSource timeSource;
    private TimelineListener listener;
    private ThumbProvider thumbs;
    private String selClip, selAudio, selText, selShape;

    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint text = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
    private final RectF r = new RectF();
    private final RectF tile = new RectF();
    private final Rect srcRect = new Rect();
    private final Path clip = new Path();
    private final List<Lane> lanes = new ArrayList<>();
    private final Map<String, float[]> waves = new HashMap<>();
    private final Set<String> wavesLoading = new HashSet<>();
    private final Map<Integer, Drawable> icons = new HashMap<>();

    /** Zoom in dp per second. */
    private float zoom = 54f;
    private float scrollY, contentH;
    private final OverScroller scroller;
    private final ScaleGestureDetector scale;
    private VelocityTracker velocity;
    private final int slop;

    private int mode = IDLE;
    private float downX, downY, lastX, lastY;
    private long downMs;
    private float downScrollY;
    private Object target;
    private int edge;
    private boolean dragStarted;
    private long baseStart, baseDur, baseOff;
    private long snapMs = -1;
    private String readout;

    private final Runnable longPress = () -> {
        if (mode != PENDING) return;
        Object b = blockAt(downX, downY);
        if (b == null) return;
        target = b;
        edge = 0;
        mode = MOVE;
        performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
        beginDrag();
        invalidate();
    };

    public TimelineView(Context ctx) {
        super(ctx);
        slop = ViewConfiguration.get(ctx).getScaledTouchSlop();
        scroller = new OverScroller(ctx);
        text.setTypeface(ThemeHelper.medium());
        scale = new ScaleGestureDetector(ctx, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
            @Override
            public boolean onScale(ScaleGestureDetector d) {
                zoom = Math.max(12f, Math.min(260f, zoom * d.getScaleFactor()));
                invalidate();
                return true;
            }
        });
        setHapticFeedbackEnabled(true);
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
        invalidate();
    }

    public void setTimeSource(TimeSource ts) {
        timeSource = ts;
        invalidate();
    }

    public void setListener(TimelineListener l) {
        listener = l;
    }

    /** Playback state or position changed. */
    public void sync() {
        invalidate();
    }

    // ------------------------------------------------------------- geometry

    private float dp(float v) {
        return v * getResources().getDisplayMetrics().density;
    }

    private float pxPerMs() {
        return dp(zoom) / 1000f;
    }

    private long now() {
        return timeSource != null ? timeSource.getTimeMs() : 0;
    }

    private float x(long ms) {
        return getWidth() / 2f + (ms - now()) * pxPerMs();
    }

    private long ms(float x) {
        return Math.max(0, now() + Math.round((x - getWidth() / 2f) / pxPerMs()));
    }

    private boolean empty() {
        return project == null || project.clips.isEmpty() && project.audioTracks.isEmpty()
                && project.textLayers.isEmpty() && (project.shapes == null || project.shapes.isEmpty());
    }

    private static int audioKind(AudioClip a) {
        if ("voice".equals(a.type) || "tts".equals(a.type)) return VOICE;
        return "sfx".equals(a.type) ? SFX : MUSIC;
    }

    private void layoutLanes() {
        lanes.clear();
        if (project == null) return;
        lanes.add(new Lane(MAIN, dp(58)));
        for (Clip c : project.clips) {
            if (c != null && c.pip) {
                lanes.add(new Lane(PIP, dp(42)));
                break;
            }
        }
        lanes.add(new Lane(project.textLayers.isEmpty() ? ADD_TEXT : TEXT, dp(32)));
        if (project.shapes != null && !project.shapes.isEmpty()) lanes.add(new Lane(SHAPE, dp(32)));
        boolean[] kinds = new boolean[9];
        for (AudioClip a : project.audioTracks) if (a != null) kinds[audioKind(a)] = true;
        for (int k = MUSIC; k <= SFX; k++) if (kinds[k]) lanes.add(new Lane(k, dp(36)));
        if (project.audioTracks.isEmpty()) lanes.add(new Lane(ADD_AUDIO, dp(32)));
        float y = dp(34) - scrollY;
        for (Lane l : lanes) {
            l.top = y;
            y += l.h + dp(l.kind == MAIN ? 10 : 6);
        }
        contentH = y + scrollY + dp(6);
    }

    private Lane laneOf(Object o) {
        int k = o instanceof Clip ? (((Clip) o).pip ? PIP : MAIN) : o instanceof TextLayer ? TEXT
                : o instanceof ShapeLayer ? SHAPE : audioKind((AudioClip) o);
        for (Lane l : lanes) if (l.kind == k) return l;
        return null;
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

    private Object selected() {
        if (project == null) return null;
        if (selClip != null) for (Clip c : project.clips) if (c != null && selClip.equals(c.id)) return c;
        if (selText != null) for (TextLayer t : project.textLayers) if (t != null && selText.equals(t.id)) return t;
        if (selAudio != null) for (AudioClip a : project.audioTracks) if (a != null && selAudio.equals(a.id)) return a;
        if (selShape != null && project.shapes != null) {
            for (ShapeLayer s : project.shapes) if (s != null && selShape.equals(s.id)) return s;
        }
        return null;
    }

    private List<Object> itemsIn(int kind) {
        List<Object> out = new ArrayList<>();
        if (kind == MAIN || kind == PIP) {
            for (Clip c : project.clips) if (c != null && c.pip == (kind == PIP)) out.add(c);
        } else if (kind == TEXT) {
            for (TextLayer t : project.textLayers) if (t != null) out.add(t);
        } else if (kind == SHAPE) {
            for (ShapeLayer s : project.shapes) if (s != null) out.add(s);
        } else if (kind <= SFX) {
            for (AudioClip a : project.audioTracks) if (a != null && audioKind(a) == kind) out.add(a);
        }
        return out;
    }

    private Object blockAt(float px, float py) {
        for (Lane l : lanes) {
            if (py < l.top || py > l.top + l.h) continue;
            Object hit = null;
            for (Object o : itemsIn(l.kind)) {
                float a = x(startOf(o));
                if (px >= a && px <= a + durOf(o) * pxPerMs()) hit = o;
            }
            return hit;
        }
        return null;
    }

    // -------------------------------------------------------------- drawing

    @Override
    protected void onDraw(Canvas c) {
        if (project == null || getWidth() == 0) return;
        Context ctx = getContext();
        int w = getWidth(), h = getHeight();
        layoutLanes();
        drawRuler(c, w);

        c.save();
        c.clipRect(0, dp(28), w, h);
        if (empty()) {
            drawGhost(c, lanes.get(0), I18n.t(ctx, "Tap to add photos and videos",
                    "\u05D4\u05E7\u05D9\u05E9\u05D5 \u05DC\u05D4\u05D5\u05E1\u05E4\u05EA \u05EA\u05DE\u05D5\u05E0\u05D5\u05EA \u05D5\u05E1\u05E8\u05D8\u05D5\u05E0\u05D9\u05DD",
                    "Toca para a\u00F1adir fotos y videos", "Touchez pour ajouter photos et vid\u00E9os",
                    "Tippen, um Fotos und Videos hinzuzuf\u00FCgen"), R.drawable.ic_media);
        } else {
            for (Lane l : lanes) {
                if (l.kind == ADD_AUDIO) {
                    drawGhost(c, l, I18n.t(ctx, "Add music or sound", "\u05D4\u05D5\u05E1\u05E4\u05EA \u05DE\u05D5\u05D6\u05D9\u05E7\u05D4 \u05D0\u05D5 \u05E6\u05DC\u05D9\u05DC",
                            "A\u00F1adir m\u00FAsica", "Ajouter de la musique", "Musik hinzuf\u00FCgen"), R.drawable.ic_audio);
                } else if (l.kind == ADD_TEXT) {
                    drawGhost(c, l, I18n.t(ctx, "Add text", "\u05D4\u05D5\u05E1\u05E4\u05EA \u05D8\u05E7\u05E1\u05D8", "A\u00F1adir texto",
                            "Ajouter du texte", "Text hinzuf\u00FCgen"), R.drawable.ic_text);
                } else {
                    Object sel = selected();
                    for (Object o : itemsIn(l.kind)) if (o != sel && !(mode == MOVE && o == target)) drawBlock(c, l, o, 0);
                }
            }
            drawCuts(c);
            Object sel = selected();
            if (sel != null && laneOf(sel) != null && !(mode == MOVE && sel == target)) {
                drawBlock(c, laneOf(sel), sel, 0);
                drawSelection(c, laneOf(sel), sel);
            }
            if (mode == MOVE && target != null && laneOf(target) != null) {
                boolean reorder = target instanceof Clip && !((Clip) target).pip;
                fill.setAlpha(255);
                drawBlock(c, laneOf(target), target, reorder ? lastX - downX : 0);
                if (reorder) drawDropMark(c);
                else drawSelection(c, laneOf(target), target);
            }
        }
        c.restore();

        if (snapMs >= 0 && (mode == TRIM || mode == MOVE)) {
            line.setColor(ThemeHelper.brand());
            line.setStrokeWidth(dp(1.5f));
            c.drawLine(x(snapMs), dp(28), x(snapMs), h, line);
        }
        drawPlayhead(c, w, h);
        // Hidden while a clip is selected, so it never covers a trim handle.
        if (!empty() && selected() == null) drawAddButton(c, w);
        if (readout != null) drawReadout(c);
        if (timeSource != null && timeSource.isPlaying()) postInvalidateOnAnimation();
    }

    private void drawRuler(Canvas c, int w) {
        float perSec = pxPerMs() * 1000;
        int step = 1;
        int[] steps = {1, 2, 5, 10, 15, 30, 60, 120, 300};
        for (int s : steps) {
            step = s;
            if (s * perSec >= dp(64)) break;
        }
        text.setTextSize(dp(10));
        text.setTextAlign(Paint.Align.CENTER);
        text.setColor(ThemeHelper.textMuted(getContext()));
        fill.setColor(ThemeHelper.textMuted(getContext()));
        long first = Math.max(0, ms(-dp(40)) / 1000 / step * step);
        for (long s = first; x(s * 1000) < w + dp(40); s += step) {
            float px = x(s * 1000);
            c.drawText(String.format(Locale.US, "%02d:%02d", s / 60, s % 60), px, dp(17), text);
            for (int k = 1; k < 4; k++) {
                c.drawCircle(px + step * perSec * k / 4f, dp(13.5f), dp(1), fill);
            }
        }
        if (project.markers != null) {
            fill.setColor(ThemeHelper.brand());
            for (Long m : project.markers) {
                if (m != null) c.drawCircle(x(m), dp(25), dp(2.5f), fill);
            }
        }
        text.setTextAlign(Paint.Align.LEFT);
    }

    /** An invitation in an empty lane: tap to add something there. */
    private void drawGhost(Canvas c, Lane l, String label, int icon) {
        float left = Math.max(dp(12), x(0));
        r.set(left, l.top, Math.max(left + dp(220), x(Math.max(1, project.videoDurationMs()))), l.top + l.h);
        fill.setColor(ThemeHelper.cardBg(getContext()));
        c.drawRoundRect(r, dp(8), dp(8), fill);
        int col = ThemeHelper.text2(getContext());
        drawIcon(c, icon, col, r.left + dp(20), r.centerY(), dp(16));
        text.setColor(col);
        text.setTextSize(dp(12));
        c.drawText(label, r.left + dp(36), r.centerY() + dp(4.2f), text);
    }

    private void drawBlock(Canvas c, Lane l, Object o, float dx) {
        float left = x(startOf(o)) + dx, right = left + Math.max(dp(8), durOf(o) * pxPerMs());
        if (l.kind == MAIN) right -= dp(2);
        if (right < -dp(40) || left > getWidth() + dp(40)) return;
        r.set(left, l.top, right, l.top + l.h);
        float rad = dp(8);
        clip.reset();
        clip.addRoundRect(r, rad, rad, Path.Direction.CW);
        c.save();
        c.clipPath(clip);
        if (o instanceof Clip) drawFilm(c, (Clip) o);
        else {
            fill.setColor(colorOf(l.kind, o));
            c.drawRect(r, fill);
            if (o instanceof AudioClip) drawWave(c, (AudioClip) o);
            int icon = l.kind == TEXT ? R.drawable.ic_text : l.kind == SHAPE ? R.drawable.ic_shapes
                    : ((AudioClip) o).muted ? R.drawable.ic_mute : l.kind == VOICE ? R.drawable.ic_mic
                    : l.kind == SFX ? R.drawable.ic_sfx : R.drawable.ic_audio;
            float ix = Math.max(r.left, 0) + dp(14);
            float cy = o instanceof AudioClip ? r.top + dp(11) : r.centerY();
            drawIcon(c, icon, 0xFFFFFFFF, ix, cy, dp(12));
            text.setColor(0xFFFFFFFF);
            text.setTextSize(dp(11));
            c.drawText(labelOf(o), ix + dp(11), cy + dp(3.9f), text);
        }
        c.restore();
    }

    private void drawFilm(Canvas c, Clip k) {
        fill.setColor("color".equals(k.type) ? parseColor(k.src) : ThemeHelper.cardAlt(getContext()));
        c.drawRect(r, fill);
        if (thumbs == null || "color".equals(k.type)) return;
        float side = r.height();
        int from = Math.max(0, (int) ((-r.left) / side));
        fill.setColor(0xFFFFFFFF);
        for (int i = from; r.left + i * side < Math.min(r.right, getWidth()); i++) {
            long at = k.srcStartMs + (long) (i * side / pxPerMs() * Math.max(0.1, k.speed));
            Bitmap b = thumbs.thumbAt(k, at);
            if (b == null || b.isRecycled()) continue;
            tile.set(r.left + i * side, r.top, r.left + (i + 1) * side + 1, r.bottom);
            srcRect.set(0, 0, b.getWidth(), b.getHeight());
            c.drawBitmap(b, srcRect, tile, fill);
        }
        if (Math.abs(k.speed - 1.0) > 0.01 && r.width() > dp(44)) {
            badge(c, String.format(Locale.US, k.speed % 1 == 0 ? "%.0fx" : "%.2gx", k.speed), r.left + dp(6), r.bottom - dp(20));
        }
    }

    private void badge(Canvas c, String s, float px, float py) {
        text.setTextSize(dp(10));
        float tw = text.measureText(s);
        fill.setColor(0xB3000000);
        tile.set(px, py, px + tw + dp(10), py + dp(15));
        c.drawRoundRect(tile, dp(4), dp(4), fill);
        text.setColor(0xFFFFFFFF);
        c.drawText(s, px + dp(5), py + dp(11), text);
    }

    private void drawWave(Canvas c, AudioClip a) {
        float[] p = waves.get(a.src);
        if (p == null) {
            loadWave(a.src);
            return;
        }
        line.setColor(0x80FFFFFF);
        line.setStrokeWidth(dp(1.5f));
        line.setStrokeCap(Paint.Cap.ROUND);
        float step = dp(3), base = r.bottom - dp(3), room = r.height() - dp(20);
        for (float px = Math.max(r.left, r.left + (float) Math.ceil(-r.left / step) * step); px < Math.min(r.right, getWidth()); px += step) {
            int i = (int) ((a.srcOffsetMs + (px - r.left) / pxPerMs()) / WAVE_MS);
            float v = i >= 0 && i < p.length ? p[i] * Math.min(1f, a.volume) : 0;
            c.drawLine(px, base, px, base - Math.max(dp(1), v * room), line);
        }
        line.setStrokeCap(Paint.Cap.BUTT);
    }

    /** The button on each cut: solid when a transition is set. */
    private void drawCuts(Canvas c) {
        if (mode == MOVE) return;
        Lane l = lanes.get(0);
        List<Object> clips = itemsIn(MAIN);
        for (int i = 1; i < clips.size(); i++) {
            Clip k = (Clip) clips.get(i);
            float px = x(k.startMs) - dp(1), cy = l.top + l.h / 2f;
            if (px < -dp(20) || px > getWidth() + dp(20)) continue;
            boolean on = k.transitionIn != null && !"none".equals(k.transitionIn);
            float s = dp(on ? 11 : 9);
            r.set(px - s, cy - s, px + s, cy + s);
            fill.setColor(0xFFFFFFFF);
            fill.setShadowLayer(dp(3), 0, dp(1), 0x66000000);
            c.drawRoundRect(r, dp(5), dp(5), fill);
            fill.clearShadowLayer();
            drawIcon(c, on ? R.drawable.ic_transition : R.drawable.ic_plus, 0xFF111114, px, cy, dp(on ? 14 : 12));
        }
    }

    private void drawSelection(Canvas c, Lane l, Object o) {
        float a = x(startOf(o)), b = a + Math.max(dp(8), durOf(o) * pxPerMs());
        float hw = dp(13);
        int col = ThemeHelper.isLight(getContext()) ? 0xFF111114 : 0xFFFFFFFF;
        int grip = ThemeHelper.isLight(getContext()) ? 0xFFFFFFFF : 0xFF111114;
        line.setStyle(Paint.Style.STROKE);
        line.setColor(col);
        line.setStrokeWidth(dp(2));
        c.drawRect(a, l.top + dp(1), b, l.top + l.h - dp(1), line);
        line.setStyle(Paint.Style.FILL);
        fill.setColor(col);
        float rad = dp(6);
        clip.reset();
        clip.addRoundRect(a - hw, l.top, a, l.top + l.h, new float[]{rad, rad, 0, 0, 0, 0, rad, rad}, Path.Direction.CW);
        clip.addRoundRect(b, l.top, b + hw, l.top + l.h, new float[]{0, 0, rad, rad, rad, rad, 0, 0}, Path.Direction.CW);
        c.drawPath(clip, fill);
        line.setColor(grip);
        line.setStrokeCap(Paint.Cap.ROUND);
        float cy = l.top + l.h / 2f, g = Math.min(dp(7), l.h * 0.22f);
        c.drawLine(a - hw / 2, cy - g, a - hw / 2, cy + g, line);
        c.drawLine(b + hw / 2, cy - g, b + hw / 2, cy + g, line);
        line.setStrokeCap(Paint.Cap.BUTT);
        if (o instanceof Clip && b - a > dp(52)) {
            badge(c, String.format(Locale.US, "%.1fs", durOf(o) / 1000f), Math.max(a, 0) + dp(6), l.top + dp(6));
        }
    }

    private void drawDropMark(Canvas c) {
        long at = ms(lastX);
        long mark = 0;
        for (Object o : itemsIn(MAIN)) {
            if (o == target) continue;
            Clip k = (Clip) o;
            if (at >= k.startMs + k.durationMs / 2) mark = k.endMs();
        }
        Lane l = lanes.get(0);
        fill.setColor(ThemeHelper.brand());
        float px = x(mark);
        tile.set(px - dp(2), l.top - dp(5), px + dp(2), l.top + l.h + dp(5));
        c.drawRoundRect(tile, dp(2), dp(2), fill);
    }

    private void drawPlayhead(Canvas c, int w, int h) {
        int col = ThemeHelper.playhead(getContext());
        fill.setColor(col);
        fill.setShadowLayer(dp(2), 0, 0, 0x80000000);
        tile.set(w / 2f - dp(1), dp(24), w / 2f + dp(1), h - dp(4));
        c.drawRoundRect(tile, dp(1), dp(1), fill);
        fill.clearShadowLayer();
    }

    private void drawAddButton(Canvas c, int w) {
        Lane l = lanes.get(0);
        float s = dp(19), cx = w - dp(30), cy = l.top + l.h / 2f;
        r.set(cx - s, cy - s, cx + s, cy + s);
        fill.setColor(ThemeHelper.isLight(getContext()) ? 0xFF111114 : 0xFFFFFFFF);
        fill.setShadowLayer(dp(8), 0, dp(2), 0x80000000);
        c.drawRoundRect(r, dp(10), dp(10), fill);
        fill.clearShadowLayer();
        drawIcon(c, R.drawable.ic_plus, ThemeHelper.isLight(getContext()) ? 0xFFFFFFFF : 0xFF111114, cx, cy, dp(22));
    }

    private void drawReadout(Canvas c) {
        text.setTextSize(dp(12));
        float tw = text.measureText(readout), cx = Math.max(tw / 2 + dp(18), Math.min(getWidth() - tw / 2 - dp(18), lastX));
        float top = dp(4);
        fill.setColor(ThemeHelper.brand());
        tile.set(cx - tw / 2 - dp(9), top, cx + tw / 2 + dp(9), top + dp(22));
        c.drawRoundRect(tile, dp(11), dp(11), fill);
        text.setColor(ThemeHelper.onAccent());
        c.drawText(readout, cx - tw / 2, top + dp(15.2f), text);
    }

    private void drawIcon(Canvas c, int res, int color, float cx, float cy, float size) {
        Drawable d = icons.get(res);
        if (d == null) {
            d = getContext().getDrawable(res).mutate();
            icons.put(res, d);
        }
        d.setTint(color);
        int s = Math.round(size / 2);
        d.setBounds(Math.round(cx) - s, Math.round(cy) - s, Math.round(cx) + s, Math.round(cy) + s);
        d.draw(c);
    }

    private int colorOf(int kind, Object o) {
        if (o instanceof AudioClip && ((AudioClip) o).muted) return 0xFF55555C;
        switch (kind) {
            case TEXT:
                return 0xFFB4552D;
            case SHAPE:
                return 0xFF6C4FB3;
            case VOICE:
                return 0xFF2E7D5B;
            case SFX:
                return 0xFF8A6A1F;
            default:
                return 0xFF1F6E8C;
        }
    }

    private String labelOf(Object o) {
        if (o instanceof TextLayer) return ((TextLayer) o).text == null ? "" : ((TextLayer) o).text.replace('\n', ' ');
        if (o instanceof AudioClip) {
            AudioClip a = (AudioClip) o;
            return a.name != null && !a.name.isEmpty() ? a.name : a.type;
        }
        String s = ((ShapeLayer) o).shape;
        Context ctx = getContext();
        if ("circle".equals(s)) return I18n.t(ctx, "Circle", "\u05E2\u05D9\u05D2\u05D5\u05DC", "C\u00EDrculo", "Cercle", "Kreis");
        if ("arrow".equals(s)) return I18n.t(ctx, "Arrow", "\u05D7\u05E5", "Flecha", "Fl\u00E8che", "Pfeil");
        if ("rect".equals(s)) return I18n.t(ctx, "Box", "\u05DE\u05DC\u05D1\u05DF", "Caja", "Cadre", "Rechteck");
        if ("line".equals(s)) return I18n.t(ctx, "Line", "\u05E7\u05D5", "L\u00EDnea", "Ligne", "Linie");
        return s;
    }

    private static int parseColor(String s) {
        try {
            return android.graphics.Color.parseColor(s);
        } catch (Exception e) {
            return 0xFF333338;
        }
    }

    // --------------------------------------------------------------- waves

    /** One waveform bar per this many milliseconds of sound. */
    private static final int WAVE_MS = 40;

    private void loadWave(String src) {
        if (src == null || !wavesLoading.add(src)) return;
        new Thread(() -> {
            // It reads whole songs: playback comes first.
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND);
            float[] peaks = new float[0];
            try {
                peaks = SoundFiles.peaks(src, 0, 0, WAVE_MS);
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
            if (mode == PENDING || mode == SCRUB) mode = IDLE;
            return true;
        }
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                scroller.forceFinished(true);
                getParent().requestDisallowInterceptTouchEvent(true);
                layoutLanes();
                downX = lastX = e.getX();
                downY = lastY = e.getY();
                downMs = now();
                downScrollY = scrollY;
                dragStarted = false;
                target = selected();
                edge = target == null ? 0 : handleAt(target, downX, downY);
                mode = edge != 0 ? TRIM : PENDING;
                if (mode == PENDING) postDelayed(longPress, ViewConfiguration.getLongPressTimeout());
                return true;
            case MotionEvent.ACTION_MOVE:
                lastX = e.getX();
                lastY = e.getY();
                float dx = lastX - downX, dy = lastY - downY;
                if (mode == PENDING && Math.hypot(dx, dy) > slop) {
                    removeCallbacks(longPress);
                    boolean vertical = Math.abs(dy) > Math.abs(dx) && contentH > getHeight();
                    mode = vertical ? VSCROLL : SCRUB;
                    if (mode == SCRUB && listener != null) listener.onScrubStart();
                }
                if (mode == SCRUB) seek(downMs - Math.round(dx / pxPerMs()));
                else if (mode == VSCROLL) {
                    scrollY = Math.max(0, Math.min(Math.max(0, contentH - getHeight()), downScrollY - dy));
                    invalidate();
                } else if (mode == TRIM && (dragStarted || Math.abs(dx) > slop / 2f)) {
                    if (!dragStarted) beginDrag();
                    drag(dx);
                } else if (mode == MOVE) {
                    if (target instanceof Clip && !((Clip) target).pip) invalidate();
                    else drag(dx);
                }
                return true;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                removeCallbacks(longPress);
                boolean up = e.getActionMasked() == MotionEvent.ACTION_UP;
                if (mode == PENDING && up) tap(e.getX(), e.getY());
                else if (mode == SCRUB && up) {
                    velocity.computeCurrentVelocity(1000);
                    int v = (int) -velocity.getXVelocity();
                    if (Math.abs(v) > dp(120)) {
                        scroller.fling(Math.round(now() * pxPerMs()), 0, v, 0, 0,
                                Math.round(project.durationMs() * pxPerMs()), 0, 0);
                        postInvalidateOnAnimation();
                    }
                } else if ((mode == TRIM || mode == MOVE) && dragStarted && listener != null) {
                    if (mode == MOVE && target instanceof Clip && !((Clip) target).pip) {
                        listener.onVideoReorder((Clip) target, ms(lastX));
                    }
                    listener.onBlockDragEnd();
                }
                mode = IDLE;
                target = null;
                readout = null;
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
            seek(Math.round(scroller.getCurrX() / pxPerMs()));
            postInvalidateOnAnimation();
        }
    }

    private void seek(long t) {
        if (listener != null) listener.onSeek(Math.max(0, Math.min(project.durationMs(), t)));
        invalidate();
    }

    /** -1 / +1 when the finger is on the selected block's left / right handle. */
    private int handleAt(Object o, float px, float py) {
        Lane l = laneOf(o);
        if (l == null || py < l.top - dp(6) || py > l.top + l.h + dp(6)) return 0;
        float a = x(startOf(o)), b = a + durOf(o) * pxPerMs(), in = Math.min(dp(10), (b - a) / 3);
        if (px >= a - dp(26) && px <= a + in) return -1;
        if (px >= b - in && px <= b + dp(26)) return 1;
        return 0;
    }

    private void tap(float px, float py) {
        if (listener == null) return;
        Lane main = lanes.isEmpty() ? null : lanes.get(0);
        if (main == null) return;
        if (empty()) {
            if (py > dp(28)) listener.onAddMedia();
            return;
        }
        boolean onMain = py >= main.top - dp(4) && py <= main.top + main.h + dp(4);
        if (onMain && selected() == null && px > getWidth() - dp(54)) {
            listener.onAddMedia();
            return;
        }
        if (onMain) {
            List<Object> clips = itemsIn(MAIN);
            for (int i = 1; i < clips.size(); i++) {
                if (Math.abs(px - x(((Clip) clips.get(i)).startMs)) < dp(15)) {
                    listener.onTransitionTap((Clip) clips.get(i));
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
            for (Lane l : lanes) {
                if (py < l.top || py > l.top + l.h || px < x(0)) continue;
                if (l.kind == ADD_AUDIO) {
                    listener.onAddAudio();
                    return;
                }
                if (l.kind == ADD_TEXT) {
                    listener.onAddText();
                    return;
                }
            }
            listener.onEmptyTap();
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
            long after = file > 0 ? Math.max(0, Math.round((file - baseOff) / pace) - baseDur) : roomAfter;
            roomBefore = backwards ? after : before;
            roomAfter = backwards ? before : after;
        }
        if (edge == 0) {
            start = snap(Math.max(0, baseStart + d));
        } else if (edge > 0) {
            dur = Math.max(300, snap(baseStart + Math.max(300, baseDur + d)) - baseStart);
            dur = Math.min(dur, baseDur + roomAfter);
            if (hasSource && backwards) off = Math.max(0, baseOff + Math.round((baseDur - dur) * pace));
        } else {
            long lo = hasSource ? -roomBefore : -baseStart;
            if (target instanceof Clip && !((Clip) target).pip && isStill(target)) lo = -600_000;
            long shift = Math.max(lo, Math.min(baseDur - 300, d));
            if (!(target instanceof Clip) || ((Clip) target).pip) shift = Math.max(shift, -baseStart);
            start = Math.max(0, baseStart + shift);
            dur = baseDur - shift;
            if (hasSource && !backwards) off = Math.max(0, baseOff + Math.round(shift * pace));
        }
        readout = edge == 0 ? String.format(Locale.US, "%d:%04.1f", start / 60000, start % 60000 / 1000f)
                : String.format(Locale.US, "%.1fs", dur / 1000f);
        if (listener != null) listener.onBlockDrag(target, edge, start, dur, off);
        invalidate();
    }

    /** Photos, scenes and frozen pictures have no source position, so they can be stretched freely. */
    private static boolean isStill(Object o) {
        return o instanceof Clip && (!"video".equals(((Clip) o).type) || ((Clip) o).freezeFrame);
    }

    /** Sticks to the start, the playhead, markers and the edges of other clips. */
    private long snap(long t) {
        long best = t, dist = Math.max(20, Math.round(dp(7) / pxPerMs()));
        List<Long> points = new ArrayList<>();
        points.add(0L);
        points.add(now());
        if (project.markers != null) points.addAll(project.markers);
        for (Clip k : project.clips) {
            if (k == null || k == target) continue;
            points.add(k.startMs);
            points.add(k.endMs());
        }
        long before = snapMs;
        snapMs = -1;
        for (Long p : points) {
            if (p != null && Math.abs(t - p) < dist) {
                dist = Math.abs(t - p);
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
