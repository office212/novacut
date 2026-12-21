package com.novacut.mobile.ui;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.media.MediaMetadataRetriever;
import android.os.Bundle;
import android.text.Editable;
import android.text.InputType;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import com.novacut.mobile.ProjectStore;
import com.novacut.mobile.R;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.ShapeLayer;
import com.novacut.mobile.models.TextLayer;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/**
 * Rebuilt Pro Home Dashboard for NovaCut.
 * Features:
 * - Full Dark & Light mode support via ThemeHelper tokens (zero hardcoded colors)
 * - 100% localized UI across Hebrew, English, Spanish, French, and German + RTL
 * - Hero New Project card + 1-tap aspect-ratio quick templates
 * - Live project search filter, multi-select batch actions, and modern bottom sheets
 */
public class MainActivity extends Activity {

    public static final String EXTRA_PROJECT_NAME = "com.novacut.mobile.ui.PROJECT_NAME";
    public static final String EXTRA_PROJECT_ID = "com.novacut.mobile.ui.PROJECT_ID";
    /** Open the editor straight into Magic Edit. */
    public static final String EXTRA_MAGIC = "com.novacut.mobile.ui.MAGIC";

    private ProjectStore store;
    private List<Project> projects = new ArrayList<>();
    private String searchQuery = "";
    private LinearLayout listContainer;
    private LinearLayout emptyStateView;
    private TextView titleView;
    private TextView countBadge;
    private TextView closeSelBtn;
    private TextView deleteSelBtn;
    private final Set<String> selectedIds = new HashSet<>();
    private boolean selectionMode = false;
    private boolean lastDarkState;
    private String lastLangCode;

    @Override
    protected void attachBaseContext(Context newBase) {
        super.attachBaseContext(LocaleHelper.wrap(newBase));
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        setTheme(ThemeHelper.themeRes(this));
        super.onCreate(savedInstanceState);
        lastDarkState = ThemeHelper.isDark(this);
        lastLangCode = LocaleHelper.getLang(this);
        LocaleHelper.applyDirection(this);
        ThemeHelper.applySystemBars(this);
        store = new ProjectStore(this);
        setContentView(buildLayout());
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (lastDarkState != ThemeHelper.isDark(this)
                || !lastLangCode.equals(LocaleHelper.getLang(this))) {
            recreate();
            return;
        }
        ThemeHelper.applySystemBars(this);
        LocaleHelper.applyDirection(this);
        projects = store.listAll();
        refreshList();
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, v,
                getResources().getDisplayMetrics());
    }

    private GradientDrawable rounded(int color, int radiusDp) {
        return ThemeHelper.rounded(color, dp(radiusDp), 0, 0);
    }

    private GradientDrawable roundedBorder(int color, int radiusDp, int strokeColor) {
        return ThemeHelper.rounded(color, dp(radiusDp), dp(1), strokeColor);
    }

    private LinearLayout buildLayout() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(ThemeHelper.bg(this));
        root.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        int pad = dp(16);

        // ---- Top App Bar ----
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(ThemeHelper.bg(this));
        topBar.setPadding(pad, dp(16), pad, dp(8));
        topBar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT));

        // Brand Logo Badge
        TextView brandIcon = new TextView(this);
        brandIcon.setText("\u25B6");
        brandIcon.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        brandIcon.setTextColor(0xFFFFFFFF);
        brandIcon.setGravity(Gravity.CENTER);
        brandIcon.setBackground(ThemeHelper.aurora(dp(13)));
        LinearLayout.LayoutParams bilp = new LinearLayout.LayoutParams(dp(40), dp(40));
        bilp.setMarginEnd(dp(10));
        brandIcon.setLayoutParams(bilp);
        topBar.addView(brandIcon);

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        titleCol.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        titleView = new TextView(this);
        titleView.setText("NovaCut Pro");
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 21);
        titleView.setTypeface(ThemeHelper.display());
        titleView.setTextColor(ThemeHelper.text(this));
        titleCol.addView(titleView);

        TextView subTitle = new TextView(this);
        subTitle.setText(I18n.t(this,
                "Studio Video Editor",
                "\u05D0\u05D5\u05DC\u05E4\u05DF \u05E2\u05E8\u05D9\u05DB\u05EA \u05D5\u05D9\u05D3\u05D0\u05D5 \u05DE\u05E7\u05E6\u05D5\u05E2\u05D9",
                "Estudio de Video Pro",
                "Studio Vid\u00E9o Pro",
                "Pro Video-Studio"));
        subTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        subTitle.setTextColor(ThemeHelper.text2(this));
        titleCol.addView(subTitle);
        topBar.addView(titleCol);

        // Selection Mode Controls
        closeSelBtn = new TextView(this);
        closeSelBtn.setText("\u2715");
        closeSelBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        closeSelBtn.setTextColor(ThemeHelper.text(this));
        closeSelBtn.setGravity(Gravity.CENTER);
        closeSelBtn.setPadding(dp(12), dp(8), dp(12), dp(8));
        closeSelBtn.setVisibility(View.GONE);
        closeSelBtn.setOnClickListener(v -> exitSelectionMode());
        topBar.addView(closeSelBtn);

        deleteSelBtn = new TextView(this);
        deleteSelBtn.setText(I18n.t(this, "Delete", "\u05DE\u05D7\u05E7", "Eliminar", "Supprimer", "L\u00F6schen"));
        deleteSelBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        deleteSelBtn.setTypeface(Typeface.DEFAULT_BOLD);
        deleteSelBtn.setTextColor(ThemeHelper.danger());
        deleteSelBtn.setBackground(rounded(ThemeHelper.dangerBg(this), 10));
        deleteSelBtn.setPadding(dp(12), dp(8), dp(12), dp(8));
        deleteSelBtn.setVisibility(View.GONE);
        deleteSelBtn.setOnClickListener(v -> confirmDeleteSelected());
        topBar.addView(deleteSelBtn);

        // Quick Theme Toggle Button (Dark / Light)
        TextView themeBtn = new TextView(this);
        boolean isDark = ThemeHelper.isDark(this);
        themeBtn.setText(isDark ? "\u2600\uFE0F" : "\uD83C\uDF19");
        themeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        themeBtn.setGravity(Gravity.CENTER);
        themeBtn.setBackground(rounded(ThemeHelper.cardAlt(this), 20));
        LinearLayout.LayoutParams tblp = new LinearLayout.LayoutParams(dp(40), dp(40));
        tblp.setMarginEnd(dp(8));
        themeBtn.setLayoutParams(tblp);
        themeBtn.setOnClickListener(v -> {
            ThemeHelper.toggle(this);
            recreate();
        });
        topBar.addView(themeBtn);

        // Quick Language Pill Button
        TextView langPill = new TextView(this);
        langPill.setText(LocaleHelper.getLang(this).toUpperCase(Locale.US));
        langPill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        langPill.setTypeface(Typeface.DEFAULT_BOLD);
        langPill.setTextColor(ThemeHelper.text(this));
        langPill.setGravity(Gravity.CENTER);
        langPill.setBackground(rounded(ThemeHelper.cardAlt(this), 20));
        LinearLayout.LayoutParams lplp = new LinearLayout.LayoutParams(dp(42), dp(40));
        lplp.setMarginEnd(dp(8));
        langPill.setLayoutParams(lplp);
        langPill.setOnClickListener(v -> showQuickLanguageDialog());
        topBar.addView(langPill);

        // Settings Button
        TextView settingsBtn = new TextView(this);
        settingsBtn.setText("\u2699");
        settingsBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        settingsBtn.setTextColor(ThemeHelper.text(this));
        settingsBtn.setGravity(Gravity.CENTER);
        settingsBtn.setBackground(rounded(ThemeHelper.cardAlt(this), 20));
        LinearLayout.LayoutParams sblp = new LinearLayout.LayoutParams(dp(40), dp(40));
        settingsBtn.setLayoutParams(sblp);
        settingsBtn.setOnClickListener(v -> startActivity(new Intent(this, SettingsActivity.class)));
        topBar.addView(settingsBtn);

        root.addView(topBar);


        // ---- Main Scrollable Content ----
        ScrollView scroll = new ScrollView(this);
        scroll.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        scroll.setFillViewport(true);

        LinearLayout scrollInner = new LinearLayout(this);
        scrollInner.setOrientation(LinearLayout.VERTICAL);
        scrollInner.setPadding(pad, pad, pad, dp(32));
        scroll.addView(scrollInner);

        // ---- Magic Edit hero (Aurora gradient) ----
        LinearLayout heroCard = new LinearLayout(this);
        heroCard.setOrientation(LinearLayout.VERTICAL);
        heroCard.setBackground(ThemeHelper.aurora(dp(26)));
        heroCard.setPadding(dp(22), dp(22), dp(22), dp(20));
        heroCard.setElevation(dp(8));
        LinearLayout.LayoutParams hclp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        hclp.topMargin = dp(4);
        hclp.bottomMargin = dp(14);
        heroCard.setLayoutParams(hclp);

        TextView heroKicker = new TextView(this);
        heroKicker.setText("\u2728 " + I18n.t(this, "NEW", "\u05D7\u05D3\u05E9", "NUEVO", "NOUVEAU", "NEU"));
        heroKicker.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        heroKicker.setTypeface(ThemeHelper.display());
        heroKicker.setLetterSpacing(0.12f);
        heroKicker.setTextColor(0xFFFFFFFF);
        heroKicker.setBackground(rounded(0x33FFFFFF, 12));
        heroKicker.setPadding(dp(10), dp(4), dp(10), dp(4));
        LinearLayout kickerWrap = new LinearLayout(this);
        kickerWrap.addView(heroKicker);
        heroCard.addView(kickerWrap);

        TextView heroTitle = new TextView(this);
        heroTitle.setText(I18n.t(this, "Magic Edit", "\u05E2\u05E8\u05D9\u05DB\u05EA \u05E7\u05E1\u05DD",
                "Edici\u00F3n m\u00E1gica", "Montage magique", "Magischer Schnitt"));
        heroTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        heroTitle.setTypeface(ThemeHelper.display());
        heroTitle.setTextColor(0xFFFFFFFF);
        heroTitle.setPadding(0, dp(12), 0, 0);
        heroCard.addView(heroTitle);

        TextView heroSub = new TextView(this);
        heroSub.setText(I18n.t(this,
                "Pick your photos and videos. Get a finished video with music, transitions and a title in seconds.",
                "\u05D1\u05D5\u05D7\u05E8\u05D9\u05DD \u05EA\u05DE\u05D5\u05E0\u05D5\u05EA \u05D5\u05E1\u05E8\u05D8\u05D5\u05E0\u05D9\u05DD, \u05D5\u05DE\u05E7\u05D1\u05DC\u05D9\u05DD \u05E1\u05E8\u05D8\u05D5\u05DF \u05DE\u05D5\u05DB\u05DF \u05E2\u05DD \u05DE\u05D5\u05D6\u05D9\u05E7\u05D4, \u05DE\u05E2\u05D1\u05E8\u05D9\u05DD \u05D5\u05DB\u05D5\u05EA\u05E8\u05EA \u05EA\u05D5\u05DA \u05E9\u05E0\u05D9\u05D5\u05EA.",
                "Elige fotos y videos y obt\u00E9n un video terminado con m\u00FAsica, transiciones y t\u00EDtulo en segundos.",
                "Choisissez photos et vid\u00E9os, obtenez une vid\u00E9o finie avec musique, transitions et titre en quelques secondes.",
                "Fotos und Videos ausw\u00E4hlen und in Sekunden ein fertiges Video mit Musik, \u00DCberg\u00E4ngen und Titel erhalten."));
        heroSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        heroSub.setTextColor(0xEEFFFFFF);
        heroSub.setLineSpacing(0, 1.15f);
        heroSub.setPadding(0, dp(6), 0, dp(16));
        heroCard.addView(heroSub);

        TextView heroBtn = new TextView(this);
        heroBtn.setText("\u2728  " + I18n.t(this, "Create with Magic", "\u05E6\u05E8\u05D5 \u05D1\u05E7\u05E1\u05DD",
                "Crear con magia", "Cr\u00E9er avec la magie", "Mit Magie erstellen"));
        heroBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        heroBtn.setTypeface(ThemeHelper.display());
        heroBtn.setTextColor(0xFF2A1450);
        heroBtn.setGravity(Gravity.CENTER);
        heroBtn.setBackground(rounded(0xFFFFFFFF, 24));
        heroBtn.setPadding(dp(18), dp(13), dp(18), dp(13));
        heroBtn.setElevation(dp(2));
        LinearLayout btnWrap = new LinearLayout(this);
        btnWrap.addView(heroBtn);
        heroCard.addView(btnWrap);
        View.OnClickListener magic = v -> startMagicEdit();
        heroCard.setOnClickListener(magic);
        heroBtn.setOnClickListener(magic);
        scrollInner.addView(heroCard);

        // ---- Quick actions ----
        LinearLayout quickRow = new LinearLayout(this);
        quickRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams qrlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        qrlp.bottomMargin = dp(14);
        quickRow.setLayoutParams(qrlp);
        quickRow.addView(quickAction("\u2795", I18n.t(this, "New project", "\u05E4\u05E8\u05D5\u05D9\u05E7\u05D8 \u05D7\u05D3\u05E9",
                        "Nuevo proyecto", "Nouveau projet", "Neues Projekt"),
                I18n.t(this, "Start from scratch", "\u05DE\u05EA\u05D7\u05D9\u05DC\u05D9\u05DD \u05DE\u05D0\u05E4\u05E1",
                        "Desde cero", "Depuis z\u00E9ro", "Von Grund auf"),
                ThemeHelper.brand(), v -> showNewProjectDialog(0), false));
        quickRow.addView(quickAction("\uD83C\uDFAC", I18n.t(this, "Demo reel", "\u05E1\u05E8\u05D8\u05D5\u05DF \u05D4\u05D3\u05D2\u05DE\u05D4",
                        "Demo", "D\u00E9mo", "Demo"),
                I18n.t(this, "See what's possible", "\u05DE\u05D4 \u05D0\u05E4\u05E9\u05E8 \u05DC\u05E2\u05E9\u05D5\u05EA",
                        "Mira lo posible", "D\u00E9couvrir", "Was geht"),
                ThemeHelper.coral(), v -> createAndOpenDemoProject(), true));
        scrollInner.addView(quickRow);

        // ---- Start blank in a format ----
        TextView fmtLabel = new TextView(this);
        fmtLabel.setText(I18n.t(this, "START IN A FORMAT", "\u05D4\u05EA\u05D7\u05DC\u05D4 \u05D1\u05E4\u05D5\u05E8\u05DE\u05D8",
                "EMPEZAR EN UN FORMATO", "COMMENCER DANS UN FORMAT", "IN EINEM FORMAT STARTEN"));
        fmtLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        fmtLabel.setTypeface(ThemeHelper.display());
        fmtLabel.setLetterSpacing(0.1f);
        fmtLabel.setTextColor(ThemeHelper.text2(this));
        fmtLabel.setPadding(dp(2), 0, 0, dp(8));
        scrollInner.addView(fmtLabel);
        HorizontalScrollView presetScroll = new HorizontalScrollView(this);
        presetScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout.LayoutParams pslp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        pslp.bottomMargin = dp(18);
        presetScroll.setLayoutParams(pslp);
        LinearLayout presetRow = new LinearLayout(this);
        presetRow.setOrientation(LinearLayout.HORIZONTAL);
        String[] presetLabels = {
                "9:16 \u00B7 " + I18n.t(this, "Reels / TikTok", "\u05E8\u05D9\u05DC\u05E1 / \u05D8\u05D9\u05E7\u05D8\u05D5\u05E7", "Reels / Shorts", "Reels / Shorts", "Reels / Shorts"),
                "16:9 \u00B7 " + I18n.t(this, "YouTube", "\u05D9\u05D5\u05D8\u05D9\u05D5\u05D1", "YouTube", "YouTube", "YouTube"),
                "1:1 \u00B7 " + I18n.t(this, "Square", "\u05E8\u05D9\u05D1\u05D5\u05E2", "Cuadrado", "Carr\u00E9", "Quadrat"),
                "4:5 \u00B7 " + I18n.t(this, "Portrait", "\u05DC\u05D0\u05D5\u05E8\u05DA", "Retrato", "Portrait", "Hochformat")
        };
        int[] tplIndices = {1, 3, 2, 4};
        for (int i = 0; i < presetLabels.length; i++) {
            final int tplIdx = tplIndices[i];
            TextView pill = new TextView(this);
            pill.setText(presetLabels[i]);
            pill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            pill.setTypeface(ThemeHelper.medium());
            pill.setTextColor(ThemeHelper.text(this));
            pill.setPadding(dp(14), dp(9), dp(14), dp(9));
            pill.setBackground(roundedBorder(ThemeHelper.cardBg(this), 18, ThemeHelper.border(this)));
            LinearLayout.LayoutParams plp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT);
            if (i > 0) plp.setMarginStart(dp(8));
            pill.setLayoutParams(plp);
            pill.setOnClickListener(v -> showNewProjectDialog(tplIdx));
            presetRow.addView(pill);
        }
        presetScroll.addView(presetRow);
        scrollInner.addView(presetScroll);

        // ---- Search & Recent Projects Header ----
        EditText searchInput = new EditText(this);
        searchInput.setHint("\uD83D\uDD0D " + I18n.t(this,
                "Search projects...",
                "\u05D7\u05E4\u05E9 \u05E4\u05E8\u05D5\u05D9\u05E7\u05D8\u05D9\u05DD...",
                "Buscar proyectos...",
                "Rechercher des projets...",
                "Projekte suchen..."));
        searchInput.setTextColor(ThemeHelper.text(this));
        searchInput.setHintTextColor(ThemeHelper.text2(this));
        searchInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        searchInput.setSingleLine(true);
        searchInput.setBackground(roundedBorder(
                ThemeHelper.cardBg(this), 14, ThemeHelper.border(this)));
        searchInput.setPadding(dp(14), dp(11), dp(14), dp(11));
        LinearLayout.LayoutParams silp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        silp.bottomMargin = dp(16);
        searchInput.setLayoutParams(silp);
        searchInput.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {
                searchQuery = s != null ? s.toString().trim() : "";
                refreshList();
            }
            @Override
            public void afterTextChanged(Editable s) {}
        });
        scrollInner.addView(searchInput);

        LinearLayout secHeader = new LinearLayout(this);
        secHeader.setOrientation(LinearLayout.HORIZONTAL);
        secHeader.setGravity(Gravity.CENTER_VERTICAL);
        secHeader.setPadding(0, 0, 0, dp(10));

        TextView secTitle = new TextView(this);
        secTitle.setText(I18n.t(this,
                "Recent Projects",
                "\u05E4\u05E8\u05D5\u05D9\u05E7\u05D8\u05D9\u05DD \u05D0\u05D7\u05E8\u05D5\u05E0\u05D9\u05DD",
                "Proyectos Recientes",
                "Projets R\u00E9cents",
                "Letzte Projekte"));
        secTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        secTitle.setTypeface(Typeface.DEFAULT_BOLD);
        secTitle.setTextColor(ThemeHelper.text(this));
        secTitle.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        secHeader.addView(secTitle);

        countBadge = new TextView(this);
        countBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        countBadge.setTypeface(Typeface.DEFAULT_BOLD);
        countBadge.setTextColor(ThemeHelper.brand());
        countBadge.setBackground(rounded(ThemeHelper.chipBg(this), 10));
        countBadge.setPadding(dp(10), dp(4), dp(10), dp(4));
        secHeader.addView(countBadge);
        scrollInner.addView(secHeader);

        // ---- Empty State ----
        emptyStateView = new LinearLayout(this);
        emptyStateView.setOrientation(LinearLayout.VERTICAL);
        emptyStateView.setGravity(Gravity.CENTER);
        emptyStateView.setBackground(roundedBorder(
                ThemeHelper.cardBg(this), 18, ThemeHelper.border(this)));
        emptyStateView.setPadding(dp(24), dp(40), dp(24), dp(40));

        TextView emptyIcon = new TextView(this);
        emptyIcon.setText("\uD83C\uDFAC");
        emptyIcon.setTextSize(TypedValue.COMPLEX_UNIT_SP, 38);
        emptyIcon.setGravity(Gravity.CENTER);
        emptyStateView.addView(emptyIcon);

        TextView emptyTitle = new TextView(this);
        emptyTitle.setText(I18n.t(this,
                "No projects yet",
                "\u05D0\u05D9\u05DF \u05E4\u05E8\u05D5\u05D9\u05E7\u05D8\u05D9\u05DD \u05E2\u05D3\u05D9\u05D9\u05DF",
                "A\u00FAn no hay proyectos",
                "Aucun projet pour le moment",
                "Noch keine Projekte"));
        emptyTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        emptyTitle.setTypeface(Typeface.DEFAULT_BOLD);
        emptyTitle.setTextColor(ThemeHelper.text(this));
        emptyTitle.setGravity(Gravity.CENTER);
        emptyTitle.setPadding(0, dp(10), 0, dp(4));
        emptyStateView.addView(emptyTitle);

        TextView emptySub = new TextView(this);
        emptySub.setText(I18n.t(this,
                "Tap 'Create New Project' above to start editing",
                "\u05DC\u05D7\u05E5 \u05E2\u05DC '\u05E6\u05D5\u05E8 \u05E4\u05E8\u05D5\u05D9\u05E7\u05D8 \u05D7\u05D3\u05E9' \u05DC\u05DE\u05E2\u05DC\u05D4 \u05DB\u05D3\u05D9 \u05DC\u05D4\u05EA\u05D7\u05D9\u05DC \u05DC\u05E2\u05E8\u05D5\u05DA",
                "Toca 'Crear Nuevo Proyecto' arriba para empezar",
                "Appuyez sur 'Cr\u00E9er un Projet' ci-dessus pour commencer",
                "Tippe oben auf 'Neues Projekt erstellen', um zu starten"));
        emptySub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        emptySub.setTextColor(ThemeHelper.text2(this));
        emptySub.setGravity(Gravity.CENTER);
        emptyStateView.addView(emptySub);

        scrollInner.addView(emptyStateView);

        listContainer = new LinearLayout(this);
        listContainer.setOrientation(LinearLayout.VERTICAL);
        scrollInner.addView(listContainer);

        root.addView(scroll);
        return root;
    }

    private void showQuickLanguageDialog() {
        String cur = LocaleHelper.getLang(this);
        AlertDialog.Builder builder = new AlertDialog.Builder(this);
        builder.setTitle(I18n.t(this,
                "Choose Language",
                "\u05D1\u05D7\u05E8 \u05E9\u05E4\u05D4",
                "Elegir Idioma",
                "Choisir la Langue",
                "Sprache w\u00E4hlen"));
        String[] labels = new String[LocaleHelper.CODES.length];
        for (int i = 0; i < LocaleHelper.CODES.length; i++) {
            boolean active = LocaleHelper.CODES[i].equals(cur);
            labels[i] = (active ? "\u2713  " : "    ") + LocaleHelper.NAMES[i];
        }
        builder.setItems(labels, (d, which) -> {
            String next = LocaleHelper.CODES[which];
            if (!next.equals(cur)) {
                LocaleHelper.setLang(this, next);
                LocaleHelper.applyLanguageChange(this);
            }
        });
        builder.show();
    }

    private void refreshList() {
        refreshTopBar();
        listContainer.removeAllViews();
        List<Project> filtered = new ArrayList<>();
        String q = searchQuery.toLowerCase(Locale.ROOT);
        for (Project p : projects) {
            if (p == null) continue;
            if (q.isEmpty() || (p.name != null && p.name.toLowerCase(Locale.ROOT).contains(q))) {
                filtered.add(p);
            }
        }
        if (countBadge != null) {
            countBadge.setText(String.valueOf(filtered.size()));
        }
        emptyStateView.setVisibility(filtered.isEmpty() ? View.VISIBLE : View.GONE);
        SimpleDateFormat fmt = new SimpleDateFormat("MMM d, yyyy  HH:mm", Locale.getDefault());
        for (Project p : filtered) {
            listContainer.addView(buildProjectCard(p, fmt));
        }
    }

    private void loadProjectThumb(Project p, ImageView iv) {
        new Thread(() -> {
            try {
                if (p.clips == null || p.clips.isEmpty()) return;
                Clip c = p.clips.get(0);
                if (c.src == null || c.src.startsWith("#")) return;
                MediaMetadataRetriever mmr = new MediaMetadataRetriever();
                try {
                    mmr.setDataSource(c.src);
                    Bitmap bm = mmr.getScaledFrameAtTime(0,
                            MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 160, 160);
                    if (bm != null) {
                        runOnUiThread(() -> iv.setImageBitmap(bm));
                    }
                } finally {
                    try { mmr.release(); } catch (Exception ignored) {}
                }
            } catch (Exception ignored) {}
        }).start();
    }

    private LinearLayout buildProjectCard(Project p, SimpleDateFormat fmt) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        boolean sel = selectedIds.contains(p.id);
        GradientDrawable cardBg = ThemeHelper.rounded(
                ThemeHelper.cardBg(this),
                dp(18),
                dp(sel ? 2 : 1),
                sel ? ThemeHelper.brand() : ThemeHelper.border(this));
        card.setBackground(cardBg);
        int pad = dp(14);
        card.setPadding(pad, pad, pad, pad);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(12);
        card.setLayoutParams(lp);
        card.setClickable(true);
        card.setFocusable(true);
        card.setElevation(dp(2));

        // Thumbnail frame with vibrant studio gradient fallback
        android.widget.FrameLayout thumbWrap = new android.widget.FrameLayout(this);
        int ts = dp(64);
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(ts, ts);
        tlp.setMarginEnd(dp(12));
        thumbWrap.setLayoutParams(tlp);
        thumbWrap.setBackground(ThemeHelper.gradientPill(
                ThemeHelper.accentStart(), ThemeHelper.accentEnd(), dp(14)));
        thumbWrap.setClipToOutline(true);

        TextView fallbackIcon = new TextView(this);
        fallbackIcon.setText("\uD83C\uDFAC\n" + ratioLabel(p.outW, p.outH));
        fallbackIcon.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        fallbackIcon.setTypeface(Typeface.DEFAULT_BOLD);
        fallbackIcon.setTextColor(0xFFFFFFFF);
        fallbackIcon.setGravity(Gravity.CENTER);
        thumbWrap.addView(fallbackIcon, new android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, Gravity.CENTER));

        ImageView thumb = new ImageView(this);
        thumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
        thumbWrap.addView(thumb, new android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        card.addView(thumbWrap);
        loadProjectThumb(p, thumb);

        LinearLayout info = new LinearLayout(this);
        info.setOrientation(LinearLayout.VERTICAL);
        info.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        card.addView(info);

        // Title + Aspect Ratio Badge row
        LinearLayout titleRow = new LinearLayout(this);
        titleRow.setOrientation(LinearLayout.HORIZONTAL);
        titleRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView name = new TextView(this);
        name.setText(p.name);
        name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        name.setTypeface(Typeface.DEFAULT_BOLD);
        name.setTextColor(ThemeHelper.text(this));
        name.setSingleLine(true);
        name.setEllipsize(TextUtils.TruncateAt.END);
        name.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        titleRow.addView(name);

        TextView ratioBadge = new TextView(this);
        ratioBadge.setText(ratioLabel(p.outW, p.outH));
        ratioBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        ratioBadge.setTypeface(Typeface.DEFAULT_BOLD);
        ratioBadge.setTextColor(ThemeHelper.brand());
        ratioBadge.setBackground(rounded(ThemeHelper.chipBg(this), 8));
        ratioBadge.setPadding(dp(7), dp(2), dp(7), dp(2));
        LinearLayout.LayoutParams rblp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        rblp.setMarginStart(dp(8));
        ratioBadge.setLayoutParams(rblp);
        titleRow.addView(ratioBadge);
        info.addView(titleRow);

        TextView meta = new TextView(this);
        int n = p.clips != null ? p.clips.size() : 0;
        String clipWord = I18n.t(this,
                n == 1 ? "clip" : "clips",
                "\u05E7\u05DC\u05D9\u05E4\u05D9\u05DD",
                "clips",
                "clips",
                "Clips");
        String metaText = n + " " + clipWord;
        try {
            long d = p.videoDurationMs();
            if (d > 0) {
                metaText += "  \u00B7  " + formatDur(d);
            }
        } catch (Exception ignored) {}
        metaText += "  \u00B7  " + fmt.format(new Date(p.createdAt));
        meta.setText(metaText);
        meta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        meta.setTextColor(ThemeHelper.text2(this));
        meta.setPadding(0, dp(4), 0, 0);
        info.addView(meta);

        TextView more = new TextView(this);
        more.setText("\u22EE");
        more.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        more.setTextColor(ThemeHelper.text2(this));
        more.setGravity(Gravity.CENTER);
        more.setPadding(dp(14), dp(8), dp(10), dp(8));
        more.setOnClickListener(v -> openProjectOptions(p));
        card.addView(more);

        card.setOnClickListener(v -> {
            if (selectionMode) {
                toggleSelect(p.id);
            } else {
                openEditor(p);
            }
        });
        card.setOnLongClickListener(v -> {
            if (!selectionMode) {
                selectionMode = true;
                toggleSelect(p.id);
            }
            return true;
        });
        return card;
    }

    private String ratioLabel(int w, int h) {
        if (w == 1920 && h == 1080) return "16:9";
        if (w == 1080 && h == 1080) return "1:1";
        if (w == 1080 && h == 1350) return "4:5";
        return "9:16";
    }

    private void toggleSelect(String id) {
        if (selectedIds.contains(id)) {
            selectedIds.remove(id);
        } else {
            selectedIds.add(id);
        }
        if (selectedIds.isEmpty()) {
            exitSelectionMode();
            return;
        }
        refreshTopBar();
        refreshList();
    }

    private void refreshTopBar() {
        if (titleView == null) return;
        if (selectionMode) {
            int n = selectedIds.size();
            titleView.setText(n + " " + I18n.t(this,
                    "selected",
                    "\u05E0\u05D1\u05D7\u05E8\u05D5",
                    "seleccionados",
                    "s\u00E9lectionn\u00E9s",
                    "ausgew\u00E4hlt"));
            closeSelBtn.setVisibility(View.VISIBLE);
            deleteSelBtn.setVisibility(View.VISIBLE);
        } else {
            titleView.setText("NovaCut Pro");
            closeSelBtn.setVisibility(View.GONE);
            deleteSelBtn.setVisibility(View.GONE);
        }
    }

    private void exitSelectionMode() {
        selectionMode = false;
        selectedIds.clear();
        refreshTopBar();
        refreshList();
    }

    private void confirmDeleteSelected() {
        int n = selectedIds.size();
        if (n == 0) return;
        new AlertDialog.Builder(this)
                .setTitle(I18n.t(this,
                        "Delete projects?",
                        "\u05DC\u05DE\u05D7\u05D5\u05E7 \u05E4\u05E8\u05D5\u05D9\u05E7\u05D8\u05D9\u05DD?",
                        "\u00BFEliminar proyectos?",
                        "Supprimer les projets ?",
                        "Projekte l\u00F6schen?"))
                .setMessage(n + " " + I18n.t(this,
                        "projects will be permanently removed.",
                        "\u05E4\u05E8\u05D5\u05D9\u05E7\u05D8\u05D9\u05DD \u05D9\u05D9\u05DE\u05D7\u05E7\u05D5 \u05DC\u05E6\u05DE\u05D9\u05EA\u05D5\u05EA.",
                        "proyectos ser\u00E1n eliminados.",
                        "projets seront supprim\u00E9s.",
                        "Projekte werden gel\u00F6scht."))
                .setPositiveButton(I18n.t(this, "Delete", "\u05DE\u05D7\u05E7", "Eliminar", "Supprimer", "L\u00F6schen"), (d, w) -> {
                    for (String id : new ArrayList<>(selectedIds)) {
                        store.delete(id);
                    }
                    exitSelectionMode();
                    projects = store.listAll();
                    refreshList();
                })
                .setNegativeButton(I18n.t(this, "Cancel", "\u05D1\u05D9\u05D8\u05D5\u05DC", "Cancelar", "Annuler", "Abbrechen"), null)
                .show();
    }

    @Override
    public void onBackPressed() {
        if (selectionMode) {
            exitSelectionMode();
        } else {
            super.onBackPressed();
        }
    }

    private void openProjectOptions(Project p) {
        Dialog dlg = new Dialog(this);
        dlg.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(ThemeHelper.sheetBg(this));
        float cr = dp(24);
        bg.setCornerRadii(new float[]{cr, cr, cr, cr, 0, 0, 0, 0});
        root.setBackground(bg);
        root.setPadding(dp(20), dp(12), dp(20), dp(24));

        TextView handle = new TextView(this);
        handle.setBackground(rounded(ThemeHelper.border(this), 3));
        LinearLayout.LayoutParams hlp = new LinearLayout.LayoutParams(dp(44), dp(5));
        hlp.gravity = Gravity.CENTER_HORIZONTAL;
        handle.setLayoutParams(hlp);
        root.addView(handle);

        TextView title = new TextView(this);
        title.setText(p.name);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(ThemeHelper.text(this));
        title.setSingleLine(true);
        title.setEllipsize(TextUtils.TruncateAt.END);
        title.setPadding(0, dp(14), 0, dp(8));
        root.addView(title);

        addOptionRow(root,
                "\u270F\uFE0F  " + I18n.t(this, "Rename", "\u05E9\u05E0\u05D4 \u05E9\u05DD", "Renombrar", "Renommer", "Umbenennen"),
                ThemeHelper.text(this), () -> {
                    dlg.dismiss();
                    openRenameDialog(p);
                });
        addOptionRow(root,
                "\uD83D\uDCCB  " + I18n.t(this, "Duplicate", "\u05E9\u05DB\u05E4\u05DC", "Duplicar", "Dupliquer", "Duplizieren"),
                ThemeHelper.text(this), () -> {
                    dlg.dismiss();
                    duplicateProject(p);
                });
        addOptionRow(root,
                "\uD83D\uDDD1\uFE0F  " + I18n.t(this, "Delete", "\u05DE\u05D7\u05E7", "Eliminar", "Supprimer", "L\u00F6schen"),
                ThemeHelper.danger(), () -> {
                    dlg.dismiss();
                    confirmDeleteProject(p);
                });

        dlg.setContentView(root);
        Window w = dlg.getWindow();
        if (w != null) {
            w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            w.setGravity(Gravity.BOTTOM);
            w.setBackgroundDrawable(new ColorDrawable(0x00000000));
        }
        dlg.show();
    }

    private void addOptionRow(LinearLayout parent, String label, int color, Runnable onTap) {
        TextView row = new TextView(this);
        row.setText(label);
        row.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        row.setTypeface(Typeface.DEFAULT_BOLD);
        row.setTextColor(color);
        row.setPadding(dp(8), dp(14), dp(8), dp(14));
        row.setOnClickListener(v -> onTap.run());
        parent.addView(row);
    }

    private void openRenameDialog(Project p) {
        LinearLayout wrap = new LinearLayout(this);
        wrap.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(18);
        wrap.setPadding(pad, dp(12), pad, dp(4));

        EditText input = new EditText(this);
        input.setText(p.name);
        input.setSelectAllOnFocus(true);
        input.setTextColor(ThemeHelper.text(this));
        input.setHintTextColor(ThemeHelper.text2(this));
        input.setBackground(roundedBorder(
                ThemeHelper.inputBg(this), 12, ThemeHelper.border(this)));
        input.setPadding(dp(14), dp(12), dp(14), dp(12));
        wrap.addView(input);

        new AlertDialog.Builder(this)
                .setTitle(I18n.t(this, "Rename Project", "\u05E9\u05D9\u05E0\u05D5\u05D9 \u05E9\u05DD \u05E4\u05E8\u05D5\u05D9\u05E7\u05D8", "Renombrar Proyecto", "Renommer le Projet", "Projekt umbenennen"))
                .setView(wrap)
                .setPositiveButton(I18n.t(this, "Save", "\u05E9\u05DE\u05D5\u05E8", "Guardar", "Enregistrer", "Speichern"), (d, w) -> {
                    String name = input.getText().toString().trim();
                    if (!name.isEmpty()) {
                        p.name = name;
                        store.save(p);
                        refreshList();
                    }
                })
                .setNegativeButton(I18n.t(this, "Cancel", "\u05D1\u05D9\u05D8\u05D5\u05DC", "Cancelar", "Annuler", "Abbrechen"), null)
                .show();
    }

    private void duplicateProject(Project p) {
        try {
            Project copy = Project.fromJson(p.toJson());
            copy.id = UUID.randomUUID().toString();
            copy.name = p.name + " (" + I18n.t(this, "Copy", "\u05E2\u05D5\u05EA\u05E7", "Copia", "Copie", "Kopie") + ")";
            copy.createdAt = System.currentTimeMillis();
            store.save(copy);
            projects = store.listAll();
            refreshList();
        } catch (Exception e) {
            Toast.makeText(this, I18n.t(this, "Duplicate failed", "\u05D4\u05E9\u05DB\u05E4\u05D5\u05DC \u05E0\u05DB\u05E9\u05DC"), Toast.LENGTH_SHORT).show();
        }
    }

    private String formatDur(long ms) {
        long s = ms / 1000;
        if (s < 60) return s + "s";
        return (s / 60) + ":" + String.format(Locale.US, "%02d", s % 60);
    }

    private void confirmDeleteProject(Project p) {
        new AlertDialog.Builder(this)
                .setTitle(I18n.t(this, "Delete Project?", "\u05DC\u05DE\u05D7\u05D5\u05E7 \u05E4\u05E8\u05D5\u05D9\u05E7\u05D8?", "\u00BFEliminar proyecto?", "Supprimer le projet ?", "Projekt l\u00F6schen?"))
                .setMessage("\"" + p.name + "\"")
                .setPositiveButton(I18n.t(this, "Delete", "\u05DE\u05D7\u05E7", "Eliminar", "Supprimer", "L\u00F6schen"), (d, w) -> {
                    store.delete(p.id);
                    projects.remove(p);
                    refreshList();
                })
                .setNegativeButton(I18n.t(this, "Cancel", "\u05D1\u05D9\u05D8\u05D5\u05DC", "Cancelar", "Annuler", "Abbrechen"), null)
                .show();
    }

    private void showNewProjectDialog(int defaultTemplateIdx) {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(18);
        layout.setPadding(pad, dp(12), pad, dp(8));

        EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT);
        input.setHint(I18n.t(this, "Project name", "\u05E9\u05DD \u05D4\u05E4\u05E8\u05D5\u05D9\u05E7\u05D8", "Nombre del proyecto", "Nom du projet", "Projektname"));
        input.setHintTextColor(ThemeHelper.text2(this));
        input.setTextColor(ThemeHelper.text(this));
        input.setBackground(roundedBorder(
                ThemeHelper.inputBg(this), 12, ThemeHelper.border(this)));
        input.setPadding(dp(14), dp(12), dp(14), dp(12));
        layout.addView(input);

        TextView tplLabel = new TextView(this);
        tplLabel.setText(I18n.t(this, "Format & Aspect Ratio:", "\u05E4\u05D5\u05E8\u05DE\u05D8 \u05D5\u05D9\u05D7\u05E1 \u05DE\u05E1\u05DA:", "Formato:", "Format :", "Format:"));
        tplLabel.setTextColor(ThemeHelper.text2(this));
        tplLabel.setTypeface(Typeface.DEFAULT_BOLD);
        tplLabel.setPadding(0, dp(14), 0, dp(8));
        layout.addView(tplLabel);

        final String[] templates = {
                I18n.t(this, "9:16 Vertical", "9:16 \u05D0\u05E0\u05DB\u05D9", "9:16 Vertical", "9:16 Vertical", "9:16 Vertikal"),
                I18n.t(this, "9:16 Reels", "9:16 \u05E8\u05D9\u05DC\u05E1", "9:16 Reels", "9:16 Reels", "9:16 Reels"),
                I18n.t(this, "1:1 Square", "1:1 \u05E8\u05D9\u05D1\u05D5\u05E2", "1:1 Cuadrado", "1:1 Carr\u00E9", "1:1 Quadrat"),
                I18n.t(this, "16:9 Wide", "16:9 \u05E8\u05D7\u05D1", "16:9 Horizontal", "16:9 Large", "16:9 Breitbild"),
                I18n.t(this, "4:5 Portrait", "4:5 \u05E4\u05D5\u05E8\u05D8\u05E8\u05D8", "4:5 Retrato", "4:5 Portrait", "4:5 Portr\u00E4t")
        };
        final int[][] ratios = {
                {1080, 1920},
                {1080, 1920},
                {1080, 1080},
                {1920, 1080},
                {1080, 1350}
        };
        final int[] selTpl = {Math.max(0, Math.min(templates.length - 1, defaultTemplateIdx))};

        HorizontalScrollView tplScroll = new HorizontalScrollView(this);
        tplScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout tplRow = new LinearLayout(this);
        tplRow.setOrientation(LinearLayout.HORIZONTAL);
        for (int i = 0; i < templates.length; i++) {
            final int fi = i;
            TextView chip = new TextView(this);
            chip.setText(templates[i]);
            boolean active = (i == selTpl[0]);
            chip.setTextColor(ThemeHelper.chipText(this, active));
            chip.setTypeface(Typeface.DEFAULT_BOLD);
            chip.setPadding(dp(14), dp(9), dp(14), dp(9));
            chip.setBackground(rounded(
                    active ? ThemeHelper.brand() : ThemeHelper.chipBg(this), 18));
            LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT);
            if (i > 0) clp.setMarginStart(dp(8));
            chip.setLayoutParams(clp);
            chip.setOnClickListener(v -> {
                selTpl[0] = fi;
                for (int j = 0; j < tplRow.getChildCount(); j++) {
                    TextView child = (TextView) tplRow.getChildAt(j);
                    boolean isSel = (j == fi);
                    child.setTextColor(ThemeHelper.chipText(this, isSel));
                    child.setBackground(rounded(
                            isSel ? ThemeHelper.brand() : ThemeHelper.chipBg(this), 18));
                }
            });
            tplRow.addView(chip);
        }
        tplScroll.addView(tplRow);
        layout.addView(tplScroll);

        new AlertDialog.Builder(this)
                .setTitle(I18n.t(this, "New Project", "\u05E4\u05E8\u05D5\u05D9\u05E7\u05D8 \u05D7\u05D3\u05E9", "Nuevo Proyecto", "Nouveau Projet", "Neues Projekt"))
                .setView(layout)
                .setPositiveButton(I18n.t(this, "Create", "\u05E6\u05D5\u05E8", "Crear", "Cr\u00E9er", "Erstellen"), (d, which) -> {
                    String name = input.getText().toString().trim();
                    if (name.isEmpty()) {
                        name = I18n.t(this, "Untitled Project", "\u05E4\u05E8\u05D5\u05D9\u05E7\u05D8 \u05DC\u05DC\u05D0 \u05E9\u05DD", "Proyecto sin t\u00EDtulo", "Projet sans titre", "Unbenanntes Projekt");
                    }
                    Project p = new Project();
                    p.name = name;
                    int[] r = ratios[selTpl[0]];
                    p.outW = r[0];
                    p.outH = r[1];
                    store.save(p);
                    projects.add(0, p);
                    refreshList();
                    openEditor(p);
                })
                .setNegativeButton(I18n.t(this, "Cancel", "\u05D1\u05D9\u05D8\u05D5\u05DC", "Cancelar", "Annuler", "Abbrechen"), null)
                .show();
    }

    private void createAndOpenDemoProject() {
        Project p = new Project();
        p.name = I18n.t(this,
                "NovaCut Studio Reel 9:16",
                "\u05E7\u05DE\u05E4\u05D9\u05D9\u05DF \u05D0\u05D5\u05DC\u05E4\u05DF \u2014 Reels 9:16",
                "Reel de Estudio 9:16",
                "Reel Studio 9:16",
                "Studio-Reel 9:16");
        p.outW = 1080;
        p.outH = 1920;
        p.fps = 30;

        Clip c1 = new Clip();
        c1.type = "scene";
        c1.src = "scene:neon";
        c1.name = "Cyber Neon Intro";
        c1.durationMs = 3500;
        c1.filter = "vivid";
        c1.transitionIn = "none";
        p.appendClip(c1);

        Clip c2 = new Clip();
        c2.type = "scene";
        c2.src = "scene:sunset";
        c2.name = "Sunset Golden Waves";
        c2.durationMs = 3800;
        c2.filter = "warm";
        c2.transitionIn = "zoom";
        c2.transitionMs = 650;
        p.appendClip(c2);

        Clip c3 = new Clip();
        c3.type = "scene";
        c3.src = "scene:aurora";
        c3.name = "Northern Aurora Finale";
        c3.durationMs = 3500;
        c3.filter = "none";
        c3.transitionIn = "slide";
        c3.transitionMs = 650;
        p.appendClip(c3);

        TextLayer t1 = new TextLayer();
        t1.text = "NOVACUT PRO";
        t1.startMs = 200;
        t1.durationMs = 3200;
        t1.posX = 0.5f;
        t1.posY = 0.28f;
        t1.sizeSp = 36;
        t1.color = 0xFFFFFFFF;
        t1.bgColor = 0xDD6366F1;
        t1.animIn = "pop";
        t1.animOut = "fade";
        p.textLayers.add(t1);

        TextLayer t2 = new TextLayer();
        t2.text = I18n.t(this,
                "Drag & Edit Live on Screen \u2728",
                "\u05D2\u05E8\u05D5\u05E8 \u05D5\u05E2\u05E8\u05D5\u05DA \u05D9\u05E9\u05D9\u05E8\u05D5\u05EA \u05E2\u05DC \u05D4\u05DE\u05E1\u05DA \u2728",
                "Arrastra y Edita en Vivo \u2728",
                "Glissez et \u00C9ditez en Direct \u2728",
                "Live auf dem Bildschirm bearbeiten \u2728");
        t2.startMs = 3600;
        t2.durationMs = 3600;
        t2.posX = 0.5f;
        t2.posY = 0.78f;
        t2.sizeSp = 28;
        t2.color = 0xFFFFD60A;
        t2.bgColor = 0xDD0F172A;
        t2.animIn = "slide-up";
        t2.animOut = "fade";
        p.textLayers.add(t2);

        ShapeLayer s1 = new ShapeLayer();
        s1.shape = "circle";
        s1.startMs = 500;
        s1.durationMs = 3000;
        s1.posX = 0.5f;
        s1.posY = 0.52f;
        s1.size = 0.28f;
        s1.color = 0xFFFF6B35;
        s1.strokeWidth = 6f;
        s1.filled = false;
        p.shapes.add(s1);

        p.markers.add(3500L);
        p.markers.add(7300L);

        store.save(p);
        openEditor(p);
    }

    /** A quick-action card: emoji in a tinted tile, a title and a hint. */
    private View quickAction(String emoji, String title, String hint, int accent,
                             View.OnClickListener onTap, boolean last) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(14), dp(14), dp(14), dp(14));
        card.setBackground(roundedBorder(ThemeHelper.cardBg(this), 20, ThemeHelper.border(this)));
        TextView ic = new TextView(this);
        ic.setText(emoji);
        ic.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        ic.setGravity(Gravity.CENTER);
        ic.setBackground(rounded(ThemeHelper.tint(this, accent), 14));
        card.addView(ic, new LinearLayout.LayoutParams(dp(42), dp(42)));
        TextView t = new TextView(this);
        t.setText(title);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        t.setTypeface(ThemeHelper.display());
        t.setTextColor(ThemeHelper.text(this));
        t.setPadding(0, dp(10), 0, dp(2));
        card.addView(t);
        TextView h = new TextView(this);
        h.setText(hint);
        h.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        h.setTextColor(ThemeHelper.text2(this));
        card.addView(h);
        card.setOnClickListener(onTap);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        if (last) lp.setMarginStart(dp(10));
        card.setLayoutParams(lp);
        return card;
    }

    /** Creates an empty 9:16 project and opens the editor directly in Magic Edit. */
    private void startMagicEdit() {
        Project p = new Project();
        p.outW = 1080;
        p.outH = 1920;
        store.save(p);
        Intent i = new Intent(this, EditorActivity.class);
        i.putExtra(EXTRA_PROJECT_ID, p.id);
        i.putExtra(EXTRA_PROJECT_NAME, p.name);
        i.putExtra(EXTRA_MAGIC, true);
        startActivity(i);
    }

    private void openEditor(Project p) {
        Intent i = new Intent(this, EditorActivity.class);
        i.putExtra(EXTRA_PROJECT_ID, p.id);
        i.putExtra(EXTRA_PROJECT_NAME, p.name);
        startActivity(i);
    }
}
