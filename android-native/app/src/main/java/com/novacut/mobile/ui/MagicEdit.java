package com.novacut.mobile.ui;

import android.content.Context;
import android.media.MediaMetadataRetriever;

import com.novacut.mobile.audio.MusicGen;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.TextLayer;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * Magic Edit: turns a handful of photos and videos into a finished, paced video in one tap.
 * Each style decides the pacing, transitions, color look, title animation and music mood.
 */
public final class MagicEdit {

    /** One Magic Edit style (also shown to the user as a template). */
    public static final class Style {
        public final String id, emoji;
        final String[] names, descs;      // en, he, es, fr, de
        final long paceMs;                // how long each clip stays on screen
        final String[] transitions;
        final long transitionMs;
        final String filter;
        final float brightness, contrast, saturation, warmth;
        final String musicMood;
        final String titleAnim;
        final int accent;                 // tile color

        Style(String id, String emoji, String[] names, String[] descs, long paceMs, String[] transitions,
              long transitionMs, String filter, float brightness, float contrast, float saturation,
              float warmth, String musicMood, String titleAnim, int accent) {
            this.id = id;
            this.emoji = emoji;
            this.names = names;
            this.descs = descs;
            this.paceMs = paceMs;
            this.transitions = transitions;
            this.transitionMs = transitionMs;
            this.filter = filter;
            this.brightness = brightness;
            this.contrast = contrast;
            this.saturation = saturation;
            this.warmth = warmth;
            this.musicMood = musicMood;
            this.titleAnim = titleAnim;
            this.accent = accent;
        }

        public String name(Context ctx) {
            return I18n.t(ctx, names[0], names[1], names[2], names[3], names[4]);
        }

        public String desc(Context ctx) {
            return I18n.t(ctx, descs[0], descs[1], descs[2], descs[3], descs[4]);
        }

        public int accent() {
            return accent;
        }
    }

    public static final Style[] STYLES = {
            new Style("energetic", "\u26A1",
                    new String[]{"Energetic", "\u05D0\u05E0\u05E8\u05D2\u05D8\u05D9", "Energ\u00E9tico", "\u00C9nergique", "Energisch"},
                    new String[]{"Fast cuts, punchy color, upbeat beat", "\u05D7\u05D9\u05EA\u05D5\u05DB\u05D9\u05DD \u05DE\u05D4\u05D9\u05E8\u05D9\u05DD, \u05E6\u05D1\u05E2\u05D9\u05DD \u05D7\u05D6\u05E7\u05D9\u05DD, \u05E7\u05E6\u05D1 \u05E7\u05E6\u05D1\u05D9",
                            "Cortes r\u00E1pidos y ritmo alegre", "Coupes rapides et rythme entra\u00EEnant", "Schnelle Schnitte, kr\u00E4ftige Farben"},
                    1600, new String[]{"zoom", "glitch", "slide", "zoom"}, 350,
                    "vivid", 0.02f, 1.05f, 1.05f, 0f, "upbeat", "pop", 0xFFFF4F9A),
            new Style("cinematic", "\uD83C\uDFAC",
                    new String[]{"Cinematic", "\u05E7\u05D5\u05DC\u05E0\u05D5\u05E2\u05D9", "Cinem\u00E1tico", "Cin\u00E9matique", "Filmisch"},
                    new String[]{"Slow fades, warm film look, epic music", "\u05DE\u05E2\u05D1\u05E8\u05D9\u05DD \u05E8\u05DB\u05D9\u05DD, \u05DE\u05E8\u05D0\u05D4 \u05E7\u05D5\u05DC\u05E0\u05D5\u05E2\u05D9 \u05D7\u05DD, \u05DE\u05D5\u05D6\u05D9\u05E7\u05D4 \u05D3\u05E8\u05DE\u05D8\u05D9\u05EA",
                            "Fundidos lentos y look de cine", "Fondus lents et look cin\u00E9ma", "Weiche Blenden, warmer Filmlook"},
                    3200, new String[]{"fade"}, 900,
                    "warm", -0.10f, 1.1f, 0.9f, 0.2f, "dramatic", "fade", 0xFFFF8A3D),
            new Style("calm", "\uD83C\uDF3F",
                    new String[]{"Calm", "\u05E8\u05D2\u05D5\u05E2", "Tranquilo", "Calme", "Ruhig"},
                    new String[]{"Gentle pacing, natural color, soft music", "\u05E7\u05E6\u05D1 \u05E8\u05D2\u05D5\u05E2, \u05E6\u05D1\u05E2\u05D9\u05DD \u05D8\u05D1\u05E2\u05D9\u05D9\u05DD, \u05DE\u05D5\u05D6\u05D9\u05E7\u05D4 \u05E9\u05E7\u05D8\u05D4",
                            "Ritmo suave y color natural", "Rythme doux et couleurs naturelles", "Sanftes Tempo, nat\u00FCrliche Farben"},
                    4000, new String[]{"fade", "wipe"}, 1000,
                    "none", 0.02f, 1.0f, 1.05f, 0.05f, "calm", "slide-up", 0xFF22C55E),
            new Style("memories", "\uD83D\uDCFC",
                    new String[]{"Memories", "\u05D6\u05D9\u05DB\u05E8\u05D5\u05E0\u05D5\u05EA", "Recuerdos", "Souvenirs", "Erinnerungen"},
                    new String[]{"Nostalgic 8mm film, warm and soft", "\u05E4\u05D9\u05DC\u05DD 8 \u05DE\"\u05DE \u05E0\u05D5\u05E1\u05D8\u05DC\u05D2\u05D9, \u05D7\u05DD \u05D5\u05E8\u05DA",
                            "Pel\u00EDcula 8mm nost\u00E1lgica", "Film 8 mm nostalgique", "Nostalgischer 8-mm-Film"},
                    3000, new String[]{"fade", "slide"}, 700,
                    "film8mm", 0f, 1.0f, 0.9f, 0.15f, "calm", "typewriter", 0xFF7C5CFF),
    };

    private MagicEdit() {
    }

    /** Planned on-screen length of each clip, so music can be made before the project is built. */
    public static long plannedDuration(List<Clip> clips, Style s) {
        long total = 0;
        for (Clip c : clips) total += segmentLength(c, s);
        return total;
    }

    private static long segmentLength(Clip c, Style s) {
        long pace = s.paceMs;
        if ("video".equals(c.type) && c.durationMs > 0) return Math.max(800, Math.min(pace, c.durationMs));
        return pace;
    }

    /**
     * Generates enough music for {@code totalMs}, looping the generated piece as needed.
     * Slow: call it off the UI thread. Returns an empty list if music could not be made.
     */
    public static List<AudioClip> makeMusic(Context ctx, Style s, long totalMs, long startMs) {
        List<AudioClip> out = new ArrayList<>();
        try {
            File f = MusicGen.make(ctx, s.musicMood);
            long len = probeDuration(f.getAbsolutePath());
            if (len <= 0) return out;
            long at = 0;
            while (at < totalMs) {
                AudioClip a = new AudioClip();
                a.type = "music";
                a.src = f.getAbsolutePath();
                a.name = s.names[0] + " music";
                a.startMs = startMs + at;
                a.durationMs = Math.min(len, totalMs - at);
                a.volume = 0.8f;
                out.add(a);
                at += a.durationMs;
            }
            if (!out.isEmpty()) {
                out.get(0).fadeInMs = 400;
                out.get(out.size() - 1).fadeOutMs = Math.min(1500, out.get(out.size() - 1).durationMs);
            }
        } catch (Exception ignored) {
            out.clear();
        }
        return out;
    }

    /** Appends the clips to the project as a styled montage with a title and music. */
    public static void apply(Project p, List<Clip> clips, List<AudioClip> music, Style s, String title) {
        long start = p.clipsEnd();
        int i = 0;
        for (Clip c : clips) {
            long seg = segmentLength(c, s);
            if ("video".equals(c.type) && c.durationMs > seg) {
                // Use a lively part of the video: a quarter of the way in.
                c.srcStartMs = Math.max(0, (c.durationMs - seg) / 4);
            }
            c.durationMs = seg;
            c.transitionIn = (start == 0 && i == 0) ? "none" : s.transitions[i % s.transitions.length];
            c.transitionMs = Math.min(s.transitionMs, seg / 2);
            c.filter = s.filter;
            c.brightness = s.brightness;
            c.contrast = s.contrast;
            c.saturation = s.saturation;
            c.warmth = s.warmth;
            p.appendClip(c);
            i++;
        }
        // Title over the opening clip.
        if (title != null && !title.trim().isEmpty()) {
            TextLayer t = new TextLayer();
            t.text = title.trim();
            t.startMs = start;
            t.durationMs = Math.min(2800, Math.max(1500, p.clipsEnd() - start));
            t.posX = 0.5f;
            t.posY = 0.45f;
            t.sizeSp = 40f;
            t.color = 0xFFFFFFFF;
            t.bgColor = 0x66000000;
            t.animIn = s.titleAnim;
            t.animOut = "fade";
            p.textLayers.add(t);
        }
        if (music != null) p.audioTracks.addAll(music);
        // Mixed portrait/landscape media looks best on a blurred backdrop.
        if (p.canvasMode == null || "fit".equals(p.canvasMode)) p.canvasMode = "blur";
    }

    private static long probeDuration(String path) {
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(path);
            String d = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            return d != null ? Long.parseLong(d) : 0;
        } catch (Exception e) {
            return 0;
        } finally {
            try {
                r.release();
            } catch (Exception ignored) {
            }
        }
    }
}
