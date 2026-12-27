package com.novacut.mobile.render;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;

import com.novacut.mobile.models.TextLayer;
import com.novacut.mobile.ui.ThemeHelper;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Titles and captions with their entrances, exits and styles, drawn as in app/js/render.js. */
final class TextPainter {
    private static final float ANIM_MS = 400;
    private static final Pattern WORD = Pattern.compile("\\S+");

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG);
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);

    TextPainter() {
        paint.setTextAlign(Paint.Align.CENTER);
        paint.setStrokeJoin(Paint.Join.ROUND);
    }

    private static final class Box {
        String[] lines;
        float size, lineH, w, h;
    }

    /** The lines of a title and the box they take. Leaves the title's font on the paint. */
    private Box measure(TextLayer t, String text, float H) {
        Box b = new Box();
        b.size = Math.max(12, Math.round(t.sizeSp * (H / 640)));
        paint.setTypeface(ThemeHelper.titleFont(t.font));
        paint.setTextSize(b.size);
        b.lines = text.split("\n", -1);
        if (b.lines.length > 8) b.lines = java.util.Arrays.copyOf(b.lines, 8);
        b.lineH = b.size * 1.25f;
        for (String line : b.lines) b.w = Math.max(b.w, paint.measureText(line));
        b.h = b.lineH * b.lines.length;
        return b;
    }

    /** The place of a title with its background, once its entrance is over. */
    RectF bounds(TextLayer t, float W, float H) {
        Box b = measure(t, t.text == null ? "" : t.text, H);
        float x = t.posX * W, y = t.posY * H, w = b.w / 2 + 14, h = b.h / 2 + 4;
        return new RectF(x - w, y - h, x + w, y + h);
    }

    void draw(Canvas canvas, TextLayer t, long localMs, float W, float H) {
        float alpha = 1, dy = 0, scale = 1;
        String shown = t.text, in = t.animIn == null ? "none" : t.animIn, out = t.animOut == null ? "none" : t.animOut;
        if (localMs < ANIM_MS) {
            float k = Math.max(0, localMs / ANIM_MS);
            switch (in) {
                case "fade":
                    alpha = k;
                    break;
                case "slide-up":
                    dy = (1 - k) * 45;
                    alpha = k;
                    break;
                case "slide-down":
                    dy = -(1 - k) * 45;
                    alpha = k;
                    break;
                case "zoom":
                    scale = 0.5f + 0.5f * k;
                    alpha = k;
                    break;
                case "pop":
                    scale = k < 0.7f ? 0.3f + k / 0.7f * 0.9f : 1.2f - (k - 0.7f) / 0.3f * 0.2f;
                    break;
                case "bounce":
                    dy = -(float) Math.abs(Math.cos(k * Math.PI * 2.5)) * (1 - k) * 70;
                    alpha = Math.min(1, k * 3);
                    break;
                case "typewriter": {
                    int end = Math.max(1, (int) (t.text.length() * k));
                    if (end < t.text.length() && Character.isLowSurrogate(t.text.charAt(end))) end++; // not half an emoji
                    shown = t.text.substring(0, end);
                    break;
                }
                default:
            }
        }
        long left = t.durationMs - localMs;
        if (!"none".equals(out) && left < ANIM_MS) {
            float k = Math.max(0, left / ANIM_MS);
            alpha *= k;
            if ("slide-down".equals(out)) dy += (1 - k) * 45;
            else if ("zoom".equals(out)) scale *= 0.6f + 0.4f * k;
        }
        if (alpha <= 0) return;

        Box b = measure(t, shown, H);
        canvas.save();
        canvas.translate(t.posX * W, t.posY * H + dy);
        canvas.scale(scale, scale);
        if (Color.alpha(t.bgColor) != 0) {
            fill.setColor(faded(t.bgColor, alpha));
            canvas.drawRoundRect(-b.w / 2 - 14, -b.h / 2 - 4, b.w / 2 + 14, b.h / 2 + 4, 10, 10, fill);
        }
        // The size of a shadow is given in a unit of its own: this is half the blur a browser is asked for.
        if ("shadow".equals(t.fx)) paint.setShadowLayer(radius(b.size * 0.09f), 0, b.size * 0.08f, faded(0xBF000000, alpha));
        else if ("glow".equals(t.fx)) paint.setShadowLayer(radius(b.size * 0.25f), 0, 0, faded(t.color, alpha));
        else paint.clearShadowLayer();
        if ("karaoke".equals(in)) {
            karaoke(canvas, t, b, localMs, H, alpha);
        } else {
            lines(canvas, t, b, t.color, H, alpha);
        }
        paint.clearShadowLayer();
        canvas.restore();
    }

    private static float radius(float sigma) {
        return Math.max(0.01f, (sigma - 0.5f) / 0.57735f);
    }

    private static int faded(int color, float alpha) {
        return Math.round(Color.alpha(color) * Math.min(1, alpha)) << 24 | color & 0xFFFFFF;
    }

    private float baseline(Box b, int line) {
        Paint.FontMetrics fm = paint.getFontMetrics();
        // The middle as a browser sees it: of the letters' own square, not of the room a line needs.
        return (line - (b.lines.length - 1) / 2f) * b.lineH - (fm.ascent + fm.descent) / 2 * b.size / (fm.descent - fm.ascent);
    }

    private void lines(Canvas canvas, TextLayer t, Box b, int color, float H, float alpha) {
        for (int i = 0; i < b.lines.length; i++) {
            float y = baseline(b, i);
            if (t.stroke > 0) {
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(t.stroke * (H / 640) * 2);
                paint.setColor(faded(t.strokeColor, alpha));
                canvas.drawText(b.lines[i], 0, y, paint);
                paint.setStyle(Paint.Style.FILL);
            }
            paint.setColor(faded(color, alpha));
            canvas.drawText(b.lines[i], 0, y, paint);
        }
    }

    /** Every word lights up in its turn; the ones still to come wait in white. */
    private void karaoke(Canvas canvas, TextLayer t, Box b, long localMs, float H, float alpha) {
        int words = 0, total = 0;
        for (Matcher m = WORD.matcher(t.text); m.find(); ) words++;
        for (String line : b.lines) total += line.length();
        double done = Math.min(1, Math.ceil((localMs + 1) / Math.max(1, t.durationMs - (double) ANIM_MS) * words) / Math.max(1, words));
        lines(canvas, t, b, t.color == Color.WHITE ? 0x8CFFFFFF : Color.WHITE, H, alpha);
        paint.clearShadowLayer();
        paint.setColor(faded(t.color, alpha));
        int before = 0;
        for (int i = 0; i < b.lines.length; i++) {
            String line = b.lines[i];
            // How much of this line has been said, by its share of the letters.
            double part = Math.max(0, Math.min(1, (done * Math.max(1, total) - before) / Math.max(1, line.length())));
            before += line.length();
            float w = paint.measureText(line), lit = wordEdge(line, part);
            if (lit <= 0) continue;
            float mid = (i - (b.lines.length - 1) / 2f) * b.lineH, from = isRtl(line) ? w / 2 - lit : -w / 2;
            canvas.save();
            canvas.clipRect(from, mid - b.lineH / 2, from + lit, mid + b.lineH / 2);
            canvas.drawText(line, 0, baseline(b, i), paint);
            canvas.restore();
        }
    }

    /** A line begins on the side that its first letter calls for. */
    private static boolean isRtl(String line) {
        for (int i = 0, letter; i < line.length(); i += Character.charCount(letter)) {
            letter = line.codePointAt(i);
            byte way = Character.getDirectionality(letter);
            if (way == Character.DIRECTIONALITY_LEFT_TO_RIGHT) return false;
            if (way == Character.DIRECTIONALITY_RIGHT_TO_LEFT || way == Character.DIRECTIONALITY_RIGHT_TO_LEFT_ARABIC) return true;
        }
        return false;
    }

    /** Width of the words of a line that are lit when {@code part} of its letters are: whole words only. */
    private float wordEdge(String line, double part) {
        if (part >= 1) return paint.measureText(line);
        int end = 0;
        for (Matcher m = WORD.matcher(line); m.find() && m.end() / (double) line.length() <= part + 1e-6; ) end = m.end();
        return end > 0 ? paint.measureText(line, 0, end) : 0;
    }
}
