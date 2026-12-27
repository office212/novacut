package com.novacut.mobile.ui;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;
import android.view.MotionEvent;
import android.view.View;

/** Two photos on top of each other, with a line between them that can be dragged. */
final class BeforeAfterSliderView extends View {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private Bitmap before, after;
    private float at = 0.5f;

    BeforeAfterSliderView(Context ctx) {
        super(ctx);
        setBackground(Ui.box(ctx, Tokens.of(ctx).chip, Tokens.R_LG));
        setClipToOutline(true);
    }

    void setBitmaps(Bitmap before, Bitmap after) {
        this.before = before;
        this.after = after;
        invalidate();
    }

    static String label(Context ctx, boolean before) {
        return before ? I18n.t(ctx, "BEFORE", "\u05DC\u05E4\u05E0\u05D9", "ANTES", "AVANT", "VORHER")
                : I18n.t(ctx, "AFTER", "\u05D0\u05D7\u05E8\u05D9", "DESPU\u00C9S", "APR\u00C8S", "NACHHER");
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (e.getActionMasked() == MotionEvent.ACTION_CANCEL || e.getActionMasked() == MotionEvent.ACTION_UP) return true;
        getParent().requestDisallowInterceptTouchEvent(true);
        at = Math.max(0, Math.min(1, e.getX() / getWidth()));
        invalidate();
        return true;
    }

    @Override
    protected void onDraw(Canvas c) {
        int w = getWidth(), h = getHeight();
        float x = w * at;
        cover(c, after, w, h);
        c.save();
        c.clipRect(0, 0, x, h);
        cover(c, before, w, h);
        c.restore();
        drawCurtain(c, x, w, h, label(getContext(), true), label(getContext(), false), paint, Ui.dp(getContext(), 1));
    }

    /** The line with its handle, and a badge on each side (null for none). Also drawn over the editor's preview. */
    static void drawCurtain(Canvas c, float x, float w, float h, String left, String right, Paint p, float dp) {
        p.setStyle(Paint.Style.FILL);
        p.setColor(0xFFFFFFFF);
        c.drawRect(x - dp, 0, x + dp, h, p);
        c.drawCircle(x, h / 2, 15 * dp, p);
        p.setColor(Tokens.ACCENT);
        c.drawCircle(x, h / 2, 13 * dp, p);
        p.setColor(Tokens.ON_ACCENT);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(2 * dp);
        p.setStrokeCap(Paint.Cap.ROUND);
        for (int side = -1; side <= 1; side += 2) {
            c.drawLine(x + side * 3 * dp, h / 2 - 4 * dp, x + side * 7 * dp, h / 2, p);
            c.drawLine(x + side * 7 * dp, h / 2, x + side * 3 * dp, h / 2 + 4 * dp, p);
        }
        p.setStyle(Paint.Style.FILL);
        if (left == null) return;
        p.setTypeface(ThemeHelper.font(Ui.SEMI));
        p.setTextSize(12 * dp);
        p.setTextAlign(Paint.Align.CENTER);
        for (String s : new String[]{left, right}) {
            float wide = p.measureText(s) + 16 * dp, from = s.equals(left) ? 8 * dp : w - wide - 8 * dp;
            p.setColor(0xD108080A);
            c.drawRoundRect(from, 8 * dp, from + wide, 32 * dp, Tokens.R_SM * dp, Tokens.R_SM * dp, p);
            p.setColor(0xFFFFFFFF);
            c.drawText(s, from + wide / 2, 24.5f * dp, p);
        }
    }

    private void cover(Canvas c, Bitmap b, int w, int h) {
        if (b == null) return;
        float k = Math.max(w / (float) b.getWidth(), h / (float) b.getHeight());
        int sw = Math.round(w / k), sh = Math.round(h / k), sx = (b.getWidth() - sw) / 2, sy = (b.getHeight() - sh) / 2;
        paint.setColor(0xFFFFFFFF);
        c.drawBitmap(b, new Rect(sx, sy, sx + sw, sy + sh), new Rect(0, 0, w, h), paint);
    }
}
