package com.novacut.mobile.render;

import android.graphics.Bitmap;
import android.media.Image;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.util.Log;

import java.nio.ByteBuffer;

/**
 * Sequential video frame decoder for preview playback.
 *
 * MediaMetadataRetriever.getFrameAtTime() seeks on every call, which
 * is far too slow for 4K HEVC phone footage. This decodes FORWARD
 * continuously with MediaCodec in buffer mode (getOutputImage, no
 * Surface), which is fast as long as the playhead moves forward.
 * Seeks only when the target jumps backwards.
 *
 * All methods must be called from a single background thread.
 */
public class SeqVideoDecoder {
    private static final String TAG = "SeqVideoDecoder";

    private MediaExtractor ext;
    private MediaCodec dec;
    private MediaCodec.BufferInfo info;
    private String path;
    private int rotation;
    private int maxSize = 960;
    private long lastOutUs = -1;
    /** The newest picture we handed out, and when it starts. */
    private YuvFrame last;
    private long lastAtUs;
    /** The first moment it is right for: before that, the picture before it was on the screen. */
    private long lastFromUs;
    /** The decoder gave us everything up to the end of the file. */
    private boolean ended;
    /** A picture this much older than asked for is still the right one. */
    private static final long EARLY_US = 30000;
    private static final long STALL_NS = 2_000_000_000L;
    private long durationMs;
    private boolean inEos;
    private boolean released;
    /** Decoder proved unusable: stop trying. */
    private boolean broken;

    /** Open a video file. Returns false on failure. */
    public boolean open(String path) {
        release();
        try {
            ext = new MediaExtractor();
            ext.setDataSource(path);
            int track = -1;
            MediaFormat fmt = null;
            String mime = null;
            for (int i = 0; i < ext.getTrackCount(); i++) {
                MediaFormat f = ext.getTrackFormat(i);
                String m = f.getString(MediaFormat.KEY_MIME);
                if (m != null && m.startsWith("video/")) {
                    track = i;
                    fmt = f;
                    mime = m;
                    break;
                }
            }
            if (track < 0 || fmt == null || mime == null) {
                release();
                return false;
            }
            int w = fmt.containsKey(MediaFormat.KEY_WIDTH)
                    ? fmt.getInteger(MediaFormat.KEY_WIDTH)
                    : 0;
            int h = fmt.containsKey(MediaFormat.KEY_HEIGHT)
                    ? fmt.getInteger(MediaFormat.KEY_HEIGHT)
                    : 0;
            if (w <= 0 || h <= 0) {
                release();
                return false;
            }
            rotation = 0;
            try {
                if (fmt.containsKey(
                        MediaFormat.KEY_ROTATION)) {
                    rotation = fmt.getInteger(
                            MediaFormat.KEY_ROTATION);
                }
            } catch (Exception ignored) {
            }
            ext.selectTrack(track);
            // Buffer mode (null surface): frames come back via
            // getOutputImage(). No ImageReader surface needed.
            dec = MediaCodec.createDecoderByType(mime);
            dec.configure(fmt, null, null, 0);
            dec.start();
            info = new MediaCodec.BufferInfo();
            this.path = path;
            durationMs = fmt.containsKey(MediaFormat.KEY_DURATION) ? fmt.getLong(MediaFormat.KEY_DURATION) / 1000 : 0;
            lastOutUs = -1;
            inEos = false;
            released = false;
            broken = false;
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "open failed: " + path, t);
            release();
            return false;
        }
    }

    /** How long the pictures of the file go on, or 0 when it doesn't say. */
    public long getDurationMs() {
        return durationMs;
    }

    public String getPath() {
        return path;
    }

    public boolean isBroken() {
        return broken;
    }

    /** Max output width. 960 for preview, 1920 for export. */
    public void setMaxSize(int maxSize) {
        this.maxSize = Math.max(160, maxSize);
    }

    /** Seek to ms. */
    public void seekTo(long ms) {
        if (released || ext == null || dec == null) return;
        try {
            ext.seekTo(ms * 1000,
                    MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
            dec.flush();
            inEos = false;
            ended = false;
            lastOutUs = -1;
            last = null;
        } catch (Throwable t) {
            Log.w(TAG, "seekTo failed", t);
            broken = true;
        }
    }

    /**
     * Returns a Bitmap of the frame at targetMs, decoding forward
     * as needed. Seeks if the target is behind us. Returns null on
     * failure or timeout. Caller owns the returned Bitmap.
     *
     * @param reuse a bitmap that may be drawn over, or null
     */
    public Bitmap getFrameAt(long targetMs, Bitmap reuse) {
        if (released || broken || dec == null
                || ext == null) {
            return null;
        }
        try {
            YuvFrame frame = getFrameAtInner(targetMs);
            return frame == null ? null : frame.toBitmap(reuse);
        } catch (Throwable t) {
            Log.w(TAG, "getFrameAt failed", t);
            broken = true;
            return null;
        }
    }

    private YuvFrame getFrameAtInner(long targetMs) {
        long targetUs = targetMs * 1000;
        // The picture on screen lasts until the next one. Decoding another one for every call ran
        // ahead of videos with fewer frames than asked for, until it had to jump back.
        if (last != null && lastAtUs >= targetUs - EARLY_US && lastFromUs <= targetUs) {
            return last;
        }
        // Jumped backwards (or far forward): seek.
        if (targetUs < lastOutUs + EARLY_US
                || targetUs > lastOutUs + 5000000) {
            seekTo(targetMs);
            if (broken) return null;
        }
        if (ended) return finalPicture(targetUs);
        // Counts from the last sign of life, so a long way from the previous key frame is no failure.
        long giveUp = System.nanoTime() + STALL_NS;
        while (!released && !broken && System.nanoTime() < giveUp) {
            // Keep the decoder's queue full without waiting: it works while we draw.
            while (!inEos) {
                int inIdx = dec.dequeueInputBuffer(0);
                if (inIdx < 0) break;
                ByteBuffer ibb = dec.getInputBuffer(inIdx);
                int n = ibb == null ? 0 : ext.readSampleData(ibb, 0);
                if (n < 0) {
                    dec.queueInputBuffer(inIdx, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                    inEos = true;
                } else {
                    dec.queueInputBuffer(inIdx, 0, n, ext.getSampleTime(), 0);
                    if (ibb != null) ext.advance();
                }
            }
            int outIdx = dec.dequeueOutputBuffer(info, 5000);
            if (outIdx < 0) continue;
            giveUp = System.nanoTime() + STALL_NS;
            boolean eos = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
            YuvFrame frame = null;
            long beforeUs = lastOutUs;
            try {
                if (info.size > 0) lastOutUs = info.presentationTimeUs;
                if (info.size > 0 && lastOutUs >= targetUs - EARLY_US) {
                    try (Image img = dec.getOutputImage(outIdx)) {
                        if (img != null) frame = convert(img);
                    }
                }
            } finally {
                dec.releaseOutputBuffer(outIdx, false);
            }
            if (frame != null) {
                last = frame;
                lastAtUs = lastOutUs;
                lastFromUs = beforeUs < 0 ? targetUs : beforeUs + EARLY_US + 1;
                return frame;
            }
            if (eos) {
                ended = true;
                return finalPicture(targetUs);
            }
        }
        return null;
    }

    /** Past the last picture of the file: it stays on screen. */
    private YuvFrame finalPicture(long targetUs) {
        return last != null && targetUs - lastAtUs < 300000 ? last : null;
    }

    public void release() {
        released = true;
        if (dec != null) {
            try {
                dec.stop();
            } catch (Throwable ignored) {
            }
            try {
                dec.release();
            } catch (Throwable ignored) {
            }
            dec = null;
        }
        if (ext != null) {
            try {
                ext.release();
            } catch (Throwable ignored) {
            }
            ext = null;
        }
        path = null;
        lastOutUs = -1;
        last = null;
    }

    /** HD videos use other colors than old ones; reading one as the other shifts reds and greens. */
    private boolean isBt709(int height) {
        MediaFormat f = dec.getOutputFormat();
        if (!f.containsKey(MediaFormat.KEY_COLOR_STANDARD)) return height >= 720;
        int standard = f.getInteger(MediaFormat.KEY_COLOR_STANDARD);
        return standard == MediaFormat.COLOR_STANDARD_BT709 || (standard == 0 && height >= 720);
    }

    /** Converts a YUV_420_888 image to an upright picture of at most maxSize pixels across. */
    private YuvFrame convert(Image image) {
        int w = image.getWidth();
        int h = image.getHeight();
        Image.Plane[] planes = image.getPlanes();
        if (w <= 0 || h <= 0 || planes == null || planes.length < 3) return null;
        int sample = 1;
        while (w / sample > maxSize) sample *= 2;
        return YuvFrame.convert(
                new ByteBuffer[]{planes[0].getBuffer(), planes[1].getBuffer(), planes[2].getBuffer()},
                planes[0].getRowStride(), planes[1].getRowStride(), planes[1].getPixelStride(),
                w, h, sample, rotation, isBt709(h), last == null ? null : last.pixels);
    }
}
