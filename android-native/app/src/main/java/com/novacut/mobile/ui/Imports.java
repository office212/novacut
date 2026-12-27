package com.novacut.mobile.ui;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Log;

import com.novacut.mobile.R;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.TextLayer;
import com.novacut.mobile.text.Captions;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/** Files that the user picks: photos, videos, sounds and subtitles. */
final class Imports {
    static final int PICK_MEDIA = 1001, PICK_AUDIO = 1003, PICK_IMAGE = 1007, PICK_PICTURES = 1010, PICK_CAPTIONS = 1011;

    private final EditorActivity ed;
    /** What to do with the picture that was asked for. */
    private Consumer<Uri> onImage;

    Imports(EditorActivity activity) {
        ed = activity;
    }

    // ---------- Picking ----------

    void pickMedia() {
        pick(PICK_MEDIA, true, "image/*", "video/*", "audio/*");
    }

    /** For Magic Edit, which goes on with them. */
    void pickPictures() {
        pick(PICK_PICTURES, true, "image/*", "video/*");
    }

    void pickCaptions() {
        // Few apps know the type of a subtitle file, so all files can be chosen.
        pick(PICK_CAPTIONS, false, "*/*");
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
        if (types.length > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, types);
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, several);
        try {
            ed.startActivityForResult(i, request);
        } catch (Exception e) {
            ed.toast("No gallery app found");
        }
    }

    /** @return whether the result was one of ours */
    boolean onResult(int request, int result, Intent data) {
        if (request != PICK_MEDIA && request != PICK_AUDIO && request != PICK_IMAGE && request != PICK_PICTURES && request != PICK_CAPTIONS) return false;
        if (result != Activity.RESULT_OK || data == null) return true;
        List<Uri> uris = new ArrayList<>();
        ClipData several = data.getClipData();
        for (int i = 0; several != null && i < several.getItemCount(); i++) {
            if (several.getItemAt(i).getUri() != null) uris.add(several.getItemAt(i).getUri());
        }
        if (uris.isEmpty() && data.getData() != null) uris.add(data.getData());
        if (uris.isEmpty()) return true;
        if (request == PICK_MEDIA || request == PICK_PICTURES) addMedia(uris);
        else if (request == PICK_AUDIO) addAudio(uris);
        else if (request == PICK_CAPTIONS) addCaptions(uris.get(0));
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
                if (ed.project.dropStarter()) ed.preview.seekTo(0); // what comes instead can be shorter
                for (Clip c : clips) ed.project.appendClip(c);
                ed.project.relayoutClips();
                ed.choose(clips.get(clips.size() - 1));
            });
            added(clips.size());
            ed.magic.draw(); // if its dialog is open, it goes on with these files
        });
    }

    private void addAudio(List<Uri> uris) {
        prepare(uris, this::audioOf, sounds -> {
            ed.commit(() -> {
                for (AudioClip a : sounds) {
                    a.startMs = ed.preview.getTimeMs();
                    ed.project.audioTracks.add(a);
                }
                ed.choose(sounds.get(sounds.size() - 1));
            });
            added(sounds.size());
        });
    }

    private void added(int n) {
ed.toast(ed.getString(R.string.filesAdded).replace("{n}", String.valueOf(n)));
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
        c.durationMs = video ? length > 0 ? Math.max(500, length) : 5000 : 3500;
        c.transitionIn = "fade";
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
        a.durationMs = Math.max(500, length);
        a.volume = 0.9f;
        return a;
    }

    // ---------- Subtitles ----------

    private void addCaptions(Uri uri) {
        new Thread(() -> {
            List<TextLayer> found = new ArrayList<>();
            try (InputStream in = ed.getContentResolver().openInputStream(uri)) {
                ByteArrayOutputStream all = new ByteArrayOutputStream();
                byte[] some = new byte[8192];
                // No subtitle file is this large: it is something else.
                for (int n; all.size() < 8_000_000 && (n = in.read(some)) > 0; ) all.write(some, 0, n);
                found = Captions.parse(new String(all.toByteArray(), StandardCharsets.UTF_8));
            } catch (Exception e) {
                Log.w("NovaCut", "no captions", e);
            }
            final List<TextLayer> captions = found;
            ed.runOnUiThread(() -> {
                if (ed.isFinishing() || ed.isDestroyed()) return;
                if (captions.isEmpty()) {
                    ed.toast(ed.getString(R.string.notCaptions));
                    return;
                }
                ed.commit(() -> ed.project.textLayers.addAll(captions));
                ed.toast(ed.getString(R.string.captionsImported).replace("{n}", String.valueOf(captions.size())));
            });
        }, "novacut-captions").start();
    }
}
