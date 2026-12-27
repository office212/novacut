package com.novacut.mobile.ui;

import android.app.Activity;
import android.content.Context;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;

import com.novacut.mobile.R;

/** Dark or light, the typefaces, and the room that the phone's own bars need. Colors are in {@link Tokens}. */
public class ThemeHelper {
    private static final String PREFS = "settings";
    private static final String KEY_DARK = "dark_mode";

    /** Dark unless the user chose light, as on the web. */
    public static boolean isDark(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_DARK, true);
    }

    public static boolean isLight(Context ctx) {
        return !isDark(ctx);
    }

    public static void setDark(Context ctx, boolean dark) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_DARK, dark).commit();
    }

    private static Typeface regular, medium, semi, bold, extra, mono, titleSerif, titleMono, titleDisplay;

    /** Loads the typefaces of the web editor: Heebo, and JetBrains Mono for numbers. Called when the app starts. */
    static void loadFonts(Context ctx) {
        try {
            regular = ctx.getResources().getFont(R.font.heebo_regular);
            medium = ctx.getResources().getFont(R.font.heebo_medium);
            semi = ctx.getResources().getFont(R.font.heebo_semibold);
            bold = ctx.getResources().getFont(R.font.heebo_bold);
            extra = ctx.getResources().getFont(R.font.heebo_extrabold);
            mono = ctx.getResources().getFont(R.font.jetbrains_mono);
            titleSerif = ctx.getResources().getFont(R.font.title_serif);
            titleMono = ctx.getResources().getFont(R.font.title_mono);
            titleDisplay = ctx.getResources().getFont(R.font.title_display);
        } catch (Exception ignored) {
            // The system font is used instead.
        }
    }

    /** The typeface of a title in a video: the same files as in the web editor, so it is as wide in both. */
    public static Typeface titleFont(String name) {
        Typeface t = "serif".equals(name) ? titleSerif : "mono".equals(name) ? titleMono : "display".equals(name) ? titleDisplay : null;
        return t != null ? t : font(800);
    }

    /** @param weight 400 to 700, 800 for titles in videos, or -1 for numbers and code */
    public static Typeface font(int weight) {
        Typeface t = weight == Ui.MONO ? mono : weight > Ui.BOLD ? extra : weight >= Ui.BOLD ? bold : weight >= Ui.SEMI ? semi
                : weight >= Ui.MEDIUM ? medium : regular;
        if (t != null) return t;
        return weight == Ui.MONO ? Typeface.MONOSPACE : weight >= Ui.SEMI ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT;
    }

    /** The Android theme for the user's choice: Android's own pickers and text handles follow it. */
    public static int themeRes(Context ctx) {
        return isLight(ctx) ? R.style.Theme_NovaCut_Light : R.style.Theme_NovaCut;
    }

    /** Gives the status and navigation bars the color of the header and the dock. */
    public static void applySystemBars(Activity act) {
        Window w = act.getWindow();
        View content = w.getDecorView().findViewById(android.R.id.content);
        if (content != null) keepClearOfSystemBars(content);
        boolean light = isLight(act);
        int color = Tokens.of(act).card;
        w.setBackgroundDrawable(new ColorDrawable(color)); // what is behind the bars from Android 15 on
        w.setStatusBarColor(color);
        w.setNavigationBarColor(color);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController ic = w.getInsetsController();
            if (ic != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                ic.setSystemBarsAppearance(light ? mask : 0, mask);
            }
        } else {
            int mask = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            int flags = w.getDecorView().getSystemUiVisibility() & ~mask;
            w.getDecorView().setSystemUiVisibility(light ? flags | mask : flags);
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
