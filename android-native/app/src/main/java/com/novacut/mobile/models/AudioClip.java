package com.novacut.mobile.models;

import org.json.JSONObject;

import java.util.UUID;

/** An audio clip on the timeline (music, sfx, voice, tts). */
public class AudioClip {
    public String id = UUID.randomUUID().toString();
    /** "music", "sfx", "voice", or "tts" */
    public String type = "music";
    /** File path, or a built-in sound ("builtin:music:lofi") */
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
    /** Gets quieter while a voice-over, or a video with sound, is heard. */
    public boolean duck = false;

    /** Added by Magic Edit: the next run takes it out again. */
    public boolean magic = false;
    // Fades
    public long fadeInMs = 0;
    public long fadeOutMs = 0;

    public long endMs(long naturalMs) {
        long dur = durationMs > 0 ? durationMs : naturalMs;
        return startMs + dur;
    }

    public AudioClip copy() {
        AudioClip a = fromJson(toJson());
        a.id = UUID.randomUUID().toString();
        return a;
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
            o.put("duck", duck);
            o.put("fadeInMs", fadeInMs);
            o.put("fadeOutMs", fadeOutMs);
            if (magic) o.put("magic", true);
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
        a.duck = o.optBoolean("duck", false);
        a.magic = o.optBoolean("magic", false);
        a.fadeInMs = o.optLong("fadeInMs", 0);
        a.fadeOutMs = o.optLong("fadeOutMs", 0);
        return a;
    }
}
