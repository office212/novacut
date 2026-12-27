package com.novacut.mobile.ui;

import android.content.Context;
import android.graphics.Bitmap;
import android.media.MediaMetadataRetriever;
import android.os.Build;

import com.novacut.mobile.StudioData;
import com.novacut.mobile.audio.Beats;
import com.novacut.mobile.audio.BuiltIn;
import com.novacut.mobile.audio.Synth;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.TextLayer;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.ToLongFunction;

/**
 * Makes the first cut. Looks at every recording to find its best parts, cuts them to the beat of a track,
 * and adds movement, transitions, a look, sound and a title. The same as app/js/magic.js: what it leaves is
 * a normal project, everything can be changed afterwards, and one Undo removes it.
 */
public final class MagicEdit {
    static final int MIN_ITEM_MS = 500;
    private static final int MAX_BEATS = 16;

    /** One style: the pace, the music and everything that is added to the clips. */
    public static final class Style {
        public final String id, icon, genre, look, sfx;
        final int[] pattern, colors = new int[2];
        final int least;
        final String[] transitions, motions;
        final JSONObject title;

        Style(JSONObject o) throws JSONException {
            id = o.getString("id");
            icon = o.getString("icon");
            genre = o.getString("genre");
            look = o.getString("look");
            sfx = o.optString("sfx", "");
            least = o.getInt("min");
            title = o.getJSONObject("title");
            JSONArray beats = o.getJSONArray("pattern");
            pattern = new int[beats.length()];
            for (int i = 0; i < pattern.length; i++) pattern[i] = beats.getInt(i);
            for (int i = 0; i < 2; i++) colors[i] = 0xFF000000 | Integer.parseInt(o.getJSONArray("colors").getString(i).substring(1), 16);
            transitions = strings(o.getJSONArray("transitions"));
            motions = strings(o.getJSONArray("motions"));
        }
    }

    /** What the user can choose besides the style. */
    public static final class Options {
        /** The length to aim for; 0 leaves it to the clips. */
        long targetMs;
        boolean title = true, sfx = true;
        /** Which take: another number gives another cut in the same style. */
        int seed;

        Options with(int seed) {
            Options o = new Options();
            o.targetMs = targetMs;
            o.title = title;
            o.sfx = sfx;
            o.seed = seed;
            return o;
        }
    }

    /** What is worth seeing at a moment of a recording. */
    static final class Score {
        final long ms;
        final double score;

        Score(long ms, double score) {
            this.ms = ms;
            this.score = score;
        }
    }

    public static final List<Style> STYLES = new ArrayList<>();
    static final List<Integer> LENGTHS = new ArrayList<>();
    private static final List<String> MOVING;
    private static final JSONObject MOTIONS;
    /** What was found in the recordings that were looked at, by their files. */
    static final Map<String, List<Score>> SCORES = Collections.synchronizedMap(new HashMap<>());

    static {
        try {
            JSONArray all = new JSONArray(StudioData.STYLES), lengths = new JSONArray(StudioData.LENGTHS);
            for (int i = 0; i < all.length(); i++) STYLES.add(new Style(all.getJSONObject(i)));
            for (int i = 0; i < lengths.length(); i++) LENGTHS.add(lengths.getInt(i));
            MOVING = java.util.Arrays.asList(strings(new JSONArray(StudioData.MOVING)));
            MOTIONS = new JSONObject(StudioData.MOTIONS);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private MagicEdit() {
    }

    static String[] strings(JSONArray a) throws JSONException {
        String[] out = new String[a.length()];
        for (int i = 0; i < out.length; i++) out[i] = a.getString(i);
        return out;
    }

    static Style style(String id) {
        for (Style s : STYLES) if (s.id.equals(id)) return s;
        return STYLES.get(0);
    }

    /** The clips that a cut can be made of: the user's own, or the built-in ones when there are no others. */
    static List<Clip> material(Project p) {
        List<Clip> main = new ArrayList<>(), own = new ArrayList<>();
        for (Clip c : p.clips) {
            if (c == null || c.magic || c.isOverlay()) continue;
            main.add(c);
            if (isOwn(c)) own.add(c);
        }
        return own.isEmpty() ? main : own;
    }

    static boolean isOwn(Clip c) {
        return "image".equals(c.type) || "video".equals(c.type);
    }

    /** The user's own music, which the cut then follows; or null. */
    static AudioClip ownMusic(Project p) {
        for (AudioClip a : p.audioTracks) if (a != null && "music".equals(a.type) && !isOurs(a) && !a.muted) return a;
        return null;
    }

    /** From the library, or one of the three tunes of earlier versions, which were kept as files. */
    private static boolean isOurs(AudioClip a) {
        return BuiltIn.is(a.src) || a.src != null && a.src.matches(".*/files/music_[^/]*\\.wav");
    }

    // ---------- Looking at the recordings ----------

    /**
     * Looks at a recording at up to 24 moments and says how much there is to see in each: detail (a sharp,
     * well lit picture) and movement. Empty if the file can't be read. Not for the UI thread.
     */
    static List<Score> look(String path) {
        List<Score> out = new ArrayList<>();
        MediaMetadataRetriever file = new MediaMetadataRetriever();
        try {
            file.setDataSource(path);
            String length = file.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            double total = length == null ? 0 : Long.parseLong(length);
            if (total <= 0) return out;
            int count = (int) Math.max(6, Math.min(24, Math.round(total / 1000)));
            final int w = 32, h = 18;
            double[][] seen = new double[count][];
            int[] all = new int[w * h];
            float[] before = null;
            for (int i = 0; i < count; i++) {
                double ms = total * (i + 0.5) / count;
                Bitmap b = Build.VERSION.SDK_INT >= 27
                        ? file.getScaledFrameAtTime((long) (ms * 1000), MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 128, 128)
                        : file.getFrameAtTime((long) (ms * 1000), MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                if (b == null) return out;
                Bitmap.createScaledBitmap(b, w, h, true).getPixels(all, 0, w, 0, 0, w, h);
                float[] light = new float[all.length];
                double sum = 0, spread = 0, moved = 0;
                for (int j = 0; j < all.length; j++) {
                    light[j] = 0.299f * (all[j] >> 16 & 255) + 0.587f * (all[j] >> 8 & 255) + 0.114f * (all[j] & 255);
                    sum += light[j];
                }
                double mean = sum / all.length;
                for (int j = 0; j < all.length; j++) {
                    spread += (light[j] - mean) * (light[j] - mean);
                    if (before != null) moved += Math.abs(light[j] - before[j]);
                }
                seen[i] = new double[]{ms, Math.sqrt(spread / all.length), moved / all.length, mean};
                before = light;
            }
            double detail = 1e-6, motion = 1e-6;
            for (double[] s : seen) {
                detail = Math.max(detail, s[1]);
                motion = Math.max(motion, s[2]);
            }
            for (int i = 0; i < count; i++) {
                double[] s = seen[i];
                // The first and last moments are often the camera being picked up and put down.
                out.add(new Score(Math.round(s[0]), (0.45 * s[1] / detail + 0.45 * s[2] / motion + (s[3] > 40 && s[3] < 220 ? 0.1 : 0))
                        * (i == 0 || i == count - 1 ? 0.8 : 1)));
            }
        } catch (Exception e) {
            out.clear();
        } finally {
            try {
                file.release();
            } catch (Exception ignored) {
                // It is gone either way.
            }
        }
        return out;
    }

    /**
     * Where to take {@code count} parts of {@code lenMs} from a recording: the parts with the most to see, without
     * two of them on the same moment, in the order they were filmed. Without scores, they are spread evenly.
     */
    static List<Long> bestParts(List<Score> scores, double sourceMs, double lenMs, int count, int take) {
        List<Long> out = new ArrayList<>();
        double room = Math.max(0, sourceMs - lenMs);
        if (room == 0 || scores == null || scores.isEmpty()) {
            for (int j = 0; j < count; j++) out.add(room == 0 ? 0 : Math.round(room * Math.min(1, (j + 1 + (take % 3) * 0.3) / (count + 1))));
            return out;
        }
        double step = Math.max(100, Math.min(500, lenMs / 4));
        List<double[]> options = new ArrayList<>(), chosen = new ArrayList<>(); // start and score
        for (double start = 0; start <= room; start += step) {
            double sum = 0, mid = start + lenMs / 2;
            int inside = 0;
            Score near = scores.get(0);
            for (Score s : scores) {
                if (s.ms >= start && s.ms <= start + lenMs) {
                    sum += s.score;
                    inside++;
                }
                if (Math.abs(s.ms - mid) < Math.abs(near.ms - mid)) near = s;
            }
            options.add(new double[]{Math.round(start), inside > 0 ? sum / inside : near.score});
        }
        options.sort((a, b) -> a[1] != b[1] ? Double.compare(b[1], a[1]) : Double.compare(a[0], b[0]));
        int skip = take % 3; // another take starts from the next best place
        for (double gap : new double[]{lenMs * 1.25, lenMs, lenMs / 2, 0}) {
            for (double[] o : options) {
                if (chosen.size() >= count) break;
                boolean apart = !chosen.contains(o);
                for (double[] c : chosen) apart &= Math.abs(c[0] - o[0]) >= gap;
                if (!apart) continue;
                if (skip > 0 && gap > 0 && options.size() > count + skip) {
                    skip--;
                    continue;
                }
                chosen.add(o);
            }
        }
        for (double[] c : chosen) out.add((long) c[0]);
        Collections.sort(out);
        return out;
    }

    // ---------- The cut ----------

    /** One part of the cut. */
    private static final class Part {
        final Clip clip;
        final boolean extra;
        int beats;
        long from;
        double window;

        Part(Clip clip, int beats, boolean extra) {
            this.clip = clip;
            this.beats = beats;
            this.extra = extra;
        }
    }

    private static int uses(List<Part> plan, Clip c) {
        int n = 0;
        for (Part x : plan) if (x.clip == c) n++;
        return n;
    }

    private static int beats(List<Part> plan) {
        int n = 0;
        for (Part x : plan) n += x.beats;
        return n;
    }

    /** Takes out what an earlier Magic Edit added, so that a second run starts from the same material. */
    private static void takeOut(Project p) {
        p.clips.removeIf(c -> c != null && c.magic);
        p.audioTracks.removeIf(a -> a != null && a.magic);
        p.textLayers.removeIf(t -> t != null && t.magic);
    }

    /**
     * Rebuilds the project in a style. Returns how many clips are in the cut.
     *
     * @param musicBeats the beats of ownMusic(), or null
     * @param sourceMs   how long the file of a video is; 0 if that isn't known
     */
    static int apply(Context ctx, Project p, Style style, Options o, List<Long> musicBeats, ToLongFunction<Clip> sourceMs) {
        takeOut(p);
        List<Clip> picked = material(p), overlays = new ArrayList<>();
        for (Clip c : p.clips) if (c != null && c.isOverlay()) overlays.add(c);
        if (picked.isEmpty()) return 0;
        AudioClip music = ownMusic(p);
        double found = music == null ? 0 : Beats.interval(musicBeats);
        final Synth.Track track = Synth.track(style.genre);
        final double beat = found > 0 ? found : track.beatMs();
        ToLongFunction<Clip> roomOf = c -> {
            long ms = "video".equals(c.type) ? sourceMs.applyAsLong(c) : 0;
            return ms > 0 ? ms : Long.MAX_VALUE / 1024;
        };

        // The plan: one part for every clip, and more parts of long recordings when there is time to fill.
        List<Part> plan = new ArrayList<>();
        for (int i = 0; i < picked.size(); i++) plan.add(new Part(picked.get(i), style.pattern[(i + o.seed) % style.pattern.length], false));
        final int want = o.targetMs > 0 ? (int) Math.max(4, Math.round(o.targetMs / beat / 4) * 4) : 0;
        if (want > 0 || picked.size() <= 3) {
            for (int round = 0; round < 3; round++) {
                boolean added = false;
                for (Clip c : picked) {
                    boolean enough = want > 0 ? beats(plan) * Math.min(2, MAX_BEATS / 8) >= want : plan.size() >= picked.size() * 2;
                    int uses = uses(plan, c);
                    if (enough || !"video".equals(c.type) || uses >= 4 || roomOf.applyAsLong(c) < (uses + 1) * 4 * beat * 1.6) continue;
                    int at = 0;
                    for (int i = 0; i < plan.size(); i++) if (plan.get(i).clip == c) at = i;
                    plan.add(at + 1, new Part(c, style.pattern[(plan.size() + o.seed) % style.pattern.length], true));
                    added = true;
                }
                if (!added) break;
            }
        }
        if (want > 0) {
            double k = (double) want / beats(plan);
            for (Part x : plan) x.beats = (int) Math.max(style.least, Math.min(MAX_BEATS, Math.round(x.beats * k)));
        }
        // No part may be longer than its share of the recording it comes from.
        for (Part x : plan) {
            double share = (double) roomOf.applyAsLong(x.clip) / uses(plan, x.clip);
            if (x.beats * beat > share) x.beats = (int) (share / beat);
        }
        // Rounding leaves a beat or two: give them to the shortest parts, or take them from the longest.
        for (int guard = 0; want > 0 && guard < 400 && beats(plan) != want; guard++) {
            int dir = beats(plan) < want ? 1 : -1;
            Part best = null;
            for (Part x : plan) {
                boolean able = x.beats > 0 && (dir > 0 ? x.beats < MAX_BEATS && (x.beats + 1) * beat <= (double) roomOf.applyAsLong(x.clip) / uses(plan, x.clip)
                        : x.beats > style.least);
                if (able && (best == null || dir * (x.beats - best.beats) < 0)) best = x;
            }
            if (best == null) break;
            best.beats += dir;
        }

        // Recordings: where each part starts.
        for (Clip c : picked) {
            if (!"video".equals(c.type)) continue;
            double longest = MIN_ITEM_MS, room = roomOf.applyAsLong(c);
            for (Part x : plan) if (x.clip == c) longest = Math.max(longest, x.beats * beat);
            longest = Math.min(longest, room);
            // Nobody knows how long this one is: it starts where it did.
            if (sourceMs.applyAsLong(c) <= 0) {
                for (Part x : plan) if (x.clip == c) x.from = c.srcStartMs;
                continue;
            }
            List<Long> parts = bestParts(SCORES.get(c.src), room, longest, uses(plan, c), o.seed);
            int j = 0;
            for (Part x : plan) {
                if (x.clip != c) continue;
                x.from = parts.get(Math.min(j++, parts.size() - 1));
                x.window = longest;
            }
        }

        List<Clip> cut = new ArrayList<>();
        double cursor = 0;
        for (int i = 0; i < plan.size(); i++) {
            Part x = plan.get(i);
            Clip c = x.extra ? x.clip.copy() : x.clip;
            c.magic = x.extra;
            long room = roomOf.applyAsLong(x.clip), length;
            if (x.beats > 0) {
                length = Math.round(cursor + x.beats * beat) - Math.round(cursor);
                cursor += x.beats * beat;
            } else { // a recording shorter than a beat is used whole
                length = Math.max(100, room / uses(plan, x.clip));
                cursor += length;
            }
            c.speed = 1;
            c.reversed = c.freezeFrame = false;
            c.filter = style.look;
            c.durationMs = length;
            c.transitionMs = Math.max(150, Math.min(600, Math.round(length / 3.0)));
            if ("video".equals(c.type)) c.srcStartMs = Math.max(0, Math.min(Math.round(x.from + Math.max(0, x.window - length) / 2), room - length));
            c.transitionIn = i == 0 ? "none" : style.transitions[(i - 1 + o.seed) % style.transitions.length];
            c.applyMotion(motion(style.motions[(i + o.seed) % style.motions.length]));
            cut.add(c);
        }
        p.clips.clear();
        p.clips.addAll(cut);
        p.clips.addAll(overlays);
        p.relayoutClips();
        long total = 0;
        p.markers.clear();
        for (Clip c : cut) {
            if (total > 0) p.markers.add(c.startMs);
            total += c.durationMs;
        }

        if (music != null) {
            music.startMs = 0;
            music.durationMs = total;
            if (music.fadeInMs == 0) music.fadeInMs = 300;
            music.fadeOutMs = 1200;
            music.duck = true;
        } else {
            p.audioTracks.removeIf(a -> a != null && "music".equals(a.type) && isOurs(a)); // a muted song of the user stays
            AudioClip a = sound("music", BuiltIn.music(track.id), track.name, 0, total, 0.85f);
            a.fadeInMs = 200;
            a.fadeOutMs = Math.min(1500, Math.round(total / 3.0));
            a.duck = true;
            p.audioTracks.add(a);
        }
        if (o.sfx && !style.sfx.isEmpty()) {
            Synth.Effect effect = Synth.effect(style.sfx);
            long lead = "impact".equals(style.sfx) ? 0 : Math.round(effect.ms * 0.4); // a whoosh starts before the cut it leads to
            int left = 12;
            for (Clip c : cut.subList(1, cut.size())) {
                if (!MOVING.contains(c.transitionIn) || left-- <= 0) continue;
                p.audioTracks.add(sound("sfx", BuiltIn.effect(effect.id), Names.effect(ctx, effect.id), Math.max(0, c.startMs - lead), effect.ms, 0.5f));
            }
        }
        if (o.title && p.textLayers.isEmpty()) {
            TextLayer t = new TextLayer();
            t.text = p.name;
            t.magic = true;
            t.startMs = 200;
            t.durationMs = Math.max(MIN_ITEM_MS, Math.min(3000, total - 400));
            t.sizeSp = 40;
            t.animOut = "fade";
            t.animIn = style.title.optString("animIn", "fade");
            t.font = style.title.optString("font", "sans");
            t.fx = style.title.optString("fx", "none");
            p.textLayers.add(t);
        }
        return cut.size();
    }

    /** The steps of a ready-made movement, or null for none. */
    static JSONArray motion(String name) {
        return MOTIONS.optJSONArray(name);
    }

    private static AudioClip sound(String type, String src, String name, long startMs, long durationMs, float volume) {
        AudioClip a = new AudioClip();
        a.type = type;
        a.src = src;
        a.name = name;
        a.magic = true;
        a.startMs = startMs;
        a.durationMs = durationMs;
        a.volume = volume;
        return a;
    }

    static String name(Context ctx, Style s) {
        return ctx.getString(WebText.of("magic_" + s.id));
    }

    static String sub(Context ctx, Style s) {
        return ctx.getString(WebText.of("magicSub_" + s.id));
    }
}
