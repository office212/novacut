package com.novacut.mobile.ui;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowInsetsController;

/**
 * Complete Pro-Grade Semantic Theme System for NovaCut.
 * Supports True Studio Obsidian Dark Mode and Daylight Alabaster Light Mode
 * with full surface hierarchy, contrast-verified typography, timeline track
 * palettes, and system bar synchronization.
 */
public class ThemeHelper {
    private static final String PREFS = "settings";
    private static final String KEY_DARK = "dark_mode";

    /** Default to Dark Mode (true NLE studio look), toggleable to true Light Mode. */
    public static boolean isDark(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return p.getBoolean(KEY_DARK, true);
    }

    public static boolean isLight(Context ctx) {
        return !isDark(ctx);
    }

    public static void setDark(Context ctx, boolean dark) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_DARK, dark)
                .commit();
    }

    public static boolean toggle(Context ctx) {
        boolean nextDark = !isDark(ctx);
        setDark(ctx, nextDark);
        return nextDark;
    }

    /** App canvas background. */
    public static int bg(Context ctx) {
        return isLight(ctx) ? 0xFFF5F6FA : 0xFF08090D;
    }

    /** Secondary surface (recessed panels, toolbars, docks). */
    public static int surface(Context ctx) {
        return isLight(ctx) ? 0xFFEDEFF5 : 0xFF0F1117;
    }

    /** Elevated card / header / top bar background. */
    public static int cardBg(Context ctx) {
        return isLight(ctx) ? 0xFFFFFFFF : 0xFF15171F;
    }

    /** Secondary card / nested item / hover surface. */
    public static int cardAlt(Context ctx) {
        return isLight(ctx) ? 0xFFF2F3F8 : 0xFF1C1F2A;
    }

    /** Bottom sheet / modal dialog background. */
    public static int sheetBg(Context ctx) {
        return isLight(ctx) ? 0xFFFFFFFF : 0xFF13151D;
    }

    /** Input field background. */
    public static int inputBg(Context ctx) {
        return isLight(ctx) ? 0xFFF2F3F8 : 0xFF0D0F15;
    }

    /** Primary high-contrast text. */
    public static int text(Context ctx) {
        return isLight(ctx) ? 0xFF12141C : 0xFFF4F5FA;
    }

    /** Secondary readable text (subtitles, metadata, labels). */
    public static int text2(Context ctx) {
        return isLight(ctx) ? 0xFF5B6275 : 0xFF9CA3B4;
    }

    /** Muted text (hints, disabled icons, minor captions). */
    public static int textMuted(Context ctx) {
        return isLight(ctx) ? 0xFF7A8194 : 0xFF6B7385;
    }

    /** Crisp hairline border for cards, inputs, and dividers. */
    public static int border(Context ctx) {
        return isLight(ctx) ? 0xFFE2E5EE : 0xFF262A36;
    }

    /** Subtle divider line inside lists/sheets. */
    public static int divider(Context ctx) {
        return isLight(ctx) ? 0xFFE9EBF2 : 0xFF1D2029;
    }

    /** Unselected pill chip fill. */
    public static int chipBg(Context ctx) {
        return isLight(ctx) ? 0xFFE9EBF2 : 0xFF1F2230;
    }

    /** Pill chip text color based on selection state. */
    public static int chipText(Context ctx, boolean selected) {
        if (selected) return 0xFFFFFFFF;
        return isLight(ctx) ? 0xFF22263A : 0xFFE6E8F0;
    }

    /** Timeline workspace background. */
    public static int timelineBg(Context ctx) {
        return isLight(ctx) ? 0xFFEEF0F6 : 0xFF0A0B10;
    }

    /** Timeline ruler strip background. */
    public static int timelineRulerBg(Context ctx) {
        return isLight(ctx) ? 0xFFE4E7EF : 0xFF11131A;
    }

    /** Timeline left track header column background. */
    public static int timelineHeaderBg(Context ctx) {
        return isLight(ctx) ? 0xFFE7EAF2 : 0xFF13151D;
    }

    /** Timeline empty track lane fill. */
    public static int timelineTrackBg(Context ctx) {
        return isLight(ctx) ? 0xFFE4E7EF : 0xFF14161E;
    }

    /** Timeline grid / tick line color. */
    public static int timelineGrid(Context ctx) {
        return isLight(ctx) ? 0xFF9AA1B2 : 0xFF3F4555;
    }

    /** Playhead line color. */
    public static int playhead(Context ctx) {
        return isLight(ctx) ? 0xFF12141C : 0xFFFFFFFF;
    }

    /** Danger button background (subtle red tint). */
    public static int dangerBg(Context ctx) {
        return isLight(ctx) ? 0xFFFDE4E8 : 0xFF2A1219;
    }

    /** Primary brand indigo accent. */
    public static int brand() {
        return 0xFF7C5CFF;
    }

    /** Accent gradient start (vibrant indigo). */
    public static int accentStart() {
        return 0xFF7C5CFF;
    }

    /** Accent gradient end (deep violet-indigo). */
    public static int accentEnd() {
        return 0xFFFF4F9A;
    }

    /** Secondary creative accent (violet). */
    public static int violet() {
        return 0xFF8B5CF6;
    }

    /** Warm highlight accent (coral orange). */
    public static int coral() {
        return 0xFFFF8A3D;
    }

    /** Danger / destructive red. */
    public static int danger() {
        return 0xFFEF4444;
    }

    /** Success emerald green. */
    public static int success() {
        return 0xFF10B981;
    }

    /** Warning amber. */
    public static int warning() {
        return 0xFFF59E0B;
    }

    /** Helper to create a rounded drawable with optional border. */
    public static GradientDrawable rounded(int fill, float radiusPx, int strokePx, int strokeColor) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setCornerRadius(radiusPx);
        if (strokePx > 0) {
            d.setStroke(strokePx, strokeColor);
        }
        return d;
    }

    /** Helper to create a gradient pill drawable. */
    public static GradientDrawable gradientPill(int startColor, int endColor, float radiusPx) {
        GradientDrawable d = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{startColor, endColor});
        d.setCornerRadius(radiusPx);
        return d;
    }

    /** Signature "Aurora" gradient (violet to pink to orange) for hero surfaces. */
    public static GradientDrawable aurora(float radiusPx) {
        GradientDrawable d = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{0xFF6D4AFF, 0xFFB44CFF, 0xFFFF4F9A, 0xFFFF8A3D});
        d.setCornerRadius(radiusPx);
        return d;
    }

    /** Primary action gradient (violet to pink). */
    public static GradientDrawable primaryGradient(float radiusPx) {
        return gradientPill(accentStart(), accentEnd(), radiusPx);
    }

    /** A soft tinted fill of a color, for icon tiles and badges. */
    public static int tint(Context ctx, int color) {
        return (color & 0x00FFFFFF) | (isLight(ctx) ? 0x1F000000 : 0x2E000000);
    }

    /** Heavy display typeface for titles. */
    public static android.graphics.Typeface display() {
        return android.graphics.Typeface.create("sans-serif-black", android.graphics.Typeface.NORMAL);
    }

    /** Medium typeface for labels and buttons. */
    public static android.graphics.Typeface medium() {
        return android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL);
    }

    /** The Android theme matching the user's light/dark choice (dialogs follow it). */
    public static int themeRes(Context ctx) {
        return isLight(ctx) ? com.novacut.mobile.R.style.Theme_NovaCut_Light
                : com.novacut.mobile.R.style.Theme_NovaCut;
    }

    /** Synchronize Android status bar and navigation bar with active theme. */
    public static void applySystemBars(Activity act) {
        if (act == null) return;
        Window w = act.getWindow();
        if (w == null) return;
        boolean light = isLight(act);
        int barColor = cardBg(act);
        w.setStatusBarColor(barColor);
        w.setNavigationBarColor(bg(act));
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController ic = w.getInsetsController();
            if (ic != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                ic.setSystemBarsAppearance(light ? mask : 0, mask);
            }
        } else if (Build.VERSION.SDK_INT >= 23) {
            View decor = w.getDecorView();
            int flags = decor.getSystemUiVisibility();
            if (light) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= 26) {
                    flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
            } else {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= 26) {
                    flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
            }
            decor.setSystemUiVisibility(flags);
        }
    }
}
