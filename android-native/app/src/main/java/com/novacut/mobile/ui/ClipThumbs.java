package com.novacut.mobile.ui;

import android.media.MediaMetadataRetriever;
import android.os.Build;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.HorizontalScrollView;
import android.widget.TextView;

import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.render.TimelineRenderer;

/** Small pictures of clips, read in the background and kept in memory. */
final class ClipThumbs {
    private final EditorActivity ed;

    ClipThumbs(EditorActivity activity) {
        ed = activity;
    }

    /** Small frames for the timeline filmstrip and filter previews. */
    private final android.util.LruCache<String, android.graphics.Bitmap> frames =
            new android.util.LruCache<>(260);
    /** Frames being made, or that could not be made (so each is tried once). */
    private final java.util.Set<String> framesRequested =
            java.util.Collections.newSetFromMap(new java.util.concurrent.ConcurrentHashMap<>());
    android.media.MediaMetadataRetriever frameReader;
    private String frameReaderSrc;

    private static String frameKey(Clip c, long srcMs) {
        return c.src + "|" + ("image".equals(c.type) ? 0 : srcMs / 1000);
    }

    /** The clip's source frame near {@code srcMs}; null while it is being read. */
    android.graphics.Bitmap frameFor(Clip c, long srcMs) {
        final String key = frameKey(c, srcMs);
        android.graphics.Bitmap b = frames.get(key);
        if (b != null) return b;
        if (thumbExecutor.isShutdown() || !framesRequested.add(key)) return null;
        final Clip copy = c.copy();
        thumbExecutor.execute(() -> {
            android.graphics.Bitmap made = readFrame(copy, srcMs / 1000 * 1000);
            if (made == null) return;
            frames.put(key, made);
            // A frame pushed out of the cache may be read again later.
            framesRequested.remove(key);
            ed.runOnUiThread(() -> {
                if (ed.timeline != null) ed.timeline.invalidate();
            });
        });
        return null;
    }

    /** Reads one square frame. Runs on the frame worker only. */
    private android.graphics.Bitmap readFrame(Clip c, long srcMs) {
        if (!"video".equals(c.type)) return makeThumb(c, srcMs);
        try {
            if (frameReader == null || !c.src.equals(frameReaderSrc)) {
                if (frameReader != null) frameReader.release();
                frameReader = new android.media.MediaMetadataRetriever();
                frameReader.setDataSource(c.src);
                frameReaderSrc = c.src;
            }
            android.graphics.Bitmap f = android.os.Build.VERSION.SDK_INT >= 27
                    ? frameReader.getScaledFrameAtTime(srcMs * 1000, android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 256, 256)
                    : frameReader.getFrameAtTime(srcMs * 1000);
            return centerCropSquare(f, 144);
        } catch (Exception e) {
            frameReader = null;
            return null;
        }
    }

    /** A row of tiles showing each look on the clip's own picture. */
    void addLookTiles(LinearLayout col, Clip c, Clip[] looks, String[] names, int selected,
                              java.util.function.IntConsumer onPick) {
        HorizontalScrollView hsv = new HorizontalScrollView(ed);
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(ed);
        hsv.addView(row);
        col.addView(hsv);
        final ImageView[] pics = new ImageView[looks.length];
        for (int i = 0; i < looks.length; i++) {
            final int fi = i;
            LinearLayout t = new LinearLayout(ed);
            t.setOrientation(LinearLayout.VERTICAL);
            t.setGravity(Gravity.CENTER_HORIZONTAL);
            android.widget.FrameLayout box = new android.widget.FrameLayout(ed);
            box.setBackground(ThemeHelper.rounded(ThemeHelper.cardAlt(ed), ed.dp(10), 0, 0));
            box.setClipToOutline(true);
            pics[i] = new ImageView(ed);
            pics[i].setScaleType(ImageView.ScaleType.CENTER_CROP);
            box.addView(pics[i], new android.widget.FrameLayout.LayoutParams(-1, -1));
            if (i == selected) {
                View ring = new View(ed);
                ring.setBackground(ThemeHelper.rounded(0, ed.dp(10), ed.dp(2), EditorActivity.BRAND));
                box.addView(ring, new android.widget.FrameLayout.LayoutParams(-1, -1));
            }
            t.addView(box, new LinearLayout.LayoutParams(ed.dp(66), ed.dp(66)));
            TextView n = new TextView(ed);
            n.setText(ed.tr(names[i]));
            n.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            n.setTextColor(i == selected ? ed.text1Color() : ed.text2Color());
            n.setSingleLine(true);
            n.setGravity(Gravity.CENTER);
            n.setPadding(0, ed.dp(6), 0, ed.dp(4));
            t.addView(n);
            t.setContentDescription(ed.tr(names[i]));
            t.setOnClickListener(v -> {
                ed.vibrateTick();
                onPick.accept(fi);
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ed.dp(66), ViewGroup.LayoutParams.WRAP_CONTENT);
            if (i > 0) lp.setMarginStart(ed.dp(9));
            row.addView(t, lp);
        }
        final Clip src = c.copy();
        if (thumbExecutor.isShutdown()) return;
        thumbExecutor.execute(() -> {
            String key = frameKey(src, src.srcStartMs);
            android.graphics.Bitmap base = frames.get(key);
            if (base == null) base = readFrame(src, src.srcStartMs / 1000 * 1000);
            if (base == null) return;
            frames.put(key, base);
            final android.graphics.Bitmap[] out = new android.graphics.Bitmap[looks.length];
            for (int i = 0; i < looks.length; i++) out[i] = TimelineRenderer.lookPreview(base, looks[i]);
            ed.runOnUiThread(() -> {
                for (int i = 0; i < pics.length; i++) pics[i].setImageBitmap(out[i]);
            });
        });
        // Keep the chosen tile in view after the panel is rebuilt.
        if (selected > 3) hsv.post(() -> hsv.scrollTo((int) ((selected - 2) * ed.dp(75) * (LocaleHelper.isRtl(ed) ? -1 : 1)), 0));
    }

    /** One background worker for thumbnails instead of a new thread per redraw. */
    final java.util.concurrent.ExecutorService thumbExecutor =
            java.util.concurrent.Executors.newSingleThreadExecutor();

    private android.graphics.Bitmap makeThumb(Clip c, long srcMs) {
        try {
            int S = 144;
            if ("scene".equals(c.type)) {
                Project one = new Project();
                Clip only = c.copy();
                only.filter = "none";
                only.brightness = only.warmth = 0f;
                only.contrast = only.saturation = 1f;
                only.speed = 1.0;
                only.durationMs = srcMs + 1000;
                only.startMs = 0;
                only.transitionIn = "none";
                one.clips.add(only);
                android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(
                        S, S, android.graphics.Bitmap.Config.ARGB_8888);
                new TimelineRenderer().drawFrame(new android.graphics.Canvas(b), one,
                        srcMs, S, S);
                return b;
            }
            if ("color".equals(c.type)) {
                android.graphics.Bitmap b =
                        android.graphics.Bitmap.createBitmap(
                                S, S,
                                android.graphics.Bitmap.Config
                                        .ARGB_8888);
                b.eraseColor(parseClipColor(c.src));
                return b;
            }
            if ("image".equals(c.type)) {
                android.graphics.BitmapFactory.Options o =
                        new android.graphics.BitmapFactory
                                .Options();
                o.inJustDecodeBounds = true;
                android.graphics.BitmapFactory
                        .decodeFile(c.src, o);
                if (o.outWidth <= 0) return null;
                int sw = Math.max(1, o.outWidth / S);
                int sh = Math.max(1, o.outHeight / S);
                o.inSampleSize = Math.max(sw, sh);
                o.inJustDecodeBounds = false;
                android.graphics.Bitmap b =
                        android.graphics.BitmapFactory
                                .decodeFile(c.src, o);
                b = com.novacut.mobile.render
                        .TimelineRenderer
                        .applyExifRotation(c.src, b);
                return centerCropSquare(b, S);
            }
            if ("video".equals(c.type)) {
                android.media.MediaMetadataRetriever mmr =
                        new android.media
                                .MediaMetadataRetriever();
                try {
                    mmr.setDataSource(c.src);
                    android.graphics.Bitmap f =
                            mmr.getFrameAtTime(0);
                    android.graphics.Bitmap out =
                            centerCropSquare(f, S);
                    if (out != f && f != null) f.recycle();
                    return out;
                } finally {
                    try {
                        mmr.release();
                    } catch (Exception ignored) {
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private int parseClipColor(String src) {
        try {
            return android.graphics.Color.parseColor(src);
        } catch (Exception ignored) {
            return 0xFF000000;
        }
    }

    private android.graphics.Bitmap centerCropSquare(            android.graphics.Bitmap src, int s) {
        if (src == null) return null;
        int w = src.getWidth(), h = src.getHeight();
        if (w <= 0 || h <= 0) return null;
        float scale =
                Math.max((float) s / w, (float) s / h);
        int nw = Math.max(s, Math.round(w * scale));
        int nh = Math.max(s, Math.round(h * scale));
        android.graphics.Bitmap scaled =
                android.graphics.Bitmap.createScaledBitmap(
                        src, nw, nh, true);
        int x = (nw - s) / 2, y = (nh - s) / 2;
        android.graphics.Bitmap out =
                android.graphics.Bitmap.createBitmap(
                        scaled, x, y, s, s);
        if (scaled != src) scaled.recycle();
        return out;
    }
}
