package com.novacut.mobile.export;

import static org.junit.Assert.assertEquals;

import com.novacut.mobile.audio.SoundFiles;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Project;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;

@RunWith(RobolectricTestRunner.class)
public class AudioMixerTest {
    private static AudioClip sound(String type, long startMs) {
        AudioClip a = new AudioClip();
        a.type = type;
        a.src = "builtin:music:house";
        a.startMs = startMs;
        a.durationMs = 2000;
        a.duck = true;
        return a;
    }

    /** How much is left of a sound of the project at a moment. */
    private static float left(Project p, int sound, int ms) {
        AudioMixer m = new AudioMixer(p, 10_000);
        return m.duck((long) ms * SoundFiles.RATE / 1000, m.voices.get(sound));
    }

    @Test
    public void musicGivesWayToAVoiceButAVoiceNotToItself() {
        Project p = new Project();
        p.audioTracks.add(sound("music", 0));
        p.audioTracks.add(sound("voice", 1000));
        assertEquals("before anyone speaks", 1, left(p, 0, 500), 0.001);
        assertEquals("half way down", 0.625, left(p, 0, 825), 0.01);
        assertEquals("under the voice", 0.25, left(p, 0, 1500), 0.001);
        assertEquals("a voice is not its own speech", 1, left(p, 1, 1500), 0.001);
        p.audioTracks.add(sound("tts", 2500));
        assertEquals("but it gives way to another one", 0.25, left(p, 1, 2700), 0.001);
    }
}
