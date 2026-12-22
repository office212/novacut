package com.novacut.mobile.ui;

import android.app.Application;
import android.content.Context;

/**
 * Custom Application to apply locale at app level.
 */
public class NovaApp extends Application {
    @Override
    protected void attachBaseContext(Context base) {
        super.attachBaseContext(LocaleHelper.wrap(base));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ThemeHelper.loadFonts(this);
    }
}
