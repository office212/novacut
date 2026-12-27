package com.novacut.mobile.ui;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.RectF;
import android.os.Bundle;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.novacut.mobile.ProjectStore;
import com.novacut.mobile.R;
import com.novacut.mobile.audio.BuiltIn;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.ShapeLayer;
import com.novacut.mobile.models.TextLayer;
import com.novacut.mobile.render.TimelineRenderer;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The editor: preview, playback, timeline, what is selected and the library, laid out like the web
 * editor in app/index.html and app/css/editor.css.
 */
public class EditorActivity extends Activity {
    ProjectStore store;
    Project project;
    PreviewView preview;
    TimelineView timeline;
    final ClipThumbs thumbs = new ClipThumbs(this);
    final MediaFiles files = new MediaFiles(this);
    final Imports imports = new Imports(this);
    final Sounds sounds = new Sounds(this);
    final BrandTools brand = new BrandTools(this);
    final MagicDialog magic = new MagicDialog(this);
    private final ExportFlow exports = new ExportFlow(this);

    /** The open part of the library, and the open tab of a clip's panel. */
    String shelf = "media", tab = "filter";
    /** The sound library shows effects instead of music. */
    boolean effectsOpen;
    /** The kind of music the library shows. */
    String musicOpen = "all";
    private String selectedId;

    private Shelf shelfPanel;
    private Inspector inspector;
    /** Everything below the preview; null on a wide screen, where nothing has to scroll. */
    private ScrollView scroll;
    private TextView title, fps, timeNow, timeTotal, ratioName;
    private FrameLayout ratioSlot, stage;
    private View playOverlay, meter;
    private Ui.Btn playButton, loopButton, snapButton, gridButton, compareButton, undoButton, redoButton;
    private final List<LinearLayout> dockTabs = new ArrayList<>();

    /** Undo and redo hold the project as JSON. */
    private ArrayDeque<String> undoStack = new ArrayDeque<>(), redoStack = new ArrayDeque<>();
    /** Sounds removed in this session; their files are deleted on closing if no project uses them. */
    private Set<String> removedAudio = new HashSet<>();
    private final Map<String, Long> sourceMs = new HashMap<>();
    /** What the preview shows while a track is hidden. */
    private Project partly;

    // ---------- Beginning and end ----------

    @Override
    protected void attachBaseContext(Context base) {
        super.attachBaseContext(LocaleHelper.wrap(base));
    }

    /** What goes on when the screen is made anew, in another language or theme. */
    private static final class Kept {
        Project project;
        String shelf, tab, selectedId, musicOpen;
        boolean effectsOpen;
        ArrayDeque<String> undo, redo;
        Set<String> removedAudio;
        PreviewView preview;
        TimelineView timeline;
    }

    @Override
    public Object onRetainNonConfigurationInstance() {
        Kept k = new Kept();
        k.project = project;
        k.shelf = shelf;
        k.tab = tab;
        k.selectedId = selectedId;
        k.effectsOpen = effectsOpen;
        k.musicOpen = musicOpen;
        k.undo = undoStack;
        k.redo = redoStack;
        k.removedAudio = removedAudio;
        k.preview = preview;
        k.timeline = timeline;
        return k;
    }

    @Override
    protected void onCreate(Bundle saved) {
        setTheme(ThemeHelper.themeRes(this));
        super.onCreate(saved);
        LocaleHelper.applyDirection(this);
        ThemeHelper.applySystemBars(this);
        store = new ProjectStore(this);

        Kept k = (Kept) getLastNonConfigurationInstance();
        if (k != null) {
            project = k.project;
            shelf = k.shelf;
            tab = k.tab;
            selectedId = k.selectedId;
            effectsOpen = k.effectsOpen;
            musicOpen = k.musicOpen;
            undoStack = k.undo;
            redoStack = k.redo;
            removedAudio = k.removedAudio;
            preview = k.preview;
            timeline = k.timeline;
        } else {
            String id = getIntent().getStringExtra(MainActivity.EXTRA_PROJECT_ID);
            if (id != null) project = store.load(id);
            if (project == null) {
                project = new Project();
                String name = getIntent().getStringExtra(MainActivity.EXTRA_PROJECT_NAME);
                if (name != null && !name.isEmpty()) project.name = name;
                store.save(project);
            }
        }
        build();
        Settings.reopen(this);
    }

    /** The screen was turned or resized: the panels get their places for the new size. */
    @Override
    public void onConfigurationChanged(Configuration to) {
        super.onConfigurationChanged(to);
        build();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (sounds.isRecording()) sounds.stopRecording(); // the microphone never stays open in the background
        pause();
        sounds.stopListening();
        store.save(project);
        ProjectStore.flush(); // Android may end the app at any time from here on
    }

    @Override
    protected void onDestroy() {
        thumbs.close();
        sounds.close();
        if (isFinishing()) store.deleteUnusedFiles(removedAudio);
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (!imports.onResult(request, result, data)) exports.onResult(request, result, data);
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        boolean given = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (request == Sounds.ASK_MICROPHONE) sounds.onPermission(given);
        else exports.onPermission(request, given);
    }

    // ---------- Layout ----------

    /** Below this width the panels are under each other, and the tools of the dock are always in reach. */
    private static final int ROOMY = 1280, WIDE = 1024, TABLET = 700;
    /** A screen as low as this can't show the preview all the time: it scrolls with the rest. */
    private static final int LOW = 640;

    private void build() {
        final PreviewView oldPreview = preview;
        final TimelineView oldTimeline = timeline;
        if (oldPreview != null) oldPreview.pause();
        Configuration screen = getResources().getConfiguration();
        final boolean wide = screen.screenWidthDp >= WIDE, tablet = screen.screenWidthDp >= TABLET;
        Tokens t = Tokens.of(this);

        final LinearLayout root = new LinearLayout(this) {
            @Override
            protected void onMeasure(int w, int h) {
                if (!wide) {
                    float room = MeasureSpec.getSize(h) / getResources().getDisplayMetrics().density;
                    stage.getLayoutParams().height = Ui.dp(getContext(), Math.max(150, Math.min(room - 528, room * 0.4f)));
                }
                super.onMeasure(w, h);
            }
        };
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(t.bg);
        root.addView(header(tablet, wide));

        LinearLayout previewPanel = previewPanel(oldPreview, wide);
        View transport = transport(tablet, wide);
        timelinePanel(oldTimeline);
        shelfPanel = new Shelf(this, wide);
        inspector = new Inspector(this, wide);
        dockTabs.clear();

        if (wide) {
            scroll = null;
            int width = screen.screenWidthDp;
            LinearLayout columns = Ui.row(this, 0);
            columns.addView(shelfPanel.view, Ui.size(Ui.dp(this, Math.max(304, Math.min(384, width * 0.25f))), Ui.FILL));
            columns.addView(upright());
            columns.addView(previewPanel, new LinearLayout.LayoutParams(0, Ui.FILL, 1f));
            columns.addView(upright());
            columns.addView(inspector.view, Ui.size(Ui.dp(this, Math.max(328, Math.min(400, width * 0.26f))), Ui.FILL));
            root.addView(columns, new LinearLayout.LayoutParams(Ui.FILL, 0, 1f));
            root.addView(Ui.line(this));
            root.addView(transport);
            root.addView(Ui.line(this));
            root.addView(timeline);
        } else {
            LinearLayout content = Ui.col(this, 0);
            if (screen.screenHeightDp >= LOW) root.addView(previewPanel, Ui.size(Ui.FILL, Ui.WRAP));
            else content.addView(previewPanel, Ui.size(Ui.FILL, Ui.WRAP));
            content.addView(Ui.line(this));
            content.addView(transport);
            content.addView(Ui.line(this));
            content.addView(timeline);
            content.addView(Ui.line(this));
            if (tablet) {
                LinearLayout panels = Ui.row(this, 0);
                panels.setGravity(Gravity.TOP);
                panels.addView(inspector.view, Ui.rest());
                panels.addView(upright());
                panels.addView(shelfPanel.view, Ui.rest());
                content.addView(panels, Ui.size(Ui.FILL, Ui.WRAP));
            } else {
                content.addView(inspector.view, Ui.size(Ui.FILL, Ui.WRAP));
                content.addView(Ui.line(this));
                content.addView(shelfPanel.view, Ui.size(Ui.FILL, Ui.WRAP));
            }
            scroll = new ScrollView(this);
            scroll.addView(content);
            root.addView(scroll, new LinearLayout.LayoutParams(Ui.FILL, 0, 1f));
            root.addView(dock(screen.screenHeightDp <= 480));
        }
        setContentView(root, new ViewGroup.LayoutParams(Ui.FILL, Ui.FILL));

        preview.setProject(shown());
        if (oldPreview != null) preview.seekTo(oldPreview.getTimeMs());
        refreshAll();
        renderShelf();
        syncPlay();
    }

    private View upright() {
        View v = new View(this);
        v.setBackgroundColor(Tokens.of(this).line);
        v.setLayoutParams(Ui.size(Ui.dp(this, 1), Ui.FILL));
        return v;
    }

    private View header(boolean tablet, boolean wide) {
        Tokens t = Tokens.of(this);
        LinearLayout bar = Ui.row(this, 4);
        bar.setPadding(Ui.dp(this, tablet ? 12 : 8), 0, Ui.dp(this, tablet ? 12 : 8), 0);
        bar.setBackground(Ui.edge(this, t.card, Gravity.BOTTOM));
        bar.setLayoutParams(Ui.size(Ui.FILL, Ui.dp(this, Tokens.HEADER)));
        bar.addView(Ui.iconBtn(this, LocaleHelper.isRtl(this) ? R.drawable.ic_arrow_right : R.drawable.ic_arrow_left,
                getString(R.string.projectsBtn), this::finish));
        title = Ui.oneLine(Ui.text(this, "", 15, Ui.BOLD, t.text));
        title.setGravity(Gravity.CENTER_VERTICAL);
        title.setPadding(Ui.dp(this, 6), 0, Ui.dp(this, 6), 0);
        title.setBackground(Ui.press(this, Ui.box(this, 0, Tokens.R_MD), Tokens.R_MD));
        title.setOnClickListener(v -> Sheet.ask(this, getString(R.string.rename), getString(R.string.projectNameLabel), project.name, name -> {
            project.name = name;
            store.save(project);
            title.setText(name);
        }));
        bar.addView(title, new LinearLayout.LayoutParams(0, Ui.dp(this, Tokens.CONTROL), 1f));
        undoButton = Ui.iconBtn(this, R.drawable.ic_undo_2, getString(R.string.undoBtn), this::undo);
        redoButton = Ui.iconBtn(this, R.drawable.ic_redo_2, getString(R.string.redoBtn), this::redo);
        bar.addView(undoButton);
        bar.addView(redoButton);
        if (tablet) {
            View line = new View(this);
            line.setBackgroundColor(t.lineStrong);
            LinearLayout.LayoutParams at = Ui.size(Ui.dp(this, 1), Ui.dp(this, 20));
            at.setMarginStart(Ui.dp(this, 2));
            at.setMarginEnd(Ui.dp(this, 2));
            bar.addView(line, at);
            bar.addView(Settings.themeButton(this));
            bar.addView(Settings.languageButton(this));
        }
        bar.addView(Ui.iconBtn(this, R.drawable.ic_settings, getString(R.string.settingsBtn), () -> {
            pause();
            Settings.open(this);
        }));
        Ui.Btn export = new Ui.Btn(this, Ui.PRIMARY, R.drawable.ic_upload, wide ? getString(R.string.export) : null)
                .named(getString(R.string.export)).tap(exports::open);
        LinearLayout.LayoutParams at = wide ? Ui.size(Ui.WRAP, Ui.WRAP) : Ui.size(Ui.dp(this, 44), Ui.dp(this, Tokens.CONTROL));
        at.setMarginStart(Ui.dp(this, 6));
        bar.addView(export, at);
        return bar;
    }

    private LinearLayout previewPanel(PreviewView old, boolean wide) {
        Tokens t = Tokens.of(this);
        LinearLayout panel = Ui.col(this, 0);
        LinearLayout bar = Ui.bar(this);
        LinearLayout ratio = Ui.row(this, 8);
        ratio.setMinimumHeight(Ui.dp(this, Tokens.CONTROL));
        ratio.setPadding(Ui.dp(this, 8), 0, Ui.dp(this, 8), 0);
        ratio.setBackground(Ui.press(this, Ui.box(this, 0, Tokens.R_MD), Tokens.R_MD));
        ratioSlot = new FrameLayout(this);
        ratio.addView(ratioSlot, Ui.size(Ui.WRAP, Ui.WRAP));
        ratioName = Ui.text(this, "", 13, Ui.MONO, t.text);
        ratio.addView(ratioName, Ui.size(Ui.WRAP, Ui.WRAP));
        ratio.addView(Ui.icon(this, R.drawable.ic_chevron_down, t.text2, 14));
        ratio.setOnClickListener(v -> openRatio());
        bar.addView(ratio, Ui.size(Ui.WRAP, Ui.WRAP));
        fps = Ui.text(this, "", 12, Ui.MONO, t.text2);
        fps.setSingleLine(true);
        bar.addView(fps, Ui.rest());

        preview = new PreviewView(this);
        preview.setRenderer(new TimelineRenderer());
        preview.setOnEnded(this::syncPlay);
        preview.setContentDescription(getString(R.string.previewLabel));
        if (old != null) preview.like(old);
        boolean roomy = getResources().getConfiguration().screenWidthDp >= ROOMY;
        gridButton = new Ui.Btn(this, Ui.GHOST, R.drawable.ic_layout_grid, roomy ? getString(R.string.gridBtn) : null).named(getString(R.string.gridBtn))
                .tap(() -> gridButton.setActive(preview.toggleSafeGrid()));
        compareButton = new Ui.Btn(this, Ui.GHOST, R.drawable.ic_contrast, roomy ? getString(R.string.compareBtn) : null).named(getString(R.string.compareBtn))
                .tap(() -> {
                    boolean on = preview.toggleAbCompareMode();
                    compareButton.setActive(on);
                    toast(getString(on ? R.string.compareOn : R.string.compareOff));
                });
        gridButton.setActive(preview.isShowSafeGrid());
        compareButton.setActive(preview.isAbCompareMode());
        LinearLayout tools = Ui.row(this, 4);
        tools.addView(roomy ? gridButton.wrap() : gridButton);
        tools.addView(roomy ? compareButton.wrap() : compareButton);
        tools.addView(Ui.iconBtn(this, R.drawable.ic_camera, getString(R.string.snapshotBtn), exports::saveFrame));
        bar.addView(tools, Ui.size(Ui.WRAP, Ui.WRAP));
        panel.addView(bar);

        stage = new FrameLayout(this);
        stage.setBackgroundColor(0xFF000000);
        int pad = Ui.dp(this, wide ? 12 : 8);
        stage.setPadding(pad, pad, pad, pad);
        stage.addView(preview, new FrameLayout.LayoutParams(Ui.FILL, Ui.FILL));
        preview.setOnTouchListener(this::onPreviewTouch);
        FrameLayout play = new FrameLayout(this) {
            @Override
            protected void onMeasure(int w, int h) {
                int size = Ui.dp(getContext(), Math.max(44, Math.min(56, MeasureSpec.getSize(h) / getResources().getDisplayMetrics().density * 0.25f)));
                super.onMeasure(MeasureSpec.makeMeasureSpec(size, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(size, MeasureSpec.EXACTLY));
            }
        };
        play.setBackground(Ui.press(this, Ui.box(this, 0xB808080A, 28, 1, 0x66FFFFFF), 28));
        play.addView(Ui.icon(this, R.drawable.ic_play_filled, 0xFFFFFFFF, 18), new FrameLayout.LayoutParams(Ui.dp(this, 18), Ui.dp(this, 18), Gravity.CENTER));
        play.setContentDescription(getString(R.string.playPause));
        play.setOnClickListener(v -> togglePlay());
        playOverlay = play;
        FrameLayout.LayoutParams at = new FrameLayout.LayoutParams(Ui.WRAP, Ui.FILL, Gravity.END);
        int room = Ui.dp(this, 12) - pad;
        at.setMargins(room, room, room, room);
        meter = new VuMeter(this, preview);
        stage.addView(meter, at);
        stage.addView(play, new FrameLayout.LayoutParams(Ui.FILL, Ui.FILL, Gravity.CENTER));
        panel.addView(stage, wide ? new LinearLayout.LayoutParams(Ui.FILL, 0, 1f) : Ui.size(Ui.FILL, Ui.dp(this, 300)));
        return panel;
    }

    private Ui.Btn tool(int icon, int name, String label, Runnable tap) {
        Ui.Btn b = new Ui.Btn(this, Ui.GHOST, icon, label).named(getString(name)).tap(tap);
        return label == null ? b : b.narrow().wrap();
    }

    private View transport(boolean tablet, boolean wide) {
        Tokens t = Tokens.of(this);
        boolean roomy = getResources().getConfiguration().screenWidthDp >= ROOMY;
        boolean small = getResources().getConfiguration().screenWidthDp < 380;
        LinearLayout play = Ui.row(this, small ? 0 : tablet ? 2 : 4);
        play.setLayoutDirection(View.LAYOUT_DIRECTION_LTR); // time runs from left to right in every language
        LinearLayout time = Ui.row(this, 4);
        time.setPadding(Ui.dp(this, 4), 0, Ui.dp(this, 4), 0);
        timeNow = Ui.text(this, "", 13, Ui.MONO, t.text);
        timeNow.setSingleLine(true);
        timeTotal = Ui.text(this, "", 13, Ui.MONO, t.text2);
        timeTotal.setSingleLine(true);
        time.addView(timeNow, Ui.size(Ui.WRAP, Ui.WRAP));
        if (getResources().getConfiguration().screenWidthDp >= 350) {
            time.addView(Ui.text(this, "/", 13, Ui.MONO, t.text2), Ui.size(Ui.WRAP, Ui.WRAP));
            time.addView(timeTotal, Ui.size(Ui.WRAP, Ui.WRAP));
        }
        if (!tablet) play.addView(time, Ui.rest());
        play.addView(tool(R.drawable.ic_skip_back, R.string.toStart, null, () -> seek(0)));
        play.addView(tool(R.drawable.ic_chevron_left, R.string.stepBack, null, () -> seek(preview.getTimeMs() - 200)));
        playButton = new Ui.Btn(this, Ui.PLAY, R.drawable.ic_play_filled, null).named(getString(R.string.playPause)).tap(this::togglePlay);
        play.addView(playButton, Ui.size(Ui.dp(this, tablet || small ? 48 : 52), Ui.dp(this, Tokens.CONTROL)));
        play.addView(tool(R.drawable.ic_chevron_right, R.string.stepFwd, null, () -> seek(preview.getTimeMs() + 200)));
        loopButton = tool(R.drawable.ic_repeat, R.string.loopBtn, null, () -> loopButton.setActive(preview.toggleLoopPlayback()));
        loopButton.setActive(preview.isLoopPlayback());
        play.addView(loopButton);
        if (tablet) play.addView(time);

        View[] edit = {
                tool(R.drawable.ic_scissors, R.string.split, wide ? getString(R.string.split) : null, this::splitSelected),
                tool(R.drawable.ic_copy, R.string.duplicate, roomy ? getString(R.string.duplicate) : null, this::duplicateSelected),
                tool(R.drawable.ic_flag, R.string.marker, roomy ? getString(R.string.marker) : null, this::addMarker),
                tool(R.drawable.ic_trash_2, R.string.delete, wide ? getString(R.string.delete) : null, this::deleteSelected)};
        ((Ui.Btn) edit[3]).setKind(Ui.DANGER);
        LinearLayout tools = Ui.row(this, tablet ? 2 : 0);
        for (int i = 0; i < edit.length; i++) {
            if (i > 0 && !tablet) tools.addView(new View(this), new LinearLayout.LayoutParams(0, 1, 1f));
            tools.addView(edit[i]);
        }

        LinearLayout look = Ui.row(this, tablet ? 2 : 4);
        look.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
        snapButton = tool(R.drawable.ic_magnet, R.string.snap, wide ? getString(R.string.snap) : null, () -> {
            timeline.setSnapping(!timeline.isSnapping());
            snapButton.setActive(timeline.isSnapping());
        });
        look.addView(snapButton);
        look.addView(tool(R.drawable.ic_zoom_out, R.string.zoomOut, null, () -> timeline.zoomBy(0.78f)));
        look.addView(tool(R.drawable.ic_move_horizontal, R.string.fit, roomy ? getString(R.string.fit) : null, () -> timeline.fit()));
        look.addView(tool(R.drawable.ic_zoom_in, R.string.zoomIn, null, () -> timeline.zoomBy(1.28f)));

        LinearLayout all;
        if (tablet) {
            all = Ui.row(this, 8);
            all.addView(tools, Ui.rest());
            all.addView(play, Ui.size(Ui.WRAP, Ui.WRAP));
            all.addView(look, Ui.rest());
            all.setPadding(Ui.dp(this, 8), Ui.dp(this, 4), Ui.dp(this, 8), Ui.dp(this, 4));
        } else {
            all = Ui.col(this, 4);
            LinearLayout second = Ui.row(this, 4);
            second.addView(tools, Ui.rest());
            second.addView(look, Ui.size(Ui.WRAP, Ui.WRAP));
            all.addView(play, Ui.size(Ui.FILL, Ui.WRAP));
            all.addView(second, Ui.size(Ui.FILL, Ui.WRAP));
            all.setPadding(Ui.dp(this, 6), Ui.dp(this, 6), Ui.dp(this, 6), Ui.dp(this, 6));
        }
        all.setBackgroundColor(t.card);
        all.setLayoutParams(Ui.size(Ui.FILL, Ui.WRAP));
        return all;
    }

    private View dock(boolean low) {
        LinearLayout bar = Ui.row(this, 0);
        bar.setPadding(Ui.dp(this, 4), Ui.dp(this, 4), Ui.dp(this, 4), Ui.dp(this, 4));
        bar.setBackground(Ui.edge(this, Tokens.of(this).card, Gravity.TOP));
        for (int i = 0; i < Shelf.PARTS.length; i++) {
            final String part = Shelf.PARTS[i];
            LinearLayout b = Inspector.tab(this, Shelf.ICONS[i], getString(Shelf.TABS[i]), false, Tokens.R_MD, () -> {
                openShelf(part);
                scroll.post(() -> scroll.smoothScrollTo(0, topIn(shelfPanel.view)));
            });
            b.setMinimumWidth(0);
            b.setPadding(Ui.dp(this, 2), 0, Ui.dp(this, 2), 0);
            if (low) b.setOrientation(LinearLayout.HORIZONTAL);
            dockTabs.add(b);
            bar.addView(b, new LinearLayout.LayoutParams(0, Ui.dp(this, low ? 40 : 52), 1f));
        }
        bar.setLayoutParams(Ui.size(Ui.FILL, Ui.WRAP));
        return bar;
    }

    /** How far down a view is in the part that scrolls. */
    private int topIn(View v) {
        int y = 0;
        while (v != scroll && v.getParent() instanceof View) {
            y += v.getTop();
            v = (View) v.getParent();
        }
        return y;
    }

    void openShelf(String part) {
        shelf = part;
        renderShelf();
    }

    void renderShelf() {
        if (shelfPanel == null) return;
        shelfPanel.render();
        for (int i = 0; i < dockTabs.size(); i++) paintDock(dockTabs.get(i), Shelf.PARTS[i].equals(shelf));
    }

    /** The open part has orange, without a surface of its own: the dock is one bar. */
    private void paintDock(LinearLayout b, boolean on) {
        Inspector.paintTab(b, on, Tokens.R_MD);
        b.setBackground(Ui.press(this, Ui.box(this, 0, Tokens.R_MD), Tokens.R_MD));
    }

    private void openRatio() {
        Sheet s = new Sheet(this, getString(R.string.ratioBtn));
        LinearLayout list = Ui.col(this, 8);
        for (int i = 0; i < Names.FORMATS.length; i++) {
            final int w = Names.FORMATS[i][0], h = Names.FORMATS[i][1];
            boolean on = project.outW * h == project.outH * w;
            FrameLayout slot = new FrameLayout(this);
            View shape = Ui.ratioShape(this, w, h, 16, 3, on ? Tokens.of(this).accentText : Tokens.of(this).text);
            slot.addView(shape, new FrameLayout.LayoutParams(shape.getLayoutParams().width, shape.getLayoutParams().height, Gravity.CENTER));
            slot.setLayoutParams(Ui.size(Ui.dp(this, 28), Ui.WRAP));
            list.addView(Ui.pickRow(this, slot, Names.ratio(w, h), true, Names.FORMAT_USES[i], on, () -> {
                s.dismiss();
                if (on) return;
                commit(() -> {
                    project.outW = w;
                    project.outH = h;
                });
                toast(Names.ratio(w, h));
            }));
        }
        s.add(list);
        s.show();
    }

    /** The shortcuts of the web editor, for a keyboard. A text field and a dialog get their keys first. */
    @Override
    public boolean onKeyDown(int key, KeyEvent e) {
        if (e.isAltPressed()) return super.onKeyDown(key, e);
        boolean ctrl = e.isCtrlPressed() || e.isMetaPressed();
        Runnable act = null;
        if (ctrl) {
            if (key == KeyEvent.KEYCODE_Y || key == KeyEvent.KEYCODE_Z && e.isShiftPressed()) act = this::redo;
            else if (key == KeyEvent.KEYCODE_Z) act = this::undo;
        } else if (key == KeyEvent.KEYCODE_SPACE) act = this::togglePlay;
        else if (key == KeyEvent.KEYCODE_S) act = this::splitSelected;
        else if (key == KeyEvent.KEYCODE_D) act = this::duplicateSelected;
        else if (key == KeyEvent.KEYCODE_FORWARD_DEL || key == KeyEvent.KEYCODE_DEL) act = this::deleteSelected;
        else if (key == KeyEvent.KEYCODE_M) act = this::addMarker;
        else if (key == KeyEvent.KEYCODE_DPAD_LEFT) act = () -> seek(preview.getTimeMs() - 100);
        else if (key == KeyEvent.KEYCODE_DPAD_RIGHT) act = () -> seek(preview.getTimeMs() + 100);
        if (act == null) return super.onKeyDown(key, e);
        act.run();
        return true;
    }

    // ---------- What is selected ----------

    /** The clip, text, shape or sound whose panel is open; null in an empty project. */
    Object selected() {
        return find(selectedId);
    }

    private Object find(String id) {
        if (id == null) return null;
        for (Clip c : project.clips) if (c != null && id.equals(c.id)) return c;
        for (TextLayer t : project.textLayers) if (t != null && id.equals(t.id)) return t;
        for (ShapeLayer s : project.shapes) if (s != null && id.equals(s.id)) return s;
        for (AudioClip a : project.audioTracks) if (a != null && id.equals(a.id)) return a;
        return null;
    }

    private static String idOf(Object o) {
        return o instanceof Clip ? ((Clip) o).id : o instanceof TextLayer ? ((TextLayer) o).id : o instanceof ShapeLayer ? ((ShapeLayer) o).id
                : o instanceof AudioClip ? ((AudioClip) o).id : null;
    }

    /** Selects something as part of a change; {@link #commit} shows it. */
    void choose(Object o) {
        selectedId = idOf(o);
    }

    /** The moment inside a clip that the playhead is at, or the nearest one. */
    long timeIn(Clip c) {
        return Math.max(0, Math.min(c.durationMs, preview.getTimeMs() - c.startMs));
    }

    void select(Object o) {
        choose(o);
        showSelection();
        inspector.render();
        if (shelf.equals("filters")) renderShelf();
    }

    /** There is always something selected, so that its tools are always in reach. */
    private void keepSelection() {
        if (selected() != null) return;
        Object first = null;
        for (List<?> all : new List<?>[]{project.clips, project.textLayers, project.shapes, project.audioTracks}) {
            for (Object o : all) if (first == null && o != null) first = o;
        }
        choose(first);
    }

    private void showSelection() {
        Object now = selected();
        timeline.setSelectedClipId(now instanceof Clip ? selectedId : null);
        timeline.setSelectedTextId(now instanceof TextLayer ? selectedId : null);
        timeline.setSelectedShapeId(now instanceof ShapeLayer ? selectedId : null);
        timeline.setSelectedAudioId(now instanceof AudioClip ? selectedId : null);
        preview.setSelectedOverlay(now instanceof TextLayer ? selectedId : null, now instanceof ShapeLayer ? selectedId : null);
    }

    // ---------- Changes ----------

    /** One change that Undo takes back. */
    void commit(Runnable change) {
        pushUndo();
        change.run();
        store.save(project);
        refreshAll();
    }

    void pushUndo() {
        undoStack.push(project.toJsonString());
        while (undoStack.size() > 50) undoStack.removeLast();
        redoStack.clear();
        paintUndo();
    }

    private void paintUndo() {
        undoButton.setAlpha(undoStack.isEmpty() ? 0.45f : 1);
        redoButton.setAlpha(redoStack.isEmpty() ? 0.45f : 1);
    }

    private void undo() {
        step(undoStack, redoStack, R.string.nothingToUndo, R.string.undone);
    }

    private void redo() {
        step(redoStack, undoStack, R.string.nothingToRedo, R.string.redone);
    }

    private void step(ArrayDeque<String> from, ArrayDeque<String> to, int nothing, int done) {
        Project p = from.isEmpty() ? null : Project.fromJsonString(from.pop());
        if (p == null) {
            toast(getString(nothing));
            return;
        }
        to.push(project.toJsonString());
        project = p;
        store.save(project);
        refreshAll();
        toast(getString(done));
    }

    /** A slider moved: everything but the panel it is in follows. */
    void changed() {
        store.save(project);
        timeline.setProject(project);
        drawAgain();
        showTime();
    }

    private void drawAgain() {
        preview.updateProject(shown());
        preview.invalidate();
    }

    void refreshAll() {
        keepSelection();
        title.setText(project.name);
        fps.setText(project.fps + " fps");
        ratioName.setText(Names.ratio(project.outW, project.outH));
        ((View) ratioName.getParent()).setContentDescription(getString(R.string.ratioBtn) + ": " + ratioName.getText());
        ratioSlot.removeAllViews();
        ratioSlot.addView(Ui.ratioShape(this, project.outW, project.outH, 16, 3, Tokens.of(this).text));
        paintUndo();
        timeline.setProject(project);
        drawAgain();
        showSelection();
        inspector.render();
        if (shelf.equals("filters")) renderShelf();
        showTime();
    }

    /**
     * The project without its hidden tracks, for the preview and the export. A layer that can't be seen
     * keeps it as long as before.
     */
    Project shown() {
        boolean video = timeline.isHidden(TimelineView.VIDEO), text = timeline.isHidden(TimelineView.TEXT),
                shape = timeline.isHidden(TimelineView.SHAPE), audio = timeline.isHidden(TimelineView.AUDIO);
        if (!video && !text && !shape && !audio) return project;
        if (partly == null) partly = new Project();
        partly.id = project.id;
        partly.name = project.name;
        partly.outW = project.outW;
        partly.outH = project.outH;
        partly.fps = project.fps;
        List<Clip> clips = new ArrayList<>();
        for (Clip c : project.clips) {
            if (video || c == null) continue;
            Clip one = c;
            if (audio && !c.muted) {
                one = c.copy();
                one.id = c.id;
                one.muted = true;
            }
            clips.add(one);
        }
        partly.clips = clips;
        partly.textLayers = text ? new ArrayList<>() : new ArrayList<>(project.textLayers);
        partly.audioTracks = audio ? new ArrayList<>() : new ArrayList<>(project.audioTracks);
        partly.shapes = shape ? new ArrayList<>() : new ArrayList<>(project.shapes);
        ShapeLayer length = new ShapeLayer();
        length.color = 0;
        length.size = 0;
        length.startMs = 0;
        length.durationMs = project.videoDurationMs();
        partly.shapes.add(length);
        return partly;
    }

    /** How long a video or sound file is; 0 if that can't be told. */
    long sourceMs(String src) {
        if (src == null || src.isEmpty()) return 0;
        if (BuiltIn.is(src)) return BuiltIn.ms(src);
        Long known = sourceMs.get(src);
        if (known == null) sourceMs.put(src, known = files.probeVideoDuration(src));
        return known;
    }

    long lengthOf(AudioClip a) {
        return a.durationMs > 0 ? a.durationMs : Math.max(0, sourceMs(a.src) - a.srcOffsetMs);
    }

    long audioEnd() {
        long end = 0;
        for (AudioClip a : project.audioTracks) if (a != null) end = Math.max(end, a.startMs + lengthOf(a));
        return end;
    }

    /** Cuts the selected clip or sound at the playhead, or in the middle if the playhead isn't on it. */
    void splitSelected() {
        long at = preview.getTimeMs();
        if (selected() instanceof AudioClip) {
            splitAudio((AudioClip) selected(), at);
            return;
        }
        Clip c = selected() instanceof Clip ? (Clip) selected() : null;
        for (Clip o : project.clips) {
            if (c == null && o != null && !o.pip && at > o.startMs + 200 && at < o.endMs() - 200) c = o;
        }
        if (c == null) {
            toast(getString(R.string.selectClipToSplit));
            return;
        }
        final Clip first = c, second = c.copy();
        final long cut = at - c.startMs <= 300 || at - c.startMs >= c.durationMs - 300 ? c.durationMs / 2 : at - c.startMs;
        commit(() -> {
            long rest = first.durationMs - cut;
            // Each part keeps its own piece of the file and of the movement. Backwards, the second part shows the earlier piece.
            second.sliceKeyframes(cut, first.durationMs);
            first.sliceKeyframes(0, cut);
            boolean video = "video".equals(first.type) && !first.freezeFrame;
            if (video && first.reversed) first.trimEnd(rest);
            else if (video) second.srcStartMs += Math.round(cut * (first.speed > 0 ? first.speed : 1));
            second.durationMs = rest;
            second.startMs = first.startMs + cut;
            second.transitionIn = "none";
            first.durationMs = cut;
            project.clips.add(project.clips.indexOf(first) + 1, second);
            project.relayoutClips();
            choose(second);
        });
        toast(getString(R.string.split) + " \u2713");
    }

    private void splitAudio(AudioClip a, long at) {
        long length = lengthOf(a);
        if (length < 1000) {
            toast(getString(R.string.cannotSplit));
            return;
        }
        long local = at - a.startMs, cut = local <= 200 || local >= length - 200 ? length / 2 : local;
        commit(() -> {
            AudioClip second = a.copy();
            second.startMs = a.startMs + cut;
            second.durationMs = length - cut;
            second.srcOffsetMs = a.srcOffsetMs + cut;
            second.fadeInMs = 0;
            a.durationMs = cut;
            a.fadeOutMs = 0;
            project.audioTracks.add(project.audioTracks.indexOf(a) + 1, second);
            choose(second);
        });
        toast(getString(R.string.split) + " \u2713");
    }

    void duplicateSelected() {
        final Object now = selected();
        if (now == null) return;
        commit(() -> {
            if (now instanceof Clip) {
                Clip c = (Clip) now, copy = c.copy();
                if (c.pip) copy.startMs = c.endMs();
                project.clips.add(project.clips.indexOf(c) + 1, copy);
                project.relayoutClips();
                choose(copy);
            } else if (now instanceof AudioClip) {
                AudioClip a = (AudioClip) now, copy = a.copy();
                copy.startMs += lengthOf(a);
                project.audioTracks.add(copy);
                choose(copy);
            } else if (now instanceof TextLayer) {
                TextLayer copy = ((TextLayer) now).copy();
                copy.startMs += 500;
                project.textLayers.add(copy);
                choose(copy);
            } else {
                ShapeLayer copy = ((ShapeLayer) now).copy();
                copy.startMs += 500;
                project.shapes.add(copy);
                choose(copy);
            }
        });
        toast(getString(R.string.duplicate) + " \u2713");
    }

    private void deleteSelected() {
        final Object now = selected();
        if (now == null) return;
        if (now instanceof Clip && project.clips.size() <= 1) {
            toast(getString(R.string.keepOneClip));
            return;
        }
        commit(() -> {
            if (now instanceof AudioClip && ((AudioClip) now).src != null) removedAudio.add(((AudioClip) now).src); // the file stays for Undo
            project.clips.remove(now);
            project.textLayers.remove(now);
            project.shapes.remove(now);
            project.audioTracks.remove(now);
            project.relayoutClips();
            choose(null);
        });
        toast(getString(R.string.delete) + " \u2713");
    }

    private void addMarker() {
        final long at = preview.getTimeMs();
        commit(() -> {
            project.markers.add(at);
            Collections.sort(project.markers);
        });
        toast(getString(R.string.marker) + " \u2713");
    }

    /** Makes the clips longer until they last as long as the sound. */
    void fitClipsToAudio() {
        long sound = audioEnd(), video = project.videoDurationMs();
        if (project.clips.isEmpty()) toast("Add clips first");
        else if (sound <= 0) toast("Add audio first");
        else if (sound <= video) toast("Video already covers the audio");
        else {
            commit(() -> {
                for (Clip c : project.clips) c.durationMs = Math.max(500, Math.round(c.durationMs * (double) sound / video));
                project.relayoutClips();
            });
            toast(getString(R.string.fitVideoToAudio) + " \u2713");
        }
    }

    // ---------- Timeline ----------

    private void timelinePanel(TimelineView old) {
        timeline = new TimelineView(this);
        if (old != null) timeline.like(old);
        timeline.setTimeSource(preview);
        timeline.setThumbProvider(thumbs::frameFor);
        snapButton.setActive(timeline.isSnapping());
        timeline.setListener(new TimelineView.TimelineListener() {
            @Override
            public void onSeek(long ms) {
                preview.seekTo(ms);
                syncPlay();
            }

            @Override
            public void onScrubStart() {
                pause();
            }

            @Override
            public void onClipTap(Clip c) {
                select(c);
            }

            @Override
            public void onAudioTap(AudioClip a) {
                select(a);
            }

            @Override
            public void onTextTap(TextLayer t) {
                select(t);
            }

            @Override
            public void onShapeTap(ShapeLayer s) {
                select(s);
            }

            @Override
            public void onTransitionTap(Clip c) {
                tab = "transition";
                select(c);
            }

            @Override
            public void onAddMedia() {
                imports.pickMedia();
            }

            @Override
            public void onTracksChanged() {
                drawAgain();
            }

            @Override
            public void onBlockDragStart(Object target) {
                pushUndo();
                choose(target);
                showSelection();
            }

            @Override
            public void onBlockDrag(Object target, int edge, long start, long duration, long offset) {
                start = Math.max(0, start);
                duration = Math.max(500, duration);
                if (target instanceof Clip) {
                    Clip c = (Clip) target;
                    if (edge != 0) {
                        c.srcStartMs = Math.max(0, offset);
                        c.durationMs = duration;
                        project.relayoutClips();
                    } else if (c.pip) c.startMs = start;
                } else if (target instanceof AudioClip) {
                    AudioClip a = (AudioClip) target;
                    if (edge <= 0) a.startMs = start;
                    if (edge != 0) a.durationMs = duration;
                    if (edge < 0) a.srcOffsetMs = Math.max(0, offset);
                } else if (target instanceof TextLayer) {
                    TextLayer t = (TextLayer) target;
                    if (edge <= 0) t.startMs = start;
                    if (edge != 0) t.durationMs = duration;
                } else if (target instanceof ShapeLayer) {
                    ShapeLayer s = (ShapeLayer) target;
                    if (edge <= 0) s.startMs = start;
                    if (edge != 0) s.durationMs = duration;
                }
                timeline.setProject(project);
                drawAgain();
                showTime();
            }

            @Override
            public void onBlockDragEnd() {
                store.save(project);
                refreshAll();
            }

            @Override
            public void onVideoReorder(Clip clip, long dropMs) {
                // It goes before the first clip whose middle is further on than where it was dropped.
                Clip before = null;
                for (Clip c : project.clips) {
                    if (before == null && c != null && !c.pip && c != clip && dropMs < c.startMs + c.durationMs / 2) before = c;
                }
                project.clips.remove(clip);
                if (before == null) project.clips.add(clip);
                else project.clips.add(project.clips.indexOf(before), clip);
                project.relayoutClips();
            }

            @Override
            public long probeNaturalMs(Object target) {
                return target instanceof AudioClip ? sourceMs(((AudioClip) target).src) : target instanceof Clip ? sourceMs(((Clip) target).src) : 0;
            }
        });
    }

    // ---------- Preview ----------

    private float touchX, touchY;
    private Object touched;
    private boolean dragging, movingCurtain;

    private boolean onPreviewTouch(View v, MotionEvent e) {
        RectF video = preview.getVideoBounds();
        float x = Math.max(0, Math.min(1, (e.getX() - video.left) / video.width())), y = Math.max(0, Math.min(1, (e.getY() - video.top) / video.height()));
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                touchX = e.getX();
                touchY = e.getY();
                dragging = false;
                movingCurtain = preview.isAbCompareMode() && Math.abs(x - preview.getAbSplitRatio()) < 0.1f;
                touched = movingCurtain ? null : layerAt(x, y);
                if (movingCurtain || touched != null) v.getParent().requestDisallowInterceptTouchEvent(true);
                return true;
            case MotionEvent.ACTION_MOVE:
                if (movingCurtain) preview.setAbSplitRatio(x);
                if (touched == null) return true;
                if (!dragging && Math.hypot(e.getX() - touchX, e.getY() - touchY) > ViewConfiguration.get(this).getScaledTouchSlop()) {
                    dragging = true;
                    pushUndo();
                    if (touched != selected()) select(touched);
                }
                if (dragging) move(touched, x, y);
                return true;
            case MotionEvent.ACTION_UP:
                if (!dragging && !movingCurtain) {
                    if (touched != null) select(touched);
                    else togglePlay();
                }
                // fall through
            case MotionEvent.ACTION_CANCEL:
                preview.setSnapGuides(false, false);
                if (dragging) {
                    store.save(project);
                    refreshAll();
                }
                dragging = movingCurtain = false;
                touched = null;
                return true;
            default:
                return true;
        }
    }

    /** Puts a layer's middle where the finger is; near the middle of the picture it snaps to it. */
    private void move(Object layer, float x, float y) {
        boolean middleX = Math.abs(x - 0.5f) < 0.035f, middleY = Math.abs(y - 0.5f) < 0.035f;
        x = middleX ? 0.5f : Math.max(0.05f, Math.min(0.95f, x));
        y = middleY ? 0.5f : Math.max(0.05f, Math.min(0.95f, y));
        preview.setSnapGuides(middleX, middleY);
        if (layer instanceof TextLayer) {
            ((TextLayer) layer).posX = x;
            ((TextLayer) layer).posY = y;
        } else {
            ((ShapeLayer) layer).posX = x;
            ((ShapeLayer) layer).posY = y;
        }
        preview.invalidate();
    }

    /** The text or shape that can be seen at a place of the picture (0 to 1). */
    private Object layerAt(float x, float y) {
        long now = preview.getTimeMs();
        if (!timeline.isHidden(TimelineView.TEXT)) {
            for (int i = project.textLayers.size() - 1; i >= 0; i--) {
                TextLayer t = project.textLayers.get(i);
                if (t != null && now >= t.startMs && now <= t.endMs() && preview.isOnText(t, x, y)) return t;
            }
        }
        if (!timeline.isHidden(TimelineView.SHAPE)) {
            for (int i = project.shapes.size() - 1; i >= 0; i--) {
                ShapeLayer s = project.shapes.get(i);
                float reach = s == null ? 0 : s.size / 2 + 0.05f;
                if (s != null && now >= s.startMs && now <= s.endMs() && Math.abs(x - s.posX) < reach && Math.abs(y - s.posY) < reach) return s;
            }
        }
        return null;
    }

    // ---------- Playback ----------

    void play() {
        sounds.stopListening();
        preview.play();
        syncPlay();
    }

    void pause() {
        if (preview == null) return;
        preview.pause();
        syncPlay();
    }

    private void togglePlay() {
        if (sounds.isRecording()) sounds.stopRecording(); // it plays along
        else if (preview.isPlaying()) pause();
        else play();
    }

    private void seek(long ms) {
        preview.seekTo(ms);
        syncPlay();
    }

    private final Runnable clock = new Runnable() {
        @Override
        public void run() {
            showTime();
            if (preview.isPlaying()) preview.postDelayed(this, 50);
        }
    };

    /** Playback began or ended, or the playhead was moved. */
    void syncPlay() {
        boolean on = preview.isPlaying();
        if (!on && sounds.isRecording() && preview.getTimeMs() >= project.videoDurationMs()) sounds.stopRecording(); // the video is over
        playButton.setIcon(on ? R.drawable.ic_pause_filled : R.drawable.ic_play_filled);
        playOverlay.setVisibility(on ? View.GONE : View.VISIBLE);
        timeline.sync();
        meter.invalidate();
        preview.removeCallbacks(clock);
        clock.run();
        preview.removeCallbacks(followMovement);
        if (!on) preview.postDelayed(followMovement, 80);
    }

    private long movementShown = -1;
    /** The sliders of a clip that moves show where it is at the playhead. */
    private final Runnable followMovement = () -> {
        Clip c = selected() instanceof Clip ? (Clip) selected() : null;
        if (c == null || c.keyframes.isEmpty() || !(tab.equals("transform") || tab.equals("adjust")) || movementShown == preview.getTimeMs()) return;
        movementShown = preview.getTimeMs();
        inspector.render();
    };

    private void showTime() {
        timeNow.setText(Names.time(preview.getTimeMs()));
        timeTotal.setText(Names.time(project.videoDurationMs()));
    }

    // ---------- Messages ----------

    String tr(String s) {
        return UiText.tr(this, s);
    }

    void toast(String s) {
        Ui.toast(this, tr(s));
    }
}
