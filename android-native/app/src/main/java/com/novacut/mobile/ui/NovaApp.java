package com.novacut.mobile.ui;

import android.app.Application;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import com.novacut.mobile.ProjectStore;
import com.novacut.mobile.R;
import com.novacut.mobile.audio.SoundFiles;
import com.novacut.mobile.render.TimelineRenderer;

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
        SoundFiles.init(getCacheDir());
        TimelineRenderer.missingText = getString(R.string.mediaMissing);
        ProjectStore.setOnSaveFailed(() -> new Handler(Looper.getMainLooper()).post(() -> Ui.toast(this,
                I18n.t(this, "Couldn't save the project. Is the phone's storage full?",
                        "\u05D4\u05E4\u05E8\u05D5\u05D9\u05E7\u05D8 \u05DC\u05D0 \u05E0\u05E9\u05DE\u05E8. \u05D0\u05D5\u05DC\u05D9 \u05D0\u05D9\u05DF \u05DE\u05E7\u05D5\u05DD \u05E4\u05E0\u05D5\u05D9 \u05D1\u05D8\u05DC\u05E4\u05D5\u05DF?",
                        "No se pudo guardar el proyecto. \u00BFEst\u00E1 lleno el almacenamiento?",
                        "Impossible d'enregistrer le projet. Le stockage est-il plein ?",
                        "Projekt konnte nicht gespeichert werden. Ist der Speicher voll?"))));
        long started = System.currentTimeMillis() - 2000; // file times can be rounded down
        new Thread(() -> new ProjectStore(this).deleteForgottenFiles(started), "cleanup").start();
    }
}
