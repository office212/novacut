package com.novacut.mobile.ui;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;

import com.novacut.mobile.R;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/** Files that the user picks: photos, videos and sounds, and Magic Edit, which begins with them. */
final class Imports {
    static final int PICK_MEDIA = 1001, PICK_AUDIO = 1003, PICK_IMAGE = 1007, PICK_MAGIC = 1010;

    private final EditorActivity ed;
    /** What to do with the picture that was asked for. */
    private Consumer<Uri> onImage;
    /** Chosen in the Magic Edit dialog, for when the files have been picked. */
    private MagicEdit.Style magic;
    private String magicTitle = "";

    Imports(EditorActivity activity) {
        ed = activity;
    }

    // ---------- Picking ----------

    void pickMedia() {
        pick(PICK_MEDIA, true, "image/*", "video/*", "audio/*");
    }

    void pickAudio() {
        pick(PICK_AUDIO, true, "audio/*");
    }

    void pickImage(Consumer<Uri> then) {
        onImage = then;
        pick(PICK_IMAGE, false, "image/*");
    }

    private void pick(int request, boolean several, String... types) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(types.length == 1 ? types[0] : "*/*");
        i.putExtra(Intent.EXTRA_MIME_TYPES, types);
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, several);
        try {
            ed.startActivityForResult(i, request);
        } catch (Exception e) {
            ed.toast("No gallery app found");
        }
    }

    /** @return whether the result was one of ours */
    boolean onResult(int request, int result, Intent data) {
        if (request != PICK_MEDIA && request != PICK_AUDIO && request != PICK_IMAGE && request != PICK_MAGIC) return false;
        if (result != Activity.RESULT_OK || data == null) return true;
        List<Uri> uris = new ArrayList<>();
        ClipData several = data.getClipData();
        for (int i = 0; several != null && i < several.getItemCount(); i++) {
            if (several.getItemAt(i).getUri() != null) uris.add(several.getItemAt(i).getUri());
        }
        if (uris.isEmpty() && data.getData() != null) uris.add(data.getData());
        if (uris.isEmpty()) return true;
        if (request == PICK_MEDIA) addMedia(uris);
        else if (request == PICK_AUDIO) addAudio(uris);
        else if (request == PICK_MAGIC) runMagic(uris);
        else if (onImage != null) onImage.accept(uris.get(0));
        return true;
    }

    // ---------- Photos, videos and sounds ----------

    private void addMedia(List<Uri> uris) {
        List<Uri> sounds = new ArrayList<>();
        for (Uri u : uris) {
            String mime = ed.getContentResolver().getType(u);
            if (mime != null && mime.startsWith("audio")) sounds.add(u);
        }
        uris.removeAll(sounds);
        if (!sounds.isEmpty()) addAudio(sounds);
        if (uris.isEmpty()) return;
        prepare(uris, this::clipOf, clips -> {
            ed.commit(() -> {
                for (Clip c : clips) ed.project.appendClip(c);
                ed.relayoutClips();
                ed.choose(clips.get(0));
            });
            added(clips.size());
        });
    }

    private void addAudio(List<Uri> uris) {
        prepare(uris, this::audioOf, sounds -> {
            ed.commit(() -> {
                for (AudioClip a : sounds) {
                    a.startMs = ed.audioEnd();
                    ed.project.audioTracks.add(a);
                }
                ed.choose(sounds.get(0));
            });
            added(sounds.size());
        });
    }

    private void added(int n) {
        ed.toast(I18n.t(ed, n + " added \u2713", "\u05E0\u05D5\u05E1\u05E4\u05D5 " + n + " \u2713", n + " a\u00F1adidos \u2713", n + " ajout\u00E9s \u2713", n + " hinzugef\u00FCgt \u2713"));
    }

    private interface Maker<T> {
        T of(Uri uri);
    }

    /** Copies the files into the app on a worker, with a progress dialog; a large video takes a while. */
    private <T> void prepare(List<Uri> uris, Maker<T> maker, Consumer<List<T>> then) {
        final Progress progress = new Progress(ed, ed.getString(R.string.importProject), I18n.t(ed, "Copying your files\u2026",
                "\u05D4\u05E7\u05D1\u05E6\u05D9\u05DD \u05DE\u05D5\u05E2\u05EA\u05E7\u05D9\u05DD\u2026", "Copiando tus archivos\u2026", "Copie de vos fichiers\u2026", "Deine Dateien werden kopiert\u2026"));
        if (uris.size() > 1) progress.at(0);
        new Thread(() -> {
            final List<T> ready = new ArrayList<>();
            for (int i = 0; i < uris.size(); i++) {
                T made = maker.of(uris.get(i));
                if (made != null) ready.add(made);
                final float done = (i + 1f) / uris.size();
                if (uris.size() > 1) ed.runOnUiThread(() -> progress.at(done));
            }
            ed.runOnUiThread(() -> {
                progress.close();
                if (ed.isFinishing() || ed.isDestroyed()) return;
                if (ready.isEmpty()) ed.toast(ed.getString(R.string.mediaLoadFailed));
                else then.accept(ready);
            });
        }, "novacut-import").start();
    }

    private Clip clipOf(Uri uri) {
        String mime = ed.getContentResolver().getType(uri);
        boolean video = mime != null && mime.startsWith("video");
        File f = ed.files.copyToPrivateStorage(uri, video);
        if (f == null) return null;
        Clip c = new Clip();
        c.type = video ? "video" : "image";
        c.src = f.getAbsolutePath();
        c.name = ed.files.displayNameOf(uri);
        long length = video ? ed.files.probeVideoDuration(c.src) : 0;
        c.durationMs = length > 0 ? length : video ? 5000 : 4000;
        return c;
    }

    private AudioClip audioOf(Uri uri) {
        File f = ed.files.copyToPrivateStorage(uri, false);
        if (f == null) return null;
        long length = ed.files.probeVideoDuration(f.getAbsolutePath());
        if (length <= 0) {
            f.delete();
            return null;
        }
        AudioClip a = new AudioClip();
        a.type = "music";
        a.src = f.getAbsolutePath();
        a.name = ed.files.displayNameOf(uri);
        a.durationMs = length;
        return a;
    }

    // ---------- Magic Edit ----------

    /** The first step: a title and a style; then the files are picked. */
    void openMagic() {
        ed.pause();
        Sheet s = new Sheet(ed, ed.getString(R.string.magicEdit));
        s.add(Ui.text(ed, I18n.t(ed, "Choose a style and your clips. You get a finished video with cuts, transitions, color and music.",
                "\u05D1\u05D5\u05D7\u05E8\u05D9\u05DD \u05E1\u05D2\u05E0\u05D5\u05DF \u05D5\u05E7\u05DC\u05D9\u05E4\u05D9\u05DD, \u05D5\u05DE\u05E7\u05D1\u05DC\u05D9\u05DD \u05E1\u05E8\u05D8\u05D5\u05DF \u05DE\u05D5\u05DB\u05DF \u05E2\u05DD \u05D7\u05D9\u05EA\u05D5\u05DB\u05D9\u05DD, \u05DE\u05E2\u05D1\u05E8\u05D9\u05DD, \u05E6\u05D1\u05E2 \u05D5\u05DE\u05D5\u05D6\u05D9\u05E7\u05D4.",
                "Elige un estilo y tus clips. Obtienes un video terminado con cortes, transiciones, color y m\u00FAsica.",
                "Choisissez un style et vos clips. Vous obtenez une vid\u00E9o finie avec coupes, transitions, couleurs et musique.",
                "Stil und Clips w\u00E4hlen. Du bekommst ein fertiges Video mit Schnitten, \u00DCberg\u00E4ngen, Look und Musik."), 12, Ui.REGULAR, Tokens.of(ed).text2));
        EditText title = Ui.input(ed, magicTitle, I18n.t(ed, "Can be left empty", "\u05D0\u05E4\u05E9\u05E8 \u05DC\u05D4\u05E9\u05D0\u05D9\u05E8 \u05E8\u05D9\u05E7", "Puede quedar vac\u00EDo", "Peut rester vide", "Kann leer bleiben"));
        title.setSingleLine(true);
        s.add(Ui.field(ed, ed.getString(R.string.magicTitle), title));

        final MagicEdit.Style[] now = {MagicEdit.STYLES[0]};
        Ui.Grid cards = Ui.Grid.columns(ed, 2, 10);
        for (MagicEdit.Style style : MagicEdit.STYLES) {
            View card = card(style);
            card.setSelected(style == now[0]);
            card.setOnClickListener(v -> {
                now[0] = style;
                for (int i = 0; i < cards.getChildCount(); i++) cards.getChildAt(i).setSelected(cards.getChildAt(i) == v);
            });
            cards.addView(card);
        }
        s.add(Ui.group(ed, ed.getString(R.string.magicPick), cards));
        s.add(new Ui.Btn(ed, Ui.PRIMARY, R.drawable.ic_folder_open, I18n.t(ed, "Choose photos and videos", "\u05D1\u05D7\u05D9\u05E8\u05EA \u05EA\u05DE\u05D5\u05E0\u05D5\u05EA \u05D5\u05E1\u05E8\u05D8\u05D5\u05E0\u05D9\u05DD",
                "Elegir fotos y videos", "Choisir photos et vid\u00E9os", "Fotos und Videos w\u00E4hlen")).large().tap(() -> {
            s.dismiss();
            magic = now[0];
            magicTitle = title.getText().toString().trim();
            pick(PICK_MAGIC, true, "image/*", "video/*");
        }));
        s.show();
    }

    /** A style on its own colors, with an orange outline when it is chosen. */
    private View card(MagicEdit.Style style) {
        GradientDrawable colors = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[]{style.from, style.to});
        GradientDrawable shade = new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, new int[]{0xB8000000, 0x4D000000});
        colors.setCornerRadius(Ui.dp(ed, Tokens.R_LG));
        shade.setCornerRadius(Ui.dp(ed, Tokens.R_LG));
        LinearLayout l = new LinearLayout(ed) {
            @Override
            public void setSelected(boolean on) {
                super.setSelected(on);
                setForeground(on ? Ui.box(ed, 0, Tokens.R_LG, 3, Tokens.ACCENT) : null);
                View check = getChildCount() > 0 ? ((LinearLayout) getChildAt(0)).getChildAt(2) : null;
                if (check != null) check.setVisibility(on ? VISIBLE : INVISIBLE);
            }
        };
        l.setOrientation(LinearLayout.VERTICAL);
        l.setMinimumHeight(Ui.dp(ed, 128));
        int pad = Ui.dp(ed, 12);
        l.setPadding(pad, pad, pad, pad);
        l.setBackground(Ui.press(ed, new LayerDrawable(new Drawable[]{colors, shade}), Tokens.R_LG));
        LinearLayout top = Ui.row(ed, 0);
        top.addView(Ui.icon(ed, style.icon, 0xFFFFFFFF, 18));
        top.addView(new View(ed), new LinearLayout.LayoutParams(0, 1, 1f));
        top.addView(Ui.icon(ed, R.drawable.ic_check, 0xFFFFFFFF, 18));
        l.addView(top, Ui.size(Ui.FILL, Ui.WRAP));
        l.addView(new View(ed), new LinearLayout.LayoutParams(1, 0, 1f));
        LinearLayout texts = Ui.col(ed, 4);
        texts.addView(Ui.text(ed, style.name(ed), 14, Ui.BOLD, 0xFFFFFFFF), Ui.size(Ui.FILL, Ui.WRAP));
        texts.addView(Ui.text(ed, style.desc(ed), 12, Ui.REGULAR, 0xFFFFFFFF), Ui.size(Ui.FILL, Ui.WRAP));
        LinearLayout music = Ui.row(ed, 4);
        music.addView(Ui.icon(ed, R.drawable.ic_music, 0xFFFFFFFF, 12));
        music.addView(Ui.oneLine(Ui.text(ed, Names.mood(ed, style.musicMood), 12, Ui.REGULAR, 0xFFFFFFFF)), Ui.rest());
        texts.addView(music, Ui.size(Ui.FILL, Ui.WRAP));
        l.addView(texts, Ui.size(Ui.FILL, Ui.WRAP));
        l.setGravity(Gravity.BOTTOM);
        l.setContentDescription(style.name(ed) + ", " + style.desc(ed));
        return l;
    }

    /** The second step: copies the files, makes music as long as they need, and builds the video. */
    private void runMagic(List<Uri> uris) {
        final MagicEdit.Style style = magic != null ? magic : MagicEdit.STYLES[0];
        final String title = magicTitle;
        magic = null;
        magicTitle = "";
        prepare(uris, this::clipOf, clips -> {
            final Progress progress = new Progress(ed, ed.getString(R.string.magicEdit), I18n.t(ed, "Creating your video\u2026", "\u05D9\u05D5\u05E6\u05E8\u05D9\u05DD \u05D0\u05EA \u05D4\u05E1\u05E8\u05D8\u05D5\u05DF \u05E9\u05DC\u05DA\u2026",
                    "Creando tu video\u2026", "Cr\u00E9ation de votre vid\u00E9o\u2026", "Dein Video entsteht\u2026"));
            final long startMs = ed.project.clipsEnd();
            final long planned = MagicEdit.plannedDuration(clips, style);
            new Thread(() -> {
                final List<AudioClip> music = MagicEdit.makeMusic(ed, style, planned, startMs);
                ed.runOnUiThread(() -> {
                    progress.close();
                    if (ed.isFinishing() || ed.isDestroyed()) return;
                    ed.commit(() -> {
                        if (ed.project.name == null || ed.project.name.startsWith("Untitled")) {
                            ed.project.name = title.isEmpty() ? style.name(ed) : title;
                        }
                        MagicEdit.apply(ed.project, clips, music, style, title);
                        ed.choose(clips.get(0));
                    });
                    ed.preview.seekTo(startMs);
                    ed.play();
                    ed.toast(I18n.t(ed, "Your video is ready \u2713", "\u05D4\u05E1\u05E8\u05D8\u05D5\u05DF \u05DE\u05D5\u05DB\u05DF \u2713", "Tu video est\u00E1 listo \u2713", "Votre vid\u00E9o est pr\u00EAte \u2713", "Dein Video ist fertig \u2713"));
                });
            }, "novacut-magic").start();
        });
    }
}
