package com.novacut.mobile;

import android.content.Context;

import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Simple JSON file persistence for projects.
 * Each project is stored as <id>.json under filesDir/projects/.
 */
public class ProjectStore {

    private static final String RESTORED = "restored_";

    private final File filesDir;
    private final File projectsDir;

    public ProjectStore(Context ctx) {
        filesDir = ctx.getFilesDir();
        projectsDir = new File(filesDir, "projects");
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

    /** Deletes projects, and the imported files that only they used. */
    public void delete(Collection<String> ids) {
        Set<String> files = new HashSet<>();
        for (String id : ids) {
            if (id == null) continue;
            Project p = load(id);
            if (p != null) files.addAll(filesOf(p));
            try { new File(projectsDir, id + ".json").delete(); } catch (Exception ignored) {}
        }
        deleteUnusedFiles(files);
    }

    public void delete(String id) {
        delete(Collections.singleton(id));
    }

    private static Set<String> filesOf(Project p) {
        Set<String> out = new HashSet<>();
        for (Clip c : p.clips) if (c.src != null) out.add(c.src);
        for (AudioClip a : p.audioTracks) if (a.src != null) out.add(a.src);
        return out;
    }

    /** Folder and name: the start of the path can change, e.g. when the app moves to another phone. */
    private static String nameOf(String path) {
        File f = new File(path);
        return (f.getParentFile() == null ? "" : f.getParentFile().getName()) + "/" + f.getName();
    }

    /** Deletes imported files that no saved project mentions any more. */
    public void deleteUnusedFiles(Collection<String> paths) {
        if (paths.isEmpty()) return;
        Set<String> used = new HashSet<>();
        List<Project> projects = listAll();
        for (Project p : projects) for (String path : filesOf(p)) used.add(nameOf(path));
        String[] saved = projectsDir.list((dir, name) -> name.endsWith(".json"));
        if (saved == null || saved.length != projects.size()) return; // one can't be read, so we can't know
        String ours = filesDir.getAbsolutePath() + File.separator;
        String logos = ours + "branding" + File.separator; // the brand kit keeps its logo without any project
        for (String path : paths) {
            if (path == null || !path.startsWith(ours) || path.startsWith(logos) || used.contains(nameOf(path))) continue;
            File f = new File(path);
            // A restored backup has a folder of its own; it goes with its last file.
            if (f.delete() && f.getParentFile().getName().startsWith(RESTORED)) f.getParentFile().delete();
        }
    }

    /**
     * Deletes media left behind by projects that are gone, and by clips removed in earlier sessions.
     * Call it once when the app starts: later, an open editor may still bring a removed clip back.
     *
     * @param before only files older than this (ms since 1970), so an import in progress is safe
     */
    public void deleteForgottenFiles(long before) {
        List<File> found = new ArrayList<>();
        File[] top = filesDir.listFiles();
        if (top == null) return;
        for (File f : top) {
            String name = f.getName();
            if (f.isDirectory() && (name.equals("media") || name.startsWith(RESTORED))) {
                File[] inside = f.listFiles();
                if (inside != null) Collections.addAll(found, inside);
            } else if (f.isFile() && name.matches("(music|sfx|tts|voiceover)_.*")) {
                found.add(f);
            }
        }
        List<String> old = new ArrayList<>();
        for (File f : found) if (f.isFile() && f.lastModified() < before) old.add(f.getAbsolutePath());
        deleteUnusedFiles(old);
    }
}
