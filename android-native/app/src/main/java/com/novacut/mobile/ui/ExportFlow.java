package com.novacut.mobile.ui;

import android.content.ContentValues;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.graphics.drawable.GradientDrawable;
import android.widget.TextView;

import com.novacut.mobile.R;
import com.novacut.mobile.export.VideoExporter;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.TextLayer;
import com.novacut.mobile.render.TimelineRenderer;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/** Everything after "Export": options, progress, saving to the gallery, sharing and history. */
final class ExportFlow {
    private final EditorActivity ed;

    ExportFlow(EditorActivity activity) {
        ed = activity;
    }

    // ---------------- Export ----------------

    void startExport() {
        if (ed.exporting) {
            ed.toast("Export already running");
            return;
        }
        if (ed.project == null || ed.project.clips.isEmpty()) {
            ed.toast("Add some clips first");
            return;
        }
        // On Android 8-9 saving to the public Movies folder needs
        // the storage permission; Android 10+ does not.
        if (Build.VERSION.SDK_INT < 29
                && ed.checkSelfPermission(
                        android.Manifest.permission
                                .WRITE_EXTERNAL_STORAGE)
                != android.content.pm.PackageManager
                        .PERMISSION_GRANTED) {
            ed.requestPermissions(
                    new String[]{
                            android.Manifest.permission
                                    .WRITE_EXTERNAL_STORAGE},
                    EditorActivity.REQ_WRITE_STORAGE);
            ed.toast("Storage permission needed to save the video");
            return;
        }
        // Save latest state before exporting.
        ed.store.save(ed.project);
        if (ed.preview != null) ed.preview.pause();
        ed.syncPlayOverlay();
        openExportSheet();
    }

    /** Everything about an export on one screen: format, quality and the export button. */
    private void openExportSheet() {
        EditorActivity.Sheet sh = ed.openBottomSheet(ed.getString(R.string.export_title));
        LinearLayout body = sh.body;
        final int[] fmt = {0};
        final int[] quality = {1};
        final int[][] ratios = {{0, 0}, {1080, 1920}, {1920, 1080}, {1080, 1080}};
        final String[] fmtNames = {
                I18n.t(ed, "Original", "\u05DE\u05E7\u05D5\u05E8\u05D9", "Original", "Original", "Original"),
                "Reels", "YouTube",
                I18n.t(ed, "Square", "\u05E8\u05D9\u05D1\u05D5\u05E2", "Cuadrado", "Carr\u00E9", "Quadrat")};
        final String[] fmtDescs = {ed.currentRatioLabel(), "TikTok \u00B7 9:16", "16:9", "1:1"};
        final String[] qNames = {"720p", "1080p", "4K"};
        final String[] qDescs = {"Smaller file, fast", "Best for sharing", "Maximum quality, big file"};
        final int[] edges = {720, 1080, 2160};
        final int[] rates = {8_000_000, 16_000_000, 40_000_000};

        LinearLayout fmtBox = new LinearLayout(ed);
        LinearLayout qBox = new LinearLayout(ed);
        TextView estimate = ed.makeHint("");
        estimate.setGravity(Gravity.CENTER);
        final Runnable[] draw = new Runnable[1];
        draw[0] = () -> {
            fmtBox.removeAllViews();
            for (int i = 0; i < ratios.length; i++) {
                final int fi = i;
                int rw = i == 0 ? ed.project.outW : ratios[i][0], rh = i == 0 ? ed.project.outH : ratios[i][1];
                float k = ed.dp(42) / (float) Math.max(rw, rh);
                View shape = new View(ed);
                shape.setLayoutParams(new LinearLayout.LayoutParams(Math.round(rw * k), Math.round(rh * k)));
                shape.setBackground(fmt[0] == i ? ThemeHelper.primaryGradient(ed.dp(6))
                        : ThemeHelper.rounded(0, ed.dp(6), ed.dp(2), ed.text2Color()));
                fmtBox.addView(ed.optionTile(shape, fmtNames[i], fmtDescs[i], fmt[0] == i, () -> {
                    fmt[0] = fi;
                    draw[0].run();
                }), ed.tileParams(i));
            }
            qBox.removeAllViews();
            for (int i = 0; i < qNames.length; i++) {
                final int qi = i;
                TextView chip = ed.makeChip(qNames[i], quality[0] == i);
                chip.setGravity(Gravity.CENTER);
                chip.setOnClickListener(v -> {
                    ed.vibrateTick();
                    quality[0] = qi;
                    draw[0].run();
                });
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
                if (i > 0) lp.setMarginStart(ed.dp(8));
                qBox.addView(chip, lp);
            }
            long bytes = (rates[quality[0]] + 128_000L) / 8 * ed.project.videoDurationMs() / 1000;
            estimate.setText(ed.tr(qDescs[quality[0]]) + "  \u00B7  "
                    + I18n.t(ed, "up to ", "\u05E2\u05D3 ", "hasta ", "jusqu'\u00E0 ", "bis zu ") + formatSize(bytes));
        };
        draw[0].run();
        body.addView(ed.makeSectionLabel(I18n.t(ed, "Format", "\u05E4\u05D5\u05E8\u05DE\u05D8", "Formato", "Format", "Format")));
        body.addView(fmtBox);
        body.addView(ed.makeSectionLabel(I18n.t(ed, "Quality", "\u05D0\u05D9\u05DB\u05D5\u05EA", "Calidad", "Qualit\u00E9", "Qualit\u00E4t")));
        body.addView(qBox);
        estimate.setPadding(0, ed.dp(12), 0, ed.dp(14));
        body.addView(estimate);

        TextView go = new TextView(ed);
        go.setText(I18n.t(ed, "Export video", "\u05D9\u05D9\u05E6\u05D5\u05D0 \u05D4\u05E1\u05E8\u05D8\u05D5\u05DF", "Exportar video", "Exporter la vid\u00E9o", "Video exportieren"));
        go.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        go.setTypeface(ThemeHelper.medium());
        go.setTextColor(ThemeHelper.onAccent());
        go.setGravity(Gravity.CENTER);
        go.setPadding(ed.dp(16), ed.dp(16), ed.dp(16), ed.dp(16));
        go.setBackground(Ui.ripple(ed, ThemeHelper.primaryGradient(ed.dp(14)), 14));
        go.setOnClickListener(v -> {
            sh.dialog.dismiss();
            // The format applies to the exported copy only, never to the project.
            exportRatioW = ratios[fmt[0]][0];
            exportRatioH = ratios[fmt[0]][1];
            doExport(edges[quality[0]], rates[quality[0]]);
        });
        body.addView(go);

        LinearLayout extra = new LinearLayout(ed);
        extra.setPadding(0, ed.dp(12), 0, 0);
        String[] exNames = {"Audio only", "SRT captions"};
        int[] exIcons = {R.drawable.ic_audio, R.drawable.ic_text};
        for (int i = 0; i < 2; i++) {
            final int xi = i;
            TextView x = new TextView(ed);
            x.setText(ed.tr(exNames[i]));
            x.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            x.setTypeface(ThemeHelper.medium());
            x.setTextColor(ed.text1Color());
            Ui.leadingIcon(x, exIcons[i], ed.text2Color(), 18);
            x.setGravity(Gravity.CENTER_VERTICAL);
            x.setPadding(ed.dp(16), ed.dp(12), ed.dp(16), ed.dp(12));
            x.setBackground(Ui.ripple(ed, ed.chipBgColor(), 22));
            x.setOnClickListener(v -> {
                sh.dialog.dismiss();
                if (xi == 0) doAudioExport();
                else doSrtExport();
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            if (i > 0) lp.setMarginStart(ed.dp(8));
            extra.addView(x, lp);
        }
        body.addView(extra);
        sh.dialog.show();
    }

    private TextView monitorButton(int icon, String label) {
        TextView b = new TextView(ed);
        Ui.setIcon(b, icon, 0xFFFFFFFF, 18);
        b.setContentDescription(label);
        b.setBackground(monitorBg(false));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ed.dp(40), ed.dp(40));
        lp.bottomMargin = ed.dp(8);
        b.setLayoutParams(lp);
        return b;
    }

    private android.graphics.drawable.Drawable monitorBg(boolean on) {
        return Ui.ripple(ed, on ? EditorActivity.BRAND : 0x99161824, 20);
    }

    /** Exports captions as SRT file. */
    /**
     * Saves bytes (or a file) into a public folder, in a "NovaCut" subfolder, on every
     * Android version: MediaStore on Android 10+, the public directory before that.
     * Returns the saved file's Uri, or null on failure. Safe to call off the UI thread.
     */
    private android.net.Uri savePublicFile(byte[] data, File src, String name,
                                           String mime, String publicDir) {
        try {
            if (android.os.Build.VERSION.SDK_INT >= 29) {
                android.content.ContentValues cv = new android.content.ContentValues();
                cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, name);
                cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime);
                cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, publicDir + "/NovaCut");
                android.net.Uri collection = android.os.Environment.DIRECTORY_MUSIC.equals(publicDir)
                        ? android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
                        : android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                android.net.Uri uri = ed.getContentResolver().insert(collection, cv);
                if (uri == null) return null;
                try (java.io.OutputStream os = ed.getContentResolver().openOutputStream(uri)) {
                    if (os == null) return null;
                    writeTo(os, data, src);
                }
                return uri;
            }
            File dir = new File(android.os.Environment.getExternalStoragePublicDirectory(publicDir), "NovaCut");
            if (!dir.exists() && !dir.mkdirs()) return null;
            File dest = new File(dir, name);
            try (java.io.OutputStream os = new java.io.FileOutputStream(dest)) {
                writeTo(os, data, src);
            }
            android.media.MediaScannerConnection.scanFile(ed,
                    new String[]{dest.getAbsolutePath()}, new String[]{mime}, null);
            return android.net.Uri.fromFile(dest);
        } catch (Exception e) {
            return null;
        }
    }

    private static void writeTo(java.io.OutputStream os, byte[] data, File src) throws java.io.IOException {
        if (data != null) {
            os.write(data);
            return;
        }
        try (java.io.InputStream is = new java.io.FileInputStream(src)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = is.read(buf)) > 0) os.write(buf, 0, n);
        }
    }

    private void doSrtExport() {
        if (ed.project.textLayers == null
                || ed.project.textLayers.isEmpty()) {
            ed.toast("No captions to export");
            return;
        }
        try {
            StringBuilder sb = new StringBuilder();
            int idx = 1;
            // Sort by start time
            java.util.List<TextLayer> sorted =
                    new java.util.ArrayList<>(
                            ed.project.textLayers);
            sorted.sort((a, b) -> Long.compare(
                    a.startMs, b.startMs));
            for (TextLayer t : sorted) {
                if (t.text == null
                        || t.text.trim().isEmpty())
                    continue;
                sb.append(idx++).append("\n");
                sb.append(fmtSrtTime(t.startMs));
                sb.append(" --> ");
                sb.append(fmtSrtTime(
                        t.startMs + t.durationMs));
                sb.append("\n");
                sb.append(t.text.trim()).append(
                        "\n\n");
            }
            if (idx == 1) {
                ed.toast("No captions to export");
                return;
            }
            // Save to Download/NovaCut (works on every Android version).
            String name = "NovaCut_"
                    + System.currentTimeMillis()
                    + ".srt";
            if (savePublicFile(sb.toString().getBytes("UTF-8"), null, name,
                    "application/x-subrip",
                    android.os.Environment.DIRECTORY_DOWNLOADS) != null) {
                ed.toast(I18n.t(ed, "SRT saved to Download/NovaCut",
                        "\u05E7\u05D5\u05D1\u05E5 \u05D4\u05DB\u05EA\u05D5\u05D1\u05D9\u05D5\u05EA \u05E0\u05E9\u05DE\u05E8 \u05D1-Download/NovaCut",
                        "SRT guardado en Download/NovaCut", "SRT enregistr\u00E9 dans Download/NovaCut",
                        "SRT in Download/NovaCut gespeichert"));
            } else {
                ed.toast(I18n.t(ed, "Export Failed", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05E0\u05DB\u05E9\u05DC", "Error al Exportar", "\u00C9chec de l'Export", "Export fehlgeschlagen"));
            }
        } catch (Exception e) {
            ed.toast(I18n.t(ed, "Export Failed", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05E0\u05DB\u05E9\u05DC", "Error al Exportar", "\u00C9chec de l'Export", "Export fehlgeschlagen"));
        }
    }

    private String fmtSrtTime(long ms) {
        long h = ms / 3600000;
        long m = (ms % 3600000) / 60000;
        long sec = (ms % 60000) / 1000;
        long milli = ms % 1000;
        return String.format(
                "%02d:%02d:%02d,%03d", h, m, sec,
                milli);
    }

    /** Exports just the audio as M4A. */
    private void doAudioExport() {
        if (!com.novacut.mobile.export.AudioMixer
                .hasAudibleAudio(ed.project)) {
            ed.toast("No audio to export");
            return;
        }
        StudioProgress pd = new StudioProgress(ed);
        pd.setTitle(ed.tr("Exporting audio"));
        pd.setMessage(ed.tr("Mixing..."));
        pd.setProgressStyle(
                StudioProgress.STYLE_HORIZONTAL);
        pd.setMax(100);
        pd.setCancelable(false);
        pd.show();
        new Thread(() -> {
            try {
                File out = new File(ed.getCacheDir(),
                        "novacut_audio_"
                                + System.currentTimeMillis()
                                + ".m4a");
                boolean ok =
                        new com.novacut.mobile.export
                                .AudioExporter()
                                .export(ed.project, out,
                                        pct -> ed.runOnUiThread(
                                                () -> pd.setProgress(
                                                        pct)));
                // Copy into Music/NovaCut off the UI thread.
                android.net.Uri saved = ok ? savePublicFile(null, out,
                        "NovaCut_" + System.currentTimeMillis() + ".m4a",
                        "audio/mp4", android.os.Environment.DIRECTORY_MUSIC) : null;
                final long size = out.length();
                //noinspection ResultOfMethodCallIgnored
                out.delete();
                ed.runOnUiThread(() -> {
                    pd.dismiss();
                    if (saved != null) {
                        ed.toast(I18n.t(ed, "Audio saved to Music/NovaCut",
                                "\u05D4\u05E9\u05DE\u05E2 \u05E0\u05E9\u05DE\u05E8 \u05D1-Music/NovaCut",
                                "Audio guardado en Music/NovaCut", "Audio enregistr\u00E9 dans Music/NovaCut",
                                "Audio in Music/NovaCut gespeichert"));
                        logExportHistory(ed.project.name + " (audio)", size);
                    } else {
                        ed.toast(I18n.t(ed, "Export Failed", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05E0\u05DB\u05E9\u05DC", "Error al Exportar", "\u00C9chec de l'Export", "Export fehlgeschlagen"));
                    }
                });
            } catch (Exception e) {
                ed.runOnUiThread(() -> {
                    pd.dismiss();
                    ed.toast(I18n.t(ed, "Export Failed", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05E0\u05DB\u05E9\u05DC", "Error al Exportar", "\u00C9chec de l'Export", "Export fehlgeschlagen"));
                });
            }
        }).start();
    }

    /** Aspect ratio chosen by the export preset (0 = keep the project's own ratio). */
    int exportRatioW = 0, exportRatioH = 0;

    /** True when the phone's H.264 encoder can make a video of this size. */
    private static boolean isAvcSizeSupported(int w, int h) {
        try {
            android.media.MediaCodecList list =
                    new android.media.MediaCodecList(android.media.MediaCodecList.REGULAR_CODECS);
            for (android.media.MediaCodecInfo info : list.getCodecInfos()) {
                if (!info.isEncoder()) continue;
                for (String type : info.getSupportedTypes()) {
                    if (!"video/avc".equalsIgnoreCase(type)) continue;
                    android.media.MediaCodecInfo.VideoCapabilities vc =
                            info.getCapabilitiesForType(type).getVideoCapabilities();
                    if (vc != null && vc.isSizeSupported(w, h)) return true;
                }
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private void doExport(int longEdge, int bitrate) {
        ed.exporting = true;

        StudioProgress pd = new StudioProgress(ed);
        final java.util.concurrent.atomic.AtomicBoolean cancelExport =
                new java.util.concurrent.atomic.AtomicBoolean(false);
        pd.setTitle(I18n.t(ed, "Exporting video", "\u05DE\u05D9\u05D9\u05E6\u05D0 \u05D5\u05D9\u05D3\u05D0\u05D5",
                "Exportando video", "Export de la vid\u00E9o", "Video wird exportiert"));
        pd.setMessage(I18n.t(ed, "Rendering your video\u2026 keep the app open.",
                "\u05D4\u05E1\u05E8\u05D8\u05D5\u05DF \u05E0\u05D5\u05E6\u05E8\u2026 \u05D4\u05E9\u05D0\u05D9\u05E8\u05D5 \u05D0\u05EA \u05D4\u05D0\u05E4\u05DC\u05D9\u05E7\u05E6\u05D9\u05D4 \u05E4\u05EA\u05D5\u05D7\u05D4.",
                "Renderizando\u2026 mant\u00E9n la app abierta.", "Rendu en cours\u2026 gardez l'app ouverte.",
                "Video wird erstellt\u2026 App ge\u00F6ffnet lassen."));
        pd.setProgressStyle(StudioProgress.STYLE_HORIZONTAL);
        pd.setMax(100);
        pd.setCancelable(false);
        pd.setButton(android.content.DialogInterface.BUTTON_NEGATIVE,
                I18n.t(ed, "Cancel", "\u05D1\u05D9\u05D8\u05D5\u05DC", "Cancelar", "Annuler", "Abbrechen"),
                (d, w) -> cancelExport.set(true));
        pd.show();

        // Render to a temp file first, then publish to the gallery.
        File tmpFile = new File(ed.getCacheDir(),
                "novacut_export_" + System.currentTimeMillis()
                        + ".mp4");

        final TimelineRenderer expRenderer = new TimelineRenderer();
        expRenderer.setExportMode(true);
        final VideoExporter exporter = new VideoExporter(expRenderer);
        // Export a copy: an export preset may use a different aspect ratio than the
        // project, and later edits must not change a video that is being rendered.
        final Project snapshot = Project.fromJsonString(ed.project.toJsonString());
        if (exportRatioW > 0 && exportRatioH > 0) {
            snapshot.outW = exportRatioW;
            snapshot.outH = exportRatioH;
        }

        new Thread(() -> {
            String error = null;
            Uri galleryUri = null;
            long outBytes = 0;
            long outDurMs = 0;
            try {
                // "720p / 1080p / 4K" name the short edge, as on every platform:
                // 1080p vertical = 1080x1920. If the phone's encoder can't make
                // that size, step down until it can.
                int pw = Math.max(1, snapshot.outW);
                int ph = Math.max(1, snapshot.outH);
                int ew = 2, eh = 2;
                int[] steps = {longEdge, 1440, 1080, 720};
                for (int shortEdge : steps) {
                    if (shortEdge > longEdge) continue;
                    float sc = (float) shortEdge / Math.min(pw, ph);
                    ew = Math.max(2, Math.round(pw * sc / 2) * 2);
                    eh = Math.max(2, Math.round(ph * sc / 2) * 2);
                    if (isAvcSizeSupported(ew, eh)) break;
                }
                exporter.export(snapshot, tmpFile,
                        ew, eh,
                        bitrate, snapshot.fps,
                        new VideoExporter.ProgressListener() {
                            @Override
                            public void onProgress(float f) {
                                int pct = Math.round(f * 100);
                                ed.runOnUiThread(() ->
                                        pd.setProgress(pct));
                            }

                            @Override
                            public boolean isCancelled() {
                                return cancelExport.get();
                            }
                        });
                outBytes = tmpFile.length();
                if (outBytes <= 0) {
                    throw new Exception(
                            "encoder produced an empty file");
                }
                outDurMs = ed.files.probeVideoDuration(
                        tmpFile.getAbsolutePath());
                galleryUri = publishToGallery(tmpFile,
                        "NovaCut_" + System.currentTimeMillis()
                                + ".mp4");
                if (galleryUri == null) {
                    throw new Exception(
                            "could not save to Movies/NovaCut");
                }
            } catch (Exception e) {
                // Report the real error: class + message +
                // the first com.novacut stack frames, so a
                // screenshot pinpoints the failing line.
                StringBuilder detail = new StringBuilder(
                        e.getClass().getSimpleName());
                if (e.getMessage() != null
                        && !e.getMessage().isEmpty()) {
                    detail.append(": ").append(e.getMessage());
                }
                int shown = 0;
                for (StackTraceElement el
                        : e.getStackTrace()) {
                    String cn = el.getClassName();
                    if (cn.startsWith("com.novacut")) {
                        String simple = cn.substring(
                                cn.lastIndexOf('.') + 1);
                        detail.append("\n  at ").append(simple)
                                .append(".")
                                .append(el.getMethodName())
                                .append(":")
                                .append(el.getLineNumber());
                        if (++shown >= 3) break;
                    }
                }
                error = detail.toString();
                android.util.Log.w("NovaCutExport",
                        "export failed", e);
            } finally {
                expRenderer.clearCache();
                try {
                    tmpFile.delete();
                } catch (Exception ignored) {}
            }
            final String errF = error;
            final Uri uriF = galleryUri;
            final long bytesF = outBytes;
            final long durF = outDurMs;
            final String audioF = exporter.audioStatus;
            ed.runOnUiThread(() -> {
                try {
                    pd.dismiss();
                } catch (Exception ignored) {}
                ed.exporting = false;
                if (ed.isFinishing() || ed.isDestroyed()) return;
                if (cancelExport.get()) {
                    ed.toast(I18n.t(ed, "Export cancelled", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05D1\u05D5\u05D8\u05DC",
                            "Exportaci\u00F3n cancelada", "Export annul\u00E9", "Export abgebrochen"));
                } else if (errF != null) {
                    showExportError(errF);
                } else {
                    showExportSuccess(uriF, bytesF, durF,
                            audioF);
                }
            });
        }).start();
    }

    /**
     * Copies an MP4 into the public Movies/NovaCut folder so it
     * shows up in the gallery. Returns the content URI, or null
     * on failure.
     */
    private Uri publishToGallery(File mp4File,
                                 String displayName) {
        boolean modern = Build.VERSION.SDK_INT >= 29;
        if (!modern && ed.checkSelfPermission(
                android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != android.content.pm.PackageManager
                        .PERMISSION_GRANTED) {
            return null;
        }
        try {
            if (modern) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Video.Media.DISPLAY_NAME,
                        displayName);
                v.put(MediaStore.Video.Media.MIME_TYPE,
                        "video/mp4");
                v.put(MediaStore.Video.Media.RELATIVE_PATH,
                        "Movies/NovaCut");
                v.put(MediaStore.Video.Media.IS_PENDING, 1);
                Uri collection =
                        MediaStore.Video.Media.getContentUri(
                                MediaStore.VOLUME_EXTERNAL_PRIMARY);
                Uri uri = ed.getContentResolver()
                        .insert(collection, v);
                if (uri == null) return null;
                try (InputStream in =
                             new FileInputStream(mp4File);
                     OutputStream out = ed.getContentResolver()
                             .openOutputStream(uri)) {
                    if (out == null) {
                        throw new Exception(
                                "no output stream");
                    }
                    copyStream(in, out);
                } catch (Exception e) {
                    try {
                        ed.getContentResolver()
                                .delete(uri, null, null);
                    } catch (Exception ignored) {}
                    throw e;
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.Video.Media.IS_PENDING, 0);
                ed.getContentResolver()
                        .update(uri, done, null, null);
                return uri;
            }
            // Android 8-9: public Movies dir + media scan.
            File movies = Environment
                    .getExternalStoragePublicDirectory(
                            Environment.DIRECTORY_MOVIES);
            File dir = new File(movies, "NovaCut");
            if (!dir.exists() && !dir.mkdirs()) return null;
            File dest = new File(dir, displayName);
            try (InputStream in =
                         new FileInputStream(mp4File);
                 OutputStream out =
                         new FileOutputStream(dest)) {
                copyStream(in, out);
            }
            ContentValues v = new ContentValues();
            v.put(MediaStore.Video.Media.DISPLAY_NAME,
                    displayName);
            v.put(MediaStore.Video.Media.MIME_TYPE,
                    "video/mp4");
            v.put(MediaStore.Video.Media.DATA,
                    dest.getAbsolutePath());
            Uri uri = ed.getContentResolver().insert(
                    MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                    v);
            MediaScannerConnection.scanFile(ed,
                    new String[]{dest.getAbsolutePath()},
                    null, null);
            return uri;
        } catch (Exception e) {
            android.util.Log.w("NovaCutExport",
                    "publish failed", e);
            return null;
        }
    }

    private void copyStream(InputStream in, OutputStream out)
            throws java.io.IOException {
        byte[] buf = new byte[32768];
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
        }
        out.flush();
    }

    /** Success dialog with Share / Open actions. */
    /** Logs an export to history. */
    private void logExportHistory(String name,
            long sizeBytes) {
        try {
            android.content.SharedPreferences hp =
                    ed.getSharedPreferences("export_history",
                            android.content.Context.MODE_PRIVATE);
            String existing = hp.getString("log", "");
            String entry = System.currentTimeMillis() + "|"
                    + name.replace("|", " ") + "|"
                    + sizeBytes + "\n";
            String[] lines = (existing + entry)
                    .split("\n");
            StringBuilder sb = new StringBuilder();
            int start = Math.max(0, lines.length - 50);
            for (int i = start; i < lines.length; i++) {
                if (!lines[i].isEmpty()) {
                    sb.append(lines[i]).append("\n");
                }
            }
            hp.edit().putString("log", sb.toString())
                    .apply();
        } catch (Exception ignored) {
        }
    }

    /** Shows export history. */
    void showExportHistory() {
        android.content.SharedPreferences hp =
                ed.getSharedPreferences("export_history",
                        android.content.Context.MODE_PRIVATE);
        String log = hp.getString("log", "");
        EditorActivity.Sheet sh = ed.openBottomSheet(I18n.t(ed, "Export History", "\u05D4\u05D9\u05E1\u05D8\u05D5\u05E8\u05D9\u05D9\u05EA \u05D9\u05D9\u05E6\u05D5\u05D0", "Historial de Exportaci\u00F3n", "Historique d'Export", "Exportverlauf"));
        LinearLayout body = sh.body;
        if (log.isEmpty()) {
            TextView tv = new TextView(ed);
            tv.setText(ed.getString(R.string.no_exports));
            tv.setTextColor(ed.text2Color());
            body.addView(tv);
        } else {
            String[] lines = log.split("\n");
            java.text.SimpleDateFormat fmt =
                    new java.text.SimpleDateFormat(
                            "M/d HH:mm",
                            java.util.Locale.US);
            for (int i = lines.length - 1; i >= 0; i--) {
                if (lines[i].isEmpty()) continue;
                String[] parts = lines[i].split("\\|");
                if (parts.length < 3) continue;
                TextView tv = new TextView(ed);
                long t = Long.parseLong(parts[0]);
                long sz = Long.parseLong(parts[2]);
                String szStr = sz > 1048576
                        ? (sz / 1048576) + " MB"
                        : (sz / 1024) + " KB";
                tv.setText(fmt.format(
                        new java.util.Date(t)) + " - "
                        + parts[1] + " (" + szStr + ")");
                tv.setTextColor(ed.text1Color());
                tv.setPadding(0, ed.dp(6), 0, ed.dp(6));
                body.addView(tv);
            }
        }
        sh.dialog.show();
    }

    private void showExportSuccess(Uri uri, long bytes,
                                   long durMs,
                                   String audioStatus) {
        String msg = I18n.t(ed, "Saved to your gallery (Movies/NovaCut)",
                "\u05E0\u05E9\u05DE\u05E8 \u05D1\u05D2\u05DC\u05E8\u05D9\u05D4 (Movies/NovaCut)",
                "Guardado en la galer\u00EDa (Movies/NovaCut)", "Enregistr\u00E9 dans la galerie (Movies/NovaCut)",
                "In der Galerie gespeichert (Movies/NovaCut)")
                + "\n" + ed.formatDuration(durMs) + "  \u00B7  " + formatSize(bytes);
        if (!"included".equals(audioStatus) && !"none".equals(audioStatus)) {
            // The video was saved, but without sound: say so instead of hiding it.
            msg += "\n\u26A0 " + ed.tr("Audio") + ": " + audioStatus;
        }
        logExportHistory(
                ed.project != null ? ed.project.name : "video",
                bytes);
        EditorActivity.Sheet sh = ed.openBottomSheet(I18n.t(ed, "Export Complete", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05D4\u05D5\u05E9\u05DC\u05DD", "Exportaci\u00F3n Completa", "Export Termin\u00E9", "Export abgeschlossen"));
        LinearLayout body = sh.body;

        TextView msgView = new TextView(ed);
        msgView.setText(msg);
        msgView.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 15);
        msgView.setTextColor(ed.text1Color());
        msgView.setLineSpacing(ed.dp(4), 1f);
        body.addView(msgView);

        LinearLayout btnRow = new LinearLayout(ed);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setPadding(0, ed.dp(18), 0, 0);
        body.addView(btnRow);

        TextView shareBtn = new TextView(ed);
        shareBtn.setText(ed.tr("Share"));
        shareBtn.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 15);
        shareBtn.setTypeface(ThemeHelper.medium());
        shareBtn.setTextColor(ThemeHelper.onAccent());
        shareBtn.setGravity(Gravity.CENTER);
        shareBtn.setPadding(ed.dp(12), ed.dp(14), ed.dp(12),
                ed.dp(14));
        GradientDrawable shareBg = new GradientDrawable();
        shareBg.setColor(EditorActivity.BRAND);
        shareBg.setCornerRadius(ed.dp(12));
        shareBtn.setBackground(shareBg);
        LinearLayout.LayoutParams shp = new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        shareBtn.setLayoutParams(shp);
        final android.net.Uri fUri = uri;
        shareBtn.setOnClickListener(v -> {
            sh.dialog.dismiss();
            shareVideo(fUri);
        });
        btnRow.addView(shareBtn);

        TextView openBtn = new TextView(ed);
        openBtn.setText(ed.tr("Open"));
        openBtn.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 15);
        openBtn.setTypeface(ThemeHelper.medium());
        openBtn.setTextColor(ed.text1Color());
        openBtn.setGravity(Gravity.CENTER);
        openBtn.setPadding(ed.dp(12), ed.dp(14), ed.dp(12),
                ed.dp(14));
        GradientDrawable openBg = new GradientDrawable();
        openBg.setColor(ed.chipBgColor());
        openBg.setCornerRadius(ed.dp(12));
        openBtn.setBackground(openBg);
        LinearLayout.LayoutParams obp = new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        obp.setMarginStart(ed.dp(10));
        openBtn.setLayoutParams(obp);
        openBtn.setOnClickListener(v -> {
            sh.dialog.dismiss();
            openVideo(fUri);
        });
        btnRow.addView(openBtn);

        sh.dialog.show();
    }

    /** Failure dialog with the real error, not a fake success. */
    private void showExportError(String error) {
        EditorActivity.Sheet sh = ed.openBottomSheet(I18n.t(ed, "Export Failed", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05E0\u05DB\u05E9\u05DC", "Error al Exportar", "\u00C9chec de l'Export", "Export fehlgeschlagen"));
        TextView msgView = new TextView(ed);
        msgView.setText(error
                + "\n\n" + ed.tr("Nothing was saved. Try again, or remove the last added clip."));
        msgView.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 15);
        msgView.setTextColor(ed.text1Color());
        msgView.setLineSpacing(ed.dp(4), 1f);
        sh.body.addView(msgView);
        sh.dialog.show();
    }

    private void shareVideo(Uri uri) {
        ed.openChoiceSheet("Share video", R.drawable.ic_add,
                new String[]{"WhatsApp", "Other apps"},
                new String[]{"Send directly to WhatsApp",
                        "System share sheet"},
                which -> {
                    Intent i = new Intent(
                            Intent.ACTION_SEND);
                    i.setType("video/mp4");
                    i.putExtra(Intent.EXTRA_STREAM, uri);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    if (which == 0) {
                        i.setPackage("com.whatsapp.w4b");
                        try {
                            ed.startActivity(i);
                            return;
                        } catch (Exception e) {
                            // Fall back to regular WhatsApp
                            i.setPackage("com.whatsapp");
                        }
                    }
                    try {
                        ed.startActivity(which == 0 ? i
                                : Intent.createChooser(i,
                                        "Share video"));
                    } catch (Exception e) {
                        ed.toast("No app available to share");
                    }
                });
    }

    private void openVideo(Uri uri) {
        if (uri == null) {
            ed.toast("Video not found");
            return;
        }
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "video/mp4");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            ed.startActivity(i);
        } catch (Exception e) {
            ed.toast("No video player found");
        }
    }

    private String formatSize(long bytes) {
        if (bytes < 1024) return bytes + " B";
        double kb = bytes / 1024.0;
        if (kb < 1024) {
            return String.format("%.0f KB", kb);
        }
        return String.format("%.1f MB", kb / 1024.0);
    }
}
