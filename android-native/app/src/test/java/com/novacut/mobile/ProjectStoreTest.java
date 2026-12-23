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
import com.novacut.mobile.models.Project;
import com.novacut.mobile.ui.ThemeHelper;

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
