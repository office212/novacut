package com.novacut.mobile.ui;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.util.AttributeSet;
import android.view.MotionEvent;
import android.view.View;

/**
 * Draggable before/after comparison with localized labels and theme-aware surfaces.
 */
public class BeforeAfterSliderView extends View {

    private Bitmap before;
    private Bitmap after;
    private float sliderXfrac = 0.5f;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint linePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint labelPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint labelBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF pillRect = new RectF();

    public BeforeAfterSliderView(Context context, AttributeSet attrs) {
        super(context, attrs);
        linePaint.setColor(Color.WHITE);
        linePaint.setStrokeWidth(6f);
        labelPaint.setColor(Color.WHITE);
        labelPaint.setTextSize(38f);
        labelPaint.setTypeface(Typeface.DEFAULT_BOLD);
        labelBgPaint.setColor(0xBB0F172A);
    }

    public void setBitmaps(Bitmap before, Bitmap after) {
        this.before = before;
        this.after = after;
        invalidate();
    }

    public float getSliderXfrac() {
        return sliderXfrac;
    }

    @Override
    public boolean onTouchEvent(MotionEvent event) {
        if (event.getAction() == MotionEvent.ACTION_DOWN
                || event.getAction() == MotionEvent.ACTION_MOVE) {
            if (getWidth() > 0) {
                if (getParent() != null) {
                    getParent().requestDisallowInterceptTouchEvent(true);
                }
                sliderXfrac = Math.max(0f, Math.min(1f, event.getX() / getWidth()));
                invalidate();
            }
            return true;
        }
        return super.onTouchEvent(event);
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int w = getWidth(), h = getHeight();
        if (w == 0 || h == 0) return;

        if (after != null) {
            drawCover(canvas, after, new Rect(0, 0, w, h));
        } else {
            canvas.drawColor(ThemeHelper.surface(getContext()));
        }
        float sx = w * sliderXfrac;
        if (before != null && sx > 1) {
            canvas.save();
            canvas.clipRect(0, 0, (int) sx, h);
            drawCover(canvas, before, new Rect(0, 0, w, h));
            canvas.restore();
        }

        // Handle line + knob
        canvas.drawLine(sx, 0, sx, h, linePaint);
        float knobR = Math.max(36f, w * 0.055f);
        canvas.drawCircle(sx, h / 2f, knobR, linePaint);
        paint.setColor(ThemeHelper.brand());
        canvas.drawCircle(sx, h / 2f, knobR - 6f, paint);

        // Arrows on the knob
        paint.setColor(Color.WHITE);
        paint.setStrokeWidth(5f);
        paint.setStyle(Paint.Style.STROKE);
        float ay = h / 2f;
        canvas.drawLine(sx - knobR * 0.45f, ay, sx - knobR * 0.1f, ay - knobR * 0.25f, paint);
        canvas.drawLine(sx - knobR * 0.45f, ay, sx - knobR * 0.1f, ay + knobR * 0.25f, paint);
        canvas.drawLine(sx + knobR * 0.45f, ay, sx + knobR * 0.1f, ay - knobR * 0.25f, paint);
        canvas.drawLine(sx + knobR * 0.45f, ay, sx + knobR * 0.1f, ay + knobR * 0.25f, paint);
        paint.setStyle(Paint.Style.FILL);

        String beforeLabel = I18n.t(getContext(), "BEFORE", "\u05DC\u05E4\u05E0\u05D9", "ANTES", "AVANT", "VORHER");
        String afterLabel = I18n.t(getContext(), "AFTER", "\u05D0\u05D7\u05E8\u05D9", "DESPU\u00C9S", "APR\u00C8S", "NACHHER");
        drawLabel(canvas, beforeLabel, 24f, 80f, Paint.Align.LEFT);
        drawLabel(canvas, afterLabel, w - 24f, 80f, Paint.Align.RIGHT);
    }

    private void drawLabel(Canvas canvas, String text, float x, float y, Paint.Align align) {
        labelPaint.setTextAlign(align);
        Rect bounds = new Rect();
        labelPaint.getTextBounds(text, 0, text.length(), bounds);
        float bx = align == Paint.Align.LEFT ? x : x - bounds.width();
        pillRect.set(bx - 18f, y - bounds.height() - 22f, bx + bounds.width() + 18f, y + 14f);
        canvas.drawRoundRect(pillRect, 16f, 16f, labelBgPaint);
        canvas.drawText(text, x, y, labelPaint);
    }

    private void drawCover(Canvas canvas, Bitmap bmp, Rect dst) {
        int bw = bmp.getWidth();
        int bh = bmp.getHeight();
        if (bw <= 0 || bh <= 0) return;
        float scale = Math.max(dst.width() / (float) bw, dst.height() / (float) bh);
        int sw = Math.round(dst.width() / scale);
        int sh = Math.round(dst.height() / scale);
        int sx = (bw - sw) / 2;
        int sy = (bh - sh) / 2;
        canvas.drawBitmap(bmp, new Rect(sx, sy, sx + sw, sy + sh), dst, paint);
    }
}
