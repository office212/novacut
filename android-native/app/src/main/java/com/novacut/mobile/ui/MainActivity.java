package com.novacut.mobile.ui;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.util.Log;
import android.util.LruCache;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.novacut.mobile.ProjectStore;
import com.novacut.mobile.R;
import com.novacut.mobile.backup.ProjectBundle;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.ShapeLayer;
import com.novacut.mobile.models.TextLayer;
import com.novacut.mobile.render.TimelineRenderer;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The projects: begin a new one, and find, open, copy and delete the others. The same as the web's first screen. */
public class MainActivity extends Activity {
    public static final String EXTRA_PROJECT_ID = "com.novacut.mobile.ui.PROJECT_ID";
    public static final String EXTRA_PROJECT_NAME = "com.novacut.mobile.ui.PROJECT_NAME";
    private static final int OPEN_BACKUP = 1006;

    private ProjectStore store;
    private List<Project> projects = new ArrayList<>();
    private String search = "";
    private FrameLayout header;
    private TextView count;
    private EditText searchField;
    private Ui.Grid list;
    /** Chosen with a long press, to delete several at once. */
    private final Set<String> chosen = new HashSet<>();
    private boolean dark, tablet;
    private String language;

    @Override
    protected void attachBaseContext(Context base) {
        super.attachBaseContext(LocaleHelper.wrap(base));
    }

    @Override
    protected void onCreate(Bundle saved) {
        setTheme(ThemeHelper.themeRes(this));
        super.onCreate(saved);
        dark = ThemeHelper.isDark(this);
        language = LocaleHelper.getLang(this);
        LocaleHelper.applyDirection(this);
        ThemeHelper.applySystemBars(this);
        store = new ProjectStore(this);
        tablet = getResources().getConfiguration().screenWidthDp >= 700;
        setContentView(build(), new ViewGroup.LayoutParams(Ui.FILL, Ui.FILL));
        Settings.reopen(this);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (dark != ThemeHelper.isDark(this) || !language.equals(LocaleHelper.getLang(this))) {
            recreate(); // changed in the editor
            return;
        }
        refresh();
    }

    @Override
    public void onBackPressed() {
        if (chosen.isEmpty()) {
            super.onBackPressed();
            return;
        }
        chosen.clear();
        show();
    }

    // ---------- Layout ----------

    private View build() {
        Tokens t = Tokens.of(this);
        LinearLayout root = Ui.col(this, 0);
        root.setBackgroundColor(t.bg);
        header = new FrameLayout(this);
        header.setBackground(Ui.edge(this, t.card, Gravity.BOTTOM));
        root.addView(header, Ui.size(Ui.FILL, Ui.dp(this, Tokens.HEADER)));

        LinearLayout page = Ui.col(this, tablet ? 40 : 32);
        int side = Ui.dp(this, Math.max(16, (getResources().getConfiguration().screenWidthDp - 1216) / 2f + 16));
        page.setPadding(side, Ui.dp(this, tablet ? 24 : 20), side, Ui.dp(this, 48));
        page.addView(beginning(t), Ui.size(Ui.FILL, Ui.WRAP));

        LinearLayout mine = Ui.col(this, 16);
        LinearLayout name = Ui.row(this, 6);
        name.addView(heading(R.string.recentProjects), Ui.size(Ui.WRAP, Ui.WRAP));
        count = Ui.text(this, "", 14, Ui.MEDIUM, t.text2);
        name.addView(count, Ui.size(Ui.WRAP, Ui.WRAP));
        LinearLayout tools = Ui.row(this, 8);
        tools.addView(search(t), tablet ? Ui.size(Ui.dp(this, 272), Ui.WRAP) : Ui.rest());
        tools.addView(Ui.btn(this, R.drawable.ic_download, getString(R.string.importProject), this::pickBackup).wrap());
        if (tablet) {
            LinearLayout head = Ui.row(this, 16);
            head.addView(name, Ui.rest());
            head.addView(tools, Ui.size(Ui.WRAP, Ui.WRAP));
            mine.addView(head, Ui.size(Ui.FILL, Ui.WRAP));
        } else {
            mine.addView(name, Ui.size(Ui.FILL, Ui.WRAP));
            mine.addView(tools, Ui.size(Ui.FILL, Ui.WRAP));
        }
        list = Ui.Grid.fill(this, 272, 16, 16);
        mine.addView(list, Ui.size(Ui.FILL, Ui.WRAP));
        page.addView(mine, Ui.size(Ui.FILL, Ui.WRAP));

        ScrollView scroll = new ScrollView(this);
        scroll.addView(page);
        root.addView(scroll, new LinearLayout.LayoutParams(Ui.FILL, 0, 1f));
        // The search field must not open the keyboard when the app starts.
        root.setFocusableInTouchMode(true);
        return root;
    }

    private TextView heading(int name) {
        TextView h = Ui.lines(Ui.text(this, getString(name), 20, Ui.BOLD, Tokens.of(this).text), 1.25f);
        if (android.os.Build.VERSION.SDK_INT >= 28) h.setAccessibilityHeading(true);
        return h;
    }

    /** A new project, in one of the formats. */
    private View beginning(Tokens t) {
        LinearLayout part = Ui.col(this, 16);
        LinearLayout texts = Ui.col(this, 4);
        texts.addView(heading(R.string.heroTitle), Ui.size(Ui.FILL, Ui.WRAP));
        texts.addView(Ui.text(this, getString(R.string.heroSub), 14, Ui.REGULAR, t.text2), Ui.size(Ui.FILL, Ui.WRAP));
        Ui.Btn create = new Ui.Btn(this, Ui.PRIMARY, R.drawable.ic_plus, getString(R.string.newProject)).large().tap(() -> create(1080, 1920));
        if (tablet) {
            LinearLayout head = Ui.row(this, 16);
            head.addView(texts, Ui.rest());
            head.addView(create.wrap());
            part.addView(head, Ui.size(Ui.FILL, Ui.WRAP));
        } else {
            LinearLayout head = Ui.col(this, 12);
            head.addView(texts, Ui.size(Ui.FILL, Ui.WRAP));
            head.addView(create);
            part.addView(head, Ui.size(Ui.FILL, Ui.WRAP));
        }
        Ui.Grid formats = Ui.Grid.columns(this, tablet ? 4 : 2, tablet ? 12 : 8);
        for (int i = 0; i < Names.FORMATS.length; i++) formats.addView(format(t, Names.FORMATS[i][0], Names.FORMATS[i][1], Names.FORMAT_USES[i]));
        part.addView(formats, Ui.size(Ui.FILL, Ui.WRAP));
        return part;
    }

    private View format(Tokens t, int w, int h, String use) {
        LinearLayout card = Ui.row(this, 0);
        card.setOrientation(tablet ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.TOP);
        card.setBackground(Ui.box(this, t.card, Tokens.R_LG));
        card.setClipToOutline(true);
        card.setForeground(Ui.press(this, Ui.box(this, 0, Tokens.R_LG, 1, t.line), Tokens.R_LG));
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(t.chip);
        float height = (float) Math.min(76, 60 * Math.sqrt((double) h / w)) * (tablet ? 1 : 0.55f);
        View shape = Ui.ratioShape(this, w, h, height, tablet ? Tokens.R_SM : 4, t.text2);
        frame.addView(shape, new FrameLayout.LayoutParams(shape.getLayoutParams().width, shape.getLayoutParams().height, Gravity.CENTER));
        frame.setMinimumHeight(Ui.dp(this, tablet ? 104 : 60));
        card.addView(frame, tablet ? Ui.size(Ui.FILL, Ui.dp(this, 104)) : Ui.size(Ui.dp(this, 60), Ui.FILL));
        LinearLayout texts = Ui.col(this, 0);
        texts.setGravity(Gravity.CENTER_VERTICAL);
        texts.setPadding(Ui.dp(this, 12), Ui.dp(this, 10), Ui.dp(this, 12), Ui.dp(this, 10));
        texts.addView(Ui.lines(Ui.text(this, Names.ratio(w, h), 15, Ui.MONO, t.text), 1.45f), Ui.size(Ui.FILL, Ui.WRAP));
        texts.addView(Ui.hint(this, use), Ui.size(Ui.FILL, Ui.WRAP));
        card.addView(texts, tablet ? Ui.size(Ui.FILL, Ui.WRAP) : new LinearLayout.LayoutParams(0, Ui.FILL, 1f));
        card.setContentDescription(getString(R.string.newProject) + " " + Names.ratio(w, h) + ", " + use);
        card.setOnClickListener(v -> create(w, h));
        return card;
    }

    private View search(Tokens t) {
        FrameLayout box = new FrameLayout(this);
        searchField = Ui.input(this, search, getString(R.string.searchPlaceholder));
        searchField.setSingleLine(true);
        searchField.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        searchField.setContentDescription(getString(R.string.searchPlaceholder));
        ThemeHelper.setPaddingStartEnd(searchField, Ui.dp(this, 36), 0, Ui.dp(this, 12), 0);
        searchField.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {
            }

            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {
            }

            @Override
            public void afterTextChanged(Editable s) {
                search = s.toString().trim();
                show();
            }
        });
        box.addView(searchField, new FrameLayout.LayoutParams(Ui.FILL, Ui.WRAP));
        FrameLayout.LayoutParams at = new FrameLayout.LayoutParams(Ui.dp(this, 16), Ui.dp(this, 16), Gravity.CENTER_VERTICAL | Gravity.START);
        at.setMarginStart(Ui.dp(this, 12));
        box.addView(Ui.icon(this, R.drawable.ic_search, t.text2, 16), at);
        return box;
    }

    /** The name of the app, or how many projects are chosen and what can be done with them. */
    private void showHeader() {
        Tokens t = Tokens.of(this);
        LinearLayout bar = Ui.row(this, 4);
        int side = Ui.dp(this, tablet ? 12 : 8);
        bar.setPadding(side, 0, side, 0);
        if (chosen.isEmpty()) {
            ImageView logo = new ImageView(this);
            logo.setImageResource(R.mipmap.ic_launcher);
            logo.setBackground(Ui.box(this, t.chip, Tokens.R_MD));
            logo.setClipToOutline(true);
            bar.addView(logo, Ui.size(Ui.dp(this, 32), Ui.dp(this, 32)));
            LinearLayout texts = Ui.col(this, 0);
            texts.setPadding(Ui.dp(this, 6), 0, Ui.dp(this, 6), 0);
            texts.addView(Ui.oneLine(Ui.lines(Ui.text(this, "NovaCut Pro", 15, Ui.BOLD, t.text), 1.25f)), Ui.size(Ui.FILL, Ui.WRAP));
            texts.addView(Ui.oneLine(Ui.text(this, getString(R.string.appSub), 12, Ui.REGULAR, t.text2)), Ui.size(Ui.FILL, Ui.WRAP));
            bar.addView(texts, Ui.rest());
            bar.addView(Settings.themeButton(this));
            bar.addView(Settings.languageButton(this));
            bar.addView(Ui.iconBtn(this, R.drawable.ic_settings, getString(R.string.settingsBtn), () -> Settings.open(this)));
        } else {
            bar.addView(Ui.iconBtn(this, R.drawable.ic_x, getString(R.string.closeBtn), this::onBackPressed));
            int n = chosen.size();
            bar.addView(Ui.text(this, I18n.t(this, n + " selected", "\u05E0\u05D1\u05D7\u05E8\u05D5: " + n, n + " seleccionados", n + " s\u00E9lectionn\u00E9s", n + " ausgew\u00E4hlt"),
                    15, Ui.BOLD, t.text), Ui.rest());
            Ui.Btn delete = new Ui.Btn(this, Ui.DANGER, R.drawable.ic_trash_2, getString(R.string.delete)).wrap().tap(this::deleteChosen);
            bar.addView(delete);
        }
        header.removeAllViews();
        header.addView(bar, new FrameLayout.LayoutParams(Ui.FILL, Ui.FILL));
    }

    // ---------- The projects ----------

    private void refresh() {
        projects = store.listAll();
        show();
    }

    private void show() {
        showHeader();
        String wanted = search.toLowerCase(Locale.ROOT);
        List<Project> found = new ArrayList<>();
        for (Project p : projects) {
            if (p != null && (wanted.isEmpty() || (p.name != null && p.name.toLowerCase(Locale.ROOT).contains(wanted)))) found.add(p);
        }
        count.setText(String.valueOf(found.size()));
        list.removeAllViews();
        for (Project p : found) list.addView(card(p));
        if (found.isEmpty()) list.addView(empty());
    }

    private View empty() {
        Tokens t = Tokens.of(this);
        LinearLayout box = Ui.col(this, 12);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        box.setPadding(Ui.dp(this, 16), Ui.dp(this, 48), Ui.dp(this, 16), Ui.dp(this, 48));
        GradientDrawable dashes = Ui.box(this, 0, Tokens.R_LG);
        dashes.setStroke(Ui.dp(this, 1), t.lineStrong, Ui.dp(this, 4), Ui.dp(this, 3));
        box.setBackground(dashes);
        boolean none = projects.isEmpty();
        TextView said = Ui.text(this, none ? I18n.t(this, "Your videos will appear here.", "\u05D4\u05E1\u05E8\u05D8\u05D5\u05E0\u05D9\u05DD \u05E9\u05DC\u05DA \u05D9\u05D5\u05E4\u05D9\u05E2\u05D5 \u05DB\u05D0\u05DF.",
                "Tus videos aparecer\u00E1n aqu\u00ED.", "Vos vid\u00E9os appara\u00EEtront ici.", "Deine Videos erscheinen hier.") : getString(R.string.noProjectsFound), 14, Ui.REGULAR, t.text2);
        said.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        box.addView(said, Ui.size(Ui.FILL, Ui.WRAP));
        box.addView((none ? Ui.btn(this, R.drawable.ic_film, I18n.t(this, "Demo reel", "\u05E1\u05E8\u05D8\u05D5\u05DF \u05D4\u05D3\u05D2\u05DE\u05D4", "Demo", "D\u00E9mo", "Demo"), this::createAndOpenDemoProject)
                : Ui.btn(this, 0, getString(R.string.clearSearch), () -> searchField.setText(""))).wrap());
        return box;
    }

    private View card(Project p) {
        Tokens t = Tokens.of(this);
        final boolean on = chosen.contains(p.id);
        LinearLayout card = Ui.col(this, 0);
        card.setBackground(Ui.box(this, t.card, Tokens.R_LG));
        card.setClipToOutline(true);
        card.setForeground(Ui.press(this, Ui.box(this, 0, Tokens.R_LG, on ? 2 : 1, on ? Tokens.ACCENT : t.line), Tokens.R_LG));

        FrameLayout top = new FrameLayout(this);
        top.setBackgroundColor(0xFF000000);
        Ui.Picture cover = new Ui.Picture(this, 16f / 9, 0);
        top.addView(cover, new FrameLayout.LayoutParams(Ui.FILL, Ui.WRAP));
        loadCover(p, cover);
        top.addView(badge(Names.ratio(p.outW, p.outH)), badgeAt(Gravity.BOTTOM | Gravity.START));
        if (!p.clips.isEmpty()) top.addView(badge(Names.time(p.videoDurationMs())), badgeAt(Gravity.BOTTOM | Gravity.END));
        if (on) {
            FrameLayout check = new FrameLayout(this);
            check.setBackground(Ui.box(this, Tokens.ACCENT, 14));
            check.addView(Ui.icon(this, R.drawable.ic_check, Tokens.ON_ACCENT, 16), new FrameLayout.LayoutParams(Ui.dp(this, 16), Ui.dp(this, 16), Gravity.CENTER));
            FrameLayout.LayoutParams at = badgeAt(Gravity.TOP | Gravity.END);
            at.width = at.height = Ui.dp(this, 28);
            top.addView(check, at);
        }
        card.addView(top, Ui.size(Ui.FILL, Ui.WRAP));

        TextView name = Ui.oneLine(Ui.text(this, p.name, 15, Ui.SEMI, t.text));
        name.setPadding(Ui.dp(this, 12), Ui.dp(this, 12), Ui.dp(this, 12), 0);
        card.addView(name, Ui.size(Ui.FILL, Ui.WRAP));
        LinearLayout foot = Ui.row(this, 2);
        ThemeHelper.setPaddingStartEnd(foot, Ui.dp(this, 12), Ui.dp(this, 4), Ui.dp(this, 6), Ui.dp(this, 6));
        int n = p.clips.size();
        String clips = n == 1 ? I18n.t(this, "1 clip", "\u05E7\u05DC\u05D9\u05E4 \u05D0\u05D7\u05D3", "1 clip", "1 clip", "1 Clip") : n + " " + getString(R.string.clipsWord);
        foot.addView(Ui.hint(this, clips + " \u00B7 \u2068" + p.fps + " fps\u2069"), Ui.rest());
        foot.addView(Ui.iconBtn(this, R.drawable.ic_pencil, getString(R.string.rename), () -> rename(p)));
        foot.addView(Ui.iconBtn(this, R.drawable.ic_copy, getString(R.string.duplicate), () -> duplicate(p)));
        Ui.Btn delete = Ui.iconBtn(this, R.drawable.ic_trash_2, getString(R.string.delete), () -> delete(p));
        delete.setKind(Ui.DANGER);
        foot.addView(delete);
        for (int i = 1; i <= 3; i++) foot.getChildAt(i).setContentDescription(foot.getChildAt(i).getContentDescription() + ": " + p.name);
        card.addView(foot, Ui.size(Ui.FILL, Ui.WRAP));

        card.setContentDescription(p.name);
        card.setSelected(on);
        card.setOnClickListener(v -> {
            if (chosen.isEmpty()) openEditor(p);
            else choose(p);
        });
        card.setOnLongClickListener(v -> {
            choose(p);
            return true;
        });
        return card;
    }

    private void choose(Project p) {
        if (!chosen.remove(p.id)) chosen.add(p.id);
        show();
    }

    private TextView badge(String s) {
        TextView b = Ui.text(this, s, 12, Ui.MONO, 0xFFFFFFFF);
        b.setPadding(Ui.dp(this, 6), Ui.dp(this, 2), Ui.dp(this, 6), Ui.dp(this, 2));
        b.setBackground(Ui.box(this, 0xD108080A, Tokens.R_SM));
        return b;
    }

    private FrameLayout.LayoutParams badgeAt(int gravity) {
        FrameLayout.LayoutParams at = new FrameLayout.LayoutParams(Ui.WRAP, Ui.WRAP, gravity);
        int room = Ui.dp(this, 8);
        at.setMargins(room, room, room, room);
        return at;
    }

    // ---------- Covers ----------

    /** Kept while the app runs; the key changes whenever the project does. */
    private static final LruCache<String, Bitmap> COVERS = new LruCache<>(24);
    private static final ExecutorService COVER_WORKER = Executors.newSingleThreadExecutor();

    private void loadCover(Project p, Ui.Picture to) {
        if (p.clips.isEmpty()) return;
        final String key = p.id + p.toJsonString().hashCode();
        Bitmap ready = COVERS.get(key);
        if (ready != null) {
            to.setBitmap(ready);
            return;
        }
        COVER_WORKER.execute(() -> {
            TimelineRenderer r = new TimelineRenderer();
            try {
                r.setExportMode(true);
                Bitmap b = cover(p, r, 720, 405);
                COVERS.put(key, b);
                runOnUiThread(() -> to.setBitmap(b));
            } catch (Throwable e) {
                Log.w("NovaCut", "no cover", e); // it stays black
            } finally {
                r.clearCache();
            }
        });
    }

    /** The first clip of a project in its own format, on a dark, blurred copy of itself. */
    private static Bitmap cover(Project p, TimelineRenderer r, int W, int H) {
        Clip first = p.clips.get(0);
        for (Clip c : p.clips) if (c != null && first.pip && !c.pip) first = c;
        Clip c = first.copy();
        c.pip = false;
        c.startMs = 0;
        c.transitionIn = "none";
        Project one = new Project();
        one.outW = p.outW;
        one.outH = p.outH;
        one.canvasMode = p.canvasMode;
        one.clips.add(c);
        int w = Math.min(W, Math.round(H * (float) p.outW / p.outH));
        Bitmap picture = Bitmap.createBitmap(w, H, Bitmap.Config.ARGB_8888);
        r.drawFrame(new Canvas(picture), one, Math.min(1200, c.durationMs / 2), w, H);
        if (w >= W) return picture;

        Bitmap all = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas on = new Canvas(all);
        Paint smooth = new Paint(Paint.FILTER_BITMAP_FLAG);
        // Made very small and large again, a picture is blurred, on every version of Android.
        Bitmap small = Bitmap.createBitmap(16, 9, Bitmap.Config.ARGB_8888);
        int part = Math.round(w * 9f / 16);
        new Canvas(small).drawBitmap(Bitmap.createScaledBitmap(picture, 64, Math.max(1, 64 * H / w), true),
                new Rect(0, 64 * (H - part) / 2 / w, 64, 64 * (H + part) / 2 / w), new Rect(0, 0, 16, 9), smooth);
        on.drawBitmap(small, null, new Rect(-W / 16, -H / 9, W + W / 16, H + H / 9), smooth);
        on.drawColor(0x8C000000);
        on.drawBitmap(picture, (W - w) / 2f, 0, null);
        return all;
    }

    // ---------- What can be done with a project ----------

    private void openEditor(Project p) {
        Intent i = new Intent(this, EditorActivity.class);
        i.putExtra(EXTRA_PROJECT_ID, p.id);
        i.putExtra(EXTRA_PROJECT_NAME, p.name);
        startActivity(i);
    }

    private void create(int w, int h) {
        Project p = new Project();
        p.name = getString(R.string.newProject) + " " + new SimpleDateFormat("d.M HH:mm", Locale.US).format(new Date());
        p.outW = w;
        p.outH = h;
        store.save(p);
        openEditor(p);
    }

    private void rename(Project p) {
        Sheet.ask(this, getString(R.string.rename), getString(R.string.projectNameLabel), p.name, name -> {
            p.name = name;
            store.save(p);
            show();
        });
    }

    private void duplicate(Project p) {
        Project copy = Project.fromJsonString(p.toJsonString());
        copy.id = UUID.randomUUID().toString();
        copy.name = p.name + " (" + getString(R.string.copySuffix) + ")";
        copy.createdAt = System.currentTimeMillis();
        store.save(copy);
        refresh();
        Ui.toast(this, getString(R.string.duplicate) + " \u2713");
    }

    private void delete(Project p) {
        Sheet.confirm(this, getString(R.string.delete), getString(R.string.confirmDeleteProject).replace("{name}", p.name), getString(R.string.delete), true, () -> {
            store.delete(p.id);
            deleted();
        });
    }

    private void deleteChosen() {
        int n = chosen.size();
        Sheet.confirm(this, getString(R.string.delete), I18n.t(this, "Delete the chosen projects (" + n + ")? This cannot be undone.",
                "\u05DC\u05DE\u05D7\u05D5\u05E7 \u05D0\u05EA \u05D4\u05E4\u05E8\u05D5\u05D9\u05E7\u05D8\u05D9\u05DD \u05E9\u05E0\u05D1\u05D7\u05E8\u05D5 (" + n + ")? \u05D0\u05D9 \u05D0\u05E4\u05E9\u05E8 \u05DC\u05D1\u05D8\u05DC \u05D0\u05EA \u05D6\u05D4.",
                "\u00BFEliminar los proyectos elegidos (" + n + ")? No se puede deshacer.", "Supprimer les projets choisis (" + n + ") ? C'est d\u00E9finitif.",
                "Die ausgew\u00E4hlten Projekte l\u00F6schen (" + n + ")? Das kann nicht r\u00FCckg\u00E4ngig gemacht werden."), getString(R.string.delete), true, () -> {
            store.delete(chosen);
            chosen.clear();
            deleted();
        });
    }

    private void deleted() {
        refresh();
        Ui.toast(this, getString(R.string.delete) + " \u2713");
    }

    // ---------- Backups ----------

    private void pickBackup() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/zip", "application/x-zip-compressed", "application/octet-stream"});
        try {
            startActivityForResult(i, OPEN_BACKUP);
        } catch (Exception e) {
            Ui.toast(this, getString(R.string.mediaLoadFailed));
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        final Uri from = request == OPEN_BACKUP && result == RESULT_OK && data != null ? data.getData() : null;
        if (from == null) return;
        final Progress progress = new Progress(this, getString(R.string.importProject), I18n.t(this, "Restoring the project\u2026", "\u05D4\u05E4\u05E8\u05D5\u05D9\u05E7\u05D8 \u05DE\u05E9\u05D5\u05D7\u05D6\u05E8\u2026",
                "Restaurando el proyecto\u2026", "Restauration du projet\u2026", "Projekt wird wiederhergestellt\u2026"));
        new Thread(() -> {
            boolean ok = false;
            try {
                ProjectBundle.restoreBackup(this, from, store);
                ok = true;
            } catch (Exception e) {
                Log.w("NovaCutBackup", "not restored", e);
            }
            final String said = getString(ok ? R.string.projectImported : R.string.notAProject);
            runOnUiThread(() -> {
                progress.close();
                if (isFinishing() || isDestroyed()) return;
                refresh();
                Ui.toast(this, said);
            });
        }, "novacut-restore").start();
    }

    // ---------- The demo ----------

    /** A finished little video, to look at how one is made. */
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
}
