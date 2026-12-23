package com.novacut.mobile.models;

import org.json.JSONObject;

import java.util.UUID;

/** A single video/image/color clip on the timeline. */
public class Clip {
    public String id = UUID.randomUUID().toString();
    /** "video", "image", or "color" */
    public String type = "image";
    /** File path, asset path, or hex color ("#RRGGBB") */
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

    /** How much of the file goes by in this much time of the clip. */
    public long sourceMs(long clipMs) {
        return Math.round(clipMs * (speed > 0 ? speed : 1.0));
    }

    /** How long the clip can be, from where it starts in the file to the file's end. */
    public long longestMs(long fileMs) {
        return Math.round((fileMs - srcStartMs) / (speed > 0 ? speed : 1.0));
    }

    /** Changes the speed and keeps showing the same part of the video. */
    public void changeSpeed(double to) {
        if ("video".equals(type) && !freezeFrame) {
            durationMs = Math.max(300, Math.round(durationMs * (speed > 0 ? speed : 1.0) / to));
        }
        speed = to;
    }

    /** Play the clip's source window backwards. */
    public boolean reversed = false;
    /** Hold the first frame for the whole clip (video only). */
    public boolean freezeFrame = false;
    /** Remove green-screen background (video/image). */
    public boolean chromaKey = false;
    /** Overlay on top of the base timeline (picture-in-picture). */
    public boolean pip = false;
    /** Split screen: "none", "left", "right", "top", "bottom" */
    public String splitMode = "none";
    /** PIP corner: 0=bottom-right, 1=bottom-left, 2=top-right, 3=top-left. */
    public int pipCorner = 0;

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
        } catch (Exception ignored) {}
        return o;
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
        return c;
    }
}
