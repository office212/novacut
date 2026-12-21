package com.novacut.mobile.export;

import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.media.MediaMuxer;

import com.novacut.mobile.models.Project;

import java.io.File;
import java.nio.ByteBuffer;

/**
 * Exports the project's mixed audio as M4A (AAC).
 */
public class AudioExporter {
    private static final String TAG = "AudioExporter";
    private static final int SAMPLE_RATE = 44100;
    private static final int CHANNELS = 2;
    private static final int BITRATE = 128_000;

    public interface Progress {
        void onProgress(int percent);
    }

    /**
     * Mixes and encodes to M4A. Returns true on success.
     */
    public boolean export(Project project, File out,
                          Progress progress) {
        MediaCodec codec = null;
        MediaMuxer muxer = null;
        try {
            long durMs = project.durationMs();
            if (durMs <= 0) return false;
            if (!AudioMixer.hasAudibleAudio(project)) {
                return false;
            }
            float[] mix = new AudioMixer()
                    .mixPcm(project, durMs);
            if (mix == null || mix.length == 0) {
                return false;
            }
            // Convert float to 16-bit PCM
            int frames = mix.length / CHANNELS;
            short[] pcm = new short[mix.length];
            for (int i = 0; i < mix.length; i++) {
                float v = Math.max(-1f,
                        Math.min(1f, mix[i]));
                pcm[i] = (short) (v * 32767);
            }

            MediaFormat fmt = MediaFormat
                    .createAudioFormat(
                            MediaFormat.MIMETYPE_AUDIO_AAC,
                            SAMPLE_RATE, CHANNELS);
            fmt.setInteger(
                    MediaFormat.KEY_BIT_RATE, BITRATE);
            fmt.setInteger(
                    MediaFormat.KEY_AAC_PROFILE,
                    MediaCodecInfo.CodecProfileLevel
                            .AACObjectLC);
            fmt.setInteger(
                    MediaFormat.KEY_MAX_INPUT_SIZE,
                    16384);
            codec = MediaCodec.createEncoderByType(
                    MediaFormat.MIMETYPE_AUDIO_AAC);
            codec.configure(fmt, null, null,
                    MediaCodec.CONFIGURE_FLAG_ENCODE);
            codec.start();

            muxer = new MediaMuxer(
                    out.getAbsolutePath(),
                    MediaMuxer.OutputFormat
                            .MUXER_OUTPUT_MPEG_4);
            int trackIdx = -1;
            boolean muxerStarted = false;
            MediaCodec.BufferInfo info =
                    new MediaCodec.BufferInfo();
            int offset = 0;
            int totalSamples = pcm.length;
            long ptsUs = 0;
            boolean inputDone = false;
            boolean outputDone = false;

            while (!outputDone) {
                if (!inputDone) {
                    int inIdx = codec.dequeueInputBuffer(
                            10000);
                    if (inIdx >= 0) {
                        ByteBuffer inBuf =
                                codec.getInputBuffer(
                                        inIdx);
                        inBuf.clear();
                        int remaining =
                                totalSamples - offset;
                        int chunk = Math.min(
                                remaining,
                                inBuf.remaining() / 2);
                        for (int i = 0; i < chunk; i++) {
                            inBuf.putShort(
                                    pcm[offset + i]);
                        }
                        offset += chunk;
                        int flags = 0;
                        if (offset >= totalSamples) {
                            flags = MediaCodec
                                    .BUFFER_FLAG_END_OF_STREAM;
                            inputDone = true;
                        }
                        ptsUs = (offset / CHANNELS)
                                * 1_000_000L
                                / SAMPLE_RATE;
                        codec.queueInputBuffer(inIdx, 0,
                                chunk * 2, ptsUs, flags);
                        if (progress != null) {
                            progress.onProgress(
                                    (int) (offset * 100L
                                            / totalSamples
                                            / 2));
                        }
                    }
                }
                int outIdx = codec.dequeueOutputBuffer(
                        info, 10000);
                if (outIdx >= 0) {
                    ByteBuffer outBuf =
                            codec.getOutputBuffer(outIdx);
                    if ((info.flags
                            & MediaCodec
                            .BUFFER_FLAG_CODEC_CONFIG)
                            != 0) {
                        info.size = 0;
                    }
                    if (info.size > 0 && muxerStarted) {
                        outBuf.position(info.offset);
                        outBuf.limit(info.offset
                                + info.size);
                        muxer.writeSampleData(trackIdx,
                                outBuf, info);
                    }
                    codec.releaseOutputBuffer(outIdx,
                            false);
                    if ((info.flags
                            & MediaCodec
                            .BUFFER_FLAG_END_OF_STREAM)
                            != 0) {
                        outputDone = true;
                    }
                } else if (outIdx
                        == MediaCodec
                        .INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat newFmt =
                            codec.getOutputFormat();
                    trackIdx = muxer.addTrack(newFmt);
                    muxer.start();
                    muxerStarted = true;
                }
            }
            if (progress != null) {
                progress.onProgress(100);
            }
            return true;
        } catch (Exception e) {
            android.util.Log.e(TAG, "export failed", e);
            return false;
        } finally {
            try {
                if (codec != null) {
                    codec.stop();
                    codec.release();
                }
            } catch (Exception ignored) {
            }
            try {
                if (muxer != null) {
                    muxer.stop();
                    muxer.release();
                }
            } catch (Exception ignored) {
            }
        }
    }
}
