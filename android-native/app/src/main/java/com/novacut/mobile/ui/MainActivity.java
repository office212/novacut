package com.novacut.mobile.ui;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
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
import com.novacut.mobile.StudioData;
import com.novacut.mobile.backup.ProjectBundle;
import com.novacut.mobile.backup.WebProject;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.render.TimelineRenderer;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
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
    /** While several projects are being chosen, to delete them at once: which ones. */
    private final Set<String> chosen = new HashSet<>();
    private boolean choosing;
    /** The search and the buttons beside it, or what can be done with the chosen projects. */
    private LinearLayout tools, chooseBar;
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
        beginWithDemos();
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
        if (choosing) chooseSeveral(false);
        else super.onBackPressed();
    }

    // ---------- Layout ----------

    private View build() {
        Tokens t = Tokens.of(this);
        LinearLayout root = Ui.col(this, 0);
        root.setBackgroundColor(t.bg);
        header = new FrameLayout(this);
        header.setBackground(Ui.edge(this, t.card, Gravity.BOTTOM));
        root.addView(header, Ui.size(Ui.FILL, Ui.dp(this, Tokens.HEADER)));
        showHeader();

        LinearLayout page = Ui.col(this, tablet ? 40 : 32);
        int side = Ui.dp(this, Math.max(16, (getResources().getConfiguration().screenWidthDp - 1216) / 2f + 16));
        page.setPadding(side, Ui.dp(this, tablet ? 24 : 20), side, Ui.dp(this, 48));
        page.addView(beginning(t), Ui.size(Ui.FILL, Ui.WRAP));

        LinearLayout mine = Ui.col(this, 16);
        LinearLayout name = Ui.row(this, 6);
        name.addView(heading(R.string.recentProjects), Ui.size(Ui.WRAP, Ui.WRAP));
        count = Ui.text(this, "", 14, Ui.MEDIUM, t.text2);
        name.addView(count, Ui.size(Ui.WRAP, Ui.WRAP));
        Ui.Btn select = Ui.btn(this, R.drawable.ic_check, getString(R.string.selectBtn), () -> chooseSeveral(true));
        Ui.Btn bring = Ui.btn(this, R.drawable.ic_download, getString(R.string.importProject), this::pickBackup);
        LinearLayout places = new LinearLayout(this);
        chooseBar = Ui.row(this, 8);
        if (tablet) {
            tools = Ui.row(this, 8);
            tools.addView(search(t), Ui.size(Ui.dp(this, 272), Ui.WRAP));
            tools.addView(select.wrap());
            tools.addView(bring.wrap());
        } else {
            tools = Ui.col(this, 8);
            tools.addView(search(t), Ui.size(Ui.FILL, Ui.WRAP));
            LinearLayout two = Ui.row(this, 8);
            two.addView(select, Ui.rest());
            two.addView(bring, Ui.rest());
            tools.addView(two, Ui.size(Ui.FILL, Ui.WRAP));
        }
        places.addView(tools, tablet ? Ui.size(Ui.WRAP, Ui.WRAP) : Ui.rest());
        places.addView(chooseBar, tablet ? Ui.size(Ui.WRAP, Ui.WRAP) : Ui.rest());
        if (tablet) {
            LinearLayout head = Ui.row(this, 16);
            head.addView(name, Ui.rest());
            head.addView(places, Ui.size(Ui.WRAP, Ui.WRAP));
            mine.addView(head, Ui.size(Ui.FILL, Ui.WRAP));
        } else {
            mine.addView(name, Ui.size(Ui.FILL, Ui.WRAP));
            mine.addView(places, Ui.size(Ui.FILL, Ui.WRAP));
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

    private void showHeader() {
        Tokens t = Tokens.of(this);
        LinearLayout bar = Ui.row(this, 4);
        int side = Ui.dp(this, tablet ? 12 : 8);
        bar.setPadding(side, 0, side, 0);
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
        header.addView(bar, new FrameLayout.LayoutParams(Ui.FILL, Ui.FILL));
    }

    // ---------- Choosing several projects ----------

    private void chooseSeveral(boolean on) {
        choosing = on;
        chosen.clear();
        show();
    }

    private void choose(Project p) {
        if (!chosen.remove(p.id)) chosen.add(p.id);
        show();
    }

    private void showChosen() {
        tools.setVisibility(choosing ? View.GONE : View.VISIBLE);
        chooseBar.setVisibility(choosing ? View.VISIBLE : View.GONE);
        chooseBar.removeAllViews();
        if (!choosing) return;
        chooseBar.addView(Ui.btn(this, R.drawable.ic_x, null, () -> chooseSeveral(false)).named(getString(R.string.closeBtn)).wrap());
        TextView said = Ui.text(this, getString(R.string.chosenCount).replace("{n}", String.valueOf(chosen.size())), 14, Ui.BOLD, Tokens.of(this).text);
        said.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        said.setMinWidth(Ui.dp(this, 96));
        chooseBar.addView(said, Ui.size(Ui.WRAP, Ui.WRAP));
        Ui.Btn delete = new Ui.Btn(this, Ui.DANGER_CHIP, R.drawable.ic_trash_2, getString(R.string.delete)).wrap().tap(this::deleteChosen);
        delete.setEnabled(!chosen.isEmpty());
        delete.setAlpha(chosen.isEmpty() ? 0.45f : 1);
        chooseBar.addView(delete);
    }

    // ---------- The projects ----------

    private void refresh() {
        projects = store.listAll();
        show();
    }

    private void show() {
        showChosen();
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
        if (choosing) {
            FrameLayout check = new FrameLayout(this);
            check.setBackground(on ? Ui.box(this, Tokens.ACCENT, 14) : Ui.box(this, 0x9908080A, 14, 2, 0xFFFFFFFF));
            if (on) check.addView(Ui.icon(this, R.drawable.ic_check, Tokens.ON_ACCENT, 16), new FrameLayout.LayoutParams(Ui.dp(this, 16), Ui.dp(this, 16), Gravity.CENTER));
            FrameLayout.LayoutParams at = badgeAt(Gravity.TOP | Gravity.START);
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
        if (!choosing) {
            foot.addView(Ui.iconBtn(this, R.drawable.ic_pencil, getString(R.string.rename), () -> rename(p)));
            foot.addView(Ui.iconBtn(this, R.drawable.ic_copy, getString(R.string.duplicate), () -> duplicate(p)));
            Ui.Btn delete = Ui.iconBtn(this, R.drawable.ic_trash_2, getString(R.string.delete), () -> delete(p));
            delete.setKind(Ui.DANGER);
            foot.addView(delete);
            for (int i = 1; i <= 3; i++) foot.getChildAt(i).setContentDescription(foot.getChildAt(i).getContentDescription() + ": " + p.name);
        }
        card.addView(foot, Ui.size(Ui.FILL, Ui.WRAP));

        card.setContentDescription(p.name);
        card.setSelected(on);
        card.setOnClickListener(v -> {
            if (choosing) choose(p);
            else openEditor(p);
        });
        card.setOnLongClickListener(v -> {
            choosing = true;
            choose(p);
            return true;
        });
        return card;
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
        one.clips.add(c);
        int w = Math.min(W, Math.round(H * (float) p.outW / p.outH));
        Bitmap picture = Bitmap.createBitmap(w, H, Bitmap.Config.ARGB_8888);
        r.drawFrame(new Canvas(picture), one, Math.min(1200, c.durationMs / 2), w, H);
        if (w >= W) return picture;

        r.setBypassColorGrading(true); // behind it is the clip without its look, as on the web
        Bitmap plain = Bitmap.createBitmap(w, H, Bitmap.Config.ARGB_8888);
        r.drawFrame(new Canvas(plain), one, Math.min(1200, c.durationMs / 2), w, H);
        r.setBypassColorGrading(false);
        Bitmap all = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas on = new Canvas(all);
        Paint smooth = new Paint(Paint.FILTER_BITMAP_FLAG);
        // Made very small and large again, a picture is blurred, on every version of Android.
        Bitmap small = Bitmap.createBitmap(16, 9, Bitmap.Config.ARGB_8888);
        int part = Math.round(w * 9f / 16);
        new Canvas(small).drawBitmap(Bitmap.createScaledBitmap(plain, 64, Math.max(1, 64 * H / w), true),
                new Rect(0, 64 * (H - part) / 2 / w, 64, 64 * (H + part) / 2 / w), new Rect(0, 0, 16, 9), smooth);
        on.drawBitmap(small, null, new Rect(-W / 16, -H / 9, W + W / 16, H + H / 9), smooth);
        on.drawColor(0x8C000000); // 45% of the light stays, as on the web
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
        p.name = getString(R.string.newProjectName) + " " + (projects.size() + 1);
        p.outW = w;
        p.outH = h;
        p.clips.add(Project.starterScene("Scene 1"));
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
        Sheet.confirm(this, getString(R.string.delete), getString(R.string.confirmDeleteChosen).replace("{n}", String.valueOf(n)), getString(R.string.delete), true, () -> {
            store.delete(chosen);
            choosing = false;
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

    /** The first time there are two finished little videos, to look at how one is made. The same as on the web. */
    private void beginWithDemos() {
        SharedPreferences app = getSharedPreferences("app", MODE_PRIVATE);
        if (app.getBoolean("begun", false)) return;
        app.edit().putBoolean("begun", true).apply();
        if (store.listAll().isEmpty()) for (int i = 0; i < 2; i++) store.save(demo(i));
    }

    private Project demo(int number) {
        try {
            String text = StudioData.DEMOS.replace("\"@demoReel\"", JSONObject.quote(getString(R.string.demoReel)))
                    .replace("\"@demoVideo\"", JSONObject.quote(getString(R.string.demoVideo))).replace("\"@demoText\"", JSONObject.quote(getString(R.string.demoText)));
            Project p = WebProject.read(new JSONArray(text).getJSONObject(number), new HashMap<>());
            p.id = UUID.randomUUID().toString();
            p.createdAt = System.currentTimeMillis() - number * 60_000L; // the first one comes first
            return p;
        } catch (JSONException e) {
            throw new IllegalStateException(e); // it comes with the app
        }
    }

    private void createAndOpenDemoProject() {
        Project p = demo(0);
        store.save(p);
        openEditor(p);
    }
}
