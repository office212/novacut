package com.novacut.mobile.ui;

import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.graphics.drawable.GradientDrawable;
import android.widget.SeekBar;
import android.widget.TextView;

import com.novacut.mobile.R;
import com.novacut.mobile.models.AudioClip;

/** The sheet with every setting of a sound. */
final class AudioEditor {
    private final EditorActivity ed;

    AudioEditor(EditorActivity activity) {
        ed = activity;
    }

    /** Visual audio editor: bottom sheet, sliders, live timeline. */
    void openAudioEditor(
            final com.novacut.mobile.models.AudioClip ac) {
        ed.pushUndo();
        final long natural =
                ed.files.probeVideoDuration(ac.src);
        final boolean hasNatural = natural > 1000;
        final long videoDur = ed.project.videoDurationMs();

        EditorActivity.Sheet sh = ed.openBottomSheet(ed.audioTitle(ac));
        LinearLayout body = sh.body;

        Runnable live = () -> {
            if (ed.timeline != null) {
                ed.timeline.setProject(ed.project);
            }
            ed.updateInfoLine();
            if (ed.preview != null) {
                ed.preview.markAudioDirty();
                ed.preview.invalidate();
            }
        };

        // Volume.
        body.addView(ed.makeSectionLabel(I18n.t(ed, "Volume", "\u05E2\u05D5\u05E6\u05DE\u05D4", "Volumen", "Volume", "Lautst\u00E4rke")));
        LinearLayout volRow = new LinearLayout(ed);
        volRow.setOrientation(LinearLayout.HORIZONTAL);
        volRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView volLab = new TextView(ed);
        volLab.setText(ed.getString(R.string.level));
        volLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        volLab.setTextColor(ed.text1Color());
        volLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        volRow.addView(volLab);
        final TextView volVal = new TextView(ed);
        volVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        volVal.setTypeface(ThemeHelper.medium());
        volVal.setTextColor(EditorActivity.BRAND);
        volRow.addView(volVal);
        body.addView(volRow);
        final SeekBar volSb = ed.makeSlider(150,
                (int) (ac.volume * 100));
        body.addView(volSb);
        Runnable syncVol = () -> volVal.setText(
                ((int) (ac.volume * 100)) + "%");
        syncVol.run();
        volSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        ac.volume = p / 100f;
                        syncVol.run();
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                });

        // Start in timeline.
        body.addView(ed.makeSectionLabel("Timing"));
        LinearLayout stRow = new LinearLayout(ed);
        stRow.setOrientation(LinearLayout.HORIZONTAL);
        stRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView stLab = new TextView(ed);
        stLab.setText(ed.getString(R.string.starts_at));
        stLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        stLab.setTextColor(ed.text1Color());
        stLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        stRow.addView(stLab);
        final TextView stVal = new TextView(ed);
        stVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        stVal.setTypeface(ThemeHelper.medium());
        stVal.setTextColor(EditorActivity.BRAND);
        stRow.addView(stVal);
        body.addView(stRow);
        final long startMax =
                Math.max(30000, videoDur > 0 ? videoDur
                        : 30000);
        final SeekBar stSb = ed.makeSlider(
                (int) (startMax / 100),
                (int) (ac.startMs / 100));
        body.addView(stSb);
        Runnable syncSt = () -> stVal.setText(
                ed.fmtTime(ac.startMs));
        syncSt.run();
        stSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        ac.startMs = p * 100L;
                        syncSt.run();
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                });

        // Length.
        LinearLayout lenRow = new LinearLayout(ed);
        lenRow.setOrientation(LinearLayout.HORIZONTAL);
        lenRow.setGravity(Gravity.CENTER_VERTICAL);
        lenRow.setPadding(0, ed.dp(8), 0, 0);
        TextView lenLab = new TextView(ed);
        lenLab.setText(ed.getString(R.string.length));
        lenLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        lenLab.setTextColor(ed.text1Color());
        lenLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        lenRow.addView(lenLab);
        final TextView lenVal = new TextView(ed);
        lenVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        lenVal.setTypeface(ThemeHelper.medium());
        lenVal.setTextColor(EditorActivity.BRAND);
        lenRow.addView(lenVal);
        body.addView(lenRow);
        final long lenMax = hasNatural ? natural
                : 180000;
        final SeekBar lenSb = ed.makeSlider(
                (int) ((lenMax - 500) / 100),
                (int) ((Math.max(500,
                        ac.durationMs > 0 ? ac.durationMs
                                : lenMax)
                        - 500) / 100));
        body.addView(lenSb);
        Runnable syncLen = () -> lenVal.setText(
                ac.durationMs > 0
                        ? ed.fmtTime(ac.durationMs)
                        : ed.tr("Full"));
        syncLen.run();
        lenSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        ac.durationMs = 500 + p * 100L;
                        syncLen.run();
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                });
        TextView fullChip = ed.makeChip(I18n.t(ed, "Full length", "\u05D0\u05D5\u05E8\u05DA \u05DE\u05DC\u05D0", "Duraci\u00F3n completa", "Dur\u00E9e totale", "Volle L\u00E4nge"),
                ac.durationMs <= 0);
        LinearLayout.LayoutParams fclp =
                new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams
                                .WRAP_CONTENT,
                        ViewGroup.LayoutParams
                                .WRAP_CONTENT);
        fclp.topMargin = ed.dp(8);
        fullChip.setLayoutParams(fclp);
        fullChip.setOnClickListener(v -> {
            ac.durationMs = 0;
            ed.styleChip(fullChip, true);
            lenSb.setProgress(lenSb.getMax());
            syncLen.run();
            live.run();
        });
        body.addView(fullChip);

        // Source offset.
        if (hasNatural) {
            LinearLayout offRow = new LinearLayout(ed);
            offRow.setOrientation(LinearLayout.HORIZONTAL);
            offRow.setGravity(Gravity.CENTER_VERTICAL);
            offRow.setPadding(0, ed.dp(8), 0, 0);
            TextView offLab = new TextView(ed);
            offLab.setText(ed.getString(R.string.start_in_file));
            offLab.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            offLab.setTextColor(ed.text1Color());
            offLab.setLayoutParams(new LinearLayout
                    .LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f));
            offRow.addView(offLab);
            final TextView offVal = new TextView(ed);
            offVal.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            offVal.setTypeface(ThemeHelper.medium());
            offVal.setTextColor(EditorActivity.BRAND);
            offRow.addView(offVal);
            body.addView(offRow);
            final SeekBar offSb = ed.makeSlider(
                    (int) (natural / 100),
                    (int) (ac.srcOffsetMs / 100));
            body.addView(offSb);
            Runnable syncOff = () -> offVal.setText(
                    ed.fmtTime(ac.srcOffsetMs));
            syncOff.run();
            offSb.setOnSeekBarChangeListener(
                    new SeekBar.OnSeekBarChangeListener() {
                        public void onProgressChanged(
                                SeekBar sb, int p,
                                boolean fromUser) {
                            if (!fromUser) return;
                            ac.srcOffsetMs = p * 100L;
                            syncOff.run();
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

        // Fades.
        body.addView(ed.makeSectionLabel("Fades"));
        final TextView fiVal = new TextView(ed);
        final TextView foVal = new TextView(ed);
        LinearLayout fiRow = new LinearLayout(ed);
        fiRow.setOrientation(LinearLayout.HORIZONTAL);
        fiRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView fiLab = new TextView(ed);
        fiLab.setText(ed.getString(R.string.fade_in));
        fiLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        fiLab.setTextColor(ed.text1Color());
        fiLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        fiRow.addView(fiLab);
        fiVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        fiVal.setTypeface(ThemeHelper.medium());
        fiVal.setTextColor(EditorActivity.BRAND);
        fiRow.addView(fiVal);
        body.addView(fiRow);
        final SeekBar fiSb = ed.makeSlider(30,
                (int) (ac.fadeInMs / 100));
        body.addView(fiSb);
        Runnable syncFi = () -> fiVal.setText(
                ac.fadeInMs > 0
                        ? ed.fmtTime(ac.fadeInMs) : ed.tr("Off"));
        syncFi.run();
        final Runnable syncFo = () -> foVal.setText(
                ac.fadeOutMs > 0
                        ? ed.fmtTime(ac.fadeOutMs) : ed.tr("Off"));
        SeekBar.OnSeekBarChangeListener fadeListener =
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        if (sb == fiSb) {
                            ac.fadeInMs = p * 100L;
                            syncFi.run();
                        } else {
                            ac.fadeOutMs = p * 100L;
                            syncFo.run();
                        }
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                };
        fiSb.setOnSeekBarChangeListener(fadeListener);
        LinearLayout foRow = new LinearLayout(ed);
        foRow.setOrientation(LinearLayout.HORIZONTAL);
        foRow.setGravity(Gravity.CENTER_VERTICAL);
        foRow.setPadding(0, ed.dp(8), 0, 0);
        TextView foLab = new TextView(ed);
        foLab.setText(ed.getString(R.string.fade_out));
        foLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        foLab.setTextColor(ed.text1Color());
        foLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        foRow.addView(foLab);
        foVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        foVal.setTypeface(ThemeHelper.medium());
        foVal.setTextColor(EditorActivity.BRAND);
        foRow.addView(foVal);
        body.addView(foRow);
        final SeekBar foSb = ed.makeSlider(30,
                (int) (ac.fadeOutMs / 100));
        body.addView(foSb);
        syncFo.run();
        foSb.setOnSeekBarChangeListener(fadeListener);

        // Split + duplicate row.
        LinearLayout sdRow = new LinearLayout(ed);
        sdRow.setOrientation(LinearLayout.HORIZONTAL);
        sdRow.setPadding(0, ed.dp(18), 0, 0);
        body.addView(sdRow);
        TextView splitBtn = ed.makeChip("Split", false);
        splitBtn.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        splitBtn.setOnClickListener(v -> {
            sh.dialog.dismiss();
            ed.selectAudio(ac.id);
            ed.splitAudioSelected();
        });
        sdRow.addView(splitBtn);
        TextView dupBtn = ed.makeChip("Duplicate", false);
        LinearLayout.LayoutParams duplp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        duplp.setMarginStart(ed.dp(10));
        dupBtn.setLayoutParams(duplp);
        dupBtn.setOnClickListener(v -> {
            sh.dialog.dismiss();
            ed.selectAudio(ac.id);
            ed.duplicateAudioSelected();
        });
        sdRow.addView(dupBtn);

        // Mute toggle + delete.
        LinearLayout actRow = new LinearLayout(ed);
        actRow.setOrientation(LinearLayout.HORIZONTAL);
        actRow.setPadding(0, ed.dp(10), 0, 0);
        body.addView(actRow);
        final TextView muteChip = ed.makeChip(
                ac.muted ? ed.getString(R.string.action_unmute) : ed.getString(R.string.action_mute), ac.muted);
        muteChip.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        muteChip.setOnClickListener(v -> {
            ac.muted = !ac.muted;
            muteChip.setText(
                    ac.muted ? ed.getString(R.string.action_unmute) : ed.getString(R.string.action_mute));
            ed.styleChip(muteChip, ac.muted);
            live.run();
        });
        actRow.addView(muteChip);
        TextView delBtn = new TextView(ed);
        delBtn.setText(ed.getString(R.string.action_delete));
        delBtn.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        delBtn.setTypeface(ThemeHelper.medium());
        delBtn.setTextColor(0xFFEF4444);
        delBtn.setGravity(Gravity.CENTER);
        delBtn.setPadding(ed.dp(12), ed.dp(10), ed.dp(12),
                ed.dp(10));
        GradientDrawable delBg = new GradientDrawable();
        delBg.setColor(ThemeHelper.dangerBg(ed));
        delBg.setCornerRadius(ed.dp(20));
        delBtn.setBackground(delBg);
        LinearLayout.LayoutParams dlp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        dlp.setMarginStart(ed.dp(10));
        delBtn.setLayoutParams(dlp);
        delBtn.setOnClickListener(v -> {
            ed.project.audioTracks.remove(ac);
            ed.selectAudio(null);
            sh.dialog.dismiss();
        });
        actRow.addView(delBtn);

        sh.dialog.setOnDismissListener(d -> {
            ed.store.save(ed.project);
            ed.refreshAll();
            ed.refreshAudioSheet();
        });
        sh.dialog.show();
    }
}
