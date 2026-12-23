package com.novacut.mobile;

import android.content.Context;

import com.novacut.mobile.models.Project;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * Simple JSON file persistence for projects.
 * Each project is stored as <id>.json under filesDir/projects/.
 */
public class ProjectStore {

    private final File projectsDir;

    public ProjectStore(Context ctx) {
        projectsDir = new File(ctx.getFilesDir(), "projects");
        if (!projectsDir.exists()) {
            projectsDir.mkdirs();
        }
    }

    /** Save (insert or overwrite) a project. */
    public void save(Project p) {
        if (p == null || p.id == null) return;
        File f = new File(projectsDir, p.id + ".json");
        // Write to a temporary file and rename it over the old one, so a crash or a
        // full disk in the middle of saving can never leave a half-written project.
        File tmp = new File(projectsDir, p.id + ".json.tmp");
        try {
            byte[] data = p.toJsonString()
                    .getBytes(StandardCharsets.UTF_8);
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(data);
                fos.flush();
                fos.getFD().sync();
            }
            if (!tmp.renameTo(f)) {
                tmp.delete();
            }
        } catch (Exception ignored) {
            tmp.delete();
        }
    }

    /** Load a project by id, or null if missing/corrupt. */
    public Project load(String id) {
        if (id == null) return null;
        File f = new File(projectsDir, id + ".json");
        if (!f.exists()) return null;
        FileInputStream fis = null;
        try {
            fis = new FileInputStream(f);
            byte[] buf = new byte[(int) f.length()];
            int read = 0;
            while (read < buf.length) {
                int n = fis.read(buf, read, buf.length - read);
                if (n < 0) break;
                read += n;
            }
            String json = new String(buf, 0, read,
                    StandardCharsets.UTF_8);
            return Project.fromJsonString(json);
        } catch (Exception e) {
            return null;
        } finally {
            if (fis != null) {
                try { fis.close(); } catch (Exception ignored) {}
            }
        }
    }

    /** All projects, newest first. */
    public List<Project> listAll() {
        List<Project> out = new ArrayList<>();
        File[] files = projectsDir.listFiles();
        if (files == null) return out;
        for (File f : files) {
            if (!f.getName().endsWith(".json")) continue;
            String id = f.getName().substring(0,
                    f.getName().length() - 5);
            Project p = load(id);
            if (p != null) out.add(p);
        }
        Collections.sort(out, new Comparator<Project>() {
            @Override
            public int compare(Project a, Project b) {
                return Long.compare(b.createdAt, a.createdAt);
            }
        });
        return out;
    }

    /** Delete a project and its file. */
    public void delete(String id) {
        if (id == null) return;
        File f = new File(projectsDir, id + ".json");
        try { f.delete(); } catch (Exception ignored) {}
    }

    /** Deletes imported files that no saved project mentions any more. */
    public void deleteUnusedFiles(java.util.Collection<String> paths) {
        if (paths.isEmpty()) return;
        java.util.Set<String> used = new java.util.HashSet<>();
        List<Project> projects = listAll();
        for (Project p : projects) {
            for (com.novacut.mobile.models.Clip c : p.clips) used.add(c.src);
            for (com.novacut.mobile.models.AudioClip a : p.audioTracks) used.add(a.src);
        }
        String[] saved = projectsDir.list((dir, name) -> name.endsWith(".json"));
        if (saved == null || saved.length != projects.size()) return; // one can't be read, so we can't know
        String ours = projectsDir.getParentFile().getAbsolutePath() + File.separator;
        for (String path : paths) {
            if (path != null && path.startsWith(ours) && !used.contains(path)) new File(path).delete();
        }
    }
}
