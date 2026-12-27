package com.novacut.mobile.ui;

import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.novacut.mobile.R;
import com.novacut.mobile.audio.Beats;
import com.novacut.mobile.audio.BuiltIn;
import com.novacut.mobile.audio.Synth;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/** The dialog in which Magic Edit is asked for, and the work before the cut. The same as openMagicModal() in app/js/magic.js. */
final class MagicDialog {
    private final EditorActivity ed;
    private MagicEdit.Options options = new MagicEdit.Options();
    /** The style that was used last in this project, for "another take". */
    private MagicEdit.Style last;
    private Sheet sheet;

    MagicDialog(EditorActivity activity) {
        ed = activity;
    }

    void open() {
        ed.pause();
        sheet = new Sheet(ed, ed.getString(R.string.magicEdit));
        final Sheet mine = sheet;
        sheet.setOnDismissListener(d -> {
            if (sheet == mine) sheet = null;
            ed.sounds.stopListening();
        });
        draw();
        sheet.show();
    }

    /** Its content again, for example when files were added or a track began to play. */
    void draw() {
        if (sheet == null) return;
        sheet.body.removeAllViews();
        boolean own = false;
        for (Clip c : MagicEdit.material(ed.project)) own |= MagicEdit.isOwn(c);
        sheet.add(Ui.hint(ed, ed.getString(own ? R.string.magicIntro : R.string.magicIntroEmpty)));
        if (!own) sheet.add(new Ui.Btn(ed, Ui.PRIMARY, R.drawable.ic_folder_open, ed.getString(R.string.chooseMedia)).large().tap(ed.imports::pickPictures));
        if (last != null) {
            final MagicEdit.Style style = last;
            sheet.add(new Ui.Btn(ed, Ui.TONAL, R.drawable.ic_dices, ed.getString(R.string.magicAgain).replace("{style}", MagicEdit.name(ed, style)))
                    .tap(() -> run(style, options.seed + 1)));
        }

        String[] lengths = new String[MagicEdit.LENGTHS.size()];
        int now = 0;
        for (int i = 0; i < lengths.length; i++) {
            int s = MagicEdit.LENGTHS.get(i);
            lengths[i] = s == 0 ? ed.getString(R.string.magicAuto) : s + " " + ed.getString(R.string.secondsShort);
            if (options.targetMs == s * 1000L) now = i;
        }
        sheet.add(Ui.group(ed, ed.getString(R.string.magicLength), Ui.seg(ed, lengths, now, i -> options.targetMs = MagicEdit.LENGTHS.get(i) * 1000L)));
        sheet.add(Ui.Grid.columns(ed, 2, 8).with(
                new Ui.SwitchRow(ed, R.drawable.ic_type, ed.getString(R.string.magicTitle), options.title, on -> options.title = on),
                new Ui.SwitchRow(ed, R.drawable.ic_audio_lines, ed.getString(R.string.magicSfx), options.sfx, on -> options.sfx = on)));

        Ui.Grid cards = Ui.Grid.columns(ed, 2, 10);
        for (MagicEdit.Style style : MagicEdit.STYLES) cards.addView(card(style));
        sheet.add(Ui.group(ed, ed.getString(R.string.magicPick), cards));
        sheet.add(Ui.hint(ed, ed.getString(R.string.magicUndoHint)));
    }

    /** A style on its own colors, with its track to listen to. */
    private View card(MagicEdit.Style style) {
        GradientDrawable colors = new GradientDrawable(GradientDrawable.Orientation.TL_BR, style.colors);
        GradientDrawable shade = new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, new int[]{0xB8000000, 0x4D000000});
        colors.setCornerRadius(Ui.dp(ed, Tokens.R_LG));
        shade.setCornerRadius(Ui.dp(ed, Tokens.R_LG));
        LinearLayout l = Ui.col(ed, 0);
        l.setMinimumHeight(Ui.dp(ed, 128));
        int pad = Ui.dp(ed, 12);
        l.setPadding(pad, pad, pad, pad);
        l.setBackground(Ui.press(ed, new LayerDrawable(new Drawable[]{colors, shade}), Tokens.R_LG));

        Synth.Track track = Synth.track(style.genre);
        String key = BuiltIn.music(track.id);
        LinearLayout top = Ui.row(ed, 0);
        top.addView(Ui.icon(ed, WebText.icon(style.icon), 0xFFFFFFFF, 18));
        top.addView(new View(ed), new LinearLayout.LayoutParams(0, 1, 1f));
        FrameLayout play = new FrameLayout(ed);
        play.setBackground(Ui.press(ed, Ui.box(ed, 0x73000000, 20), 20));
        play.addView(Ui.icon(ed, ed.sounds.isListening(key) ? R.drawable.ic_pause : R.drawable.ic_play, 0xFFFFFFFF, 16),
                new FrameLayout.LayoutParams(Ui.dp(ed, 16), Ui.dp(ed, 16), Gravity.CENTER));
        play.setContentDescription(ed.getString(ed.sounds.isListening(key) ? R.string.stopListening : R.string.listen) + " " + track.name);
        play.setOnClickListener(v -> ed.sounds.listen(key));
        top.addView(play, Ui.size(Ui.dp(ed, 40), Ui.dp(ed, 40)));
        top.setPadding(0, 0, 0, Ui.dp(ed, 8));
        l.addView(new View(ed), new LinearLayout.LayoutParams(1, 0, 1f));
        l.addView(top, Ui.size(Ui.FILL, Ui.WRAP));

        LinearLayout texts = Ui.col(ed, 4);
        texts.addView(Ui.text(ed, MagicEdit.name(ed, style), 14, Ui.BOLD, 0xFFFFFFFF), Ui.size(Ui.FILL, Ui.WRAP));
        texts.addView(Ui.text(ed, MagicEdit.sub(ed, style), 12, Ui.REGULAR, 0xFFFFFFFF), Ui.size(Ui.FILL, Ui.WRAP));
        LinearLayout music = Ui.row(ed, 4);
        music.addView(Ui.icon(ed, R.drawable.ic_music, 0xFFFFFFFF, 12));
        TextView name = Ui.text(ed, "\u2066" + track.name + " \u00B7 " + track.bpm + " BPM\u2069", 12, Ui.REGULAR, 0xFFFFFFFF);
        music.addView(name, Ui.rest());
        texts.addView(music, Ui.size(Ui.FILL, Ui.WRAP));
        l.addView(texts, Ui.size(Ui.FILL, Ui.WRAP));
        l.setContentDescription(MagicEdit.name(ed, style) + ", " + MagicEdit.sub(ed, style));
        l.setOnClickListener(v -> run(style, 0));
        return l;
    }

    /** Looks at the recordings that were not looked at yet, listens to the user's own music, then makes the cut. */
    private void run(MagicEdit.Style style, int seed) {
        ed.sounds.stopListening();
        sheet.dismiss();
        if (MagicEdit.material(ed.project).isEmpty()) {
            ed.toast("Add some clips first");
            return;
        }
        final Set<String> files = new LinkedHashSet<>();
        for (Clip c : MagicEdit.material(ed.project)) if ("video".equals(c.type) && !MagicEdit.SCORES.containsKey(c.src)) files.add(c.src);
        final AudioClip music = MagicEdit.ownMusic(ed.project);
        final AudioClip heard = music == null ? null : music.copy();
        final long length = music == null ? 0 : ed.lengthOf(music);
        final MagicEdit.Options wanted = options.with(seed);
        if (files.isEmpty() && music == null) {
            finish(style, wanted, null);
            return;
        }
        final Progress progress = new Progress(ed, ed.getString(R.string.magicEdit), ed.getString(R.string.magicLooking));
        final boolean[] stopped = {false};
        progress.canStop(Names.cancel(ed), () -> {
            stopped[0] = true;
            progress.close();
        });
        new Thread(() -> {
            int done = 0;
            for (String file : files) {
                if (stopped[0]) return;
                final float part = (done++ + 0.5f) / files.size();
                ed.runOnUiThread(() -> progress.at(part));
                MagicEdit.SCORES.put(file, MagicEdit.look(file));
            }
            List<Long> found = null;
            try {
                if (heard != null) found = Beats.of(heard, length);
            } catch (Exception e) {
                Log.w("NovaCut", "no beats", e); // the style's own beat is used
            }
            final List<Long> beats = found;
            ed.runOnUiThread(() -> {
                if (stopped[0]) return;
                progress.close();
                if (!ed.isFinishing() && !ed.isDestroyed()) finish(style, wanted, beats);
            });
        }, "novacut-magic").start();
    }

    private void finish(MagicEdit.Style style, MagicEdit.Options wanted, List<Long> beats) {
        final int[] count = {0};
        ed.commit(() -> {
            count[0] = MagicEdit.apply(ed, ed.project, style, wanted, beats, c -> ed.sourceMs(c.src));
            ed.choose(ed.project.clips.get(0));
        });
        last = style;
        options = wanted;
        ed.preview.seekTo(0);
        ed.syncPlay();
        ed.toast(ed.getString(R.string.magicDone).replace("{n}", String.valueOf(count[0])));
    }
}
