package com.novacut.mobile.export;

import android.graphics.Canvas;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.util.Log;
import android.view.Surface;

import com.novacut.mobile.models.Project;
import com.novacut.mobile.render.TimelineRenderer;

import java.io.File;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Exports a Project to MP4 (H.264 video).
 *
 * - Frames go through OpenGL with their exact time, as fast as the phone can draw them.
 *   Where that fails, frames are drawn on the encoder's surface in real time instead.
 * - Samples are buffered until the muxer starts; nothing is discarded
 * - All resources are released in a finally block
 */
public class VideoExporter {

    private static final String TAG = "NovaCutExporter";

    public interface ProgressListener {
        void onProgress(float fraction);
        boolean isCancelled();
    }

    private final TimelineRenderer renderer;

    /**
     * After export(): "included", "none", or "skipped: <reason>".
     * Lets the UI report what actually happened with audio.
     */
    public String audioStatus = "none";

    /** Time spent drawing pictures (decoding the videos in them included), for the log. */
    private long drawNs;

    public VideoExporter(TimelineRenderer renderer) {
        this.renderer = renderer;
    }

    /** An encoded sample waiting for the muxer to start. */
    private static class PendingSample {
        final ByteBuffer data;
        final MediaCodec.BufferInfo info;
        PendingSample(ByteBuffer data, MediaCodec.BufferInfo info) {
            this.data = data;
            this.info = info;
        }
    }

    /**
     * Export the project to an MP4 file.
     *
     * @param p        project to export
     * @param outFile  destination file
     * @param width    output width
     * @param height   output height
     * @param bitrate  video bitrate
     * @param fps      frames per second
     * @param listener progress/cancel callbacks (may be null)
     * @return outFile
     */
    public File export(Project p, File outFile, int width, int height,
                       int bitrate, int fps,
                       ProgressListener listener) throws Exception {
        if (p == null) throw new Exception("null project");
        if (outFile == null) throw new Exception("null output file");
        if (width <= 0 || height <= 0) throw new Exception("bad size");
        if (fps <= 0 || fps > 120) throw new Exception("bad fps");

        // Render length comes from the video content only;
        // audio is trimmed to it (a long song must not append
        // minutes of black video after the visuals end).
        long durMs = p.videoDurationMs();
        if (durMs <= 0) throw new Exception("empty project");

        int totalFrames = Math.max(1, (int) (durMs * fps / 1000L));
        Log.i(TAG, "Export start: durMs=" + durMs
                + " frames=" + totalFrames + " fps=" + fps
                + " size=" + width + "x" + height);

        boolean hadAudio = AudioMixer.hasAudibleAudio(p);

        // The sound is mixed and encoded while the video is drawn. The AAC samples are muxed
        // together with the video in a single pass: no temp M4A, no remux step.
        final AtomicBoolean stopSound = new AtomicBoolean();
        final FutureTask<AudioMixer.AacData> sound = new FutureTask<>(
                () -> new AudioMixer(p, durMs).encodeAacSamples(stopSound::get));
        if (hadAudio) new Thread(sound, "export-sound").start();
        String aErr = null;

        File videoTmp = new File(outFile.getParentFile(),
                "novacut_v_" + System.currentTimeMillis()
                        + ".mp4");
        try {
            long started = System.nanoTime();
            drawNs = 0;
            boolean gl = true;
            try {
                renderVideoOnly(p, videoTmp, width, height, bitrate, fps, durMs, totalFrames, listener, true);
            } catch (GlFrameSurface.GlException e) {
                Log.w(TAG, "OpenGL export failed, drawing in real time", e);
                gl = false;
                renderVideoOnly(p, videoTmp, width, height, bitrate, fps, durMs, totalFrames, listener, false);
            }
            Log.i(TAG, "Rendered " + durMs + " ms of video in " + (System.nanoTime() - started) / 1_000_000L
                    + " ms, " + (gl ? "gl" : "realtime") + ", " + drawNs / 1_000_000L / totalFrames
                    + " of " + (System.nanoTime() - started) / 1_000_000L / totalFrames + " ms per frame drawing");
            if (listener != null) listener.onProgress(0.94f);

            AudioMixer.AacData aac = null;
            if (hadAudio) {
                try {
                    aac = sound.get();
                    if (aac == null) aErr = "mix silent";
                } catch (ExecutionException wrapped) {
                    Exception e = wrapped.getCause() instanceof Exception ? (Exception) wrapped.getCause() : wrapped;
                    aErr = errName(e);
                    Log.w(TAG,
                            "audio encode failed, video-only",
                            e);
                    aac = null;
                }
                if (listener != null) {
                    listener.onProgress(0.96f);
                }
            }

            if (aac != null) {
                try {
                    muxVideoAndAudio(videoTmp, aac, outFile);
                    audioStatus = "included";
                } catch (Exception e) {
                    // A good video render must not be lost
                    // because the mux failed.
                    Log.w(TAG, "mux failed, video-only", e);
                    copyFile(videoTmp, outFile);
                    audioStatus = "skipped: mux "
                            + errName(e);
                }
            } else {
                copyFile(videoTmp, outFile);
                audioStatus = hadAudio
                        ? "skipped: "
                                + (aErr != null ? aErr
                                        : "unknown")
                        : "none";
            }
        } finally {
            stopSound.set(true);
            if (videoTmp != null) {
                try {
                    videoTmp.delete();
                } catch (Exception ignored) {}
            }
        }

        if (listener != null) listener.onProgress(1f);
        Log.i(TAG, "Export complete: "
                + outFile.getAbsolutePath()
                + " audio=" + audioStatus);
        return outFile;
    }

    /**
     * Short, UI-safe description of an exception:
     * class name plus the first line of its message.
     */
    private static String errName(Exception e) {
        if (e == null) return "unknown";
        String name = e.getClass().getSimpleName();
        String m = e.getMessage();
        if (m == null || m.isEmpty()) return name;
        int nl = m.indexOf('\n');
        if (nl >= 0) m = m.substring(0, nl);
        m = m.trim();
        if (m.length() > 120) m = m.substring(0, 120) + "...";
        return m.isEmpty() ? name : name + ": " + m;
    }

    /**
     * Muxes the rendered video track (read back from videoMp4)
     * together with the encoded AAC samples into the final MP4,
     * in a single pass: no temp M4A, no remux step.
     *
     * Throws on any failure; the caller falls back to
     * video-only so a good render is never lost.
     */
    private void muxVideoAndAudio(File videoMp4,
                                 AudioMixer.AacData aac,
                                 File out) throws Exception {
        if (aac == null || aac.format == null) {
            throw new Exception("no aac data");
        }
        if (aac.samples == null || aac.samples.isEmpty()) {
            throw new Exception("no aac samples");
        }

        MediaExtractor vExt = new MediaExtractor();
        MediaMuxer muxer = null;
        try {
            vExt.setDataSource(videoMp4.getAbsolutePath());
            int vTrack = -1;
            for (int i = 0; i < vExt.getTrackCount(); i++) {
                String mime = vExt.getTrackFormat(i)
                        .getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("video/")) {
                    vTrack = i;
                    break;
                }
            }
            if (vTrack < 0) {
                throw new Exception("no video track");
            }

            muxer = new MediaMuxer(out.getAbsolutePath(),
                    MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            int vOut = muxer.addTrack(
                    vExt.getTrackFormat(vTrack));
            int aOut = muxer.addTrack(aac.format);
            muxer.start();

            // --- video samples: copy, rebased to 0, monotonic ---
            vExt.selectTrack(vTrack);
            try {
                ByteBuffer vbuf = ByteBuffer.allocateDirect(
                        2 * 1024 * 1024);
                MediaCodec.BufferInfo vinfo =
                        new MediaCodec.BufferInfo();
                long videoBase = -1;
                long lastVideoPts = -1;
                while (true) {
                    vbuf.clear();
                    int n = vExt.readSampleData(vbuf, 0);
                    if (n < 0) break;
                    long pts = vExt.getSampleTime();
                    if (videoBase < 0) videoBase = pts;
                    pts -= videoBase;
                    if (pts < 0) pts = 0;
                    if (pts <= lastVideoPts) {
                        pts = lastVideoPts + 1;
                    }
                    lastVideoPts = pts;
                    // readSampleData's effect on the buffer
                    // position is not contractual; pin it so the
                    // muxer reads exactly [0, n).
                    vbuf.position(0);
                    vbuf.limit(n);
                    vinfo.set(0, n, pts,
                            vExt.getSampleFlags());
                    muxer.writeSampleData(vOut, vbuf, vinfo);
                    vExt.advance();
                }
            } finally {
                try {
                    vExt.unselectTrack(vTrack);
                } catch (Exception ignored) {}
            }

            // --- aac samples: buffers are already copied ---
            // Rebase to 0 like the video track so the two
            // tracks start together.
            long audioBase = -1;
            long lastAudioPts = -1;
            for (AudioMixer.Sample s : aac.samples) {
                long pts = s.info.presentationTimeUs;
                if (audioBase < 0) audioBase = pts;
                pts -= audioBase;
                if (pts < 0) pts = 0;
                if (pts <= lastAudioPts) {
                    pts = lastAudioPts + 1;
                }
                lastAudioPts = pts;
                MediaCodec.BufferInfo ai =
                        new MediaCodec.BufferInfo();
                ai.set(s.info.offset, s.info.size, pts,
                        s.info.flags);
                s.data.rewind();
                muxer.writeSampleData(aOut, s.data, ai);
            }
        } finally {
            if (muxer != null) {
                try {
                    muxer.stop();
                } catch (Exception ignored) {}
                try {
                    muxer.release();
                } catch (Exception ignored) {}
            }
            try {
                vExt.release();
            } catch (Exception ignored) {}
        }
    }

    /** Maps the encoder's wall-clock frame stamps back to exact timeline times. */
    static final class FrameClock {
        private final long[] postedUs;
        private final int[] frame;
        private final long durUs;
        private final int total;
        private int posted = 0, next = 0;
        private long lastUs = -1;

        FrameClock(int totalFrames, long durMs) {
            total = Math.max(1, totalFrames);
            postedUs = new long[total];
            frame = new int[total];
            durUs = durMs * 1000L;
        }

        void posting(int frameIndex) {
            posting(frameIndex, System.nanoTime() / 1000L);
        }

        void posting(int frameIndex, long nowUs) {
            if (posted >= total) return;
            postedUs[posted] = nowUs;
            frame[posted++] = frameIndex;
        }

        /** Output frames arrive in order; a frame's stamp is taken just after it was posted. */
        long timelineUs(long stampUs) {
            int i = Math.min(next, Math.max(0, posted - 1));
            // Skip frames the encoder dropped: move on while a later post is still before the stamp.
            while (i + 1 < posted && postedUs[i + 1] <= stampUs) i++;
            next = i + 1;
            long us = posted == 0 ? 0 : frame[i] * durUs / total;
            if (us <= lastUs) us = lastUs + 1;
            lastUs = us;
            return us;
        }
    }

    /**
     * Renders the video track only into videoFile.
     */
    private void renderVideoOnly(Project p, File videoFile,
                                 int width, int height,
                                 int bitrate, int fps,
                                 long durMs, int totalFrames,
                                 ProgressListener listener, boolean useGl)
            throws Exception {
        // --- video encoder ---
        MediaFormat vf = MediaFormat.createVideoFormat(
                MediaFormat.MIMETYPE_VIDEO_AVC, width, height);
        vf.setInteger(MediaFormat.KEY_BIT_RATE, bitrate);
        vf.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
        vf.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);
        vf.setInteger(MediaFormat.KEY_COLOR_FORMAT,
                MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
        // Declared null here so a failure during setup still
        // releases everything in the finally block (a leaked
        // encoder breaks later exports).
        MediaCodec venc = null;
        Surface surf = null;
        MediaMuxer muxer = null;
        int vTrack = -1;
        boolean muxStarted = false;
        List<PendingSample> pending = new ArrayList<>();
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();

        long frameIntervalNs = 1_000_000_000L / fps;
        boolean eosSeen = false;

        // Without OpenGL the encoder stamps each posted Surface frame with
        // the wall-clock time, so frames must be posted in real time.
        // Posting as fast as possible produced a video whose
        // duration was the render-loop time (e.g. 0.2s for an
        // 11s timeline) with frames dropped by the encoder.
        long t0Ns = System.nanoTime();

        // On a slow phone frames are posted late, and their wall-clock stamps would stretch
        // the video and pull it out of sync with the sound. Remember when each frame was
        // posted, and write it to the file with its exact timeline time instead.
        final FrameClock clock = useGl ? null : new FrameClock(totalFrames, durMs);
        GlFrameSurface gl = null;
        int failedFrames = 0;
        Exception lastFailure = null;

        try {
            // --- video encoder ---
            venc = MediaCodec.createEncoderByType(
                    MediaFormat.MIMETYPE_VIDEO_AVC);
            venc.configure(vf, null, null,
                    MediaCodec.CONFIGURE_FLAG_ENCODE);
            surf = venc.createInputSurface();
            venc.start();
            if (useGl) gl = new GlFrameSurface(surf, width, height);

            // --- muxer ---
            muxer = new MediaMuxer(
                    videoFile.getAbsolutePath(),
                    MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);

            for (int fi = 0; fi < totalFrames; fi++) {
                if (listener != null && listener.isCancelled()) {
                    throw new Exception("cancelled");
                }
                long timeMs = fi * durMs / totalFrames;

                // Pace to real time: frame fi is due at
                // t0 + fi * interval. Absolute targets mean slow
                // frames don't accumulate drift.
                long targetNs = t0Ns + fi * frameIntervalNs;
                long waitNs = useGl ? 0 : targetNs - System.nanoTime();
                if (waitNs > 0) {
                    try {
                        Thread.sleep(waitNs / 1_000_000L,
                                (int) (waitNs % 1_000_000L));
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        throw new Exception("cancelled");
                    }
                }

                // draw the frame and hand it to the encoder
                final Exception[] failure = new Exception[1];
                GlFrameSurface.Painter painter = canvas -> {
                    long from = System.nanoTime();
                    try {
                        renderer.drawFrame(canvas, p, timeMs, width, height);
                    } catch (Exception e) {
                        failure[0] = e;
                    }
                    drawNs += System.nanoTime() - from;
                };
                if (gl != null) {
                    gl.draw(fi * durMs * 1000L / totalFrames, painter);
                } else {
                    Canvas canvas = surf.lockHardwareCanvas();
                    try {
                        painter.paint(canvas);
                    } finally {
                        clock.posting(fi);
                        surf.unlockCanvasAndPost(canvas);
                    }
                }
                if (failure[0] != null) {
                    failedFrames++;
                    lastFailure = failure[0];
                    Log.w(TAG, "drawFrame failed at " + timeMs, failure[0]);
                }

                // drain encoder output
                while (true) {
                    int oidx = venc.dequeueOutputBuffer(info, 0);
                    if (oidx == MediaCodec.INFO_TRY_AGAIN_LATER) break;
                    if (oidx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        if (vTrack < 0) {
                            vTrack = muxer.addTrack(
                                    venc.getOutputFormat());
                            if (!muxStarted) {
                                muxer.start();
                                muxStarted = true;
                                flushPending(muxer, pending, vTrack);
                            }
                        }
                    } else if (oidx >= 0) {
                        boolean codecConfig =
                                (info.flags
                                        & MediaCodec.BUFFER_FLAG_CODEC_CONFIG)
                                        != 0;
                        if (!codecConfig && info.size > 0) {
                            ByteBuffer src = venc.getOutputBuffer(oidx);
                            ByteBuffer copy = ByteBuffer.allocateDirect(
                                    info.size);
                            src.position(info.offset);
                            src.limit(info.offset + info.size);
                            copy.put(src);
                            copy.flip();
                            MediaCodec.BufferInfo ci =
                                    new MediaCodec.BufferInfo();
                            ci.set(0, info.size,
                                    clock == null ? info.presentationTimeUs : clock.timelineUs(info.presentationTimeUs), info.flags);
                            if (muxStarted) {
                                muxer.writeSampleData(vTrack, copy, ci);
                            } else {
                                // never discard: buffer until muxer starts
                                pending.add(new PendingSample(copy, ci));
                            }
                        }
                        venc.releaseOutputBuffer(oidx, false);
                        if ((info.flags
                                & MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                                != 0) {
                            eosSeen = true;
                            break;
                        }
                    }
                }

                if (listener != null) {
                    listener.onProgress(0.95f * fi / totalFrames);
                }
            }

            // One bad picture must not lose the video, but a video with nothing in it is a failure.
            if (failedFrames == totalFrames) throw lastFailure;

            // signal end of stream and drain everything left
            venc.signalEndOfInputStream();
            long drainEnd = System.currentTimeMillis() + 20000;
            while (!eosSeen && System.currentTimeMillis() < drainEnd) {
                int oidx = venc.dequeueOutputBuffer(info, 10000);
                if (oidx == MediaCodec.INFO_TRY_AGAIN_LATER) continue;
                if (oidx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    if (vTrack < 0) {
                        vTrack = muxer.addTrack(venc.getOutputFormat());
                        if (!muxStarted) {
                            muxer.start();
                            muxStarted = true;
                            flushPending(muxer, pending, vTrack);
                        }
                    }
                } else if (oidx >= 0) {
                    boolean codecConfig =
                            (info.flags
                                    & MediaCodec.BUFFER_FLAG_CODEC_CONFIG)
                                    != 0;
                    if (!codecConfig && info.size > 0 && muxStarted) {
                        ByteBuffer bb = venc.getOutputBuffer(oidx);
                        bb.position(info.offset);
                        bb.limit(info.offset + info.size);
                        MediaCodec.BufferInfo ci = new MediaCodec.BufferInfo();
                        ci.set(info.offset, info.size,
                                clock == null ? info.presentationTimeUs : clock.timelineUs(info.presentationTimeUs), info.flags);
                        muxer.writeSampleData(vTrack, bb, ci);
                    }
                    venc.releaseOutputBuffer(oidx, false);
                    if ((info.flags
                            & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                        eosSeen = true;
                    }
                }
            }

            if (!eosSeen) throw new Exception("encoder did not finish");
            // safety: if muxer never started, we cannot produce a file
            if (!muxStarted) {
                throw new Exception("muxer never started");
            }

            if (listener != null) listener.onProgress(0.95f);
            Log.i(TAG, "Video render complete: "
                    + videoFile.getAbsolutePath()
                    + " frames=" + totalFrames);
        } finally {
            if (gl != null) gl.close();
            if (venc != null) {
                try {
                    venc.stop();
                } catch (Exception ignored) {
                }
                try {
                    venc.release();
                } catch (Exception ignored) {
                }
            }
            if (surf != null) {
                try {
                    surf.release();
                } catch (Exception ignored) {
                }
            }
            if (muxer != null) {
                try {
                    if (muxStarted) {
                        muxer.stop();
                    }
                } catch (Exception ignored) {
                }
                try {
                    muxer.release();
                } catch (Exception e) {
                    Log.w(TAG, "muxer release failed", e);
                }
            }
            pending.clear();
        }
    }

    private void copyFile(File src, File dst)
            throws java.io.IOException {
        try (java.io.InputStream in =
                     new java.io.FileInputStream(src);
             java.io.OutputStream out =
                     new java.io.FileOutputStream(dst)) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            out.flush();
        }
    }

    /** Write samples buffered before muxer.start(). */
    private void flushPending(MediaMuxer muxer,
                             List<PendingSample> pending, int vTrack) {
        for (PendingSample ps : pending) {
            try {
                muxer.writeSampleData(vTrack, ps.data, ps.info);
            } catch (Exception e) {
                Log.w(TAG, "flushPending failed", e);
            }
        }
        pending.clear();
    }
}
