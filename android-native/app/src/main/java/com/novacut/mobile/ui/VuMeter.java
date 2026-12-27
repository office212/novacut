package com.novacut.mobile.ui;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;
import android.view.View;

/** How loud the sound is, left and right, from -60 to 0 dB: green, yellow and then red. */
final class VuMeter extends View {
    private final PreviewView preview;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path bar = new Path();
    private final float[] shown = new float[2];

    VuMeter(Context ctx, PreviewView preview) {
        super(ctx);
        this.preview = preview;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    /** 0 for silence, 1 for the loudest there is. */
    static float level(float peak) {
        return Math.max(0, Math.min(1, 1 + 20 * (float) Math.log10(Math.max(peak, 1e-6f)) / 60));
    }

    @Override
    protected void onMeasure(int w, int h) {
        setMeasuredDimension(Ui.dp(getContext(), 11), MeasureSpec.getSize(h));
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldW, int oldH) {
        float most = Ui.dp(getContext(), 230);
        paint.setShader(new LinearGradient(0, h, 0, h - most, new int[]{0xFF22C55E, 0xFF22C55E, 0xFFFACC15, 0xFFEF4444}, new float[]{0, 0.65f, 0.85f, 1}, Shader.TileMode.CLAMP));
    }

    @Override
    protected void onDraw(Canvas c) {
        float wide = Ui.dp(getContext(), 4), round = Ui.dp(getContext(), 2), h = getHeight();
        boolean moving = preview.isPlaying();
        for (int i = 0; i < 2; i++) {
            float x = i * Ui.dp(getContext(), 7);
            // It falls slower than it rises, so that it can be read.
            shown[i] = Math.max(level(preview.level(i)), moving ? shown[i] - 0.02f : 0);
            bar.reset();
            bar.addRoundRect(x, 0, x + wide, h, round, round, Path.Direction.CW);
            c.save();
            c.clipPath(bar);
            c.drawColor(0xFF27272A);
            c.drawRect(x, h * (1 - shown[i]), x + wide, h, paint);
            c.restore();
        }
        if (moving) postInvalidateOnAnimation();
    }
}
