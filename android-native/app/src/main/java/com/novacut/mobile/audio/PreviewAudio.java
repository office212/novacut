package com.novacut.mobile.audio;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;

import com.novacut.mobile.export.AudioMixer;
import com.novacut.mobile.models.Project;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * Plays the project's mixed audio during preview playback.
 *
 * The mix is rendered once in the background with the same
 * AudioMixer used for export (so preview matches the export,
 * including auto-ducking), written to a temp PCM file, then
 * streamed through an AudioTrack from any offset.
 */
public class PreviewAudio {

    private static final int SR = 44100;

    private final Context appCtx;
    private final File pcmFile;
    private volatile boolean ready;
    private volatile boolean released;

    private AudioTrack track;
    private Thread writer;
    private volatile boolean stopWriter;
    private volatile boolean preparing;

    public PreviewAudio(Context ctx) {
        appCtx = ctx.getApplicationContext();
        pcmFile = new File(appCtx.getCacheDir(),
                "preview_mix.pcm");
    }

    public boolean isPreparing() {
        return preparing;
    }

    /**
     * Renders the mix in the background. onReady runs when a
     * fresh mix is available (on the mixer thread).
     */
    private volatile boolean needsRefresh;
    private Project pendingProject;
    private Runnable pendingReady;

    /** Deep copy so UI edits mid-render can't corrupt it. */
    private static Project snapshotOf(Project p) {
        try {
            return Project.fromJson(
                    new org.json.JSONObject(
                            p.toJsonString()));
        } catch (Exception e) {
            return p;
        }
    }

    public void prepare(Project p, Runnable onReady) {
        Project snapshot = snapshotOf(p);
        synchronized (this) {
            if (released) return;
            if (preparing) {
                // A render is in flight; re-run with the
                // latest project when it finishes.
                needsRefresh = true;
                pendingProject = snapshot;
                pendingReady = onReady;
                return;
            }
            preparing = true;
            needsRefresh = false;
        }
        renderMix(snapshot, onReady);
    }

    private void renderMix(Project p,
                           Runnable onReady) {
        new Thread(() -> {
            boolean ok = false;
            try {
                if (released) return;
                // Drop the old mix so isReady() is false
                // until the fresh one lands.
                pcmFile.delete();
                ready = false;
                long dur = p.videoDurationMs();
                if (dur <= 0) return;
                if (!AudioMixer.hasAudibleAudio(p)) return;
                float[] mix =
                        new AudioMixer().mixPcm(p, dur);
                if (released || mix == null
                        || mix.length == 0) {
                    return;
                }
                File tmp = new File(
                        appCtx.getCacheDir(),
                        "preview_mix_tmp.pcm");
                FileOutputStream fos =
                        new FileOutputStream(tmp);
                ByteBuffer bb = ByteBuffer
                        .allocate(64 * 1024)
                        .order(ByteOrder.LITTLE_ENDIAN);
                for (float v : mix) {
                    if (released) {
                        fos.close();
                        tmp.delete();
                        return;
                    }
                    float c = v < -1f ? -1f
                            : (v > 1f ? 1f : v);
                    bb.putShort((short) (c * 32767));
                    if (!bb.hasRemaining()) {
                        fos.write(bb.array());
                        bb.clear();
                    }
                }
                if (bb.position() > 0) {
                    fos.write(bb.array(), 0,
                            bb.position());
                }
                fos.close();
                if (released) {
                    tmp.delete();
                    return;
                }
                if (!tmp.renameTo(pcmFile)) {
                    tmp.delete();
                    return;
                }
                ready = true;
                ok = true;
            } catch (Exception ignored) {
            } finally {
                Project next;
                Runnable nextCb;
                boolean again;
                synchronized (PreviewAudio.this) {
                    again = needsRefresh && !released;
                    next = pendingProject;
                    nextCb = pendingReady;
                    pendingProject = null;
                    pendingReady = null;
                    needsRefresh = false;
                    preparing = again;
                }
                if (again) {
                    renderMix(next != null ? next : p,
                            nextCb);
                    return;
                }
            }
            if (ok && onReady != null) {
                try {
                    onReady.run();
                } catch (Exception ignored) {
                }
            }
        }, "preview-audio-mix").start();
    }

    /** Backwards-compatible: no callback. */
    public void prepare(Project p) {
        prepare(p, null);
    }

    public boolean isReady() {
        return ready && pcmFile.exists()
                && pcmFile.length() > 0;
    }

    /** Starts playback from fromMs. */
    public synchronized void play(long fromMs) {
        stopInternal();
        if (released || !isReady()) return;
        try {
            long startByte = Math.max(0,
                    fromMs * SR / 1000L * 4);
            long len = pcmFile.length();
            if (startByte >= len) return;
            startByte -= startByte % 4; // frame align
            final long off = startByte;
            int minBuf = AudioTrack.getMinBufferSize(SR,
                    AudioFormat.CHANNEL_OUT_STEREO,
                    AudioFormat.ENCODING_PCM_16BIT);
            final AudioTrack localTrack = new AudioTrack(
                    new AudioAttributes.Builder()
                            .setUsage(AudioAttributes
                                    .USAGE_MEDIA)
                            .setContentType(
                                    AudioAttributes
                                            .CONTENT_TYPE_MUSIC)
                            .build(),
                    new AudioFormat.Builder()
                            .setSampleRate(SR)
                            .setEncoding(AudioFormat
                                    .ENCODING_PCM_16BIT)
                            .setChannelMask(AudioFormat
                                    .CHANNEL_OUT_STEREO)
                            .build(),
                    Math.max(minBuf, 64 * 1024),
                    AudioTrack.MODE_STREAM,
                    AudioManager
                            .AUDIO_SESSION_ID_GENERATE);
            track = localTrack;
            localTrack.play();
            stopWriter = false;
            writer = new Thread(() -> {
                FileInputStream fis = null;
                try {
                    fis = new FileInputStream(pcmFile);
                    long skipped = 0;
                    while (skipped < off) {
                        long n = fis.skip(off - skipped);
                        if (n <= 0) break;
                        skipped += n;
                    }
                    byte[] chunk = new byte[16 * 1024];
                    int n;
                    while (!stopWriter
                            && (n = fis.read(chunk)) > 0) {
                        int wrote = localTrack.write(
                                chunk, 0, n);
                        if (wrote <= 0) break;
                    }
                } catch (Exception ignored) {
                } finally {
                    if (fis != null) {
                        try {
                            fis.close();
                        } catch (Exception ignored) {
                        }
                    }
                }
            }, "preview-audio-out");
            writer.start();
        } catch (Exception ignored) {
        }
    }

    public synchronized void pause() {
        stopInternal();
    }

    private void stopInternal() {
        stopWriter = true;
        // Pause/flush first: unblocks a stuck track.write()
        // so the join below does not stall the UI thread.
        if (track != null) {
            try {
                track.pause();
                track.flush();
            } catch (Exception ignored) {
            }
        }
        Thread w = writer;
        writer = null;
        if (w != null) {
            try {
                w.join(150);
            } catch (InterruptedException ignored) {
            }
        }
        if (track != null) {
            try {
                track.release();
            } catch (Exception ignored) {
            }
            track = null;
        }
    }

    public synchronized void release() {
        released = true;
        stopInternal();
    }
}
