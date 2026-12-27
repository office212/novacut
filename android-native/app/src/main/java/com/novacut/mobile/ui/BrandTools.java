package com.novacut.mobile.ui;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.view.View;
import android.widget.LinearLayout;

import com.novacut.mobile.R;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.TextLayer;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/** The brand kit: name, phone, website and logo, and what is made of them. Also the before-and-after pair. */
final class BrandTools {
    private static final long CARD_MS = 3000;
    private static final int WHITE = 0xFFFFFFFF;

    private final EditorActivity ed;

    BrandTools(EditorActivity activity) {
        ed = activity;
    }

    // ---------- What is known about the brand ----------

    private SharedPreferences saved() {
        return ed.getSharedPreferences("branding", Context.MODE_PRIVATE);
    }

    String get(String key) {
        return saved().getString(key, "").trim();
    }

    void save(String name, String phone, String website) {
        saved().edit().putString("name", name).putString("phone", phone).putString("website", website).apply();
    }

    private String name() {
        return get("name").isEmpty() ? "NovaCut Studio" : get("name");
    }

    /** One line with the name and how to get in touch. */
    String banner() {
        return get("phone").isEmpty() ? name() : name() + " \u2022 " + get("phone");
    }

    /** The logo's file, or null. */
    String logo() {
        String path = get("logo");
        return !path.isEmpty() && new File(path).exists() ? path : null;
    }

    View logoView() {
        Ui.Picture p = new Ui.Picture(ed, 1, Tokens.R_SM);
        p.setLayoutParams(Ui.size(Ui.dp(ed, 40), Ui.dp(ed, 40)));
        new Thread(() -> {
            Bitmap b = ed.files.decodeBitmap(logo());
            ed.runOnUiThread(() -> p.setBitmap(b));
        }).start();
        return p;
    }

    void pickLogo() {
        ed.imports.pickImage(uri -> new Thread(() -> {
            boolean ok = copyLogo(uri);
            ed.runOnUiThread(() -> {
                ed.toast(ed.getString(ok ? R.string.logoSaved : R.string.logoFailed));
                ed.renderShelf();
            });
        }).start());
    }

    private boolean copyLogo(Uri uri) {
        File to = new File(new File(ed.getFilesDir(), "branding"), "logo.png");
        to.getParentFile().mkdirs();
        try (InputStream in = ed.getContentResolver().openInputStream(uri); OutputStream out = new FileOutputStream(to)) {
            byte[] some = new byte[65536];
            for (int n; (n = in.read(some)) > 0; ) out.write(some, 0, n);
        } catch (Exception e) {
            return false;
        }
        saved().edit().putString("logo", to.getAbsolutePath()).apply();
        return true;
    }

    // ---------- Opening and ending ----------

    private TextLayer line(String text, long startMs, long endMs, float posY, float sizeSp, int color, String animIn) {
        TextLayer t = new TextLayer();
        t.text = text;
        t.startMs = startMs;
        t.durationMs = endMs - startMs;
        t.posY = posY;
        t.sizeSp = sizeSp;
        t.color = color;
        t.animIn = animIn;
        return t;
    }

    /**
     * The logo, right above the name. It has the whole frame, of which it takes {@code size}, or less if it is tall.
     *
     * @param shape  its width divided by its height
     * @param bottom where it ends, from 0 (top of the frame) to 1
     */
    private Clip logoClip(String path, float shape, long startMs, float size, float bottom) {
        float tall = Math.min(1, (float) ed.project.outW / ed.project.outH / shape); // the height of the whole logo in the frame, at full size
        float scale = Math.min(size, 0.24f / tall);
        Clip c = new Clip();
        c.type = "image";
        c.src = path;
        c.name = ed.getString(R.string.logo);
        c.pip = true;
        c.pipCorner = Clip.FREE;
        c.fit = "fit";
        c.startMs = startMs;
        c.durationMs = CARD_MS;
        c.scale = Math.round(scale * 1000) / 1000f;
        c.posY = Math.round((2 * bottom - scale * tall - 1) * 1000) / 1000f;
        return c;
    }

    /** The width of a picture divided by its height, or 0 if it can't be read. */
    private static float shapeOf(String path) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        if (path != null) BitmapFactory.decodeFile(path, o);
        return o.outWidth > 0 && o.outHeight > 0 ? (float) o.outWidth / o.outHeight : 0;
    }

    /** The name over the beginning of the video, and a dark card with everything at its end. */
    void addOpeningAndEnding() {
        String logo = logo(), phone = get("phone"), website = get("website");
        float shape = shapeOf(logo);
        ed.commit(() -> {
            TextLayer name = line(name(), 0, CARD_MS, 0.48f, 34, WHITE, "zoom");
            name.fx = "shadow"; // to be read over any picture
            ed.project.textLayers.add(name);
            if (!phone.isEmpty()) {
                TextLayer t = line(phone, 300, CARD_MS, 0.62f, 22, Tokens.ACCENT, "fade");
                t.fx = "shadow";
                ed.project.textLayers.add(t);
            }

            Clip card = new Clip();
            card.type = "color";
            card.src = "#0A0A0A";
            card.name = name();
            card.durationMs = CARD_MS;
            ed.project.clips.add(card);
            ed.project.relayoutClips();
            long from = card.startMs, to = from + CARD_MS;
            ed.project.textLayers.add(line(name(), from, to, 0.42f, 32, WHITE, "fade"));
            if (!phone.isEmpty()) ed.project.textLayers.add(line(phone, from + 200, to, 0.56f, 28, Tokens.ACCENT, "slide-up"));
            if (!website.isEmpty()) ed.project.textLayers.add(line(website, from + 400, to, 0.68f, 22, WHITE, "fade"));
            if (shape > 0) {
                ed.project.clips.add(logoClip(logo, shape, 0, 0.35f, 0.42f));
                ed.project.clips.add(logoClip(logo, shape, from, 0.4f, 0.36f));
            }
        });
        ed.toast(ed.getString(R.string.brandAdded));
    }

    // ---------- Before and after ----------

    /** Compares two photos and puts them on the timeline one after the other, each with its label. */
    void openBeforeAfter() {
        ed.pause();
        Sheet s = new Sheet(ed, ed.getString(R.string.beforeAfter));
        final String[] photos = new String[2];
        int found = 0;
        for (Clip c : ed.project.clips) {
            if (found < 2 && c != null && !c.pip && "image".equals(c.type) && c.src != null) photos[found++] = c.src;
        }
        BeforeAfterSliderView compare = new BeforeAfterSliderView(ed);
        s.body.addView(compare, Ui.size(Ui.FILL, Ui.dp(ed, 220)));
        Ui.Btn add = new Ui.Btn(ed, Ui.PRIMARY, R.drawable.ic_plus, ed.getString(R.string.addToTimeline)).large();
        Runnable load = () -> {
            add.setEnabled(photos[0] != null && photos[1] != null);
            new Thread(() -> {
                Bitmap before = photos[0] == null ? null : ed.files.decodeBitmap(photos[0]);
                Bitmap after = photos[1] == null ? null : ed.files.decodeBitmap(photos[1]);
                ed.runOnUiThread(() -> compare.setBitmaps(before, after));
            }).start();
        };
        Ui.Grid pick = Ui.Grid.columns(ed, 2, 8);
        for (int i = 0; i < 2; i++) {
            final int at = i;
            pick.addView(Ui.btn(ed, R.drawable.ic_image, ed.getString(i == 0 ? R.string.beforePhoto : R.string.afterPhoto), () -> ed.imports.pickImage(uri -> {
                String path = ed.files.copyPickedImage(uri);
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                if (path != null) BitmapFactory.decodeFile(path, o);
                if (o.outWidth <= 0) { // not a picture: the one that is there stays
                    ed.toast(ed.getString(R.string.imageLoadFailed));
                    return;
                }
                photos[at] = path;
                load.run();
            })).narrow());
        }
        s.add(pick);
        s.add(add.tap(() -> {
            s.dismiss();
            addPair(photos[0], photos[1]);
        }));
        load.run();
        s.show();
    }

    private Clip photo(String src, int name) {
        Clip c = new Clip();
        c.type = "image";
        c.src = src;
        c.name = ed.getString(name);
        c.durationMs = CARD_MS;
        return c;
    }

    private void addPair(String before, String after) {
        Clip a = photo(before, R.string.beforeName), b = photo(after, R.string.afterName);
        b.transitionIn = "fade";
        ed.commit(() -> {
            if (ed.project.dropStarter()) ed.preview.seekTo(0);
            ed.project.appendClip(a);
            ed.project.appendClip(b);
            ed.project.relayoutClips();
            for (Clip c : new Clip[]{a, b}) {
                TextLayer t = line(ed.getString(c == a ? R.string.beforeLabel : R.string.afterLabel), c.startMs, c.startMs + CARD_MS, 0.12f, 30, c == a ? WHITE : Tokens.ACCENT, "none");
                t.bgColor = 0xCC000000;
                ed.project.textLayers.add(t);
            }
            ed.choose(a);
        });
        ed.toast(ed.getString(R.string.beforeAfterAdded));
    }
}
