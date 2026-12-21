package com.novacut.mobile.ui;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.os.LocaleList;
import android.view.View;

import java.util.Locale;

/**
 * Complete multi-language manager (English, Hebrew, Spanish, French, German)
 * with automatic RTL/LTR layout direction and zero-crash instant recreation.
 */
public class LocaleHelper {
    private static final String PREFS = "settings";
    private static final String KEY_LANG = "lang";

    public static final String[] CODES = {"he", "en", "es", "fr", "de"};
    public static final String[] NAMES = {
            "\u05E2\u05D1\u05E8\u05D9\u05EA (Hebrew)",
            "English",
            "Espa\u00F1ol",
            "Fran\u00E7ais",
            "Deutsch"
    };

    public static String getLang(Context ctx) {
        if (ctx == null) return systemLang();
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String code = p.getString(KEY_LANG, null);
        if (code == null) return systemLang();
        if ("iw".equals(code)) return "he";
        return code;
    }

    /** The phone's language if NovaCut supports it, otherwise English. */
    private static String systemLang() {
        String sys = java.util.Locale.getDefault().getLanguage();
        if ("iw".equals(sys)) sys = "he";
        for (String c : CODES) {
            if (c.equals(sys)) return c;
        }
        return "en";
    }

    public static void setLang(Context ctx, String lang) {
        if ("iw".equals(lang)) lang = "he";
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_LANG, lang)
                .commit();
    }

    public static boolean isRtl(Context ctx) {
        String lang = getLang(ctx);
        return "he".equals(lang) || "iw".equals(lang) || "ar".equals(lang);
    }

    public static String displayName(String code) {
        if ("he".equals(code) || "iw".equals(code)) return "\u05E2\u05D1\u05E8\u05D9\u05EA";
        if ("es".equals(code)) return "Espa\u00F1ol";
        if ("fr".equals(code)) return "Fran\u00E7ais";
        if ("de".equals(code)) return "Deutsch";
        return "English";
    }

    /** Wrap context with the selected locale and layout direction. */
    public static Context wrap(Context base) {
        String lang = getLang(base);
        Locale locale;
        if ("he".equals(lang) || "iw".equals(lang)) {
            locale = new Locale("iw");
        } else if ("es".equals(lang)) {
            locale = new Locale("es");
        } else if ("fr".equals(lang)) {
            locale = Locale.FRENCH;
        } else if ("de".equals(lang)) {
            locale = Locale.GERMAN;
        } else {
            locale = Locale.ENGLISH;
        }
        Locale.setDefault(locale);
        Configuration cfg = new Configuration(base.getResources().getConfiguration());
        cfg.setLocale(locale);
        cfg.setLayoutDirection(locale);
        cfg.setLocales(new LocaleList(locale));
        return base.createConfigurationContext(cfg);
    }

    /** Applies RTL or LTR layout direction to an Activity window. */
    public static void applyDirection(Activity act) {
        if (act == null || act.getWindow() == null) return;
        boolean rtl = isRtl(act);
        act.getWindow().getDecorView().setLayoutDirection(
                rtl ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
    }

    /** Cleanly restarts or recreates the app stack without System.exit(0) crashes. */
    public static void applyLanguageChange(Activity currentActivity) {
        if (currentActivity == null) return;
        Intent launch = new Intent(currentActivity, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        if (currentActivity instanceof EditorActivity) {
            String pid = currentActivity.getIntent().getStringExtra(MainActivity.EXTRA_PROJECT_ID);
            String pname = currentActivity.getIntent().getStringExtra(MainActivity.EXTRA_PROJECT_NAME);
            if (pid != null) {
                Intent ed = new Intent(currentActivity, EditorActivity.class);
                ed.putExtra(MainActivity.EXTRA_PROJECT_ID, pid);
                ed.putExtra(MainActivity.EXTRA_PROJECT_NAME, pname);
                currentActivity.startActivities(new Intent[]{launch, ed});
                currentActivity.overridePendingTransition(0, 0);
                return;
            }
        }
        currentActivity.startActivity(launch);
        currentActivity.overridePendingTransition(0, 0);
    }
}
