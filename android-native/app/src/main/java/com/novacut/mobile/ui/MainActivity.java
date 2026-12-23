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
    /** Magic Edit style to preselect. */
    public static final String EXTRA_MAGIC_STYLE = "com.novacut.mobile.ui.MAGIC_STYLE";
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
        ThemeHelper.setPaddingStartEnd(topBar, pad, dp(10), dp(8), dp(6));
        topBar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        titleCol.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        titleView = new TextView(this);
        titleView.setText("NovaCut");
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26);
        titleView.setTypeface(ThemeHelper.display());
        titleView.setTextColor(ThemeHelper.text(this));
        // Latin names must still start on the right in Hebrew.
        titleView.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
        titleCol.addView(titleView);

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
        deleteSelBtn.setTypeface(ThemeHelper.medium());
        deleteSelBtn.setTextColor(ThemeHelper.danger());
        deleteSelBtn.setBackground(rounded(ThemeHelper.dangerBg(this), 10));
        deleteSelBtn.setPadding(dp(12), dp(8), dp(12), dp(8));
        deleteSelBtn.setVisibility(View.GONE);
        deleteSelBtn.setOnClickListener(v -> confirmDeleteSelected());
        topBar.addView(deleteSelBtn);

        topBar.addView(Ui.plainIcon(this, R.drawable.ic_settings,
                I18n.t(this, "Settings", "\u05D4\u05D2\u05D3\u05E8\u05D5\u05EA", "Ajustes", "Param\u00E8tres", "Einstellungen"),
                v -> startActivity(new Intent(this, SettingsActivity.class))), new LinearLayout.LayoutParams(dp(44), dp(44)));

        root.addView(topBar);


        // ---- Main Scrollable Content ----
        ScrollView scroll = new ScrollView(this);
        scroll.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        scroll.setFillViewport(true);

        LinearLayout scrollInner = new LinearLayout(this);
        scrollInner.setOrientation(LinearLayout.VERTICAL);
        scrollInner.setClipToPadding(false);
        scrollInner.setPadding(pad, pad, pad, dp(32));
        scroll.addView(scrollInner);

        // ---- New project ----
        LinearLayout create = new LinearLayout(this);
        create.setGravity(Gravity.CENTER);
        create.setBackground(Ui.ripple(this, ThemeHelper.brand(), 16));
        ImageView plus = new ImageView(this);
        plus.setImageDrawable(Ui.icon(this, R.drawable.ic_plus, ThemeHelper.onAccent(), 26));
        create.addView(plus, new LinearLayout.LayoutParams(dp(30), dp(30)));
        TextView createText = new TextView(this);
        createText.setText(I18n.t(this, "New project", "\u05E4\u05E8\u05D5\u05D9\u05E7\u05D8 \u05D7\u05D3\u05E9", "Nuevo proyecto", "Nouveau projet", "Neues Projekt"));
        createText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        createText.setTypeface(ThemeHelper.display());
        createText.setTextColor(ThemeHelper.onAccent());
        createText.setPadding(dp(8), 0, dp(6), 0);
        create.addView(createText);
        create.setOnClickListener(v -> createProject(1080, 1920));
        scrollInner.addView(create, new LinearLayout.LayoutParams(-1, dp(92)));

        // ---- Magic Edit styles ----
        TextView magicTitle = sectionTitle(I18n.t(this, "Magic Edit", "\u05E2\u05E8\u05D9\u05DB\u05EA \u05E7\u05E1\u05DD", "Edici\u00F3n m\u00E1gica", "Montage magique", "Magischer Schnitt"));
        magicTitle.setPadding(0, dp(26), 0, 0);
        scrollInner.addView(magicTitle);
        TextView magicSub = new TextView(this);
        magicSub.setText(I18n.t(this, "Your clips, edited for you. Pick a style:",
                "\u05D4\u05E7\u05DC\u05D9\u05E4\u05D9\u05DD \u05E9\u05DC\u05DA, \u05E2\u05E8\u05D5\u05DB\u05D9\u05DD \u05D1\u05E9\u05D1\u05D9\u05DC\u05DA. \u05D1\u05D5\u05D7\u05E8\u05D9\u05DD \u05E1\u05D2\u05E0\u05D5\u05DF:",
                "Tus clips, editados por ti. Elige un estilo:", "Vos clips, mont\u00E9s pour vous. Choisissez un style :",
                "Deine Clips, f\u00FCr dich geschnitten. W\u00E4hle einen Stil:"));
        magicSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        magicSub.setTextColor(ThemeHelper.text2(this));
        magicSub.setPadding(0, dp(3), 0, dp(12));
        scrollInner.addView(magicSub);
        HorizontalScrollView styles = new HorizontalScrollView(this);
        styles.setHorizontalScrollBarEnabled(false);
        styles.setClipToPadding(false);
        styles.setPadding(pad, 0, pad, 0);
        LinearLayout styleRow = new LinearLayout(this);
        for (int i = 0; i < MagicEdit.STYLES.length; i++) {
            final MagicEdit.Style st = MagicEdit.STYLES[i];
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(136), dp(184));
            if (i > 0) lp.setMarginStart(dp(10));
            styleRow.addView(Ui.styleCard(this, st, false, true, () -> startMagicEdit(st.id)), lp);
        }
        styles.addView(styleRow);
        LinearLayout.LayoutParams stlp = new LinearLayout.LayoutParams(-1, -2);
        stlp.setMargins(-pad, 0, -pad, dp(26)); // the row runs to the screen edges
        scrollInner.addView(styles, stlp);

        // ---- Search & Recent Projects Header ----
        EditText searchInput = new EditText(this);
        Ui.leadingIcon(searchInput, R.drawable.ic_search, ThemeHelper.text2(this), 20);
        searchInput.setHint(I18n.t(this,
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
        searchInput.setVisibility(projects.size() > 3 ? View.VISIBLE : View.GONE);
        searchView = searchInput;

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
        secTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 19);
        secTitle.setTypeface(ThemeHelper.display());
        secTitle.setTextColor(ThemeHelper.text(this));
        secTitle.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        secHeader.addView(secTitle);

        TextView demo = new TextView(this);
        demo.setText(I18n.t(this, "Demo reel", "\u05E1\u05E8\u05D8\u05D5\u05DF \u05D4\u05D3\u05D2\u05DE\u05D4", "Demo", "D\u00E9mo", "Demo"));
        demo.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        demo.setTypeface(ThemeHelper.medium());
        demo.setTextColor(ThemeHelper.brand());
        demo.setPadding(dp(12), dp(8), 0, dp(8));
        demo.setOnClickListener(v -> createAndOpenDemoProject());
        secHeader.addView(demo);
        scrollInner.addView(secHeader);
        scrollInner.addView(searchInput);

        // ---- Empty State ----
        emptyStateView = new LinearLayout(this);
        emptyStateView.setOrientation(LinearLayout.VERTICAL);
        emptyStateView.setGravity(Gravity.CENTER);
        emptyStateView.setBackground(rounded(ThemeHelper.cardBg(this), 14));
        emptyStateView.setPadding(dp(24), dp(30), dp(24), dp(30));

        TextView emptyIcon = new TextView(this);
        Ui.setIcon(emptyIcon, R.drawable.ic_film, ThemeHelper.textMuted(this), 34);
        emptyStateView.addView(emptyIcon, new LinearLayout.LayoutParams(dp(64), dp(64)));

        TextView emptyTitle = new TextView(this);
        emptyTitle.setText(I18n.t(this,
                "No projects yet",
                "\u05D0\u05D9\u05DF \u05E4\u05E8\u05D5\u05D9\u05E7\u05D8\u05D9\u05DD \u05E2\u05D3\u05D9\u05D9\u05DF",
                "A\u00FAn no hay proyectos",
                "Aucun projet pour le moment",
                "Noch keine Projekte"));
        emptyTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        emptyTitle.setTypeface(ThemeHelper.medium());
        emptyTitle.setTextColor(ThemeHelper.text(this));
        emptyTitle.setGravity(Gravity.CENTER);
        emptyTitle.setPadding(0, dp(10), 0, dp(4));
        emptyStateView.addView(emptyTitle);

        TextView emptySub = new TextView(this);
        emptySub.setText(I18n.t(this,
                "Your videos will appear here", "\u05D4\u05E1\u05E8\u05D8\u05D5\u05E0\u05D9\u05DD \u05E9\u05DC\u05DA \u05D9\u05D5\u05E4\u05D9\u05E2\u05D5 \u05DB\u05D0\u05DF",
                "Tus videos aparecer\u00E1n aqu\u00ED", "Vos vid\u00E9os appara\u00EEtront ici", "Deine Videos erscheinen hier"));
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
            countBadge.setVisibility(filtered.isEmpty() ? View.GONE : View.VISIBLE);
        }
        emptyStateView.setVisibility(filtered.isEmpty() ? View.VISIBLE : View.GONE);
        SimpleDateFormat fmt = new SimpleDateFormat("d MMM", Locale.getDefault());
        if (searchView != null && searchQuery.isEmpty()) {
            searchView.setVisibility(projects.size() > 3 ? View.VISIBLE : View.GONE);
        }
        LinearLayout row = null;
        for (int i = 0; i < filtered.size(); i++) {
            if (i % 2 == 0) {
                row = new LinearLayout(this);
                listContainer.addView(row);
            }
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            lp.bottomMargin = dp(16);
            if (i % 2 == 1) lp.setMarginStart(dp(12));
            row.addView(buildProjectCard(filtered.get(i), fmt), lp);
        }
        if (row != null && filtered.size() % 2 == 1) {
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, 1, 1f);
            lp.setMarginStart(dp(12));
            row.addView(new View(this), lp);
        }
    }

    private EditText searchView;
    /** Rendered covers, kept while the app runs; the key changes whenever the project does. */
    private static final android.util.LruCache<String, Bitmap> COVERS = new android.util.LruCache<>(24);
    private static final java.util.concurrent.ExecutorService COVER_WORKER =
            java.util.concurrent.Executors.newSingleThreadExecutor();

    /** Renders a project's cover with the real video renderer, so every kind of clip gets one. */
    private void loadProjectThumb(Project p, ImageView iv) {
        if (p.clips == null || p.clips.isEmpty()) return;
        final String key = p.id + p.toJsonString().hashCode();
        iv.setTag(key);
        Bitmap ready = COVERS.get(key);
        if (ready != null) {
            iv.setImageBitmap(ready);
            return;
        }
        COVER_WORKER.execute(() -> {
            com.novacut.mobile.render.TimelineRenderer r = new com.novacut.mobile.render.TimelineRenderer();
            try {
                r.setExportMode(true);
                float k = 420f / Math.max(p.outW, p.outH);
                int w = Math.max(2, Math.round(p.outW * k)), h = Math.max(2, Math.round(p.outH * k));
                Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                r.drawFrame(new android.graphics.Canvas(b), p, Math.min(1200, p.videoDurationMs() / 2), w, h);
                COVERS.put(key, b);
                runOnUiThread(() -> {
                    if (key.equals(iv.getTag())) iv.setImageBitmap(b);
                });
            } catch (Throwable ignored) {
                // The gradient placeholder stays.
            } finally {
                r.clearCache();
            }
        });
    }

    /** Gallery card: large cover with format and length on it, name and date below. */
    private LinearLayout buildProjectCard(Project p, SimpleDateFormat fmt) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        boolean sel = selectedIds.contains(p.id);

        android.widget.FrameLayout cover = new android.widget.FrameLayout(this);
        cover.setBackground(ThemeHelper.rounded(ThemeHelper.cardAlt(this), dp(12), 0, 0));
        cover.setClipToOutline(true);
        TextView ph = new TextView(this);
        Ui.setIcon(ph, R.drawable.ic_media, ThemeHelper.textMuted(this), 34);
        cover.addView(ph, new android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        ImageView thumb = new ImageView(this);
        thumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
        cover.addView(thumb, new android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        loadProjectThumb(p, thumb);

        long d = 0;
        try {
            if (p.clips != null && !p.clips.isEmpty()) d = p.videoDurationMs();
        } catch (Exception ignored) {
        }
        cover.addView(coverBadge(ratioLabel(p.outW, p.outH)), badgeParams(Gravity.BOTTOM | Gravity.START));
        if (d > 0) cover.addView(coverBadge(formatDur(d)), badgeParams(Gravity.BOTTOM | Gravity.END));
        if (sel) {
            View ring = new View(this);
            ring.setBackground(ThemeHelper.rounded(ThemeHelper.tint(this, ThemeHelper.brand()), dp(12), dp(3), ThemeHelper.brand()));
            cover.addView(ring, new android.widget.FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        card.addView(cover, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(196)));

        LinearLayout info = new LinearLayout(this);
        info.setGravity(Gravity.CENTER_VERTICAL);
        info.setPadding(dp(4), dp(8), 0, 0);
        LinearLayout texts = new LinearLayout(this);
        texts.setOrientation(LinearLayout.VERTICAL);
        TextView name = new TextView(this);
        name.setText(p.name);
        name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        name.setTypeface(ThemeHelper.medium());
        name.setTextColor(ThemeHelper.text(this));
        name.setSingleLine(true);
        name.setEllipsize(TextUtils.TruncateAt.END);
        name.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
        texts.addView(name);
        TextView meta = new TextView(this);
        int n = p.clips != null ? p.clips.size() : 0;
        meta.setText(I18n.t(this, n == 1 ? "1 clip" : n + " clips",
                n == 1 ? "\u05E7\u05DC\u05D9\u05E4 \u05D0\u05D7\u05D3" : n + " \u05E7\u05DC\u05D9\u05E4\u05D9\u05DD",
                n == 1 ? "1 clip" : n + " clips", n == 1 ? "1 clip" : n + " clips", n == 1 ? "1 Clip" : n + " Clips")
                + "  \u00B7  " + fmt.format(new Date(p.createdAt)));
        meta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        meta.setTextColor(ThemeHelper.text2(this));
        meta.setSingleLine(true);
        meta.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
        texts.addView(meta);
        info.addView(texts, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        ImageView more = Ui.iconButton(this, R.drawable.ic_dots,
                I18n.t(this, "Project options", "\u05D0\u05E4\u05E9\u05E8\u05D5\u05D9\u05D5\u05EA \u05E4\u05E8\u05D5\u05D9\u05E7\u05D8", "Opciones", "Options", "Optionen"),
                v -> openProjectOptions(p));
        more.setBackground(Ui.ripple(this, 0, 20));
        info.addView(more, new LinearLayout.LayoutParams(dp(40), dp(40)));
        card.addView(info);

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

    private TextView coverBadge(String s) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        t.setTypeface(ThemeHelper.medium());
        t.setTextColor(0xFFFFFFFF);
        t.setPadding(dp(8), dp(3), dp(8), dp(3));
        t.setBackground(rounded(0x99000000, 10));
        return t;
    }

    private android.widget.FrameLayout.LayoutParams badgeParams(int gravity) {
        android.widget.FrameLayout.LayoutParams lp = new android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, gravity);
        int m = dp(10);
        lp.setMargins(m, m, m, m);
        return lp;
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
            titleView.setText("NovaCut");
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
        title.setTypeface(ThemeHelper.medium());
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
        ThemeHelper.keepClearOfSystemBars(root);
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
        row.setTypeface(ThemeHelper.medium());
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

    /** Creates an empty project in the given format and opens it (rename it in the editor). */
    private void createProject(int w, int h) {
        Project p = new Project();
        p.name = I18n.t(this, "New project", "\u05E4\u05E8\u05D5\u05D9\u05E7\u05D8 \u05D7\u05D3\u05E9", "Nuevo proyecto", "Nouveau projet", "Neues Projekt")
                + " " + new SimpleDateFormat("d.M HH:mm", Locale.US).format(new Date());
        p.outW = w;
        p.outH = h;
        store.save(p);
        openEditor(p);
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

    private TextView sectionTitle(String s) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 19);
        t.setTypeface(ThemeHelper.display());
        t.setTextColor(ThemeHelper.text(this));
        return t;
    }

    /** Creates an empty 9:16 project and opens the editor directly in Magic Edit. */
    private void startMagicEdit(String style) {
        Project p = new Project();
        p.outW = 1080;
        p.outH = 1920;
        store.save(p);
        Intent i = new Intent(this, EditorActivity.class);
        i.putExtra(EXTRA_PROJECT_ID, p.id);
        i.putExtra(EXTRA_PROJECT_NAME, p.name);
        i.putExtra(EXTRA_MAGIC, true);
        i.putExtra(EXTRA_MAGIC_STYLE, style);
        startActivity(i);
    }

    private void openEditor(Project p) {
        Intent i = new Intent(this, EditorActivity.class);
        i.putExtra(EXTRA_PROJECT_ID, p.id);
        i.putExtra(EXTRA_PROJECT_NAME, p.name);
        startActivity(i);
    }
}
