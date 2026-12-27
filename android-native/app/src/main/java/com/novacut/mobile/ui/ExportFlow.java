package com.novacut.mobile.ui;

import android.Manifest;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Log;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.novacut.mobile.R;
import com.novacut.mobile.backup.ProjectBundle;
import com.novacut.mobile.export.AudioExporter;
import com.novacut.mobile.export.AudioMixer;
import com.novacut.mobile.export.VideoExporter;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.TextLayer;
import com.novacut.mobile.render.TimelineRenderer;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

/** Everything that leaves the app: the video, its sound, titles or a single frame, and backups. */
final class ExportFlow {
    private static final int ASK_STORAGE = 1002, SAVE_BACKUP = 1005;
    /** The short edge of the picture, and how many bits a second of it gets. */
    private static final int[] EDGES = {720, 1080, 2160}, RATES = {8_000_000, 16_000_000, 40_000_000};
    private static final String[] QUALITIES = {"720p", "1080p", "4K"};

    private final EditorActivity ed;
    private boolean exporting;
    /** What was asked for when the phone wanted a permission first. */
    private Runnable afterPermission;
    /** Waits for the user to choose where it goes. */
    private File backup;

    ExportFlow(EditorActivity activity) {
        ed = activity;
    }

    /** As on the web, but the phone makes a smaller kind of file. */
    private String soundOnly() {
        return I18n.t(ed, "Sound only (M4A)", "\u05E8\u05E7 \u05D4\u05E6\u05DC\u05D9\u05DC (M4A)", "Solo el sonido (M4A)", "Son seul (M4A)", "Nur Ton (M4A)");
    }

    // ---------- The dialog ----------

    void open() {
        if (exporting) {
            ed.toast("Export already running");
            return;
        }
        if (ed.project.clips.isEmpty()) {
            ed.toast("Add some clips first");
            return;
        }
        if (!mayWrite(this::open)) return;
        ed.store.save(ed.project);
        ed.pause();

        final Project p = ed.project;
        final List<int[]> formats = new ArrayList<>();
        int own = -1;
        for (int[] f : Names.FORMATS) {
            if (f[0] * p.outH == f[1] * p.outW) own = formats.size();
            formats.add(f);
        }
        if (own < 0) formats.add(own = 0, new int[]{p.outW, p.outH});
        String[] ratios = new String[formats.size()];
        for (int i = 0; i < ratios.length; i++) ratios[i] = Names.ratio(formats.get(i)[0], formats.get(i)[1]);

        final int[] now = {own, 1, p.fps >= 60 ? 1 : 0};
        Sheet s = new Sheet(ed, ed.getString(R.string.exportModalTitle));
        TextView size = Ui.hint(ed, "");
        Runnable show = () -> size.setText(I18n.t(ed, "Up to ", "\u05E2\u05D3 ", "Hasta ", "Jusqu'\u00E0 ", "Bis zu ") + "\u2068"
                + size((RATES[now[1]] + 128_000L) / 8 * p.videoDurationMs() / 1000) + "\u2069. " + I18n.t(ed, "Saved to your gallery, in Movies/NovaCut.",
                "\u05E0\u05E9\u05DE\u05E8 \u05D1\u05D2\u05DC\u05E8\u05D9\u05D4, \u05D1\u05BEMovies/NovaCut.", "Se guarda en la galer\u00EDa, en Movies/NovaCut.",
                "Enregistr\u00E9 dans la galerie, dans Movies/NovaCut.", "Wird in der Galerie gespeichert, in Movies/NovaCut."));
        show.run();
        s.add(Ui.group(ed, ed.getString(R.string.qualityLabel), Ui.seg(ed, QUALITIES, now[1], i -> {
            now[1] = i;
            show.run();
        })));
        s.add(Ui.group(ed, ed.getString(R.string.ratioBtn), Ui.seg(ed, ratios, own, i -> now[0] = i)));
        s.add(Ui.group(ed, ed.getString(R.string.fpsLabel), Ui.seg(ed, new String[]{"30 fps", "60 fps"}, now[2], i -> now[2] = i)));
        s.add(new Ui.Btn(ed, Ui.PRIMARY, R.drawable.ic_film, I18n.t(ed, "Export video", "\u05D9\u05D9\u05E6\u05D5\u05D0 \u05D4\u05E1\u05E8\u05D8\u05D5\u05DF", "Exportar video",
                "Exporter la vid\u00E9o", "Video exportieren")).large().tap(() -> {
            s.dismiss();
            // The format is for the exported copy only, never for the project.
            Project copy = Project.fromJsonString(ed.shown().toJsonString());
            copy.outW = formats.get(now[0])[0];
            copy.outH = formats.get(now[0])[1];
            copy.fps = now[2] == 1 ? 60 : 30;
            export(copy, EDGES[now[1]], RATES[now[1]]);
        }));
        s.add(size);

        Ui.Grid parts = Ui.Grid.columns(ed, 2, 8).with(
                Ui.btn(ed, R.drawable.ic_music, soundOnly(), () -> {
                    s.dismiss();
                    exportSound();
                }).narrow(),
                Ui.btn(ed, R.drawable.ic_captions, ed.getString(R.string.exportSrt), this::exportTitles).narrow());
        Ui.Btn save = Ui.btn(ed, R.drawable.ic_save, ed.getString(R.string.startExportJsonBtn), () -> {
            s.dismiss();
            saveBackup();
        });
        Ui.Btn history = Ui.btn(ed, R.drawable.ic_history, I18n.t(ed, "Earlier exports", "\u05D9\u05D9\u05E6\u05D5\u05D0\u05D9\u05DD \u05E7\u05D5\u05D3\u05DE\u05D9\u05DD", "Exportaciones anteriores",
                "Exports pr\u00E9c\u00E9dents", "Fr\u00FChere Exporte"), this::openHistory);
        s.add(Ui.group(ed, ed.getString(R.string.moreExports), parts, save, history));
        s.show();
    }

    /** Android 8 and 9 ask before anything can go to a public folder. */
    private boolean mayWrite(Runnable then) {
        if (Build.VERSION.SDK_INT >= 29 || ed.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED) return true;
        afterPermission = then;
        ed.requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, ASK_STORAGE);
        return false;
    }

    void onPermission(int request, boolean given) {
        if (request != ASK_STORAGE) return;
        Runnable then = afterPermission;
        afterPermission = null;
        if (given && then != null) then.run();
        else if (!given) ed.toast("Storage permission needed to save the video");
    }

    void onResult(int request, int result, Intent data) {
        if (request != SAVE_BACKUP) return;
        final File from = backup;
        backup = null;
        if (from == null) return;
        final Uri to = result == Activity.RESULT_OK && data != null ? data.getData() : null;
        new Thread(() -> {
            String said = null;
            if (to != null) {
                said = ed.getString(R.string.saveFailed);
                try (OutputStream out = ed.getContentResolver().openOutputStream(to)) {
                    copy(from, out);
                    said = ed.getString(R.string.backupSaved);
                } catch (Exception e) {
                    Log.w("NovaCutBackup", "not saved", e);
                }
            }
            from.delete();
            final String message = said;
            if (message != null) ed.runOnUiThread(() -> ed.toast(message));
        }).start();
    }

    // ---------- The video ----------

    /** True when the phone's H.264 encoder can make a video of this size, and as fast if {@code fps} isn't 0. */
    private static boolean canEncode(int w, int h, int fps) {
        try {
            for (MediaCodecInfo info : new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
                if (!info.isEncoder()) continue;
                for (String type : info.getSupportedTypes()) {
                    if (!"video/avc".equalsIgnoreCase(type)) continue;
                    MediaCodecInfo.VideoCapabilities can = info.getCapabilitiesForType(type).getVideoCapabilities();
                    if (can != null && (fps == 0 ? can.isSizeSupported(w, h) : can.areSizeAndRateSupported(w, h, fps))) return true;
                }
            }
        } catch (Exception ignored) {
            // Then nothing is known about it.
        }
        return false;
    }

    /**
     * "720p", "1080p" and "4K" name the short edge, as on every platform: 1080p upright is 1080x1920.
     * If the phone's encoder can't make that size, this steps down until it can.
     */
    private static int[] sizeFor(Project p, int edge) {
        int[] size = {2, 2};
        for (int fps : p.fps > 30 ? new int[]{p.fps, 0} : new int[]{0}) {
            for (int shortEdge : new int[]{edge, 1440, 1080, 720}) {
                if (shortEdge > edge) continue;
                float k = (float) shortEdge / Math.min(p.outW, p.outH);
                size = new int[]{Math.max(2, Math.round(p.outW * k / 2) * 2), Math.max(2, Math.round(p.outH * k / 2) * 2)};
                if (canEncode(size[0], size[1], fps)) return size;
            }
        }
        return size;
    }

    /** @param p a copy: later edits must not change a video that is being made */
    private void export(Project p, int edge, int bitrate) {
        exporting = true;
        final AtomicBoolean stop = new AtomicBoolean();
        final Progress progress = new Progress(ed, ed.getString(R.string.exportModalTitle), ed.getString(R.string.exporting));
        progress.at(0);
        progress.canStop(ed.getString(R.string.cancelExport), () -> stop.set(true));
        final File out = new File(ed.getCacheDir(), "novacut_export_" + System.currentTimeMillis() + ".mp4");

        new Thread(() -> {
            TimelineRenderer renderer = new TimelineRenderer();
            renderer.setExportMode(true);
            VideoExporter exporter = new VideoExporter(renderer);
            String error = null;
            Uri saved = null;
            long bytes = 0, length = 0;
            try {
                int[] size = sizeFor(p, edge);
                exporter.export(p, out, size[0], size[1], bitrate, p.fps, new VideoExporter.ProgressListener() {
                    @Override
                    public void onProgress(float f) {
                        ed.runOnUiThread(() -> progress.at(f));
                    }

                    @Override
                    public boolean isCancelled() {
                        return stop.get();
                    }
                });
                bytes = out.length();
                if (bytes <= 0) throw new Exception("encoder produced an empty file");
                length = ed.files.probeVideoDuration(out.getAbsolutePath());
                saved = publish(out, "NovaCut_" + System.currentTimeMillis() + ".mp4", "video/mp4");
                if (saved == null) throw new Exception("could not save to Movies/NovaCut");
            } catch (Exception e) {
                error = detail(e);
                Log.w("NovaCutExport", "export failed", e);
            } finally {
                renderer.clearCache();
                out.delete();
            }
            final String errorNow = error, sound = exporter.audioStatus;
            final Uri uri = saved;
            final long bytesNow = bytes, lengthNow = length;
            ed.runOnUiThread(() -> {
                progress.close();
                exporting = false;
                if (ed.isFinishing() || ed.isDestroyed()) return;
                if (stop.get()) ed.toast(ed.getString(R.string.exportCancelled));
                else if (errorNow != null) showError(errorNow);
                else showDone(uri, bytesNow, lengthNow, sound);
            });
        }, "novacut-export").start();
    }

    /** The error and where in the app it came from, so that a screenshot of it says what to fix. */
    private static String detail(Exception e) {
        StringBuilder s = new StringBuilder(e.getClass().getSimpleName());
        if (e.getMessage() != null && !e.getMessage().isEmpty()) s.append(": ").append(e.getMessage());
        int lines = 0;
        for (StackTraceElement at : e.getStackTrace()) {
            if (!at.getClassName().startsWith("com.novacut") || ++lines > 3) continue;
            s.append("\n  at ").append(at.getClassName().substring(at.getClassName().lastIndexOf('.') + 1)).append(".")
                    .append(at.getMethodName()).append(":").append(at.getLineNumber());
        }
        return s.toString();
    }

    private void showDone(Uri uri, long bytes, long lengthMs, String sound) {
        remember(ed.project.name, bytes);
        Sheet s = new Sheet(ed, ed.getString(R.string.exportDone));
        s.add(Ui.text(ed, I18n.t(ed, "Saved to your gallery, in Movies/NovaCut.", "\u05E0\u05E9\u05DE\u05E8 \u05D1\u05D2\u05DC\u05E8\u05D9\u05D4, \u05D1\u05BEMovies/NovaCut.",
                "Guardado en la galer\u00EDa, en Movies/NovaCut.", "Enregistr\u00E9 dans la galerie, dans Movies/NovaCut.", "In der Galerie gespeichert, in Movies/NovaCut."),
                14, Ui.REGULAR, Tokens.of(ed).text2));
        s.add(Ui.facts(ed, new String[]{I18n.t(ed, "Length", "\u05D0\u05D5\u05E8\u05DA", "Duraci\u00F3n", "Dur\u00E9e", "L\u00E4nge"), Names.time(lengthMs)},
                new String[]{I18n.t(ed, "File size", "\u05D2\u05D5\u05D3\u05DC \u05D4\u05E7\u05D5\u05D1\u05E5", "Tama\u00F1o", "Taille", "Dateigr\u00F6\u00DFe"), size(bytes)}));
        if (!"included".equals(sound) && !"none".equals(sound)) {
            // The video was saved, but without sound: say so instead of hiding it.
            s.add(Ui.text(ed, ed.getString(R.string.soundLabel) + ": " + sound, 13, Ui.REGULAR, Tokens.of(ed).danger));
        }
        s.add(new Ui.Btn(ed, Ui.PRIMARY, R.drawable.ic_share_2, I18n.t(ed, "Share", "\u05E9\u05D9\u05EA\u05D5\u05E3", "Compartir", "Partager", "Teilen")).large().tap(() -> share(uri, false)));
        s.add(Ui.Grid.columns(ed, 2, 8).with(
                Ui.btn(ed, R.drawable.ic_send, "WhatsApp", () -> share(uri, true)).narrow(),
                Ui.btn(ed, R.drawable.ic_play, I18n.t(ed, "Open", "\u05E4\u05EA\u05D9\u05D7\u05D4", "Abrir", "Ouvrir", "\u00D6ffnen"), () -> view(uri)).narrow()));
        s.show();
    }

    /** The real error, so that nobody waits for a video that isn't there. */
    private void showError(String error) {
        Sheet s = new Sheet(ed, ed.getString(R.string.exportModalTitle));
        s.add(Ui.text(ed, ed.getString(R.string.exportFailed), 14, Ui.SEMI, Tokens.of(ed).text));
        TextView detail = Ui.text(ed, error, 12, Ui.MONO, Tokens.of(ed).text2);
        detail.setTextDirection(android.view.View.TEXT_DIRECTION_LTR);
        detail.setTextIsSelectable(true);
        s.add(detail);
        s.show();
    }

    private void share(Uri uri, boolean whatsApp) {
        Intent i = new Intent(Intent.ACTION_SEND);
        i.setType("video/mp4");
        i.putExtra(Intent.EXTRA_STREAM, uri);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        for (String app : whatsApp ? new String[]{"com.whatsapp.w4b", "com.whatsapp"} : new String[]{null}) {
            try {
                ed.startActivity(app == null ? Intent.createChooser(i, null) : i.setPackage(app));
                return;
            } catch (Exception ignored) {
                // Not installed; the next one may be.
            }
        }
        ed.toast("No app available to share");
    }

    private void view(Uri uri) {
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "video/mp4");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            ed.startActivity(i);
        } catch (Exception e) {
            ed.toast("No video player found");
        }
    }

    // ---------- A part of it ----------

    /** The picture at the playhead, in full size. */
    void saveFrame() {
        if (!mayWrite(this::saveFrame)) return;
        ed.pause();
        final Project p = Project.fromJsonString(ed.shown().toJsonString());
        final long at = Math.min(ed.preview.getTimeMs(), Math.max(0, p.videoDurationMs() - 1));
        new Thread(() -> {
            Uri saved = null;
            TimelineRenderer renderer = new TimelineRenderer();
            File out = new File(ed.getCacheDir(), "novacut_frame.png");
            try {
                renderer.setExportMode(true);
                Bitmap b = Bitmap.createBitmap(p.outW, p.outH, Bitmap.Config.ARGB_8888);
                renderer.drawFrame(new Canvas(b), p, at, p.outW, p.outH);
                try (OutputStream to = new FileOutputStream(out)) {
                    b.compress(Bitmap.CompressFormat.PNG, 100, to);
                }
                b.recycle();
                saved = publish(out, "NovaCut_" + System.currentTimeMillis() + ".png", "image/png");
            } catch (Exception | OutOfMemoryError e) {
                Log.w("NovaCutExport", "no frame", e);
            } finally {
                renderer.clearCache();
                out.delete();
            }
            final boolean ok = saved != null;
            ed.runOnUiThread(() -> ed.toast(ed.getString(ok ? R.string.frameSaved : R.string.saveFailed)));
        }, "novacut-frame").start();
    }

    private void exportTitles() {
        StringBuilder srt = new StringBuilder();
        List<TextLayer> sorted = new ArrayList<>(ed.project.textLayers);
        sorted.sort((a, b) -> Long.compare(a.startMs, b.startMs));
        int n = 0;
        for (TextLayer t : sorted) {
            if (t.text == null || t.text.trim().isEmpty()) continue;
            srt.append(++n).append("\n").append(srtTime(t.startMs)).append(" --> ").append(srtTime(t.endMs())).append("\n").append(t.text.trim()).append("\n\n");
        }
        if (n == 0) {
            ed.toast(ed.getString(R.string.noTitles));
            return;
        }
        File out = new File(ed.getCacheDir(), "novacut_titles.srt");
        Uri saved = null;
        try (OutputStream to = new FileOutputStream(out)) {
            to.write(srt.toString().getBytes(StandardCharsets.UTF_8));
            to.flush();
            saved = publish(out, "NovaCut_" + System.currentTimeMillis() + ".srt", "application/x-subrip");
        } catch (IOException e) {
            Log.w("NovaCutExport", "no titles", e);
        }
        out.delete();
        ed.toast(saved != null ? ed.getString(R.string.srtSaved) + " Download/NovaCut" : ed.getString(R.string.saveFailed));
    }

    private static String srtTime(long ms) {
        return String.format(Locale.US, "%02d:%02d:%02d,%03d", ms / 3600000, ms / 60000 % 60, ms / 1000 % 60, ms % 1000);
    }

    private void exportSound() {
        final Project p = Project.fromJsonString(ed.shown().toJsonString());
        if (!AudioMixer.hasAudibleAudio(p)) {
            ed.toast(ed.getString(R.string.noSound));
            return;
        }
        final Progress progress = new Progress(ed, soundOnly(), I18n.t(ed, "Mixing the sound\u2026", "\u05D4\u05E6\u05DC\u05D9\u05DC\u05D9\u05DD \u05DE\u05D5\u05E2\u05E8\u05D1\u05D1\u05D9\u05DD\u2026",
                "Mezclando el sonido\u2026", "Mixage du son\u2026", "Der Ton wird gemischt\u2026"));
        progress.at(0);
        final File out = new File(ed.getCacheDir(), "novacut_audio_" + System.currentTimeMillis() + ".m4a");
        new Thread(() -> {
            Uri saved = null;
            try {
                if (new AudioExporter().export(p, out, percent -> ed.runOnUiThread(() -> progress.at(percent / 100f)))) {
                    saved = publish(out, "NovaCut_" + System.currentTimeMillis() + ".m4a", "audio/mp4");
                }
            } catch (Exception e) {
                Log.w("NovaCutExport", "no sound", e);
            }
            final long bytes = out.length();
            final boolean ok = saved != null;
            out.delete();
            ed.runOnUiThread(() -> {
                progress.close();
                if (ok) remember(p.name + " (audio)", bytes);
                ed.toast(ok ? ed.getString(R.string.soundSaved) + " Music/NovaCut" : ed.getString(R.string.exportFailed));
            });
        }, "novacut-sound-export").start();
    }

    private void saveBackup() {
        ed.store.save(ed.project);
        new Thread(() -> {
            try {
                final File zip = ProjectBundle.createBackup(ed, ed.project);
                ed.runOnUiThread(() -> {
                    backup = zip;
                    Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("application/zip");
                    i.putExtra(Intent.EXTRA_TITLE, ed.project.name.replaceAll("[^\\p{L}\\p{N}_-]", "_") + ".novacut.zip");
                    try {
                        ed.startActivityForResult(i, SAVE_BACKUP);
                    } catch (Exception e) {
                        ed.toast(ed.getString(R.string.saveFailed));
                    }
                });
            } catch (Exception e) {
                Log.w("NovaCutBackup", "no backup", e);
                ed.runOnUiThread(() -> ed.toast(ed.getString(R.string.saveFailed)));
            }
        }, "novacut-backup").start();
    }

    // ---------- Public folders ----------

    /**
     * Puts a file into the NovaCut folder of Movies, Pictures, Music or Download, where other apps find it.
     * Not for the UI thread with a large file.
     *
     * @return null if that failed
     */
    private Uri publish(File file, String name, String mime) {
        String kind = mime.substring(0, mime.indexOf('/'));
        String folder = kind.equals("video") ? Environment.DIRECTORY_MOVIES : kind.equals("image") ? Environment.DIRECTORY_PICTURES
                : kind.equals("audio") ? Environment.DIRECTORY_MUSIC : Environment.DIRECTORY_DOWNLOADS;
        Uri uri = null;
        try {
            if (Build.VERSION.SDK_INT < 29) {
                File dir = new File(Environment.getExternalStoragePublicDirectory(folder), "NovaCut");
                if (!dir.exists() && !dir.mkdirs()) return null;
                File to = new File(dir, name);
                try (OutputStream out = new FileOutputStream(to)) {
                    copy(file, out);
                }
                MediaScannerConnection.scanFile(ed, new String[]{to.getAbsolutePath()}, new String[]{mime}, null);
                if (!kind.equals("video")) return Uri.fromFile(to);
                ContentValues v = new ContentValues(); // other apps can only be given a video by its place in the gallery
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.DATA, to.getAbsolutePath());
                return ed.getContentResolver().insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
            }
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, folder + "/NovaCut");
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri all = kind.equals("video") ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : kind.equals("image") ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                    : kind.equals("audio") ? MediaStore.Audio.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            uri = ed.getContentResolver().insert(all, v);
            if (uri == null) return null;
            try (OutputStream out = ed.getContentResolver().openOutputStream(uri)) {
                copy(file, out);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            ed.getContentResolver().update(uri, done, null, null);
            return uri;
        } catch (Exception e) {
            Log.w("NovaCutExport", "not saved", e);
            if (uri != null) ed.getContentResolver().delete(uri, null, null);
            return null;
        }
    }

    private static void copy(File from, OutputStream to) throws IOException {
        if (to == null) throw new IOException("no output stream");
        try (InputStream in = new FileInputStream(from)) {
            byte[] some = new byte[65536];
            for (int n; (n = in.read(some)) > 0; ) to.write(some, 0, n);
        }
        to.flush();
    }

    private static String size(long bytes) {
        return bytes < 1024 * 1024 ? String.format(Locale.US, "%.0f KB", bytes / 1024.0) : String.format(Locale.US, "%.1f MB", bytes / 1024.0 / 1024);
    }

    // ---------- Earlier exports ----------

    private SharedPreferences log() {
        return ed.getSharedPreferences("export_history", Context.MODE_PRIVATE);
    }

    private void remember(String name, long bytes) {
        String[] lines = (log().getString("log", "") + System.currentTimeMillis() + "|" + name.replaceAll("[|\n]", " ") + "|" + bytes).split("\n");
        StringBuilder last = new StringBuilder();
        for (int i = Math.max(0, lines.length - 50); i < lines.length; i++) if (!lines[i].isEmpty()) last.append(lines[i]).append("\n");
        log().edit().putString("log", last.toString()).apply();
    }

    private void openHistory() {
        Sheet s = new Sheet(ed, I18n.t(ed, "Earlier exports", "\u05D9\u05D9\u05E6\u05D5\u05D0\u05D9\u05DD \u05E7\u05D5\u05D3\u05DE\u05D9\u05DD", "Exportaciones anteriores", "Exports pr\u00E9c\u00E9dents",
                "Fr\u00FChere Exporte"));
        LinearLayout list = Ui.col(ed, 8);
        String[] lines = log().getString("log", "").split("\n");
        SimpleDateFormat when = new SimpleDateFormat("dd.MM.yyyy HH:mm", Locale.US);
        for (int i = lines.length - 1; i >= 0; i--) {
            String[] parts = lines[i].split("\\|");
            if (parts.length < 3) continue;
            list.addView(Ui.listRow(ed, Ui.listIcon(ed, R.drawable.ic_film), parts[1],
                    "\u2068" + when.format(new Date(Long.parseLong(parts[0]))) + "\u2069 \u00B7 \u2068" + size(Long.parseLong(parts[2])) + "\u2069", 0, null));
        }
        if (list.getChildCount() == 0) list.addView(Ui.hint(ed, I18n.t(ed, "No exports yet.", "\u05E2\u05D3\u05D9\u05D9\u05DF \u05D0\u05D9\u05DF \u05D9\u05D9\u05E6\u05D5\u05D0\u05D9\u05DD.",
                "A\u00FAn no hay exportaciones.", "Pas encore d'export.", "Noch keine Exporte.")));
        s.add(list);
        s.show();
    }
}
