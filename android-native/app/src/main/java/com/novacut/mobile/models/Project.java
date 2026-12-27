package com.novacut.mobile.models;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** The main project model for NovaCut. */
public class Project {
    public String id = UUID.randomUUID().toString();
    public String name = "Untitled";
    public long createdAt = System.currentTimeMillis();

    // Output settings
    public int outW = 1080;
    public int outH = 1920;
    public int fps = 30;
    /** How sizes and styles are written down. Projects of format 1 are brought up to date when they are read. */
    public static final int FORMAT = 2;

    // Timeline layers
    public List<Clip> clips = new ArrayList<>();
    public List<AudioClip> audioTracks = new ArrayList<>();
    public List<TextLayer> textLayers = new ArrayList<>();
    public List<ShapeLayer> shapes = new ArrayList<>();
    /** Timeline markers (ms). */
    public List<Long> markers = new ArrayList<>();

    /** Total project duration: max end time across all layers, min 1000ms. */
    public long durationMs() {
        long d = 0;
        for (Clip c : clips) {
            if (c != null) d = Math.max(d, c.endMs());
        }
        for (AudioClip a : audioTracks) {
            if (a == null) continue;
            long end = a.durationMs > 0 ? a.startMs + a.durationMs : a.startMs;
            d = Math.max(d, end);
        }
        for (TextLayer t : textLayers) {
            if (t != null) d = Math.max(d, t.endMs());
        }
        for (ShapeLayer sh : shapes) {
            if (sh != null) d = Math.max(d, sh.endMs());
        }
        return Math.max(d, 1000);
    }

    /** Max end of main video clips only (content end, no audio/text). */
    public long clipsEnd() {
        long d = 0;
        for (Clip c : clips) {
            if (c != null && !c.pip) d = Math.max(d, c.endMs());
        }
        return d;
    }

    /**
     * Render length: video clips + text layers + shape layers.
     * Audio is trimmed to this length.
     */
    public long videoDurationMs() {
        long d = 0;
        for (Clip c : clips) {
            if (c != null) d = Math.max(d, c.endMs());
        }
        for (TextLayer t : textLayers) {
            if (t != null) d = Math.max(d, t.endMs());
        }
        for (ShapeLayer sh : shapes) {
            if (sh != null) d = Math.max(d, sh.endMs());
        }
        return Math.max(d, 1000);
    }

    /** Puts the clips one after another. Those in a window of their own stay where they are. */
    public void relayoutClips() {
        long at = 0;
        for (Clip c : clips) {
            if (c == null || c.pip) continue;
            c.startMs = at;
            at += c.durationMs;
        }
    }

    /** The background a new project starts with, so that there is something to see and to play. */
    public static Clip starterScene(String name) {
        Clip c = new Clip();
        c.type = "scene";
        c.src = "scene:neonCity";
        c.name = name;
        c.starter = true;
        return c;
    }

    /** The first own picture takes the place of that background, unless it was edited. */
    public void dropStarter() {
        if (clips.size() != 1 || !clips.get(0).starter) return;
        Clip plain = starterScene(clips.get(0).name);
        plain.id = clips.get(0).id;
        if (plain.toJson().toString().equals(clips.get(0).toJson().toString())) clips.clear();
    }

    /** Append a clip at the end of the video timeline. */
    public void appendClip(Clip c) {
        c.startMs = clipsEnd();
        clips.add(c);
    }

    public JSONObject toJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("id", id);
            o.put("name", name);
            o.put("createdAt", createdAt);
            o.put("outW", outW);
            o.put("outH", outH);
            o.put("fps", fps);
            o.put("format", FORMAT);

            JSONArray ca = new JSONArray();
            for (Clip c : clips) if (c != null) ca.put(c.toJson());
            o.put("clips", ca);

            JSONArray aa = new JSONArray();
            for (AudioClip a : audioTracks) if (a != null) aa.put(a.toJson());
            o.put("audioTracks", aa);

            JSONArray ta = new JSONArray();
            for (TextLayer t : textLayers) if (t != null) ta.put(t.toJson());
            o.put("textLayers", ta);

            JSONArray sa = new JSONArray();
            for (ShapeLayer sh : shapes) if (sh != null) sa.put(sh.toJson());
            o.put("shapes", sa);

            JSONArray ma = new JSONArray();
            for (Long m : markers) if (m != null) ma.put(m);
            o.put("markers", ma);
        } catch (Exception ignored) {}
        return o;
    }

    public static Project fromJson(JSONObject o) {
        Project p = new Project();
        p.id = o.optString("id", p.id);
        p.name = o.optString("name", "Untitled");
        p.createdAt = o.optLong("createdAt", System.currentTimeMillis());
        p.outW = o.optInt("outW", 1080);
        p.outH = o.optInt("outH", 1920);
        p.fps = o.optInt("fps", 30);

        JSONArray ca = o.optJSONArray("clips");
        if (ca != null) {
            for (int i = 0; i < ca.length(); i++) {
                JSONObject co = ca.optJSONObject(i);
                if (co != null) p.clips.add(Clip.fromJson(co));
            }
        }
        JSONArray aa = o.optJSONArray("audioTracks");
        if (aa != null) {
            for (int i = 0; i < aa.length(); i++) {
                JSONObject ao = aa.optJSONObject(i);
                if (ao != null) p.audioTracks.add(AudioClip.fromJson(ao));
            }
        }
        JSONArray ta = o.optJSONArray("textLayers");
        if (ta != null) {
            for (int i = 0; i < ta.length(); i++) {
                JSONObject to = ta.optJSONObject(i);
                if (to != null) p.textLayers.add(TextLayer.fromJson(to));
            }
        }
        JSONArray sa = o.optJSONArray("shapes");
        if (sa != null) {
            for (int i = 0; i < sa.length(); i++) {
                JSONObject so = sa.optJSONObject(i);
                if (so != null) p.shapes.add(ShapeLayer.fromJson(so));
            }
        }
        JSONArray ma = o.optJSONArray("markers");
        if (ma != null) {
            for (int i = 0; i < ma.length(); i++) {
                p.markers.add(ma.optLong(i, 0));
            }
        }
        if (o.optInt("format", 1) < 2) p.update(o.optString("canvasMode", "fit"));
        return p;
    }

    /** Keeps a project of format 1 looking and sounding as it did. */
    private void update(String canvasMode) {
        for (Clip c : clips) c.fit = c.isOverlay() ? "fill" : canvasMode;
        for (ShapeLayer s : shapes) s.strokeWidth /= 3; // it was in pixels of the exported picture
        for (TextLayer t : textLayers) {
            t.sizeSp *= 0.8f;
            if (t.bgColor == 0) t.fx = "shadow";
        }
        boolean speech = false;
        for (AudioClip a : audioTracks) speech |= "voice".equals(a.type) || "tts".equals(a.type);
        for (AudioClip a : audioTracks) a.duck = speech && "music".equals(a.type);
    }

    public String toJsonString() {
        return toJson().toString();
    }

    public static Project fromJsonString(String s) {
        try {
            return fromJson(new JSONObject(s));
        } catch (Exception e) {
            return null;
        }
    }
}
