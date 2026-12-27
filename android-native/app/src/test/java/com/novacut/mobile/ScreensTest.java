package com.novacut.mobile;

import static org.junit.Assert.assertEquals;

import android.app.Activity;
import android.view.View;
import android.widget.ScrollView;

import com.novacut.mobile.ui.EditorActivity;
import com.novacut.mobile.ui.MainActivity;

import org.junit.Test;

/** Every screen on a phone, dark and light, in English and Hebrew. */
public class ScreensTest extends ScreenTour {
    @Test
    public void englishDark() throws Exception {
        settings("en", true, "en-dark-");
        tour();
        nothingWrong();
    }

    @Test
    public void englishLight() throws Exception {
        settings("en", false, "en-light-");
        tour();
        nothingWrong();
    }

    @Test
    public void hebrewDark() throws Exception {
        settings("he", true, "he-dark-");
        tour();
        nothingWrong();
    }

    /** How far a view is from the screen's right edge, or from its left edge, in dp. */
    private static float gap(Activity a, String text, boolean fromRight) {
        View v = find(a.getWindow().getDecorView(), text);
        while (!v.hasOnClickListeners() && !(v.getParent().getParent() instanceof ScrollView) && v.getParent() instanceof View && ((View) v.getParent()).hasOnClickListeners()) {
            v = (View) v.getParent();
        }
        int[] at = new int[2];
        v.getLocationInWindow(at);
        int px = fromRight ? a.getWindow().getDecorView().getWidth() - at[0] - v.getWidth() : at[0];
        return px / a.getResources().getDisplayMetrics().density;
    }

    @Test
    public void hebrewStartsOnTheRight() throws Exception {
        settings("he", true, "");
        MainActivity home = home();
        settle();
        assertEquals("the page", 16, gap(home, home.getString(R.string.heroTitle), true), 1);
        assertEquals("settings", 8, gap(home, home.getString(R.string.settingsBtn), false), 1);
        EditorActivity ed = demo(home);
        settle();
        assertEquals("export button", 8, gap(ed, ed.getString(R.string.export), false), 1);
    }
}
