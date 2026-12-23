package com.novacut.mobile.audio;

/**
 * Plays sound faster or slower at its own pitch.
 *
 * Short slices are taken from the source at the new pace, each from the spot near its place that
 * continues the slice before it most smoothly, and faded into each other (WSOLA).
 */
public final class TimeStretch {

    /** Sound that can be read from any moment; frames outside it are silent. */
    public interface Source {
        /** Fills {@code out} with {@code n} stereo frames starting at {@code from}. */
        void read(long from, int n, float[] out) throws Exception;
    }

    private static final int HOP = SoundFiles.RATE / 50;
    private static final int SEARCH = SoundFiles.RATE / 100;
    private static final float[] FADE = new float[HOP];

    static {
        for (int i = 0; i < HOP; i++) FADE[i] = (float) (0.5 - 0.5 * Math.cos(Math.PI * (i + 0.5) / HOP));
    }

    private final Source source;
    private final long start;
    private final double speed;

    private final float[] slice = new float[HOP * 2];
    private final float[] before = new float[HOP * 2];
    private final float[] near = new float[(HOP + 2 * SEARCH) * 2];
    /** Which slice is in {@link #slice}; the one after it continues from {@link #last}. */
    private long sliceNo = -2;
    private long last;

    /** @param start source frame at the start of the stretched sound */
    public TimeStretch(Source source, long start, double speed) {
        this.source = source;
        this.start = start;
        this.speed = speed;
    }

    /** Fills {@code out} with {@code n} stereo frames of the stretched sound. */
    public void read(long from, int n, float[] out) throws Exception {
        for (int done = 0; done < n; ) {
            long at = from + done;
            long no = at / HOP;
            if (no != sliceNo) make(no);
            int in = (int) (at - no * HOP);
            int count = Math.min(HOP - in, n - done);
            System.arraycopy(slice, in * 2, out, done * 2, count * 2);
            done += count;
        }
    }

    private void make(long no) throws Exception {
        long want = start + Math.round(no * HOP * speed);
        if (no != sliceNo + 1) {
            // The first slice, or a jump to another moment: nothing to continue from.
            source.read(want, HOP, slice);
            last = want;
        } else {
            source.read(last + HOP, HOP, before);
            source.read(want - SEARCH, HOP + 2 * SEARCH, near);
            int shift = bestMatch();
            for (int i = 0; i < HOP; i++) {
                for (int ch = 0; ch < 2; ch++) {
                    float old = before[i * 2 + ch];
                    slice[i * 2 + ch] = old + (near[(shift + i) * 2 + ch] - old) * FADE[i];
                }
            }
            last = want - SEARCH + shift;
        }
        sliceNo = no;
    }

    /** Where in {@link #near} the sound is most like what would have come next. */
    private int bestMatch() {
        int best = SEARCH;
        double bestScore = 0;
        for (int shift = 0; shift <= 2 * SEARCH; shift += 2) {
            float sum = 0, energy = 1e-6f;
            for (int i = 0; i < HOP; i += 4) {
                float s = near[(shift + i) * 2] + near[(shift + i) * 2 + 1];
                sum += s * (before[i * 2] + before[i * 2 + 1]);
                energy += s * s;
            }
            double score = sum / Math.sqrt(energy);
            if (score > bestScore) {
                bestScore = score;
                best = shift;
            }
        }
        return best;
    }
}
