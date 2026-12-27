package com.novacut.mobile.audio;

import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.util.Log;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.ShortBuffer;
import java.nio.channels.FileChannel;
import java.util.ArrayList;
import java.util.BitSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.concurrent.locks.ReentrantLock;

/**
 * The sound of media files, decoded to 44.1 kHz stereo and kept in the cache folder.
 *
 * Every sound is decoded once, a few seconds at a time and only as far as it is used. After that
 * any moment can be read at once, so playback starts right after an edit, and a long project
 * needs no more memory than a short one.
 */
public final class SoundFiles {

    public static final int RATE = 44100;
    private static final String TAG = "NovaCutSound";
    /** Sound is decoded and stored in parts of this many frames. */
    static final int PART = 4 * RATE;
    private static final int FRAME_BYTES = 4;
    private static final long MAX_BYTES = 600L * 1024 * 1024;
    private static final int MAX_OPEN_DECODERS = 4;
    private static final long STALL_NS = 4_000_000_000L;
    private static final long RETRY_NS = 3_000_000_000L;

    private static File dir;
    private static int nextFile;
    /** Least recently used first. */
    private static final LinkedHashMap<String, Sound> SOUNDS = new LinkedHashMap<>(16, 0.75f, true);

    private SoundFiles() {}

    /** Call once when the app starts. Clears what an earlier run left behind. */
    public static synchronized void init(File cacheDir) {
        dir = new File(cacheDir, "sound");
        BuiltIn.dir = new File(cacheDir, "studio");
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) f.delete();
    }

    /** Fills {@code out} with {@code n} stereo frames (-1..1); outside the sound it is silent. */
    public static void read(String path, long from, int n, float[] out) throws IOException {
        java.util.Arrays.fill(out, 0, n * 2, 0f);
        Sound s = sound(path);
        int skip = (int) Math.max(0, Math.min(n, -from));
        if (skip < n) s.read(from + skip, n - skip, out, skip);
    }

    /** The same for a sound that starts again at its end, after {@code length} frames. */
    public static void readLoop(String path, long from, int n, float[] out, long length) throws IOException {
        java.util.Arrays.fill(out, 0, n * 2, 0f);
        Sound s = sound(path);
        for (int i = 0; i < n; ) {
            long at = (from + i) % length;
            int count = (int) Math.min(n - i, length - at);
            s.read(at, count, out, i);
            i += count;
        }
    }

    /** Decodes the part of the sound around this frame, if it isn't yet. Returns false past its end. */
    public static boolean prepare(String path, long frame) throws IOException {
        Sound s = sound(path);
        return s.ready((int) (Math.max(0, frame) / PART));
    }

    /** Length in frames as the file states it, or 0 when it has no sound. */
    public static long length(String path) throws IOException {
        return BuiltIn.is(path) ? BuiltIn.frames(path) : sound(path).length();
    }

    /** The loudest moment (0..1) of every {@code stepMs} from {@code fromMs}, for {@code durMs} or to the end. */
    public static float[] peaks(String path, long fromMs, long durMs, int stepMs) throws IOException {
        long from = fromMs * RATE / 1000;
        int step = RATE * stepMs / 1000;
        float[] peaks = new float[64];
        int count = 0;
        float[] part = new float[step * 2];
        for (long at = from; durMs <= 0 || at < from + durMs * RATE / 1000; at += step) {
            if (!prepare(path, at)) break;
            read(path, at, step, part);
            float peak = 0;
            for (float v : part) peak = Math.max(peak, Math.abs(v));
            if (count == peaks.length) peaks = java.util.Arrays.copyOf(peaks, count * 2);
            peaks[count++] = peak;
        }
        return java.util.Arrays.copyOf(peaks, count);
    }

    /** Lets go of the decoders; what is decoded stays. */
    public static void closeDecoders() {
        List<Sound> all;
        synchronized (SoundFiles.class) {
            all = new ArrayList<>(SOUNDS.values());
        }
        for (Sound s : all) s.closeDecoder();
    }

    private static Sound sound(String path) throws IOException {
        return soundOf(BuiltIn.is(path) ? BuiltIn.file(path).getPath() : path); // made before anything waits for it
    }

    private static synchronized Sound soundOf(String path) {
        File f = new File(path);
        String key = path + "|" + f.length() + "|" + f.lastModified();
        Sound s = SOUNDS.get(key);
        if (s == null) {
            if (dir == null) dir = new File(System.getProperty("java.io.tmpdir"), "sound");
            dir.mkdirs();
            s = new Sound(path, new File(dir, "s" + nextFile++ + ".pcm"));
            SOUNDS.put(key, s);
        }
        return s;
    }

    /** Makes room, starting with the sounds that were not used for the longest time. */
    private static synchronized void tidy(Sound current) {
        long bytes = 0;
        int open = 0;
        for (Sound s : SOUNDS.values()) {
            bytes += s.bytes;
            if (s.decoding) open++;
        }
        for (Iterator<Sound> all = SOUNDS.values().iterator(); all.hasNext(); ) {
            Sound s = all.next();
            // A sound that another thread is busy with is left alone, so two of them never wait for each other.
            if (s == current || !s.lock.tryLock()) continue;
            try {
                if (bytes > MAX_BYTES && s.bytes > 0) {
                    bytes -= s.bytes;
                    s.discard();
                    all.remove();
                } else if (open > MAX_OPEN_DECODERS && s.decoding) {
                    open--;
                    s.closeDecoder();
                }
            } finally {
                s.lock.unlock();
            }
        }
    }

    private static final class Sound {
        private final String path;
        private final File file;
        /**
         * Held while decoding. Fair: a waveform being drawn reads a whole song part by part, and
         * playback has to get its turn in between. Decoded parts are read without it.
         */
        private final ReentrantLock lock = new ReentrantLock(true);
        /** Guarded by this, like the next one. */
        private final BitSet done = new BitSet();
        private FileChannel store;
        /** The first part that doesn't exist, once known. */
        private volatile int endPart = Integer.MAX_VALUE;
        private long length = -1;
        /** Not decodable until then; a phone that is short of decoders may manage a little later. */
        private long brokenUntilNs = System.nanoTime();
        private Decoder decoder;
        volatile boolean decoding;
        volatile long bytes;

        Sound(String path, File file) {
            this.path = path;
            this.file = file;
        }

        void read(long from, int n, float[] out, int outAt) throws IOException {
            ByteBuffer raw = ByteBuffer.allocate(n * FRAME_BYTES).order(ByteOrder.LITTLE_ENDIAN);
            for (int i = 0; i < n; ) {
                int part = (int) ((from + i) / PART);
                int in = (int) ((from + i) % PART);
                int count = Math.min(PART - in, n - i);
                if (ready(part)) {
                    synchronized (this) {
                        if (store != null) {
                            raw.limit((i + count) * FRAME_BYTES).position(i * FRAME_BYTES);
                            long at = ((long) part * PART + in) * FRAME_BYTES;
                            while (raw.hasRemaining()) {
                                int got = store.read(raw, at);
                                if (got < 0) break;
                                at += got;
                            }
                        }
                    }
                }
                i += count;
            }
            raw.clear();
            ShortBuffer pcm = raw.asShortBuffer();
            for (int i = 0; i < n * 2; i++) out[outAt * 2 + i] = pcm.get(i) / 32768f;
        }

        private synchronized boolean isDone(int part) {
            return done.get(part);
        }

        /** Makes sure a part is decoded; false when the sound doesn't reach it. */
        boolean ready(int part) throws IOException {
            if (isDone(part)) return true;
            if (part >= endPart) return false;
            lock.lock();
            try {
                while (!isDone(part)) {
                    if (broken() || part >= endPart) return false;
                    decodeOne(part);
                }
                return true;
            } finally {
                lock.unlock();
            }
        }

        long length() {
            lock.lock();
            try {
                if (length < 0) {
                    if (open()) length = decoder.length;
                    else if (endPart == 0) length = 0;
                }
                return Math.max(0, length);
            } finally {
                lock.unlock();
            }
        }

        private boolean broken() {
            return System.nanoTime() - brokenUntilNs < 0;
        }

        private void breakDown() {
            brokenUntilNs = System.nanoTime() + RETRY_NS;
        }

        private boolean open() {
            if (decoder != null) return true;
            if (broken()) return false;
            try {
                decoder = new Decoder(path);
                decoding = true;
            } catch (NoSoundException e) {
                endPart = 0;
                return false;
            } catch (Exception e) {
                Log.w(TAG, "can't read the sound of " + path, e);
                breakDown();
                return false;
            }
            tidy(this);
            return true;
        }

        /** Decodes the wanted part, or, in a file that can only be read in order, the next one before it. */
        private void decodeOne(int wanted) throws IOException {
            if (!open()) return;
            short[] pcm = new short[PART * 2];
            int part;
            boolean more;
            try {
                part = decoder.moveTo(wanted);
                more = decoder.readPart(pcm);
            } catch (Exception e) {
                Log.w(TAG, "decoding failed: " + path, e);
                breakDown();
                closeDecoder();
                return;
            }
            if (!more && decoder.lastPartFrames == 0) {
                endPart = Math.min(endPart, part);
            } else if (!isDone(part)) {
                ByteBuffer raw = ByteBuffer.allocate(PART * FRAME_BYTES).order(ByteOrder.LITTLE_ENDIAN);
                raw.asShortBuffer().put(pcm);
                synchronized (this) {
                    if (store == null) store = new RandomAccessFile(file, "rw").getChannel();
                    long at = (long) part * PART * FRAME_BYTES;
                    while (raw.hasRemaining()) at += store.write(raw, at);
                    done.set(part);
                }
                bytes += raw.capacity();
                if (!more) endPart = Math.min(endPart, part + 1);
            }
            if (!more) closeDecoder();
            tidy(this);
        }

        void closeDecoder() {
            lock.lock();
            try {
                if (decoder != null) decoder.close();
                decoder = null;
                decoding = false;
            } finally {
                lock.unlock();
            }
        }

        void discard() {
            closeDecoder();
            synchronized (this) {
                try {
                    if (store != null) store.close();
                } catch (IOException ignored) {
                }
                store = null;
                done.clear();
            }
            bytes = 0;
            file.delete();
        }
    }

    private static final class NoSoundException extends Exception {
    }

    /** Reads one file part after part. */
    private static final class Decoder {
        private final MediaExtractor ext = new MediaExtractor();
        private final MediaCodec codec;
        private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        private final Resampler out = new Resampler();
        /** Only videos can be entered in the middle: in an MP3 the place after a jump is a guess. */
        private final boolean canJump;
        final long length;
        int nextPart;
        int lastPartFrames;
        private boolean inputDone, outputDone, floats;
        private int rate, channels;

        Decoder(String path) throws Exception {
            MediaCodec made = null;
            try {
                ext.setDataSource(path);
                MediaFormat sound = null;
                boolean video = false;
                int track = -1;
                for (int i = 0; i < ext.getTrackCount(); i++) {
                    MediaFormat f = ext.getTrackFormat(i);
                    String mime = f.getString(MediaFormat.KEY_MIME);
                    if (mime == null) continue;
                    if (mime.startsWith("video/")) video = true;
                    if (sound == null && mime.startsWith("audio/")) {
                        sound = f;
                        track = i;
                    }
                }
                if (sound == null) throw new NoSoundException();
                canJump = video;
                rate = sound.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                channels = sound.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                length = sound.containsKey(MediaFormat.KEY_DURATION)
                        ? sound.getLong(MediaFormat.KEY_DURATION) * RATE / 1_000_000L : Long.MAX_VALUE / 4;
                ext.selectTrack(track);
                made = MediaCodec.createDecoderByType(sound.getString(MediaFormat.KEY_MIME));
                made.configure(sound, null, null, 0);
                made.start();
                codec = made;
            } catch (Exception e) {
                if (made != null) made.release();
                ext.release();
                throw e;
            }
        }

        /** Goes to a part, or as near before it as the file allows. Returns the part that comes next. */
        int moveTo(int part) {
            boolean ahead = part >= nextPart && part <= nextPart + (canJump ? 1 : Integer.MAX_VALUE / 2);
            if (!ahead) {
                nextPart = canJump ? part : 0;
                // Start a little early: a decoder needs a moment to get the sound right.
                ext.seekTo(Math.max(0, nextPart * (long) PART * 1_000_000L / RATE - 100_000L),
                        MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
                codec.flush();
                inputDone = false;
                outputDone = false;
                out.restart();
            }
            return nextPart;
        }

        /** Fills a part. Returns false when the sound ends in it. */
        boolean readPart(short[] pcm) throws IOException {
            long from = nextPart * (long) PART;
            out.begin(pcm, from);
            long giveUp = System.nanoTime() + STALL_NS;
            while (!out.full() && !outputDone) {
                if (System.nanoTime() > giveUp) throw new IOException("decoder stalled");
                while (!inputDone) {
                    int i = codec.dequeueInputBuffer(0);
                    if (i < 0) break;
                    ByteBuffer b = codec.getInputBuffer(i);
                    int n = b == null ? -1 : ext.readSampleData(b, 0);
                    if (n < 0) {
                        codec.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                        inputDone = true;
                    } else {
                        codec.queueInputBuffer(i, 0, n, ext.getSampleTime(), 0);
                        ext.advance();
                    }
                }
                int o = codec.dequeueOutputBuffer(info, 5000);
                if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    // The decoder knows better than the file: HE-AAC plays at twice the stated rate.
                    MediaFormat f = codec.getOutputFormat();
                    rate = f.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    channels = f.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    floats = f.containsKey(MediaFormat.KEY_PCM_ENCODING)
                            && f.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT;
                }
                if (o < 0) continue;
                giveUp = System.nanoTime() + STALL_NS;
                ByteBuffer b = codec.getOutputBuffer(o);
                if (info.size > 0 && b != null) {
                    b.position(info.offset).limit(info.offset + info.size);
                    out.add(samples(b.order(ByteOrder.LITTLE_ENDIAN)), channels, rate, info.presentationTimeUs);
                }
                codec.releaseOutputBuffer(o, false);
                if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outputDone = true;
            }
            lastPartFrames = out.written(from);
            nextPart++;
            return out.full();
        }

        private float[] samples(ByteBuffer b) {
            float[] s;
            if (floats) {
                s = new float[b.remaining() / 4];
                b.asFloatBuffer().get(s);
            } else {
                ShortBuffer in = b.asShortBuffer();
                s = new float[in.remaining()];
                for (int i = 0; i < s.length; i++) s[i] = in.get(i) / 32768f;
            }
            return s;
        }

        void close() {
            try {
                codec.stop();
            } catch (Exception ignored) {
            }
            codec.release();
            ext.release();
        }
    }

    /** Writes decoded sound of any rate and channel count into parts of 44.1 kHz stereo. */
    static final class Resampler {
        /** Decoded sound that is still needed; the first frame of it is source frame {@link #base}. */
        private float[] left = new float[0], right = new float[0];
        private long base = -1;
        private double step = 1;
        private short[] target;
        private long partFrom, next;

        /** The next sound comes from another place in the file. */
        void restart() {
            left = right = new float[0];
            base = -1;
        }

        void begin(short[] pcm, long from) {
            target = pcm;
            partFrom = from;
            next = from;
            write();
        }

        boolean full() {
            return next >= partFrom + target.length / 2;
        }

        int written(long from) {
            return (int) (next - from);
        }

        void add(float[] in, int channels, int rate, long atUs) {
            int n = in.length / Math.max(1, channels);
            if (n == 0) return;
            if (base < 0) {
                base = Math.max(0, Math.round(atUs * (double) rate / 1e6));
                step = (double) rate / RATE;
                // Sound that starts later than its picture is silent until then.
                long firstOut = (long) Math.ceil(base / step);
                if (firstOut > next) next = Math.min(firstOut, partFrom + target.length / 2);
            }
            int old = left.length;
            left = java.util.Arrays.copyOf(left, old + n);
            right = java.util.Arrays.copyOf(right, old + n);
            for (int i = 0; i < n; i++) {
                float l = in[i * channels], r = channels > 1 ? in[i * channels + 1] : l;
                if (channels >= 6) {
                    // Surround sound keeps speech in the middle channel.
                    float c = in[i * channels + 2] * 0.707f;
                    l = (l + c + in[i * channels + 4] * 0.707f) * 0.5f;
                    r = (r + c + in[i * channels + 5] * 0.707f) * 0.5f;
                }
                left[old + i] = l;
                right[old + i] = r;
            }
            write();
        }

        private void write() {
            if (base < 0) return;
            long end = partFrom + target.length / 2;
            while (next < end) {
                double at = next * step - base;
                int i = (int) Math.floor(at);
                if (i + 1 >= left.length) break;
                if (i >= 0) {
                    float f = (float) (at - i);
                    int o = (int) (next - partFrom) * 2;
                    target[o] = toShort(left[i] + (left[i + 1] - left[i]) * f);
                    target[o + 1] = toShort(right[i] + (right[i + 1] - right[i]) * f);
                }
                next++;
            }
            int used = (int) Math.max(0, Math.min(left.length, Math.floor(next * step - base)));
            if (used > 0) {
                left = java.util.Arrays.copyOfRange(left, used, left.length);
                right = java.util.Arrays.copyOfRange(right, used, right.length);
                base += used;
            }
        }

        private static short toShort(float v) {
            return (short) Math.max(-32768, Math.min(32767, Math.round(v * 32768f)));
        }
    }
}
