package com.novacut.mobile.export;

import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.util.Log;

import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.List;

/**
 * Builds a mixed AAC audio track for a Project.
 *
 * v1: each audio clip is decoded to PCM, resampled to 44.1kHz
 * stereo, trimmed (srcOffset/duration), volume/mute/fades
 * applied, mixed on the timeline, and encoded to AAC-LC
 * inside an M4A container.
 *
 * Returns the M4A file, or null when there is no audible audio.
 * Per-clip speed/pitch is not handled in v1 (plays at 1x).
 */
public class AudioMixer {

    private static final String TAG = "NovaCutAudio";
    private static final int OUT_RATE = 44100;
    private static final int OUT_CH = 2;
    private static final int AAC_BITRATE = 128_000;

    /** Decoded source audio. */
    public static class Decoded {
        public short[] pcm; // interleaved
        public int rate;
        public int channels;
        /** Source ms of pcm[0] (0 for full decodes). */
        public long startMs;
    }

    /**
     * Quick scan: is there any potentially audible audio?
     * No decoding; used to decide whether to bother mixing.
     */
    public static boolean hasAudibleAudio(Project p) {
        if (p == null) return false;
        if (p.audioTracks != null) {
            for (AudioClip a : p.audioTracks) {
                if (a == null || a.muted) continue;
                if (a.volume <= 0) continue;
                if (a.src == null || a.src.isEmpty())
                    continue;
                File f = new File(a.src);
                if (f.exists() && f.length() > 0)
                    return true;
            }
        }
        if (p.clips != null) {
            for (Clip c : p.clips) {
                if (!clipAudioQualifies(c)) continue;
                return true;
            }
        }
        return false;
    }

    /**
     * Whether a video clip's original audio should be mixed.
     * Speed/reversed clips are skipped for now: their audio
     * needs time-stretching/reversing (TODO).
     */
    static boolean clipAudioQualifies(Clip c) {
        if (c == null) return false;
        if (!"video".equals(c.type)) return false;
        if (c.muted) return false;
        if (c.volume <= 0) return false;
        if (c.reversed) return false;
        if (c.freezeFrame) return false;
        if (Math.abs(c.speed - 1.0) > 0.01) return false;
        if (c.src == null || c.src.isEmpty()) return false;
        File f = new File(c.src);
        return f.exists() && f.length() > 0;
    }

    /** Video clip as a mixable audio source (no ducking). */
    private static AudioClip clipAsAudio(Clip c) {
        AudioClip a = new AudioClip();
        a.type = "video";
        a.src = c.src;
        a.name = c.name;
        a.startMs = c.startMs;
        a.durationMs = c.durationMs;
        a.srcOffsetMs = c.srcStartMs;
        a.volume = c.volume;
        return a;
    }

    /** One encoded AAC sample with its own buffer copy. */
    public static class Sample {
        public final ByteBuffer data;
        public final MediaCodec.BufferInfo info;
        /** Presentation timestamp, relative (0-based), in us. */
        public final long ptsUs;
        public Sample(ByteBuffer data,
                      MediaCodec.BufferInfo info,
                      long ptsUs) {
            this.data = data;
            this.info = info;
            this.ptsUs = ptsUs;
        }
    }

    /** Encoded AAC samples plus the encoder output format. */
    public static class AacData {
        public final List<Sample> samples =
                new ArrayList<>();
        public MediaFormat format;
    }

    /**
     * Mixes the project's audio tracks over durMs and returns
     * the stereo float PCM master, or null when silent.
     */
    public float[] mixPcm(Project p, long durMs)
            throws Exception {
        if (p == null || p.audioTracks == null) return null;
        if (durMs <= 0) return null;

        int totalFrames = (int) (durMs * OUT_RATE / 1000L);
        if (totalFrames <= 0) return null;
        float[] master = new float[totalFrames * OUT_CH];

        // Auto-ducking: music drops to 25% wherever a voice or
        // TTS clip is active, with ~60ms smoothing ramps.
        float[] duck = buildDuckMask(p, totalFrames);

        boolean anyMixed = false;
        boolean anySolo = false;
        if (p.audioTracks != null) {
            for (AudioClip a : p.audioTracks) {
                if (a != null && !a.muted && a.solo) {
                    anySolo = true;
                    break;
                }
            }
        }
        // Original audio of video clips (unless soloed out).
        if (!anySolo && p.clips != null) {
            for (Clip c : p.clips) {
                if (!clipAudioQualifies(c)) continue;
                try {
                    if (mixOne(master, totalFrames,
                            clipAsAudio(c), duck)) {
                        anyMixed = true;
                    }
                } catch (Exception e) {
                    Log.w(TAG,
                            "skipping clip audio: " + c.src,
                            e);
                }
            }
        }
        if (p.audioTracks != null) {
            for (AudioClip a : p.audioTracks) {
                if (a == null || a.muted) continue;
                if (anySolo && !a.solo) continue;
                if (a.volume <= 0) continue;
                if (a.src == null || a.src.isEmpty())
                    continue;
                try {
                    if (mixOne(master, totalFrames, a,
                            duck)) {
                        anyMixed = true;
                    }
                } catch (Exception e) {
                    Log.w(TAG,
                            "skipping audio clip: " + a.src,
                            e);
                }
            }
        }
        if (!anyMixed) return null;

        // Silence check: don't emit an empty audio track.
        float peak = 0;
        for (float s : master) {
            float v = Math.abs(s);
            if (v > peak) peak = v;
        }
        if (peak <= 0) return null;

        return master;
    }

    /**
     * Builds a per-frame music multiplier: 1 normally,
     * DUCK (0.25) where voice/TTS clips are active, with
     * short smoothing ramps so the dip is not abrupt.
     */
    private float[] buildDuckMask(Project p, int totalFrames) {
        final float DUCK = 0.25f;
        float[] mask = new float[totalFrames];
        java.util.Arrays.fill(mask, 1f);
        if (p.audioTracks == null) return mask;

        boolean anyVoice = false;
        for (AudioClip a : p.audioTracks) {
            if (a == null || a.muted) continue;
            if (a.volume <= 0) continue;
            String t = a.type != null ? a.type : "";
            if (!"voice".equals(t) && !"tts".equals(t)) continue;
            int s = (int) (Math.max(0, a.startMs) * OUT_RATE
                    / 1000L);
            int e = a.durationMs > 0
                    ? s + (int) (a.durationMs * OUT_RATE
                            / 1000L)
                    : totalFrames;
            if (s >= totalFrames) continue;
            if (e > totalFrames) e = totalFrames;
            for (int i = s; i < e; i++) mask[i] = DUCK;
            anyVoice = true;
        }
        if (!anyVoice) return mask;

        // Smooth the edges in-place with linear ~60ms ramps
        // (single array instead of three: 66% less heap).
        int ramp = Math.max(1, OUT_RATE * 60 / 1000);
        float step = (1f - DUCK) / ramp;
        float v = 1f;
        for (int i = 0; i < totalFrames; i++) {
            if (mask[i] == DUCK) v = DUCK;
            else v = Math.min(1f, v + step);
            mask[i] = v;
        }
        v = 1f;
        for (int i = totalFrames - 1; i >= 0; i--) {
            if (mask[i] == DUCK) v = DUCK;
            else v = Math.min(1f, v + step);
            if (v < mask[i]) mask[i] = v;
        }
        return mask;
    }

    /** Decodes, converts and mixes one clip. Returns true if audible. */
    private boolean mixOne(float[] master, int totalFrames,
                           AudioClip a, float[] duck)
            throws Exception {
        Decoded d;
        if ("video".equals(a.type)) {
            // Segment decode: only the seconds we need,
            // so heavy phone footage can't OOM the mixer.
            long needMs = a.durationMs > 0 ? a.durationMs
                    : 30000;
            long fromMs = Math.max(0,
                    a.srcOffsetMs - 2000);
            long maxMs = (a.srcOffsetMs - fromMs)
                    + needMs + 2000;
            d = decodeRange(a.src, fromMs,
                    fromMs + maxMs);
        } else {
            d = decodeRange(a.src, 0, Long.MAX_VALUE);
        }
        if (d == null || d.pcm == null || d.pcm.length == 0) {
            return false;
        }
        float[] stereo = toStereo44100(d.pcm, d.rate,
                d.channels);
        int srcFrames = stereo.length / OUT_CH;

        long effOffsetMs = a.srcOffsetMs - d.startMs;
        int srcStart = (int) (Math.max(0, effOffsetMs)
                * OUT_RATE / 1000L);
        if (srcStart >= srcFrames) return false;
        int avail = srcFrames - srcStart;
        int want = a.durationMs > 0
                ? (int) (a.durationMs * OUT_RATE / 1000L)
                : avail;
        int n = Math.min(avail, want);
        if (n <= 0) return false;

        int dstStart = (int) (Math.max(0, a.startMs)
                * OUT_RATE / 1000L);
        if (dstStart >= totalFrames) return false;
        n = Math.min(n, totalFrames - dstStart);

        long fadeIn = a.fadeInMs > 0
                ? a.fadeInMs * OUT_RATE / 1000L : 0;
        long fadeOut = a.fadeOutMs > 0
                ? a.fadeOutMs * OUT_RATE / 1000L : 0;

        boolean audible = false;
        for (int i = 0; i < n; i++) {
            float gain = a.volume;
            if (fadeIn > 0 && i < fadeIn) {
                gain *= (float) i / fadeIn;
            }
            if (fadeOut > 0 && i >= n - fadeOut) {
                gain *= (float) (n - 1 - i) / fadeOut;
            }
            // Auto-ducking: music dips under voice/TTS.
            if ("music".equals(a.type) && duck != null) {
                int di = dstStart + i;
                if (di >= 0 && di < duck.length) {
                    gain *= duck[di];
                }
            }
            if (gain == 0) continue;
            for (int ch = 0; ch < OUT_CH; ch++) {
                float s = stereo[(srcStart + i) * OUT_CH + ch]
                        * gain;
                int idx = (dstStart + i) * OUT_CH + ch;
                float mixed = master[idx] + s;
                // soft clip to avoid harsh distortion
                if (mixed > 1f) mixed = 1f;
                else if (mixed < -1f) mixed = -1f;
                master[idx] = mixed;
                if (s != 0) audible = true;
            }
        }
        return audible;
    }

    /**
     * Decodes an audio file (or a video's audio track) to 16-bit
     * interleaved PCM. When seekFromMs > 0, seeks there first;
     * when untilMs is finite, stops feeding input past it, so
     * long files only decode the segment we need.
     */
    public Decoded decodeRange(String path, long seekFromMs,
                                long untilMs)
            throws Exception {
        MediaExtractor ext = new MediaExtractor();
        try {
            ext.setDataSource(path);
            int track = -1;
            MediaFormat fmt = null;
            String mime = null;
            for (int i = 0; i < ext.getTrackCount(); i++) {
                MediaFormat f = ext.getTrackFormat(i);
                String m = f.getString(MediaFormat.KEY_MIME);
                if (m != null && m.startsWith("audio/")) {
                    track = i;
                    fmt = f;
                    mime = m;
                    break;
                }
            }
            if (track < 0 || fmt == null) return null;
            int rate = fmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)
                    ? fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                    : OUT_RATE;
            int ch = fmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)
                    ? fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                    : OUT_CH;
            if (rate <= 0 || ch <= 0) return null;

            ext.selectTrack(track);
            if (seekFromMs > 0) {
                ext.seekTo(seekFromMs * 1000,
                        MediaExtractor
                                .SEEK_TO_CLOSEST_SYNC);
            }
            MediaCodec dec =
                    MediaCodec.createDecoderByType(mime);
            try {
                dec.configure(fmt, null, null, 0);
                dec.start();
                ByteArrayOutputStream raw =
                        new ByteArrayOutputStream(1 << 20);
                MediaCodec.BufferInfo info =
                        new MediaCodec.BufferInfo();
                boolean inEos = false;
                boolean outEos = false;
                long untilUs = untilMs == Long.MAX_VALUE
                        ? Long.MAX_VALUE : untilMs * 1000;
                long firstPtsUs = -1;
                int emptyTries = 0;
                while (!outEos) {
                    if (!inEos) {
                        int inIdx = dec.dequeueInputBuffer(
                                10000);
                        if (inIdx >= 0) {
                            ByteBuffer ibb =
                                    dec.getInputBuffer(inIdx);
                            ibb.clear();
                            int n = ext.readSampleData(ibb, 0);
                            long st = n < 0 ? -1
                                    : ext.getSampleTime();
                            if (n < 0 || st > untilUs) {
                                dec.queueInputBuffer(inIdx, 0,
                                        0, 0, MediaCodec
                                                .BUFFER_FLAG_END_OF_STREAM);
                                inEos = true;
                            } else {
                                dec.queueInputBuffer(inIdx, 0,
                                        n, st, 0);
                                ext.advance();
                            }
                        }
                    }
                    int outIdx = dec.dequeueOutputBuffer(
                            info, 10000);
                    if (outIdx >= 0) {
                        emptyTries = 0;
                        if (info.size > 0) {
                            if (firstPtsUs < 0) {
                                firstPtsUs =
                                        info.presentationTimeUs;
                            }
                            ByteBuffer obb =
                                    dec.getOutputBuffer(outIdx);
                            obb.position(info.offset);
                            obb.limit(info.offset
                                    + info.size);
                            byte[] chunk =
                                    new byte[info.size];
                            obb.get(chunk);
                            raw.write(chunk, 0,
                                    chunk.length);
                        }
                        dec.releaseOutputBuffer(outIdx,
                                false);
                        if ((info.flags & MediaCodec
                                .BUFFER_FLAG_END_OF_STREAM)
                                != 0) {
                            outEos = true;
                        }
                    } else if (outIdx
                            == MediaCodec
                                    .INFO_TRY_AGAIN_LATER) {
                        // Hang guard: a stalled decoder after
                        // EOS must not spin forever.
                        if (inEos && ++emptyTries > 50) {
                            break;
                        }
                    }
                }
                byte[] bytes = raw.toByteArray();
                if (bytes.length < 2) return null;
                short[] pcm =
                        new short[bytes.length / 2];
                // PCM from the decoder is little-endian;
                // the default BIG_ENDIAN would swap every sample.
                ByteBuffer.wrap(bytes)
                        .order(ByteOrder.LITTLE_ENDIAN)
                        .asShortBuffer()
                        .get(pcm);
                Decoded d = new Decoded();
                d.pcm = pcm;
                d.rate = rate;
                d.channels = ch;
                d.startMs = firstPtsUs >= 0
                        ? firstPtsUs / 1000 : seekFromMs;
                return d;
            } finally {
                try {
                    dec.stop();
                } catch (Exception ignored) {}
                try {
                    dec.release();
                } catch (Exception ignored) {}
            }
        } finally {
            try {
                ext.release();
            } catch (Exception ignored) {}
        }
    }

    /**
     * Converts interleaved PCM to stereo float at 44.1kHz
     * (linear resampling, mono duplicated, >2ch takes ch 0-1).
     */
    private float[] toStereo44100(short[] pcm, int srcRate,
                                  int srcCh) {
        int inFrames = pcm.length / srcCh;
        if (inFrames <= 0) return new float[0];
        int outFrames = Math.max(1,
                (int) ((long) inFrames * OUT_RATE
                        / srcRate));
        float[] out = new float[outFrames * OUT_CH];
        for (int i = 0; i < outFrames; i++) {
            double srcPos =
                    (double) i * inFrames / outFrames;
            int p0 = (int) srcPos;
            if (p0 >= inFrames) p0 = inFrames - 1;
            int p1 = Math.min(p0 + 1, inFrames - 1);
            float frac = (float) (srcPos - p0);
            for (int ch = 0; ch < OUT_CH; ch++) {
                int sc = ch < srcCh ? ch : 0;
                float s0 =
                        pcm[p0 * srcCh + sc] / 32768f;
                float s1 =
                        pcm[p1 * srcCh + sc] / 32768f;
                out[i * OUT_CH + ch] =
                        s0 + (s1 - s0) * frac;
            }
        }
        return out;
    }

    /**
     * Encodes the PCM master to AAC and returns the samples
     * plus the encoder output format, so the caller can mux
     * them together with the video in a single pass.
     */
    public AacData encodeAacSamples(float[] master)
            throws Exception {
        MediaCodec enc = MediaCodec.createEncoderByType(
                MediaFormat.MIMETYPE_AUDIO_AAC);
        MediaFormat af = MediaFormat.createAudioFormat(
                MediaFormat.MIMETYPE_AUDIO_AAC, OUT_RATE,
                OUT_CH);
        af.setInteger(MediaFormat.KEY_BIT_RATE, AAC_BITRATE);
        af.setInteger(MediaFormat.KEY_AAC_PROFILE,
                MediaCodecInfo.CodecProfileLevel.AACObjectLC);
        enc.configure(af, null, null,
                MediaCodec.CONFIGURE_FLAG_ENCODE);
        enc.start();

        AacData out = new AacData();
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        int totalFrames = master.length / OUT_CH;
        int offset = 0;
        final int chunk = 4096;
        boolean eosQueued = false;
        boolean eosSeen = false;

        try {
            while (!eosSeen) {
                if (!eosQueued) {
                    int inIdx = enc.dequeueInputBuffer(
                            10000);
                    if (inIdx >= 0) {
                        ByteBuffer ibb =
                                enc.getInputBuffer(inIdx);
                        ibb.clear();
                        // Never write past the input buffer:
                        // capacity varies by device/codec.
                        int capFrames = Math.max(1,
                                ibb.capacity()
                                        / (OUT_CH * 2));
                        int n = Math.min(chunk, Math.min(
                                totalFrames - offset,
                                capFrames));
                        for (int i = 0; i < n; i++) {
                            for (int ch = 0; ch < OUT_CH;
                                 ch++) {
                                float s = master[
                                        (offset + i)
                                                * OUT_CH
                                                + ch];
                                int v = (int)
                                        (s * 32767f);
                                if (v > 32767) v = 32767;
                                else if (v < -32768)
                                    v = -32768;
                                ibb.put((byte)
                                        (v & 0xff));
                                ibb.put((byte)
                                        ((v >> 8)
                                                & 0xff));
                            }
                        }
                        long ptsUs = (long) offset
                                * 1_000_000L / OUT_RATE;
                        int flags = 0;
                        if (offset + n >= totalFrames) {
                            flags = MediaCodec
                                    .BUFFER_FLAG_END_OF_STREAM;
                        }
                        enc.queueInputBuffer(inIdx, 0,
                                n * OUT_CH * 2, ptsUs,
                                flags);
                        offset += n;
                        if (flags != 0) eosQueued = true;
                    }
                }
                int outIdx = enc.dequeueOutputBuffer(info,
                        10000);
                if (outIdx
                        == MediaCodec
                        .INFO_OUTPUT_FORMAT_CHANGED) {
                    out.format = enc.getOutputFormat();
                } else if (outIdx >= 0) {
                    boolean codecConfig = (info.flags
                            & MediaCodec
                            .BUFFER_FLAG_CODEC_CONFIG)
                            != 0;
                    if (!codecConfig && info.size > 0
                            && out.format != null) {
                        ByteBuffer obb =
                                enc.getOutputBuffer(outIdx);
                        ByteBuffer copy =
                                ByteBuffer.allocateDirect(
                                        info.size);
                        obb.position(info.offset);
                        obb.limit(info.offset
                                + info.size);
                        copy.put(obb);
                        copy.flip();
                        MediaCodec.BufferInfo ci =
                                new MediaCodec.BufferInfo();
                        ci.set(0, info.size,
                                info.presentationTimeUs,
                                info.flags);
                        out.samples.add(new Sample(copy,
                                ci,
                                info.presentationTimeUs));
                    }
                    enc.releaseOutputBuffer(outIdx, false);
                    if ((info.flags & MediaCodec
                            .BUFFER_FLAG_END_OF_STREAM)
                            != 0) {
                        eosSeen = true;
                    }
                }
            }
            if (out.format == null) {
                throw new Exception(
                        "audio encoder never started");
            }
            return out;
        } finally {
            try {
                enc.stop();
            } catch (Exception ignored) {}
            try {
                enc.release();
            } catch (Exception ignored) {}
        }
    }

    private static String shortName(String src) {
        if (src == null || src.isEmpty()) return "(no file)";
        int slash = src.lastIndexOf('/');
        return slash >= 0 ? src.substring(slash + 1) : src;
    }
}
