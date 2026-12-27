package com.novacut.mobile.ui;

import android.content.Context;

import com.novacut.mobile.R;
import com.novacut.mobile.StudioData;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.TextLayer;
import com.novacut.mobile.render.Look;

import org.json.JSONArray;
import org.json.JSONException;

import java.util.Locale;

/** What the parts of a project are called on the screen, in the words of the web editor. */
final class Names {
    private Names() {
    }

    static final String[] FILTERS = Look.IDS.toArray(new String[0]);
    static final String[] TRANSITIONS = list(StudioData.TRANSITIONS);
    static final String[] ENTRANCES = {"none", "fade", "slide-up", "slide-down", "zoom", "pop", "bounce", "typewriter", "karaoke"};
    static final String[] EXITS = {"none", "fade", "slide-down", "zoom"};
    static final String[] TEXT_EFFECTS = {"none", "shadow", "glow"};
    static final String[] FONTS = {"sans", "serif", "mono", "display"};
    static final String[] FITS = {"fill", "blur", "fit"};
    static final String[] SPLITS = {"none", "left", "right", "top", "bottom"};
    static final String[] SHAPES = {"arrow", "circle", "rect", "line", "pixelate"};
    static final int[] SHAPE_ICONS = {R.drawable.ic_move_right, R.drawable.ic_circle, R.drawable.ic_square, R.drawable.ic_minus, R.drawable.ic_grid_3x3};
    /** The built-in backgrounds and their names. */
    static final String[][] SCENES;

    static {
        try {
            JSONArray scenes = new JSONArray(StudioData.SCENES);
            SCENES = new String[scenes.length()][];
            for (int i = 0; i < SCENES.length; i++) SCENES[i] = new String[]{"scene:" + scenes.getJSONArray(i).getString(0), scenes.getJSONArray(i).getString(1)};
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    static String[] list(String json) {
        try {
            return MagicEdit.strings(new JSONArray(json));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** The web's text for something that has an id; {@code rest} for an id that has none. */
    private static String of(Context ctx, String kind, String id, String rest) {
        int text = WebText.of(kind + "_" + id);
        return ctx.getString(text != 0 ? text : WebText.of(kind + "_" + rest));
    }

    static String filter(Context ctx, String id) {
        return of(ctx, "filter", id, "none");
    }

    /** Transitions, entrances, exits and halves of the picture. */
    static String choice(Context ctx, String id) {
        return of(ctx, "choice", id, "none");
    }

    static String font(Context ctx, String id) {
        return of(ctx, "font", id, "sans");
    }

    static String shape(Context ctx, String id) {
        return of(ctx, "shape", id, "arrow");
    }

    static String textEffect(Context ctx, String id) {
        return of(ctx, "fx", id, "none");
    }

    static String fit(Context ctx, String id) {
        return of(ctx, "fit", id, "fill");
    }

    static String motion(Context ctx, String id) {
        return of(ctx, "motion", id, "none");
    }

    static String category(Context ctx, String id) {
        return of(ctx, "musicCat", id, "all");
    }

    static String effect(Context ctx, String id) {
        return of(ctx, "sfx", id, "pop");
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
