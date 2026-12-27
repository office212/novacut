package com.novacut.mobile.ui;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.novacut.mobile.R;

/** Theme and language: in a dialog, and as buttons in the header where there is room. */
final class Settings {
    private static final String SITE = "github.com/office212/novacut";
    /** The screen is made anew in another theme or language, and then the dialog is open again. */
    private static boolean again;

    private Settings() {
    }

    static void open(Activity a) {
        Sheet s = new Sheet(a, a.getString(R.string.settingsBtn));
        Ui.Seg theme = new Ui.Seg(a, 13, new String[]{a.getString(R.string.dark), a.getString(R.string.light)}, new int[]{R.drawable.ic_moon, R.drawable.ic_sun},
                ThemeHelper.isDark(a) ? 0 : 1, i -> {
            s.dismiss();
            again = true;
            setDark(a, i == 0);
        });
        s.add(Ui.group(a, a.getString(R.string.appearance), theme));

        Tokens t = Tokens.of(a);
        LinearLayout language = Ui.pickRow(a, null, LocaleHelper.displayName(LocaleHelper.getLang(a)), false, null, false, () -> {
            s.dismiss();
            openLanguages(a, true);
        });
        language.addView(Ui.icon(a, R.drawable.ic_globe, t.text, 18));
        s.add(Ui.group(a, a.getString(R.string.language), language));

        s.add(Ui.group(a, a.getString(R.string.shortcuts), Ui.facts(a, key(a, R.string.playPause, "Space"), key(a, R.string.stepKeys, "\u2190  \u2192"), key(a, R.string.split, "S"),
                key(a, R.string.duplicate, "D"), key(a, R.string.delete, "Del"), key(a, R.string.marker, "M"), key(a, R.string.undoBtn, "Ctrl+Z"), key(a, R.string.redoBtn, "Ctrl+Y"))));

        String version = "";
        try {
            version = " v" + a.getPackageManager().getPackageInfo(a.getPackageName(), 0).versionName;
        } catch (Exception ignored) {
            // It is only for information.
        }
        s.add(Ui.hint(a, "NovaCut Pro\u2068" + version + "\u2069 \u00B7 MIT License \u00B7 \u00A9 CC DESIGN"));
        TextView link = Ui.text(a, SITE, 12, Ui.REGULAR, t.accentText);
        link.setPaintFlags(link.getPaintFlags() | android.graphics.Paint.UNDERLINE_TEXT_FLAG);
        link.setMinHeight(Ui.dp(a, 40));
        link.setOnClickListener(v -> {
            try {
                a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://" + SITE)));
            } catch (Exception e) {
                Ui.toast(a, SITE); // no browser
            }
        });
        s.add(link);
        s.show();
    }

    private static String[] key(Activity a, int name, String key) {
        return new String[]{a.getString(name), key};
    }

    private static void openLanguages(Activity a, boolean thenSettings) {
        Sheet s = new Sheet(a, a.getString(R.string.language));
        LinearLayout list = Ui.col(a, 8);
        String now = LocaleHelper.getLang(a);
        for (String code : LocaleHelper.CODES) {
            list.addView(Ui.pickRow(a, null, LocaleHelper.displayName(code), false, null, code.equals(now), () -> {
                s.dismiss();
                if (code.equals(now)) return;
                LocaleHelper.setLang(a, code);
                again = thenSettings;
                a.recreate();
            }));
        }
        s.add(list);
        s.show();
    }

    /** Called by a screen that was just made. */
    static void reopen(Activity a) {
        if (!again) return;
        again = false;
        a.getWindow().getDecorView().post(() -> {
            if (!a.isFinishing() && !a.isDestroyed()) open(a);
        });
    }

    private static void setDark(Activity a, boolean dark) {
        ThemeHelper.setDark(a, dark);
        a.recreate();
    }

    static Ui.Btn themeButton(Activity a) {
        boolean dark = ThemeHelper.isDark(a);
        return Ui.iconBtn(a, dark ? R.drawable.ic_sun : R.drawable.ic_moon, a.getString(R.string.themeBtn), () -> setDark(a, !dark));
    }

    static Ui.Btn languageButton(Activity a) {
        Ui.Btn b = new Ui.Btn(a, Ui.GHOST, R.drawable.ic_globe, a.getString(R.string.code)).named(a.getString(R.string.language)).wrap();
        b.label.setTypeface(ThemeHelper.font(Ui.MONO));
        return b.tap(() -> openLanguages(a, false));
    }
}
