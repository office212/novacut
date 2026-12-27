package com.novacut.mobile.render;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;

import java.nio.IntBuffer;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.function.Consumer;

/**
 * Draws things out of focus, on every canvas and Android version. They are drawn small, blurred there,
 * and stretched: what is blurred has no detail to lose. A picture that didn't change isn't blurred again.
 */
final class Soft {
    /** The blur in the small picture, in its pixels. More looks no better, and takes longer. */
    private static final float SIGMA = 1.5f;
    private static final int KEPT = 6;

    private static final class Slot {
        String key;
        /** Taken in turn: the screen may still be showing the last one while the next is made. */
        final Bitmap[] ring = new Bitmap[3];
        int at;
    }

    private final LinkedHashMap<String, Slot> slots = new LinkedHashMap<>(16, 0.75f, true);
    private final Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
    private int[] from = new int[0], to = new int[0];

    /**
     * Draws a frame of W by H units with a blur of {@code sigma} units.
     *
     * @param slot who asks; each keeps its last picture
     * @param key  what the picture shows: with the same key, the last one is drawn again
     * @param px   pixels of the canvas in one unit
     */
    synchronized void draw(Canvas canvas, String slot, String key, float W, float H, float sigma, float px, int alpha, Consumer<Canvas> painter) {
        float k = Math.min(px, SIGMA / sigma);
        int margin = (int) Math.ceil(3 * k * sigma) + 1, w = (int) Math.ceil(W * k) + 2 * margin, h = (int) Math.ceil(H * k) + 2 * margin;
        key += " " + w + "x" + h + " " + sigma;
        Slot s = slots.get(slot);
        if (s == null) {
            slots.put(slot, s = new Slot());
            for (Iterator<Slot> all = slots.values().iterator(); slots.size() > KEPT; ) {
                all.next();
                all.remove();
            }
        }
        if (!key.equals(s.key)) {
            s.at = (s.at + 1) % s.ring.length;
            Bitmap b = s.ring[s.at];
            if (b == null || b.getWidth() != w || b.getHeight() != h) b = s.ring[s.at] = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            else b.eraseColor(Color.TRANSPARENT);
            Canvas small = new Canvas(b);
            small.translate(margin, margin);
            small.scale(k, k);
            painter.accept(small);
            blur(b, k * sigma);
            s.key = key;
        }
        paint.setAlpha(alpha);
        canvas.drawBitmap(s.ring[s.at], null, new RectF(-margin / k, -margin / k, (w - margin) / k, (h - margin) / k), paint);
    }

    synchronized void clear() {
        slots.clear();
    }

    /** Three moving averages in each direction, which together come very close to a real blur. */
    private void blur(Bitmap b, float sigma) {
        int w = b.getWidth(), h = b.getHeight(), n = w * h;
        if (from.length < n) {
            from = new int[n];
            to = new int[n];
        }
        b.copyPixelsToBuffer(IntBuffer.wrap(from, 0, n));
        int small = (int) Math.sqrt(4 * sigma * sigma + 1);
        if (small % 2 == 0) small--;
        long smalls = Math.round((12 * sigma * sigma - 3 * small * small - 12 * small - 9) / (-4.0 * small - 4));
        for (int pass = 0; pass < 3; pass++) {
            int reach = (pass < smalls ? small : small + 2) / 2;
            if (reach == 0) continue;
            average(from, to, w, h, reach);
            average(to, from, h, w, reach);
        }
        b.copyPixelsFromBuffer(IntBuffer.wrap(from, 0, n));
    }

    /** Averages every row, and writes the picture on its side: the next call does the columns. */
    private static void average(int[] in, int[] out, int w, int h, int reach) {
        int span = 2 * reach + 1, half = span / 2;
        for (int y = 0; y < h; y++) {
            int row = y * w, a = 0, b = 0, c = 0, d = 0;
            for (int i = 0; i <= reach && i < w; i++) {
                int p = in[row + i];
                a += p >>> 24;
                b += p >> 16 & 255;
                c += p >> 8 & 255;
                d += p & 255;
            }
            for (int x = 0; x < w; x++) {
                out[x * h + y] = (a + half) / span << 24 | (b + half) / span << 16 | (c + half) / span << 8 | (d + half) / span;
                int in1 = x + reach + 1 < w ? in[row + x + reach + 1] : 0, out1 = x - reach >= 0 ? in[row + x - reach] : 0;
                a += (in1 >>> 24) - (out1 >>> 24);
                b += (in1 >> 16 & 255) - (out1 >> 16 & 255);
                c += (in1 >> 8 & 255) - (out1 >> 8 & 255);
                d += (in1 & 255) - (out1 & 255);
            }
        }
    }
}
