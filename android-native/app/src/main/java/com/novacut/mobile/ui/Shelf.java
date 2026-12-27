package com.novacut.mobile.ui;

import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.novacut.mobile.R;
import com.novacut.mobile.audio.BuiltIn;
import com.novacut.mobile.audio.Synth;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.ShapeLayer;
import com.novacut.mobile.models.TextLayer;
import com.novacut.mobile.text.Captions;

/** The library: everything that can be put on the timeline. The same as app/js/shelf.js. */
final class Shelf {
    static final String[] PARTS = {"media", "audio", "text", "stickers", "filters", "brand"};
    static final int[] ICONS = {R.drawable.ic_film, R.drawable.ic_music, R.drawable.ic_type, R.drawable.ic_shapes, R.drawable.ic_palette, R.drawable.ic_star};
    /** The tabs' names, and the names of the parts, which are longer in some languages. */
    static final int[] TABS = {R.string.dockMedia, R.string.dockAudio, R.string.dockText, R.string.shelfStickers, R.string.shelfFilters, R.string.dockBrand};
    static final int[] NAMES = {R.string.shelfMedia, R.string.shelfAudio, R.string.shelfText, R.string.shelfStickers, R.string.shelfFilters, R.string.shelfBrand};
    private static final String[] EMOJIS = ("\uD83D\uDD25 \u2728 \uD83D\uDE80 \uD83D\uDCAF \uD83C\uDFAF \u2B50 \uD83D\uDC8E \uD83C\uDF89 \uD83D\uDC51 \u26A1 \u2764\uFE0F \uD83C\uDFAC "
            + "\uD83D\uDE02 \uD83D\uDE0D \uD83D\uDC4F \uD83D\uDC4D \uD83D\uDE4F \uD83D\uDCAA \uD83C\uDFB5 \uD83D\uDCCD \u2705 \u274C \u27A1\uFE0F \uD83D\uDCAC").split(" ");

    final LinearLayout view;
    private final EditorActivity ed;
    private final boolean wide;
    private final TextView title;
    private final LinearLayout body, rail;
    private String shown;
    /** How far the row with the kinds of music is scrolled. */
    private int categoriesAt;

    Shelf(EditorActivity activity, boolean wide) {
        ed = activity;
        this.wide = wide;
        view = Ui.row(ed, 0);
        view.setGravity(Gravity.TOP);
        view.setBackgroundColor(Tokens.of(ed).card);
        LinearLayout main = Ui.col(ed, 0);
        LinearLayout bar = Ui.bar(ed);
        title = Ui.text(ed, "", 13, Ui.BOLD, Tokens.of(ed).text);
        bar.addView(title, Ui.rest());
        main.addView(bar);
        body = Ui.panelBody(ed);
        if (wide) {
            rail = Ui.col(ed, 2);
            int pad = Ui.dp(ed, 6);
            rail.setPadding(pad, pad, pad, pad);
            view.addView(rail, Ui.size(Ui.dp(ed, 76), Ui.FILL));
            ScrollView scroll = new ScrollView(ed);
            scroll.addView(body);
            main.addView(scroll, new LinearLayout.LayoutParams(Ui.FILL, 0, 1f));
        } else {
            rail = null;
            main.addView(body, Ui.size(Ui.FILL, Ui.WRAP));
        }
        view.addView(main, new LinearLayout.LayoutParams(0, wide ? Ui.FILL : Ui.WRAP, 1f));
    }

    void render() {
        int at = java.util.Arrays.asList(PARTS).indexOf(ed.shelf);
        title.setText(NAMES[at]);
        if (rail != null) {
            rail.removeAllViews();
            for (int i : new int[]{0, 2, 3, 1, 4, 5}) { // the web's order on a wide screen
                final String part = PARTS[i];
                rail.addView(Inspector.standing(Inspector.tab(ed, ICONS[i], ed.getString(NAMES[i]), i == at, Tokens.R_MD, () -> ed.openShelf(part))), Ui.size(Ui.FILL, Ui.WRAP));
            }
        }
        if (wide && !ed.shelf.equals(shown)) ((ScrollView) body.getParent()).scrollTo(0, 0);
        shown = ed.shelf;
        body.removeAllViews();
        switch (ed.shelf) {
            case "audio": audio(); break;
            case "text": texts(); break;
            case "stickers": stickers(); break;
            case "filters": filters(); break;
            case "brand": brand(); break;
            default: media();
        }
    }

    private void add(View v) {
        body.addView(v, Ui.size(Ui.FILL, Ui.WRAP));
    }

    private void section(int name) {
        add(Ui.section(ed, ed.getString(name)));
    }

    // ---------- Media ----------

    private void media() {
        add(Ui.btn(ed, R.drawable.ic_folder_open, ed.getString(R.string.uploadDevice), ed.imports::pickMedia));
        LinearLayout tools = Ui.col(ed, 8);
        tools.addView(Ui.listRow(ed, Ui.listIcon(ed, R.drawable.ic_wand_sparkles), ed.getString(R.string.magicEdit), ed.getString(R.string.magicEditSub), 0, ed.magic::open));
        tools.addView(Ui.listRow(ed, Ui.listIcon(ed, R.drawable.ic_contrast), ed.getString(R.string.beforeAfter), ed.getString(R.string.beforeAfterSub), 0, ed.brand::openBeforeAfter));
        add(tools);
        section(R.string.builtInScenes);
        Ui.Grid grid = Ui.Grid.columns(ed, 2, 8);
        for (String[] scene : Names.SCENES) {
            Ui.Tile tile = new Ui.Tile(ed, scene[1], 16f / 9, () -> {
                Clip c = new Clip();
                c.type = "scene";
                c.src = scene[0];
                c.name = scene[1];
                c.durationMs = 3500;
                c.contrast = 1.05f;
                c.saturation = 1.1f;
                c.transitionIn = "fade";
                ed.commit(() -> {
                    ed.project.appendClip(c);
                    ed.project.relayoutClips();
                    ed.choose(c);
                });
                ed.toast(scene[1] + " +");
            });
            ed.thumbs.scene(scene[0], tile.picture::setBitmap);
            grid.addView(tile);
        }
        add(grid);
    }

    // ---------- Texts ----------

    private TextLayer layer(String text, long durationMs, float posY, float sizeSp, int color, int background, String animIn) {
        TextLayer t = new TextLayer();
        t.text = text;
        t.startMs = ed.preview.getTimeMs();
        t.durationMs = durationMs;
        t.posY = posY;
        t.sizeSp = sizeSp;
        t.color = color;
        t.bgColor = background;
        t.animIn = animIn;
        t.animOut = "fade";
        return t;
    }

    private void addText(TextLayer t, String message) {
        ed.commit(() -> {
            ed.project.textLayers.add(t);
            ed.choose(t);
        });
        ed.toast(message);
    }

    private interface Maker {
        TextLayer make();
    }

    private void preset(LinearLayout list, int name, String sub, Maker maker) {
        list.addView(Ui.listRow(ed, Ui.textSample(ed, maker.make()), ed.getString(name), sub, R.drawable.ic_plus,
                () -> addText(maker.make(), ed.getString(name) + " \u2713")));
    }

    private void texts() {
        LinearLayout list = Ui.col(ed, 8);
        preset(list, R.string.addHeadline, ed.getString(R.string.choice_pop),
                () -> layer(ed.getString(R.string.newHeadline), 3200, 0.28f, 38, 0xFFFFFFFF, 0xFF6366F1, "pop"));
        preset(list, R.string.addNeonBadge, ed.getString(R.string.choice_zoom),
                () -> layer(ed.getString(R.string.newBadge), 3000, 0.45f, 36, 0xFFFFFFFF, 0xFFFF6B35, "zoom"));
        preset(list, R.string.addLowerThird, ed.getString(R.string.choice_slide_up),
                () -> layer(ed.brand.banner(), 3800, 0.82f, 26, 0xFFFFFFFF, 0xFF0F172A, "slide-up"));
        preset(list, R.string.addCaption, ed.getString(R.string.choice_typewriter),
                () -> layer(ed.getString(R.string.newCaption), 2600, 0.88f, 25, 0xFFFFD60A, 0xFF000000, "typewriter"));
        preset(list, R.string.addSubtitle, ed.getString(R.string.outline),
                () -> Captions.layer(ed.preview.getTimeMs(), 2600, ed.getString(R.string.newCaption)));
        preset(list, R.string.addKaraoke, ed.getString(R.string.choice_karaoke), () -> {
            TextLayer t = layer(ed.getString(R.string.newKaraoke), 3200, 0.8f, 30, 0xFFFFD60A, 0, "karaoke");
            t.font = "display";
            t.stroke = 2.5f;
            t.fx = "shadow";
            return t;
        });
        preset(list, R.string.addGlow, ed.getString(R.string.fx_glow), () -> {
            TextLayer t = layer(ed.getString(R.string.newBadge), 3000, 0.5f, 44, 0xFF22D3EE, 0, "bounce");
            t.fx = "glow";
            t.animOut = "zoom";
            return t;
        });
        add(list);
        LinearLayout tools = Ui.col(ed, 8);
        tools.addView(Ui.btn(ed, R.drawable.ic_pencil, ed.getString(R.string.typeCaptions), this::openCaptions));
        tools.addView(Ui.btn(ed, R.drawable.ic_captions, ed.getString(R.string.importCaptions), ed.imports::pickCaptions));
        add(tools);
    }

    /** Captions typed one after another: each begins where the one before it ends. */
    private void openCaptions() {
        ed.pause();
        Sheet s = new Sheet(ed, ed.getString(R.string.typeCaptions));
        EditText line = Ui.input(ed, "", ed.getString(R.string.newCaption));
        line.setSingleLine(true);
        TextView at = Ui.hint(ed, "");
        final long[] next = {ed.preview.getTimeMs()};
        Runnable show = () -> at.setText(ed.getString(R.string.appearsAt).replace("{time}", "\u2066" + Names.time(next[0]) + "\u2069"));
        show.run();
        s.add(Ui.field(ed, ed.getString(R.string.textContent), line));
        s.add(at);
        Runnable save = () -> {
            String text = line.getText().toString().trim();
            line.setText("");
            if (text.isEmpty()) return;
            TextLayer t = Captions.layer(next[0], 2500, text);
            ed.commit(() -> {
                ed.project.textLayers.add(t);
                ed.choose(t);
            });
            next[0] += t.durationMs;
            show.run();
        };
        line.setOnEditorActionListener((v, id, e) -> {
            save.run();
            return true;
        });
        s.add(new Ui.Btn(ed, Ui.PRIMARY, R.drawable.ic_plus, ed.getString(R.string.addToTimeline)).large().tap(save));
        s.show();
        line.requestFocus();
    }

    // ---------- Stickers ----------

    private void stickers() {
        section(R.string.laneShapes);
        String[] shapes = {"circle", "rect", "arrow", "line", "pixelate"};
        int[] icons = {R.drawable.ic_circle, R.drawable.ic_square, R.drawable.ic_move_right, R.drawable.ic_minus, R.drawable.ic_grid_3x3};
        int[] colors = {0xFFFF6B35, 0xFF6366F1, 0xFF10B981, 0xFFFFD60A, 0xFFFFFFFF};
        Ui.Grid row = Ui.Grid.fill(ed, 56, 8, 8);
        for (int i = 0; i < shapes.length; i++) {
            final int at = i;
            String name = Names.shape(ed, shapes[i]);
            row.addView(Ui.btn(ed, icons[i], name, () -> {
                ShapeLayer s = new ShapeLayer();
                s.shape = shapes[at];
                s.startMs = ed.preview.getTimeMs();
                s.durationMs = 3200;
                s.size = 0.26f;
                s.color = colors[at];
                ed.commit(() -> {
                    ed.project.shapes.add(s);
                    ed.choose(s);
                });
                ed.toast(name + " +");
            }).stacked().narrow());
        }
        add(row);
        section(R.string.shelfStickers);
        Ui.Grid grid = Ui.Grid.fill(ed, 44, 6, 6);
        for (String emoji : EMOJIS) {
            Ui.Btn b = Ui.btn(ed, 0, emoji, () -> addText(layer(emoji, 3000, 0.5f, 56, 0xFFFFFFFF, 0, "pop"), emoji + " +"));
            b.label.setTextSize(20);
            b.setPadding(0, 0, 0, 0);
            b.setMinimumHeight(Ui.dp(ed, 44));
            grid.addView(b);
        }
        add(grid);
    }

    // ---------- Sound ----------

    private void audio() {
        add(Ui.btn(ed, R.drawable.ic_folder_open, ed.getString(R.string.uploadAudioBtn), ed.imports::pickAudio));
        boolean on = ed.sounds.isRecording();
        add(new Ui.Btn(ed, on ? Ui.RECORDING : Ui.CHIP, on ? R.drawable.ic_square_filled : R.drawable.ic_mic,
                ed.getString(on ? R.string.stopRecording : R.string.recordVoice)).tap(ed.sounds::toggleRecording));
        add(Ui.btn(ed, R.drawable.ic_message_square_text, I18n.t(ed, "Turn text into speech", "\u05D4\u05E4\u05D9\u05DB\u05EA \u05D8\u05E7\u05E1\u05D8 \u05DC\u05D3\u05D9\u05D1\u05D5\u05E8", "Convertir texto en voz",
                "Transformer du texte en voix", "Text in Sprache umwandeln"), ed.sounds::openSpeech));
        add(Ui.btn(ed, R.drawable.ic_move_horizontal, ed.getString(R.string.fitVideoToAudio), ed::fitClipsToAudio));

        Ui.Seg kinds = new Ui.Seg(ed, 12, new String[]{ed.getString(R.string.libMusic), ed.getString(R.string.libEffects)},
                new int[]{R.drawable.ic_music, R.drawable.ic_audio_lines}, ed.effectsOpen ? 1 : 0, i -> {
            ed.effectsOpen = i == 1;
            render();
        });
        add(kinds);
        LinearLayout list = Ui.col(ed, 6);
        if (ed.effectsOpen) {
            for (Synth.Effect e : Synth.EFFECTS) {
                list.addView(track(BuiltIn.effect(e.id), Names.effect(ed, e.id), String.format(java.util.Locale.US, "%.1f ", e.ms / 1000f) + ed.getString(R.string.secondsShort),
                        0xFF3F3F46, 0xFF18181B, () -> ed.sounds.addEffect(e)));
            }
        } else {
            LinearLayout kindsOfMusic = Ui.row(ed, 6);
            for (String id : Synth.CATEGORIES) {
                kindsOfMusic.addView(Ui.btn(ed, 0, Names.category(ed, id), () -> {
                    ed.musicOpen = id;
                    render();
                }).pill().setActive(id.equals(ed.musicOpen)));
            }
            android.widget.HorizontalScrollView row = Ui.sideways(ed, kindsOfMusic);
            final int scrolled = categoriesAt;
            row.setOnScrollChangeListener((v, x, y, ox, oy) -> categoriesAt = x);
            row.post(() -> row.scrollTo(scrolled, 0));
            add(row);
            for (Synth.Track m : Synth.TRACKS) {
                if (!"all".equals(ed.musicOpen) && !m.category.equals(ed.musicOpen)) continue;
                list.addView(track(BuiltIn.music(m.id), m.name, Names.category(ed, m.category) + " \u00B7 \u2066" + m.bpm + " BPM\u2069",
                        m.colors[0], m.colors[1], () -> ed.sounds.addMusic(m)));
            }
        }
        add(list);
        add(Ui.hint(ed, ed.getString(R.string.libLicense)));
    }

    /** A sound of the library: listen to it, or put it on the timeline. */
    private View track(String key, String name, String sub, int from, int to, Runnable onAdd) {
        Tokens t = Tokens.of(ed);
        boolean on = ed.sounds.isListening(key);
        LinearLayout l = Ui.row(ed, 10);
        int pad = Ui.dp(ed, 6);
        l.setPadding(pad, pad, pad, pad);
        l.setBackground(Ui.box(ed, t.chip, Tokens.R_MD, on ? 1 : 0, t.accentLine));
        FrameLayout cover = new FrameLayout(ed);
        GradientDrawable colors = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[]{from, to});
        colors.setCornerRadius(Ui.dp(ed, Tokens.R_SM));
        cover.setBackground(Ui.press(ed, new LayerDrawable(new android.graphics.drawable.Drawable[]{colors, Ui.box(ed, 0x40000000, Tokens.R_SM)}), Tokens.R_SM));
        cover.addView(Ui.icon(ed, on ? R.drawable.ic_pause : R.drawable.ic_play, Color.WHITE, 16), new FrameLayout.LayoutParams(Ui.dp(ed, 16), Ui.dp(ed, 16), Gravity.CENTER));
        cover.setContentDescription(ed.getString(on ? R.string.stopListening : R.string.listen) + " " + name);
        cover.setOnClickListener(v -> ed.sounds.listen(key));
        l.addView(cover, Ui.size(Ui.dp(ed, 40), Ui.dp(ed, 40)));
        LinearLayout texts = Ui.col(ed, 2);
        texts.addView(Ui.text(ed, name, 13, Ui.SEMI, t.text), Ui.size(Ui.FILL, Ui.WRAP));
        texts.addView(Ui.hint(ed, sub), Ui.size(Ui.FILL, Ui.WRAP));
        l.addView(texts, Ui.rest());
        l.addView(Ui.iconBtn(ed, R.drawable.ic_plus, ed.getString(R.string.addToTimeline) + " " + name, onAdd));
        return l;
    }

    // ---------- Filters ----------

    private void filters() {
        Object now = ed.selected();
        Clip c = now instanceof Clip ? (Clip) now : ed.project.clips.isEmpty() ? null : ed.project.clips.get(0);
        if (c == null) {
            add(Ui.hint(ed, I18n.t(ed, "Filters show here once the timeline has a clip.", "\u05D4\u05E4\u05D9\u05DC\u05D8\u05E8\u05D9\u05DD \u05D9\u05D5\u05E4\u05D9\u05E2\u05D5 \u05DB\u05D0\u05DF \u05DB\u05E9\u05D9\u05D4\u05D9\u05D4 \u05E7\u05DC\u05D9\u05E4 \u05D1\u05E6\u05D9\u05E8 \u05D4\u05D6\u05DE\u05DF.",
                    "Los filtros aparecen aqu\u00ED cuando hay un clip en la l\u00EDnea de tiempo.", "Les filtres s'affichent ici d\u00E8s qu'il y a un clip dans la timeline.",
                    "Filter erscheinen hier, sobald ein Clip in der Timeline liegt.")));
            return;
        }
        add(Inspector.looks(ed, c, id -> {
            ed.commit(() -> {
                c.filter = id;
                ed.choose(c);
            });
            ed.toast(Names.filter(ed, id));
        }));
    }

    // ---------- Brand ----------

    private void brand() {
        EditText name = Ui.input(ed, ed.brand.get("name"), null), phone = Ui.input(ed, ed.brand.get("phone"), null), website = Ui.input(ed, ed.brand.get("website"), null);
        name.setSingleLine(true);
        phone.setInputType(InputType.TYPE_CLASS_TEXT);
        website.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        add(Ui.field(ed, ed.getString(R.string.businessName), name));
        add(Ui.field(ed, ed.getString(R.string.phone), phone));
        add(Ui.field(ed, ed.getString(R.string.website), website));
        Runnable save = () -> ed.brand.save(name.getText().toString().trim(), phone.getText().toString().trim(), website.getText().toString().trim());
        add(new Ui.Btn(ed, Ui.TONAL, 0, ed.getString(R.string.saveApplyBrand)).tap(() -> {
            save.run();
            addText(layer(ed.brand.banner(), 3500, 0.85f, 28, 0xFFFFFFFF, 0xFF6366F1, "pop"), ed.getString(R.string.brandingTitle) + " \u2713");
        }));

        String logo = ed.brand.logo();
        View picture = logo == null ? Ui.listIcon(ed, R.drawable.ic_image) : ed.brand.logoView();
        LinearLayout more = Ui.col(ed, 8);
        more.addView(Ui.listRow(ed, picture, ed.getString(R.string.logo), ed.getString(logo == null ? R.string.logoChoose : R.string.logoChange), 0, () -> {
            save.run();
            ed.brand.pickLogo();
        }));
        more.addView(Ui.btn(ed, R.drawable.ic_badge_check, ed.getString(R.string.addBrandCards), () -> {
            save.run();
            ed.brand.addOpeningAndEnding();
        }));
        add(more);
    }
}
