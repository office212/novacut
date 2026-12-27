package com.novacut.mobile.ui;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.media.MediaMetadataRetriever;
import android.os.Build;
import android.util.LruCache;

import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.render.TimelineRenderer;

import java.util.Collections;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/** Small pictures of clips, read in the background and kept in memory. */
final class ClipThumbs {
    private static final int SIZE = 144;

    private final EditorActivity ed;
    /** One worker for all of them, so that scrolling the timeline doesn't start a thread per picture. */
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final LruCache<String, Bitmap> frames = new LruCache<>(260);
    /** Frames being made, or that could not be made: each is tried once. */
    private final Set<String> requested = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private MediaMetadataRetriever reader;
    private String readerSrc;

    ClipThumbs(EditorActivity activity) {
        ed = activity;
    }

    private static String key(Clip c, long srcMs) {
        return c.src + "|" + ("image".equals(c.type) ? 0 : srcMs / 1000);
    }

    /** The clip's picture near {@code srcMs}; null while it is being read, and then the timeline draws again. */
    Bitmap frameFor(Clip c, long srcMs) {
        final String key = key(c, srcMs);
        Bitmap b = frames.get(key);
        if (b != null || worker.isShutdown() || !requested.add(key)) return b;
        final Clip copy = c.copy();
        worker.execute(() -> {
            Bitmap made = read(copy, srcMs / 1000 * 1000);
            if (made == null) return;
            frames.put(key, made);
            requested.remove(key); // pushed out of memory, it may be read again
            ed.runOnUiThread(() -> {
                if (ed.timeline != null) ed.timeline.invalidate();
            });
        });
        return null;
    }

    /** Hands over the clip's picture in each of these looks. */
    void looks(Clip c, Clip[] looks, Consumer<Bitmap[]> then) {
        if (worker.isShutdown()) return;
        final Clip copy = c.copy();
        worker.execute(() -> {
            String key = key(copy, copy.srcStartMs);
            Bitmap base = frames.get(key);
            if (base == null) base = read(copy, copy.srcStartMs / 1000 * 1000);
            if (base == null) return;
            frames.put(key, base);
            final Bitmap[] out = new Bitmap[looks.length];
            for (int i = 0; i < looks.length; i++) out[i] = TimelineRenderer.lookPreview(base, looks[i]);
            ed.runOnUiThread(() -> then.accept(out));
        });
    }

    /** Hands over a picture of a built-in background, as wide as a tile of the library. */
    void scene(String src, Consumer<Bitmap> then) {
        if (worker.isShutdown()) return;
        worker.execute(() -> {
            Clip c = new Clip();
            c.type = "scene";
            c.src = src;
            final Bitmap b = draw(c, 1200, 320, 180);
            ed.runOnUiThread(() -> then.accept(b));
        });
    }

    void close() {
        worker.execute(() -> {
            try {
                if (reader != null) reader.release();
            } catch (Exception ignored) {
                // It is gone either way.
            }
        });
        worker.shutdown();
    }

    /** Reads one square picture, without the clip's own look. Runs on the worker only. */
    private Bitmap read(Clip c, long srcMs) {
        try {
            switch (c.type) {
                case "video":
                    if (reader == null || !c.src.equals(readerSrc)) {
                        if (reader != null) reader.release();
                        reader = new MediaMetadataRetriever();
                        reader.setDataSource(c.src);
                        readerSrc = c.src;
                    }
                    return square(Build.VERSION.SDK_INT >= 27 ? reader.getScaledFrameAtTime(srcMs * 1000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 256, 256)
                            : reader.getFrameAtTime(srcMs * 1000));
                case "image":
                    BitmapFactory.Options o = new BitmapFactory.Options();
                    o.inJustDecodeBounds = true;
                    BitmapFactory.decodeFile(c.src, o);
                    if (o.outWidth <= 0) return null;
                    o.inSampleSize = Math.max(1, Math.min(o.outWidth, o.outHeight) / SIZE);
                    o.inJustDecodeBounds = false;
                    return square(TimelineRenderer.applyExifRotation(c.src, BitmapFactory.decodeFile(c.src, o)));
                case "scene":
                    return draw(c, srcMs, SIZE, SIZE);
                default:
                    Bitmap b = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888);
                    b.eraseColor(Color.parseColor(c.src));
                    return b;
            }
        } catch (Exception e) {
            if ("video".equals(c.type)) reader = null;
            return null;
        }
    }

    private static Bitmap draw(Clip c, long atMs, int w, int h) {
        Clip plain = new Clip();
        plain.type = c.type;
        plain.src = c.src;
        plain.durationMs = atMs + 1000;
        Project one = new Project();
        one.outW = w;
        one.outH = h;
        one.clips.add(plain);
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        new TimelineRenderer().drawFrame(new Canvas(b), one, atMs, w, h);
        return b;
    }

    /** The middle of a picture. */
    private static Bitmap square(Bitmap src) {
        if (src == null || src.getWidth() <= 0 || src.getHeight() <= 0) return null;
        int w = src.getWidth(), h = src.getHeight(), side = Math.min(w, h);
        Bitmap out = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888);
        android.graphics.Paint smooth = new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG);
        new Canvas(out).drawBitmap(src, new android.graphics.Rect((w - side) / 2, (h - side) / 2, (w + side) / 2, (h + side) / 2),
                new android.graphics.Rect(0, 0, SIZE, SIZE), smooth);
        return out;
    }
}
