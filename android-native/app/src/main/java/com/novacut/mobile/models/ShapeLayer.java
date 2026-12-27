package com.novacut.mobile.models;

import org.json.JSONObject;
import java.util.UUID;

/**
 * A vector shape overlay: arrow, circle, rectangle, line, pixelate.
 */
public class ShapeLayer {
    public String id = UUID.randomUUID().toString();
    /** "arrow", "circle", "rect", "line", "pixelate" */
    public String shape = "arrow";
    public long startMs;
    public long durationMs = 3000;
    /** 0..1 position (center) */
    public float posX = 0.5f;
    public float posY = 0.5f;
    /** 0..1 size (fraction of min(W,H)) */
    public float size = 0.2f;
    /** rotation degrees */
    public float rotation;
    public int color = 0xFF6366F1;
    /** In units of a picture that is 360 wide. */
    public float strokeWidth = 5f;
    /** true = filled, false = outline only */
    public boolean filled;

    public long endMs() {
        return startMs + durationMs;
    }

    public ShapeLayer copy() {
        ShapeLayer s = fromJson(toJson());
        s.id = UUID.randomUUID().toString();
        return s;
    }

    public JSONObject toJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("id", id);
            o.put("shape", shape);
            o.put("startMs", startMs);
            o.put("durationMs", durationMs);
            o.put("posX", posX);
            o.put("posY", posY);
            o.put("size", size);
            o.put("rotation", rotation);
            o.put("color", color);
            o.put("strokeWidth", strokeWidth);
            o.put("filled", filled);
        } catch (Exception ignored) {
        }
        return o;
    }

    public static ShapeLayer fromJson(JSONObject o) {
        ShapeLayer s = new ShapeLayer();
        if (o == null) return s;
        s.id = o.optString("id", s.id);
        s.shape = o.optString("shape", "arrow");
        s.startMs = o.optLong("startMs", 0);
        s.durationMs = o.optLong("durationMs", 3000);
        s.posX = (float) o.optDouble("posX", 0.5);
        s.posY = (float) o.optDouble("posY", 0.5);
        s.size = (float) o.optDouble("size", 0.2);
        s.rotation = (float) o.optDouble("rotation", 0);
        s.color = o.optInt("color", 0xFF6366F1);
        s.strokeWidth = (float) o.optDouble("strokeWidth", 5);
        s.filled = o.optBoolean("filled", false);
        return s;
    }
}
