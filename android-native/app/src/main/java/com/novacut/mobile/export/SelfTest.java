package com.novacut.mobile.export;

import android.content.Context;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.util.Log;

import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.render.TimelineRenderer;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.List;

/**
 * One-tap end-to-end self-test (v10).
 *
 * Builds a synthetic project (3 color clips + a generated
 * 440Hz tone), runs it through the real export pipeline,
 * then re-opens the output with MediaExtractor and verifies:
 * video track present with sane duration, audio track present
 * with real samples and sane duration, and the audio actually
 * audible (peak check on decoded AAC).
 *
 * Needs no user media; the result is a PASS/FAIL report.
 */
public class SelfTest {

    private static final String TAG = "NovaCutSelfTest";

    public interface Listener {
        void onStage(String stage, float fraction);
    }

    public static class Check {
        final String name;
        final boolean ok;
        final String detail;

        Check(String name, boolean ok, String detail) {
            this.name = name;
            this.ok = ok;
            this.detail = detail;
        }
    }

    public static class Report {
        public final List<Check> checks = new ArrayList<>();
        public String exporterAudioStatus = "?";

        public boolean passed() {
            if (checks.isEmpty()) return false;
            for (Check c : checks) {
                if (!c.ok) return false;
            }
            return true;
        }

        public String text() {
            StringBuilder sb = new StringBuilder();
            sb.append(passed() ? "SELF-TEST: PASS\n"
                    : "SELF-TEST: FAIL\n");
            for (Check c : checks) {
                sb.append(c.ok ? "[ok] " : "[FAIL] ")
                        .append(c.name);
                if (c.detail != null && !c.detail.isEmpty()) {
                    sb.append(": ").append(c.detail);
                }
                sb.append('\n');
            }
            sb.append("exporter audio: ")
                    .append(exporterAudioStatus);
            return sb.toString();
        }
    }

    private static final int TEST_W = 720;
    private static final int TEST_H = 1280;
    private static final int TEST_FPS = 30;
    private static final int CLIP_MS = 2000;
    private static final long TEST_DUR_MS = 6000;

    public static Report run(Context ctx, Listener listener)
            throws Exception {
        Report r = new Report();
        File dir = ctx.getCacheDir();

        stage(listener, "Building synthetic project", 0.02f);
        Project p = new Project();
        p.name = "NovaCut self-test";
        p.outW = TEST_W;
        p.outH = TEST_H;
        p.fps = TEST_FPS;
        String[] colors = {"#FF0000", "#00FF00", "#0000FF"};
        for (String col : colors) {
            Clip c = new Clip();
            c.type = "color";
            c.src = col;
            c.durationMs = CLIP_MS;
            p.appendClip(c);
        }

        stage(listener, "Generating test tone", 0.05f);
        File wav = new File(dir, "selftest_tone.wav");
        writeToneWav(wav, TEST_DUR_MS);

        AudioClip a = new AudioClip();
        a.type = "music";
        a.src = wav.getAbsolutePath();
        a.startMs = 0;
        a.durationMs = TEST_DUR_MS;
        a.volume = 1.0f;
        p.audioTracks.add(a);

        stage(listener, "Exporting (real pipeline)", 0.08f);
        File out = new File(dir, "selftest_out.mp4");
        if (out.exists()) out.delete();
        VideoExporter exporter =
                new VideoExporter(new TimelineRenderer());
        exporter.export(p, out, TEST_W, TEST_H, 6_000_000,
                TEST_FPS,
                new VideoExporter.ProgressListener() {
                    @Override
                    public void onProgress(float f) {
                        stage(listener,
                                "Exporting (real pipeline)",
                                0.08f + f * 0.80f);
                    }

                    @Override
                    public boolean isCancelled() {
                        return false;
                    }
                });
        r.exporterAudioStatus = exporter.audioStatus;

        r.checks.add(new Check("output file",
                out.exists() && out.length() > 100_000,
                out.length() + " bytes"));

        stage(listener, "Verifying tracks", 0.90f);
        verifyOutput(out, r);

        stage(listener, "Done", 1f);
        try {
            wav.delete();
        } catch (Exception ignored) {
        }
        return r;
    }

    private static void verifyOutput(File out, Report r)
            throws Exception {
        MediaExtractor ext = new MediaExtractor();
        try {
            ext.setDataSource(out.getAbsolutePath());
            int vTrack = -1;
            int aTrack = -1;
            MediaFormat vf = null;
            MediaFormat af = null;
            for (int i = 0; i < ext.getTrackCount(); i++) {
                MediaFormat f = ext.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime == null) continue;
                if (mime.startsWith("video/") && vTrack < 0) {
                    vTrack = i;
                    vf = f;
                } else if (mime.startsWith("audio/")
                        && aTrack < 0) {
                    aTrack = i;
                    af = f;
                }
            }

            r.checks.add(new Check("video track", vTrack >= 0,
                    vTrack >= 0
                            ? vf.getString(MediaFormat.KEY_MIME)
                            + " "
                            + vf.getInteger(
                                    MediaFormat.KEY_WIDTH)
                            + "x"
                            + vf.getInteger(
                                    MediaFormat.KEY_HEIGHT)
                            : "missing"));

            long vDurMs = -1;
            int vSamples = 0;
            if (vTrack >= 0) {
                long[] vd = scanTrack(ext, vTrack);
                vSamples = (int) vd[0];
                vDurMs = vd[1];
            }
            // 6s at 30fps = 180 frames; allow some slack.
            r.checks.add(new Check("video samples",
                    vSamples >= 150, vSamples + " samples"));
            r.checks.add(new Check("video duration",
                    vDurMs >= TEST_DUR_MS - 800
                            && vDurMs <= TEST_DUR_MS + 800,
                    vDurMs + "ms, want ~" + TEST_DUR_MS));

            r.checks.add(new Check("audio track", aTrack >= 0,
                    aTrack >= 0
                            ? af.getString(MediaFormat.KEY_MIME)
                            : "missing"));

            long aDurMs = -1;
            int aSamples = 0;
            if (aTrack >= 0) {
                long[] ad = scanTrack(ext, aTrack);
                aSamples = (int) ad[0];
                aDurMs = ad[1];
            }
            // 6s of AAC ~ 258 frames; demand a healthy amount.
            r.checks.add(new Check("audio samples",
                    aSamples >= 150, aSamples + " samples"));
            r.checks.add(new Check("audio duration",
                    aDurMs >= TEST_DUR_MS - 1500
                            && aDurMs <= TEST_DUR_MS + 1500,
                    aDurMs + "ms, want ~" + TEST_DUR_MS));

            float peak = -1;
            if (aTrack >= 0) {
                peak = decodePeak(out, aTrack);
            }
            r.checks.add(new Check("audio audible",
                    peak > 0.05f,
                    peak < 0 ? "decode failed"
                            : "peak "
                            + String.format("%.2f", peak)));
        } finally {
            try {
                ext.release();
            } catch (Exception ignored) {
            }
        }
    }

    /**
     * Counts samples and measures (last-first) duration of a
     * track. Returns {sampleCount, durationMs}.
     */
    private static long[] scanTrack(MediaExtractor ext,
                                    int track) {
        ByteBuffer buf = ByteBuffer.allocateDirect(1 << 20);
        long first = -1;
        long last = -1;
        int n = 0;
        ext.selectTrack(track);
        try {
            while (true) {
                buf.clear();
                int s = ext.readSampleData(buf, 0);
                if (s < 0) break;
                long t = ext.getSampleTime();
                if (first < 0) first = t;
                last = t;
                n++;
                ext.advance();
            }
        } finally {
            try {
                ext.unselectTrack(track);
            } catch (Exception ignored) {
            }
        }
        long dur = first >= 0 ? (last - first) / 1000 : -1;
        return new long[]{n, dur};
    }

    /**
     * Decodes up to ~1.5s of the audio track and returns the
     * peak absolute sample value (0..1), or -1 on failure.
     */
    private static float decodePeak(File out, int aTrack) {
        MediaExtractor ext = new MediaExtractor();
        MediaCodec dec = null;
        try {
            ext.setDataSource(out.getAbsolutePath());
            MediaFormat f = ext.getTrackFormat(aTrack);
            String mime = f.getString(MediaFormat.KEY_MIME);
            ext.selectTrack(aTrack);
            dec = MediaCodec.createDecoderByType(mime);
            dec.configure(f, null, null, 0);
            dec.start();
            MediaCodec.BufferInfo info =
                    new MediaCodec.BufferInfo();
            boolean inEos = false;
            boolean outEos = false;
            float peak = 0;
            int decoded = 0;
            final int maxSamples = 44100 * 3;
            while (!outEos && decoded < maxSamples) {
                if (!inEos) {
                    int ii = dec.dequeueInputBuffer(10000);
                    if (ii >= 0) {
                        ByteBuffer ibb =
                                dec.getInputBuffer(ii);
                        ibb.clear();
                        int s = ext.readSampleData(ibb, 0);
                        if (s < 0) {
                            dec.queueInputBuffer(ii, 0, 0, 0,
                                    MediaCodec
                                            .BUFFER_FLAG_END_OF_STREAM);
                            inEos = true;
                        } else {
                            dec.queueInputBuffer(ii, 0, s,
                                    ext.getSampleTime(), 0);
                            ext.advance();
                        }
                    }
                }
                int oi = dec.dequeueOutputBuffer(info, 10000);
                if (oi >= 0) {
                    if (info.size > 0) {
                        ByteBuffer obb =
                                dec.getOutputBuffer(oi);
                        obb.order(ByteOrder.LITTLE_ENDIAN);
                        obb.position(info.offset);
                        obb.limit(info.offset + info.size);
                        int ns = info.size / 2;
                        for (int i = 0; i < ns
                                && decoded < maxSamples; i++) {
                            short sv = obb.getShort();
                            float v =
                                    Math.abs(sv / 32768f);
                            if (v > peak) peak = v;
                            decoded++;
                        }
                    }
                    dec.releaseOutputBuffer(oi, false);
                    if ((info.flags & MediaCodec
                            .BUFFER_FLAG_END_OF_STREAM) != 0) {
                        outEos = true;
                    }
                } else if (oi
                        == MediaCodec.INFO_TRY_AGAIN_LATER
                        && inEos) {
                    break;
                }
            }
            return peak;
        } catch (Exception e) {
            Log.w(TAG, "decodePeak failed", e);
            return -1;
        } finally {
            try {
                if (dec != null) {
                    dec.stop();
                    dec.release();
                }
            } catch (Exception ignored) {
            }
            try {
                ext.release();
            } catch (Exception ignored) {
            }
        }
    }

    /**
     * Writes a 16-bit stereo WAV: 440Hz sine at 0.5 amplitude
     * with short fades so the encoder sees a clean tone.
     */
    private static void writeToneWav(File wav, long durMs)
            throws Exception {
        final int rate = 44100;
        final int ch = 2;
        int frames = (int) (durMs * rate / 1000L);
        int dataBytes = frames * ch * 2;
        FileOutputStream fos = new FileOutputStream(wav);
        try {
            byte[] hdr = new byte[44];
            hdr[0] = 'R';
            hdr[1] = 'I';
            hdr[2] = 'F';
            hdr[3] = 'F';
            putInt(hdr, 4, 36 + dataBytes);
            hdr[8] = 'W';
            hdr[9] = 'A';
            hdr[10] = 'V';
            hdr[11] = 'E';
            hdr[12] = 'f';
            hdr[13] = 'm';
            hdr[14] = 't';
            hdr[15] = ' ';
            putInt(hdr, 16, 16);
            putShort(hdr, 20, (short) 1);
            putShort(hdr, 22, (short) ch);
            putInt(hdr, 24, rate);
            putInt(hdr, 28, rate * ch * 2);
            putShort(hdr, 32, (short) (ch * 2));
            putShort(hdr, 34, (short) 16);
            hdr[36] = 'd';
            hdr[37] = 'a';
            hdr[38] = 't';
            hdr[39] = 'a';
            putInt(hdr, 40, dataBytes);
            fos.write(hdr);

            int fade = Math.min(frames / 10, rate / 10);
            byte[] chunk = new byte[8192];
            int ci = 0;
            for (int i = 0; i < frames; i++) {
                double t = (double) i / rate;
                float env = 1f;
                if (i < fade) {
                    env = (float) i / fade;
                } else if (i >= frames - fade) {
                    env = (float) (frames - 1 - i) / fade;
                }
                short s = (short) (Math.sin(
                        2 * Math.PI * 440 * t) * 0.5 * env
                        * 32767);
                for (int c = 0; c < ch; c++) {
                    chunk[ci++] = (byte) (s & 0xff);
                    chunk[ci++] = (byte) ((s >> 8) & 0xff);
                    if (ci >= chunk.length - 1) {
                        fos.write(chunk, 0, ci);
                        ci = 0;
                    }
                }
            }
            if (ci > 0) fos.write(chunk, 0, ci);
            fos.flush();
        } finally {
            try {
                fos.close();
            } catch (Exception ignored) {
            }
        }
    }

    private static void putInt(byte[] b, int o, int v) {
        b[o] = (byte) (v & 0xff);
        b[o + 1] = (byte) ((v >> 8) & 0xff);
        b[o + 2] = (byte) ((v >> 16) & 0xff);
        b[o + 3] = (byte) ((v >> 24) & 0xff);
    }

    private static void putShort(byte[] b, int o, short v) {
        b[o] = (byte) (v & 0xff);
        b[o + 1] = (byte) ((v >> 8) & 0xff);
    }

    private static void stage(Listener l, String s, float f) {
        if (l != null) {
            try {
                l.onStage(s, f);
            } catch (Exception ignored) {
            }
        }
    }
}
