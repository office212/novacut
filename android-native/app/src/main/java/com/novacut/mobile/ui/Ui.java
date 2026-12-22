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

    /** Icon button without a background. */
    static ImageView plainIcon(Context ctx, int res, String label, View.OnClickListener onTap) {
        ImageView b = iconButton(ctx, res, label, onTap);
        b.setImageDrawable(icon(ctx, res, ThemeHelper.text(ctx), 23));
        b.setBackground(ripple(ctx, 0, 22));
        return b;
    }

    /** Magic Edit style card: artwork, a fade, and the style's name on it. */
    static View styleCard(Context ctx, MagicEdit.Style st, boolean selected, boolean withDesc, Runnable onTap) {
        android.widget.FrameLayout f = new android.widget.FrameLayout(ctx);
        f.setBackground(ThemeHelper.rounded(ThemeHelper.cardAlt(ctx), dp(ctx, 14), 0, 0));
        f.setClipToOutline(true);
        View art = new View(ctx);
        art.setBackground(new StyleArt(st.id));
        f.addView(art, new android.widget.FrameLayout.LayoutParams(-1, -1));
        View fade = new View(ctx);
        fade.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{0x00000000, 0x00000000, 0xD9000000}));
        f.addView(fade, new android.widget.FrameLayout.LayoutParams(-1, -1));
        android.widget.LinearLayout t = new android.widget.LinearLayout(ctx);
        t.setOrientation(android.widget.LinearLayout.VERTICAL);
        t.setPadding(dp(ctx, 12), 0, dp(ctx, 10), dp(ctx, 11));
        TextView n = new TextView(ctx);
        n.setText(st.name(ctx));
        n.setTextColor(0xFFFFFFFF);
        n.setTextSize(withDesc ? 16 : 13);
        n.setTypeface(ThemeHelper.display());
        n.setSingleLine(true);
        t.addView(n);
        if (withDesc) {
            TextView d = new TextView(ctx);
            d.setText(st.desc(ctx));
            d.setTextColor(0xD9FFFFFF);
            d.setTextSize(11.5f);
            d.setMaxLines(2);
            d.setPadding(0, dp(ctx, 2), 0, 0);
            t.addView(d);
        }
        f.addView(t, new android.widget.FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
        if (selected) {
            View ring = new View(ctx);
            ring.setBackground(ThemeHelper.rounded(0, dp(ctx, 14), dp(ctx, 3), ThemeHelper.brand()));
            f.addView(ring, new android.widget.FrameLayout.LayoutParams(-1, -1));
        }
        f.setContentDescription(st.name(ctx));
        f.setOnClickListener(v -> onTap.run());
        return f;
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
