package com.novacut.mobile.ui;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;

/** What Magic Edit does with what is already in a project. */
@RunWith(RobolectricTestRunner.class)
public class MagicEditTest {
    private static Project video(long srcStartMs) {
        Project p = new Project();
        Clip c = new Clip();
        c.type = "video";
        c.src = "/files/media/unknown.webm";
        c.srcStartMs = srcStartMs;
        c.durationMs = 5000;
        p.clips.add(c);
        return p;
    }

    private static AudioClip song(String src) {
        AudioClip a = new AudioClip();
        a.type = "music";
        a.src = src;
        a.durationMs = 5000;
        return a;
    }

    private static void edit(Project p) {
        MagicEdit.apply(RuntimeEnvironment.getApplication(), p, MagicEdit.STYLES.get(0), new MagicEdit.Options(), null, c -> 0);
    }

    @Test
    public void aMutedSongStaysAndATuneOfAnEarlierVersionGoes() {
        Project p = video(0);
        AudioClip own = song("/files/media/song.mp3"), old = song("/data/files/music_calm_1700000000000.wav");
        own.muted = true;
        p.audioTracks.add(own);
        p.audioTracks.add(old);
        assertNull("nothing to follow", MagicEdit.ownMusic(p));
        edit(p);
        assertTrue(p.audioTracks.contains(own));
        assertFalse(p.audioTracks.contains(old));
        assertTrue(p.audioTracks.stream().anyMatch(a -> a.magic && a.src.startsWith("builtin:music:")));
    }

    @Test
    public void aRecordingOfUnknownLengthStartsWhereItDid() {
        Project p = video(700);
        edit(p);
        for (Clip c : p.clips) assertEquals(700, c.srcStartMs);
    }
}
