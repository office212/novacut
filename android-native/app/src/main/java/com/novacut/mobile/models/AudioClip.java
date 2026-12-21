package com.novacut.mobile.models;

import org.json.JSONObject;

import java.util.UUID;

/** An audio clip on the timeline (music, sfx, voice, tts). */
public class AudioClip {
    public String id = UUID.randomUUID().toString();
    /** "music", "sfx", "voice", or "tts" */
    public String type = "music";
    /** File path, asset path, or TTS text */
    public String src = "";
    /** Friendly display name. */
    public String name = "";
    public long startMs = 0;
    /** 0 = natural full length of the source */
    public long durationMs = 0;
    /** Offset into the source audio */
    public long srcOffsetMs = 0;
    public float volume = 1.0f;
    public boolean muted = false;
    public boolean solo = false;

    // Fades
    public long fadeInMs = 0;
    public long fadeOutMs = 0;

    public long endMs(long naturalMs) {
        long dur = durationMs > 0 ? durationMs : naturalMs;
        return startMs + dur;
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
            o.put("srcOffsetMs", srcOffsetMs);
            o.put("volume", volume);
            o.put("muted", muted);
            o.put("solo", solo);
            o.put("fadeInMs", fadeInMs);
            o.put("fadeOutMs", fadeOutMs);
        } catch (Exception ignored) {}
        return o;
    }

    public static AudioClip fromJson(JSONObject o) {
        AudioClip a = new AudioClip();
        a.id = o.optString("id", a.id);
        a.type = o.optString("type", "music");
        a.src = o.optString("src", "");
        a.name = o.optString("name", "");
        a.startMs = o.optLong("startMs", 0);
        a.durationMs = o.optLong("durationMs", 0);
        a.srcOffsetMs = o.optLong("srcOffsetMs", 0);
        a.volume = (float) o.optDouble("volume", 1.0);
        a.muted = o.optBoolean("muted", false);
        a.solo = o.optBoolean("solo", false);
        a.fadeInMs = o.optLong("fadeInMs", 0);
        a.fadeOutMs = o.optLong("fadeOutMs", 0);
        return a;
    }
}
