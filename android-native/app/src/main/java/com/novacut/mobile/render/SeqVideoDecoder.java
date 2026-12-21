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
            lastOutUs = -1;
        } catch (Throwable t) {
            Log.w(TAG, "seekTo failed", t);
            broken = true;
        }
    }

    /**
     * Returns a Bitmap of the frame at targetMs, decoding forward
     * as needed. Seeks if the target is behind us. Returns null on
     * failure or timeout. Caller owns the returned Bitmap.
     */
    public Bitmap getFrameAt(long targetMs) {
        if (released || broken || dec == null
                || ext == null) {
            return null;
        }
        try {
            return getFrameAtInner(targetMs);
        } catch (Throwable t) {
            Log.w(TAG, "getFrameAt failed", t);
            broken = true;
            return null;
        }
    }

    private Bitmap getFrameAtInner(long targetMs) {
        long targetUs = targetMs * 1000;
        // Jumped backwards (or far forward): seek.
        if (targetUs < lastOutUs - 100000
                || targetUs > lastOutUs + 5000000) {
            seekTo(targetMs);
            if (broken) return null;
        }
        Bitmap result = null;
        int tries = 0;
        while (tries++ < 200 && !released && !broken) {
            // Feed input.
            if (!inEos) {
                int inIdx = dec.dequeueInputBuffer(10000);
                if (inIdx >= 0) {
                    ByteBuffer ibb =
                            dec.getInputBuffer(inIdx);
                    if (ibb == null) {
                        dec.queueInputBuffer(inIdx, 0, 0, 0,
                                0);
                    } else {
                        ibb.clear();
                        int n = ext.readSampleData(ibb, 0);
                        if (n < 0) {
                            dec.queueInputBuffer(inIdx, 0, 0,
                                    0, MediaCodec
                                            .BUFFER_FLAG_END_OF_STREAM);
                            inEos = true;
                        } else {
                            dec.queueInputBuffer(inIdx, 0, n,
                                    ext.getSampleTime(), 0);
                            ext.advance();
                        }
                    }
                }
            }
            // Drain output.
            int outIdx = dec.dequeueOutputBuffer(info,
                    10000);
            if (outIdx >= 0) {
                boolean eos = (info.flags & MediaCodec
                        .BUFFER_FLAG_END_OF_STREAM) != 0;
                Image img = null;
                try {
                    img = dec.getOutputImage(outIdx);
                } catch (Exception ignored) {
                }
                if (img != null) {
                    try {
                        long ptsUs =
                                info.presentationTimeUs;
                        lastOutUs = ptsUs;
                        if (ptsUs >= targetUs - 30000) {
                            result = yuvToBitmap(img);
                        }
                    } finally {
                        img.close();
                    }
                    if (result != null) {
                        dec.releaseOutputBuffer(outIdx,
                                false);
                        break;
                    }
                }
                dec.releaseOutputBuffer(outIdx, false);
                if (eos) break;
            } else if (outIdx
                    == MediaCodec.INFO_TRY_AGAIN_LATER) {
                if (inEos) break;
            }
            // Format/size changes need no action in
            // buffer mode.
        }
        return result;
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
    }

    /**
     * Converts a YUV_420_888 image to an ARGB Bitmap,
     * downsampling to at most 960px wide for preview speed.
     */
    private Bitmap yuvToBitmap(Image image) {
        int w = image.getWidth();
        int h = image.getHeight();
        if (w <= 0 || h <= 0) return null;
        Image.Plane[] planes = image.getPlanes();
        if (planes == null || planes.length < 3) return null;
        ByteBuffer yB = planes[0].getBuffer();
        ByteBuffer uB = planes[1].getBuffer();
        ByteBuffer vB = planes[2].getBuffer();
        int yRS = planes[0].getRowStride();
        int uvRS = planes[1].getRowStride();
        int uvPS = planes[1].getPixelStride();
        if (yRS <= 0 || uvRS <= 0 || uvPS <= 0) return null;

        int sample = 1;
        while (w / sample > maxSize) sample *= 2;
        int ow = w / sample;
        int oh = h / sample;
        if (ow <= 0 || oh <= 0) return null;
        int[] rgb = new int[ow * oh];

        byte[] yRow = new byte[yRS];
        byte[] uRow = new byte[uvRS];
        byte[] vRow = new byte[uvRS];
        int out = 0;
        for (int y = 0; y < oh; y++) {
            int sy = y * sample;
            if (sy >= h) break;
            // Clamp to buffer.remaining(): the last UV row
            // is often short by a byte (shared NV12 memory).
            int yOff = sy * yRS;
            int yRem = Math.min(yRS,
                    yB.limit() - yOff);
            if (yRem <= 0) break;
            yB.position(yOff);
            yB.get(yRow, 0, yRem);
            int uvY = sy >> 1;
            int uvOff = uvY * uvRS;
            int uRem = Math.min(uvRS,
                    uB.limit() - uvOff);
            int vRem = Math.min(uvRS,
                    vB.limit() - uvOff);
            if (uRem <= 0 || vRem <= 0) break;
            uB.position(uvOff);
            uB.get(uRow, 0, uRem);
            vB.position(uvOff);
            vB.get(vRow, 0, vRem);
            for (int x = 0; x < ow; x++) {
                int sx = x * sample;
                if (sx >= yRem) break;
                int Y = yRow[sx] & 0xFF;
                int uvx = (sx >> 1) * uvPS;
                int U = (uvx < uRem ? uRow[uvx]
                        : uRow[uRem - 1]) & 0xFF;
                int V = (uvx < vRem ? vRow[uvx]
                        : vRow[vRem - 1]) & 0xFF;
                // ITU-R BT.601, integer math.
                int C = Y - 16;
                int D = U - 128;
                int E = V - 128;
                int R = (298 * C + 409 * E + 128) >> 8;
                int G = (298 * C - 100 * D - 208 * E + 128)
                        >> 8;
                int B = (298 * C + 516 * D + 128) >> 8;
                if (R < 0) R = 0;
                else if (R > 255) R = 255;
                if (G < 0) G = 0;
                else if (G > 255) G = 255;
                if (B < 0) B = 0;
                else if (B > 255) B = 255;
                rgb[out++] = 0xFF000000 | (R << 16)
                        | (G << 8) | B;
            }
        }
        Bitmap bmp = Bitmap.createBitmap(rgb, ow, oh,
                Bitmap.Config.ARGB_8888);
        int rot = ((rotation % 360) + 360) % 360;
        if (rot != 0) {
            android.graphics.Matrix m =
                    new android.graphics.Matrix();
            m.postRotate(rot);
            Bitmap r = Bitmap.createBitmap(bmp, 0, 0,
                    bmp.getWidth(), bmp.getHeight(),
                    m, true);
            if (r != bmp) {
                bmp.recycle();
            }
            return r;
        }
        return bmp;
    }
}
