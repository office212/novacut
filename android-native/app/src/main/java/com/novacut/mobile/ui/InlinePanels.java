package com.novacut.mobile.ui;

import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.HorizontalScrollView;
import android.widget.SeekBar;
import android.widget.TextView;

import com.novacut.mobile.R;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.TextLayer;

import java.util.ArrayList;

/** The tools that open in the dock under the timeline, for the selected clip, text, sound or shape. */
final class InlinePanels {
    private final EditorActivity ed;

    InlinePanels(EditorActivity activity) {
        ed = activity;
    }

    /** Rebuilds the bottom dock for the current selection. */
    /** Inline audio toolbar. */
    void showInlineAudioToolbar(
            com.novacut.mobile.models.AudioClip a) {
        if (ed.dock == null) return;
        LinearLayout row = ed.toolRow();
        row.addView(ed.makeTool(R.drawable.ic_volume,
                I18n.t(ed, "Volume", "\u05E2\u05D5\u05E6\u05DE\u05D4", "Volumen", "Volume", "Lautst\u00E4rke"), 0xFF8B5CF6,
                () -> showInlineAudioVolume(a)));
        row.addView(ed.makeTool(R.drawable.ic_split,
                "Split", ed.text1Color(),
                ed::splitAudioSelected));
        row.addView(ed.makeTool(
                R.drawable.ic_duplicate, "Copy",
                ed.text1Color(),
                ed::duplicateAudioSelected));
        row.addView(ed.makeTool(R.drawable.ic_sfx,
                I18n.t(ed, "Trim Silence", "\u05D7\u05EA\u05D5\u05DA \u05E9\u05E7\u05D8", "Cortar silencio", "Couper silence", "Stille k\u00FCrzen"), ed.text1Color(),
                () -> ed.trimSilence(a)));
        row.addView(ed.makeTool(R.drawable.ic_mute,
                a.muted ? ed.getString(R.string.action_unmute) : ed.getString(R.string.action_mute),
                ed.text1Color(), () -> {
                    ed.pushUndo();
                    a.muted = !a.muted;
                    ed.store.save(ed.project);
                    ed.refreshAll();
                }));
        row.addView(ed.makeTool(R.drawable.ic_delete,
                "Delete", 0xFFEF4444, () -> {
                    ed.pushUndo();
                    ed.project.audioTracks.remove(a);
                    ed.store.save(ed.project);
                    ed.selectAudio(null);
                    ed.refreshAll();
                }));
    }

    /** Inline audio volume. */
    private void showInlineAudioVolume(
            com.novacut.mobile.models.AudioClip a) {
        if (ed.dock == null) return;
        ed.dock.removeAllViews();
        LinearLayout col = new LinearLayout(ed);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(ed.dp(16), ed.dp(8), ed.dp(16), ed.dp(8));
        ed.dock.addView(col, ed.panelParams());
        panelHeader(col, I18n.t(ed, "Volume", "\u05E2\u05D5\u05E6\u05DE\u05D4", "Volumen", "Volume", "Lautst\u00E4rke"), () -> showInlineAudioToolbar(a));
        col.addView(ed.makeHint("0-150%"));
        SeekBar vSb = ed.makeSlider(150,
                (int) (a.volume * 100));
        col.addView(vSb);
        TextView vVal = new TextView(ed);
        vVal.setText(
                Math.round(a.volume * 100) + "%");
        vVal.setTextColor(EditorActivity.BRAND);
        col.addView(vVal);
        vSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(
                            SeekBar sb, int p,
                            boolean f) {
                        if (!f) return;
                        a.volume = p / 100f;
                        vVal.setText(p + "%");
                    }
                    public void onStartTrackingTouch(
                            SeekBar sb) {
                        ed.pushUndo();
                    }
                    public void onStopTrackingTouch(
                            SeekBar sb) {
                        ed.store.save(ed.project);
                    }
                });
    }

    /** Inline text toolbar. */
    void showInlineTextToolbar(TextLayer t) {
        if (ed.dock == null) return;
        LinearLayout row = ed.toolRow();
        row.addView(ed.makeTool(R.drawable.ic_edit,
                ed.getString(R.string.action_edit), EditorActivity.BRAND,
                () -> ed.textEditor.openTextEditor(t)));
        row.addView(ed.makeTool(R.drawable.ic_text,
                ed.getString(R.string.tool_style), 0xFF8B5CF6,
                () -> showInlineTextStyle(t)));
        row.addView(ed.makeTool(R.drawable.ic_fit,
                I18n.t(ed, "Center", "\u05DE\u05E8\u05DB\u05D6", "Centrar", "Centrer", "Zentrieren"), 0xFF06B6D4,
                () -> {
                    ed.pushUndo();
                    t.posX = 0.5f;
                    t.posY = 0.5f;
                    ed.store.save(ed.project);
                    if (ed.preview != null) ed.preview.invalidate();
                    ed.toast(I18n.t(ed, "Centered on screen", "\u05DE\u05D5\u05E8\u05DB\u05D6 \u05D1\u05DE\u05E1\u05DA"));
                }));
        row.addView(ed.makeTool(R.drawable.ic_duplicate,
                ed.getString(R.string.tool_copy), 0xFF10B981,
                () -> {
                    ed.pushUndo();
                    TextLayer copy = new TextLayer();
                    copy.text = t.text;
                    copy.startMs = t.startMs + 400;
                    copy.durationMs = t.durationMs;
                    copy.posX = t.posX;
                    copy.posY = Math.min(0.9f, t.posY + 0.08f);
                    copy.sizeSp = t.sizeSp;
                    copy.color = t.color;
                    copy.bgColor = t.bgColor;
                    copy.font = t.font;
                    copy.animIn = t.animIn;
                    copy.animOut = t.animOut;
                    ed.project.textLayers.add(copy);
                    ed.store.save(ed.project);
                    ed.refreshAll();
                    ed.selectText(copy.id);
                    ed.toast(I18n.t(ed, "Duplicated", "\u05E9\u05D5\u05DB\u05E4\u05DC"));
                }));
        row.addView(ed.makeTool(R.drawable.ic_delete,
                ed.getString(R.string.action_delete), 0xFFEF4444, () -> {
                    ed.pushUndo();
                    ed.project.textLayers.remove(t);
                    ed.store.save(ed.project);
                    ed.selectText(null);
                    ed.refreshAll();
                }));
    }

    /** Inline text style (colors, presets). */
    private void showInlineTextStyle(TextLayer t) {
        if (ed.dock == null) return;
        ed.dock.removeAllViews();
        LinearLayout col = new LinearLayout(ed);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(ed.dp(16), ed.dp(8), ed.dp(16), ed.dp(8));
        ed.dock.addView(col, ed.panelParams());
        panelHeader(col, ed.getString(R.string.tool_style), () -> showInlineTextToolbar(t));
        Runnable live = () -> {
            if (ed.preview != null)
                ed.preview.invalidate();
        };
        // Color presets
        final int[] colors = {0xFFFFFFFF,
                0xFFFFD60A, 0xFFF97316, 0xFFEF4444,
                0xFF22C55E, 0xFF3B82F6, 0xFF000000};
        final String[] cnames = {"White",
                "Yellow", "Orange", "Red", "Green",
                "Blue", "Black"};
        HorizontalScrollView hsv =
                new HorizontalScrollView(ed);
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(ed);
        row.setOrientation(LinearLayout.HORIZONTAL);
        hsv.addView(row);
        col.addView(hsv);
        for (int i = 0; i < colors.length; i++) {
            final int ci = i;
            TextView chip = ed.makeChip(cnames[i],
                    t.color == colors[i]);
            LinearLayout.LayoutParams lp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            if (i > 0) lp.setMarginStart(ed.dp(8));
            chip.setLayoutParams(lp);
            chip.setOnClickListener(v -> {
                ed.pushUndo();
                t.color = colors[ci];
                ed.store.save(ed.project);
                for (int j = 0;
                     j < row.getChildCount(); j++) {
                    ed.styleChip((TextView) row
                            .getChildAt(j), j == ci);
                }
                live.run();
            });
            row.addView(chip);
        }
    }

    /**
     * Inline clip toolbar: icons under the timeline.
     * Tapping an icon shows its controls inline.
     */
    void showInlineClipToolbar(Clip c) {
        if (ed.dock == null) return;
        LinearLayout row = ed.toolRow();
        row.addView(ed.makeTool(R.drawable.ic_split, "Split", 0, ed::splitSelected));
        row.addView(ed.makeTool(R.drawable.ic_trim, ed.getString(R.string.tool_trim), 0, () -> showInlineTrim(c)));
        row.addView(ed.makeTool(R.drawable.ic_speed, ed.getString(R.string.tool_speed), 0, () -> showInlineSpeed(c)));
        row.addView(ed.makeTool(R.drawable.ic_filter, ed.getString(R.string.tool_filter), 0, () -> showInlineFilter(c)));
        row.addView(ed.makeTool(R.drawable.ic_adjust, ed.getString(R.string.tool_adjust), 0, () -> showInlineAdjust(c)));
        row.addView(ed.makeTool(R.drawable.ic_style, ed.getString(R.string.tool_style), 0, () -> showInlineStyle(c)));
        row.addView(ed.makeTool(R.drawable.ic_transition, ed.getString(R.string.tool_transition), 0, () -> showInlineTransition(c)));
        row.addView(ed.makeTool(R.drawable.ic_effects, ed.getString(R.string.tool_effects), 0, () -> showInlineEffects(c)));
        row.addView(ed.makeTool(R.drawable.ic_transform, I18n.t(ed, "Transform", "\u05E9\u05D9\u05E0\u05D5\u05D9 \u05E6\u05D5\u05E8\u05D4", "Transformar", "Transformer", "Transform"), 0, () -> showInlineTransform(c)));
        row.addView(ed.makeTool(R.drawable.ic_duplicate, ed.getString(R.string.tool_copy), 0, ed::duplicateSelected));
        row.addView(ed.makeTool(R.drawable.ic_delete, ed.getString(R.string.tool_delete), 0, ed::deleteSelected));
    }

    /** Helper to add a tool to a row. */
    /** Header of a tool panel: its name, and a check mark that closes it. */
    private void panelHeader(LinearLayout parent, String title, Runnable close) {
        ed.inlinePanelOpen = true;
        LinearLayout head = new LinearLayout(ed);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView t = new TextView(ed);
        t.setText(title);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        t.setTypeface(ThemeHelper.medium());
        t.setTextColor(ed.text1Color());
        head.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        head.addView(Ui.plainIcon(ed, R.drawable.ic_check, ed.tr("Done"), v -> close.run()),
                new LinearLayout.LayoutParams(ed.dp(44), ed.dp(40)));
        parent.addView(head);
    }



    /** Inline trim controls. */
    private void showInlineTrim(Clip c) {
        if (ed.dock == null) return;
        ed.dock.removeAllViews();
        LinearLayout col = new LinearLayout(ed);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(ed.dp(16), ed.dp(8), ed.dp(16), ed.dp(8));
        ed.dock.addView(col, ed.panelParams());
        panelHeader(col, ed.getString(R.string.tool_trim), () -> showInlineClipToolbar(c));
        Runnable live = () -> {
            if (ed.preview != null)
                ed.preview.invalidate();
            if (ed.timeline != null)
                ed.timeline.invalidate();
        };
        boolean isVideo = "video".equals(c.type);
        long srcDur = isVideo
                ? ed.files.probeVideoDuration(c.src) : 0;
        long maxDur = (isVideo && srcDur > 1000)
                ? srcDur : 600000;
        // Length slider
        col.addView(ed.makeHint("Length"));
        SeekBar lenSb = ed.makeSlider(
                (int) ((maxDur - 500) / 100),
                (int) ((c.durationMs - 500) / 100));
        col.addView(lenSb);
        TextView lenVal = new TextView(ed);
        lenVal.setText(ed.fmtTime(c.durationMs));
        lenVal.setTextColor(EditorActivity.BRAND);
        col.addView(lenVal);
        lenSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(
                            SeekBar sb, int p,
                            boolean fromUser) {
                        if (!fromUser) return;
                        long d = 500 + p * 100L;
                        long cap = maxDur - c.srcStartMs;
                        if (d > cap) d = Math.max(500, cap);
                        c.durationMs = d;
                        ed.relayoutClips();
                        lenVal.setText(ed.fmtTime(d));
                        ed.updateInfoLine();
                        live.run();
                    }
                    public void onStartTrackingTouch(
                            SeekBar sb) {
                        ed.pushUndo();
                    }
                    public void onStopTrackingTouch(
                            SeekBar sb) {
                        ed.store.save(ed.project);
                    }
                });
        TextView splitBtn = ed.makeChip("\u2702\uFE0F " + ed.getString(R.string.split_at_playhead), true);
        LinearLayout.LayoutParams sblp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sblp.topMargin = ed.dp(8);
        splitBtn.setLayoutParams(sblp);
        splitBtn.setOnClickListener(v -> ed.splitSelected());
        col.addView(splitBtn);
    }

    /** Inline style controls (one-tap looks). */
    /** A look preset: name, filter, then brightness, contrast, saturation and warmth in percent. */
    private static void applyLook(Clip c, String[] look) {
        c.filter = look[1];
        c.brightness = Integer.parseInt(look[2]) / 100f;
        c.contrast = Integer.parseInt(look[3]) / 100f;
        c.saturation = Integer.parseInt(look[4]) / 100f;
        c.warmth = Integer.parseInt(look[5]) / 100f;
    }

    private void showInlineStyle(Clip c) {
        if (ed.dock == null) return;
        ed.dock.removeAllViews();
        LinearLayout col = new LinearLayout(ed);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(ed.dp(16), ed.dp(8), ed.dp(16), ed.dp(8));
        ed.dock.addView(col, ed.panelParams());
        panelHeader(col, ed.getString(R.string.tool_style), () -> showInlineClipToolbar(c));
        col.addView(ed.makeHint(I18n.t(ed, "One tap — full cinematic look", "\u05DC\u05D7\u05D9\u05E6\u05D4 \u05D0\u05D7\u05EA \u2014 \u05DE\u05E8\u05D0\u05D4 \u05DE\u05DC\u05D0", "Un toque — estilo completo", "Un geste — style complet", "Ein Tippen — kompletter Look")));
        Runnable live = () -> {
            if (ed.preview != null)
                ed.preview.invalidate();
        };
        final String[][] styles = {
                {"Natural", "none", "0", "100",
                        "100", "0"},
                {"Cinematic", "warm", "-10", "110",
                        "90", "20"},
                {"Vibrant", "vivid", "5", "120",
                        "140", "0"},
                {"Moody", "cool", "-15", "90",
                        "70", "0"},
                {"B&W Film", "bw", "0", "110",
                        "0", "0"},
        };
        Clip[] looks = new Clip[styles.length];
        String[] names = new String[styles.length];
        int sel = -1;
        for (int i = 0; i < styles.length; i++) {
            looks[i] = c.copy();
            names[i] = styles[i][0];
            applyLook(looks[i], styles[i]);
            if (styles[i][1].equals(c.filter) && Math.abs(looks[i].contrast - c.contrast) < 0.01f
                    && Math.abs(looks[i].saturation - c.saturation) < 0.01f) sel = i;
        }
        ed.thumbs.addLookTiles(col, c, looks, names, sel, i -> {
            ed.pushUndo();
            applyLook(c, styles[i]);
            ed.store.save(ed.project);
            live.run();
            showInlineStyle(c);
        });

        // Split screen can't work with clips that play one after another, so it is only
        // shown for older projects that already use it (to let people turn it off).
        if (c.splitMode == null || "none".equals(c.splitMode)) return;
        TextView splitTitle = new TextView(ed);
        splitTitle.setText(ed.getString(R.string.split_screen));
        splitTitle.setTextColor(ed.text2Color());
        splitTitle.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 13);
        splitTitle.setPadding(0, ed.dp(16), 0, ed.dp(8));
        col.addView(splitTitle);
        LinearLayout splitRow = new LinearLayout(ed);
        splitRow.setOrientation(
                LinearLayout.HORIZONTAL);
        col.addView(splitRow);
        final String[] splitVals = {"none",
                "left", "right", "top", "bottom"};
        final String[] splitNames = {"None",
                "Left", "Right", "Top", "Bottom"};
        for (int i = 0; i < splitVals.length; i++) {
            final int fi = i;
            TextView chip2 = ed.makeChip(splitNames[i],
                    splitVals[i].equals(c.splitMode));
            LinearLayout.LayoutParams lp2 =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            if (i > 0) lp2.setMarginStart(ed.dp(8));
            chip2.setLayoutParams(lp2);
            chip2.setOnClickListener(v -> {
                ed.pushUndo();
                c.splitMode = splitVals[fi];
                // Split clips shouldn't be PIP
                if (!"none".equals(c.splitMode)) {
                    c.pip = false;
                }
                ed.store.save(ed.project);
                for (int j = 0;
                     j < splitRow.getChildCount();
                     j++) {
                    ed.styleChip((TextView) splitRow
                            .getChildAt(j), j == fi);
                }
                live.run();
            });
            splitRow.addView(chip2);
        }
    }

    /** Sub-panel filter chips. */
    private void showInlineFilter(Clip c) {
        if (ed.dock == null) return;
        ed.dock.removeAllViews();
        LinearLayout col = new LinearLayout(ed);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(ed.dp(16), ed.dp(2), ed.dp(16), ed.dp(10));
        ed.dock.addView(col, ed.panelParams());
        panelHeader(col, ed.getString(R.string.tool_filter), () -> showInlineClipToolbar(c));
        final String[] filters = {"none", "warm", "cool", "vivid", "film8mm", "vhs", "bw", "sepia", "vignette"};
        final String[] names = {"None", "Warm", "Cool", "Vivid", "8mm", "VHS", "B&W", "Sepia", "Vignette"};
        Clip[] looks = new Clip[filters.length];
        int sel = 0;
        for (int i = 0; i < filters.length; i++) {
            looks[i] = c.copy();
            looks[i].filter = filters[i];
            if (filters[i].equals(c.filter)) sel = i;
        }
        ed.thumbs.addLookTiles(col, c, looks, names, sel, i -> {
            ed.pushUndo();
            c.filter = filters[i];
            ed.store.save(ed.project);
            if (ed.preview != null) ed.preview.invalidate();
            showInlineFilter(c);
        });
        if (ed.project.clips.size() > 1) {
            TextView all = ed.makeChip(I18n.t(ed, "Apply to all clips", "\u05D4\u05D7\u05DC \u05E2\u05DC \u05DB\u05DC \u05D4\u05E7\u05DC\u05D9\u05E4\u05D9\u05DD", "Aplicar a todos", "Appliquer \u00E0 tous", "Auf alle anwenden"), false);
            all.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
            lp.topMargin = ed.dp(8);
            all.setOnClickListener(v -> {
                ed.pushUndo();
                for (Clip k : ed.project.clips) if (k != null) k.filter = c.filter;
                ed.store.save(ed.project);
                if (ed.preview != null) ed.preview.invalidate();
                ed.toast(I18n.t(ed, "Filter applied to all clips", "\u05D4\u05E4\u05D9\u05DC\u05D8\u05E8 \u05D4\u05D5\u05D7\u05DC \u05E2\u05DC \u05DB\u05DC \u05D4\u05E7\u05DC\u05D9\u05E4\u05D9\u05DD", "Filtro aplicado a todos", "Filtre appliqu\u00E9 \u00E0 tous", "Filter auf alle angewendet"));
            });
            col.addView(all, lp);
        }
    }

    /** Inline Transform & Crop controls (Rotate, Flip H/V, Scale, Position, Volume). */
    private void showInlineTransform(Clip c) {
        if (ed.dock == null) return;
        ed.dock.removeAllViews();
        LinearLayout col = new LinearLayout(ed);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(ed.dp(16), ed.dp(8), ed.dp(16), ed.dp(8));
        ed.dock.addView(col, ed.panelParams());
        panelHeader(col, I18n.t(ed, "Transform & Audio", "\u05E1\u05D9\u05D1\u05D5\u05D1, \u05D6\u05D5\u05DD \u05D5\u05E9\u05DE\u05E2", "Transformar y Audio", "Transformer & Audio", "Transformieren & Audio"), () -> showInlineClipToolbar(c));
        Runnable live = () -> {
            if (ed.preview != null) {
                ed.preview.markAudioDirty();
                ed.preview.invalidate();
            }
        };
        LinearLayout actionRow = new LinearLayout(ed);
        actionRow.setOrientation(LinearLayout.HORIZONTAL);
        actionRow.setPadding(0, ed.dp(8), 0, ed.dp(8));
        col.addView(actionRow);
        TextView rotBtn = ed.makeChip("\u21BB 90\u00B0", false);
        rotBtn.setOnClickListener(v -> {
            ed.pushUndo();
            c.rotation = (c.rotation + 90f) % 360f;
            ed.store.save(ed.project);
            live.run();
        });
        actionRow.addView(rotBtn);
        TextView flipHBtn = ed.makeChip("\u2194 " + I18n.t(ed, "Flip H", "\u05D4\u05E4\u05D5\u05DA \u05D0\u05D5\u05E4\u05E7\u05D9", "Voltear H", "Miroir H", "Spiegeln H"), c.flipH);
        LinearLayout.LayoutParams fhlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        fhlp.setMarginStart(ed.dp(8));
        flipHBtn.setLayoutParams(fhlp);
        flipHBtn.setOnClickListener(v -> {
            ed.pushUndo();
            c.flipH = !c.flipH;
            ed.styleChip(flipHBtn, c.flipH);
            ed.store.save(ed.project);
            live.run();
        });
        actionRow.addView(flipHBtn);
        TextView flipVBtn = ed.makeChip("\u2195 " + I18n.t(ed, "Flip V", "\u05D4\u05E4\u05D5\u05DA \u05D0\u05E0\u05DB\u05D9", "Voltear V", "Miroir V", "Spiegeln V"), c.flipV);
        LinearLayout.LayoutParams fvlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        fvlp.setMarginStart(ed.dp(8));
        flipVBtn.setLayoutParams(fvlp);
        flipVBtn.setOnClickListener(v -> {
            ed.pushUndo();
            c.flipV = !c.flipV;
            ed.styleChip(flipVBtn, c.flipV);
            ed.store.save(ed.project);
            live.run();
        });
        actionRow.addView(flipVBtn);
        col.addView(ed.labeledSlider(I18n.t(ed, "Zoom %", "\u05D6\u05D5\u05DD %", "Zoom %", "Zoom %", "Zoom %"),
                50, 300, Math.round(c.scale * 100), v -> {
                    c.scale = v / 100f;
                    ed.store.save(ed.project);
                    live.run();
                }));
        if ("video".equals(c.type)) {
            col.addView(ed.labeledSlider(I18n.t(ed, "Clip Volume %", "\u05E2\u05D5\u05E6\u05DE\u05EA \u05E7\u05DC\u05D9\u05E4 %", "Volumen %", "Volume %", "Lautst\u00E4rke %"),
                    0, 150, c.muted ? 0 : Math.round(c.volume * 100), v -> {
                        c.volume = v / 100f;
                        c.muted = (v == 0);
                        ed.store.save(ed.project);
                        live.run();
                    }));
        }
    }

    /** Inline adjust sliders (fixed -100..+100 brightness/warmth & 0..200 contrast/saturation + Reset). */
    private void showInlineAdjust(Clip c) {
        if (ed.dock == null) return;
        ed.dock.removeAllViews();
        LinearLayout col = new LinearLayout(ed);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(ed.dp(16), ed.dp(8), ed.dp(16), ed.dp(8));
        ed.dock.addView(col, ed.panelParams());
        panelHeader(col, ed.getString(R.string.tool_adjust), () -> showInlineClipToolbar(c));
        TextView resetBtn = ed.makeChip(I18n.t(ed, "Reset", "\u05D0\u05D9\u05E4\u05D5\u05E1", "Restablecer", "R\u00E9initialiser", "Zur\u00FCcksetzen"), false);
        resetBtn.setOnClickListener(v -> {
            ed.pushUndo();
            c.brightness = 0f;
            c.contrast = 1f;
            c.saturation = 1f;
            c.warmth = 0f;
            c.opacity = 1f;
            ed.store.save(ed.project);
            if (ed.preview != null) ed.preview.invalidate();
            showInlineAdjust(c);
        });
        LinearLayout head = (LinearLayout) col.getChildAt(0);
        head.addView(resetBtn, 1);
        Runnable live = () -> {
            if (ed.preview != null) ed.preview.invalidate();
        };
        col.addView(ed.labeledSlider(I18n.t(ed, "Brightness", "\u05D1\u05D4\u05D9\u05E8\u05D5\u05EA", "Brillo", "Luminosit\u00E9", "Helligkeit"),
                -100, 100, Math.round(c.brightness * 100), v -> {
                    c.brightness = v / 100f;
                    ed.store.save(ed.project);
                    live.run();
                }));
        col.addView(ed.labeledSlider(I18n.t(ed, "Contrast", "\u05E0\u05D9\u05D2\u05D5\u05D3\u05D9\u05D5\u05EA", "Contraste", "Contraste", "Kontrast"),
                0, 200, Math.round(c.contrast * 100), v -> {
                    c.contrast = v / 100f;
                    ed.store.save(ed.project);
                    live.run();
                }));
        col.addView(ed.labeledSlider(I18n.t(ed, "Saturation", "\u05E8\u05D5\u05D5\u05D9\u05D4", "Saturaci\u00F3n", "Saturation", "S\u00E4ttigung"),
                0, 200, Math.round(c.saturation * 100), v -> {
                    c.saturation = v / 100f;
                    ed.store.save(ed.project);
                    live.run();
                }));
        col.addView(ed.labeledSlider(I18n.t(ed, "Warmth", "\u05D7\u05DE\u05D9\u05DE\u05D5\u05EA", "Calidez", "Chaleur", "W\u00E4rme"),
                -100, 100, Math.round(c.warmth * 100), v -> {
                    c.warmth = v / 100f;
                    ed.store.save(ed.project);
                    live.run();
                }));
        col.addView(ed.labeledSlider(I18n.t(ed, "Opacity", "\u05D0\u05D8\u05D9\u05DE\u05D5\u05EA", "Opacidad", "Opacit\u00E9", "Deckkraft"),
                0, 100, Math.round(c.opacity * 100), v -> {
                    c.opacity = v / 100f;
                    ed.store.save(ed.project);
                    live.run();
                }));
    }

    /** Inline transition picker. */
    void showInlineTransition(Clip c) {
        if (ed.dock == null) return;
        ed.dock.removeAllViews();
        LinearLayout col = new LinearLayout(ed);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(ed.dp(16), ed.dp(8), ed.dp(16), ed.dp(8));
        ed.dock.addView(col, ed.panelParams());
        panelHeader(col, ed.getString(R.string.tool_transition), () -> showInlineClipToolbar(c));
        col.addView(ed.makeHint(I18n.t(ed, "How this clip transitions in", "\u05D0\u05D9\u05DA \u05D4\u05E7\u05DC\u05D9\u05E4 \u05E0\u05DB\u05E0\u05E1", "C\u00F3mo inicia este clip", "Transition d'entr\u00E9e", "\u00DCbergang am Clip-Anfang")));
        Runnable live = () -> {
            if (ed.preview != null)
                ed.preview.invalidate();
        };
        final String[] vals = {"none", "fade",
                "slide", "zoom", "wipe", "glitch"};
        final String[] names = {"None", "Fade",
                "Slide", "Zoom", "Wipe", "Glitch"};
        HorizontalScrollView hsv =
                new HorizontalScrollView(ed);
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(ed);
        row.setOrientation(LinearLayout.HORIZONTAL);
        hsv.addView(row);
        col.addView(hsv);
        for (int i = 0; i < vals.length; i++) {
            final int fi = i;
            TextView chip = ed.makeChip(names[i],
                    vals[i].equals(c.transitionIn));
            LinearLayout.LayoutParams lp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            if (i > 0) lp.setMarginStart(ed.dp(8));
            chip.setLayoutParams(lp);
            chip.setOnClickListener(v -> {
                ed.pushUndo();
                c.transitionIn = vals[fi];
                ed.store.save(ed.project);
                for (int j = 0;
                     j < row.getChildCount(); j++) {
                    ed.styleChip((TextView) row
                            .getChildAt(j), j == fi);
                }
                live.run();
            });
            row.addView(chip);
        }
    }

    /** Inline speed controls. */
    private void showInlineSpeed(Clip c) {
        if (ed.dock == null) return;
        ed.dock.removeAllViews();
        LinearLayout col = new LinearLayout(ed);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(ed.dp(16), ed.dp(8), ed.dp(16), ed.dp(8));
        ed.dock.addView(col, ed.panelParams());
        panelHeader(col, ed.getString(R.string.tool_speed), () -> showInlineClipToolbar(c));
        Runnable live = () -> {
            if (ed.preview != null)
                ed.preview.invalidate();
            if (ed.timeline != null)
                ed.timeline.invalidate();
        };
        final float[] speeds =
                {0.25f, 0.5f, 1f, 1.5f, 2f, 4f};
        HorizontalScrollView hsv =
                new HorizontalScrollView(ed);
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(ed);
        row.setOrientation(LinearLayout.HORIZONTAL);
        hsv.addView(row);
        col.addView(hsv);
        for (float sp : speeds) {
            TextView chip = ed.makeChip(
                    (sp == (int) sp
                            ? String.valueOf((int) sp)
                            : String.valueOf(sp)) + "x",
                    Math.abs(c.speed - sp) < 0.01f);
            LinearLayout.LayoutParams lp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            lp.setMarginStart(ed.dp(8));
            chip.setLayoutParams(lp);
            final float fsp = sp;
            chip.setOnClickListener(v -> {
                ed.pushUndo();
                if ("video".equals(c.type)) {
                    c.durationMs = Math.max(300, Math.round(c.durationMs * c.speed / fsp));
                }
                c.speed = fsp;
                ed.relayoutClips();
                if (ed.timeline != null) ed.timeline.invalidate();
                ed.store.save(ed.project);
                for (int j = 0;
                     j < row.getChildCount(); j++) {
                    ed.styleChip((TextView) row
                            .getChildAt(j),
                            Math.abs(
                                    ((TextView) row
                                            .getChildAt(j))
                                            .getText()
                                            .toString()
                                            .replace(
                                                    "x",
                                                    "")
                                            .equals(String
                                                    .valueOf(
                                                            fsp))
                                            ? 0 : 1)
                                    < 0.01f);
                }
                live.run();
                showInlineSpeed(c); // refresh
            });
            row.addView(chip);
        }
    }

    /** Inline effects (reverse, freeze, PIP, etc.). */
    private void showInlineEffects(Clip c) {
        if (ed.dock == null) return;
        ed.dock.removeAllViews();
        LinearLayout col = new LinearLayout(ed);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(ed.dp(16), ed.dp(8), ed.dp(16), ed.dp(8));
        ed.dock.addView(col, ed.panelParams());
        panelHeader(col, ed.getString(R.string.tool_effects), () -> showInlineClipToolbar(c));
        Runnable live = () -> {
            if (ed.preview != null)
                ed.preview.invalidate();
        };
        LinearLayout row = new LinearLayout(ed);
        row.setOrientation(LinearLayout.HORIZONTAL);
        col.addView(row);
        boolean isVideo = "video".equals(c.type);
        String[] names = isVideo
                ? new String[]{"Reverse", "Freeze",
                        "PIP", "Green screen"}
                : new String[]{"PIP", "Green screen"};
        for (String nm : names) {
            boolean on = "Reverse".equals(nm)
                    ? c.reversed
                    : "Freeze".equals(nm)
                            ? c.freezeFrame
                            : "Green screen".equals(nm)
                                    ? c.chromaKey
                                    : c.pip;
            TextView chip = ed.makeChip(nm, on);
            LinearLayout.LayoutParams lp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            lp.setMarginStart(ed.dp(8));
            chip.setLayoutParams(lp);
            chip.setOnClickListener(v -> {
                ed.pushUndo();
                if ("Reverse".equals(nm))
                    c.reversed = !c.reversed;
                else if ("Freeze".equals(nm))
                    c.freezeFrame = !c.freezeFrame;
                else if ("Green screen".equals(nm))
                    c.chromaKey = !c.chromaKey;
                else
                    c.pip = !c.pip;
                ed.store.save(ed.project);
                live.run();
                showInlineEffects(c); // refresh
            });
            row.addView(chip);
        }
    }

    void showInlineShapeToolbar(com.novacut.mobile.models.ShapeLayer s) {
        if (ed.dock == null) return;
        LinearLayout row = ed.toolRow();
        row.addView(ed.makeTool(R.drawable.ic_edit,
                ed.getString(R.string.action_edit), 0xFF8B5CF6,
                () -> openShapeEditor(s)));
        row.addView(ed.makeTool(R.drawable.ic_star,
                I18n.t(ed, s.filled ? "Outline" : "Fill", s.filled ? "\u05DE\u05E1\u05D2\u05E8\u05EA" : "\u05DE\u05D9\u05DC\u05D5\u05D9"),
                ed.text1Color(), () -> {
                    ed.pushUndo();
                    s.filled = !s.filled;
                    ed.store.save(ed.project);
                    ed.refreshAll();
                }));
        row.addView(ed.makeTool(R.drawable.ic_delete,
                ed.getString(R.string.action_delete), 0xFFEF4444, () -> {
                    ed.pushUndo();
                    ed.project.shapes.remove(s);
                    ed.store.save(ed.project);
                    ed.selectShape(null);
                    ed.refreshAll();
                }));
    }

    void openShapeEditor(com.novacut.mobile.models.ShapeLayer s) {
        if (s == null) return;
        ed.pushUndo();
        EditorActivity.Sheet sh = ed.openBottomSheet(I18n.t(ed, "Edit Shape", "\u05E2\u05E8\u05D9\u05DB\u05EA \u05E6\u05D5\u05E8\u05D4", "Editar Forma", "Modifier la Forme", "Form bearbeiten"));
        LinearLayout body = sh.body;
        Runnable live = () -> {
            if (ed.timeline != null) ed.timeline.setProject(ed.project);
            if (ed.preview != null) ed.preview.invalidate();
        };

        body.addView(ed.makeSectionLabel(I18n.t(ed, "Size & Rotation", "\u05D2\u05D5\u05D3\u05DC \u05D5\u05E1\u05D9\u05D1\u05D5\u05D1", "Tama\u00F1o y Rotaci\u00F3n", "Taille et Rotation", "Gr\u00F6\u00DFe & Drehung")));
        body.addView(ed.labeledSlider(I18n.t(ed, "Size %", "\u05D2\u05D5\u05D3\u05DC %", "Tama\u00F1o %", "Taille %", "Gr\u00F6\u00DFe %"),
                5, 80, Math.round(s.size * 100), v -> {
                    s.size = v / 100f;
                    live.run();
                }));
        body.addView(ed.labeledSlider(I18n.t(ed, "Rotation \u00B0", "\u05E1\u05D9\u05D1\u05D5\u05D1 \u00B0", "Rotaci\u00F3n \u00B0", "Rotation \u00B0", "Drehung \u00B0"),
                0, 360, Math.round(s.rotation), v -> {
                    s.rotation = v;
                    live.run();
                }));
        body.addView(ed.labeledSlider(I18n.t(ed, "Duration (ds)", "\u05DE\u05E9\u05DA", "Duraci\u00F3n", "Dur\u00E9e", "Dauer"),
                5, 100, (int) (s.durationMs / 100), v -> {
                    s.durationMs = v * 100L;
                    live.run();
                }));

        body.addView(ed.makeSectionLabel(I18n.t(ed, "Color", "\u05E6\u05D1\u05E2", "Color", "Couleur", "Farbe")));
        LinearLayout colorRow = new LinearLayout(ed);
        colorRow.setOrientation(LinearLayout.HORIZONTAL);
        body.addView(colorRow);
        final int[] colorVals = {EditorActivity.BRAND, 0xFFFF6B35, 0xFFEF4444, 0xFF22C55E, 0xFFFFD60A, 0xFFFFFFFF};
        final java.util.ArrayList<TextView> dots = new java.util.ArrayList<>();
        for (int cv : colorVals) {
            final int fCv = cv;
            TextView dot = new TextView(ed);
            LinearLayout.LayoutParams dlp = new LinearLayout.LayoutParams(ed.dp(42), ed.dp(42));
            if (colorRow.getChildCount() > 0) dlp.setMarginStart(ed.dp(10));
            dot.setLayoutParams(dlp);
            ed.styleColorDot(dot, cv, s.color == cv);
            dot.setOnClickListener(v -> {
                s.color = fCv;
                for (int i = 0; i < dots.size(); i++) {
                    ed.styleColorDot(dots.get(i), colorVals[i], colorVals[i] == fCv);
                }
                live.run();
            });
            dots.add(dot);
            colorRow.addView(dot);
        }

        sh.dialog.setOnDismissListener(d -> {
            ed.store.save(ed.project);
            ed.refreshAll();
        });
        sh.dialog.show();
    }
}
