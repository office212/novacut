package com.novacut.mobile.models;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** A single video/image/color clip on the timeline. */
public class Clip {
    public String id = UUID.randomUUID().toString();
    /** "video", "image", "scene" or "color" */
    public String type = "image";
    /** File path, a built-in background ("scene:neonCity"), or a color ("#RRGGBB") */
    public String src = "";
    /** Friendly display name (original filename). */
    public String name = "";
    public long startMs = 0;
    public long durationMs = 4000;
    /** Offset into the source media (for videos) */
    public long srcStartMs = 0;
    public double speed = 1.0;
    public float volume = 1.0f;
    public boolean muted = false;

    // Transform
    public float scale = 1.0f;
    public float rotation = 0f;
    /** Position relative to canvas center, -1..1 */
    public float posX = 0f;
    public float posY = 0f;
    public boolean flipH = false;
    public boolean flipV = false;

    // Crop (normalized 0-1)
    public float cropL = 0f;
    public float cropT = 0f;
    public float cropR = 1f;
    public float cropB = 1f;

    // Color adjustments
    public float brightness = 0f;
    public float contrast = 1f;
    public float saturation = 1f;
    public float warmth = 0f;
    /** Turns all colors, in degrees. */
    public float hue = 0f;
    /** How far out of focus: 0 to 12, in units of a picture that is 360 wide. */
    public float blur = 0f;
    /** Dark edges and film grain, 0..1. */
    public float vignette = 0f;
    public float grain = 0f;
    /** 0..1, 1 = fully opaque */
    public float opacity = 1f;
    /** Filter preset name, "none" for no filter */
    public String filter = "none";

    // Transition in
    public String transitionIn = "none";
    public long transitionMs = 600;

    public long endMs() {
        return startMs + durationMs;
    }

    /** How long the clip can be, from where it starts in the file to the file's end. */
    public long longestMs(long fileMs) {
        return Math.round((fileMs - srcStartMs) / (speed > 0 ? speed : 1.0));
    }

    /** Cuts this much time off the end (or adds it). Backwards, that is the beginning of the part of the file. */
    public void trimEnd(long ms) {
        if (reversed && !freezeFrame && "video".equals(type)) srcStartMs = Math.max(0, srcStartMs + Math.round(ms * (speed > 0 ? speed : 1.0)));
    }

    /** Changes the speed and keeps showing the same part of the video. */
    public void changeSpeed(double to) {
        if ("video".equals(type) && !freezeFrame) {
            long before = durationMs;
            durationMs = Math.max(500, Math.round(durationMs * (speed > 0 ? speed : 1.0) / to));
            if (before > 0) stretchKeyframes((double) durationMs / before);
        }
        speed = to;
    }

    /** Play the clip's source window backwards. */
    public boolean reversed = false;
    /** Hold the first frame for the whole clip (video only). */
    public boolean freezeFrame = false;
    /** How a picture of another shape is shown: "fill" (cropped), "fit" (bars) or "blur" (bars filled with the blurred picture). */
    public String fit = "fill";
    /** Where the clip is at some moments; between them it moves. Empty for a clip that stays in place. */
    public List<Pose> keyframes = new ArrayList<>();
    /** "linear", or "smooth" for movements that start and end gently. */
    public String keyEase = "linear";
    /** Added by Magic Edit: the next run takes it out again. */
    public boolean magic = false;
    /** The background a new project starts with. The first photo or video takes its place. */
    public boolean starter = false;

    /** Remove green-screen background (video/image). */
    public boolean chromaKey = false;
    /** Overlay on top of the base timeline (picture-in-picture). */
    public boolean pip = false;
    /** Split screen: "none", "left", "right", "top", "bottom" */
    public String splitMode = "none";
    /** PIP corner: 0=bottom-right, 1=bottom-left, 2=top-right, 3=top-left, 4=no window: the whole clip, over the others. */
    public int pipCorner = 0;
    public static final int FREE = 4;

    /** Position, zoom, rotation and opacity; as a keyframe, at a time inside the clip. */
    public static class Pose {
        public long t;
        public float posX, posY, scale = 1f, rotation, opacity = 1f;

        Pose copy() {
            Pose p = new Pose();
            p.t = t;
            p.posX = posX;
            p.posY = posY;
            p.scale = scale;
            p.rotation = rotation;
            p.opacity = opacity;
            return p;
        }
    }

    /** A keyframe this close to the playhead is the one being edited. */
    public static final long KEY_NEAR_MS = 90;

    private Pose basePose() {
        Pose p = new Pose();
        p.posX = posX;
        p.posY = posY;
        p.scale = scale;
        p.rotation = rotation;
        p.opacity = opacity;
        return p;
    }

    /** Where the clip is at a moment inside it. */
    public Pose pose(long localMs) {
        if (keyframes.isEmpty()) return basePose();
        Pose last = keyframes.get(keyframes.size() - 1);
        if (localMs <= keyframes.get(0).t) return keyframes.get(0);
        if (localMs >= last.t) return last;
        int i = 1;
        while (keyframes.get(i).t < localMs) i++;
        Pose a = keyframes.get(i - 1), b = keyframes.get(i), p = new Pose();
        float k = (localMs - a.t) / (float) Math.max(1, b.t - a.t);
        if ("smooth".equals(keyEase)) k = k * k * (3 - 2 * k);
        p.t = localMs;
        p.posX = a.posX + (b.posX - a.posX) * k;
        p.posY = a.posY + (b.posY - a.posY) * k;
        p.scale = a.scale + (b.scale - a.scale) * k;
        p.rotation = a.rotation + (b.rotation - a.rotation) * k;
        p.opacity = a.opacity + (b.opacity - a.opacity) * k;
        return p;
    }

    public Pose keyframeNear(long localMs) {
        for (Pose k : keyframes) if (Math.abs(k.t - localMs) <= KEY_NEAR_MS) return k;
        return null;
    }

    /** Adds a keyframe that holds the clip as it looks at that moment, or returns the one already there. */
    public Pose addKeyframe(long localMs) {
        Pose key = keyframeNear(localMs);
        if (key != null) return key;
        key = pose(localMs).copy();
        key.t = localMs;
        int at = 0;
        while (at < keyframes.size() && keyframes.get(at).t < localMs) at++;
        keyframes.add(at, key);
        return key;
    }

    /** What a change of position, zoom, rotation or opacity goes to: the keyframe at the playhead if the clip moves. */
    public void changePose(long localMs, java.util.function.Consumer<Pose> change) {
        Pose p = keyframes.isEmpty() ? basePose() : addKeyframe(localMs);
        change.accept(p);
        if (keyframes.isEmpty()) {
            posX = p.posX;
            posY = p.posY;
            scale = p.scale;
            rotation = p.rotation;
            opacity = p.opacity;
        }
    }

    /** Replaces the keyframes with a ready-made movement over the whole clip; null stops it. */
    public void applyMotion(JSONArray steps) {
        keyframes = new ArrayList<>();
        if (steps == null) return;
        for (int i = 0; i < steps.length(); i++) {
            JSONObject step = steps.optJSONObject(i);
            Pose p = basePose();
            p.posX = (float) step.optDouble("posX", 0);
            p.posY = (float) step.optDouble("posY", 0);
            p.scale = (float) step.optDouble("scale", 1);
            p.opacity = (float) step.optDouble("opacity", opacity);
            p.t = Math.round(durationMs * step.optDouble("at", i));
            keyframes.add(p);
        }
    }

    /** Keeps the keyframes of the part of the clip between two moments, with one on each cut. */
    public void sliceKeyframes(long fromMs, long toMs) {
        if (keyframes.isEmpty()) return;
        List<Pose> part = new ArrayList<>();
        Pose start = pose(fromMs).copy(), end = pose(toMs).copy();
        start.t = 0;
        end.t = toMs - fromMs;
        part.add(start);
        for (Pose k : keyframes) {
            if (k.t <= fromMs || k.t >= toMs) continue;
            Pose c = k.copy();
            c.t -= fromMs;
            part.add(c);
        }
        part.add(end);
        keyframes = part;
    }

    /** Makes the movement take as much of the clip as before, when its length changes. */
    private void stretchKeyframes(double by) {
        for (Pose k : keyframes) k.t = Math.round(k.t * by);
    }

    public boolean isOverlay() {
        return pip || !"none".equals(splitMode);
    }

    public Clip copy() {
        Clip s = new Clip();
        s.type = type;
        s.src = src;
        s.name = name;
        s.startMs = startMs;
        s.durationMs = durationMs;
        s.srcStartMs = srcStartMs;
        s.speed = speed;
        s.volume = volume;
        s.muted = muted;
        s.scale = scale;
        s.rotation = rotation;
        s.posX = posX;
        s.posY = posY;
        s.flipH = flipH;
        s.flipV = flipV;
        s.cropL = cropL;
        s.cropT = cropT;
        s.cropR = cropR;
        s.cropB = cropB;
        s.brightness = brightness;
        s.contrast = contrast;
        s.saturation = saturation;
        s.warmth = warmth;
        s.opacity = opacity;
        s.filter = filter;
        s.transitionIn = transitionIn;
        s.transitionMs = transitionMs;
        s.reversed = reversed;
        s.freezeFrame = freezeFrame;
        s.pip = pip;
        s.splitMode = splitMode;
        s.pipCorner = pipCorner;
        s.chromaKey = chromaKey;
        s.hue = hue;
        s.blur = blur;
        s.vignette = vignette;
        s.grain = grain;
        s.fit = fit;
        s.keyEase = keyEase;
        for (Pose k : keyframes) s.keyframes.add(k.copy());
        return s;
    }

    public JSONObject toJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("id", id);
            o.put("type", type);
            o.put("src", src);
            o.put("name", name);
            o.put("startMs", startMs);
            o.put("durationMs", durationMs);
            o.put("srcStartMs", srcStartMs);
            o.put("speed", speed);
            o.put("volume", volume);
            o.put("muted", muted);
            o.put("scale", scale);
            o.put("rotation", rotation);
            o.put("posX", posX);
            o.put("posY", posY);
            o.put("flipH", flipH);
            o.put("flipV", flipV);
            o.put("cropL", cropL);
            o.put("cropT", cropT);
            o.put("cropR", cropR);
            o.put("cropB", cropB);
            o.put("brightness", brightness);
            o.put("contrast", contrast);
            o.put("saturation", saturation);
            o.put("warmth", warmth);
            o.put("opacity", opacity);
            o.put("filter", filter);
            o.put("transitionIn", transitionIn);
            o.put("transitionMs", transitionMs);
            o.put("reversed", reversed);
            o.put("freezeFrame", freezeFrame);
            o.put("pip", pip);
            o.put("splitMode", splitMode);
            o.put("pipCorner", pipCorner);
            o.put("chromaKey", chromaKey);
            o.put("hue", hue);
            o.put("blur", blur);
            o.put("vignette", vignette);
            o.put("grain", grain);
            o.put("fit", fit);
            o.put("keyEase", keyEase);
            if (starter) o.put("starter", true);
            if (!keyframes.isEmpty()) o.put("keyframes", keyframesToJson());
            if (magic) o.put("magic", true);
        } catch (Exception ignored) {}
        return o;
    }

    public JSONArray keyframesToJson() throws JSONException {
        JSONArray all = new JSONArray();
        for (Pose k : keyframes) {
            all.put(new JSONObject().put("t", k.t).put("posX", k.posX).put("posY", k.posY).put("scale", k.scale)
                    .put("rotation", k.rotation).put("opacity", k.opacity));
        }
        return all;
    }

    private static float number(JSONObject o, String key, double fallback) {
        double v = o.optDouble(key, fallback);
        return (float) (Double.isInfinite(v) || Double.isNaN(v) ? fallback : v);
    }

    public static Clip fromJson(JSONObject o) {
        Clip c = new Clip();
        c.id = o.optString("id", c.id);
        c.type = o.optString("type", "image");
        c.src = o.optString("src", "");
        c.name = o.optString("name", "");
        c.startMs = o.optLong("startMs", 0);
        c.durationMs = o.optLong("durationMs", 4000);
        c.srcStartMs = o.optLong("srcStartMs", 0);
        c.speed = o.optDouble("speed", 1.0);
        c.volume = (float) o.optDouble("volume", 1.0);
        c.muted = o.optBoolean("muted", false);
        c.scale = (float) o.optDouble("scale", 1.0);
        c.rotation = (float) o.optDouble("rotation", 0);
        c.posX = (float) o.optDouble("posX", 0);
        c.posY = (float) o.optDouble("posY", 0);
        c.flipH = o.optBoolean("flipH", false);
        c.flipV = o.optBoolean("flipV", false);
        c.cropL = (float) o.optDouble("cropL", 0);
        c.cropT = (float) o.optDouble("cropT", 0);
        c.cropR = (float) o.optDouble("cropR", 1);
        c.cropB = (float) o.optDouble("cropB", 1);
        c.brightness = (float) o.optDouble("brightness", 0);
        c.contrast = (float) o.optDouble("contrast", 1);
        c.saturation = (float) o.optDouble("saturation", 1);
        c.warmth = (float) o.optDouble("warmth", 0);
        c.opacity = (float) o.optDouble("opacity", 1);
        c.filter = o.optString("filter", "none");
        c.transitionIn = o.optString("transitionIn", "none");
        c.transitionMs = o.optLong("transitionMs", 600);
        c.reversed = o.optBoolean("reversed", false);
        c.freezeFrame = o.optBoolean("freezeFrame", false);
        c.pip = o.optBoolean("pip", false);
        c.splitMode = o.optString("splitMode", "none");
        c.pipCorner = o.optInt("pipCorner", 0);
        c.chromaKey = o.optBoolean("chromaKey", false);
        c.hue = number(o, "hue", 0);
        c.blur = number(o, "blur", 0);
        c.vignette = number(o, "vignette", 0);
        c.grain = number(o, "grain", 0);
        c.fit = o.optString("fit", "fill");
        c.keyEase = o.optString("keyEase", "linear");
        c.starter = o.optBoolean("starter", false);
        c.magic = o.optBoolean("magic", false);
        JSONArray keys = o.optJSONArray("keyframes");
        for (int i = 0; keys != null && i < Math.min(200, keys.length()); i++) {
            JSONObject k = keys.optJSONObject(i);
            if (k == null) continue;
            Pose p = new Pose();
            p.t = Math.max(0, k.optLong("t", 0));
            p.posX = number(k, "posX", 0);
            p.posY = number(k, "posY", 0);
            p.scale = Math.max(0.05f, number(k, "scale", 1));
            p.rotation = number(k, "rotation", 0);
            p.opacity = Math.max(0f, Math.min(1f, number(k, "opacity", 1)));
            c.keyframes.add(p);
        }
        c.keyframes.sort((a, b) -> Long.compare(a.t, b.t));
        return c;
    }
}
