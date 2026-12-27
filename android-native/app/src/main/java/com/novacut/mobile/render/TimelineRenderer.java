package com.novacut.mobile.render;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.RadialGradient;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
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
import com.novacut.mobile.ui.ThemeHelper;

import java.io.File;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Draws a project at a moment, the way app/js/render.js does: everything is placed and measured in the
 * units of a small picture (360 by 640 for a vertical video) and drawn larger, so the preview, the export
 * and the web editor show the same thing.
 */
public class TimelineRenderer {

    private static final String TAG = "NovaCutRenderer";
    private static final int BACKDROP = 0xFF05070B;
    private static final int[][] SCENES = {{0xFF0F172A, 0xFF3730A3, 0xFF701A75}, {0xFF7C2D12, 0xFFEA580C, 0xFF311042}, {0xFF022C22, 0xFF0D9488, 0xFF1E1B4B},
            {0xFF090D16, 0xFF1E1B4B, 0xFF0F766E}, {0xFF1C1917, 0xFFB45309, 0xFF0F172A}, {0xFF1E1B4B, 0xFF701A75, 0xFF090D16}};
    private static final String[] SCENE_NAMES = {"neon", "sunset", "aurora", "cyber", "gold", "cosmic"};
    private static final int GRAIN = 128;
    private static final int MOSAIC = 8;

    /** Written over a clip whose file is gone, in the user's language. */
    public static String missingText = "";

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

    public void setExportMode(boolean export) {
        isExport = export;
    }

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint over = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final TextPainter texts = new TextPainter();
    private final Soft soft = new Soft();
    private BitmapShader grain;
    /** Pixels of the canvas in one unit of the picture. */
    private float px = 1;
    /** The size of the canvas. */
    private int width = 1080, height = 1920;
    /** How deep inside a mosaic, which draws what is under it once more. */
    private int inMosaic;

    /** The size of the picture in units, for an output of this shape. */
    static float[] units(float w, float h) {
        float shape = w / h;
        if (Math.abs(shape - 1) < 0.02f) return new float[]{480, 480};
        if (Math.abs(shape - 0.8f) < 0.02f) return new float[]{432, 540};
        return shape > 1 ? new float[]{360 * shape, 360} : new float[]{360, 360 / shape};
    }

    public void drawFrame(Canvas canvas, Project p, long timeMs, int width, int height) {
        if (canvas == null || p == null || width <= 0 || height <= 0) return;
        this.width = width;
        this.height = height;
        float[] size = units(width, height);
        px = width / size[0];
        int saved = canvas.save();
        try {
            canvas.clipRect(0, 0, width, height);
            canvas.drawColor(BACKDROP);
            canvas.scale(width / size[0], height / size[1]);
            drawPictures(canvas, p, timeMs, size[0], size[1], Integer.MAX_VALUE);
            for (TextLayer t : p.textLayers) {
                if (t == null || t.text == null || t.text.isEmpty() || timeMs < t.startMs || timeMs >= t.endMs()) continue;
                texts.draw(canvas, t, timeMs - t.startMs, size[0], size[1]);
            }
        } catch (Exception e) {
            Log.w(TAG, "drawFrame failed at " + timeMs, e);
        }
        canvas.restoreToCount(saved);
        if (isExport) closeVideosBefore(timeMs);
    }

    /** The place of a text on a picture of this size, once its entrance is over. */
    public static RectF textBounds(TextLayer t, int width, int height) {
        float[] size = units(width, height);
        RectF r = new TextPainter().bounds(t, size[0], size[1]);
        float x = width / size[0], y = height / size[1];
        return new RectF(r.left * x, r.top * y, r.right * x, r.bottom * y);
    }

    /** Clips, the clips over them, and the first {@code shapes} shapes. */
    private void drawPictures(Canvas canvas, Project p, long timeMs, float W, float H, int shapes) {
        Clip active = findActiveClip(p, timeMs);
        if (active != null) {
            Clip prev = clipBeforeTransition(p, active, timeMs);
            long localMs = timeMs - active.startMs;
            if (prev == null) drawContent(canvas, active, localMs, W, H, 1);
            else drawTransition(canvas, active.transitionIn, Math.max(0, Math.min(1, localMs / (float) Math.max(1, active.transitionMs))),
                    // It just goes on past its end, so its movement doesn't stop or jump when the transition starts.
                    fade -> drawContent(canvas, prev, timeMs - prev.startMs, W, H, fade), fade -> drawContent(canvas, active, localMs, W, H, fade), W, H);
        }
        for (Clip c : p.clips) {
            if (c != null && c.isOverlay() && timeMs >= c.startMs && timeMs < c.endMs()) drawOverlay(canvas, c, timeMs - c.startMs, W, H);
        }
        for (int i = 0; i < Math.min(shapes, p.shapes.size()); i++) {
            ShapeLayer s = p.shapes.get(i);
            if (s == null || timeMs < s.startMs || timeMs >= s.endMs()) continue;
            if ("pixelate".equals(s.shape)) drawMosaic(canvas, p, timeMs, i, W, H);
            else drawShape(canvas, s, W, H);
        }
    }

    /** Draws one of the two pictures, as opaque as asked for. */
    public interface Part {
        void draw(float fade);
    }

    /** Draws the clip that comes in over the one that goes out, {@code k} of the way through. */
    public static void drawTransition(Canvas canvas, String tr, float k, Part out, Part in, float W, float H) {
        if ("dip".equals(tr) || "flash".equals(tr)) {
            // Through black or white: the old clip goes, then the new one comes.
            (k < 0.5f ? out : in).draw(1);
            canvas.drawColor(Math.round(255 * (1 - Math.abs(k - 0.5f) * 2)) << 24 | ("dip".equals(tr) ? 0 : 0xFFFFFF));
            return;
        }
        float ease = 1 - (float) Math.pow(1 - k, 3), fade = 1;
        int saved = canvas.save();
        if ("push".equals(tr)) canvas.translate(-ease * W, 0);
        out.draw(1);
        canvas.restoreToCount(saved);
        canvas.save();
        switch (tr) {
            case "fade":
                fade = k;
                break;
            case "slide":
            case "push":
                canvas.translate((1 - ease) * W, 0);
                break;
            case "slideUp":
                canvas.translate(0, (1 - ease) * H);
                break;
            case "zoom":
            case "spin":
                if ("spin".equals(tr)) canvas.rotate((1 - ease) * -90, W / 2, H / 2);
                canvas.scale(0.65f + 0.35f * k, 0.65f + 0.35f * k, W / 2, H / 2);
                fade = k;
                break;
            case "wipe":
                canvas.clipRect(0, 0, W * k, H);
                break;
            case "iris": {
                Path circle = new Path();
                circle.addCircle(W / 2, H / 2, (float) Math.hypot(W, H) / 2 * ease, Path.Direction.CW);
                canvas.clipPath(circle);
                break;
            }
            case "glitch":
                canvas.translate((float) Math.sin(k * 30) * (1 - k) * 22, 0);
                break;
            default:
        }
        in.draw(fade);
        canvas.restoreToCount(saved);
    }

    /** The clip before another one on the main track. */
    private static Clip findPrevClip(Project p, Clip active) {
        Clip before = null;
        for (Clip c : p.clips) {
            if (c == active) return before;
            if (c != null && !c.isOverlay() && c.durationMs > 0) before = c;
        }
        return null;
    }

    public Clip findActiveClip(Project p, long timeMs) {
        for (Clip c : p.clips) {
            if (c != null && !c.isOverlay() && timeMs >= c.startMs && timeMs < c.endMs()) return c;
        }
        return null;
    }

    /** Split screens and small windows. */
    private void drawOverlay(Canvas canvas, Clip c, long localMs, float W, float H) {
        int saved = canvas.save();
        if (!"none".equals(c.splitMode)) {
            canvas.clipRect("right".equals(c.splitMode) ? W / 2 : 0, "bottom".equals(c.splitMode) ? H / 2 : 0,
                    "left".equals(c.splitMode) ? W / 2 : W, "top".equals(c.splitMode) ? H / 2 : H);
            drawContent(canvas, c, localMs, W, H, 1);
        } else if (c.pipCorner == Clip.FREE) {
            drawContent(canvas, c, localMs, W, H, 1);
        } else {
            float w = W * 0.36f, h = H * 0.36f, pad = 16;
            canvas.translate(c.pipCorner == 1 || c.pipCorner == 3 ? pad : W - w - pad, c.pipCorner == 2 || c.pipCorner == 3 ? pad : H - h - pad);
            Path window = new Path();
            window.addRoundRect(0, 0, w, h, 10, 10, Path.Direction.CW);
            canvas.clipPath(window);
            drawContent(canvas, c, localMs, w, h, 1);
            line.reset();
            line.setAntiAlias(true);
            line.setStyle(Paint.Style.STROKE);
            line.setStrokeWidth(2.5f);
            line.setColor(Color.WHITE);
            canvas.drawRect(0, 0, w, h, line);
        }
        canvas.restoreToCount(saved);
    }

    // ---------- One clip ----------

    /** A clip at its place, with its colors, its look and its finish. */
    private void drawContent(Canvas canvas, Clip c, long localMs, float W, float H, float fade) {
        Bitmap picture = "video".equals(c.type) ? videoFrameBitmap(c, localMs) : "image".equals(c.type) ? imageFrameBitmap(c, width, height) : null;
        drawContent(canvas, c, picture, localMs, W, H, fade);
    }

    private void drawContent(Canvas canvas, Clip c, Bitmap picture, long localMs, float W, float H, float fade) {
        boolean plain = bypassColorGrading;
        Clip.Pose pose = c.pose(localMs);
        int alpha = Math.round(255 * Math.max(0, Math.min(1, pose.opacity * fade)));
        float blur = plain ? 0 : Look.blur(c);
        List<ColorMatrix> colors = Look.steps(c, plain, 1);
        String what = c.id + (inMosaic > 0 ? "m" : "") + (plain ? "p" : "");
        String shows = blur <= 0 && !"blur".equals(c.fit) ? "" : Look.key(c) + " " + (picture == null ? localMs
                : System.identityHashCode(picture) + "." + picture.getGenerationId()) + " " + c.fit + c.flipH + c.flipV + W + "x" + H;
        if (blur > 0) {
            String place = " " + pose.posX + " " + pose.posY + " " + pose.scale + " " + pose.rotation;
            soft.draw(canvas, what, shows + place, W, H, blur, px, alpha, small -> drawPlaced(small, c, pose, picture, localMs, W, H, 255, colors, what, shows));
        } else {
            drawPlaced(canvas, c, pose, picture, localMs, W, H, alpha, colors, what, shows);
        }
        if (plain || c.pip && c.pipCorner == Clip.FREE) return; // those two would cover the whole frame, not only the clip
        float dark = Look.vignette(c), speckle = Look.grain(c);
        if (dark > 0) {
            over.reset();
            over.setShader(new RadialGradient(W / 2, H / 2, Math.max(W, H) * 0.65f, new int[]{0, 0, Math.round(255 * dark * fade) << 24},
                    new float[]{0, 0.25f, 1}, Shader.TileMode.CLAMP));
            canvas.drawRect(0, 0, W, H, over);
        }
        if (speckle > 0) drawGrain(canvas, speckle * 0.42f * fade, localMs, W, H);
    }

    private void drawPlaced(Canvas canvas, Clip c, Clip.Pose pose, Bitmap picture, long localMs, float W, float H, int alpha, List<ColorMatrix> colors,
                            String what, String shows) {
        int saved = canvas.save();
        boolean scene = picture == null && "scene".equals(c.type);
        if (alpha < 255 && !scene && !colors.isEmpty()) {
            // The colors are those of the picture itself, not of one that is half gone.
            canvas.saveLayerAlpha(null, alpha);
            alpha = 255;
        }
        ColorFilter filter = scene ? null : layers(canvas, colors);
        canvas.translate(W / 2 + pose.posX * W / 2, H / 2 + pose.posY * H / 2);
        canvas.scale(c.flipH ? -1 : 1, c.flipV ? -1 : 1);
        canvas.rotate(pose.rotation);
        canvas.scale(pose.scale, pose.scale);
        canvas.translate(-W / 2, -H / 2);
        paint.setAlpha(alpha);
        paint.setColorFilter(filter);
        if (picture != null) {
            Rect part = new Rect(Math.round(picture.getWidth() * c.cropL), Math.round(picture.getHeight() * c.cropT),
                    Math.round(picture.getWidth() * c.cropR), Math.round(picture.getHeight() * c.cropB));
            if (part.isEmpty()) part.set(0, 0, picture.getWidth(), picture.getHeight());
            float cover = Math.max(W / part.width(), H / part.height());
            if ("blur".equals(c.fit)) {
                // The same picture, large and out of focus, fills what the whole picture leaves empty.
                canvas.save();
                canvas.clipRect(0, 0, W, H);
                List<ColorMatrix> dim = Look.steps(c, bypassColorGrading, 0.62f);
                soft.draw(canvas, what + "b", shows, W, H, Math.min(W, H) * 0.045f, px, alpha, small -> {
                    Paint p = new Paint(Paint.FILTER_BITMAP_FLAG);
                    int before = small.save();
                    p.setColorFilter(layers(small, dim));
                    place(small, picture, part, cover * 1.18f, W, H, p);
                    small.restoreToCount(before);
                });
                canvas.restore();
            }
            place(canvas, picture, part, "fill".equals(c.fit) || c.fit == null ? cover : Math.min(W / part.width(), H / part.height()), W, H, paint);
        } else if (scene) {
            drawScene(canvas, c, mediaTime(c, localMs, 0) / 1000f, W, H, colors);
        } else if ("color".equals(c.type)) {
            paint.setColor(parseColorSafe(c.src, Color.BLACK));
            paint.setAlpha(alpha);
            canvas.drawRect(0, 0, W, H, paint);
        } else {
            drawMissing(canvas, c, W, H);
        }
        paint.setColorFilter(null);
        canvas.restoreToCount(saved);
    }

    /** Opens a layer for every step but the first, which is for the paint of what comes next. */
    private static ColorFilter layers(Canvas canvas, List<ColorMatrix> steps) {
        for (int i = steps.size() - 1; i > 0; i--) {
            Paint p = new Paint();
            p.setColorFilter(new ColorMatrixColorFilter(steps.get(i)));
            canvas.saveLayer(null, p);
        }
        return steps.isEmpty() ? null : new ColorMatrixColorFilter(steps.get(0));
    }

    private static void place(Canvas canvas, Bitmap b, Rect part, float scale, float W, float H, Paint paint) {
        float w = part.width() * scale / 2, h = part.height() * scale / 2;
        canvas.drawBitmap(b, part, new RectF(W / 2 - w, H / 2 - h, W / 2 + w, H / 2 + h), paint);
    }

    /** Shown while a file is being opened, or when it is gone. */
    private void drawMissing(Canvas canvas, Clip c, float W, float H) {
        paint.setColorFilter(null);
        paint.setColor(0xFF18181B);
        canvas.drawRect(0, 0, W, H, paint);
        if (c.src != null && new File(c.src).exists()) return;
        line.reset();
        line.setAntiAlias(true);
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeWidth(3);
        line.setColor(0x5994A3B8);
        line.setPathEffect(new DashPathEffect(new float[]{10, 8}, 0));
        canvas.drawRect(W * 0.1f, H * 0.1f, W * 0.9f, H * 0.9f, line);
        line.reset();
        line.setAntiAlias(true);
        line.setColor(0xFF94A3B8);
        line.setTextAlign(Paint.Align.CENTER);
        line.setTypeface(ThemeHelper.font(800));
        line.setTextSize(Math.round(W * 0.05f));
        canvas.drawText(missingText, W / 2, H / 2 - (line.ascent() + line.descent()) / 2, line);
    }

    /** A background that moves. It has few colors, so they are changed before they are drawn. */
    private void drawScene(Canvas canvas, Clip c, float sec, float W, float H, List<ColorMatrix> look) {
        int[] colors = SCENES[0];
        for (int i = 0; i < SCENES.length; i++) if (c.src != null && c.src.contains(SCENE_NAMES[i])) colors = SCENES[i];
        int n = look.isEmpty() ? 2 : 32;
        int[] ground = new int[n + 1];
        for (int i = 0; i <= n; i++) {
            float k = 2f * i / n;
            ground[i] = Look.color(mix(colors[k < 1 ? 0 : 1], colors[k < 1 ? 1 : 2], k < 1 ? k : k - 1), look);
        }
        paint.setShader(new LinearGradient(0, 0, W, H, ground, null, Shader.TileMode.CLAMP));
        canvas.drawRect(0, 0, W, H, paint);
        int steps = look.isEmpty() ? 8 : 16;
        for (int i = 0; i < 7; i++) {
            double angle = sec * (0.75 + i * 0.18) + i * 1.05;
            float x = W * (0.5f + 0.30f * (float) Math.cos(angle)), y = H * (0.5f + 0.27f * (float) Math.sin(angle * 0.9));
            float reach = Math.min(W, H) * (0.10f + (i % 3) * 0.06f);
            // A browser darkens the color on its way to nothing, Android doesn't: this gives it the colors on the way.
            int color = i % 2 == 0 ? 0x6366F1 : 0xFF6B35;
            float strength = i % 2 == 0 ? 0.58f : 0.52f;
            int[] fading = new int[steps + 1];
            float[] at = new float[steps + 1];
            for (int s = 0; s <= steps; s++) {
                float left = 1 - s / (float) steps;
                fading[s] = Math.round(255 * strength * left) << 24 | Look.color(mix(0, color, left), look) & 0xFFFFFF;
                at[s] = (2 + (reach - 2) * s / steps) / reach;
            }
            paint.setShader(new RadialGradient(x, y, reach, fading, at, Shader.TileMode.CLAMP));
            canvas.drawCircle(x, y, reach, paint);
        }
        paint.setShader(null);
        int alpha = paint.getAlpha();
        paint.setColor(Look.color(Color.WHITE, look));
        paint.setAlpha(Math.round(alpha * 0.11f));
        float step = H / 10;
        for (float y = sec * 45 % step; y < H; y += step) canvas.drawRect(0, y - 0.6f, W, y + 0.6f, paint);
        paint.setColor(Color.BLACK);
        paint.setAlpha(alpha);
    }

    /** The color {@code k} of the way from one to another. */
    private static int mix(int from, int to, float k) {
        int out = 0;
        for (int shift = 0; shift < 32; shift += 8) out |= Math.round((from >>> shift & 255) * (1 - k) + (to >>> shift & 255) * k) << shift;
        return out;
    }

    /** Film grain: the same speckled tile, moved to another place for every picture. */
    private void drawGrain(Canvas canvas, float amount, long localMs, float W, float H) {
        boolean overlay = Build.VERSION.SDK_INT >= 28; // older versions can't mix it in this way on the screen
        if (grain == null) {
            int[] tile = new int[GRAIN * GRAIN];
            int seed = 20261221; // always the same speckles, so two exports of a project are the same
            for (int i = 0; i < tile.length; i++) {
                seed = seed * 1664525 + 1013904223;
                int v = seed >>> 24;
                tile[i] = overlay ? Color.rgb(v, v, v) : v > 127 ? (v - 128) << 24 | 0xFFFFFF : (127 - v) << 24;
            }
            grain = new BitmapShader(Bitmap.createBitmap(tile, GRAIN, GRAIN, Bitmap.Config.ARGB_8888), Shader.TileMode.REPEAT, Shader.TileMode.REPEAT);
        }
        long frame = Math.max(0, localMs) / 40;
        over.reset();
        over.setFilterBitmap(true);
        over.setShader(grain);
        over.setAlpha(Math.round(255 * amount));
        if (overlay) over.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.OVERLAY));
        canvas.save();
        canvas.clipRect(0, 0, W, H);
        canvas.translate(-(frame * 53 % GRAIN), -(frame * 31 % GRAIN));
        canvas.drawRect(0, 0, W + GRAIN, H + GRAIN, over);
        canvas.restore();
    }

    /** A copy of {@code frame} with the clip's look and color settings, for the tiles of the pickers. */
    public static Bitmap lookPreview(Bitmap frame, Clip look) {
        TimelineRenderer r = new TimelineRenderer();
        Bitmap out = Bitmap.createBitmap(frame.getWidth(), frame.getHeight(), Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        float[] size = units(out.getWidth(), out.getHeight());
        r.px = out.getWidth() / size[0];
        canvas.scale(r.px, r.px);
        r.drawContent(canvas, look, frame, 0, size[0], size[1], 1);
        return out;
    }

    // ---------- Shapes ----------

    private void drawShape(Canvas canvas, ShapeLayer s, float W, float H) {
        float half = s.size * Math.min(W, H) / 2;
        line.reset();
        line.setAntiAlias(true);
        line.setColor(s.color);
        line.setStrokeWidth(s.strokeWidth);
        line.setStyle(s.filled ? Paint.Style.FILL : Paint.Style.STROKE);
        canvas.save();
        canvas.translate(s.posX * W, s.posY * H);
        canvas.rotate(s.rotation);
        switch (s.shape) {
            case "circle":
                canvas.drawCircle(0, 0, half, line);
                break;
            case "rect":
                canvas.drawRoundRect(-half, -half, half, half, 10, 10, line);
                break;
            case "line":
                canvas.drawLine(-half, 0, half, 0, line);
                break;
            default: {
                canvas.drawLine(-half, 0, half, 0, line);
                Path head = new Path();
                head.moveTo(half, 0);
                head.lineTo(half - half * 0.56f, -half * 0.4f);
                head.lineTo(half - half * 0.56f, half * 0.4f);
                head.close();
                line.setStyle(Paint.Style.FILL);
                canvas.drawPath(head, line);
            }
        }
        canvas.restore();
    }

    /** Hides what is under it, such as a face or a number plate: one color for each of its 64 squares. */
    private void drawMosaic(Canvas canvas, Project p, long timeMs, int index, float W, float H) {
        if (inMosaic >= 2) return; // several on top of each other hide enough
        ShapeLayer s = p.shapes.get(index);
        float side = s.size * Math.min(W, H), left = s.posX * W - side / 2, top = s.posY * H - side / 2;
        if (side <= 0) return;
        final int each = 8, size = MOSAIC * each;
        Bitmap under = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas small = new Canvas(under);
        small.drawColor(BACKDROP);
        small.scale(size / side, size / side);
        small.translate(-left, -top);
        float was = px;
        px = size / side;
        inMosaic++;
        try {
            drawPictures(small, p, timeMs, W, H, index);
        } finally {
            inMosaic--;
            px = was;
        }
        int[] all = new int[size * size];
        under.getPixels(all, 0, size, 0, 0, size, size);
        line.reset();
        float block = side / MOSAIC, overlap = 0.5f / px;
        for (int y = 0; y < MOSAIC; y++) {
            for (int x = 0; x < MOSAIC; x++) {
                int r = 0, g = 0, b = 0;
                for (int i = 0; i < each * each; i++) {
                    int c = all[(y * each + i / each) * size + x * each + i % each];
                    r += c >> 16 & 255;
                    g += c >> 8 & 255;
                    b += c & 255;
                }
                line.setColor(Color.rgb(r / (each * each), g / (each * each), b / (each * each)));
                float from = left + x * block, down = top + y * block;
                canvas.drawRect(from, down, from + block + (x < MOSAIC - 1 ? overlap : 0), down + block + (y < MOSAIC - 1 ? overlap : 0), line);
            }
        }
    }

    // ---------- Pictures of files ----------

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
            if (c != null && c != active && c.isOverlay() && timeMs >= c.startMs && timeMs < c.endMs()) {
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

    /** The clip that is still seen while the transition into {@code active} runs, or null. */
    private Clip clipBeforeTransition(Project p, Clip active, long timeMs) {
        String tr = active.transitionIn;
        boolean running = tr != null && !"none".equals(tr) && timeMs - active.startMs < active.transitionMs;
        return running ? findPrevClip(p, active) : null;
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

    /** Takes the green out, softly at the edges. The same as in app/js/media.js. */
    static Bitmap applyChromaKey(Bitmap src) {
        int w = src.getWidth();
        int h = src.getHeight();
        if (w <= 0 || h <= 0) return null;
        Bitmap out = src.copy(Bitmap.Config.ARGB_8888, true);
        out.setHasAlpha(true);
        int[] all = new int[w * h];
        out.getPixels(all, 0, w, 0, 0, w, h);
        for (int i = 0; i < all.length; i++) {
            int p = all[i], r = p >> 16 & 0xff, g = p >> 8 & 0xff, b = p & 0xff, other = Math.max(r, b), diff = g - other;
            if (g <= 45 || diff <= 16) continue;
            if (diff > 48) {
                all[i] = 0;
            } else {
                int alpha = Math.round((p >>> 24) * (1 - (diff - 16) / 32f));
                all[i] = alpha << 24 | r << 16 | Math.min(g, other + 8) << 8 | b; // and no green glow on what is left
            }
        }
        out.setPixels(all, 0, w, 0, 0, w, h);
        return out;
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
        soft.clear();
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

    private static int parseColorSafe(String hex, int fallback) {
        if (hex == null || hex.isEmpty()) return fallback;
        try {
            return Color.parseColor(hex);
        } catch (Exception e) {
            return fallback;
        }
    }
}
