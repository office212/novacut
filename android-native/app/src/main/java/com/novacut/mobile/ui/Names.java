package com.novacut.mobile.ui;

import android.content.Context;

import com.novacut.mobile.R;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.TextLayer;

import java.util.Locale;

/** What the parts of a project are called on the screen, in the words of the web editor. */
final class Names {
    private Names() {
    }

    static final String[] FILTERS = {"none", "vivid", "warm", "cool", "bw", "sepia", "vignette", "vhs", "film8mm"};
    static final String[] TRANSITIONS = {"none", "fade", "slide", "zoom", "wipe", "glitch"};
    static final String[] ENTRANCES = {"none", "fade", "slide-up", "slide-down", "zoom", "pop", "typewriter"};
    static final String[] FONTS = {"sans", "serif", "mono", "display"};
    static final String[] SPLITS = {"none", "left", "right", "top", "bottom"};
    static final String[] SHAPES = {"arrow", "circle", "rect", "line", "pixelate"};
    /** The backgrounds that the renderer draws, with their names on the web. */
    static final String[][] SCENES = {{"scene:neon", "Neon City"}, {"scene:sunset", "Sunset Waves"}, {"scene:aurora", "Northern Aurora"},
            {"scene:cyber", "Matrix Grid"}, {"scene:gold", "Luxury Gold"}};

    static String filter(Context ctx, String id) {
        switch (id == null ? "" : id) {
            case "vivid": return ctx.getString(R.string.filter_vivid);
            case "warm": return ctx.getString(R.string.filter_warm);
            case "cool": return ctx.getString(R.string.filter_cool);
            case "bw": return ctx.getString(R.string.filter_bw);
            case "sepia": return ctx.getString(R.string.filter_sepia);
            case "vignette": return ctx.getString(R.string.filter_vignette);
            case "vhs": return ctx.getString(R.string.filter_vhs);
            case "film8mm": return ctx.getString(R.string.filter_film8mm);
            default: return ctx.getString(R.string.filter_none);
        }
    }

    /** Transitions, entrances and halves of the picture. */
    static String choice(Context ctx, String id) {
        switch (id == null ? "" : id) {
            case "fade": return ctx.getString(R.string.choice_fade);
            case "slide": return ctx.getString(R.string.choice_slide);
            case "slide-up": return ctx.getString(R.string.choice_slide_up);
            case "slide-down": return ctx.getString(R.string.choice_slide_down);
            case "zoom": return ctx.getString(R.string.choice_zoom);
            case "wipe": return ctx.getString(R.string.choice_wipe);
            case "glitch": return ctx.getString(R.string.choice_glitch);
            case "pop": return ctx.getString(R.string.choice_pop);
            case "typewriter": return ctx.getString(R.string.choice_typewriter);
            case "left": return ctx.getString(R.string.choice_left);
            case "right": return ctx.getString(R.string.choice_right);
            case "top": return ctx.getString(R.string.choice_top);
            case "bottom": return ctx.getString(R.string.choice_bottom);
            default: return ctx.getString(R.string.choice_none);
        }
    }

    static String font(Context ctx, String id) {
        switch (id == null ? "" : id) {
            case "serif": return ctx.getString(R.string.font_serif);
            case "mono": return ctx.getString(R.string.font_mono);
            case "display": return ctx.getString(R.string.font_display);
            default: return ctx.getString(R.string.font_sans);
        }
    }

    static String shape(Context ctx, String id) {
        switch (id == null ? "" : id) {
            case "circle": return ctx.getString(R.string.shape_circle);
            case "rect": return ctx.getString(R.string.shape_rect);
            case "line": return ctx.getString(R.string.shape_line);
            case "pixelate": return I18n.t(ctx, "Pixelate", "\u05E4\u05D9\u05E7\u05E1\u05D5\u05DC", "Pixelar", "Pixeliser", "Verpixeln");
            default: return ctx.getString(R.string.shape_arrow);
        }
    }

    static String clip(Context ctx, Clip c) {
        if (c.name != null && !c.name.isEmpty()) return c.name;
        String src = c.src == null ? "" : c.src;
        if (src.isEmpty() || !src.contains("/")) return ctx.getString(R.string.laneVideo);
        return src.substring(src.lastIndexOf('/') + 1);
    }

    static String audio(Context ctx, AudioClip a) {
        if (a.name != null && !a.name.isEmpty()) return a.name;
        switch (a.type == null ? "" : a.type) {
            case "music": return ctx.getString(R.string.libMusic);
            case "sfx": return ctx.getString(R.string.libEffects);
            case "voice":
            case "tts": return ctx.getString(R.string.voiceOver);
            default: return ctx.getString(R.string.shelfAudio);
        }
    }

    static String text(TextLayer t) {
        return t.text == null ? "" : t.text;
    }

    static String mood(Context ctx, String id) {
        switch (id) {
            case "upbeat": return I18n.t(ctx, "Upbeat", "\u05E7\u05E6\u05D1\u05D9", "Alegre", "Entra\u00EEnant", "Fr\u00F6hlich");
            case "dramatic": return I18n.t(ctx, "Dramatic", "\u05D3\u05E8\u05DE\u05D8\u05D9", "Dram\u00E1tica", "Dramatique", "Dramatisch");
            default: return I18n.t(ctx, "Calm", "\u05E8\u05D2\u05D5\u05E2", "Tranquila", "Calme", "Ruhig");
        }
    }

    static String moodSub(Context ctx, String id) {
        switch (id) {
            case "upbeat": return I18n.t(ctx, "Bright arpeggio, 120 BPM", "\u05DE\u05E0\u05D2\u05D9\u05E0\u05D4 \u05DE\u05D4\u05D9\u05E8\u05D4, 120 BPM",
                    "Arpegio brillante, 120 BPM", "Arp\u00E8ge vif, 120 BPM", "Helles Arpeggio, 120 BPM");
            case "dramatic": return I18n.t(ctx, "Deep pulse and dark pads", "\u05E4\u05E2\u05D9\u05DE\u05D5\u05EA \u05E2\u05DE\u05D5\u05E7\u05D5\u05EA \u05D5\u05E6\u05DC\u05D9\u05DC\u05D9\u05DD \u05DB\u05D4\u05D9\u05DD",
                    "Pulso profundo y tonos oscuros", "Pulsation profonde et nappes sombres", "Tiefer Puls, dunkle Fl\u00E4chen");
            default: return I18n.t(ctx, "Soft piano-like pads", "\u05E6\u05DC\u05D9\u05DC\u05D9\u05DD \u05E8\u05DB\u05D9\u05DD \u05D1\u05E1\u05D2\u05E0\u05D5\u05DF \u05E4\u05E1\u05E0\u05EA\u05E8",
                    "Tonos suaves tipo piano", "Nappes douces fa\u00E7on piano", "Weiche, klavier\u00E4hnliche Fl\u00E4chen");
        }
    }

    static String effect(Context ctx, String id) {
        switch (id) {
            case "ding": return ctx.getString(R.string.sfx_ding);
            case "whoosh": return ctx.getString(R.string.sfx_whoosh);
            case "click": return ctx.getString(R.string.sfx_click);
            default: return ctx.getString(R.string.sfx_pop);
        }
    }

    static String cancel(Context ctx) {
        return I18n.t(ctx, "Cancel", "\u05D1\u05D9\u05D8\u05D5\u05DC", "Cancelar", "Annuler", "Abbrechen");
    }

    /** 1, 1.5 or 0.25: no zeros that say nothing. */
    static String number(double v) {
        String s = String.format(Locale.US, "%.2f", v);
        return s.replaceAll("\\.?0+$", "");
    }

    /** 3.5s */
    static String seconds(long ms) {
        return String.format(Locale.US, "%.1fs", ms / 1000.0);
    }

    /** 01:23.4, as on the web. */
    static String time(long ms) {
        long tenths = Math.max(0, Math.round(ms / 100.0));
        return String.format(Locale.US, "%02d:%02d.%d", tenths / 600, tenths / 10 % 60, tenths % 10);
    }

    static String ratio(int w, int h) {
        if (w == 1920 && h == 1080) return "16:9";
        if (w == 1080 && h == 1080) return "1:1";
        if (w == 1080 && h == 1350) return "4:5";
        return "9:16";
    }

    /** The formats of a project: width, height and where they are used. */
    static final int[][] FORMATS = {{1080, 1920}, {1920, 1080}, {1080, 1080}, {1080, 1350}};
    static final String[] FORMAT_USES = {"Reels, TikTok, Shorts", "YouTube", "Instagram, Facebook", "Instagram"};
}
