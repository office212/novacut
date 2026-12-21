package com.novacut.mobile.ui;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.ImageView;
import android.widget.TextView;

/** Shared interface building blocks, so buttons and icons look the same on every screen. */
final class Ui {
    private Ui() {
    }

    static int dp(Context ctx, float v) {
        return Math.round(v * ctx.getResources().getDisplayMetrics().density);
    }

    /** A drawable tinted and sized in dp, centered in whatever view shows it. */
    static Drawable icon(Context ctx, int res, int color, float sizeDp) {
        Drawable d = ctx.getDrawable(res).mutate();
        d.setTint(color);
        LayerDrawable l = new LayerDrawable(new Drawable[]{d});
        l.setLayerSize(0, dp(ctx, sizeDp), dp(ctx, sizeDp));
        l.setLayerGravity(0, Gravity.CENTER);
        return l;
    }

    /** Rounded background with a touch ripple. */
    static Drawable ripple(Context ctx, int fill, float radiusDp) {
        return ripple(ctx, ThemeHelper.rounded(fill, dp(ctx, radiusDp), 0, 0), radiusDp);
    }

    static Drawable ripple(Context ctx, Drawable content, float radiusDp) {
        GradientDrawable mask = ThemeHelper.rounded(0xFFFFFFFF, dp(ctx, radiusDp), 0, 0);
        int color = ThemeHelper.isLight(ctx) ? 0x1F000000 : 0x33FFFFFF;
        return new RippleDrawable(ColorStateList.valueOf(color), content, mask);
    }

    /** Shows an icon in place of a view's text. */
    static void setIcon(TextView v, int res, int color, float sizeDp) {
        v.setText("");
        v.setForeground(icon(v.getContext(), res, color, sizeDp));
    }

    /** Icon before the text of a button. */
    static void leadingIcon(TextView v, int res, int color, float sizeDp) {
        Context ctx = v.getContext();
        Drawable d = ctx.getDrawable(res).mutate();
        d.setTint(color);
        d.setBounds(0, 0, dp(ctx, sizeDp), dp(ctx, sizeDp));
        v.setCompoundDrawablesRelative(d, null, null, null);
        v.setCompoundDrawablePadding(dp(ctx, 7));
    }

    /** Round icon button; {@code label} is read aloud by screen readers. */
    static ImageView iconButton(Context ctx, int res, String label, View.OnClickListener onTap) {
        ImageView b = new ImageView(ctx);
        b.setImageDrawable(icon(ctx, res, ThemeHelper.text(ctx), 20));
        b.setScaleType(ImageView.ScaleType.CENTER);
        b.setBackground(ripple(ctx, ThemeHelper.chipBg(ctx), 20));
        b.setContentDescription(label);
        b.setOnClickListener(onTap);
        return b;
    }
}
