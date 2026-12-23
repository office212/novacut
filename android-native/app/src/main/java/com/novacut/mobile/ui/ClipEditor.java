package com.novacut.mobile.ui;

import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.HorizontalScrollView;
import android.graphics.drawable.GradientDrawable;
import android.widget.SeekBar;
import android.widget.TextView;

import com.novacut.mobile.R;
import com.novacut.mobile.models.Clip;

import java.util.ArrayList;

/** The sheet with every setting of a video or photo clip. */
final class ClipEditor {
    private final EditorActivity ed;

    ClipEditor(EditorActivity activity) {
        ed = activity;
    }

    // ---------------- Clip editing: trim & split ----------------

    /** Edit dialog: trim duration/start offset, or split the clip. */
    /** Visual clip editor: bottom sheet, sliders, chips, live preview. */
    void openClipEditor(Clip c) {
        ed.pushUndo();
        final boolean isVideo = "video".equals(c.type);
        final boolean isImage = "image".equals(c.type);
        final long srcDur = isVideo ? ed.files.probeVideoDuration(c.src) : 0;
        final boolean hasSrc = isVideo && srcDur > 1000;
        final long maxDur = hasSrc ? srcDur
                : 600000; // 10 min for images/colors

        final android.app.Dialog sheet =
                new android.app.Dialog(ed);
        sheet.requestWindowFeature(
                android.view.Window.FEATURE_NO_TITLE);

        LinearLayout root = new LinearLayout(ed);
        root.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable sheetBg = new GradientDrawable();
        sheetBg.setColor(
                com.novacut.mobile.ui.ThemeHelper.cardBg(ed));
        float cr = ed.dp(24);
        sheetBg.setCornerRadii(
                new float[]{cr, cr, cr, cr, 0, 0, 0, 0});
        root.setBackground(sheetBg);
        int pad = ed.dp(20);
        root.setPadding(pad, ed.dp(10), pad, ed.dp(20));

        TextView handle = new TextView(ed);
        GradientDrawable hbg = new GradientDrawable();
        hbg.setColor(ed.cardBorderColor());
        hbg.setCornerRadius(ed.dp(3));
        handle.setBackground(hbg);
        LinearLayout.LayoutParams hlp =
                new LinearLayout.LayoutParams(ed.dp(44), ed.dp(5));
        hlp.gravity = Gravity.CENTER_HORIZONTAL;
        handle.setLayoutParams(hlp);
        root.addView(handle);

        LinearLayout header = new LinearLayout(ed);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(0, ed.dp(10), 0, ed.dp(2));
        root.addView(header);
        TextView name = new TextView(ed);
        name.setText(ed.clipDisplayName(c));
        name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        name.setTypeface(ThemeHelper.medium());
        name.setTextColor(ed.text1Color());
        name.setSingleLine(true);
        name.setEllipsize(
                android.text.TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams nlp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        name.setLayoutParams(nlp);
        header.addView(name);
        TextView done = new TextView(ed);
        done.setText(ed.getString(R.string.action_done));
        done.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        done.setTypeface(ThemeHelper.medium());
        done.setTextColor(EditorActivity.BRAND);
        done.setPadding(ed.dp(16), ed.dp(8), ed.dp(4), ed.dp(8));
        done.setOnClickListener(v -> sheet.dismiss());
        header.addView(done);

        ScrollView sv = new ScrollView(ed);
        sv.setVerticalScrollBarEnabled(false);
        LinearLayout body = new LinearLayout(ed);
        body.setOrientation(LinearLayout.VERTICAL);
        sv.addView(body);
        root.addView(sv, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        Runnable live = () -> {
            ed.relayoutClips();
            if (ed.timeline != null) {
                ed.timeline.setProject(ed.project);
            }
            ed.updateInfoLine();
            if (ed.preview != null) ed.preview.invalidate();
        };

        // ---------- Trim ----------
        body.addView(ed.makeSectionLabel("Trim"));
        final TextView durVal = new TextView(ed);
        final SeekBar durSb;
        {
            LinearLayout row = new LinearLayout(ed);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            TextView lab = new TextView(ed);
            lab.setText(ed.getString(R.string.length));
            lab.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            lab.setTextColor(ed.text1Color());
            LinearLayout.LayoutParams llp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            lab.setLayoutParams(llp);
            row.addView(lab);
            durVal.setText(ed.fmtTime(c.durationMs));
            durVal.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            durVal.setTypeface(ThemeHelper.medium());
            durVal.setTextColor(EditorActivity.BRAND);
            row.addView(durVal);
            body.addView(row);
            durSb = ed.makeSlider(
                    (int) ((maxDur - 500) / 100),
                    (int) ((c.durationMs - 500) / 100));
            body.addView(durSb);
            durSb.setOnSeekBarChangeListener(
                    new SeekBar.OnSeekBarChangeListener() {
                        public void onProgressChanged(
                                SeekBar sb, int p,
                                boolean fromUser) {
                            if (!fromUser) return;
                            long d = 500 + p * 100L;
                            long cap = hasSrc ? c.longestMs(srcDur) : maxDur;
                            if (d > cap) d = Math.max(500,
                                    cap);
                            c.durationMs = d;
                            durVal.setText(ed.fmtTime(d));
                            live.run();
                        }

                        public void onStartTrackingTouch(
                                SeekBar sb) {
                        }

                        public void onStopTrackingTouch(
                                SeekBar sb) {
                        }
                    });
        }
        if (hasSrc) {
            LinearLayout row = new LinearLayout(ed);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(0, ed.dp(8), 0, 0);
            TextView lab = new TextView(ed);
            lab.setText(ed.tr("Start in video"));
            lab.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            lab.setTextColor(ed.text1Color());
            LinearLayout.LayoutParams llp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            lab.setLayoutParams(llp);
            row.addView(lab);
            final TextView startVal = new TextView(ed);
            startVal.setText(ed.fmtTime(c.srcStartMs));
            startVal.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            startVal.setTypeface(ThemeHelper.medium());
            startVal.setTextColor(EditorActivity.BRAND);
            row.addView(startVal);
            body.addView(row);
            final SeekBar startSb = ed.makeSlider(
                    (int) ((srcDur - 500) / 100),
                    (int) (c.srcStartMs / 100));
            body.addView(startSb);
            startSb.setOnSeekBarChangeListener(
                    new SeekBar.OnSeekBarChangeListener() {
                        public void onProgressChanged(
                                SeekBar sb, int p,
                                boolean fromUser) {
                            if (!fromUser) return;
                            c.srcStartMs = p * 100L;
                            if (c.durationMs > c.longestMs(srcDur)) {
                                c.durationMs = Math.max(500, c.longestMs(srcDur));
                                durSb.setProgress((int)
                                        ((c.durationMs
                                                - 500)
                                                / 100));
                                durVal.setText(ed.fmtTime(
                                        c.durationMs));
                            }
                            startVal.setText(
                                    ed.fmtTime(c.srcStartMs));
                            live.run();
                        }

                        public void onStartTrackingTouch(
                                SeekBar sb) {
                        }

                        public void onStopTrackingTouch(
                                SeekBar sb) {
                        }
                    });
        }

                // ---------- More options (collapsible) ----------
        final LinearLayout advBody = new LinearLayout(ed);
        advBody.setOrientation(LinearLayout.VERTICAL);
        advBody.setVisibility(LinearLayout.GONE);
        final TextView moreBtn = new TextView(ed);
        moreBtn.setText("\u25B6 " + I18n.t(ed, "All Pro Controls", "\u05DB\u05DC \u05DB\u05DC\u05D9 \u05D4\u05E2\u05E8\u05D9\u05DB\u05D4 \u05D4\u05DE\u05EA\u05E7\u05D3\u05DE\u05D9\u05DD", "Todas las Opciones Pro", "Toutes les Options Pro", "Alle Pro-Optionen"));
        moreBtn.setTextColor(EditorActivity.BRAND);
        moreBtn.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 16);
        moreBtn.setTypeface(ThemeHelper.medium());
        moreBtn.setPadding(0, ed.dp(16), 0, ed.dp(8));
        moreBtn.setOnClickListener(v -> {
            boolean show =
                    advBody.getVisibility()
                            == LinearLayout.GONE;
            advBody.setVisibility(show
                    ? LinearLayout.VISIBLE
                    : LinearLayout.GONE);
            moreBtn.setText(show
                    ? "\u25BC " + I18n.t(ed, "Hide Pro Controls", "\u05D4\u05E1\u05EA\u05E8 \u05DB\u05DC\u05D9\u05DD \u05DE\u05EA\u05E7\u05D3\u05DE\u05D9\u05DD", "Menos Opciones", "Moins d'Options", "Weniger Optionen")
                    : "\u25B6 " + I18n.t(ed, "All Pro Controls", "\u05DB\u05DC \u05DB\u05DC\u05D9 \u05D4\u05E2\u05E8\u05D9\u05DB\u05D4 \u05D4\u05DE\u05EA\u05E7\u05D3\u05DE\u05D9\u05DD", "Todas las Opciones Pro", "Toutes les Options Pro", "Alle Pro-Optionen"));
        });
        body.addView(moreBtn);
        body.addView(advBody);

// ---------- Speed ----------
        advBody.addView(ed.makeSectionLabel("Speed"));
        LinearLayout spRow = new LinearLayout(ed);
        spRow.setOrientation(LinearLayout.HORIZONTAL);
        spRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView spLab = new TextView(ed);
        spLab.setText(ed.getString(R.string.playback_speed));
        spLab.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        spLab.setTextColor(ed.text1Color());
        LinearLayout.LayoutParams splp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        spLab.setLayoutParams(splp);
        spRow.addView(spLab);
        final TextView spVal = new TextView(ed);
        spVal.setText(ed.trimNum(c.speed) + "x");
        spVal.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        spVal.setTypeface(ThemeHelper.medium());
        spVal.setTextColor(EditorActivity.BRAND);
        spRow.addView(spVal);
        advBody.addView(spRow);
        final SeekBar spSb = ed.makeSlider(375,
                (int) (c.speed * 100) - 25);
        advBody.addView(spSb);
        final double[] before = {c.speed, c.durationMs};
        Runnable showDuration = () -> {
            durVal.setText(ed.fmtTime(c.durationMs));
            durSb.setProgress((int) ((c.durationMs - 500) / 100));
        };
        spSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        // From where the drag began, so rounding doesn't add up along the way.
                        c.speed = before[0];
                        c.durationMs = (long) before[1];
                        c.changeSpeed((p + 25) / 100.0);
                        showDuration.run();
                        spVal.setText(
                                ed.trimNum(c.speed) + "x");
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                        before[0] = c.speed;
                        before[1] = c.durationMs;
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                });
        LinearLayout spChips = new LinearLayout(ed);
        spChips.setOrientation(LinearLayout.HORIZONTAL);
        spChips.setPadding(0, ed.dp(6), 0, 0);
        advBody.addView(spChips);
        double[] presets = {0.5, 1.0, 1.5, 2.0, 4.0};
        for (double ps : presets) {
            final double fPs = ps;
            TextView chip = ed.makeChip(ed.trimNum(ps) + "x",
                    Math.abs(c.speed - ps) < 0.01);
            LinearLayout.LayoutParams clp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            if (spChips.getChildCount() > 0) {
                clp.setMarginStart(ed.dp(8));
            }
            chip.setLayoutParams(clp);
            chip.setOnClickListener(v -> {
                c.changeSpeed(fPs);
                showDuration.run();
                spSb.setProgress((int) (fPs * 100) - 25);
                spVal.setText(ed.trimNum(fPs) + "x");
                int selIdx = indexOfPreset(presets,
                        fPs);
                for (int i = 0;
                     i < spChips.getChildCount(); i++) {
                    ed.styleChip((TextView) spChips
                                    .getChildAt(i),
                            i == selIdx);
                }
                live.run();
            });
            spChips.addView(chip);
        }

        // ---------- Effect toggles ----------
        advBody.addView(ed.makeSectionLabel("Effects"));
        LinearLayout togRow = new LinearLayout(ed);
        togRow.setOrientation(LinearLayout.HORIZONTAL);
        advBody.addView(togRow);
        final TextView revChip =
                ed.makeChip("Reverse", c.reversed);
        final TextView frzChip =
                ed.makeChip("Freeze", c.freezeFrame);
        final TextView pipChip =
                ed.makeChip("PIP", c.pip);
        final TextView grnChip =
                ed.makeChip("Green screen", c.chromaKey);
        TextView[] togChips = isVideo
                ? new TextView[]{revChip, frzChip,
                pipChip, grnChip}
                : new TextView[]{pipChip, grnChip};
        for (TextView tc : togChips) {
            LinearLayout.LayoutParams tlp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            if (togRow.getChildCount() > 0) {
                tlp.setMarginStart(ed.dp(8));
            }
            tc.setLayoutParams(tlp);
            togRow.addView(tc);
        }
        final LinearLayout pipWrap = new LinearLayout(ed);
        pipWrap.setOrientation(LinearLayout.VERTICAL);
        pipWrap.setPadding(0, ed.dp(10), 0, 0);
        pipWrap.setVisibility(
                c.pip ? LinearLayout.VISIBLE
                        : LinearLayout.GONE);
        advBody.addView(pipWrap);
        final java.util.ArrayList<TextView> cornerCells =
                new java.util.ArrayList<>();
        final int[][] cornerOrder = {{3, 2}, {1, 0}};
        Runnable refreshCorners = () -> {
            for (TextView cell : cornerCells) {
                int corner = (int) cell.getTag();
                ed.styleChip(cell, c.pipCorner == corner);
            }
        };
        for (int[] crow : cornerOrder) {
            LinearLayout crowView = new LinearLayout(ed);
            crowView.setOrientation(
                    LinearLayout.HORIZONTAL);
            crowView.setGravity(Gravity.CENTER_HORIZONTAL);
            for (int corner : crow) {
                final int fCorner = corner;
                TextView cell = ed.makeChip("", false);
                cell.setTag(corner);
                LinearLayout.LayoutParams ccp =
                        new LinearLayout.LayoutParams(
                                ed.dp(64), ed.dp(44));
                ccp.setMargins(ed.dp(4), ed.dp(4), ed.dp(4),
                        ed.dp(4));
                cell.setLayoutParams(ccp);
                cell.setOnClickListener(v -> {
                    c.pipCorner = fCorner;
                    refreshCorners.run();
                    live.run();
                });
                cornerCells.add(cell);
                crowView.addView(cell);
            }
            pipWrap.addView(crowView);
        }
        refreshCorners.run();
        revChip.setOnClickListener(v -> {
            c.reversed = !c.reversed;
            ed.styleChip(revChip, c.reversed);
            live.run();
        });
        frzChip.setOnClickListener(v -> {
            c.freezeFrame = !c.freezeFrame;
            ed.styleChip(frzChip, c.freezeFrame);
            live.run();
        });
        pipChip.setOnClickListener(v -> {
            c.pip = !c.pip;
            ed.styleChip(pipChip, c.pip);
            pipWrap.setVisibility(c.pip
                    ? LinearLayout.VISIBLE
                    : LinearLayout.GONE);
            live.run();
        });
        grnChip.setOnClickListener(v -> {
            c.chromaKey = !c.chromaKey;
            ed.styleChip(grnChip, c.chromaKey);
            live.run();
        });

        // ---------- Filter ----------
        if (isVideo || isImage) {
            advBody.addView(ed.makeSectionLabel("Filter"));
            final String[] filterNames = {"None", "B&W",
                    "Sepia", "Warm", "Cool", "Vivid",
                    "Vignette"};
            final String[] filterVals = {"none", "bw",
                    "sepia", "warm", "cool", "vivid",
                    "vignette"};
            HorizontalScrollView fsv =
                    new HorizontalScrollView(ed);
            fsv.setHorizontalScrollBarEnabled(false);
            LinearLayout frow = new LinearLayout(ed);
            frow.setOrientation(LinearLayout.HORIZONTAL);
            fsv.addView(frow);
            advBody.addView(fsv);
            for (int i = 0; i < filterNames.length; i++) {
                final int fi = i;
                TextView chip = ed.makeChip(filterNames[i],
                        filterVals[i].equals(c.filter));
                LinearLayout.LayoutParams flp =
                        new LinearLayout.LayoutParams(
                                ViewGroup.LayoutParams
                                        .WRAP_CONTENT,
                                ViewGroup.LayoutParams
                                        .WRAP_CONTENT);
                if (frow.getChildCount() > 0) {
                    flp.setMarginStart(ed.dp(8));
                }
                chip.setLayoutParams(flp);
                chip.setOnClickListener(v -> {
                    c.filter = filterVals[fi];
                    for (int j = 0;
                         j < frow.getChildCount(); j++) {
                        ed.styleChip((TextView) frow
                                        .getChildAt(j),
                                j == fi);
                    }
                    live.run();
                });
                frow.addView(chip);
            }
            // ---------- One-tap styles ----------
            advBody.addView(ed.makeSectionLabel(
                    "\u2728 Styles"));
            advBody.addView(ed.makeHint(
                    I18n.t(ed, "One tap — full cinematic look", "\u05DC\u05D7\u05D9\u05E6\u05D4 \u05D0\u05D7\u05EA \u2014 \u05DE\u05E8\u05D0\u05D4 \u05DE\u05DC\u05D0", "Un toque — estilo completo", "Un geste — style complet", "Ein Tippen — kompletter Look")));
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
            HorizontalScrollView ssv =
                    new HorizontalScrollView(ed);
            ssv.setHorizontalScrollBarEnabled(false);
            LinearLayout srow = new LinearLayout(ed);
            srow.setOrientation(LinearLayout.HORIZONTAL);
            ssv.addView(srow);
            advBody.addView(ssv);
            for (int si = 0; si < styles.length; si++) {
                final int sfi = si;
                TextView chip = ed.makeChip(styles[si][0],
                        styles[si][1].equals(c.filter)
                                && Math.round(
                                        c.brightness * 100)
                                == Integer.parseInt(
                                        styles[si][2]));
                LinearLayout.LayoutParams slp =
                        new LinearLayout.LayoutParams(
                                ViewGroup.LayoutParams
                                        .WRAP_CONTENT,
                                ViewGroup.LayoutParams
                                        .WRAP_CONTENT);
                if (si > 0) slp.setMarginStart(ed.dp(8));
                chip.setLayoutParams(slp);
                chip.setOnClickListener(v -> {
                    c.filter = styles[sfi][1];
                    c.brightness = Integer.parseInt(
                            styles[sfi][2]) / 100f;
                    c.contrast = Integer.parseInt(
                            styles[sfi][3]) / 100f;
                    c.saturation = Integer.parseInt(
                            styles[sfi][4]) / 100f;
                    c.warmth = Integer.parseInt(
                            styles[sfi][5]) / 100f;
                    for (int j = 0;
                         j < srow.getChildCount(); j++) {
                        ed.styleChip((TextView) srow
                                .getChildAt(j), j == sfi);
                    }
                    live.run();
                    ed.toast("Style: "
                            + styles[sfi][0]);
                });
                srow.addView(chip);
            }
            // ---------- Color adjust ----------
            advBody.addView(ed.makeSectionLabel("Adjust"));
            advBody.addView(ed.labeledSlider("Brightness",
                    -100, 100,
                    Math.round(c.brightness * 100),
                    v -> {
                        c.brightness = v / 100f;
                        live.run();
                    }));
            advBody.addView(ed.labeledSlider("Contrast",
                    0, 200,
                    Math.round(c.contrast * 100),
                    v -> {
                        c.contrast = v / 100f;
                        live.run();
                    }));
            advBody.addView(ed.labeledSlider("Saturation",
                    0, 200,
                    Math.round(c.saturation * 100),
                    v -> {
                        c.saturation = v / 100f;
                        live.run();
                    }));
            advBody.addView(ed.labeledSlider("Warmth",
                    -100, 100,
                    Math.round(c.warmth * 100),
                    v -> {
                        c.warmth = v / 100f;
                        live.run();
                    }));
            advBody.addView(ed.labeledSlider("Opacity",
                    0, 100,
                    Math.round(c.opacity * 100),
                    v -> {
                        c.opacity = v / 100f;
                        live.run();
                    }));
        }

        // ---------- Transition ----------
        advBody.addView(ed.makeSectionLabel("Transition in"));
        final String[] trNames = {"None", "Fade", "Slide",
                "Zoom", "Wipe", "Glitch"};
        final String[] trVals = {"none", "fade", "slide",
                "zoom", "wipe", "glitch"};
        LinearLayout trRow = new LinearLayout(ed);
        trRow.setOrientation(LinearLayout.HORIZONTAL);
        advBody.addView(trRow);
        final LinearLayout msWrap = new LinearLayout(ed);
        msWrap.setOrientation(LinearLayout.VERTICAL);
        msWrap.setPadding(0, ed.dp(8), 0, 0);
        msWrap.setVisibility("none".equals(c.transitionIn)
                ? LinearLayout.GONE : LinearLayout.VISIBLE);
        final TextView msVal = new TextView(ed);
        for (int i = 0; i < trNames.length; i++) {
            final int ti = i;
            TextView chip = ed.makeChip(trNames[i],
                    trVals[i].equals(c.transitionIn));
            LinearLayout.LayoutParams tlp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            if (trRow.getChildCount() > 0) {
                tlp.setMarginStart(ed.dp(8));
            }
            chip.setLayoutParams(tlp);
            chip.setOnClickListener(v -> {
                c.transitionIn = trVals[ti];
                for (int j = 0;
                     j < trRow.getChildCount(); j++) {
                    ed.styleChip((TextView) trRow
                                    .getChildAt(j),
                            j == ti);
                }
                msWrap.setVisibility(ti == 0
                        ? LinearLayout.GONE
                        : LinearLayout.VISIBLE);
                live.run();
            });
            trRow.addView(chip);
        }
        advBody.addView(msWrap);
        {
            LinearLayout msRow = new LinearLayout(ed);
            msRow.setOrientation(LinearLayout.HORIZONTAL);
            msRow.setGravity(Gravity.CENTER_VERTICAL);
            TextView lab = new TextView(ed);
            lab.setText(ed.getString(R.string.length));
            lab.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            lab.setTextColor(ed.text1Color());
            LinearLayout.LayoutParams llp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            lab.setLayoutParams(llp);
            msRow.addView(lab);
            msVal.setText(c.transitionMs + "ms");
            msVal.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            msVal.setTypeface(ThemeHelper.medium());
            msVal.setTextColor(EditorActivity.BRAND);
            msRow.addView(msVal);
            msWrap.addView(msRow);
            final SeekBar msSb = ed.makeSlider(26,
                    (int) ((c.transitionMs - 200)
                            / 50));
            msWrap.addView(msSb);
            msSb.setOnSeekBarChangeListener(
                    new SeekBar.OnSeekBarChangeListener() {
                        public void onProgressChanged(
                                SeekBar sb, int p,
                                boolean fromUser) {
                            if (!fromUser) return;
                            c.transitionMs = 200 + p * 50;
                            msVal.setText(
                                    c.transitionMs + "ms");
                            live.run();
                        }

                        public void onStartTrackingTouch(
                                SeekBar sb) {
                        }

                        public void onStopTrackingTouch(
                                SeekBar sb) {
                        }
                    });
        }

        // ---------- Bottom actions ----------
        LinearLayout btnRow = new LinearLayout(ed);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setPadding(0, ed.dp(18), 0, 0);
        advBody.addView(btnRow);
        TextView splitBtn = new TextView(ed);
        splitBtn.setText(ed.getString(R.string.split_at_playhead));
        splitBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP,
                14);
        splitBtn.setTypeface(ThemeHelper.medium());
        splitBtn.setTextColor(ed.text1Color());
        splitBtn.setGravity(Gravity.CENTER);
        splitBtn.setPadding(ed.dp(12), ed.dp(14), ed.dp(12),
                ed.dp(14));
        GradientDrawable splitBg = new GradientDrawable();
        splitBg.setColor(ed.chipBgColor());
        splitBg.setCornerRadius(ed.dp(12));
        splitBtn.setBackground(splitBg);
        LinearLayout.LayoutParams sbp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        splitBtn.setLayoutParams(sbp);
        splitBtn.setOnClickListener(v -> {
            long at = (ed.preview != null
                    ? ed.preview.getTimeMs() : 0)
                    - c.startMs;
            sheet.dismiss();
            ed.splitClip(c, at);
        });
        btnRow.addView(splitBtn);
        TextView delBtn = new TextView(ed);
        delBtn.setText(ed.getString(R.string.action_delete));
        delBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP,
                14);
        delBtn.setTypeface(ThemeHelper.medium());
        delBtn.setTextColor(0xFFEF4444);
        delBtn.setGravity(Gravity.CENTER);
        delBtn.setPadding(ed.dp(12), ed.dp(14), ed.dp(12),
                ed.dp(14));
        GradientDrawable delBg = new GradientDrawable();
        delBg.setColor(ThemeHelper.dangerBg(ed));
        delBg.setCornerRadius(ed.dp(12));
        delBtn.setBackground(delBg);
        LinearLayout.LayoutParams dbp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        dbp.setMarginStart(ed.dp(10));
        delBtn.setLayoutParams(dbp);
        delBtn.setOnClickListener(v -> {
            ed.project.clips.remove(c);
            ed.relayoutClips();
            sheet.dismiss();
        });
        btnRow.addView(delBtn);

        sheet.setContentView(root);
        ThemeHelper.keepClearOfSystemBars(root);
        android.view.Window w = sheet.getWindow();
        if (w != null) {
            int h = (int) (ed.getResources()
                    .getDisplayMetrics().heightPixels
                    * 0.88);
            w.setLayout(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    h);
            w.setGravity(Gravity.BOTTOM);
            w.setBackgroundDrawable(
                    new android.graphics.drawable
                            .ColorDrawable(0x00000000));
        }
        sheet.setOnDismissListener(
                d -> {
                    ed.store.save(ed.project);
                    ed.refreshAll();
                });
        // Show the clip in the preview.
        if (ed.preview != null) {
            ed.preview.seekTo(c.startMs);
            ed.syncPlayOverlay();
        }
        sheet.show();
    }

    private int indexOfPreset(double[] presets, double v) {
        for (int i = 0; i < presets.length; i++) {
            if (Math.abs(presets[i] - v) < 0.01) return i;
        }
        return -1;
    }
}
