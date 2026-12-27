package com.novacut.mobile.models;

import android.graphics.Color;

import org.json.JSONObject;

import java.util.UUID;

/** A text overlay layer on the timeline. */
public class TextLayer {
    public String id = UUID.randomUUID().toString();
    public String text = "";
    public long startMs = 0;
    public long durationMs = 3000;

    /** Position normalized 0-1 across the canvas */
    public float posX = 0.5f;
    public float posY = 0.5f;
    public float sizeSp = 24f;
    public int color = Color.WHITE;
    /** 0 = transparent background */
    public int bgColor = 0;
    /** Font family name or asset path */
    public String font = "sans";

    // Animation
    /** "none", "shadow" or "glow" */
    public String fx = "none";
    /** Width of the outline: 0 to 6. */
    public float stroke = 0f;
    public int strokeColor = Color.BLACK;

    /** "none", "fade", "slide-up", "slide-down", "zoom", "pop", "bounce", "typewriter", "karaoke" */
    public String animIn = "none";
    /** "none", "fade", "slide-down", "zoom" */
    public String animOut = "none";

    /** Added by Magic Edit: the next run takes it out again. */
    public boolean magic = false;

    public long endMs() {
        return startMs + durationMs;
    }

    public TextLayer copy() {
        TextLayer t = fromJson(toJson());
        t.id = UUID.randomUUID().toString();
        return t;
    }

    public JSONObject toJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("id", id);
            o.put("text", text);
            o.put("startMs", startMs);
            o.put("durationMs", durationMs);
            o.put("posX", posX);
            o.put("posY", posY);
            o.put("sizeSp", sizeSp);
            o.put("color", color);
            o.put("bgColor", bgColor);
            o.put("font", font);
            o.put("animIn", animIn);
            o.put("animOut", animOut);
            o.put("fx", fx);
            o.put("stroke", stroke);
            o.put("strokeColor", strokeColor);
            if (magic) o.put("magic", true);
        } catch (Exception ignored) {}
        return o;
    }

    public static TextLayer fromJson(JSONObject o) {
        TextLayer t = new TextLayer();
        t.id = o.optString("id", t.id);
        t.text = o.optString("text", "");
        t.startMs = o.optLong("startMs", 0);
        t.durationMs = o.optLong("durationMs", 3000);
        t.posX = (float) o.optDouble("posX", 0.5);
        t.posY = (float) o.optDouble("posY", 0.5);
        t.sizeSp = (float) o.optDouble("sizeSp", 24);
        t.color = o.optInt("color", Color.WHITE);
        t.bgColor = o.optInt("bgColor", 0);
        t.font = o.optString("font", "sans");
        t.animIn = o.optString("animIn", "none");
        t.animOut = o.optString("animOut", "none");
        t.fx = o.optString("fx", "none");
        t.magic = o.optBoolean("magic", false);
        t.stroke = (float) o.optDouble("stroke", 0);
        t.strokeColor = o.optInt("strokeColor", Color.BLACK);
        return t;
    }
}
