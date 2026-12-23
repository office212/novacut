package com.novacut.mobile.render;

import android.graphics.Bitmap;

import java.nio.ByteBuffer;
import java.util.stream.IntStream;

/**
 * Turns a decoded video frame (YUV 4:2:0) into upright ARGB pixels.
 *
 * This runs for every frame of every video, so the picture is split between the processor's cores
 * and turned the right way up in the same pass.
 */
final class YuvFrame {
    /** Size of the upright picture. */
    final int width, height;
    final int[] pixels;

    private YuvFrame(int width, int height, int[] pixels) {
        this.width = width;
        this.height = height;
        this.pixels = pixels;
    }

    /**
     * @param planes      Y, U and V
     * @param sample      keep every n-th pixel in both directions
     * @param rotation    clockwise, in degrees: a multiple of 90
     * @param bt709       colors as in HD video, or else BT.601
     * @param reuse       an array from an earlier frame to write into, or null
     */
    static YuvFrame convert(ByteBuffer[] planes, int yStride, int uvStride, int uvStep, int w, int h,
                            int sample, int rotation, boolean bt709, int[] reuse) {
        final int ow = w / sample, oh = h / sample;
        if (ow <= 0 || oh <= 0 || yStride <= 0 || uvStride <= 0 || uvStep <= 0) return null;
        final int[] out = reuse != null && reuse.length == ow * oh ? reuse : new int[ow * oh];
        // Integer math, in 1/256.
        final int rv = bt709 ? 459 : 409, gu = bt709 ? 55 : 100, gv = bt709 ? 136 : 208, bu = bt709 ? 541 : 516;
        final int turn = ((rotation % 360) + 360) % 360;
        final int parts = Math.min(oh, Math.max(1, Runtime.getRuntime().availableProcessors()));

        IntStream.range(0, parts).parallel().forEach(part -> {
            ByteBuffer yB = planes[0].duplicate(), uB = planes[1].duplicate(), vB = planes[2].duplicate();
            byte[] yRow = new byte[yStride], uRow = new byte[uvStride], vRow = new byte[uvStride];
            for (int y = oh * part / parts, end = oh * (part + 1) / parts; y < end; y++) {
                int sy = y * sample;
                // The last row of a plane is often a byte short (U and V share their memory).
                int yLen = readRow(yB, sy * yStride, yRow);
                int uLen = readRow(uB, (sy >> 1) * uvStride, uRow);
                int vLen = readRow(vB, (sy >> 1) * uvStride, vRow);
                if (yLen <= 0 || uLen <= 0 || vLen <= 0) continue;

                int at, step;
                switch (turn) {
                    case 90: at = oh - 1 - y; step = oh; break;
                    case 180: at = (oh - y) * ow - 1; step = -1; break;
                    case 270: at = (ow - 1) * oh + y; step = -oh; break;
                    default: at = y * ow; step = 1; break;
                }
                for (int x = 0, sx = 0; x < ow && sx < yLen; x++, sx += sample, at += step) {
                    int uv = (sx >> 1) * uvStep;
                    int c = 298 * ((yRow[sx] & 0xFF) - 16) + 128;
                    int d = (uRow[uv < uLen ? uv : uLen - 1] & 0xFF) - 128;
                    int e = (vRow[uv < vLen ? uv : vLen - 1] & 0xFF) - 128;
                    out[at] = 0xFF000000 | clamp((c + rv * e) >> 8) << 16
                            | clamp((c - gu * d - gv * e) >> 8) << 8 | clamp((c + bu * d) >> 8);
                }
            }
        });
        boolean sideways = turn == 90 || turn == 270;
        return new YuvFrame(sideways ? oh : ow, sideways ? ow : oh, out);
    }

    /** @param reuse a bitmap to draw over when it fits, or null */
    Bitmap toBitmap(Bitmap reuse) {
        Bitmap b = reuse != null && reuse.getWidth() == width && reuse.getHeight() == height
                ? reuse : Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        b.setPixels(pixels, 0, width, 0, 0, width, height);
        b.setHasAlpha(false);
        return b;
    }

    private static int readRow(ByteBuffer plane, int offset, byte[] row) {
        int n = Math.min(row.length, plane.limit() - offset);
        if (n <= 0) return 0;
        plane.position(offset);
        plane.get(row, 0, n);
        return n;
    }

    private static int clamp(int v) {
        return v < 0 ? 0 : Math.min(v, 255);
    }
}
