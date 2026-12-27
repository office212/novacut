package com.novacut.mobile.text;

import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.TextLayer;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Subtitle files (SRT and WebVTT) become titles, and titles become a subtitle file. The same as app/js/captions.js. */
public final class Captions {
    private static final Pattern TIME = Pattern.compile("(?:(\\d+):)?(\\d{1,2}):(\\d{1,2})(?:[.,](\\d{1,3}))?");
    private static final int MOST = 1000, LONGEST = 300, MIN_MS = 500;

    private Captions() {
    }

    /** "00:01:02,500" or "01:02.500" in milliseconds, or -1. */
    static long time(String text) {
        Matcher m = TIME.matcher(text.trim());
        if (!m.matches()) return -1;
        long hours = m.group(1) == null ? 0 : Long.parseLong(m.group(1));
        String ms = ((m.group(4) == null ? "0" : m.group(4)) + "00").substring(0, 3);
        return ((hours * 60 + Long.parseLong(m.group(2))) * 60 + Long.parseLong(m.group(3))) * 1000 + Long.parseLong(ms);
    }

    /** The captions of a subtitle file, ready for the timeline. */
    public static List<TextLayer> parse(String source) {
        List<TextLayer> out = new ArrayList<>();
        for (String block : source.replace("\uFEFF", "").replace("\r", "").split("\n{2,}")) {
            String[] lines = block.split("\n");
            int at = 0;
            while (at < lines.length && !lines[at].contains("-->")) at++;
            if (at == lines.length || out.size() >= MOST) continue;
            String[] times = lines[at].split("-->");
            if (times.length < 2) continue;
            long from = time(times[0].trim().split("\\s+")[0]), to = time(times[1].trim().split("\\s+")[0]);
            StringBuilder text = new StringBuilder();
            for (int i = at + 1; i < lines.length; i++) if (!lines[i].trim().isEmpty()) text.append(lines[i]).append('\n');
            // Tags such as <i> and {\an8} are for players; the words are what we keep.
            String words = text.toString().replaceAll("<[^>]*>|\\{\\\\[^}]*\\}", "").trim();
            if (from < 0 || to <= from || words.isEmpty()) continue;
            out.add(layer(from, to - from, words.length() > LONGEST ? words.substring(0, LONGEST) : words));
        }
        return out;
    }

    /** A caption in the usual style: white with a black outline, low in the picture. */
    public static TextLayer layer(long startMs, long durationMs, String text) {
        TextLayer t = new TextLayer();
        t.text = text;
        t.startMs = startMs;
        t.durationMs = Math.max(MIN_MS, durationMs);
        t.posY = 0.86f;
        t.sizeSp = 24;
        t.stroke = 2.5f;
        t.fx = "shadow";
        return t;
    }

    /** Every title of the project as an SRT file, in the order they appear, or null when there are none. */
    public static String srt(Project p) {
        List<TextLayer> all = new ArrayList<>();
        for (TextLayer t : p.textLayers) if (t != null && t.text != null && !t.text.trim().isEmpty()) all.add(t);
        if (all.isEmpty()) return null;
        all.sort((a, b) -> Long.compare(a.startMs, b.startMs));
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < all.size(); i++) {
            TextLayer t = all.get(i);
            if (i > 0) out.append('\n');
            out.append(i + 1).append('\n').append(stamp(t.startMs)).append(" --> ").append(stamp(t.endMs())).append('\n')
                    .append(t.text.trim().replaceAll("\n{2,}", "\n")).append('\n');
        }
        return out.toString();
    }

    private static String stamp(long ms) {
        return String.format(Locale.US, "%02d:%02d:%02d,%03d", ms / 3600000, ms / 60000 % 60, ms / 1000 % 60, ms % 1000);
    }
}
