package com.novacut.mobile.export;

import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.util.Log;

import com.novacut.mobile.audio.BuiltIn;
import com.novacut.mobile.audio.SoundFiles;
import com.novacut.mobile.audio.TimeStretch;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;

import java.io.File;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.function.BooleanSupplier;

/**
 * The soundtrack of a project: every sound at its place, with volume, fades and speed. A sound that is
 * shorter than its place starts again, and one that is asked to makes room for whoever speaks.
 *
 * Any moment can be mixed on its own, so playback and export hear exactly the same
 * without holding the whole soundtrack in memory. One mixer is for one thread.
 */
public class AudioMixer {

    private static final String TAG = "NovaCutAudio";
    private static final int OUT_RATE = SoundFiles.RATE;
    private static final int OUT_CH = 2;
    private static final int AAC_BITRATE = 128_000;
    /** How much is left of a sound that makes room, with ramps so the dip is not abrupt. */
    private static final float DUCK = 0.25f;
    private static final float DUCK_STEP = (1f - DUCK) / (OUT_RATE * 350 / 1000);

    /** One sound on the timeline. All times are in frames. */
    static final class Voice {
        String src;
        long from, to, srcFrom, fadeIn, fadeOut;
        /** Length of a sound that is shorter than its place, or 0. */
        long loop;
        double speed = 1;
        float volume;
        boolean ducks;
        TimeStretch stretch;
    }

    private final int totalFrames;
    final List<Voice> voices = new ArrayList<>();
    /** Moments with a voice-over, or a video that is heard, as {from, to} in frames; and whose they are. */
    private final List<long[]> speech = new ArrayList<>();
    private final List<Voice> speakers = new ArrayList<>();
    private float[] part = new float[0];

    /** Lists the sounds; reads only how long the files are. */
    public AudioMixer(Project p, long durMs) {
        totalFrames = (int) (durMs * OUT_RATE / 1000L);
        boolean anySolo = false;
        for (AudioClip a : p.audioTracks) if (a != null && !a.muted && a.solo) anySolo = true;
        for (AudioClip a : p.audioTracks) {
            if (a == null || a.muted || a.volume <= 0) continue;
            boolean silent = (anySolo && !a.solo) || a.src == null || a.src.isEmpty();
            Voice v = silent ? null : add(a.src, a.startMs, a.durationMs, a.srcOffsetMs, a.volume, 1, true);
            if ("voice".equals(a.type) || "tts".equals(a.type)) {
                long from = frames(a.startMs);
                speech.add(new long[]{from, a.durationMs > 0 ? from + frames(a.durationMs) : totalFrames});
                speakers.add(v);
            }
            if (v == null) continue;
            v.fadeIn = frames(a.fadeInMs);
            v.fadeOut = frames(a.fadeOutMs);
            v.ducks = a.duck;
        }
        if (anySolo) return;
        for (Clip c : p.clips) {
            if (clipAudioQualifies(c)) {
                speech.add(new long[]{frames(c.startMs), frames(c.endMs())});
                speakers.add(null);
                add(c.src, c.startMs, c.durationMs, c.srcStartMs, c.volume, c.speed > 0 ? c.speed : 1, false);
            }
        }
    }

    private Voice add(String src, long startMs, long durMs, long srcMs, float volume, double speed, boolean loops) {
        Voice v = new Voice();
        v.src = src;
        v.speed = Math.abs(speed - 1) < 0.001 ? 1 : speed;
        v.volume = volume;
        v.from = frames(startMs);
        v.srcFrom = frames(srcMs);
        long left;
        try {
            long all = SoundFiles.length(src);
            left = all - v.srcFrom;
            if (loops && all > OUT_RATE / 20 && frames(durMs) > left) {
                v.loop = all;
                left = Long.MAX_VALUE / 4;
            }
        } catch (Exception e) {
            Log.w(TAG, "skipping sound: " + src, e);
            return null;
        }
        long length = (long) (left / v.speed);
        if (durMs > 0) length = Math.min(length, frames(durMs));
        v.to = Math.min(totalFrames, v.from + length);
        if (v.to <= v.from) return null;
        if (v.speed != 1) {
            v.stretch = new TimeStretch((from, n, out) -> SoundFiles.read(src, from, n, out), v.srcFrom, v.speed);
        }
        voices.add(v);
        return v;
    }

    private static long frames(long ms) {
        return Math.max(0, ms) * OUT_RATE / 1000L;
    }

    public int totalFrames() {
        return totalFrames;
    }

    /** Mixes {@code n} stereo frames starting at {@code from}. */
    public void read(long from, int n, float[] out) {
        java.util.Arrays.fill(out, 0, n * OUT_CH, 0f);
        if (part.length < n * OUT_CH) part = new float[n * OUT_CH];
        for (Voice v : voices) {
            long start = Math.max(from, v.from), end = Math.min(from + n, v.to);
            if (end <= start) continue;
            int count = (int) (end - start);
            long local = start - v.from;
            try {
                if (v.stretch != null) v.stretch.read(local, count, part);
                else if (v.loop > 0) SoundFiles.readLoop(v.src, v.srcFrom + local, count, part, v.loop);
                else SoundFiles.read(v.src, v.srcFrom + local, count, part);
            } catch (Exception e) {
                Log.w(TAG, "skipping sound: " + v.src, e);
                continue;
            }
            int at = (int) (start - from);
            for (int i = 0; i < count; i++) {
                float gain = v.volume;
                if (local + i < v.fadeIn) gain *= (float) (local + i) / v.fadeIn;
                long rest = v.to - start - i;
                if (rest <= v.fadeOut) gain *= (float) (rest - 1) / v.fadeOut;
                if (v.ducks) gain *= duck(start + i, v);
                out[(at + i) * 2] += part[i * 2] * gain;
                out[(at + i) * 2 + 1] += part[i * 2 + 1] * gain;
            }
        }
        for (int i = 0; i < n * OUT_CH; i++) out[i] = Math.max(-1f, Math.min(1f, out[i]));
    }

    /** How much of a sound is left at this frame. It doesn't give way to itself. */
    float duck(long frame, Voice own) {
        float level = 1f;
        for (int i = 0; i < speech.size(); i++) {
            if (speakers.get(i) == own) continue;
            long[] s = speech.get(i);
            long away = frame < s[0] ? s[0] - frame : frame >= s[1] ? frame - s[1] + 1 : 0;
            level = Math.min(level, DUCK + away * DUCK_STEP);
        }
        return level;
    }

    /** Decodes ahead whatever is heard in the next {@code n} frames. */
    public void prepare(long from, int n) {
        for (Voice v : voices) {
            long start = Math.max(from, v.from), end = Math.min(from + n, v.to);
            if (end <= start) continue;
            try {
                for (long at : new long[]{start, end}) {
                    long frame = v.srcFrom + (long) ((at - v.from) * v.speed);
                    SoundFiles.prepare(v.src, v.loop > 0 ? frame % v.loop : frame);
                }
            } catch (Exception e) {
                Log.w(TAG, "can't prepare sound: " + v.src, e);
            }
        }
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
                if (BuiltIn.is(a.src)) return true;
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

    /** Whether a clip's own sound is heard. Frozen and reversed clips are silent. */
    static boolean clipAudioQualifies(Clip c) {
        if (c == null) return false;
        if (!"video".equals(c.type)) return false;
        if (c.muted) return false;
        if (c.volume <= 0) return false;
        if (c.reversed) return false;
        if (c.freezeFrame) return false;
        if (c.src == null || c.src.isEmpty()) return false;
        File f = new File(c.src);
        return f.exists() && f.length() > 0;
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
     * Encodes the mix to AAC and returns the samples
     * plus the encoder output format, so the caller can mux
     * them together with the video in a single pass.
     * Null when all of it is silent.
     */
    public AacData encodeAacSamples(BooleanSupplier cancelled)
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
        boolean silent = true;
        float[] mixed = new float[4096 * OUT_CH];
        int offset = 0;
        final int chunk = 4096;
        boolean eosQueued = false;
        boolean eosSeen = false;

        try {
            while (!eosSeen) {
                if (cancelled.getAsBoolean()) throw new Exception("cancelled");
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
                        read(offset, n, mixed);
                        for (int i = 0; i < n; i++) {
                            for (int ch = 0; ch < OUT_CH;
                                 ch++) {
                                float s = mixed[i * OUT_CH + ch];
                                if (s != 0) silent = false;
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
            return silent ? null : out;
        } finally {
            try {
                enc.stop();
            } catch (Exception ignored) {}
            try {
                enc.release();
            } catch (Exception ignored) {}
        }
    }
}
