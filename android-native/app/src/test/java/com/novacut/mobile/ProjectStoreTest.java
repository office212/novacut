package com.novacut.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.content.Context;
import android.graphics.Insets;
import android.view.View;
import android.view.WindowInsets;

import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.ui.ThemeHelper;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.io.File;
import java.util.Arrays;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36)
public class ProjectStoreTest {

    /** The app cleans up in the background when it starts; these tests make files that look old. */
    @Before
    public void waitForTheCleanupAtStart() throws Exception {
        for (Thread t : Thread.getAllStackTraces().keySet()) if (t.getName().equals("cleanup")) t.join();
    }

    @Test
    public void removedSoundIsDeletedOnlyWhenNoProjectUsesIt() throws Exception {
        Context ctx = RuntimeEnvironment.getApplication();
        File used = new File(ctx.getFilesDir(), "used.wav"), unused = new File(ctx.getFilesDir(), "unused.wav");
        File outside = new File(ctx.getCacheDir(), "outside.wav");
        for (File f : Arrays.asList(used, unused, outside)) assertTrue(f.createNewFile());
        Project copy = new Project();
        AudioClip a = new AudioClip();
        a.src = used.getAbsolutePath();
        copy.audioTracks.add(a);
        ProjectStore store = new ProjectStore(ctx);
        store.save(copy);

        store.deleteUnusedFiles(Arrays.asList(used.getAbsolutePath(), unused.getAbsolutePath(), outside.getAbsolutePath()));
        assertTrue(used.exists());
        assertFalse(unused.exists());
        assertTrue(outside.exists());
    }

    @Test
    public void nothingIsDeletedWhenAProjectCannotBeRead() throws Exception {
        Context ctx = RuntimeEnvironment.getApplication();
        File sound = new File(ctx.getFilesDir(), "sound.wav");
        assertTrue(sound.createNewFile());
        ProjectStore store = new ProjectStore(ctx);
        java.nio.file.Files.write(new File(ctx.getFilesDir(), "projects/broken.json").toPath(), "{oops".getBytes());
        store.deleteUnusedFiles(Arrays.asList(sound.getAbsolutePath()));
        assertTrue(sound.exists());
    }

    @Test
    public void theLastOfManySavesIsTheOneThatStays() {
        Context ctx = RuntimeEnvironment.getApplication();
        ProjectStore store = new ProjectStore(ctx);
        Project p = new Project();
        for (int i = 0; i <= 200; i++) {
            p.name = "n" + i;
            store.save(p);
            p.name = "changed after saving";
        }
        assertEquals("n200", new ProjectStore(ctx).load(p.id).name);
        store.delete(p.id);
        assertEquals(null, store.load(p.id));
    }

    @Test
    public void aFailedSaveIsReported() throws Exception {
        Context ctx = RuntimeEnvironment.getApplication();
        java.util.concurrent.atomic.AtomicInteger told = new java.util.concurrent.atomic.AtomicInteger();
        ProjectStore.setOnSaveFailed(told::incrementAndGet);
        ProjectStore store = new ProjectStore(ctx);
        Project p = new Project();
        File inTheWay = new File(ctx.getFilesDir(), "projects/" + p.id + ".json.tmp");
        assertTrue(inTheWay.mkdir());
        assertTrue(new File(inTheWay, "x").createNewFile());
        store.save(p);
        ProjectStore.flush();
        assertEquals(1, told.get());
    }

    private static File file(Context ctx, String path) throws Exception {
        File f = new File(ctx.getFilesDir(), path);
        f.getParentFile().mkdirs();
        assertTrue(f.createNewFile());
        return f;
    }

    private static Project projectWith(File... files) {
        Project p = new Project();
        for (File f : files) {
            Clip c = new Clip();
            c.src = f.getAbsolutePath();
            p.clips.add(c);
        }
        return p;
    }

    @Test
    public void deletingAProjectDeletesOnlyItsOwnFiles() throws Exception {
        Context ctx = RuntimeEnvironment.getApplication();
        File own = file(ctx, "media/own.mp4"), shared = file(ctx, "media/shared.mp4");
        File restored = file(ctx, "restored_1/clip.mp4"), logo = file(ctx, "branding/logo.png");
        Project gone = projectWith(own, shared, restored, logo), kept = projectWith(shared);
        ProjectStore store = new ProjectStore(ctx);
        store.save(gone);
        store.save(kept);

        store.delete(gone.id);
        assertFalse(own.exists());
        assertFalse(restored.getParentFile().exists());
        assertTrue(shared.exists());
        assertTrue("the brand kit still needs its logo", logo.exists());
        assertEquals(1, store.listAll().size());

        // A project from somewhere else can name any file: only imported ones are ever deleted.
        File settings = file(ctx, "../shared_prefs/branding.xml");
        store.deleteUnusedFiles(java.util.Arrays.asList(new File(ctx.getFilesDir(), "../shared_prefs/branding.xml").getPath(),
                new File(ctx.getFilesDir(), "./branding/logo.png").getPath(), new File(ctx.getFilesDir(), "media/../projects/" + kept.id + ".json").getPath()));
        assertTrue(settings.exists());
        assertTrue(logo.exists());
        assertEquals(1, store.listAll().size());
    }

    @Test
    public void filesLeftByOldProjectsAreCleanedUp() throws Exception {
        Context ctx = RuntimeEnvironment.getApplication();
        File used = file(ctx, "media/used.mp4"), left = file(ctx, "media/left.mp4"), music = file(ctx, "music_calm_1.wav");
        File fresh = file(ctx, "media/fresh.mp4"), unknown = file(ctx, "something.dat");
        for (File f : Arrays.asList(used, left, music, unknown)) assertTrue(f.setLastModified(1_000_000L));
        ProjectStore store = new ProjectStore(ctx);
        store.save(projectWith(used));

        store.deleteForgottenFiles(2_000_000L);
        assertFalse(left.exists());
        assertFalse(music.exists());
        assertTrue(used.exists());
        assertTrue("may be an import that is still running", fresh.exists());
        assertTrue("not ours to judge", unknown.exists());
    }

    /** From Android 15 apps are drawn behind the system bars: the content has to move out of their way. */
    @Test
    public void contentStaysClearOfTheSystemBarsAndKeyboard() {
        Activity act = Robolectric.buildActivity(Activity.class).setup().get();
        ThemeHelper.applySystemBars(act);
        View content = act.findViewById(android.R.id.content);
        content.dispatchApplyWindowInsets(new WindowInsets.Builder()
                .setInsets(WindowInsets.Type.statusBars(), Insets.of(0, 60, 0, 0))
                .setInsets(WindowInsets.Type.navigationBars(), Insets.of(0, 0, 0, 40)).build());
        assertEquals(60, content.getPaddingTop());
        assertEquals(40, content.getPaddingBottom());
        content.dispatchApplyWindowInsets(new WindowInsets.Builder()
                .setInsets(WindowInsets.Type.statusBars(), Insets.of(0, 60, 0, 0))
                .setInsets(WindowInsets.Type.ime(), Insets.of(0, 0, 0, 500)).build());
        assertEquals(500, content.getPaddingBottom());
    }
}
