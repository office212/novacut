package com.novacut.mobile.backup;

import android.content.Context;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.util.Base64;

import com.novacut.mobile.ProjectStore;
import com.novacut.mobile.audio.BuiltIn;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * A whole project in one file, the same as app/js/export.js writes: a project without files is JSON; with
 * files, the same JSON comes after a short header and the files follow it. Either app reads what the other
 * one wrote. The zip files of earlier versions of this app can be read as well.
 */
public final class ProjectBundle {
    private static final String MAGIC = "NOVACUT1";
    private static final int SIZE_DIGITS = 12, MAX_HEAD = 64 * 1024 * 1024;
    private static final String[][] TYPES = {{".jpg", "image/jpeg"}, {".png", "image/png"}, {".webp", "image/webp"}, {".gif", "image/gif"},
            {".mp4", "video/mp4"}, {".3gp", "video/3gpp"}, {".webm", "video/webm"}, {".mov", "video/quicktime"}, {".mp3", "audio/mpeg"},
            {".m4a", "audio/mp4"}, {".wav", "audio/wav"}, {".ogg", "audio/ogg"}, {".aac", "audio/aac"}, {".webm", "audio/webm"}};

    private ProjectBundle() {
    }

    /** Writes the backup into the cache folder. Its name ends in ".novacut" or ".novacut.json". */
    public static File createBackup(Context ctx, Project p) throws Exception {
        Map<String, String> keys = new LinkedHashMap<>();
        for (Clip c : p.clips) if (c != null) addFile(c.src, keys);
        for (AudioClip a : p.audioTracks) if (a != null) addFile(a.src, keys);
        JSONObject project = WebProject.write(p, keys, ProjectBundle::lengthOf);
        File out = new File(ctx.getCacheDir(), "novacut_backup_" + System.currentTimeMillis() + (keys.isEmpty() ? ".novacut.json" : ".novacut"));
        try (OutputStream to = new BufferedOutputStream(new FileOutputStream(out), 65536)) {
            if (keys.isEmpty()) {
                to.write(project.toString(2).getBytes(StandardCharsets.UTF_8));
                return out;
            }
            JSONArray media = new JSONArray();
            for (Map.Entry<String, String> e : keys.entrySet()) {
                media.put(new JSONObject().put("key", e.getValue()).put("type", typeOf(e.getKey())).put("size", new File(e.getKey()).length()));
            }
            byte[] head = new JSONObject().put("project", project).put("media", media).toString().getBytes(StandardCharsets.UTF_8);
            to.write((MAGIC + String.format(java.util.Locale.ROOT, "%0" + SIZE_DIGITS + "d", head.length)).getBytes(StandardCharsets.US_ASCII));
            to.write(head);
            for (String path : keys.keySet()) {
                try (InputStream from = new FileInputStream(path)) {
                    copy(from, to, Long.MAX_VALUE);
                }
            }
        } catch (Exception e) {
            out.delete();
            throw e;
        }
        return out;
    }

    private static void addFile(String src, Map<String, String> keys) {
        if (src == null || src.startsWith("#") || src.startsWith("scene:") || BuiltIn.is(src) || keys.containsKey(src)) return;
        if (new File(src).isFile()) keys.put(src, "m" + UUID.randomUUID().toString().replace("-", ""));
    }

    private static long lengthOf(String path) {
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(path);
            String ms = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            return ms == null ? 0 : Long.parseLong(ms);
        } catch (Exception e) {
            return 0;
        } finally {
            try {
                r.release();
            } catch (Exception ignored) {
                // It is gone either way.
            }
        }
    }

    private static String typeOf(String path) {
        for (String[] t : TYPES) if (path.toLowerCase(java.util.Locale.ROOT).endsWith(t[0])) return t[1];
        return "application/octet-stream";
    }

    private static String extensionOf(String type) {
        String plain = type.split(";")[0].trim();
        for (String[] t : TYPES) if (t[1].equals(plain)) return t[0];
        return plain.startsWith("video/") ? ".mp4" : plain.startsWith("audio/") ? ".m4a" : ".jpg";
    }

    /** Adds the project of a backup as a new one, and copies its files into the app. */
    public static Project restoreBackup(Context ctx, Uri uri, ProjectStore store) throws Exception {
        File folder = new File(ctx.getFilesDir(), "restored_" + System.currentTimeMillis());
        folder.mkdirs();
        try (InputStream raw = ctx.getContentResolver().openInputStream(uri)) {
            if (raw == null) throw new IOException("can't open");
            BufferedInputStream in = new BufferedInputStream(raw, 65536);
            in.mark(16);
            byte[] first = new byte[MAGIC.length()];
            new DataInputStream(in).readFully(first);
            in.reset();
            Project p = first[0] == 'P' && first[1] == 'K' ? readZip(in, folder) : readWeb(in, folder, MAGIC.equals(new String(first, StandardCharsets.US_ASCII)));
            p.id = UUID.randomUUID().toString();
            p.createdAt = System.currentTimeMillis();
            String[] files = folder.list();
            if (files == null || files.length == 0) folder.delete();
            store.save(p);
            return p;
        } catch (Exception | OutOfMemoryError e) {
            File[] files = folder.listFiles();
            for (int i = 0; files != null && i < files.length; i++) files[i].delete();
            folder.delete();
            throw e instanceof Exception ? (Exception) e : new IOException(e);
        }
    }

    private static Project readWeb(InputStream in, File folder, boolean withFiles) throws Exception {
        Map<String, String> paths = new HashMap<>();
        JSONObject project;
        if (withFiles) {
            DataInputStream data = new DataInputStream(in);
            byte[] start = new byte[MAGIC.length() + SIZE_DIGITS];
            data.readFully(start);
            long size = Long.parseLong(new String(start, MAGIC.length(), SIZE_DIGITS, StandardCharsets.US_ASCII));
            if (size <= 0 || size > MAX_HEAD) throw new IOException("damaged backup");
            byte[] head = new byte[(int) size];
            data.readFully(head);
            JSONObject o = new JSONObject(new String(head, StandardCharsets.UTF_8));
            project = o.getJSONObject("project");
            JSONArray media = o.getJSONArray("media");
            for (int i = 0; i < media.length(); i++) {
                JSONObject m = media.getJSONObject(i);
                File to = new File(folder, i + extensionOf(m.optString("type")));
                try (OutputStream out = new FileOutputStream(to)) {
                    if (copy(in, out, m.getLong("size")) != m.getLong("size")) throw new IOException("damaged backup");
                }
                paths.put(m.getString("key"), to.getAbsolutePath());
            }
        } else {
            project = new JSONObject(new String(readAll(in), StandardCharsets.UTF_8));
        }
        // A browser that can't store files keeps small copies of photos in the project itself.
        JSONArray clips = project.optJSONArray("clips");
        for (int i = 0; clips != null && i < clips.length(); i++) {
            JSONObject c = clips.optJSONObject(i);
            String inline = c == null ? "" : c.optString("imgData");
            if (!inline.startsWith("data:image/") || paths.containsKey(c.optString("imgKey"))) continue;
            File to = new File(folder, "photo" + i + extensionOf(inline.substring(5, inline.indexOf(';'))));
            try (OutputStream out = new FileOutputStream(to)) {
                out.write(Base64.decode(inline.substring(inline.indexOf(',') + 1), Base64.DEFAULT));
            }
            c.remove("imgData");
            c.put("imgKey", "inline" + i);
            paths.put("inline" + i, to.getAbsolutePath());
        }
        return WebProject.read(project, paths);
    }

    /** A backup of an earlier version of this app: project.json, files.json and the files. */
    private static Project readZip(InputStream in, File folder) throws Exception {
        String project = null;
        Map<String, String> pathOf = new HashMap<>(), nameOf = new HashMap<>();
        List<String> found = new ArrayList<>();
        ZipInputStream zip = new ZipInputStream(in);
        for (ZipEntry e; (e = zip.getNextEntry()) != null; ) {
            String name = e.getName();
            if (name.equals("project.json")) {
                project = new String(readAll(zip), StandardCharsets.UTF_8);
            } else if (name.equals("files.json")) {
                JSONObject o = new JSONObject(new String(readAll(zip), StandardCharsets.UTF_8));
                for (java.util.Iterator<String> all = o.keys(); all.hasNext(); ) {
                    String path = all.next();
                    nameOf.put(path, new File(o.optString(path)).getName());
                }
            } else if (name.startsWith("media/") && !e.isDirectory()) {
                String plain = new File(name).getName(); // only the name: an entry can't leave the folder
                try (OutputStream out = new FileOutputStream(new File(folder, plain))) {
                    copy(zip, out, Long.MAX_VALUE);
                }
                found.add(plain);
            }
        }
        if (project == null) throw new IOException("not a backup");
        for (Map.Entry<String, String> e : nameOf.entrySet()) {
            if (found.contains(e.getValue())) pathOf.put(e.getKey(), new File(folder, e.getValue()).getAbsolutePath());
        }
        JSONObject o = new JSONObject(project);
        for (String list : new String[]{"clips", "audioTracks"}) {
            JSONArray items = o.optJSONArray(list);
            for (int i = 0; items != null && i < items.length(); i++) {
                JSONObject item = items.optJSONObject(i);
                String src = item == null ? "" : item.optString("src");
                if (pathOf.containsKey(src)) item.put("src", pathOf.get(src));
                else if (src.contains("/")) item.put("src", WebProject.MISSING); // never a path that the file itself names
            }
        }
        return Project.fromJson(o);
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        copy(in, out, Long.MAX_VALUE);
        return out.toByteArray();
    }

    /** Copies up to {@code most} bytes and returns how many there were. */
    private static long copy(InputStream in, OutputStream out, long most) throws IOException {
        byte[] some = new byte[65536];
        long done = 0;
        for (int n; done < most && (n = in.read(some, 0, (int) Math.min(some.length, most - done))) > 0; done += n) out.write(some, 0, n);
        return done;
    }
}
