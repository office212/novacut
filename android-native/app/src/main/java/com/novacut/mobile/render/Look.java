package com.novacut.mobile.render;

import android.graphics.ColorMatrix;

import com.novacut.mobile.StudioData;
import com.novacut.mobile.models.Clip;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The colors of a clip. Looks are written as CSS filters in the web editor (app/js/render.js); this
 * works out the same matrices as a browser does, so a clip looks the same in both.
 */
public final class Look {
    /** All looks, in the order the pickers show them. */
    public static final List<String> IDS = new ArrayList<>();
    private static final Map<String, List<ColorMatrix>> STEPS = new HashMap<>();
    private static final Pattern PART = Pattern.compile("([a-z-]+)\\((-?[0-9.]+)(%|deg)?\\)");

    static {
        try {
            JSONObject all = new JSONObject(StudioData.LOOKS);
            for (java.util.Iterator<String> ids = all.keys(); ids.hasNext(); ) {
                String id = ids.next();
                IDS.add(id);
                String css = all.getString(id);
                if (!css.isEmpty()) STEPS.put(id, steps(css));
            }
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private Look() {
    }

    /** The parts of a CSS filter such as "sepia(38%) saturate(155%)". */
    static List<ColorMatrix> steps(String css) {
        List<ColorMatrix> all = new ArrayList<>();
        for (Matcher m = PART.matcher(css); m.find(); ) all.add(part(m.group(1), Float.parseFloat(m.group(2)) / ("%".equals(m.group(3)) ? 100 : 1)));
        return all;
    }

    private static ColorMatrix part(String name, float v) {
        switch (name) {
            case "brightness": return rows(v, 0, 0, 0, v, 0, 0, 0, v, 0);
            case "contrast": return rows(v, 0, 0, 0, v, 0, 0, 0, v, 127.5f * (1 - v));
            case "saturate":
                return rows(.213f + .787f * v, .715f - .715f * v, .072f - .072f * v, .213f - .213f * v, .715f + .285f * v, .072f - .072f * v,
                        .213f - .213f * v, .715f - .715f * v, .072f + .928f * v, 0);
            case "grayscale": {
                float n = 1 - Math.min(1, v);
                return rows(.2126f + .7874f * n, .7152f - .7152f * n, .0722f - .0722f * n, .2126f - .2126f * n, .7152f + .2848f * n, .0722f - .0722f * n,
                        .2126f - .2126f * n, .7152f - .7152f * n, .0722f + .9278f * n, 0);
            }
            case "sepia": {
                float n = 1 - Math.min(1, v);
                return rows(.393f + .607f * n, .769f - .769f * n, .189f - .189f * n, .349f - .349f * n, .686f + .314f * n, .168f - .168f * n,
                        .272f - .272f * n, .534f - .534f * n, .131f + .869f * n, 0);
            }
            case "hue-rotate": {
                float c = (float) Math.cos(Math.toRadians(v)), s = (float) Math.sin(Math.toRadians(v));
                return rows(.213f + .787f * c - .213f * s, .715f - .715f * c - .715f * s, .072f - .072f * c + .928f * s,
                        .213f - .213f * c + .143f * s, .715f + .285f * c + .140f * s, .072f - .072f * c - .283f * s,
                        .213f - .213f * c - .787f * s, .715f - .715f * c + .715f * s, .072f + .928f * c + .072f * s, 0);
            }
            default: throw new IllegalArgumentException(name);
        }
    }

    private static ColorMatrix rows(float a, float b, float c, float d, float e, float f, float g, float h, float i, float add) {
        return new ColorMatrix(new float[]{a, b, c, 0, add, d, e, f, 0, add, g, h, i, 0, add, 0, 0, 0, 1, 0});
    }

    /**
     * The clip's own colors and its look, to be applied one after another; none when they change nothing.
     * A browser cuts off what is brighter than white or darker than black after every part of a filter, so
     * parts are only put together where nothing can be cut off in between.
     */
    static List<ColorMatrix> steps(Clip c, boolean plain, float dim) {
        List<ColorMatrix> all = new ArrayList<>();
        if (!plain) {
            if (c.brightness != 0) all.add(part("brightness", Math.max(0, 1 + c.brightness)));
            if (c.contrast != 1) all.add(part("contrast", Math.max(0, c.contrast)));
            if (c.saturation != 1) all.add(part("saturate", Math.max(0, c.saturation)));
            if (STEPS.containsKey(c.filter)) all.addAll(STEPS.get(c.filter));
            if (Math.abs(c.warmth) > 0.02f) all.add(part("hue-rotate", Math.round(-c.warmth * 25)));
            if (c.hue != 0) all.add(part("hue-rotate", Math.round(c.hue)));
        }
        if (dim != 1) all.add(part("brightness", dim));
        List<ColorMatrix> out = new ArrayList<>();
        ColorMatrix open = null;
        for (ColorMatrix m : all) {
            if (open != null && staysInside(open)) {
                open.postConcat(m);
            } else {
                if (open != null) out.add(open);
                open = new ColorMatrix(m);
            }
        }
        if (open != null) out.add(open);
        return out;
    }

    /** One color after these steps. */
    static int color(int argb, List<ColorMatrix> steps) {
        float r = argb >> 16 & 255, g = argb >> 8 & 255, b = argb & 255;
        for (ColorMatrix m : steps) {
            float[] a = m.getArray();
            float x = a[0] * r + a[1] * g + a[2] * b + a[4], y = a[5] * r + a[6] * g + a[7] * b + a[9], z = a[10] * r + a[11] * g + a[12] * b + a[14];
            r = Math.max(0, Math.min(255, x));
            g = Math.max(0, Math.min(255, y));
            b = Math.max(0, Math.min(255, z));
        }
        return argb & 0xFF000000 | Math.round(r) << 16 | Math.round(g) << 8 | Math.round(b);
    }

    /** Whether every color is still one that can be shown after this. */
    private static boolean staysInside(ColorMatrix m) {
        float[] a = m.getArray();
        for (int row = 0; row < 15; row += 5) {
            float least = a[row + 4], most = least;
            for (int i = 0; i < 3; i++) {
                least += Math.min(0, a[row + i]) * 255;
                most += Math.max(0, a[row + i]) * 255;
            }
            if (least < -0.5f || most > 255.5f) return false;
        }
        return true;
    }

    /** How far out of focus the clip is, in units of the picture. */
    static float blur(Clip c) {
        return Math.max(0, c.blur) + ("dream".equals(c.filter) ? 1.2f : 0);
    }

    static float vignette(Clip c) {
        float own = "vignette".equals(c.filter) || "noir".equals(c.filter) ? 0.78f : "cinema".equals(c.filter) ? 0.45f : 0;
        return Math.min(1, Math.max(own, c.vignette));
    }

    static float grain(Clip c) {
        return Math.min(1, Math.max("film8mm".equals(c.filter) || "vhs".equals(c.filter) ? 0.35f : 0, c.grain));
    }

    /** Everything about a clip that decides how its picture is shown, except its place. */
    static String key(Clip c) {
        return String.format(Locale.ROOT, "%s %f %f %f %f %f %f %b", c.filter, c.brightness, c.contrast, c.saturation, c.warmth, c.hue, c.blur, c.chromaKey);
    }
}
