package com.novacut.mobile.models;

import android.graphics.BitmapFactory;
import android.media.ExifInterface;
import android.media.MediaMetadataRetriever;

import java.io.File;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Brings a project of format 1 up to date. Its clips were placed by other rules than those of the web editor,
 * which format 2 follows, so their size and place are worked out again: it keeps looking as it did.
 */
final class Upgrade {
    private static final float[] UNKNOWN = {};
    /** Width and height of pictures and videos; a file is only opened once. */
    private static final Map<String, float[]> SIZES = new ConcurrentHashMap<>();

    private Upgrade() {
    }

    static void apply(Project p, String canvasMode) {
        for (Clip c : p.clips) {
            boolean picture = "image".equals(c.type) || "video".equals(c.type);
            if (c.isOverlay()) {
                c.fit = "fill";
                if (picture) overlay(c, p.outW, p.outH);
            } else {
                c.fit = canvasMode;
                if (picture) main(c, p.outW, p.outH);
            }
        }
        for (ShapeLayer s : p.shapes) s.strokeWidth /= 3; // it was in pixels of the exported picture
        for (TextLayer t : p.textLayers) {
            t.sizeSp *= 0.8f;
            if (t.bgColor == 0) t.fx = "shadow";
        }
        boolean speech = false;
        for (AudioClip a : p.audioTracks) speech |= "voice".equals(a.type) || "tts".equals(a.type);
        for (AudioClip a : p.audioTracks) a.duck = speech && "music".equals(a.type);
    }

    /** A turned clip was fitted into the frame after it was turned, and it was moved before that. */
    private static void main(Clip c, float W, float H) {
        int turn = Math.floorMod((int) c.rotation, 360);
        c.rotation = turn;
        c.scale = Math.max(0.1f, c.scale);
        if (turn != 0) c.fit = "fit";
        if (turn == 90 || turn == 270) {
            float[] size = sizeOf(c);
            float w = size.length == 0 ? 0 : size[0] * (c.cropR - c.cropL), h = size.length == 0 ? 0 : size[1] * (c.cropB - c.cropT);
            if (w > 0 && h > 0) c.scale *= Math.min(H / w, W / h) / Math.min(W / w, H / h);
        }
        double a = Math.toRadians(turn), x = c.posX * W, y = c.posY * H;
        c.posX = (float) (x * Math.cos(a) - y * Math.sin(a)) / W * (c.flipH ? -1 : 1);
        c.posY = (float) (x * Math.sin(a) + y * Math.cos(a)) / H * (c.flipV ? -1 : 1);
    }

    /** Half of a split screen, or a small window in the shape of its picture. Neither was turned, mirrored or cropped. */
    private static void overlay(Clip c, float W, float H) {
        float[] size = sizeOf(c);
        if (size.length == 0) return;
        float w = size[0], h = size[1];
        c.cropL = c.cropT = 0;
        c.cropR = c.cropB = 1;
        c.rotation = 0;
        c.flipH = c.flipV = false;
        if (!"none".equals(c.splitMode)) {
            boolean side = "left".equals(c.splitMode) || "right".equals(c.splitMode);
            c.scale = Math.max((side ? W / 2 : W) / w, (side ? H : H / 2) / h) / Math.max(W / w, H / h);
            c.posX = !side ? 0 : "left".equals(c.splitMode) ? -0.5f : 0.5f;
            c.posY = side ? 0 : "top".equals(c.splitMode) ? -0.5f : 0.5f;
            return;
        }
        float wide = W * 0.36f * Math.max(0.25f, c.scale), high = wide * h / w, edge = W * 0.04f;
        c.fit = "fit";
        c.scale = wide / w / Math.min(W / w, H / h);
        c.posX = (1 - (wide + 2 * edge) / W) * (c.pipCorner == 1 || c.pipCorner == 3 ? -1 : 1);
        c.posY = (1 - (high + 2 * edge) / H) * (c.pipCorner == 2 || c.pipCorner == 3 ? -1 : 1);
        c.pipCorner = Clip.FREE;
    }

    /** Width and height as the picture is seen, or nothing when the file can't be read. */
    private static float[] sizeOf(Clip c) {
        if (c.src == null || !new File(c.src).isFile()) return UNKNOWN;
        float[] known = SIZES.get(c.src);
        if (known == null) SIZES.put(c.src, known = "video".equals(c.type) ? videoSize(c.src) : imageSize(c.src));
        return known;
    }

    private static float[] imageSize(String path) {
        try {
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(path, o);
            int turn = new ExifInterface(path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            return size(o.outWidth, o.outHeight, turn == ExifInterface.ORIENTATION_ROTATE_90 || turn == ExifInterface.ORIENTATION_ROTATE_270);
        } catch (Exception e) {
            return UNKNOWN;
        }
    }

    private static float[] videoSize(String path) {
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(path);
            String turn = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION);
            return size(Integer.parseInt(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)),
                    Integer.parseInt(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)), "90".equals(turn) || "270".equals(turn));
        } catch (Exception e) {
            return UNKNOWN;
        } finally {
            try {
                r.release();
            } catch (Exception ignored) {
                // It is gone either way.
            }
        }
    }

    private static float[] size(int w, int h, boolean onItsSide) {
        return w <= 0 || h <= 0 ? UNKNOWN : onItsSide ? new float[]{h, w} : new float[]{w, h};
    }
}
