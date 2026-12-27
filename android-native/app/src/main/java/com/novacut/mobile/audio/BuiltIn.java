package com.novacut.mobile.audio;

import java.io.File;
import java.io.IOException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Sounds that NovaCut makes itself, by names such as "builtin:music:lofi" and "builtin:sfx:pop". The
 * names stand in for a file's path everywhere; the sound is made when it is first needed.
 */
public final class BuiltIn {
    private static final String PREFIX = "builtin:";
    /** Change it when the same notes sound different, so that what older versions made is made again. */
    private static final String VERSION = "-1.wav";

    static File dir;
    private static final Map<String, Object> LOCKS = new ConcurrentHashMap<>();

    private BuiltIn() {
    }

    public static String music(String id) {
        return PREFIX + "music:" + id;
    }

    public static String effect(String id) {
        return PREFIX + "sfx:" + id;
    }

    public static boolean is(String src) {
        return src != null && src.startsWith(PREFIX);
    }

    /** The track or effect of a sound: "lofi" of "builtin:music:lofi". */
    public static String id(String src) {
        return src.substring(src.lastIndexOf(':') + 1);
    }

    public static Synth.Track trackOf(String src) {
        return is(src) && src.startsWith(PREFIX + "music:") ? Synth.track(id(src)) : null;
    }

    private static Synth.Effect effectOf(String src) {
        return is(src) && src.startsWith(PREFIX + "sfx:") ? Synth.effect(id(src)) : null;
    }

    /** How long it is, known without making it; 0 for a name that doesn't exist. */
    public static long ms(String src) {
        Synth.Track t = trackOf(src);
        Synth.Effect e = effectOf(src);
        return t != null ? t.ms() : e != null ? e.ms : 0;
    }

    static long frames(String src) {
        Synth.Track t = trackOf(src);
        return t != null ? Math.round(Synth.BARS * 4 * 60.0 / t.bpm * Synth.RATE) : Math.round(ms(src) / 1000.0 * Synth.RATE);
    }

    /** Its file, made now if it isn't there yet. Takes a moment: not for the UI thread. */
    public static File file(String src) throws IOException {
        if (dir == null) dir = new File(System.getProperty("java.io.tmpdir"), "studio");
        File f = new File(dir, src.substring(PREFIX.length()).replace(':', '_') + VERSION);
        synchronized (LOCKS.computeIfAbsent(src, k -> new Object())) {
            if (f.length() > 0) return f;
            Synth.Track track = trackOf(src);
            Synth.Effect effect = effectOf(src);
            if (track == null && effect == null) throw new IOException("no such sound: " + src);
            dir.mkdirs();
            File half = new File(f.getPath() + ".part");
            try {
                WavWriter.writeStereoWav(half, track != null ? Synth.music(track) : Synth.effect(effect), Synth.RATE);
            } catch (Exception e) {
                half.delete();
                throw new IOException(e);
            }
            if (!half.renameTo(f)) throw new IOException("can't write " + f);
            return f;
        }
    }
}
