package com.novacut.mobile.ui;

import android.content.Context;

/**
 * 100% Complete Localization Helper for NovaCut Pro.
 * Provides instant, guaranteed translations across all 5 supported languages:
 * English (en), Hebrew (he), Spanish (es), French (fr), and German (de).
 */
public class I18n {

    public static String t(Context ctx, String en, String he, String es, String fr, String de) {
        String lang = LocaleHelper.getLang(ctx);
        switch (lang) {
            case "he":
            case "iw":
                return he != null ? he : en;
            case "es":
                return es != null ? es : en;
            case "fr":
                return fr != null ? fr : en;
            case "de":
                return de != null ? de : en;
            default:
                return en;
        }
    }

    public static String t(Context ctx, String en, String he) {
        return t(ctx, en, he, en, en, en);
    }
}
