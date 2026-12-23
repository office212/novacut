package com.novacut.mobile.ui;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Insets;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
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
        return isLight(ctx) ? 0xFFFFFFFF : 0xFF0B0B0D;
    }

    /** Secondary surface (recessed panels, toolbars, docks). */
    public static int surface(Context ctx) {
        return isLight(ctx) ? 0xFFFFFFFF : 0xFF121214;
    }

    /** Elevated card / header / top bar background. */
    public static int cardBg(Context ctx) {
        return isLight(ctx) ? 0xFFF3F3F5 : 0xFF18181B;
    }

    /** Secondary card / nested item / hover surface. */
    public static int cardAlt(Context ctx) {
        return isLight(ctx) ? 0xFFE9E9ED : 0xFF242428;
    }

    /** Bottom sheet / modal dialog background. */
    public static int sheetBg(Context ctx) {
        return isLight(ctx) ? 0xFFFFFFFF : 0xFF18181B;
    }

    /** Input field background. */
    public static int inputBg(Context ctx) {
        return isLight(ctx) ? 0xFFF3F3F5 : 0xFF242428;
    }

    /** Primary high-contrast text. */
    public static int text(Context ctx) {
        return isLight(ctx) ? 0xFF111114 : 0xFFFFFFFF;
    }

    /** Secondary readable text (subtitles, metadata, labels). */
    public static int text2(Context ctx) {
        return isLight(ctx) ? 0xFF6B6B74 : 0xFFA0A0A8;
    }

    /** Muted text (hints, disabled icons, minor captions). */
    public static int textMuted(Context ctx) {
        return isLight(ctx) ? 0xFF9A9AA3 : 0xFF6E6E77;
    }

    /** Crisp hairline border for cards, inputs, and dividers. */
    public static int border(Context ctx) {
        return isLight(ctx) ? 0xFFE3E3E8 : 0xFF2A2A2F;
    }

    /** Subtle divider line inside lists/sheets. */
    public static int divider(Context ctx) {
        return isLight(ctx) ? 0xFFECECF0 : 0xFF222226;
    }

    /** Unselected pill chip fill. */
    public static int chipBg(Context ctx) {
        return isLight(ctx) ? 0xFFECECEF : 0xFF26262B;
    }

    /** Pill chip text color based on selection state. */
    public static int chipText(Context ctx, boolean selected) {
        return selected ? bg(ctx) : text(ctx);
    }

    /** Text and icons on top of the orange accent. */
    public static int onAccent() {
        return 0xFF1A0E02;
    }

    /** Selected chips and the like: white on dark, black on light. */
    public static int selected(Context ctx) {
        return text(ctx);
    }

    /** Timeline workspace background. */
    public static int timelineBg(Context ctx) {
        return isLight(ctx) ? 0xFFFFFFFF : 0xFF0B0B0D;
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
        return isLight(ctx) ? 0xFF111114 : 0xFFFFFFFF;
    }

    /** Danger button background (subtle red tint). */
    public static int dangerBg(Context ctx) {
        return isLight(ctx) ? 0xFFFDE7E7 : 0xFF2B1517;
    }

    /** Primary brand indigo accent. */
    public static int brand() {
        return 0xFFFF7A1A;
    }

    /** Accent gradient start (vibrant indigo). */
    public static int accentStart() {
        return 0xFFFF7A1A;
    }

    /** Accent gradient end (deep violet-indigo). */
    public static int accentEnd() {
        return 0xFFFF7A1A;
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

    /** The accent as a solid fill. NovaCut uses one accent color, sparingly. */
    public static GradientDrawable aurora(float radiusPx) {
        return primaryGradient(radiusPx);
    }

    /** Fill for the main action on a screen. Put {@link #onAccent()} text on it. */
    public static GradientDrawable primaryGradient(float radiusPx) {
        return rounded(brand(), radiusPx, 0, 0);
    }

    /** A soft tinted fill of a color, for icon tiles and badges. */
    public static int tint(Context ctx, int color) {
        return (color & 0x00FFFFFF) | (isLight(ctx) ? 0x1F000000 : 0x2E000000);
    }

    /** Heavy display typeface for titles. */
    public static android.graphics.Typeface display() {
        return bold != null ? bold : android.graphics.Typeface.DEFAULT_BOLD;
    }

    /** Medium typeface for labels and buttons. */
    public static android.graphics.Typeface medium() {
        return semi != null ? semi : android.graphics.Typeface.DEFAULT_BOLD;
    }

    private static android.graphics.Typeface semi, bold;

    /** Loads NovaCut's typeface (Rubik, for Latin and Hebrew). Called once when the app starts. */
    static void loadFonts(Context ctx) {
        try {
            semi = ctx.getResources().getFont(com.novacut.mobile.R.font.rubik_medium);
            bold = ctx.getResources().getFont(com.novacut.mobile.R.font.rubik_bold);
        } catch (Exception ignored) {
            // The system font is used instead.
        }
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
        View content = w.getDecorView().findViewById(android.R.id.content);
        if (content != null) keepClearOfSystemBars(content);
        boolean light = isLight(act);
        int barColor = bg(act);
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

    /** Like setPaddingRelative, which on Android 16 kept the left-to-right sides in Hebrew. */
    public static void setPaddingStartEnd(View v, int start, int top, int end, int bottom) {
        boolean rtl = LocaleHelper.isRtl(v.getContext());
        v.setPadding(rtl ? end : start, top, rtl ? start : end, bottom);
    }

    /**
     * From Android 15 the app is drawn behind the status and navigation bars, the camera cutout and
     * the keyboard. This keeps a view's content clear of them; on older versions there is nothing to add.
     */
    public static void keepClearOfSystemBars(View v) {
        if (Build.VERSION.SDK_INT < 30) return;
        final int left = v.getPaddingLeft(), top = v.getPaddingTop(), right = v.getPaddingRight(), bottom = v.getPaddingBottom();
        v.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(left + i.left, top + i.top, right + i.right, bottom + i.bottom);
            return WindowInsets.CONSUMED;
        });
    }
}
