package com.novacut.mobile.render;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.LinearGradient;
import android.graphics.RadialGradient;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.media.ExifInterface;
import android.media.MediaMetadataRetriever;
import android.os.Build;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.ShapeLayer;
import com.novacut.mobile.models.TextLayer;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Renders a Project to a Canvas at a given time.
 * Upgraded with:
 * - Combined filter + color adjustment matrices (fixes filter overwrite bug)
 * - Real radial vignette overlay rendering
 * - Flip H / Flip V / Rotation / Scale / Pan / Crop support
 * - Full text animations (fade, slide-up, slide-down, slide-left, zoom, pop, typewriter)
 * - Rounded pill backgrounds and font family support for TextLayers
 */
public class TimelineRenderer {

    private static final String TAG = "NovaCutRenderer";

    /** Photos, least recently used first. */
    private final LinkedHashMap<String, Bitmap> images = new LinkedHashMap<>(16, 0.75f, true);
    private final Object imageLoading = new Object();
    private final Map<String, VideoState> videoStates = new HashMap<>();
    private static final int MAX_CACHED_BITMAPS = 8;

    /** The open video of one clip, and the pictures around the playhead. */
    private static class VideoState {
        /** Held while decoding, so the lock on the state itself is only ever held for a moment. */
        final Object decoding = new Object();
        MediaMetadataRetriever mmr;
        SeqVideoDecoder seqDec;
        volatile long srcDurationMs;
        volatile long usedAt = SystemClock.uptimeMillis();
        long clipEndMs;

        final Map<Long, Bitmap> buckets = new HashMap<>();
        /** Pictures no longer needed, to be drawn over; the oldest are certainly off the screen. */
        final ArrayDeque<Bitmap> spare = new ArrayDeque<>();
        String src;
        boolean chromaApplied = false;
        Bitmap lastGood;
    }

    private static final int SPARE = 3;
    /** Videos kept open. Phones have few video decoders, and every open one keeps pictures in memory. */
    private static final int MAX_OPEN_VIDEOS = 4;
    private static final int MAX_STILLS = 12;
    private static final int BACKWARDS_BATCH = 10;
    private static final int PREVIEW_SIZE = 1280;
    private static final int EXPORT_SIZE = 1920;
    private boolean isExport;

    /** The last picture of videos that were closed, shown until they are open again. */
    private final LinkedHashMap<String, Bitmap> stills = new LinkedHashMap<>();

    /** Time between two pictures that are kept, in the time of the file. */
    private long stepMs(Clip c) {
        if (isExport) return c.reversed ? 33 : 1;
        return c.reversed ? 66 : 33;
    }

    private int picturesKept(Clip c) {
        if (c.reversed) return isExport ? BACKWARDS_BATCH + 1 : BACKWARDS_BATCH * 2;
        return isExport ? 2 : 12;
    }

    private boolean bypassColorGrading = false;

    public void setBypassColorGrading(boolean bypass) {
        this.bypassColorGrading = bypass;
    }

    public boolean isBypassColorGrading() {
        return bypassColorGrading;
    }

    public void setExportMode(boolean export) {
        isExport = export;
    }

    private final Paint bitmapPaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint vignettePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint pipFillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint pipBorderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF pillRect = new RectF();

    {
        pipBorderPaint.setStyle(Paint.Style.STROKE);
        pipBorderPaint.setColor(Color.WHITE);
    }

    /** Canvas mode of the project being drawn ("fit", "fill" or "blur"). */
    private String canvasMode = "fit";
    /** True while drawing picture-in-picture / split overlays (they always fit). */
    private boolean drawingOverlay = false;
    private final Paint blurPaint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
    private final Paint dimPaint = new Paint();

    public void drawFrame(Canvas canvas, Project p, long timeMs, int W, int H) {
        if (canvas == null || p == null || W <= 0 || H <= 0) return;

        canvas.drawColor(Color.BLACK);
        canvasMode = p.canvasMode != null ? p.canvasMode : "fit";

        try {
            Clip active = findActiveClip(p, timeMs);
            if (active != null) {
                drawClipWithTransition(canvas, p, active, timeMs, W, H);
            }
            drawPipOverlays(canvas, p, timeMs, W, H);
            drawShapes(canvas, p, timeMs, W, H);
            drawTexts(canvas, p, timeMs, W, H);
        } catch (Exception e) {
            Log.w(TAG, "drawFrame failed at " + timeMs, e);
        }
        if (isExport) closeVideosBefore(timeMs);
    }

    /** A clip that is seen at some moment, and the time inside it. */
    public static final class Shot {
        final Clip clip;
        final long localMs;

        Shot(Clip clip, long localMs) {
            this.clip = clip;
            this.localMs = localMs;
        }
    }

    /** Adds the clips to {@code out} whose pictures drawFrame() needs at a moment. */
    public void addShots(Project p, long timeMs, List<Shot> out) {
        Clip active = findActiveClip(p, timeMs);
        if (active != null) {
            out.add(new Shot(active, timeMs - active.startMs));
            Clip prev = clipBeforeTransition(p, active, timeMs);
            if (prev != null) out.add(new Shot(prev, timeMs - prev.startMs));
        }
        for (Clip c : p.clips) {
            if (c != null && c != active && isOverlay(c) && timeMs >= c.startMs && timeMs < c.endMs()) {
                out.add(new Shot(c, timeMs - c.startMs));
            }
        }
    }

    /**
     * Gets a picture ready. On the UI thread drawing never waits for a file: it shows what is there,
     * so call this from another thread before.
     */
    public void prepare(Shot shot, int W, int H) {
        if ("video".equals(shot.clip.type)) videoFrameBitmap(shot.clip, shot.localMs);
        else if ("image".equals(shot.clip.type)) imageFrameBitmap(shot.clip, W, H);
    }

    /** Whether something drawn since the last call was not ready, and a similar picture was shown. */
    public boolean wasIncomplete() {
        boolean was = incomplete;
        incomplete = false;
        return was;
    }

    private boolean incomplete;

    private static boolean isOverlay(Clip c) {
        return c.pip || (c.splitMode != null && !"none".equals(c.splitMode));
    }

    /** The clip that is still seen while the transition into {@code active} runs, or null. */
    private Clip clipBeforeTransition(Project p, Clip active, long timeMs) {
        String tr = active.transitionIn;
        boolean running = tr != null && !"none".equals(tr) && timeMs - active.startMs < active.transitionMs;
        return running ? findPrevClip(p, active) : null;
    }

    private void drawClipWithTransition(Canvas canvas, Project p, Clip active,
                                        long timeMs, int W, int H) {
        long localMs = timeMs - active.startMs;
        String tr = active.transitionIn;
        long trMs = active.transitionMs;
        Clip prev = clipBeforeTransition(p, active, timeMs);
        if (prev == null) {
            drawClip(canvas, active, timeMs, W, H);
            return;
        }
        float k = Math.min(1f, Math.max(0f, localMs / (float) trMs));
        applyCombinedColorFilter(prev);
        try {
            // It just goes on past its end, so its movement doesn't stop or jump when the transition starts.
            drawClipInternal(canvas, prev, timeMs, W, H);
        } finally {
            clearPaint();
        }

        boolean slide = "slide".equals(tr);
        boolean zoom = "zoom".equals(tr);
        boolean wipe = "wipe".equals(tr);
        boolean glitch = "glitch".equals(tr);
        applyCombinedColorFilter(active);
        if (zoom) {
            float sc = 0.7f + 0.3f * k;
            canvas.save();
            canvas.scale(sc, sc, W / 2f, H / 2f);
            bitmapPaint.setAlpha((int) (k * 255 * active.opacity));
        } else if (wipe) {
            canvas.save();
            canvas.clipRect(0, 0, (int) (W * k), H);
        } else if (glitch) {
            canvas.save();
            float shift = (1 - k) * 30f;
            int slices = 8;
            for (int si = 0; si < slices; si++) {
                float sy = (H / (float) slices) * si;
                float sh = H / (float) slices;
                float off = (si % 2 == 0 ? 1 : -1) * shift * (0.5f + 0.5f * k);
                canvas.save();
                canvas.clipRect(0, sy, W, sy + sh);
                canvas.translate(off, 0);
                drawClipInternal(canvas, active, timeMs, W, H);
                canvas.restore();
            }
            canvas.restore();
            clearPaint();
            return;
        } else if (!slide) {
            bitmapPaint.setAlpha((int) (k * 255 * active.opacity));
        } else {
            canvas.save();
            canvas.translate((1 - k) * W, 0);
        }
        try {
            drawClipInternal(canvas, active, timeMs, W, H);
        } finally {
            if (slide || zoom || wipe) canvas.restore();
            clearPaint();
        }
    }

    private Clip findPrevClip(Project p, Clip active) {
        if (p.clips == null) return null;
        for (Clip c : p.clips) {
            if (c == null || c == active || c.pip) continue;
            if (c.durationMs <= 0) continue;
            if (Math.abs((c.startMs + c.durationMs) - active.startMs) <= 50) {
                return c;
            }
        }
        return null;
    }

    public Clip findActiveClip(Project p, long timeMs) {
        if (p.clips == null) return null;
        for (Clip c : p.clips) {
            if (c == null || c.pip || c.durationMs <= 0) continue;
            if (timeMs >= c.startMs && timeMs < c.startMs + c.durationMs) {
                return c;
            }
        }
        return null;
    }

    private void drawClip(Canvas canvas, Clip c, long timeMs, int W, int H) {
        applyCombinedColorFilter(c);
        if (c.opacity < 0.99f) {
            bitmapPaint.setAlpha(Math.max(0, Math.min(255, Math.round(c.opacity * 255))));
        }
        try {
            drawClipInternal(canvas, c, timeMs, W, H);
        } finally {
            clearPaint();
        }
    }

    private void drawClipInternal(Canvas canvas, Clip c, long timeMs, int W, int H) {
        long localMs = timeMs - c.startMs;
        if (localMs < 0) localMs = 0;

        String type = c.type != null ? c.type : "image";
        switch (type) {
            case "scene":
            case "color":
                drawColorClip(canvas, c, localMs, W, H);
                break;
            case "video":
                drawVideoClip(canvas, c, localMs, W, H);
                break;
            case "image":
            default:
                drawImageClip(canvas, c, W, H);
                break;
        }
        if (!bypassColorGrading && "vignette".equals(c.filter)) {
            drawVignetteOverlay(canvas, W, H);
        }
    }

    private void drawVignetteOverlay(Canvas canvas, int W, int H) {
        float radius = Math.max(W, H) * 0.65f;
        RadialGradient grad = new RadialGradient(
                W / 2f, H / 2f, radius,
                new int[]{0x00000000, 0x33000000, 0xCC000000},
                new float[]{0f, 0.55f, 1f},
                Shader.TileMode.CLAMP);
        vignettePaint.setShader(grad);
        canvas.drawRect(0, 0, W, H, vignettePaint);
        vignettePaint.setShader(null);
    }

    /** A copy of {@code frame} with the clip's filter and color settings, for filter previews. */
    public static Bitmap lookPreview(Bitmap frame, Clip look) {
        TimelineRenderer r = new TimelineRenderer();
        Bitmap out = Bitmap.createBitmap(frame.getWidth(), frame.getHeight(), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        r.applyCombinedColorFilter(look);
        c.drawBitmap(frame, 0, 0, r.bitmapPaint);
        if ("vignette".equals(look.filter)) r.drawVignetteOverlay(c, out.getWidth(), out.getHeight());
        return out;
    }

    /**
     * Combines named filter preset + brightness/contrast/saturation/warmth into a single
     * ColorMatrixColorFilter so adjustments never erase the active filter.
     */
    private void applyCombinedColorFilter(Clip c) {
        if (c == null || bypassColorGrading) {
            bitmapPaint.setColorFilter(null);
            return;
        }
        ColorMatrix total = new ColorMatrix();
        boolean modified = false;

        String filter = c.filter;
        if (filter != null && !"none".equals(filter) && !"vignette".equals(filter)) {
            ColorMatrix fm = new ColorMatrix();
            modified = true;
            switch (filter) {
                case "bw":
                    fm.setSaturation(0);
                    break;
                case "sepia":
                    fm.set(new float[]{
                            0.393f, 0.769f, 0.189f, 0, 0,
                            0.349f, 0.686f, 0.168f, 0, 0,
                            0.272f, 0.534f, 0.131f, 0, 0,
                            0, 0, 0, 1, 0});
                    break;
                case "warm":
                    fm.set(new float[]{
                            1.12f, 0, 0, 0, 12,
                            0, 1.02f, 0, 0, 6,
                            0, 0, 0.88f, 0, 0,
                            0, 0, 0, 1, 0});
                    break;
                case "cool":
                    fm.set(new float[]{
                            0.9f, 0, 0, 0, 0,
                            0, 1.0f, 0, 0, 0,
                            0, 0, 1.15f, 0, 12,
                            0, 0, 0, 1, 0});
                    break;
                case "vivid":
                    fm.setSaturation(1.45f);
                    break;
                case "vhs":
                    fm.set(new float[]{
                            0.9f, 0.1f, 0.1f, 0, -10,
                            0.1f, 1.0f, 0.1f, 0, 5,
                            0.1f, 0.2f, 1.1f, 0, 10,
                            0, 0, 0, 1, 0});
                    break;
                case "film8mm":
                    fm.set(new float[]{
                            1.1f, 0.1f, 0, 0, 15,
                            0.1f, 1.0f, 0.1f, 0, 10,
                            0, 0.1f, 0.9f, 0, -5,
                            0, 0, 0, 1, 0});
                    break;
                default:
                    modified = false;
                    break;
            }
            if (modified) {
                total.postConcat(fm);
            }
        }

        boolean b = Math.abs(c.brightness) > 0.01f;
        boolean k = Math.abs(c.contrast - 1f) > 0.01f;
        boolean st = Math.abs(c.saturation - 1f) > 0.01f;
        boolean w = Math.abs(c.warmth) > 0.01f;
        if (b || k || st || w) {
            modified = true;
            if (st) {
                ColorMatrix sm = new ColorMatrix();
                sm.setSaturation(Math.max(0f, c.saturation));
                total.postConcat(sm);
            }
            if (k) {
                float ct = Math.max(0f, c.contrast);
                float off = 128f * (1f - ct);
                ColorMatrix cm2 = new ColorMatrix(new float[]{
                        ct, 0, 0, 0, off,
                        0, ct, 0, 0, off,
                        0, 0, ct, 0, off,
                        0, 0, 0, 1, 0});
                total.postConcat(cm2);
            }
            if (b || w) {
                float br = c.brightness * 80f;
                float wm = c.warmth * 35f;
                ColorMatrix bm = new ColorMatrix(new float[]{
                        1, 0, 0, 0, br + wm,
                        0, 1, 0, 0, br + wm * 0.4f,
                        0, 0, 1, 0, br - wm,
                        0, 0, 0, 1, 0});
                total.postConcat(bm);
            }
        }

        if (modified) {
            bitmapPaint.setColorFilter(new ColorMatrixColorFilter(total));
        } else {
            bitmapPaint.setColorFilter(null);
        }
    }

    private void clearPaint() {
        bitmapPaint.setColorFilter(null);
        bitmapPaint.setAlpha(255);
    }

    private void drawColorClip(Canvas canvas, Clip c, long localMs, int W, int H) {
        String src = c.src != null ? c.src : "#0F172A";
        if (src.startsWith("scene:") || "scene".equals(c.type)) {
            drawProceduralScene(canvas, src, c, localMs, W, H);
            return;
        }
        int color = parseColorSafe(src, Color.BLACK);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(color);
        p.setColorFilter(bitmapPaint.getColorFilter());
        p.setAlpha(bitmapPaint.getAlpha());
        canvas.drawRect(0, 0, W, H, p);
    }

    private void drawProceduralScene(Canvas canvas, String preset, Clip c, long localMs, int W, int H) {
        double speed = c.speed > 0 ? c.speed : 1.0;
        long effMs = c.freezeFrame ? 0 : Math.round(localMs * speed);
        if (c.reversed) effMs = Math.max(0, c.durationMs - effMs);
        float tSec = effMs / 1000f;

        int c0 = 0xFF0F172A, c1 = 0xFF3730A3, c2 = 0xFF701A75;
        if (preset.contains("sunset")) {
            c0 = 0xFF7C2D12; c1 = 0xFFEA580C; c2 = 0xFF311042;
        } else if (preset.contains("aurora")) {
            c0 = 0xFF022C22; c1 = 0xFF0D9488; c2 = 0xFF1E1B4B;
        } else if (preset.contains("cyber")) {
            c0 = 0xFF090D16; c1 = 0xFF1E1B4B; c2 = 0xFF0F766E;
        } else if (preset.contains("gold")) {
            c0 = 0xFF1C1917; c1 = 0xFFB45309; c2 = 0xFF0F172A;
        }

        canvas.save();
        float cx = W / 2f + c.posX * (W / 2f);
        float cy = H / 2f + c.posY * (H / 2f);
        canvas.translate(cx, cy);
        if (c.flipH || c.flipV) {
            canvas.scale(c.flipH ? -1f : 1f, c.flipV ? -1f : 1f);
        }
        if (c.rotation != 0f) {
            canvas.rotate(c.rotation);
        }
        float sc = c.scale > 0.05f ? c.scale : 1f;
        canvas.scale(sc, sc);
        canvas.translate(-W / 2f, -H / 2f);

        Paint bgP = new Paint(Paint.ANTI_ALIAS_FLAG);
        bgP.setColorFilter(bitmapPaint.getColorFilter());
        bgP.setAlpha(bitmapPaint.getAlpha());
        bgP.setShader(new LinearGradient(0, 0, W, H, new int[]{c0, c1, c2}, new float[]{0f, 0.52f, 1f}, Shader.TileMode.CLAMP));
        canvas.drawRect(0, 0, W, H, bgP);

        Paint orbP = new Paint(Paint.ANTI_ALIAS_FLAG);
        orbP.setColorFilter(bitmapPaint.getColorFilter());
        for (int i = 0; i < 6; i++) {
            float ang = tSec * (0.75f + i * 0.18f) + i * 1.1f;
            float rx = W * (0.5f + 0.30f * (float) Math.cos(ang));
            float ry = H * (0.5f + 0.28f * (float) Math.sin(ang * 0.9f));
            float rad = Math.min(W, H) * (0.12f + (i % 3) * 0.06f);
            int orbCol = (i % 2 == 0) ? 0x886366F1 : 0x80FF6B35;
            orbP.setShader(new RadialGradient(rx, ry, Math.max(4f, rad), orbCol, 0x00000000, Shader.TileMode.CLAMP));
            canvas.drawCircle(rx, ry, rad, orbP);
        }

        canvas.restore();
    }

    private void drawImageClip(Canvas canvas, Clip c, int W, int H) {
        Bitmap bmp = imageFrameBitmap(c, W, H);
        if (bmp == null || bmp.isRecycled()) return;
        drawBitmapFit(canvas, bmp, c, W, H);
    }

    private Bitmap imageFrameBitmap(Clip c, int W, int H) {
        if (c.src == null || c.src.isEmpty()) return null;
        String key = c.chromaKey ? c.src + "|chroma" : c.src;
        synchronized (images) {
            Bitmap ready = images.get(key);
            if (ready != null && !ready.isRecycled()) return ready;
        }
        // Reading a photo takes long enough to be seen as a hiccup.
        if (isUiThread()) {
            incomplete = true;
            return null;
        }
        synchronized (imageLoading) {
            synchronized (images) {
                Bitmap ready = images.get(key);
                if (ready != null && !ready.isRecycled()) return ready;
            }
            Bitmap bmp = decodeBitmap(c.src, W, H);
            if (bmp != null && c.chromaKey) {
                Bitmap keyed = applyChromaKey(bmp);
                if (keyed != null) bmp = keyed;
            }
            if (bmp == null) return null;
            synchronized (images) {
                Iterator<Bitmap> oldest = images.values().iterator();
                while (images.size() >= MAX_CACHED_BITMAPS) {
                    oldest.next();
                    oldest.remove();
                }
                images.put(key, bmp);
            }
            return bmp;
        }
    }

    private Bitmap applyChromaKey(Bitmap src) {
        int w = src.getWidth();
        int h = src.getHeight();
        if (w <= 0 || h <= 0) return null;
        Bitmap out = src.copy(Bitmap.Config.ARGB_8888, true);
        out.setHasAlpha(true);
        int n = w * h;
        int[] px = new int[n];
        out.getPixels(px, 0, w, 0, 0, w, h);
        for (int i = 0; i < n; i++) {
            int p = px[i];
            int r = (p >> 16) & 0xff;
            int g = (p >> 8) & 0xff;
            int b = p & 0xff;
            if (g > 90 && g > r * 1.25 && g > b * 1.25) {
                px[i] = 0;
            }
        }
        out.setPixels(px, 0, w, 0, 0, w, h);
        return out;
    }

    private void drawVideoClip(Canvas canvas, Clip c, long localMs, int W, int H) {
        Bitmap bmp = videoFrameBitmap(c, localMs);
        if (bmp == null || bmp.isRecycled()) {
            canvas.drawColor(Color.parseColor("#111111"));
            return;
        }
        drawBitmapFit(canvas, bmp, c, W, H);
    }

    /** The place in the file that a clip shows at a moment, also past its end while a transition runs. */
    static long mediaTime(Clip c, long localMs, long srcDurationMs) {
        if (c.freezeFrame) return Math.max(0, c.srcStartMs);
        double speed = c.speed > 0 ? c.speed : 1.0;
        long inside = Math.max(0, Math.min(localMs, c.durationMs));
        long past = Math.max(0, localMs - c.durationMs);
        // The very end of the file would wrap around to its first picture.
        long last = srcDurationMs > 0 ? srcDurationMs - 1 : Long.MAX_VALUE;
        if (c.reversed) {
            long at = Math.min(last, c.srcStartMs + (long) ((c.durationMs - inside) * speed));
            return Math.max(0, at - (long) (past * speed));
        }
        if (past == 0) {
            long at = Math.max(0, c.srcStartMs + (long) (inside * speed));
            return srcDurationMs > 0 ? at % srcDurationMs : at;
        }
        long end = mediaTime(c, c.durationMs - 1, srcDurationMs);
        return Math.min(last, end + (long) ((past + 1) * speed));
    }

    private Bitmap videoFrameBitmap(Clip c, long localMs) {
        VideoState vs = getVideoState(c);
        if (vs == null) {
            incomplete = true;
            return still(c);
        }
        vs.usedAt = SystemClock.uptimeMillis();

        synchronized (vs) {
            if (vs.chromaApplied != c.chromaKey || !c.src.equals(vs.src)) {
                vs.buckets.clear();
                vs.chromaApplied = c.chromaKey;
                vs.src = c.src;
            }
            Bitmap ready = vs.buckets.get(bucketAt(vs, c, localMs));
            if (ready != null) return ready;
            if (isUiThread()) {
                incomplete = true;
                Bitmap near = nearestBucketFrame(vs, bucketAt(vs, c, localMs));
                if (near == null) near = vs.lastGood;
                return near != null ? near : still(c);
            }
        }
        synchronized (vs.decoding) {
            SeqVideoDecoder dec = decoderOf(vs, c); // also finds out how long the file is
            long bucket = bucketAt(vs, c, localMs);
            synchronized (vs) {
                Bitmap ready = vs.buckets.get(bucket);
                if (ready != null) return ready;
            }
            if (c.reversed && dec != null) grabBackwards(vs, c, dec, bucket);
            Bitmap fresh = dec == null ? null : dec.getFrameAt(bucket, spare(vs));
            if (fresh == null) fresh = grabFrameAt(vs, c.src, bucket);
            if (fresh == null) {
                synchronized (vs) {
                    return vs.lastGood;
                }
            }
            return keep(vs, c, bucket, fresh);
        }
    }

    private long bucketAt(VideoState vs, Clip c, long localMs) {
        long step = stepMs(c);
        return mediaTime(c, localMs, vs.srcDurationMs) / step * step;
    }

    private Bitmap still(Clip c) {
        synchronized (videoStates) {
            return stills.get(c.id);
        }
    }

    private static Bitmap spare(VideoState vs) {
        synchronized (vs) {
            return vs.spare.size() > SPARE ? vs.spare.poll() : null;
        }
    }

    /** Stores a picture and lets go of the ones furthest away from it. */
    private Bitmap keep(VideoState vs, Clip c, long bucket, Bitmap fresh) {
        if (c.chromaKey) {
            Bitmap keyed = applyChromaKey(fresh);
            if (keyed != null) fresh = keyed;
        }
        synchronized (vs) {
            while (vs.buckets.size() >= picturesKept(c)) {
                long far = bucket;
                for (long at : vs.buckets.keySet()) if (Math.abs(at - bucket) >= Math.abs(far - bucket)) far = at;
                Bitmap gone = vs.buckets.remove(far);
                if (gone != null && gone != vs.lastGood && gone.isMutable()) vs.spare.add(gone);
            }
            vs.buckets.put(bucket, fresh);
            vs.lastGood = fresh;
        }
        return fresh;
    }

    private void drawPipOverlays(Canvas canvas, Project p, long timeMs, int W, int H) {
        drawingOverlay = true;
        try {
            drawPipOverlaysInner(canvas, p, timeMs, W, H);
        } finally {
            drawingOverlay = false;
        }
    }

    private void drawPipOverlaysInner(Canvas canvas, Project p, long timeMs, int W, int H) {
        if (p.clips == null) return;
        for (Clip c : p.clips) {
            if (c == null) continue;
            boolean isSplit = c.splitMode != null && !"none".equals(c.splitMode);
            if (!c.pip && !isSplit) continue;
            if (c.durationMs <= 0) continue;
            if (timeMs < c.startMs || timeMs >= c.startMs + c.durationMs) continue;
            if (isSplit) {
                drawSplitOverlay(canvas, c, timeMs - c.startMs, W, H);
            } else {
                drawPipOverlay(canvas, c, timeMs - c.startMs, W, H);
            }
        }
    }

    private void drawSplitOverlay(Canvas canvas, Clip c, long localMs, int W, int H) {
        if (localMs < 0) localMs = 0;
        String type = c.type != null ? c.type : "image";
        Bitmap bmp = null;
        if ("video".equals(type)) {
            bmp = videoFrameBitmap(c, localMs);
        } else if ("image".equals(type)) {
            bmp = imageFrameBitmap(c, W, H);
        }
        if (bmp == null && !"color".equals(type)) return;

        float dx = 0, dy = 0, dw = W, dh = H;
        String mode = c.splitMode;
        if ("left".equals(mode)) {
            dw = W / 2f;
        } else if ("right".equals(mode)) {
            dx = W / 2f;
            dw = W / 2f;
        } else if ("top".equals(mode)) {
            dh = H / 2f;
        } else if ("bottom".equals(mode)) {
            dy = H / 2f;
            dh = H / 2f;
        }

        RectF dst = new RectF(dx, dy, dx + dw, dy + dh);
        applyCombinedColorFilter(c);
        try {
            if ("color".equals(type)) {
                pipFillPaint.setColor(parseColorSafe(c.src, Color.BLACK));
                canvas.drawRect(dst, pipFillPaint);
            } else if (bmp != null) {
                float bw = bmp.getWidth();
                float bh = bmp.getHeight();
                float scale = Math.max(dw / bw, dh / bh);
                float sw = dw / scale;
                float sh = dh / scale;
                float sx = (bw - sw) / 2;
                float sy = (bh - sh) / 2;
                Rect src = new Rect((int) sx, (int) sy, (int) (sx + sw), (int) (sy + sh));
                canvas.drawBitmap(bmp, src, dst, bitmapPaint);
            }
        } finally {
            clearPaint();
        }
        canvas.drawRect(dst, pipBorderPaint);
    }

    private void drawPipOverlay(Canvas canvas, Clip c, long localMs, int W, int H) {
        if (localMs < 0) localMs = 0;
        String type = c.type != null ? c.type : "image";
        Bitmap bmp = null;
        if ("video".equals(type)) {
            bmp = videoFrameBitmap(c, localMs);
        } else if ("image".equals(type)) {
            bmp = imageFrameBitmap(c, W, H);
        }

        float pw = W * 0.36f * Math.max(0.25f, c.scale);
        float ph;
        if (bmp != null && bmp.getWidth() > 0 && bmp.getHeight() > 0) {
            ph = pw * bmp.getHeight() / (float) bmp.getWidth();
        } else if ("color".equals(type)) {
            ph = pw * 9f / 16f;
        } else {
            return;
        }

        float margin = W * 0.04f;
        float dx, dy;
        switch (c.pipCorner) {
            case 1:
                dx = margin;
                dy = H - ph - margin;
                break;
            case 2:
                dx = W - pw - margin;
                dy = margin;
                break;
            case 3:
                dx = margin;
                dy = margin;
                break;
            default:
                dx = W - pw - margin;
                dy = H - ph - margin;
                break;
        }

        RectF dst = new RectF(dx, dy, dx + pw, dy + ph);
        applyCombinedColorFilter(c);
        try {
            if (bmp != null) {
                canvas.drawBitmap(bmp, null, dst, bitmapPaint);
            } else {
                pipFillPaint.setColor(parseColorSafe(c.src, Color.BLACK));
                canvas.drawRect(dst, pipFillPaint);
            }
        } finally {
            clearPaint();
        }
        pipBorderPaint.setStrokeWidth(Math.max(2, W * 0.004f));
        canvas.drawRoundRect(dst, 12, 12, pipBorderPaint);
    }

    private VideoState getVideoState(Clip c) {
        if (c == null || c.src == null || c.src.isEmpty()) return null;
        synchronized (videoStates) {
            VideoState vs = videoStates.get(c.id);
            if (vs == null) {
                if (isUiThread()) return null;
                vs = new VideoState();
                videoStates.put(c.id, vs);
            }
            vs.clipEndMs = c.endMs();
            return vs;
        }
    }

    private static boolean isUiThread() {
        return Looper.myLooper() == Looper.getMainLooper();
    }

    private static Bitmap nearestBucketFrame(VideoState vs, long bucket) {
        Bitmap best = null;
        long bestDist = Long.MAX_VALUE;
        for (Map.Entry<Long, Bitmap> e : vs.buckets.entrySet()) {
            Bitmap b = e.getValue();
            long d = Math.abs(e.getKey() - bucket);
            if (d < bestDist) {
                bestDist = d;
                best = b;
            }
        }
        return best;
    }

    /** The clip's decoder, opened if needed, or null when this phone can't decode it this way. */
    private SeqVideoDecoder decoderOf(VideoState vs, Clip c) {
        if (vs.seqDec != null && !vs.seqDec.isBroken() && c.src.equals(vs.seqDec.getPath())) return vs.seqDec;
        if (vs.seqDec != null) vs.seqDec.release();
        vs.seqDec = null;
        SeqVideoDecoder dec = new SeqVideoDecoder();
        dec.setMaxSize(isExport ? EXPORT_SIZE : PREVIEW_SIZE);
        if (!dec.open(c.src)) return null;
        if (dec.getDurationMs() > 0) vs.srcDurationMs = dec.getDurationMs();
        return vs.seqDec = dec;
    }

    /**
     * Frames of a reversed clip. Videos only decode forwards, so going back one frame means decoding
     * from the previous key frame every time; this takes the frames before the wanted one in the same go.
     */
    private void grabBackwards(VideoState vs, Clip c, SeqVideoDecoder dec, long bucket) {
        long step = stepMs(c);
        for (long at = Math.max(0, bucket - (BACKWARDS_BATCH - 1) * step); at < bucket; at += step) {
            Bitmap b = dec.getFrameAt(at, spare(vs));
            if (b == null) return;
            keep(vs, c, at, b);
        }
    }

    /** Slower, but copes with files that the decoder refuses. */
    private Bitmap grabFrameAt(VideoState vs, String src, long timeMs) {
        try {
            if (vs.mmr == null) {
                MediaMetadataRetriever mmr = new MediaMetadataRetriever();
                mmr.setDataSource(src);
                vs.mmr = mmr;
                String d = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                if (d != null && vs.srcDurationMs <= 0) vs.srcDurationMs = Long.parseLong(d);
            }
            if (Build.VERSION.SDK_INT >= 27) {
                int maxDim = isExport ? EXPORT_SIZE : PREVIEW_SIZE;
                return vs.mmr.getScaledFrameAtTime(
                        timeMs * 1000,
                        MediaMetadataRetriever.OPTION_CLOSEST,
                        maxDim, maxDim);
            }
            Bitmap full = vs.mmr.getFrameAtTime(timeMs * 1000, MediaMetadataRetriever.OPTION_CLOSEST);
            return full == null ? null : scaleDownIfNeeded(full, EXPORT_SIZE);
        } catch (Exception e) {
            return null;
        }
    }

    public static Bitmap applyExifRotation(String src, Bitmap bmp) {
        if (bmp == null) return null;
        try {
            ExifInterface exif = new ExifInterface(src);
            int rot = 0;
            int o = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            if (o == ExifInterface.ORIENTATION_ROTATE_90) rot = 90;
            else if (o == ExifInterface.ORIENTATION_ROTATE_180) rot = 180;
            else if (o == ExifInterface.ORIENTATION_ROTATE_270) rot = 270;
            if (rot != 0) {
                Matrix m = new Matrix();
                m.postRotate(rot);
                Bitmap r = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
                if (r != bmp) bmp.recycle();
                return r;
            }
        } catch (Exception ignored) {}
        return bmp;
    }

    private static void recycleQuietly(Bitmap b) {
        if (b != null && !b.isRecycled()) {
            try { b.recycle(); } catch (Exception ignored) {}
        }
    }

    private static Bitmap scaleDownIfNeeded(Bitmap bmp, int maxDim) {
        int w = bmp.getWidth();
        int h = bmp.getHeight();
        int m = Math.max(w, h);
        if (m <= maxDim) return bmp;
        float s = (float) maxDim / m;
        Bitmap scaled = Bitmap.createScaledBitmap(bmp,
                Math.max(1, Math.round(w * s)),
                Math.max(1, Math.round(h * s)), true);
        recycleQuietly(bmp);
        return scaled;
    }

    private void drawBitmapFit(Canvas canvas, Bitmap bmp, Clip c, int W, int H) {
        int bw = bmp.getWidth();
        int bh = bmp.getHeight();
        if (bw <= 0 || bh <= 0) return;

        int cl = (int) (bw * c.cropL);
        int ct = (int) (bh * c.cropT);
        int cr = (int) (bw * c.cropR);
        int cb = (int) (bh * c.cropB);
        if (cr <= cl || cb <= ct) {
            cl = 0; ct = 0; cr = bw; cb = bh;
        }
        float srcW = cr - cl;
        float srcH = cb - ct;

        int rot = ((int) c.rotation) % 360;
        if (rot < 0) rot += 360;
        float effW = (rot == 90 || rot == 270) ? H : W;
        float effH = (rot == 90 || rot == 270) ? W : H;

        boolean fullFrame = !drawingOverlay && rot == 0;
        if (fullFrame && "blur".equals(canvasMode)) {
            drawBlurBackdrop(canvas, bmp, cl, ct, cr, cb, W, H);
        }
        float fitScale = Math.min(effW / srcW, effH / srcH);
        float coverScale = Math.max(effW / srcW, effH / srcH);
        float base = (fullFrame && "fill".equals(canvasMode)) ? coverScale : fitScale;
        float scale = base * Math.max(0.1f, c.scale);
        float dw = srcW * scale;
        float dh = srcH * scale;
        float dx = (effW - dw) / 2f + c.posX * W / 2f;
        float dy = (effH - dh) / 2f + c.posY * H / 2f;

        canvas.save();
        if (c.flipH || c.flipV) {
            canvas.scale(c.flipH ? -1f : 1f, c.flipV ? -1f : 1f, W / 2f, H / 2f);
        }
        if (rot != 0) {
            canvas.translate(W / 2f, H / 2f);
            canvas.rotate(rot);
            canvas.translate(-effW / 2f, -effH / 2f);
        }
        Rect srcR = new Rect(cl, ct, cr, cb);
        RectF dstR = new RectF(dx, dy, dx + dw, dy + dh);
        canvas.drawBitmap(bmp, srcR, dstR, bitmapPaint);
        canvas.restore();
    }

    /**
     * Fills the frame with a soft, darkened, blurred copy of the picture: the frame is
     * shrunk to a tiny bitmap and stretched back with filtering, which is fast enough
     * for both preview and export.
     */
    private void drawBlurBackdrop(Canvas canvas, Bitmap bmp, int cl, int ct, int cr, int cb, int W, int H) {
        try {
            int sw = cr - cl, sh = cb - ct;
            if (sw <= 0 || sh <= 0) return;
            float k = 18f / Math.max(sw, sh);
            int tw = Math.max(2, Math.round(sw * k));
            int th = Math.max(2, Math.round(sh * k));
            Bitmap tiny = Bitmap.createBitmap(tw, th, Bitmap.Config.ARGB_8888);
            Canvas tc = new Canvas(tiny);
            tc.drawBitmap(bmp, new Rect(cl, ct, cr, cb), new RectF(0, 0, tw, th), blurPaint);
            float cover = Math.max((float) W / tw, (float) H / th) * 1.15f;
            float dw = tw * cover, dh = th * cover;
            canvas.drawBitmap(tiny, null, new RectF((W - dw) / 2f, (H - dh) / 2f, (W + dw) / 2f, (H + dh) / 2f), blurPaint);
            tiny.recycle();
            dimPaint.setColor(0x66000000);
            canvas.drawRect(0, 0, W, H, dimPaint);
        } catch (Throwable ignored) {
            // A backdrop is decoration; never let it break the frame.
        }
    }

    private void drawTexts(Canvas canvas, Project p, long timeMs, int W, int H) {
        if (p.textLayers == null) return;
        for (TextLayer t : p.textLayers) {
            if (t == null || t.text == null || t.text.isEmpty() || t.durationMs <= 0) continue;
            if (timeMs < t.startMs || timeMs >= t.startMs + t.durationMs) continue;
            drawText(canvas, t, timeMs - t.startMs, W, H);
        }
    }

    private void drawShapes(Canvas canvas, Project p, long timeMs, int W, int H) {
        if (p.shapes == null) return;
        for (ShapeLayer sh : p.shapes) {
            if (sh == null) continue;
            long local = timeMs - sh.startMs;
            if (local < 0 || local > sh.durationMs) continue;
            float cx = sh.posX * W;
            float cy = sh.posY * H;
            float sz = sh.size * Math.min(W, H);
            Paint pt = new Paint(Paint.ANTI_ALIAS_FLAG);
            pt.setColor(sh.color);
            pt.setStrokeWidth(sh.strokeWidth);
            pt.setStyle(sh.filled ? Paint.Style.FILL : Paint.Style.STROKE);
            canvas.save();
            canvas.rotate(sh.rotation, cx, cy);
            if ("circle".equals(sh.shape)) {
                canvas.drawCircle(cx, cy, sz / 2, pt);
            } else if ("rect".equals(sh.shape)) {
                canvas.drawRoundRect(new RectF(cx - sz / 2, cy - sz / 2, cx + sz / 2, cy + sz / 2), 12f, 12f, pt);
            } else if ("line".equals(sh.shape)) {
                canvas.drawLine(cx - sz / 2, cy, cx + sz / 2, cy, pt);
            } else if ("pixelate".equals(sh.shape)) {
                float pw = sz / 8f;
                for (int py = 0; py < 8; py++) {
                    for (int px = 0; px < 8; px++) {
                        float x = cx - sz / 2 + px * pw;
                        float y = cy - sz / 2 + py * pw;
                        pt.setColor((px + py) % 2 == 0 ? 0xCC222222 : 0xCC555555);
                        pt.setStyle(Paint.Style.FILL);
                        canvas.drawRect(x, y, x + pw, y + pw, pt);
                    }
                }
            } else {
                canvas.drawLine(cx - sz / 2, cy, cx + sz / 2, cy, pt);
                float hs = sz * 0.25f;
                Path path = new Path();
                path.moveTo(cx + sz / 2, cy);
                path.lineTo(cx + sz / 2 - hs, cy - hs * 0.7f);
                path.lineTo(cx + sz / 2 - hs, cy + hs * 0.7f);
                path.close();
                pt.setStyle(Paint.Style.FILL);
                canvas.drawPath(path, pt);
            }
            canvas.restore();
        }
    }

    private static float textSize(TextLayer t, int H) {
        return Math.max(4, t.sizeSp * (H / 800f));
    }

    private static void setFont(Paint p, TextLayer t, int H) {
        p.setTypeface("serif".equals(t.font) ? Typeface.create(Typeface.SERIF, Typeface.BOLD)
                : "mono".equals(t.font) ? com.novacut.mobile.ui.ThemeHelper.font(-1)
                : "display".equals(t.font) ? Typeface.create("sans-serif-black", Typeface.NORMAL)
                : com.novacut.mobile.ui.ThemeHelper.font(700));
        p.setTextSize(textSize(t, H));
    }

    /** The place of a text on a picture of this size, once its entrance is over. */
    public static RectF textBounds(TextLayer t, int W, int H) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        setFont(p, t, H);
        String[] lines = (t.text == null ? "" : t.text).split("\n");
        float w = 0, h = (p.getFontMetrics().descent - p.getFontMetrics().ascent) * lines.length;
        for (String line : lines) w = Math.max(w, p.measureText(line));
        w = w / 2 + p.getTextSize() * 0.45f;
        h = h / 2 + p.getTextSize() * 0.28f;
        return new RectF(t.posX * W - w, t.posY * H - h, t.posX * W + w, t.posY * H + h);
    }

    private void drawText(Canvas canvas, TextLayer t, long localMs, int W, int H) {
        float textSizePx = textSize(t, H);
        String animIn = t.animIn != null ? t.animIn : "none";
        String animOut = t.animOut != null ? t.animOut : "none";
        float alpha = 1f;
        float dx = 0f;
        float dy = 0f;
        float scale = 1f;
        int chars = -1;
        final long ANIM_MS = 400;
        if (!"none".equals(animIn) && localMs < ANIM_MS) {
            float k = Math.max(0f, localMs / (float) ANIM_MS);
            switch (animIn) {
                case "fade":
                    alpha = k;
                    break;
                case "slide-up":
                    dy = (1 - k) * 80;
                    alpha = k;
                    break;
                case "slide-down":
                    dy = -(1 - k) * 80;
                    alpha = k;
                    break;
                case "slide-left":
                    dx = -(1 - k) * 120;
                    alpha = k;
                    break;
                case "zoom":
                    scale = 0.6f + 0.4f * k;
                    alpha = k;
                    break;
                case "pop":
                    scale = k < 0.7f ? (0.3f + (k / 0.7f) * 0.85f) : (1.15f - ((k - 0.7f) / 0.3f) * 0.15f);
                    alpha = Math.min(1f, k * 1.5f);
                    break;
                case "typewriter":
                    chars = (int) (t.text.length() * Math.min(1f, localMs / 800f));
                    break;
                default:
                    break;
            }
        }
        long remain = t.durationMs - localMs;
        if ("fade".equals(animOut) && remain < ANIM_MS) {
            alpha = Math.min(alpha, Math.max(0f, remain / (float) ANIM_MS));
        }
        if (alpha <= 0) return;

        String shown = chars >= 0
                ? t.text.substring(0, Math.max(0, Math.min(chars, t.text.length())))
                : t.text;

        textPaint.setColor(t.color);
        textPaint.setAlpha((int) (alpha * 255));
        setFont(textPaint, t, H);
        // Text without a background gets a soft shadow so it reads on any footage.
        if (t.bgColor == 0) {
            textPaint.setShadowLayer(textSizePx * 0.12f, 0, textSizePx * 0.04f,
                    ((int) (alpha * 0x99)) << 24);
        } else {
            textPaint.clearShadowLayer();
        }
        textPaint.setTextAlign(Paint.Align.CENTER);

        float cx = t.posX * W;
        float cy = t.posY * H;

        String[] lines = shown.split("\n");
        Paint.FontMetrics fm = textPaint.getFontMetrics();
        float lineH = fm.descent - fm.ascent;
        float totalH = lineH * lines.length;

        canvas.save();
        canvas.translate(cx + dx, cy + dy);
        canvas.scale(scale, scale);

        if (t.bgColor != 0) {
            float maxW = 0;
            for (String line : lines) {
                maxW = Math.max(maxW, textPaint.measureText(line));
            }
            float padX = textSizePx * 0.45f;
            float padY = textSizePx * 0.28f;
            bgPaint.setColor(t.bgColor);
            int baseAlpha = (t.bgColor >>> 24);
            if (baseAlpha == 0) baseAlpha = 200;
            bgPaint.setAlpha((int) (alpha * baseAlpha));
            pillRect.set(-maxW / 2f - padX, -totalH / 2f - padY, maxW / 2f + padX, totalH / 2f + padY);
            canvas.drawRoundRect(pillRect, textSizePx * 0.3f, textSizePx * 0.3f, bgPaint);
        }

        float y = -totalH / 2f - fm.ascent;
        for (String line : lines) {
            canvas.drawText(line, 0, y, textPaint);
            y += lineH;
        }
        canvas.restore();
        textPaint.setAlpha(255);
    }

    private Bitmap decodeBitmap(String src, int targetW, int targetH) {
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(src, bounds);
            int bw = bounds.outWidth;
            int bh = bounds.outHeight;
            if (bw <= 0 || bh <= 0) return null;

            int sample = 1;
            int maxDim = Math.max(targetW, targetH);
            if (maxDim <= 0) maxDim = 1080;
            while ((bw / (sample * 2)) >= maxDim && (bh / (sample * 2)) >= maxDim) {
                sample *= 2;
            }
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
            Bitmap bmp = BitmapFactory.decodeFile(src, opts);
            return applyExifRotation(src, bmp);
        } catch (Exception e) {
            return null;
        } catch (OutOfMemoryError e) {
            clearCache();
            return null;
        }
    }

    public void clearCache() {
        synchronized (images) {
            images.clear();
        }
        List<VideoState> open;
        synchronized (videoStates) {
            open = new ArrayList<>(videoStates.values());
            videoStates.clear();
            stills.clear();
        }
        for (VideoState vs : open) close(vs);
    }

    /** Closes the videos used longest ago when too many are open. Not for the UI thread. */
    public void closeIdleVideos() {
        List<VideoState> close = new ArrayList<>();
        synchronized (videoStates) {
            long now = SystemClock.uptimeMillis();
            while (videoStates.size() > MAX_OPEN_VIDEOS) {
                String oldest = null;
                long at = now - 1000;
                for (Map.Entry<String, VideoState> e : videoStates.entrySet()) {
                    if (e.getValue().usedAt < at) {
                        at = e.getValue().usedAt;
                        oldest = e.getKey();
                    }
                }
                if (oldest == null) break;
                VideoState vs = videoStates.remove(oldest);
                if (vs.lastGood != null) stills.put(oldest, vs.lastGood);
                if (stills.size() > MAX_STILLS) stills.remove(stills.keySet().iterator().next());
                close.add(vs);
            }
        }
        for (VideoState vs : close) close(vs);
    }

    /** An export never goes back, so a clip that is over (and its transition with it) isn't needed again. */
    private void closeVideosBefore(long timeMs) {
        List<VideoState> over = new ArrayList<>();
        synchronized (videoStates) {
            for (Iterator<VideoState> all = videoStates.values().iterator(); all.hasNext(); ) {
                VideoState vs = all.next();
                if (vs.clipEndMs + 3000 < timeMs) {
                    over.add(vs);
                    all.remove();
                }
            }
        }
        for (VideoState vs : over) close(vs);
    }

    private static void close(VideoState vs) {
        synchronized (vs.decoding) {
            if (vs.seqDec != null) vs.seqDec.release();
            vs.seqDec = null;
            if (vs.mmr != null) {
                try { vs.mmr.release(); } catch (Exception ignored) {}
            }
            vs.mmr = null;
            // The pictures may still be on the screen: the garbage collector takes them when they aren't.
            synchronized (vs) {
                vs.buckets.clear();
                vs.spare.clear();
            }
        }
    }

    private int parseColorSafe(String hex, int fallback) {
        if (hex == null || hex.isEmpty()) return fallback;
        try {
            return Color.parseColor(hex);
        } catch (Exception e) {
            return fallback;
        }
    }
}
