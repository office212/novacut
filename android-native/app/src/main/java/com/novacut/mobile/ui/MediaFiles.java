package com.novacut.mobile.ui;

import android.media.MediaMetadataRetriever;
import android.net.Uri;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;

/** Copies picked files into the app and reads what the editor needs to know about them. */
final class MediaFiles {
    private final EditorActivity ed;

    MediaFiles(EditorActivity activity) {
        ed = activity;
    }

    /** Decodes a bitmap from a file path (downsampled). */
    android.graphics.Bitmap decodeBitmap(
            String path) {
        try {
            android.graphics.BitmapFactory.Options o =
                    new android.graphics.BitmapFactory
                            .Options();
            o.inJustDecodeBounds = true;
            android.graphics.BitmapFactory.decodeFile(
                    path, o);
            int scale = 1;
            while (o.outWidth / scale > 1080
                    || o.outHeight / scale > 1080) {
                scale *= 2;
            }
            o.inJustDecodeBounds = false;
            o.inSampleSize = scale;
            return android.graphics.BitmapFactory
                    .decodeFile(path, o);
        } catch (Exception e) {
            return null;
        }
    }

    /** Copies a picked image into app storage. */
    String copyPickedImage(android.net.Uri uri) {
        if (uri == null) return null;
        try {
            java.io.File dir = new java.io.File(
                    ed.getFilesDir(), "media");
            dir.mkdirs();
            java.io.File dst = new java.io.File(dir,
                    "ba_" + System.currentTimeMillis()
                            + ".jpg");
            java.io.InputStream in = ed.getContentResolver()
                    .openInputStream(uri);
            java.io.OutputStream out =
                    new java.io.FileOutputStream(dst);
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            in.close();
            out.close();
            return dst.getAbsolutePath();
        } catch (Exception e) {
            return null;
        }
    }

    /** Original filename of a picked document. */
    String displayNameOf(android.net.Uri uri) {
        try (android.database.Cursor cur = ed.getContentResolver()
                .query(uri,
                        new String[]{
                                android.provider.OpenableColumns
                                        .DISPLAY_NAME},
                        null, null, null)) {
            if (cur != null && cur.moveToFirst()) {
                String n = cur.getString(0);
                if (n != null && !n.isEmpty()) return n;
            }
        } catch (Exception ignored) {
        }
        return "Media";
    }

    /**
     * Copy a content URI into filesDir/media/<uuid>.<ext>.
     * Returns the destination file, or null on failure.
     */
    File copyToPrivateStorage(Uri uri, boolean isVideo) {
        File mediaDir = new File(ed.getFilesDir(), "media");
        if (!mediaDir.exists()) mediaDir.mkdirs();

        String ext = guessExtension(uri, isVideo);
        File dest = new File(mediaDir,
                UUID.randomUUID().toString() + ext);

        InputStream in = null;
        OutputStream out = null;
        try {
            in = ed.getContentResolver().openInputStream(uri);
            if (in == null) return null;
            out = new FileOutputStream(dest);
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            out.flush();
            return dest;
        } catch (Exception e) {
            try { dest.delete(); } catch (Exception ignored) {}
            return null;
        } finally {
            try { if (in != null) in.close(); }
            catch (Exception ignored) {}
            try { if (out != null) out.close(); }
            catch (Exception ignored) {}
        }
    }

    private String guessExtension(Uri uri, boolean isVideo) {
        String mime = ed.getContentResolver().getType(uri);
        if (mime != null) {
            if (mime.equals("image/jpeg")) return ".jpg";
            if (mime.equals("image/png")) return ".png";
            if (mime.equals("image/webp")) return ".webp";
            if (mime.equals("image/gif")) return ".gif";
            if (mime.equals("video/mp4")) return ".mp4";
            if (mime.equals("video/3gpp")) return ".3gp";
            if (mime.equals("video/webm")) return ".webm";
            if (mime.equals("audio/mpeg")) return ".mp3";
            if (mime.equals("audio/mp4")) return ".m4a";
            if (mime.equals("audio/x-wav")
                    || mime.equals("audio/wav")) return ".wav";
            if (mime.equals("audio/ogg")) return ".ogg";
            if (mime.equals("audio/aac")) return ".aac";
            if (mime.startsWith("audio/")) return ".m4a";
        }
        // Fallback: try the URI's last segment.
        String last = uri.getLastPathSegment();
        if (last != null) {
            int dot = last.lastIndexOf('.');
            if (dot >= 0 && dot < last.length() - 1) {
                String e = last.substring(dot).toLowerCase();
                if (e.length() <= 5) return e;
            }
        }
        return isVideo ? ".mp4" : ".jpg";
    }

    long probeVideoDuration(String path) {
        MediaMetadataRetriever mmr = null;
        try {
            mmr = new MediaMetadataRetriever();
            mmr.setDataSource(path);
            String d = mmr.extractMetadata(
                    MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (d != null) return Long.parseLong(d);
        } catch (Exception ignored) {
        } finally {
            if (mmr != null) {
                try { mmr.release(); } catch (Exception ignored) {}
            }
        }
        return 0;
    }
}
