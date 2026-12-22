package com.novacut.mobile.ui;

import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.RadialGradient;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;

/** Hand-drawn cover art for the Magic Edit styles: one small landscape per mood. */
final class StyleArt extends Drawable {
    private final String style;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();

    StyleArt(String style) {
        this.style = style;
    }

    @Override
    public void draw(Canvas c) {
        Rect b = getBounds();
        float w = b.width(), h = b.height();
        if (w <= 0 || h <= 0) return;
        c.save();
        c.clipRect(b);
        c.translate(b.left, b.top);
        switch (style) {
            case "energetic":
                city(c, w, h);
                break;
            case "cinematic":
                mountains(c, w, h);
                break;
            case "calm":
                sea(c, w, h);
                break;
            default:
                retro(c, w, h);
                break;
        }
        c.restore();
    }

    private void sky(Canvas c, float w, float h, int... colors) {
        p.setShader(new LinearGradient(0, 0, 0, h, colors, null, Shader.TileMode.CLAMP));
        c.drawRect(0, 0, w, h, p);
        p.setShader(null);
    }

    private void glow(Canvas c, float x, float y, float r, int color) {
        p.setColor(0xFFFFFFFF);
        p.setShader(new RadialGradient(x, y, r, color, color & 0x00FFFFFF, Shader.TileMode.CLAMP));
        c.drawCircle(x, y, r, p);
        p.setShader(null);
    }

    /** A ridge line across the picture; the numbers are heights from 0 (top) to 1. */
    private void ridge(Canvas c, float w, float h, int color, boolean smooth, float... ys) {
        path.reset();
        path.moveTo(0, h);
        path.lineTo(0, ys[0] * h);
        float step = w / (ys.length - 1);
        for (int i = 1; i < ys.length; i++) {
            float x0 = step * (i - 1), x1 = step * i;
            if (smooth) path.cubicTo(x0 + step / 2, ys[i - 1] * h, x1 - step / 2, ys[i] * h, x1, ys[i] * h);
            else path.lineTo(x1, ys[i] * h);
        }
        path.lineTo(w, h);
        path.close();
        p.setColor(color);
        c.drawPath(path, p);
    }

    private void city(Canvas c, float w, float h) {
        sky(c, w, h, 0xFF12063A, 0xFF5B1A8C, 0xFFE0386F, 0xFFFF8A4C);
        glow(c, w * 0.7f, h * 0.62f, w * 0.75f, 0xAAFFB37A);
        float[] tops = {0.55f, 0.42f, 0.6f, 0.34f, 0.5f, 0.4f, 0.58f, 0.46f};
        float bw = w / tops.length;
        for (int i = 0; i < tops.length; i++) {
            p.setColor(0xFF3A1257);
            c.drawRect(i * bw, (tops[i] - 0.05f) * h, (i + 1) * bw + 1, h, p);
        }
        for (int i = 0; i < 6; i++) {
            float x = w * (i * 0.19f - 0.05f), top = h * (0.5f + 0.07f * ((i * 3) % 4));
            p.setColor(0xFF160828);
            c.drawRect(x, top, x + w * 0.2f, h, p);
            for (int r = 0; r < 9; r++) {
                for (int k = 0; k < 3; k++) {
                    if ((i * 7 + r * 5 + k * 3) % 4 == 0) continue;
                    p.setColor((i + r + k) % 3 == 0 ? 0xFFFFC36B : 0x66FF9ACB);
                    float wx = x + w * (0.03f + k * 0.055f), wy = top + h * (0.03f + r * 0.055f);
                    c.drawRect(wx, wy, wx + w * 0.028f, wy + h * 0.022f, p);
                }
            }
        }
    }

    private void mountains(Canvas c, float w, float h) {
        sky(c, w, h, 0xFF24344F, 0xFFB5654A, 0xFFFFB866, 0xFFFFD9A0);
        glow(c, w * 0.62f, h * 0.5f, w * 0.7f, 0xCCFFE3B0);
        p.setColor(0xFFFFF3D6);
        c.drawCircle(w * 0.62f, h * 0.5f, w * 0.1f, p);
        ridge(c, w, h, 0xFFB3694F, false, 0.6f, 0.48f, 0.57f, 0.44f, 0.58f, 0.52f, 0.62f);
        ridge(c, w, h, 0xFF6E3F41, false, 0.72f, 0.6f, 0.69f, 0.56f, 0.7f, 0.62f, 0.68f);
        ridge(c, w, h, 0xFF2B2130, false, 0.76f, 0.82f, 0.71f, 0.8f, 0.74f, 0.84f, 0.77f);
        // Pines along the nearest ridge.
        for (int i = 0; i < 11; i++) {
            float x = w * i / 10f, base = h * (0.87f + 0.02f * (i % 3)), s = h * (0.05f + 0.015f * ((i * 5) % 3));
            path.reset();
            path.moveTo(x, base - s * 2);
            path.lineTo(x + s * 0.55f, base + s);
            path.lineTo(x - s * 0.55f, base + s);
            path.close();
            p.setColor(0xFF15111B);
            c.drawPath(path, p);
        }
        p.setColor(0xFF15111B);
        c.drawRect(0, h * 0.9f, w, h, p);
    }

    private void sea(Canvas c, float w, float h) {
        sky(c, w, h, 0xFF9FD8D2, 0xFFCFEBDD, 0xFFF7F0DA);
        glow(c, w * 0.32f, h * 0.36f, w * 0.55f, 0xCCFFFFFF);
        p.setColor(0xFFFFFFFF);
        c.drawCircle(w * 0.32f, h * 0.36f, w * 0.09f, p);
        ridge(c, w, h, 0xFF8FBFB4, true, 0.56f, 0.5f, 0.55f, 0.47f, 0.54f);
        ridge(c, w, h, 0xFF5E9C95, true, 0.66f, 0.63f, 0.67f, 0.62f, 0.66f);
        ridge(c, w, h, 0xFF3B7C7C, true, 0.75f, 0.78f, 0.73f, 0.78f, 0.74f);
        ridge(c, w, h, 0xFF22585D, true, 0.88f, 0.84f, 0.89f, 0.85f, 0.88f);
    }

    private void retro(Canvas c, float w, float h) {
        p.setColor(0xFFF1E3C8);
        c.drawRect(0, 0, w, h, p);
        float cx = w * 0.5f, cy = h * 0.52f;
        int[] rings = {0xFFD9A066, 0xFFCB6B4A, 0xFFA8443E, 0xFF5E3340};
        for (int i = 0; i < rings.length; i++) {
            p.setColor(rings[i]);
            c.drawCircle(cx, cy, w * (0.46f - i * 0.105f), p);
        }
        p.setColor(0xFFF1E3C8);
        for (int i = 0; i < 4; i++) c.drawRect(0, cy + h * (0.06f + i * 0.045f), w, cy + h * (0.072f + i * 0.05f), p);
        ridge(c, w, h, 0xFF4A2B36, true, 0.8f, 0.76f, 0.82f, 0.77f, 0.8f);
        // Film strip edge.
        p.setColor(0xFF2A1A20);
        c.drawRect(0, 0, w * 0.1f, h, p);
        p.setColor(0xFFF1E3C8);
        RectF hole = new RectF();
        for (float y = h * 0.02f; y < h; y += h * 0.075f) {
            hole.set(w * 0.03f, y, w * 0.07f, y + h * 0.035f);
            c.drawRoundRect(hole, w * 0.008f, w * 0.008f, p);
        }
    }

    @Override
    public void setAlpha(int alpha) {
    }

    @Override
    public void setColorFilter(ColorFilter f) {
    }

    @Override
    public int getOpacity() {
        return PixelFormat.OPAQUE;
    }
}
