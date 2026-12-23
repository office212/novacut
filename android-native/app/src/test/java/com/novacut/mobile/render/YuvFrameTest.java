package com.novacut.mobile.render;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;

import org.junit.Test;

import java.nio.ByteBuffer;
import java.util.Random;

public class YuvFrameTest {
    private static final int W = 64, H = 36, STRIDE = 80;

    /** A picture laid out like phones do it: padded rows, U and V sharing memory, the last byte missing. */
    private static ByteBuffer[] planes(long seed) {
        byte[] y = new byte[STRIDE * H], uv = new byte[STRIDE * H / 2];
        Random r = new Random(seed);
        r.nextBytes(y);
        r.nextBytes(uv);
        ByteBuffer v = ByteBuffer.wrap(uv, 1, uv.length - 1).slice();
        return new ByteBuffer[]{ByteBuffer.wrap(y), ByteBuffer.wrap(uv, 0, uv.length - 1).slice(), v};
    }

    /** The plain formula, one pixel at a time. */
    private static int[] expected(ByteBuffer[] p, int sample) {
        int ow = W / sample, oh = H / sample;
        int[] out = new int[ow * oh];
        for (int y = 0; y < oh; y++) {
            for (int x = 0; x < ow; x++) {
                int sx = x * sample, sy = y * sample, at = (sy / 2) * STRIDE + (sx / 2) * 2;
                int c = (p[0].get(sy * STRIDE + sx) & 0xFF) - 16;
                int d = (p[1].get(at) & 0xFF) - 128;
                int e = (p[2].get(at) & 0xFF) - 128;
                int r = (298 * c + 409 * e + 128) >> 8, g = (298 * c - 100 * d - 208 * e + 128) >> 8, b = (298 * c + 516 * d + 128) >> 8;
                out[y * ow + x] = 0xFF000000 | Math.max(0, Math.min(255, r)) << 16
                        | Math.max(0, Math.min(255, g)) << 8 | Math.max(0, Math.min(255, b));
            }
        }
        return out;
    }

    /** Pure red, green and blue as HD video stores them. */
    @Test
    public void hdVideoKeepsItsColors() {
        int[][] yuv = {{63, 102, 240}, {173, 42, 26}, {32, 240, 118}};
        int[] rgb = {0xFF0000, 0x00FF00, 0x0000FF};
        for (int i = 0; i < 3; i++) {
            ByteBuffer[] p = new ByteBuffer[3];
            for (int k = 0; k < 3; k++) {
                byte[] plane = new byte[k == 0 ? 16 : 4];
                java.util.Arrays.fill(plane, (byte) yuv[i][k]);
                p[k] = ByteBuffer.wrap(plane);
            }
            int got = YuvFrame.convert(p, 4, 2, 1, 4, 4, 1, 0, true, null).pixels[5];
            for (int shift = 0; shift <= 16; shift += 8) {
                assertEquals("color " + i, (rgb[i] >> shift) & 0xFF, (got >> shift) & 0xFF, 3);
            }
        }
    }

    private static int[] turnClockwise(int[] px, int w, int h) {
        int[] out = new int[px.length];
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) out[x * h + (h - 1 - y)] = px[y * w + x];
        return out;
    }

    @Test
    public void everyPixelIsRightAtEveryRotationAndSize() {
        for (int sample : new int[]{1, 2}) {
            ByteBuffer[] p = planes(sample);
            int w = W / sample, h = H / sample;
            int[] want = expected(p, sample);
            int[] reuse = null;
            for (int rotation = 0; rotation < 360; rotation += 90) {
                YuvFrame got = YuvFrame.convert(p, STRIDE, STRIDE, 2, W, H, sample, rotation, false, reuse);
                assertEquals(w, got.width);
                assertEquals(h, got.height);
                assertArrayEquals("rotation " + rotation + ", 1/" + sample, want, got.pixels);
                want = turnClockwise(want, w, h);
                int t = w; w = h; h = t;
                reuse = got.pixels;
            }
        }
    }
}
