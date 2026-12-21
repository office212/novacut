package com.novacut.mobile.backup;

import android.content.Context;
import android.net.Uri;

import com.novacut.mobile.ProjectStore;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * Project backup bundles: a zip with project.json, a
 * files.json manifest (old src -> zip entry), and the media
 * files themselves. Save it anywhere (Google Drive via the
 * system picker = cloud backup); restore re-imports it.
 */
public class ProjectBundle {

    /** Builds the bundle zip in cacheDir and returns it. */
    public static File createBackup(Context ctx, Project p)
            throws Exception {
        File zip = new File(ctx.getCacheDir(),
                "novacut_backup_" + System.currentTimeMillis()
                        + ".zip");
        Map<String, String> entryOf = new HashMap<>();
        int[] counter = {0};

        ZipOutputStream zos =
                new ZipOutputStream(new FileOutputStream(zip));
        try {
            // media files first (dedupe by src)
            for (Clip c : p.clips) {
                addFile(zos, c.src, entryOf, counter);
            }
            for (AudioClip a : p.audioTracks) {
                addFile(zos, a.src, entryOf, counter);
            }
            // manifest
            zos.putNextEntry(new ZipEntry("files.json"));
            JSONObject man = new JSONObject();
            for (Map.Entry<String, String> e : entryOf
                    .entrySet()) {
                man.put(e.getKey(), e.getValue());
            }
            zos.write(man.toString().getBytes("UTF-8"));
            zos.closeEntry();
            // project
            zos.putNextEntry(new ZipEntry("project.json"));
            zos.write(p.toJsonString().getBytes("UTF-8"));
            zos.closeEntry();
            zos.finish();
        } finally {
            try {
                zos.close();
            } catch (Exception ignored) {
            }
        }
        return zip;
    }

    private static void addFile(ZipOutputStream zos,
                                String src,
                                Map<String, String> entryOf,
                                int[] counter)
            throws Exception {
        if (src == null || src.isEmpty()) return;
        if (src.startsWith("#")) return; // color clip
        if (entryOf.containsKey(src)) return;
        File f = new File(src);
        if (!f.exists() || !f.isFile()) return;
        String entry = "media/" + (counter[0]++)
                + "_" + f.getName();
        entryOf.put(src, entry);
        zos.putNextEntry(new ZipEntry(entry));
        FileInputStream fis = new FileInputStream(f);
        try {
            byte[] buf = new byte[65536];
            int n;
            while ((n = fis.read(buf)) > 0) {
                zos.write(buf, 0, n);
            }
        } finally {
            try {
                fis.close();
            } catch (Exception ignored) {
            }
        }
        zos.closeEntry();
    }

    /**
     * Restores a bundle: extracts media into private storage,
     * rewrites src paths, saves as a new project, returns it.
     */
    public static Project restoreBackup(Context ctx, Uri uri,
                                        ProjectStore store)
            throws Exception {
        File tmp = new File(ctx.getCacheDir(),
                "restore_" + System.currentTimeMillis());
        tmp.mkdirs();
        String projectJson = null;
        Map<String, String> manifest = new HashMap<>();

        InputStream in =
                ctx.getContentResolver().openInputStream(uri);
        if (in == null) throw new Exception("cannot open");
        ZipInputStream zis = new ZipInputStream(in);
        try {
            ZipEntry e;
            while ((e = zis.getNextEntry()) != null) {
                String name = e.getName();
                if (name.equals("project.json")) {
                    projectJson = readAll(zis);
                } else if (name.equals("files.json")) {
                    String m = readAll(zis);
                    JSONObject mo = new JSONObject(m);
                    Iterator<String> it = mo.keys();
                    while (it.hasNext()) {
                        String k = it.next();
                        manifest.put(k, mo.optString(k));
                    }
                } else if (name.startsWith("media/")) {
                    File out = new File(tmp,
                            new File(name).getName());
                    FileOutputStream fos =
                            new FileOutputStream(out);
                    try {
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = zis.read(buf)) > 0) {
                            fos.write(buf, 0, n);
                        }
                    } finally {
                        try {
                            fos.close();
                        } catch (Exception ignored) {
                        }
                    }
                }
                zis.closeEntry();
            }
        } finally {
            try {
                zis.close();
            } catch (Exception ignored) {
            }
        }
        if (projectJson == null) {
            throw new Exception("not a NovaCut backup");
        }
        Project p =
                Project.fromJson(new JSONObject(projectJson));
        p.id = UUID.randomUUID().toString();
        p.name = p.name + " (restored)";

        // Move media into private storage and rewrite paths.
        File destDir = new File(ctx.getFilesDir(),
                "restored_" + System.currentTimeMillis());
        destDir.mkdirs();
        Map<String, String> newPathOf = new HashMap<>();
        for (Map.Entry<String, String> me : manifest
                .entrySet()) {
            String entryName =
                    new File(me.getValue()).getName();
            File srcFile = new File(tmp, entryName);
            if (!srcFile.exists()) continue;
            File dst = new File(destDir,
                    entryName);
            copyFile(srcFile, dst);
            newPathOf.put(me.getKey(),
                    dst.getAbsolutePath());
        }
        for (Clip c : p.clips) {
            String np = newPathOf.get(c.src);
            if (np != null) c.src = np;
        }
        for (AudioClip a : p.audioTracks) {
            String np = newPathOf.get(a.src);
            if (np != null) a.src = np;
        }
        // Clean temp extraction dir.
        deleteDir(tmp);

        store.save(p);
        return p;
    }

    private static String readAll(InputStream in)
            throws Exception {
        ByteArrayOutputStream bos =
                new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) {
            bos.write(buf, 0, n);
        }
        return new String(bos.toByteArray(), "UTF-8");
    }

    private static void copyFile(File src, File dst)
            throws Exception {
        FileInputStream fis = new FileInputStream(src);
        FileOutputStream fos = new FileOutputStream(dst);
        try {
            byte[] buf = new byte[65536];
            int n;
            while ((n = fis.read(buf)) > 0) {
                fos.write(buf, 0, n);
            }
        } finally {
            try {
                fis.close();
            } catch (Exception ignored) {
            }
            try {
                fos.close();
            } catch (Exception ignored) {
            }
        }
    }

    private static void deleteDir(File d) {
        if (d == null || !d.exists()) return;
        File[] kids = d.listFiles();
        if (kids != null) {
            for (File k : kids) deleteDir(k);
        }
        try {
            d.delete();
        } catch (Exception ignored) {
        }
    }
}
