package com.novacut.mobile.ui;

import android.graphics.Typeface;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.HorizontalScrollView;
import android.graphics.drawable.GradientDrawable;
import android.widget.SeekBar;
import android.widget.TextView;

import com.novacut.mobile.R;
import com.novacut.mobile.models.TextLayer;

import java.util.ArrayList;

/** The sheet with every setting of a text layer. */
final class TextEditor {
    private final EditorActivity ed;

    TextEditor(EditorActivity activity) {
        ed = activity;
    }

    void openTextEditor(TextLayer t) {
        boolean isNew = (t == null);
        if (isNew) {
            t = new TextLayer();
            t.startMs = ed.preview != null
                    ? ed.preview.getTimeMs() : 0;
            t.durationMs = 2500;
            t.sizeSp = 32;
            t.color = 0xFFFFFFFF;
            t.posX = 0.5f;
            t.posY = 0.85f;
            t.animIn = "fade";
            t.animOut = "none";
        }
        final TextLayer ft = t;
        final boolean fIsNew = isNew;
        ed.pushUndo();
        if (isNew) ed.project.textLayers.add(ft);

        EditorActivity.Sheet sh = ed.openBottomSheet(
                isNew ? I18n.t(ed, "Add Text", "\u05D4\u05D5\u05E1\u05E4\u05EA \u05D8\u05E7\u05E1\u05D8", "A\u00F1adir Texto", "Ajouter Texte", "Text hinzuf\u00FCgen") : I18n.t(ed, "Edit Text", "\u05E2\u05E8\u05D9\u05DB\u05EA \u05D8\u05E7\u05E1\u05D8", "Editar Texto", "Modifier Texte", "Text bearbeiten"));
        LinearLayout body = sh.body;

        Runnable live = () -> {
            if (ed.preview != null) ed.preview.invalidate();
        };

        EditText textInput = new EditText(ed);
        textInput.setHint(I18n.t(ed, "Type something...", "\u05D4\u05E7\u05DC\u05D3 \u05D8\u05E7\u05E1\u05D8...", "Escribe algo...", "\u00C9crivez quelque chose...", "Text eingeben..."));
        textInput.setText(ft.text);
        textInput.setTextColor(ed.text1Color());
        textInput.setHintTextColor(ed.text2Color());
        textInput.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 18);
        textInput.setMinLines(2);
        GradientDrawable inBg = new GradientDrawable();
        inBg.setColor(ed.chipBgColor());
        inBg.setCornerRadius(ed.dp(12));
        textInput.setBackground(inBg);
        textInput.setPadding(ed.dp(14), ed.dp(12), ed.dp(14),
                ed.dp(12));
        textInput.addTextChangedListener(
                new android.text.TextWatcher() {
                    public void beforeTextChanged(
                            CharSequence s, int a, int b,
                            int c) {
                    }

                    public void onTextChanged(
                            CharSequence s, int a, int b,
                            int c) {
                        ft.text = s.toString();
                        live.run();
                    }

                    public void afterTextChanged(
                            android.text.Editable e) {
                    }
                });
        body.addView(textInput);

        // Duration slider.
        body.addView(ed.makeSectionLabel("Duration"));
        LinearLayout durRow = new LinearLayout(ed);
        durRow.setOrientation(LinearLayout.HORIZONTAL);
        durRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView durLab = new TextView(ed);
        durLab.setText(ed.getString(R.string.on_screen));
        durLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        durLab.setTextColor(ed.text1Color());
        durLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        durRow.addView(durLab);
        final TextView durVal = new TextView(ed);
        durVal.setText(ed.fmtTime(ft.durationMs));
        durVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        durVal.setTypeface(ThemeHelper.medium());
        durVal.setTextColor(EditorActivity.BRAND);
        durRow.addView(durVal);
        body.addView(durRow);
        SeekBar durSb = ed.makeSlider(95,
                (int) ((ft.durationMs - 500) / 100));
        body.addView(durSb);
        durSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        ft.durationMs = 500 + p * 100L;
                        durVal.setText(
                                ed.fmtTime(ft.durationMs));
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                });

        // Size slider.
        body.addView(ed.makeSectionLabel("Size"));
        final TextView sizeVal = new TextView(ed);
        LinearLayout sizeRow = new LinearLayout(ed);
        sizeRow.setOrientation(LinearLayout.HORIZONTAL);
        sizeRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView sizeLab = new TextView(ed);
        sizeLab.setText(ed.getString(R.string.text_size));
        sizeLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        sizeLab.setTextColor(ed.text1Color());
        sizeLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        sizeRow.addView(sizeLab);
        sizeVal.setText(((int) ft.sizeSp) + "sp");
        sizeVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        sizeVal.setTypeface(ThemeHelper.medium());
        sizeVal.setTextColor(EditorActivity.BRAND);
        sizeRow.addView(sizeVal);
        body.addView(sizeRow);
        SeekBar sizeSb = ed.makeSlider(84,
                ((int) ft.sizeSp) - 12);
        body.addView(sizeSb);
        sizeSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        ft.sizeSp = 12 + p;
                        sizeVal.setText(
                                ((int) ft.sizeSp) + "sp");
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                });

        // Color swatches.
        body.addView(ed.makeSectionLabel("Color"));
        LinearLayout colorRow = new LinearLayout(ed);
        colorRow.setOrientation(LinearLayout.HORIZONTAL);
        colorRow.setGravity(Gravity.CENTER_VERTICAL);
        body.addView(colorRow);
        final int[] colorVals = {0xFFFFFFFF, 0xFF000000,
                0xFFFFD60A, 0xFFFF4F9A, 0xFF7C5CFF, 0xFF22C55E, 0xFF7DD3FC};
        final java.util.ArrayList<TextView> dots =
                new java.util.ArrayList<>();
        for (int cv : colorVals) {
            final int fCv = cv;
            TextView dot = new TextView(ed);
            int ds = ed.dp(46);
            LinearLayout.LayoutParams dlp =
                    new LinearLayout.LayoutParams(ds,
                            ds);
            if (colorRow.getChildCount() > 0) {
                dlp.setMarginStart(ed.dp(12));
            }
            dot.setLayoutParams(dlp);
            ed.styleColorDot(dot, cv,
                    ft.color == cv);
            dot.setOnClickListener(v -> {
                ft.color = fCv;
                for (int i = 0; i < dots.size();
                     i++) {
                    ed.styleColorDot(dots.get(i),
                            colorVals[i],
                            colorVals[i] == fCv);
                }
                live.run();
            });
            dots.add(dot);
            colorRow.addView(dot);
        }

        // Style presets: color + background in one tap.
        body.addView(ed.makeSectionLabel(I18n.t(ed, "Style", "\u05E1\u05D2\u05E0\u05D5\u05DF", "Estilo", "Style", "Stil")));
        HorizontalScrollView styleScroll = new HorizontalScrollView(ed);
        styleScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout styleRow = new LinearLayout(ed);
        styleScroll.addView(styleRow);
        body.addView(styleScroll);
        final String[] styleNames = {
                I18n.t(ed, "Classic", "\u05E7\u05DC\u05D0\u05E1\u05D9", "Cl\u00E1sico", "Classique", "Klassisch"),
                I18n.t(ed, "Box", "\u05EA\u05D9\u05D1\u05D4", "Caja", "Bo\u00EEte", "Box"),
                I18n.t(ed, "Neon", "\u05E0\u05D9\u05D0\u05D5\u05DF", "Ne\u00F3n", "N\u00E9on", "Neon"),
                I18n.t(ed, "Highlight", "\u05D4\u05D3\u05D2\u05E9\u05D4", "Resaltado", "Surlign\u00E9", "Marker")};
        final int[][] styleVals = { // text color, background
                {0xFFFFFFFF, 0}, {0xFFFFFFFF, 0xCC000000}, {0xFFFFFFFF, 0xE6FF4F9A}, {0xFF111111, 0xFFFFD60A}};
        for (int i = 0; i < styleNames.length; i++) {
            final int si = i;
            TextView chip = ed.makeChip(styleNames[i], ft.color == styleVals[i][0] && ft.bgColor == styleVals[i][1]);
            LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            if (i > 0) slp.setMarginStart(ed.dp(8));
            chip.setLayoutParams(slp);
            chip.setOnClickListener(v -> {
                ft.color = styleVals[si][0];
                ft.bgColor = styleVals[si][1];
                for (int j = 0; j < styleRow.getChildCount(); j++) {
                    ed.styleChip((TextView) styleRow.getChildAt(j), j == si);
                }
                for (int j = 0; j < dots.size(); j++) {
                    ed.styleColorDot(dots.get(j), colorVals[j], colorVals[j] == ft.color);
                }
                live.run();
            });
            styleRow.addView(chip);
        }

        // Font.
        body.addView(ed.makeSectionLabel(I18n.t(ed, "Font", "\u05D2\u05D5\u05E4\u05DF", "Fuente", "Police", "Schrift")));
        LinearLayout fontRow = new LinearLayout(ed);
        body.addView(fontRow);
        final String[] fontVals = {"sans", "display", "serif", "mono"};
        final String[] fontNames = {
                I18n.t(ed, "Modern", "\u05DE\u05D5\u05D3\u05E8\u05E0\u05D9", "Moderna", "Moderne", "Modern"),
                I18n.t(ed, "Bold", "\u05E2\u05D1\u05D4", "Gruesa", "Gras", "Fett"),
                I18n.t(ed, "Serif", "\u05E1\u05E8\u05D9\u05E3", "Serif", "Serif", "Serif"),
                I18n.t(ed, "Mono", "\u05DE\u05D5\u05E0\u05D5", "Mono", "Mono", "Mono")};
        final android.graphics.Typeface[] fontFaces = {
                android.graphics.Typeface.create(android.graphics.Typeface.SANS_SERIF, android.graphics.Typeface.BOLD),
                ThemeHelper.display(),
                android.graphics.Typeface.create(android.graphics.Typeface.SERIF, android.graphics.Typeface.BOLD),
                android.graphics.Typeface.create(android.graphics.Typeface.MONOSPACE, android.graphics.Typeface.BOLD)};
        for (int i = 0; i < fontVals.length; i++) {
            final int fi = i;
            String cur = ft.font == null ? "sans" : ft.font;
            TextView chip = ed.makeChip(fontNames[i], cur.equals(fontVals[i]));
            chip.setTypeface(fontFaces[i]);
            LinearLayout.LayoutParams flp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            if (i > 0) flp.setMarginStart(ed.dp(6));
            chip.setLayoutParams(flp);
            chip.setGravity(Gravity.CENTER);
            chip.setOnClickListener(v -> {
                ft.font = fontVals[fi];
                for (int j = 0; j < fontRow.getChildCount(); j++) {
                    TextView c = (TextView) fontRow.getChildAt(j);
                    ed.styleChip(c, j == fi);
                    c.setTypeface(fontFaces[j]);
                }
                live.run();
            });
            fontRow.addView(chip);
        }

        // Position.
        body.addView(ed.makeSectionLabel("Position"));
        LinearLayout posRow = new LinearLayout(ed);
        posRow.setOrientation(LinearLayout.HORIZONTAL);
        body.addView(posRow);
        String[] posNames = {"Top", "Center", "Bottom"};
        float[] posVals = {0.15f, 0.5f, 0.85f};
        for (int i = 0; i < posNames.length; i++) {
            final int pi = i;
            TextView chip = ed.makeChip(posNames[i],
                    Math.abs(ft.posY - posVals[i])
                            < 0.01f);
            LinearLayout.LayoutParams plp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            if (posRow.getChildCount() > 0) {
                plp.setMarginStart(ed.dp(8));
            }
            chip.setLayoutParams(plp);
            chip.setOnClickListener(v -> {
                ft.posY = posVals[pi];
                for (int j = 0;
                     j < posRow.getChildCount(); j++) {
                    ed.styleChip((TextView) posRow
                                    .getChildAt(j),
                            j == pi);
                }
                live.run();
            });
            posRow.addView(chip);
        }

        // Animate in.
        body.addView(ed.makeSectionLabel("Animate in"));
        final String[] animNames = {"None", "Fade",
                "Slide up", "Slide down", "Zoom",
                "Typewriter"};
        final String[] animVals = {"none", "fade",
                "slide-up", "slide-down", "zoom",
                "typewriter"};
        HorizontalScrollView asv =
                new HorizontalScrollView(ed);
        asv.setHorizontalScrollBarEnabled(false);
        LinearLayout arow = new LinearLayout(ed);
        arow.setOrientation(LinearLayout.HORIZONTAL);
        asv.addView(arow);
        body.addView(asv);
        for (int i = 0; i < animNames.length; i++) {
            final int ai = i;
            TextView chip = ed.makeChip(animNames[i],
                    animVals[i].equals(ft.animIn));
            LinearLayout.LayoutParams alp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            if (arow.getChildCount() > 0) {
                alp.setMarginStart(ed.dp(8));
            }
            chip.setLayoutParams(alp);
            chip.setOnClickListener(v -> {
                ft.animIn = animVals[ai];
                for (int j = 0;
                     j < arow.getChildCount(); j++) {
                    ed.styleChip((TextView) arow
                                    .getChildAt(j),
                            j == ai);
                }
                live.run();
            });
            arow.addView(chip);
        }

        // Animate out.
        body.addView(ed.makeSectionLabel("Animate out"));
        LinearLayout orow = new LinearLayout(ed);
        orow.setOrientation(LinearLayout.HORIZONTAL);
        body.addView(orow);
        final String[] outNames = {"None", "Fade"};
        final String[] outVals = {"none", "fade"};
        for (int i = 0; i < outNames.length; i++) {
            final int oi = i;
            TextView chip = ed.makeChip(outNames[i],
                    outVals[i].equals(ft.animOut));
            LinearLayout.LayoutParams olp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            if (orow.getChildCount() > 0) {
                olp.setMarginStart(ed.dp(8));
            }
            chip.setLayoutParams(olp);
            chip.setOnClickListener(v -> {
                ft.animOut = outVals[oi];
                for (int j = 0;
                     j < orow.getChildCount(); j++) {
                    ed.styleChip((TextView) orow
                                    .getChildAt(j),
                            j == oi);
                }
                live.run();
            });
            orow.addView(chip);
        }

        if (!fIsNew) {
            TextView delBtn = new TextView(ed);
            delBtn.setText(I18n.t(ed, "Delete Text", "\u05DE\u05D7\u05E7 \u05D8\u05E7\u05E1\u05D8", "Eliminar Texto", "Supprimer Texte", "Text l\u00F6schen"));
            delBtn.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            delBtn.setTypeface(ThemeHelper.medium());
            delBtn.setTextColor(0xFFEF4444);
            delBtn.setGravity(Gravity.CENTER);
            delBtn.setPadding(ed.dp(12), ed.dp(14), ed.dp(12),
                    ed.dp(14));
            GradientDrawable delBg =
                    new GradientDrawable();
            delBg.setColor(ThemeHelper.dangerBg(ed));
            delBg.setCornerRadius(ed.dp(12));
            delBtn.setBackground(delBg);
            LinearLayout.LayoutParams dlp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .MATCH_PARENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            dlp.topMargin = ed.dp(18);
            delBtn.setLayoutParams(dlp);
            delBtn.setOnClickListener(v -> {
                ed.project.textLayers.remove(ft);
                sh.dialog.dismiss();
            });
            body.addView(delBtn);
        }

        sh.dialog.setOnDismissListener(d -> {
            if (fIsNew && (ft.text == null
                    || ft.text.trim().isEmpty())) {
                ed.project.textLayers.remove(ft);
            }
            ed.store.save(ed.project);
            ed.refreshAll();
            ed.refreshTextSheet();
        });
        if (ed.preview != null) {
            ed.preview.seekTo(ft.startMs);
            ed.syncPlayOverlay();
        }
        sh.dialog.show();
    }
}
