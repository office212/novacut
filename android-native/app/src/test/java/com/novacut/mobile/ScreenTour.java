package com.novacut.mobile;

import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.ScrollView;
import android.widget.TextView;

import com.novacut.mobile.models.Project;
import com.novacut.mobile.ui.EditorActivity;
import com.novacut.mobile.ui.MainActivity;
import com.novacut.mobile.ui.TimelineView;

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
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.TimeUnit;

/**
 * Opens every screen with real Android drawing code. It checks the rules of the design system on each
 * (text of 12sp or more, 40dp to touch, every button named, nothing cut off or outside the screen) and
 * saves pictures to build/screens, so a change of the design can be reviewed without a phone.
 */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = 36, qualifiers = "w411dp-h891dp-xxhdpi")
public abstract class ScreenTour {
    private final File out = new File("build/screens");
    private final Set<String> wrong = new TreeSet<>();
    private String prefix = "";
    /** Without pictures it is much faster, and the rules are checked all the same. */
    boolean pictures = true;

    final void settings(String lang, boolean dark, String prefix) {
        this.prefix = prefix;
        RuntimeEnvironment.getApplication().getSharedPreferences("settings", Context.MODE_PRIVATE)
                .edit().putString("lang", lang).putBoolean("dark_mode", dark).commit();
    }

    /** Lets pictures load, which happens in threads of their own. */
    final void settle() throws Exception {
        for (int i = 0; i < (pictures ? 8 : 2); i++) {
            Shadows.shadowOf(Looper.getMainLooper()).idleFor(pictures ? 60 : 240, TimeUnit.MILLISECONDS);
            Thread.sleep(pictures ? 15 : 5);
        }
    }

    static Dialog dialog() {
        Dialog d = ShadowDialog.getLatestDialog();
        return d != null && d.isShowing() && d.getWindow() != null ? d : null;
    }

    static void close() {
        while (dialog() != null) dialog().dismiss();
    }

    /** Checks a screen, or the dialog on it, and saves a picture. */
    final void shot(Activity a, String name) throws Exception {
        settle();
        View page = a.getWindow().getDecorView(), top = null;
        int w = page.getWidth(), h = page.getHeight(), width = w;
        Dialog d = dialog();
        if (d != null) {
            top = d.getWindow().getDecorView();
            if (d.getWindow().getAttributes().width > 0) width = d.getWindow().getAttributes().width;
            top.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.AT_MOST));
            top.layout(0, 0, top.getMeasuredWidth(), top.getMeasuredHeight());
        }
        check(top != null ? top : page, width, name);
        if (!pictures) return;
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        page.draw(c);
        if (top != null) {
            c.drawColor(0xB8040406);
            boolean low = (d.getWindow().getAttributes().gravity & Gravity.BOTTOM) == Gravity.BOTTOM;
            c.translate((w - width) / 2f, low ? h - top.getHeight() : (h - top.getHeight()) / 2f);
            top.draw(c);
        }
        out.mkdirs();
        try (FileOutputStream f = new FileOutputStream(new File(out, prefix + name + ".png"))) {
            b.compress(Bitmap.CompressFormat.PNG, 100, f);
        }
    }

    // ---------- The rules ----------

    private void check(View v, int width, String screen) {
        if (v.getVisibility() != View.VISIBLE) return;
        float dp = v.getResources().getDisplayMetrics().density;
        String what = prefix + screen + ": " + name(v);
        if (v instanceof TextView && ((TextView) v).length() > 0) {
            TextView t = (TextView) v;
            if (t.getTextSize() < 12 * dp - 0.5f) wrong.add(what + " has text of " + t.getTextSize() / dp + "sp");
            android.text.Layout l = t.getLayout();
            boolean cut = l != null && l.getEllipsisCount(l.getLineCount() - 1) > 0;
            if (l != null && l.getLineCount() == 1 && !(t instanceof EditText)) cut |= l.getLineWidth(0) > t.getWidth() - t.getPaddingLeft() - t.getPaddingRight() + 1;
            boolean high = l != null && l.getHeight() > t.getHeight() + 2 && !(t instanceof EditText);
            if ((cut || high) && !ofTheProject(t.getText().toString())) wrong.add(what + " is cut off");
        }
        if (v.hasOnClickListeners()) {
            float w = v.getWidth() / dp, h = v.getHeight() / dp;
            if (w < 39.5f || h < 39.5f) wrong.add(what + " is only " + Math.round(w) + "x" + Math.round(h) + "dp to touch");
            if (name(v).isEmpty()) wrong.add(prefix + screen + ": a " + v.getClass().getSimpleName() + " has no name");
        }
        int[] at = new int[2];
        v.getLocationInWindow(at);
        if (v.getWidth() > 0 && !scrollsSideways(v) && (at[0] < -1 || at[0] + v.getWidth() > width + 1)) {
            wrong.add(what + " is outside the screen: " + at[0] / dp + " to " + (at[0] + v.getWidth()) / dp + "dp");
        }
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) check(((ViewGroup) v).getChildAt(i), width, screen);
    }

    /** The names of projects and clips may be cut off; the app's own words may not. */
    private static boolean ofTheProject(String s) {
        for (Project p : new ProjectStore(RuntimeEnvironment.getApplication()).listAll()) if (p.toJsonString().contains(s)) return true;
        return false;
    }

    private static boolean scrollsSideways(View v) {
        for (ViewParent p = v.getParent(); p != null; p = p.getParent()) if (p instanceof HorizontalScrollView) return true;
        return false;
    }

    /** What a screen reader says. */
    private static String name(View v) {
        if (v.getContentDescription() != null) return v.getContentDescription().toString();
        if (v instanceof TextView) return (((TextView) v).length() > 0 ? ((TextView) v).getText() : ((TextView) v).getHint()) + "";
        StringBuilder all = new StringBuilder();
        if (v instanceof ViewGroup) {
            for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) {
                View child = ((ViewGroup) v).getChildAt(i);
                if (child.getVisibility() == View.VISIBLE) all.append(all.length() > 0 ? " " : "").append(name(child));
            }
        }
        return all.toString().trim();
    }

    final void nothingWrong() {
        assertTrue(wrong.size() + " problems:\n" + String.join("\n", wrong), wrong.isEmpty());
    }

    // ---------- Finding and tapping ----------

    static View find(View v, String text) {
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

    /** What is tapped to get to a text: itself, or what it is in. */
    private static View button(View v, String text, View around) {
        if (v.getVisibility() != View.VISIBLE) return null;
        View tappable = v.hasOnClickListeners() ? v : around;
        boolean match = text.contentEquals(String.valueOf(v.getContentDescription())) || (v instanceof TextView && text.contentEquals(((TextView) v).getText()));
        if (match && tappable != null) return tappable;
        if (v instanceof ViewGroup) {
            for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) {
                View f = button(((ViewGroup) v).getChildAt(i), text, tappable);
                if (f != null) return f;
            }
        }
        return null;
    }

    static <T> T find(View v, Class<T> type) {
        if (type.isInstance(v)) return type.cast(v);
        if (v instanceof ViewGroup) {
            for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) {
                T f = find(((ViewGroup) v).getChildAt(i), type);
                if (f != null) return f;
            }
        }
        return null;
    }

    final void tap(Activity a, int text) throws Exception {
        tap(a, a.getString(text));
    }

    final void tap(Activity a, String text) throws Exception {
        settle();
        Dialog d = dialog();
        View root = d != null ? d.getWindow().getDecorView() : a.getWindow().getDecorView();
        View v = button(root, text, null);
        assertTrue("No button on the screen: " + text, v != null);
        v.performClick();
        settle();
    }

    /** Taps a track of the timeline this many milliseconds into the project. */
    final void tapTrack(Activity a, int track, int ms) throws Exception {
        View t = find(a.getWindow().getDecorView(), TimelineView.class);
        float d = t.getResources().getDisplayMetrics().density, x = (76 + ms * 0.064f) * d, y = new float[]{59, 109, 146, 183}[track] * d;
        long now = SystemClock.uptimeMillis();
        t.dispatchTouchEvent(MotionEvent.obtain(now, now, MotionEvent.ACTION_DOWN, x, y, 0));
        t.dispatchTouchEvent(MotionEvent.obtain(now, now + 30, MotionEvent.ACTION_UP, x, y, 0));
        settle();
    }

    /** Scrolls the page so that something is at its top. */
    final void scrollTo(Activity a, int text) throws Exception {
        settle();
        View v = find(a.getWindow().getDecorView(), a.getString(text));
        assertTrue("Not on screen: " + a.getString(text), v != null);
        View page = v;
        while (!(page instanceof ScrollView)) {
            if (!(page.getParent() instanceof View)) return; // it does not scroll on a wide screen
            page = (View) page.getParent();
        }
        int[] at = new int[2], top = new int[2];
        v.getLocationInWindow(at);
        page.getLocationInWindow(top);
        page.scrollBy(0, at[1] - top[1] - Math.round(90 * a.getResources().getDisplayMetrics().density));
        settle();
    }

    final MainActivity home() {
        return Robolectric.buildActivity(MainActivity.class).setup().get();
    }

    final EditorActivity demo(MainActivity home) throws Exception {
        String name = home.getString(R.string.demoReel), lang = home.getString(R.string.code);
        if (find(home.getWindow().getDecorView(), name) != null) tap(home, name);
        else tap(home, lang.equals("HE") ? "\u05E1\u05E8\u05D8\u05D5\u05DF \u05D4\u05D3\u05D2\u05DE\u05D4" : lang.equals("FR") ? "D\u00E9mo" : lang.equals("EN") ? "Demo reel" : "Demo"); // all were deleted
        Intent i = Shadows.shadowOf(home).getNextStartedActivity();
        assertTrue(i != null);
        return Robolectric.buildActivity(EditorActivity.class, i).setup().get();
    }

    /** From the projects to the editor, and through all its panels and dialogs. */
    final void tour() throws Exception {
        MainActivity home = home();
        shot(home, "home");
        EditorActivity ed = demo(home);
        // The pictures in the timeline load when they are first drawn.
        for (int i = 0; pictures && i < 4; i++) shot(ed, "editor");

        boolean wide = ed.getResources().getConfiguration().screenWidthDp >= 1024;
        int[] parts = wide ? new int[]{R.string.shelfAudio, R.string.shelfText, R.string.shelfStickers, R.string.shelfFilters, R.string.shelfBrand, R.string.shelfMedia}
                : new int[]{R.string.dockAudio, R.string.dockText, R.string.shelfStickers, R.string.shelfFilters, R.string.dockBrand, R.string.dockMedia};
        String[] names = {"audioshelf", "textshelf", "shapes", "filters", "brand", "media"};
        for (int i = 0; i < parts.length; i++) {
            tap(ed, parts[i]);
            shot(ed, names[i]);
        }
        tap(ed, R.string.magicEdit);
        shot(ed, "magic");
        close();
        tap(ed, ed.getString(R.string.ratioBtn) + ": 9:16");
        shot(ed, "ratio");
        close();
        tap(ed, R.string.settingsBtn);
        shot(ed, "settings");
        close();
        tap(ed, R.string.export);
        shot(ed, "export");
        close();

        tapTrack(ed, TimelineView.VIDEO, 5000);
        int[] tabs = {R.string.tabFilter, R.string.tabAdjust, R.string.tabTrim, R.string.tabTransform, R.string.tabTransition, R.string.tabSpeed, R.string.tabEffects};
        String[] tabNames = {"filter", "adjust", "trim", "transform", "transition", "speed", "effects"};
        for (int i = 0; i < tabs.length; i++) {
            scrollTo(ed, tabs[i]);
            tap(ed, tabs[i]);
            shot(ed, tabNames[i]);
        }
        tapTrack(ed, TimelineView.TEXT, 1000);
        shot(ed, "textins");
        tapTrack(ed, TimelineView.SHAPE, 1000);
        shot(ed, "shapeins");
        tapTrack(ed, TimelineView.AUDIO, 1000);
        shot(ed, "audioins");
        ProjectStore store = new ProjectStore(RuntimeEnvironment.getApplication());
        for (Project p : store.listAll()) store.delete(p.id);
        shot(home(), "home-empty");
    }
}
