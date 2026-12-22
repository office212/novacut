package com.novacut.mobile.ui;

import android.animation.ValueAnimator;
import android.app.Dialog;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.LinearLayout;
import android.widget.TextView;

/** NovaCut's progress dialog: a gradient ring with an optional percentage and cancel button. */
final class StudioProgress extends Dialog {
    static final int STYLE_HORIZONTAL = 1;

    private final TextView title, message, percent, cancel;
    private final Ring ring;
    private int max = 100;
    private boolean determinate;

    StudioProgress(Context ctx) {
        super(ctx);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        int p = Ui.dp(ctx, 26);
        LinearLayout root = new LinearLayout(ctx);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setPadding(p, p, p, p);
        root.setBackground(ThemeHelper.rounded(ThemeHelper.cardBg(ctx), Ui.dp(ctx, 28),
                Ui.dp(ctx, 1), ThemeHelper.border(ctx)));

        android.widget.FrameLayout box = new android.widget.FrameLayout(ctx);
        ring = new Ring(ctx);
        int s = Ui.dp(ctx, 116);
        box.addView(ring, new android.widget.FrameLayout.LayoutParams(s, s, Gravity.CENTER));
        percent = text(ctx, 24, ThemeHelper.text(ctx));
        percent.setTypeface(ThemeHelper.display());
        box.addView(percent, new android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        root.addView(box);

        title = text(ctx, 18, ThemeHelper.text(ctx));
        title.setTypeface(ThemeHelper.display());
        title.setPadding(0, Ui.dp(ctx, 18), 0, 0);
        title.setVisibility(View.GONE);
        root.addView(title);
        message = text(ctx, 14, ThemeHelper.text2(ctx));
        message.setPadding(0, Ui.dp(ctx, 8), 0, 0);
        root.addView(message);

        cancel = text(ctx, 15, ThemeHelper.text(ctx));
        cancel.setTypeface(ThemeHelper.medium());
        cancel.setBackground(Ui.ripple(ctx, ThemeHelper.chipBg(ctx), 22));
        cancel.setPadding(Ui.dp(ctx, 28), Ui.dp(ctx, 12), Ui.dp(ctx, 28), Ui.dp(ctx, 12));
        cancel.setVisibility(View.GONE);
        LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        clp.topMargin = Ui.dp(ctx, 20);
        root.addView(cancel, clp);

        setContentView(root);
        Window w = getWindow();
        if (w != null) {
            w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0));
            w.setLayout(Ui.dp(ctx, 300), ViewGroup.LayoutParams.WRAP_CONTENT);
            // Long exports must not be interrupted by the screen turning off.
            w.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }

    private static TextView text(Context ctx, float sp, int color) {
        TextView t = new TextView(ctx);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        return t;
    }

    @Override
    public void setTitle(CharSequence s) {
        title.setText(s);
        title.setVisibility(View.VISIBLE);
    }

    void setMessage(CharSequence s) {
        message.setText(s);
    }

    void setProgressStyle(int style) {
        determinate = style == STYLE_HORIZONTAL;
        if (determinate) setProgress(0);
    }

    void setMax(int m) {
        max = Math.max(1, m);
    }

    void setProgress(int v) {
        if (!determinate) return;
        float f = Math.max(0f, Math.min(1f, v / (float) max));
        ring.setFraction(f);
        percent.setText(Math.round(f * 100) + "%");
    }

    void setButton(int which, CharSequence label, OnClickListener onTap) {
        cancel.setText(label);
        cancel.setVisibility(View.VISIBLE);
        cancel.setOnClickListener(v -> {
            cancel.setEnabled(false);
            cancel.setAlpha(0.5f);
            onTap.onClick(this, which);
        });
    }

    /** Gradient ring: spins while the length is unknown, fills up when it is known. */
    private static final class Ring extends View {
        private final Paint track = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint arc = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.RectF r = new android.graphics.RectF();
        private float fraction = -1f, spin;
        private ValueAnimator anim;

        Ring(Context ctx) {
            super(ctx);
            float w = Ui.dp(ctx, 9);
            track.setStyle(Paint.Style.STROKE);
            track.setStrokeWidth(w);
            track.setColor(ThemeHelper.chipBg(ctx));
            arc.setStyle(Paint.Style.STROKE);
            arc.setStrokeWidth(w);
            arc.setStrokeCap(Paint.Cap.ROUND);
        }

        void setFraction(float f) {
            fraction = f;
            invalidate();
        }

        @Override
        protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            anim = ValueAnimator.ofFloat(0f, 360f);
            anim.setDuration(1200);
            anim.setRepeatCount(ValueAnimator.INFINITE);
            anim.setInterpolator(new android.view.animation.LinearInterpolator());
            anim.addUpdateListener(a -> {
                spin = (float) a.getAnimatedValue();
                if (fraction < 0) invalidate();
            });
            anim.start();
        }

        @Override
        protected void onDetachedFromWindow() {
            if (anim != null) anim.cancel();
            super.onDetachedFromWindow();
        }

        @Override
        protected void onSizeChanged(int w, int h, int ow, int oh) {
            float i = arc.getStrokeWidth() / 2f + 1;
            r.set(i, i, w - i, h - i);
            arc.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xFF7C5CFF, 0xFFFF4F9A, 0xFFFF8A3D}, null, Shader.TileMode.CLAMP));
        }

        @Override
        protected void onDraw(Canvas c) {
            c.drawArc(r, 0, 360, false, track);
            if (fraction < 0) c.drawArc(r, spin - 90, 100, false, arc);
            else if (fraction > 0) c.drawArc(r, -90, 360 * fraction, false, arc);
        }
    }
}
