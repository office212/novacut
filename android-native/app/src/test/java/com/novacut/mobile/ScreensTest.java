package com.novacut.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import com.novacut.mobile.ui.EditorActivity;
import com.novacut.mobile.ui.MainActivity;
import com.novacut.mobile.ui.SettingsActivity;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.shadows.ShadowDialog;

import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.TimeUnit;

/**
 * Opens every main screen with real Android drawing code and saves pictures to
 * build/screens, so design changes can be reviewed in seconds without a phone.
 */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = 36, qualifiers = "w411dp-h891dp-xxhdpi")
public class ScreensTest {
    private final File out = new File("build/screens");

    private void prefs(String lang, boolean dark) {
        RuntimeEnvironment.getApplication().getSharedPreferences("settings", Context.MODE_PRIVATE)
                .edit().putString("lang", lang).putBoolean("dark_mode", dark).commit();
    }

    private void settle() throws Exception {
        for (int i = 0; i < 12; i++) {
            Shadows.shadowOf(Looper.getMainLooper()).idleFor(60, TimeUnit.MILLISECONDS);
            Thread.sleep(40);
        }
    }

    private void shot(Activity a, String name) throws Exception {
        settle();
        View v = a.getWindow().getDecorView();
        int w = v.getWidth(), h = v.getHeight();
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        v.draw(c);
        Dialog d = ShadowDialog.getLatestDialog();
        if (d != null && d.isShowing() && d.getWindow() != null) {
            c.drawColor(0x99000000);
            View dv = d.getWindow().getDecorView();
            dv.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
                    View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.AT_MOST));
            dv.layout(0, 0, dv.getMeasuredWidth(), dv.getMeasuredHeight());
            c.translate(0, h - dv.getHeight());
            dv.draw(c);
        }
        out.mkdirs();
        try (FileOutputStream f = new FileOutputStream(new File(out, name + ".png"))) {
            b.compress(Bitmap.CompressFormat.PNG, 100, f);
        }
    }

    private static View find(View v, String text) {
        if (v.getVisibility() != View.VISIBLE) return null;
        if (v instanceof TextView && text.contentEquals(((TextView) v).getText())) return v;
        if (text.contentEquals(String.valueOf(v.getContentDescription()))) return v;
        if (v instanceof ViewGroup) {
            for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) {
                View f = find(((ViewGroup) v).getChildAt(i), text);
                if (f != null) return f;
            }
        }
        return null;
    }

    private void tap(Activity a, String text) throws Exception {
        settle();
        Dialog d = ShadowDialog.getLatestDialog();
        View root = d != null && d.isShowing() ? d.getWindow().getDecorView() : a.getWindow().getDecorView();
        View v = find(root, text);
        assertTrue("Button not on screen: " + text, v != null);
        while (v != null && !v.hasOnClickListeners()) v = v.getParent() instanceof View ? (View) v.getParent() : null;
        assertTrue("Not tappable: " + text, v != null);
        v.performClick();
        settle();
    }

    private static View find(View v, Class<?> type) {
        if (type.isInstance(v)) return v;
        if (v instanceof ViewGroup) {
            for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) {
                View f = find(((ViewGroup) v).getChildAt(i), type);
                if (f != null) return f;
            }
        }
        return null;
    }

    /** Taps the video lane of the timeline, just right of the playhead. */
    private void tapFirstClip(Activity a) throws Exception {
        View t = find(a.getWindow().getDecorView(), com.novacut.mobile.ui.TimelineView.class);
        float d = t.getResources().getDisplayMetrics().density, x = t.getWidth() / 2f + 60 * d, y = 60 * d;
        long now = android.os.SystemClock.uptimeMillis();
        t.dispatchTouchEvent(android.view.MotionEvent.obtain(now, now, android.view.MotionEvent.ACTION_DOWN, x, y, 0));
        t.dispatchTouchEvent(android.view.MotionEvent.obtain(now, now + 30, android.view.MotionEvent.ACTION_UP, x, y, 0));
        settle();
    }

    private void close() {
        Dialog d = ShadowDialog.getLatestDialog();
        if (d != null) d.dismiss();
    }

    /** Home -> demo project -> editor with its tools and sheets. */
    private void tour(String lang, boolean dark, String[] t) throws Exception {
        prefs(lang, dark);
        String p = lang + (dark ? "-dark-" : "-light-");
        MainActivity home = Robolectric.buildActivity(MainActivity.class).setup().get();
        shot(home, p + "1-home-empty");
        tap(home, t[0]);
        Intent i = Shadows.shadowOf(home).getNextStartedActivity();
        assertTrue(i != null);
        EditorActivity ed = Robolectric.buildActivity(EditorActivity.class, i).setup().get();
        shot(ed, p + "2-editor");
        for (int k = 1; k < t.length; k++) {
            tap(ed, t[k]);
            shot(ed, p + (char) ('2' + k) + "-" + k);
            close();
        }
        tapFirstClip(ed);
        shot(ed, p + "8-clip-tools");
        if (dark) {
            for (String tool : "he".equals(lang)
                    ? new String[]{"\u05E4\u05D9\u05DC\u05D8\u05E8"} : new String[]{"Filter", "Adjust", "Style"}) {
                tap(ed, tool);
                shot(ed, p + "8-" + ("he".equals(lang) ? "filter" : tool.toLowerCase()));
                ed.onBackPressed();
            }
        }
        home = Robolectric.buildActivity(MainActivity.class).setup().get();
        shot(home, p + "9-home");
    }

    @Test
    public void englishDark() throws Exception {
        tour("en", true, new String[]{"Demo reel", "Magic", "Format", "More", "Export", "Text"});
        Activity s = Robolectric.buildActivity(SettingsActivity.class).setup().get();
        shot(s, "en-dark-settings");
    }

    /** How far a view is from the screen's right edge, or from its left edge, in dp. */
    private static float gap(Activity a, String text, boolean fromRight) {
        View v = find(a.getWindow().getDecorView(), text);
        int[] at = new int[2];
        v.getLocationInWindow(at);
        int px = fromRight ? a.getWindow().getDecorView().getWidth() - at[0] - v.getWidth() : at[0];
        return px / a.getResources().getDisplayMetrics().density;
    }

    @Test
    public void hebrewHeadersKeepTheirMargins() throws Exception {
        prefs("he", true);
        MainActivity home = Robolectric.buildActivity(MainActivity.class).setup().get();
        settle();
        assertEquals("home title", 16, gap(home, "NovaCut", true), 1);
        tap(home, "\u05E1\u05E8\u05D8\u05D5\u05DF \u05D4\u05D3\u05D2\u05DE\u05D4");
        Intent i = Shadows.shadowOf(home).getNextStartedActivity();
        EditorActivity ed = Robolectric.buildActivity(EditorActivity.class, i).setup().get();
        settle();
        assertEquals("export button", 12, gap(ed, "\u05D9\u05D9\u05E6\u05D5\u05D0", false), 1);
    }

    @Test
    public void hebrewDark() throws Exception {
        tour("he", true, new String[]{"\u05E1\u05E8\u05D8\u05D5\u05DF \u05D4\u05D3\u05D2\u05DE\u05D4", "\u05E7\u05E1\u05DD"});
    }

    @Test
    public void englishLight() throws Exception {
        tour("en", false, new String[]{"Demo reel", "Magic"});
    }
}
