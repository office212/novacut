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
        return isLight(ctx) ? 0xFFF3F6FA : 0xFF090B10;
    }

    /** Secondary surface (recessed panels, toolbars, docks). */
    public static int surface(Context ctx) {
        return isLight(ctx) ? 0xFFE8EEF6 : 0xFF111520;
    }

    /** Elevated card / header / top bar background. */
    public static int cardBg(Context ctx) {
        return isLight(ctx) ? 0xFFFFFFFF : 0xFF161B26;
    }

    /** Secondary card / nested item / hover surface. */
    public static int cardAlt(Context ctx) {
        return isLight(ctx) ? 0xFFF1F5F9 : 0xFF1E2536;
    }

    /** Bottom sheet / modal dialog background. */
    public static int sheetBg(Context ctx) {
        return isLight(ctx) ? 0xFFFFFFFF : 0xFF151A26;
    }

    /** Input field background. */
    public static int inputBg(Context ctx) {
        return isLight(ctx) ? 0xFFF1F5F9 : 0xFF0E121B;
    }

    /** Primary high-contrast text. */
    public static int text(Context ctx) {
        return isLight(ctx) ? 0xFF0F172A : 0xFFF8FAFC;
    }

    /** Secondary readable text (subtitles, metadata, labels). */
    public static int text2(Context ctx) {
        return isLight(ctx) ? 0xFF475569 : 0xFF94A3B8;
    }

    /** Muted text (hints, disabled icons, minor captions). */
    public static int textMuted(Context ctx) {
        return isLight(ctx) ? 0xFF64748B : 0xFF64748B;
    }

    /** Crisp hairline border for cards, inputs, and dividers. */
    public static int border(Context ctx) {
        return isLight(ctx) ? 0xFFD8E1EE : 0xFF263044;
    }

    /** Subtle divider line inside lists/sheets. */
    public static int divider(Context ctx) {
        return isLight(ctx) ? 0xFFE2E8F0 : 0xFF1E2638;
    }

    /** Unselected pill chip fill. */
    public static int chipBg(Context ctx) {
        return isLight(ctx) ? 0xFFE2E8F0 : 0xFF222A3D;
    }

    /** Pill chip text color based on selection state. */
    public static int chipText(Context ctx, boolean selected) {
        if (selected) return 0xFFFFFFFF;
        return isLight(ctx) ? 0xFF1E293B : 0xFFE2E8F0;
    }

    /** Timeline workspace background. */
    public static int timelineBg(Context ctx) {
        return isLight(ctx) ? 0xFFEBF0F7 : 0xFF0B0E16;
    }

    /** Timeline ruler strip background. */
    public static int timelineRulerBg(Context ctx) {
        return isLight(ctx) ? 0xFFDFE7F2 : 0xFF121724;
    }

    /** Timeline left track header column background. */
    public static int timelineHeaderBg(Context ctx) {
        return isLight(ctx) ? 0xFFE4ECF6 : 0xFF141A29;
    }

    /** Timeline empty track lane fill. */
    public static int timelineTrackBg(Context ctx) {
        return isLight(ctx) ? 0xFFE2E8F0 : 0xFF151B29;
    }

    /** Timeline grid / tick line color. */
    public static int timelineGrid(Context ctx) {
        return isLight(ctx) ? 0xFF94A3B8 : 0xFF475569;
    }

    /** Playhead line color. */
    public static int playhead(Context ctx) {
        return isLight(ctx) ? 0xFF0F172A : 0xFFFFFFFF;
    }

    /** Danger button background (subtle red tint). */
    public static int dangerBg(Context ctx) {
        return isLight(ctx) ? 0xFFFEE2E2 : 0xFF2D161E;
    }

    /** Primary brand indigo accent. */
    public static int brand() {
        return 0xFF6366F1;
    }

    /** Accent gradient start (vibrant indigo). */
    public static int accentStart() {
        return 0xFF6366F1;
    }

    /** Accent gradient end (deep violet-indigo). */
    public static int accentEnd() {
        return 0xFF4F46E5;
    }

    /** Secondary creative accent (violet). */
    public static int violet() {
        return 0xFF8B5CF6;
    }

    /** Warm highlight accent (coral orange). */
    public static int coral() {
        return 0xFFFF6B35;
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
