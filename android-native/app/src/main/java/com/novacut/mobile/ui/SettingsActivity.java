package com.novacut.mobile.ui;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Rebuilt Pro Settings Activity:
 * - True semantic Dark & Light mode switcher (fixes inverted dark_mode check & white-on-white text)
 * - Instant 5-language switcher (Hebrew, English, Spanish, French, German) with RTL support
 * - Complete Brand Kit configuration
 */
public class SettingsActivity extends Activity {
    private static final int REQ_PICK_LOGO = 2001;
    private TextView logoLabel;

    @Override
    protected void attachBaseContext(Context newBase) {
        super.attachBaseContext(LocaleHelper.wrap(newBase));
    }

    @Override
    protected void onCreate(Bundle b) {
        setTheme(ThemeHelper.themeRes(this));
        super.onCreate(b);
        LocaleHelper.applyDirection(this);
        ThemeHelper.applySystemBars(this);

        LinearLayout screen = new LinearLayout(this);
        screen.setOrientation(LinearLayout.VERTICAL);
        screen.setBackgroundColor(ThemeHelper.bg(this));

        int pad = dp(16);

        // ---- Top Header Bar ----
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(ThemeHelper.cardBg(this));
        topBar.setPadding(pad, dp(14), pad, dp(14));
        topBar.setElevation(dp(4));

        TextView backBtn = new TextView(this);
        backBtn.setText(LocaleHelper.isRtl(this) ? "\u2192" : "\u2190");
        backBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        backBtn.setTypeface(Typeface.DEFAULT_BOLD);
        backBtn.setTextColor(ThemeHelper.text(this));
        backBtn.setPadding(dp(8), dp(4), dp(16), dp(4));
        backBtn.setOnClickListener(v -> finish());
        topBar.addView(backBtn);

        TextView title = new TextView(this);
        title.setText(I18n.t(this, "Settings", "\u05D4\u05D2\u05D3\u05E8\u05D5\u05EA", "Ajustes", "Param\u00E8tres", "Einstellungen"));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(ThemeHelper.text(this));
        topBar.addView(title);
        screen.addView(topBar);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(ThemeHelper.bg(this));
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(pad, pad, pad, pad * 2);
        scroll.addView(root);
        screen.addView(scroll, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        // ---- Theme Card (Dark / Light) ----
        LinearLayout themeCard = card();
        themeCard.addView(cardTitle(I18n.t(this,
                "Appearance & Theme",
                "\u05DE\u05E6\u05D1 \u05EA\u05E6\u05D5\u05D2\u05D4 \u05D5\u05E2\u05E8\u05DB\u05EA \u05E0\u05D5\u05E9\u05D0",
                "Apariencia y Tema",
                "Apparence et Th\u00E8me",
                "Darstellung & Design")));

        boolean isDark = ThemeHelper.isDark(this);
        TextView curTheme = new TextView(this);
        curTheme.setText(I18n.t(this, "Active theme: ", "\u05DE\u05E6\u05D1 \u05E4\u05E2\u05D9\u05DC: ", "Tema activo: ", "Th\u00E8me actif : ", "Aktives Design: ")
                + (isDark
                ? I18n.t(this, "Studio Dark", "\u05DB\u05D4\u05D4 (\u05D0\u05D5\u05DC\u05E4\u05DF)", "Oscuro Estudio", "Sombre Studio", "Studio Dunkel")
                : I18n.t(this, "Daylight Light", "\u05D1\u05D4\u05D9\u05E8 (\u05D9\u05D5\u05DD)", "Claro D\u00EDa", "Clair Jour", "Tageslicht Hell")));
        curTheme.setTextColor(ThemeHelper.text2(this));
        curTheme.setPadding(0, dp(2), 0, dp(12));
        themeCard.addView(curTheme);

        LinearLayout themeRow = new LinearLayout(this);
        themeRow.setOrientation(LinearLayout.HORIZONTAL);

        TextView darkChip = modeButton(
                "\uD83C\uDF19  " + I18n.t(this, "Dark Mode", "\u05DE\u05E6\u05D1 \u05DB\u05D4\u05D4", "Modo Oscuro", "Mode Sombre", "Dunkelmodus"),
                isDark);
        LinearLayout.LayoutParams dclp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        dclp.setMarginEnd(dp(8));
        darkChip.setLayoutParams(dclp);
        darkChip.setOnClickListener(v -> {
            if (!ThemeHelper.isDark(this)) {
                ThemeHelper.setDark(this, true);
                recreate();
            }
        });
        themeRow.addView(darkChip);

        TextView lightChip = modeButton(
                "\u2600\uFE0F  " + I18n.t(this, "Light Mode", "\u05DE\u05E6\u05D1 \u05D1\u05D4\u05D9\u05E8", "Modo Claro", "Mode Clair", "Hellmodus"),
                !isDark);
        LinearLayout.LayoutParams lclp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        lightChip.setLayoutParams(lclp);
        lightChip.setOnClickListener(v -> {
            if (ThemeHelper.isDark(this)) {
                ThemeHelper.setDark(this, false);
                recreate();
            }
        });
        themeRow.addView(lightChip);

        themeCard.addView(themeRow);
        root.addView(themeCard);

        // ---- Language Card ----
        LinearLayout langCard = card();
        langCard.addView(cardTitle(I18n.t(this,
                "App Language",
                "\u05E9\u05E4\u05EA \u05D4\u05D0\u05E4\u05DC\u05D9\u05E7\u05E6\u05D9\u05D4",
                "Idioma de la App",
                "Langue de l'Application",
                "App-Sprache")));

        String curLangCode = LocaleHelper.getLang(this);
        TextView curLang = new TextView(this);
        curLang.setText(I18n.t(this, "Current: ", "\u05E9\u05E4\u05D4 \u05E0\u05D5\u05DB\u05D7\u05D9\u05EA: ", "Actual: ", "Actuel : ", "Aktuell: ")
                + LocaleHelper.displayName(curLangCode));
        curLang.setTextColor(ThemeHelper.text2(this));
        curLang.setPadding(0, dp(2), 0, dp(12));
        langCard.addView(curLang);

        for (int i = 0; i < LocaleHelper.CODES.length; i++) {
            final String code = LocaleHelper.CODES[i];
            boolean selected = code.equals(curLangCode);
            TextView langOption = modeButton(
                    (selected ? "\u2713  " : "") + LocaleHelper.NAMES[i],
                    selected);
            LinearLayout.LayoutParams lolp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT);
            lolp.bottomMargin = dp(8);
            langOption.setLayoutParams(lolp);
            langOption.setOnClickListener(v -> {
                if (!code.equals(curLangCode)) {
                    LocaleHelper.setLang(this, code);
                    LocaleHelper.applyLanguageChange(this);
                }
            });
            langCard.addView(langOption);
        }
        root.addView(langCard);

        // ---- Branding Card ----
        LinearLayout brandCard = card();
        brandCard.addView(cardTitle(I18n.t(this,
                "My Branding Kit",
                "\u05E2\u05E8\u05DB\u05EA \u05D4\u05DE\u05D9\u05EA\u05D5\u05D2 \u05E9\u05DC\u05D9",
                "Mi Kit de Marca",
                "Mon Kit de Marque",
                "Mein Branding-Kit")));
        SharedPreferences bp = getSharedPreferences("branding", MODE_PRIVATE);

        EditText nameIn = styledInput();
        nameIn.setHint(I18n.t(this, "Business name", "\u05E9\u05DD \u05D4\u05E2\u05E1\u05E7", "Nombre del negocio", "Nom de l'entreprise", "Firmenname"));
        nameIn.setText(bp.getString("name", ""));
        brandCard.addView(nameIn);

        EditText phoneIn = styledInput();
        phoneIn.setHint(I18n.t(this, "Phone (optional)", "\u05D8\u05DC\u05E4\u05D5\u05DF (\u05D0\u05D5\u05E4\u05E6\u05D9\u05D5\u05E0\u05DC\u05D9)", "Tel\u00E9fono (opcional)", "T\u00E9l\u00E9phone (optionnel)", "Telefon (optional)"));
        phoneIn.setText(bp.getString("phone", ""));
        brandCard.addView(phoneIn);

        EditText webIn = styledInput();
        webIn.setHint(I18n.t(this, "Website (optional)", "\u05D0\u05EA\u05E8 (\u05D0\u05D5\u05E4\u05E6\u05D9\u05D5\u05E0\u05DC\u05D9)", "Sitio web (opcional)", "Site web (optionnel)", "Webseite (optional)"));
        webIn.setText(bp.getString("website", ""));
        brandCard.addView(webIn);

        logoLabel = new TextView(this);
        updateLogoLabel();
        logoLabel.setTextColor(ThemeHelper.text2(this));
        logoLabel.setPadding(0, dp(8), 0, dp(8));
        brandCard.addView(logoLabel);

        Button logoBtn = brandButton(
                I18n.t(this, "Upload Logo", "\u05D4\u05E2\u05DC\u05D4 \u05DC\u05D5\u05D2\u05D5", "Subir Logo", "T\u00E9l\u00E9verser le Logo", "Logo hochladen"),
                false);
        LinearLayout.LayoutParams lblp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        lblp.bottomMargin = dp(10);
        logoBtn.setLayoutParams(lblp);
        logoBtn.setOnClickListener(v -> {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.setType("image/*");
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            try {
                startActivityForResult(Intent.createChooser(intent, "Select logo"), REQ_PICK_LOGO);
            } catch (Exception e) {
                toast(I18n.t(this, "No gallery app found", "\u05DC\u05D0 \u05E0\u05DE\u05E6\u05D0\u05D4 \u05D2\u05DC\u05E8\u05D9\u05D4"));
            }
        });
        brandCard.addView(logoBtn);

        Button saveBrand = brandButton(
                I18n.t(this, "Save Branding", "\u05E9\u05DE\u05D5\u05E8 \u05DE\u05D9\u05EA\u05D5\u05D2", "Guardar Marca", "Enregistrer la Marque", "Branding speichern"),
                true);
        saveBrand.setOnClickListener(v -> {
            String n = nameIn.getText().toString().trim();
            if (n.isEmpty()) {
                toast(I18n.t(this, "Enter a business name", "\u05D4\u05DB\u05E0\u05E1 \u05E9\u05DD \u05E2\u05E1\u05E7", "Ingresa el nombre del negocio", "Entrez un nom d'entreprise", "Firmennamen eingeben"));
                return;
            }
            bp.edit()
                    .putString("name", n)
                    .putString("phone", phoneIn.getText().toString().trim())
                    .putString("website", webIn.getText().toString().trim())
                    .apply();
            toast(I18n.t(this, "Branding saved", "\u05D4\u05DE\u05D9\u05EA\u05D5\u05D2 \u05E0\u05E9\u05DE\u05E8", "Marca guardada", "Marque enregistr\u00E9e", "Branding gespeichert"));
        });
        brandCard.addView(saveBrand);
        root.addView(brandCard);

        setContentView(screen);
    }

    private void updateLogoLabel() {
        SharedPreferences bp = getSharedPreferences("branding", MODE_PRIVATE);
        String lp = bp.getString("logo", "");
        if (logoLabel != null) {
            logoLabel.setText(lp.isEmpty()
                    ? I18n.t(this, "No logo selected", "\u05DC\u05D0 \u05E0\u05D1\u05D7\u05E8 \u05DC\u05D5\u05D2\u05D5", "Sin logo seleccionado", "Aucun logo s\u00E9lectionn\u00E9", "Kein Logo ausgew\u00E4hlt")
                    : I18n.t(this, "Logo: ", "\u05DC\u05D5\u05D2\u05D5: ", "Logo: ", "Logo : ", "Logo: ") + new File(lp).getName());
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_PICK_LOGO && resultCode == RESULT_OK && data != null && data.getData() != null) {
            Uri uri = data.getData();
            try {
                getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {}
            new Thread(() -> {
                try {
                    File dir = new File(getFilesDir(), "branding");
                    dir.mkdirs();
                    File dst = new File(dir, "logo.png");
                    InputStream in = getContentResolver().openInputStream(uri);
                    OutputStream out = new FileOutputStream(dst);
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                    }
                    in.close();
                    out.close();
                    getSharedPreferences("branding", MODE_PRIVATE).edit()
                            .putString("logo", dst.getAbsolutePath())
                            .apply();
                    runOnUiThread(() -> {
                        updateLogoLabel();
                        toast(I18n.t(this, "Logo uploaded", "\u05D4\u05DC\u05D5\u05D2\u05D5 \u05D4\u05D5\u05E2\u05DC\u05D4", "Logo subido", "Logo t\u00E9l\u00E9vers\u00E9", "Logo hochgeladen"));
                    });
                } catch (Exception e) {
                    runOnUiThread(() -> toast(I18n.t(this, "Upload failed", "\u05D4\u05D4\u05E2\u05DC\u05D0\u05D4 \u05E0\u05DB\u05E9\u05DC\u05D4")));
                }
            }).start();
        }
    }

    private LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(18);
        c.setPadding(pad, pad, pad, pad);
        c.setBackground(rounded(ThemeHelper.cardBg(this), 18, ThemeHelper.border(this)));
        c.setElevation(dp(2));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMargins(0, 0, 0, dp(16));
        c.setLayoutParams(lp);
        return c;
    }

    private TextView cardTitle(String t) {
        TextView tv = new TextView(this);
        tv.setText(t);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setTextColor(ThemeHelper.text(this));
        tv.setPadding(0, 0, 0, dp(6));
        return tv;
    }

    private TextView modeButton(String label, boolean active) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setGravity(Gravity.CENTER);
        tv.setPadding(dp(14), dp(12), dp(14), dp(12));
        tv.setTextColor(ThemeHelper.chipText(this, active));
        tv.setBackground(rounded(
                active ? ThemeHelper.brand() : ThemeHelper.chipBg(this),
                12,
                active ? 0 : ThemeHelper.border(this)));
        return tv;
    }

    private EditText styledInput() {
        EditText et = new EditText(this);
        et.setTextColor(ThemeHelper.text(this));
        et.setHintTextColor(ThemeHelper.text2(this));
        et.setBackground(rounded(ThemeHelper.inputBg(this), 12, ThemeHelper.border(this)));
        int pad = dp(12);
        et.setPadding(pad, pad, pad, pad);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMargins(0, 0, 0, dp(10));
        et.setLayoutParams(lp);
        return et;
    }

    private Button brandButton(String t, boolean primary) {
        Button b = new Button(this);
        b.setText(t);
        b.setAllCaps(false);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(primary ? 0xFFFFFFFF : ThemeHelper.text(this));
        b.setBackground(primary
                ? ThemeHelper.gradientPill(ThemeHelper.accentStart(), ThemeHelper.accentEnd(), dp(12))
                : rounded(ThemeHelper.chipBg(this), 12, ThemeHelper.border(this)));
        return b;
    }

    private Drawable rounded(int bg, int r, int border) {
        return ThemeHelper.rounded(bg, dp(r), border != 0 ? dp(1) : 0, border);
    }

    private void toast(String t) {
        Toast.makeText(this, t, Toast.LENGTH_SHORT).show();
    }

    private int dp(int d) {
        return Math.round(d * getResources().getDisplayMetrics().density);
    }
}
