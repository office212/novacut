package com.novacut.mobile.ui;

import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.novacut.mobile.R;
import com.novacut.mobile.audio.Beats;
import com.novacut.mobile.audio.BuiltIn;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.ShapeLayer;
import com.novacut.mobile.models.TextLayer;
import com.novacut.mobile.render.TimelineRenderer;

/** The panel that changes what is selected. The same as app/js/inspector.js, but for what only the browser can do. */
final class Inspector {
    private static final int[] TEXT_COLORS = {0xFFFFFFFF, 0xFFFFD60A, 0xFFFF6B35, 0xFF6366F1, 0xFF10B981, 0xFFEF4444, 0xFF000000};
    private static final int[] BACKGROUNDS = {0, 0xFF000000, 0xFFFFFFFF, 0xFF6366F1, 0xFFFF6B35, 0xFF0F172A};
    private static final int[] SHAPE_COLORS = {0xFF6366F1, 0xFFFF6B35, 0xFFEF4444, 0xFF10B981, 0xFFFFD60A, 0xFFFFFFFF};
    private static final double[] SPEEDS = {0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4};
    /** One-tap grades: filter, brightness, contrast, saturation, warmth. */
    private static final Object[][] GRADES = {{"none", 0f, 1f, 1f, 0f}, {"warm", -0.1f, 1.1f, 0.9f, 0.2f}, {"vivid", 0.05f, 1.2f, 1.4f, 0f},
            {"cool", -0.15f, 0.9f, 0.7f, 0f}, {"bw", 0f, 1.1f, 0f, 0f}};

    final LinearLayout view;
    private final EditorActivity ed;
    private final boolean wide;
    private final ImageView icon;
    private final TextView title, badge;
    private final LinearLayout main;
    private LinearLayout body;
    private Object shown;

    /** @param wide next to the preview, with its tabs in a column */
    Inspector(EditorActivity activity, boolean wide) {
        ed = activity;
        this.wide = wide;
        Tokens t = Tokens.of(ed);
        view = Ui.col(ed, 0);
        view.setBackgroundColor(t.card);
        LinearLayout bar = Ui.bar(ed);
        icon = Ui.icon(ed, R.drawable.ic_film, t.accentText, 16);
        bar.addView(icon);
        title = Ui.oneLine(Ui.text(ed, "", 13, Ui.BOLD, t.text));
        bar.addView(title, Ui.rest());
        badge = Ui.text(ed, "", 12, Ui.MONO, t.text2);
        bar.addView(badge, Ui.size(Ui.WRAP, Ui.WRAP));
        view.addView(bar);
        main = wide ? Ui.row(ed, 0) : Ui.col(ed, 0);
        main.setGravity(Gravity.TOP);
        view.addView(main, wide ? new LinearLayout.LayoutParams(Ui.FILL, 0, 1f) : Ui.size(Ui.FILL, Ui.WRAP));
    }

    void render() {
        Object now = ed.selected();
        int scrolled = wide && now == shown && body != null ? ((View) body.getParent()).getScrollY() : 0;
        shown = now;
        view.setVisibility(now == null && !wide ? View.GONE : View.VISIBLE);
        main.removeAllViews();
        body = Ui.panelBody(ed);
        if (now == null) {
            head(R.drawable.ic_sparkles, ed.getString(R.string.shelfMedia), "");
            return;
        }
        View tabs = now instanceof Clip ? tabs() : null;
        if (wide) {
            ScrollView scroll = new ScrollView(ed);
            scroll.addView(body);
            main.addView(scroll, new LinearLayout.LayoutParams(0, Ui.FILL, 1f));
            if (tabs != null) main.addView(tabs, Ui.size(Ui.dp(ed, 80), Ui.FILL));
            scroll.post(() -> scroll.scrollTo(0, scrolled));
        } else {
            if (tabs != null) main.addView(tabs, Ui.size(Ui.FILL, Ui.WRAP));
            main.addView(body, Ui.size(Ui.FILL, Ui.WRAP));
        }
        if (now instanceof Clip) clip((Clip) now);
        else if (now instanceof TextLayer) text((TextLayer) now);
        else if (now instanceof ShapeLayer) shape((ShapeLayer) now);
        else if (now instanceof AudioClip) audio((AudioClip) now);
    }

    private void head(int icon, String title, String badge) {
        this.icon.setImageDrawable(ed.getDrawable(icon).mutate());
        this.title.setText(title);
        this.badge.setText(badge);
    }

    // ---------- Parts of the panel ----------

    private void add(View v) {
        body.addView(v, Ui.size(Ui.FILL, Ui.WRAP));
    }

    private void section(int name) {
        add(Ui.section(ed, ed.getString(name)));
    }

    private Ui.Slider slider(String name, float min, float max, float step, float rest, float now, String unit, Ui.Change change) {
        Ui.Slider s = new Ui.Slider(ed, name, min, max, step, rest, now, v -> Names.number(v) + unit, ed::pushUndo, v -> {
            change.to(v);
            ed.changed();
        });
        add(s);
        return s;
    }

    private Ui.Slider slider(int name, float min, float max, float step, float rest, float now, String unit, Ui.Change change) {
        return slider(ed.getString(name), min, max, step, rest, now, unit, change);
    }

    private interface Name {
        String of(String id);
    }

    /** A row of choices by their ids. */
    private void choices(String[] ids, String now, Name name, java.util.function.Consumer<String> pick) {
        String[] names = new String[ids.length];
        int at = 0;
        for (int i = 0; i < ids.length; i++) {
            names[i] = name.of(ids[i]);
            if (ids[i].equals(now)) at = i;
        }
        add(Ui.seg(ed, names, at, i -> ed.commit(() -> pick.accept(ids[i]))));
    }

    // ---------- Clips ----------

    private static final String[] TABS = {"filter", "adjust", "trim", "transform", "transition", "speed", "effects"};
    private static final int[] TAB_ICONS = {R.drawable.ic_palette, R.drawable.ic_sliders_horizontal, R.drawable.ic_scissors, R.drawable.ic_move,
            R.drawable.ic_blend, R.drawable.ic_gauge, R.drawable.ic_wand_sparkles};
    private static final int[] TAB_NAMES = {R.string.tabFilter, R.string.tabAdjust, R.string.tabTrim, R.string.tabTransform,
            R.string.tabTransition, R.string.tabSpeed, R.string.tabEffects};

    private View tabs() {
        LinearLayout row = wide ? Ui.col(ed, 2) : Ui.row(ed, 0);
        int pad = Ui.dp(ed, wide ? 6 : 4);
        row.setPadding(pad, wide ? pad : 0, pad, wide ? pad : 0);
        View open = null;
        for (int i = 0; i < TABS.length; i++) {
            final String id = TABS[i];
            boolean on = id.equals(ed.tab);
            LinearLayout b = tab(ed, TAB_ICONS[i], ed.getString(TAB_NAMES[i]), on, wide ? Tokens.R_MD : 0, () -> {
                ed.tab = id;
                render();
            });
            row.addView(wide ? standing(b) : b, wide ? Ui.size(Ui.FILL, Ui.WRAP) : new LinearLayout.LayoutParams(Ui.WRAP, Ui.dp(ed, 52), 1f));
            if (on) open = b;
        }
        if (wide) {
            ScrollView s = new ScrollView(ed);
            s.setVerticalScrollBarEnabled(false);
            s.addView(row);
            return s;
        }
        HorizontalScrollView s = Ui.sideways(ed, row);
        s.setBackground(Ui.edge(ed, Tokens.of(ed).card, Gravity.BOTTOM));
        final View to = open;
        // Keep the open tab in view.
        s.addOnLayoutChangeListener(new View.OnLayoutChangeListener() {
            @Override
            public void onLayoutChange(View v, int l, int t, int r, int b, int ol, int ot, int or, int ob) {
                s.removeOnLayoutChangeListener(this);
                if (to != null) s.scrollTo((to.getLeft() + to.getRight() - (r - l)) / 2, 0);
            }
        });
        return s;
    }

    /** An icon with its name under it: the tabs of this panel, and of the library. */
    static LinearLayout tab(EditorActivity ed, int icon, CharSequence name, boolean on, float radius, Runnable tap) {
        LinearLayout b = Ui.col(ed, 4);
        b.setGravity(Gravity.CENTER);
        b.setMinimumWidth(Ui.dp(ed, 68));
        b.setPadding(Ui.dp(ed, 8), 0, Ui.dp(ed, 8), 0);
        b.addView(Ui.icon(ed, icon, 0, 18));
        TextView t = Ui.oneLine(Ui.lines(Ui.text(ed, name, 12, Ui.MEDIUM, 0), 1.15f));
        b.addView(t, Ui.size(Ui.WRAP, Ui.WRAP));
        b.setContentDescription(name);
        b.setOnClickListener(v -> tap.run());
        paintTab(b, on, radius);
        return b;
    }

    /** For tabs under each other, which all have the same width: a long name goes on two lines. */
    static LinearLayout standing(LinearLayout tab) {
        TextView name = (TextView) tab.getChildAt(1);
        name.setSingleLine(false);
        name.setMaxLines(2);
        name.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        tab.setMinimumWidth(0);
        tab.setMinimumHeight(Ui.dp(tab.getContext(), 52));
        tab.setPadding(Ui.dp(tab.getContext(), 2), Ui.dp(tab.getContext(), 6), Ui.dp(tab.getContext(), 2), Ui.dp(tab.getContext(), 6));
        return tab;
    }

    static void paintTab(LinearLayout b, boolean on, float radius) {
        Tokens t = Tokens.of(b.getContext());
        b.setSelected(on);
        b.setBackground(Ui.press(b.getContext(), Ui.box(b.getContext(), on ? t.accentSoft : 0, radius), radius));
        ((ImageView) b.getChildAt(0)).setColorFilter(on ? t.accentText : t.text2);
        TextView name = (TextView) b.getChildAt(1);
        name.setTextColor(on ? t.text : t.text2);
        name.setTypeface(ThemeHelper.font(on ? Ui.SEMI : Ui.MEDIUM));
    }

    private void clip(Clip c) {
        head(R.drawable.ic_film, Names.clip(ed, c), Names.seconds(c.durationMs));
        switch (ed.tab) {
            case "adjust": adjust(c); break;
            case "trim": trim(c); break;
            case "transform": transform(c); break;
            case "transition": transition(c); break;
            case "speed": speed(c); break;
            case "effects": effects(c); break;
            default: filter(c);
        }
    }

    private void filter(Clip c) {
        add(looks(ed, c, id -> ed.commit(() -> c.filter = id)));
        add(Ui.btn(ed, 0, ed.getString(R.string.applyAll), () -> {
            ed.commit(() -> {
                for (Clip o : ed.project.clips) if (o == c || o != null && !(o.pip && o.pipCorner == Clip.FREE)) o.filter = c.filter; // not the logo
            });
            ed.toast(ed.getString(R.string.applyAll) + " \u2713");
        }));
        section(R.string.gradesLabel);
        String[] names = {ed.getString(R.string.filter_none), ed.getString(R.string.magic_cinematic), ed.getString(R.string.grade_vibrant),
                ed.getString(R.string.grade_moody), ed.getString(R.string.grade_film)};
        Clip[] looks = new Clip[GRADES.length];
        int now = -1;
        for (int i = 0; i < looks.length; i++) {
            looks[i] = grade(new Clip(), GRADES[i]);
            if (same(c, looks[i])) now = i;
        }
        add(tiles(ed, c, looks, names, now, i -> ed.commit(() -> grade(c, GRADES[i]))));
    }

    private static Clip grade(Clip c, Object[] g) {
        c.filter = (String) g[0];
        c.brightness = (float) g[1];
        c.contrast = (float) g[2];
        c.saturation = (float) g[3];
        c.warmth = (float) g[4];
        return c;
    }

    private static boolean same(Clip a, Clip b) {
        return b.filter.equals(a.filter) && Math.abs(a.brightness - b.brightness) + Math.abs(a.contrast - b.contrast)
                + Math.abs(a.saturation - b.saturation) + Math.abs(a.warmth - b.warmth) < 0.01f;
    }

    /** Tiles that show the clip in every look. */
    static View looks(EditorActivity ed, Clip c, java.util.function.Consumer<String> pick) {
        Clip[] looks = new Clip[Names.FILTERS.length];
        String[] names = new String[looks.length];
        int now = 0;
        for (int i = 0; i < looks.length; i++) {
            looks[i] = new Clip();
            looks[i].filter = Names.FILTERS[i];
            names[i] = Names.filter(ed, Names.FILTERS[i]);
            if (Names.FILTERS[i].equals(c.filter)) now = i;
        }
        return tiles(ed, c, looks, names, now, i -> pick.accept(Names.FILTERS[i]));
    }

    private static View tiles(EditorActivity ed, Clip c, Clip[] looks, String[] names, int now, java.util.function.IntConsumer pick) {
        Ui.Grid grid = Ui.Grid.fill(ed, 72, 8, 12);
        Ui.Tile[] tiles = new Ui.Tile[looks.length];
        for (int i = 0; i < looks.length; i++) {
            final int at = i;
            tiles[i] = new Ui.Tile(ed, names[i], 1, () -> pick.accept(at));
            tiles[i].setSelected(i == now);
            grid.addView(tiles[i]);
        }
        ed.thumbs.looks(c, looks, pictures -> {
            for (int i = 0; i < tiles.length; i++) tiles[i].picture.setBitmap(pictures[i]);
        });
        return grid;
    }

    private void adjust(Clip c) {
        section(R.string.lightLabel);
        slider(R.string.brightness, -100, 100, 2, 0, c.brightness * 100, "", v -> c.brightness = v / 100);
        slider(R.string.contrast, 0, 200, 2, 100, c.contrast * 100, "%", v -> c.contrast = v / 100);
        section(R.string.colorLabel);
        slider(R.string.saturation, 0, 200, 2, 100, c.saturation * 100, "%", v -> c.saturation = v / 100);
        slider(R.string.warmth, -100, 100, 2, 0, c.warmth * 100, "", v -> c.warmth = v / 100);
        slider(R.string.hue, -180, 180, 2, 0, c.hue, "\u00B0", v -> c.hue = v);
        section(R.string.finishLabel);
        slider(R.string.blurAmount, 0, 12, 0.5f, 0, c.blur, "", v -> c.blur = v);
        slider(R.string.vignetteAmount, 0, 100, 2, 0, c.vignette * 100, "%", v -> c.vignette = v / 100);
        slider(R.string.grainAmount, 0, 100, 2, 0, c.grain * 100, "%", v -> c.grain = v / 100);
        slider(R.string.opacity, 0, 100, 2, 100, c.pose(ed.timeIn(c)).opacity * 100, "%", v -> c.changePose(ed.timeIn(c), p -> p.opacity = v / 100));
        add(Ui.btn(ed, R.drawable.ic_rotate_ccw, ed.getString(R.string.reset), () -> ed.commit(() -> {
            c.brightness = c.warmth = c.hue = c.blur = c.vignette = c.grain = 0;
            c.contrast = c.saturation = c.opacity = 1;
            for (Clip.Pose k : c.keyframes) k.opacity = 1;
        })));
    }

    private void trim(Clip c) {
        long file = "video".equals(c.type) && !c.freezeFrame ? ed.sourceMs(c.src) : 0;
        boolean cut = file > 1000;
        float max = cut ? Math.max(0.5f, c.longestMs(file) / 100 / 10f) : Math.max(15, (float) Math.ceil(c.durationMs / 1000f));
        final Ui.Slider[] start = {null};
        final long[] wanted = {c.durationMs}; // comes back when the start is moved away and back again
        Ui.Slider length = slider(R.string.length, 0.5f, max, 0.1f, cut ? max : 3.5f, c.durationMs / 1000f, "s", v -> {
            wanted[0] = Math.round(v * 1000);
            c.trimEnd(c.durationMs - wanted[0]);
            c.durationMs = wanted[0];
            ed.project.relayoutClips();
            if (start[0] != null) start[0].set(c.srcStartMs / 1000f);
            badge.setText(Names.seconds(c.durationMs));
        });
        if (cut) {
            start[0] = slider(R.string.startInVideo, 0, (file - 500) / 100 / 10f, 0.1f, 0, c.srcStartMs / 1000f, "s", v -> {
                c.srcStartMs = Math.round(v * 1000);
                c.durationMs = Math.max(500, Math.min(wanted[0], c.longestMs(file)));
                ed.project.relayoutClips();
                length.show(c.durationMs / 1000f, Math.max(0.5f, c.longestMs(file) / 100 / 10f));
                badge.setText(Names.seconds(c.durationMs));
            });
        }
        add(Ui.Grid.columns(ed, 2, 8).with(
                Ui.btn(ed, R.drawable.ic_scissors, ed.getString(R.string.splitAtPlayhead), ed::splitSelected).narrow(),
                Ui.btn(ed, R.drawable.ic_copy, ed.getString(R.string.duplicate), ed::duplicateSelected).narrow()));
    }

    private static final String[] MOTIONS = {"zoomIn", "zoomOut", "panLeft", "panRight", "panUp", "none"};
    private static final int[] MOTION_ICONS = {R.drawable.ic_zoom_in, R.drawable.ic_zoom_out, R.drawable.ic_arrow_left, R.drawable.ic_arrow_right,
            R.drawable.ic_arrow_up, R.drawable.ic_ban};

    private void transform(Clip c) {
        if ("image".equals(c.type) || "video".equals(c.type)) {
            section(R.string.fitLabel);
            choices(Names.FITS, c.fit, id -> Names.fit(ed, id), id -> c.fit = id);
        }
        // Lucide names these icons after the line they flip over, not after the direction of the flip.
        add(Ui.Grid.columns(ed, 3, 8).with(
                Ui.btn(ed, R.drawable.ic_rotate_cw, ed.getString(R.string.rotate90), () -> ed.commit(() -> {
                    c.rotation = (c.rotation + 90) % 360;
                    for (Clip.Pose k : c.keyframes) k.rotation = (k.rotation + 90) % 360;
                })).stacked(),
                Ui.btn(ed, R.drawable.ic_flip_vertical_2, ed.getString(R.string.flipH), () -> ed.commit(() -> c.flipH = !c.flipH)).stacked().setActive(c.flipH),
                Ui.btn(ed, R.drawable.ic_flip_horizontal_2, ed.getString(R.string.flipV), () -> ed.commit(() -> c.flipV = !c.flipV)).stacked().setActive(c.flipV)));
        Clip.Pose now = c.pose(ed.timeIn(c));
        slider(R.string.zoomScale, c.pip ? 10 : 50, 250, 5, 100, now.scale * 100, "%", v -> c.changePose(ed.timeIn(c), p -> p.scale = v / 100));
        slider(R.string.posX, -100, 100, 1, 0, now.posX * 100, "", v -> c.changePose(ed.timeIn(c), p -> p.posX = v / 100));
        slider(R.string.posY, -100, 100, 1, 0, now.posY * 100, "", v -> c.changePose(ed.timeIn(c), p -> p.posY = v / 100));
        slider(R.string.rotation, -180, 180, 1, 0, now.rotation > 180 ? now.rotation - 360 : now.rotation, "\u00B0", v -> c.changePose(ed.timeIn(c), p -> p.rotation = v));

        section(R.string.motionLabel);
        Clip.Pose here = c.keyframeNear(ed.timeIn(c));
        int count = c.keyframes.size();
        Ui.Btn smooth = Ui.btn(ed, R.drawable.ic_spline, ed.getString(R.string.smoothMotion),
                () -> ed.commit(() -> c.keyEase = "smooth".equals(c.keyEase) ? "linear" : "smooth")).narrow().setActive("smooth".equals(c.keyEase));
        smooth.setEnabled(count > 0);
        add(Ui.Grid.columns(ed, 2, 8).with(
                Ui.btn(ed, R.drawable.ic_diamond, ed.getString(here != null ? R.string.removeKeyframe : R.string.addKeyframe), () -> ed.commit(() -> {
                    if (here != null) c.keyframes.remove(here);
                    else c.addKeyframe(ed.timeIn(c));
                })).narrow().setActive(here != null), smooth));
        add(Ui.hint(ed, count > 0 ? ed.getString(R.string.keyframeCount).replace("{n}", String.valueOf(count)) : ed.getString(R.string.keyframeHint)));
        Ui.Grid ready = Ui.Grid.columns(ed, 3, 8);
        for (int i = 0; i < MOTIONS.length; i++) {
            final String id = MOTIONS[i];
            ready.addView(Ui.btn(ed, MOTION_ICONS[i], Names.motion(ed, id), () -> ed.commit(() -> c.applyMotion(MagicEdit.motion(id)))).stacked());
        }
        add(ready);

        section(R.string.soundLabel);
        slider(R.string.clipVol, 0, 150, 5, 100, c.muted ? 0 : c.volume * 100, "%", v -> {
            c.volume = v / 100;
            c.muted = v == 0;
        });
    }

    private void transition(Clip c) {
        Ui.Grid grid = Ui.Grid.fill(ed, 72, 8, 12);
        for (String id : Names.TRANSITIONS) {
            Ui.Tile t = new Ui.Tile(ed, Names.choice(ed, id), 1.5f, () -> ed.commit(() -> c.transitionIn = id));
            t.picture.setArt(new TransitionArt(id));
            t.setSelected(id.equals(c.transitionIn == null ? "none" : c.transitionIn));
            grid.addView(t);
        }
        add(grid);
        slider(R.string.transitionDur, 200, 1800, 50, 600, c.transitionMs, "ms", v -> c.transitionMs = Math.round(v));
        add(Ui.btn(ed, 0, ed.getString(R.string.applyTransitionAll), () -> {
            ed.commit(() -> {
                for (Clip o : ed.project.clips) {
                    if (o == null || o.pip || o.startMs <= 0) continue;
                    o.transitionIn = c.transitionIn;
                    o.transitionMs = c.transitionMs;
                }
            });
            ed.toast(ed.getString(R.string.applyTransitionAll) + " \u2713");
        }));
    }

    private void speed(Clip c) {
        Ui.Grid grid = Ui.Grid.columns(ed, 4, 8);
        grid.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        for (double s : SPEEDS) {
            grid.addView(Ui.btn(ed, 0, Names.number(s) + "x", () -> ed.commit(() -> {
                c.changeSpeed(s);
                ed.project.relayoutClips();
            })).narrow().setActive(Math.abs(c.speed - s) < 0.02));
        }
        add(grid);
    }

    private void effects(Clip c) {
        LinearLayout list = Ui.col(ed, 8);
        list.addView(toggle(R.drawable.ic_rewind, R.string.reverse, c.reversed, on -> c.reversed = on));
        list.addView(toggle(R.drawable.ic_snowflake, R.string.freeze, c.freezeFrame, on -> c.freezeFrame = on));
        list.addView(toggle(R.drawable.ic_picture_in_picture_2, R.string.pip, c.pip, on -> {
            c.pip = on;
            if (on) c.splitMode = "none";
        }));
        list.addView(toggle(R.drawable.ic_pipette, R.string.chroma, c.chromaKey, on -> c.chromaKey = on));
        add(list);
        if (c.pip) {
            section(R.string.pipCornerLabel);
            LinearLayout box = Ui.row(ed, 0);
            Ui.Grid corners = Ui.Grid.columns(ed, 2, 4);
            corners.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
            int pad = Ui.dp(ed, 4), high = (Ui.dp(ed, 110) - 3 * pad) / 2;
            corners.setPadding(0, 0, 0, 0);
            for (int corner = 3; corner >= 0; corner--) {
                final int to = corner;
                View b = new View(ed);
                b.setMinimumHeight(high);
                b.setBackground(Ui.press(ed, Ui.box(ed, c.pipCorner == corner ? Tokens.ACCENT : Tokens.of(ed).thumb, Tokens.R_SM), Tokens.R_SM));
                b.setSelected(c.pipCorner == corner);
                b.setContentDescription(ed.getString(R.string.pipCornerLabel) + " " + (4 - corner));
                b.setOnClickListener(v -> ed.commit(() -> c.pipCorner = to));
                corners.addView(b);
            }
            LinearLayout frame = Ui.row(ed, 0);
            frame.setPadding(pad, pad, pad, pad);
            frame.setBackground(Ui.box(ed, Tokens.of(ed).chip, Tokens.R_MD));
            frame.addView(corners);
            box.addView(frame, Ui.size(Ui.dp(ed, 176), Ui.WRAP));
            add(box);
        }
        section(R.string.splitScreen);
        choices(Names.SPLITS, c.splitMode, id -> Names.choice(ed, id), id -> {
            c.splitMode = id;
            if (!"none".equals(id)) c.pip = false;
        });
    }

    private View toggle(int icon, int name, boolean on, java.util.function.Consumer<Boolean> set) {
        return new Ui.SwitchRow(ed, icon, ed.getString(name), on, to -> ed.commit(() -> {
            set.accept(to);
            ed.project.relayoutClips();
        }));
    }

    /** A transition half-way: orange comes in over gray. */
    private static final class TransitionArt extends Drawable {
        private static final int W = 96, H = 64;
        private final String id;
        private final Paint gray = new Paint(), orange = new Paint();

        TransitionArt(String id) {
            this.id = id;
            gray.setShader(new LinearGradient(0, 0, W, H, 0xFF3F3F46, 0xFF27272A, Shader.TileMode.CLAMP));
            orange.setShader(new LinearGradient(0, 0, W, H, 0xFFFF9A4A, 0xFFFF5A1A, Shader.TileMode.CLAMP));
        }

        @Override
        public void draw(Canvas c) {
            c.save();
            c.clipRect(getBounds());
            c.scale(getBounds().width() / (float) W, getBounds().height() / (float) H);
            if ("none".equals(id)) c.drawRect(0, 0, W, H, orange);
            else TimelineRenderer.drawTransition(c, id, 0.5f, fade -> c.drawRect(0, 0, W, H, gray), fade -> {
                orange.setAlpha(Math.round(255 * fade));
                c.drawRect(0, 0, W, H, orange);
            }, W, H);
            c.restore();
        }

        @Override
        public void setAlpha(int alpha) {
        }

        @Override
        public void setColorFilter(ColorFilter f) {
        }

        @Override
        public int getOpacity() {
            return PixelFormat.OPAQUE;
        }
    }

    // ---------- Texts ----------

    private void text(TextLayer t) {
        head(R.drawable.ic_type, ed.getString(R.string.shelfText), Names.seconds(t.durationMs));
        EditText input = Ui.input(ed, Names.text(t), ed.getString(R.string.textContent));
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        input.setLines(2);
        input.setGravity(Gravity.TOP);
        input.setContentDescription(ed.getString(R.string.textContent));
        input.addTextChangedListener(new TextWatcher() {
            private boolean undoSaved; // one undo step per edit, not per letter

            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {
                if (!undoSaved) ed.pushUndo();
                undoSaved = true;
            }

            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {
            }

            @Override
            public void afterTextChanged(Editable s) {
                t.text = s.toString();
                ed.changed();
            }
        });
        add(input);
        choices(Names.FONTS, t.font, id -> Names.font(ed, id), id -> t.font = id);
        slider(R.string.textSize, 14, 96, 1, 32, t.sizeSp, "sp", v -> t.sizeSp = v);
        section(R.string.textColorLabel);
        add(Ui.swatches(ed, TEXT_COLORS, t.color, true, color -> ed.commit(() -> t.color = color)));
        section(R.string.textBgLabel);
        add(Ui.swatches(ed, BACKGROUNDS, t.bgColor >>> 24 == 0 ? 0 : t.bgColor, true, color -> ed.commit(() -> t.bgColor = color)));
        section(R.string.textStyleLabel);
        choices(Names.TEXT_EFFECTS, t.fx, id -> Names.textEffect(ed, id), id -> t.fx = id);
        slider(R.string.outline, 0, 6, 0.5f, 0, t.stroke, "", v -> t.stroke = v);
        section(R.string.animInLabel);
        Ui.Grid in = Ui.Grid.fill(ed, 84, 8, 8);
        for (String id : Names.ENTRANCES) {
            in.addView(Ui.btn(ed, 0, Names.choice(ed, id), () -> ed.commit(() -> t.animIn = id)).narrow()
                    .setActive(id.equals(t.animIn == null ? "none" : t.animIn)));
        }
        add(in);
        section(R.string.animOutLabel);
        choices(Names.EXITS, t.animOut, id -> Names.choice(ed, id), id -> t.animOut = id);
        add(Ui.btn(ed, R.drawable.ic_crosshair, ed.getString(R.string.centerLayer), () -> ed.commit(() -> t.posX = t.posY = 0.5f)));
    }

    // ---------- Shapes ----------

    private void shape(ShapeLayer s) {
        head(R.drawable.ic_shapes, ed.getString(R.string.shelfStickers), Names.shape(ed, s.shape));
        Ui.Grid kinds = Ui.Grid.fill(ed, 56, 8, 8);
        for (int i = 0; i < Names.SHAPES.length; i++) {
            final String id = Names.SHAPES[i];
            kinds.addView(Ui.btn(ed, Names.SHAPE_ICONS[i], Names.shape(ed, id), () -> ed.commit(() -> s.shape = id)).stacked().narrow().setActive(id.equals(s.shape)));
        }
        add(kinds);
        slider(R.string.shapeSize, 10, 65, 1, 25, s.size * 100, "%", v -> s.size = v / 100);
        if ("pixelate".equals(s.shape)) return;
        slider(R.string.rotation, 0, 360, 5, 0, s.rotation, "\u00B0", v -> s.rotation = v);
        slider(R.string.strokeWidth, 1, 16, 1, 5, s.strokeWidth, "", v -> s.strokeWidth = v);
        if ("circle".equals(s.shape) || "rect".equals(s.shape)) {
            choices(new String[]{"no", "yes"}, s.filled ? "yes" : "no", id -> ed.getString("yes".equals(id) ? R.string.shapeFilled : R.string.shapeOutline),
                    id -> s.filled = "yes".equals(id));
        }
        add(Ui.swatches(ed, SHAPE_COLORS, s.color, true, color -> ed.commit(() -> s.color = color)));
    }

    // ---------- Sound ----------

    private void audio(AudioClip a) {
        head(R.drawable.ic_music, Names.audio(ed, a), Math.round(a.muted ? 0 : a.volume * 100) + "%");
        slider(R.string.clipVol, 0, 150, 5, 90, a.muted ? 0 : a.volume * 100, "%", v -> {
            a.volume = v / 100;
            a.muted = v == 0;
            badge.setText(Math.round(v) + "%");
        });
        boolean own = !BuiltIn.is(a.src);
        long file = own ? ed.sourceMs(a.src) : 0, now = a.durationMs > 0 ? a.durationMs : Math.max(500, ed.sourceMs(a.src) - a.srcOffsetMs);
        // Stretched on the timeline past the end of its file, a sound repeats: then it keeps its length.
        boolean repeats = file > 0 && now > file - a.srcOffsetMs + 50;
        java.util.function.DoubleSupplier longest = () -> file > 0 ? Math.max(0.5, Math.max((file - a.srcOffsetMs) / 100 / 10.0, repeats ? Math.ceil(a.durationMs / 100.0) / 10 : 0))
                : Math.max(20, Math.ceil(now / 1000.0));
        float max = (float) longest.getAsDouble();
        final long[] wanted = {now};
        Ui.Slider length = slider(R.string.length, 0.5f, max, file > 0 ? 0.1f : 0.5f, file > 0 ? max : 5, now / 1000f, "s", v -> a.durationMs = wanted[0] = Math.round(v * 1000));
        if (file > 1000) {
            slider(R.string.startInFile, 0, (file - 500) / 100 / 10f, 0.1f, 0, a.srcOffsetMs / 1000f, "s", v -> {
                a.srcOffsetMs = Math.round(v * 1000);
                if (!repeats) a.durationMs = Math.max(500, Math.min(wanted[0], file - a.srcOffsetMs));
                length.show(a.durationMs / 1000f, (float) longest.getAsDouble());
            });
        }
        section(R.string.fadesLabel);
        slider(R.string.fadeIn, 0, 5, 0.1f, 0, a.fadeInMs / 1000f, "s", v -> a.fadeInMs = Math.round(v * 1000));
        slider(R.string.fadeOut, 0, 5, 0.1f, 0, a.fadeOutMs / 1000f, "s", v -> a.fadeOutMs = Math.round(v * 1000));
        LinearLayout list = Ui.col(ed, 8);
        list.addView(new Ui.SwitchRow(ed, R.drawable.ic_audio_lines, ed.getString(R.string.duck), a.duck, on -> ed.commit(() -> a.duck = on)));
        list.addView(new Ui.SwitchRow(ed, R.drawable.ic_volume_x, ed.getString(R.string.mute), a.muted, on -> ed.commit(() -> a.muted = on)));
        list.addView(Ui.btn(ed, R.drawable.ic_activity, ed.getString(R.string.markBeats), () -> markBeats(a, now)));
        if (own) list.addView(Ui.btn(ed, R.drawable.ic_fold_horizontal, ed.getString(R.string.cutSilence), () -> ed.sounds.cutSilence(a)));
        add(list);
    }

    /** Puts markers where the music hits; cuts then stick to them. */
    private void markBeats(AudioClip a, long durationMs) {
        final AudioClip copy = a.copy();
        new Thread(() -> {
            java.util.List<Long> found = null;
            try {
                found = Beats.of(copy, durationMs);
            } catch (Exception e) {
                android.util.Log.w("NovaCut", "no beats", e);
            }
            final java.util.List<Long> beats = found;
            ed.runOnUiThread(() -> {
                if (ed.isFinishing() || ed.isDestroyed()) return;
                if (beats == null) {
                    ed.toast(ed.getString(R.string.mediaLoadFailed));
                    return;
                }
                final int[] added = {0};
                ed.commit(() -> added[0] = Beats.mark(ed.project, beats));
                ed.toast(ed.getString(R.string.beatsMarked).replace("{n}", String.valueOf(added[0])));
            });
        }, "novacut-beats").start();
    }
}
