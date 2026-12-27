package com.novacut.mobile.backup;

import android.graphics.Color;

import com.novacut.mobile.audio.BuiltIn;
import com.novacut.mobile.audio.Synth;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.ShapeLayer;
import com.novacut.mobile.models.TextLayer;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Locale;
import java.util.Map;
import java.util.function.ToLongFunction;

/**
 * A project as the web editor writes it (normalizeProject() in app/js/state.js), so that one can be started
 * on a computer and finished on a phone. Both use the same names for nearly everything; what differs is how
 * files, built-in sounds and colors are written.
 */
public final class WebProject {
    /** In the place of a file that isn't there. */
    static final String MISSING = "missing";
    private static final String[] SCENES = {"neonCity", "sunsetWaves", "aurora", "cyberGrid", "goldAbstract", "cosmicNebula"};

    private WebProject() {
    }

    /**
     * @param keys     the web's name for each file that goes along
     * @param sourceMs how long the file of a video is
     */
    public static JSONObject write(Project p, Map<String, String> keys, ToLongFunction<String> sourceMs) throws JSONException {
        JSONObject o = p.toJson();
        JSONArray clips = new JSONArray(), sounds = new JSONArray(), texts = new JSONArray(), shapes = new JSONArray();
        for (Clip c : p.clips) {
            if (c == null) continue;
            JSONObject w = c.toJson();
            if ("scene".equals(c.type)) {
                w.remove("src");
                w.put("scenePreset", scene(c.src));
            } else if ("image".equals(c.type) || "video".equals(c.type)) {
                w.remove("src");
                w.put("image".equals(c.type) ? "imgKey" : "mediaKey", keys.containsKey(c.src) ? keys.get(c.src) : MISSING);
                if ("video".equals(c.type)) w.put("sourceDurationMs", sourceMs.applyAsLong(c.src));
            }
            clips.put(w);
        }
        for (AudioClip a : p.audioTracks) {
            if (a == null) continue;
            JSONObject w = a.toJson();
            w.remove("src");
            w.remove("srcOffsetMs");
            w.put("srcStartMs", a.srcOffsetMs);
            if (a.durationMs <= 0) w.put("durationMs", Math.max(500, (BuiltIn.is(a.src) ? BuiltIn.ms(a.src) : sourceMs.applyAsLong(a.src)) - a.srcOffsetMs));
            if (BuiltIn.is(a.src)) {
                boolean music = BuiltIn.trackOf(a.src) != null;
                w.put("type", music ? "music" : "sfx");
                w.put(music ? "genre" : "sfx", BuiltIn.id(a.src));
            } else {
                w.put("type", "file");
                w.put("mediaKey", keys.containsKey(a.src) ? keys.get(a.src) : MISSING);
                if ("voice".equals(a.type) || "tts".equals(a.type)) w.put("voice", true);
                if ("sfx".equals(a.type)) w.put("effect", true);
            }
            sounds.put(w);
        }
        for (TextLayer t : p.textLayers) {
            if (t == null) continue;
            texts.put(t.toJson().put("color", color(t.color)).put("bgColor", color(t.bgColor)).put("strokeColor", color(t.strokeColor)));
        }
        for (ShapeLayer s : p.shapes) if (s != null) shapes.put(s.toJson().put("color", color(s.color)));
        return o.put("clips", clips).put("audioTracks", sounds).put("textLayers", texts).put("shapes", shapes);
    }

    /** @param paths where the files of the web's names are now */
    public static Project read(JSONObject o, Map<String, String> paths) throws JSONException {
        if (o.optJSONArray("clips") == null) throw new JSONException("not a project");
        JSONArray clips = o.getJSONArray("clips");
        for (int i = 0; i < clips.length(); i++) {
            JSONObject c = clips.optJSONObject(i);
            if (c == null) continue;
            String type = c.optString("type"), key = c.optString(c.has("imgKey") ? "imgKey" : "mediaKey");
            if ("scene".equals(type)) c.put("src", "scene:" + scene(c.optString("scenePreset")));
            else if ("color".equals(type)) c.put("src", c.optString("src", "#6366F1"));
            else c.put("src", paths.containsKey(key) ? paths.get(key) : MISSING); // never a path that the file itself names
        }
        JSONArray sounds = o.optJSONArray("audioTracks");
        for (int i = 0; sounds != null && i < sounds.length(); i++) {
            JSONObject a = sounds.optJSONObject(i);
            if (a == null) continue;
            String type = a.optString("type"), key = a.optString("mediaKey");
            a.put("volume", a.optDouble("volume", 0.9));
            a.put("srcOffsetMs", a.optLong("srcStartMs", 0));
            if ("file".equals(type)) {
                a.put("type", a.optBoolean("voice") ? "voice" : a.optBoolean("effect") ? "sfx" : "music");
                a.put("src", paths.containsKey(key) ? paths.get(key) : MISSING);
            } else if ("sfx".equals(type)) {
                a.put("src", BuiltIn.effect(Synth.effect(a.optString("sfx")) != null ? a.optString("sfx") : "pop"));
            } else {
                String mood = a.optString("mood"), genre = a.optString("genre");
                if (Synth.track(genre) == null) genre = "calm".equals(mood) ? "lofi" : "dramatic".equals(mood) ? "cinematic" : "dance"; // of older projects
                a.put("type", "music").put("src", BuiltIn.music(genre));
            }
        }
        JSONArray texts = o.optJSONArray("textLayers");
        for (int i = 0; texts != null && i < texts.length(); i++) {
            JSONObject t = texts.optJSONObject(i);
            if (t == null) continue;
            t.put("color", color(t.optString("color"), Color.WHITE)).put("bgColor", color(t.optString("bgColor"), 0));
            t.put("strokeColor", color(t.optString("strokeColor"), Color.BLACK)).put("sizeSp", t.optDouble("sizeSp", 30));
        }
        JSONArray shapes = o.optJSONArray("shapes");
        for (int i = 0; shapes != null && i < shapes.length(); i++) {
            JSONObject s = shapes.optJSONObject(i);
            if (s != null) s.put("color", color(s.optString("color"), 0xFF6366F1)).put("size", s.optDouble("size", 0.22));
        }
        return Project.fromJson(o.put("format", Project.FORMAT));
    }

    /** The web's name of a background; older projects of this app had shorter ones. */
    static String scene(String src) {
        for (String s : SCENES) if (src != null && src.contains(s.replaceAll("[A-Z].*", ""))) return s;
        return SCENES[0];
    }

    /** "#RRGGBB", with two more digits when it is see-through. */
    static String color(int c) {
        if (Color.alpha(c) == 0) return "transparent";
        String rgb = String.format(Locale.ROOT, "#%06X", c & 0xFFFFFF);
        return Color.alpha(c) == 255 ? rgb : rgb + String.format(Locale.ROOT, "%02X", Color.alpha(c));
    }

    static int color(String css, int fallback) {
        if ("transparent".equals(css)) return 0;
        String s = css.startsWith("#") ? css.substring(1) : "";
        if (s.length() == 3 || s.length() == 4) s = s.replaceAll("(.)", "$1$1");
        if (!s.matches("[0-9a-fA-F]{6}([0-9a-fA-F]{2})?")) return fallback;
        int alpha = s.length() == 8 ? Integer.parseInt(s.substring(6), 16) : 255;
        return alpha << 24 | Integer.parseInt(s.substring(0, 6), 16);
    }
}
