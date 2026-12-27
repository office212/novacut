package com.novacut.mobile.audio;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTimestamp;
import android.media.AudioTrack;
import android.util.Log;

import com.novacut.mobile.export.AudioMixer;
import com.novacut.mobile.models.Project;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.LongSupplier;

/**
 * Plays the project's sound during preview playback.
 *
 * It is mixed while it plays, by the same mixer the export uses, so what is heard matches the
 * exported video, and an edit is heard right away instead of after the soundtrack is made again.
 */
public class PreviewAudio {

    private static final String TAG = "NovaCutAudio";
    private static final int SR = SoundFiles.RATE;
    private static final int CHUNK = 2048;
    /** Sound this far ahead of the playhead is decoded before it is needed. */
    private static final int AHEAD = 6 * SR;

    private final ExecutorService ahead = Executors.newSingleThreadExecutor(r -> new Thread(r, "preview-audio-ahead"));
    private volatile Project project;
    private volatile boolean released;
    private Playback playing;
    /** The loudest sample of each channel in the sound that is played now, 0 to 1. */
    private volatile float left, right;

    /** Deep copy so UI edits can't change it while it is being read. */
    private static Project snapshotOf(Project p) {
        try {
            return Project.fromJson(new JSONObject(p.toJsonString()));
        } catch (Exception e) {
            return p;
        }
    }

    /** Takes the project as it is now; heard within a moment, also while playing. */
    public void setProject(Project p) {
        project = snapshotOf(p);
    }

    /** Decodes the sound around a moment, so playback from there starts at once. */
    public void prepare(long atMs) {
        Project p = project;
        if (p == null || released) return;
        ahead.execute(() -> {
            if (project == p && !released) new AudioMixer(p, p.videoDurationMs()).prepare(atMs * SR / 1000, SR);
        });
    }

    /** Starts playback at the moment {@code clock} (in ms) shows, and stays with it. */
    public synchronized void play(LongSupplier clock) {
        pause();
        Project p = project;
        if (released || p == null || !AudioMixer.hasAudibleAudio(p)) return;
        playing = new Playback(clock);
        playing.start();
    }

    /** Whether sound is being played, or about to be. */
    public synchronized boolean isPlaying() {
        return playing != null;
    }

    /** The moment (in ms) that is heard right now, or -1 when that isn't known. */
    public synchronized long heardMs() {
        return playing == null ? -1 : playing.heardMs();
    }

    /** How loud it is right now, left (0) or right (1): 0 to 1. */
    public float level(int channel) {
        return channel == 0 ? left : right;
    }

    public synchronized void pause() {
        if (playing != null) playing.finish();
        playing = null;
        left = right = 0;
    }

    public synchronized void release() {
        released = true;
        pause();
        ahead.execute(SoundFiles::closeDecoders);
        ahead.shutdown();
    }

    /** One stretch of playback. It owns its track, so stopping never waits for it. */
    private final class Playback extends Thread {
        private final LongSupplier clock;
        private final AudioTimestamp stamp = new AudioTimestamp();
        private volatile boolean stop;
        /** Guarded by this. */
        private AudioTrack track;
        private long firstFrame;

        Playback(LongSupplier clock) {
            super("preview-audio-out");
            this.clock = clock;
        }

        @Override
        public void run() {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);
            AudioTrack out = null;
            try {
                float[] mix = new float[CHUNK * 2];
                short[] pcm = new short[CHUNK * 2];
                Project of = project;
                AudioMixer mixer = new AudioMixer(of, of.videoDurationMs());
                // The first sound may still have to be decoded; the picture is already moving then.
                mixer.prepare(clock.getAsLong() * SR / 1000, SR);
                int buffer = Math.max(AudioTrack.getMinBufferSize(SR, AudioFormat.CHANNEL_OUT_STEREO,
                        AudioFormat.ENCODING_PCM_16BIT), CHUNK * 4 * 3);
                out = new AudioTrack.Builder()
                        .setAudioAttributes(new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_MEDIA)
                                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                        .setAudioFormat(new AudioFormat.Builder().setSampleRate(SR)
                                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                                .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO).build())
                        .setBufferSizeInBytes(buffer)
                        .setTransferMode(AudioTrack.MODE_STREAM).build();
                long at = Math.max(0, clock.getAsLong()) * SR / 1000;
                long preparedTo = 0;
                synchronized (this) {
                    if (stop) return;
                    firstFrame = at;
                    track = out;
                    out.play();
                }
                while (!stop) {
                    if (project != of) {
                        of = project;
                        mixer = new AudioMixer(of, of.videoDurationMs());
                        preparedTo = 0;
                    }
                    long late = Math.max(0, clock.getAsLong()) * SR / 1000 - at;
                    if (late > SR / 5) {
                        // The phone was too busy and the sound ran out. The picture went on: catch up with it.
                        at += late;
                        synchronized (this) {
                            firstFrame += late;
                        }
                    }
                    if (at >= mixer.totalFrames()) break;
                    if (at >= preparedTo) {
                        AudioMixer next = new AudioMixer(of, of.videoDurationMs());
                        long from = at + SR;
                        if (!released) ahead.execute(() -> {
                            for (int i = 0; i < AHEAD && !stop; i += SR) next.prepare(from + i, SR);
                        });
                        preparedTo = at + AHEAD / 2;
                    }
                    mixer.read(at, CHUNK, mix);
                    float[] peak = new float[2];
                    for (int i = 0; i < pcm.length; i++) {
                        pcm[i] = (short) (mix[i] * 32767);
                        peak[i & 1] = Math.max(peak[i & 1], Math.abs(mix[i]));
                    }
                    if (!stop) {
                        left = peak[0];
                        right = peak[1];
                    }
                    if (stop || out.write(pcm, 0, pcm.length) <= 0) break;
                    at += CHUNK;
                }
                // Let the last moment be heard.
                if (!stop) out.stop();
                while (!stop && out.getPlayState() != AudioTrack.PLAYSTATE_STOPPED) sleep(20);
                for (int i = 0; i < 25 && !stop; i++) sleep(20);
            } catch (Exception e) {
                if (!stop) Log.w(TAG, "preview sound stopped", e);
            } finally {
                synchronized (this) {
                    track = null;
                    if (out != null) out.release();
                }
            }
        }

        synchronized long heardMs() {
            try {
                if (track == null || track.getPlayState() != AudioTrack.PLAYSTATE_PLAYING
                        || !track.getTimestamp(stamp) || stamp.framePosition <= 0) return -1;
            } catch (Exception e) {
                return -1;
            }
            return (firstFrame + stamp.framePosition) * 1000 / SR + (System.nanoTime() - stamp.nanoTime) / 1_000_000;
        }

        void finish() {
            stop = true;
            synchronized (this) {
                if (track == null) return;
                try {
                    // Silent at once; it also wakes the thread up from write().
                    track.pause();
                    track.flush();
                } catch (IllegalStateException ignored) {
                }
            }
        }
    }
}
