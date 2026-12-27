package com.novacut.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.Intent;
import android.content.res.Configuration;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.SeekBar;

import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.TextLayer;
import com.novacut.mobile.ui.EditorActivity;
import com.novacut.mobile.ui.MainActivity;
import com.novacut.mobile.ui.TimelineView;

import org.junit.Before;
import org.junit.Test;
import org.robolectric.Robolectric;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.android.controller.ActivityController;

import java.util.concurrent.TimeUnit;

/** Uses the app with its buttons, and looks at what is saved. */
public class EditorTest extends ScreenTour {
    private ActivityController<EditorActivity> controller;
    private EditorActivity ed;
    private String id;

    @Before
    public void openTheDemo() throws Exception {
        pictures = false;
        settings("en", true, "");
        MainActivity home = home();
        tap(home, "Demo reel");
        Intent i = Shadows.shadowOf(home).getNextStartedActivity();
        id = i.getStringExtra(MainActivity.EXTRA_PROJECT_ID);
        controller = Robolectric.buildActivity(EditorActivity.class, i).setup();
        ed = controller.get();
    }

    private Project saved() {
        ProjectStore.flush();
        return new ProjectStore(RuntimeEnvironment.getApplication()).load(id);
    }

    /** Taps the ruler of the timeline. */
    private void goTo(int ms) throws Exception {
        View t = find(ed.getWindow().getDecorView(), TimelineView.class);
        float d = t.getResources().getDisplayMetrics().density;
        long now = android.os.SystemClock.uptimeMillis();
        for (int action : new int[]{android.view.MotionEvent.ACTION_DOWN, android.view.MotionEvent.ACTION_UP}) {
            t.dispatchTouchEvent(android.view.MotionEvent.obtain(now, now + 30, action, (76 + ms * 0.064f) * d, 12 * d, 0));
        }
        settle();
    }

    /** Moves a slider with the keyboard, one step. */
    private void nudge(String name) {
        View s = slider(ed.getWindow().getDecorView(), name);
        assertNotNull("no slider " + name, s);
        s.onKeyDown(android.view.KeyEvent.KEYCODE_DPAD_RIGHT, new android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.KEYCODE_DPAD_RIGHT));
    }

    private static View slider(View v, String name) {
        if (v instanceof SeekBar && name.contentEquals(String.valueOf(v.getContentDescription()))) return v;
        for (int i = 0; v instanceof ViewGroup && i < ((ViewGroup) v).getChildCount(); i++) {
            View s = slider(((ViewGroup) v).getChildAt(i), name);
            if (s != null) return s;
        }
        return null;
    }

    @Test
    public void cutCopyDeleteAndUndo() throws Exception {
        goTo(1500);
        tap(ed, R.string.split);
        assertEquals(4, saved().clips.size());
        assertEquals(1500, saved().clips.get(0).durationMs, 20);
        assertEquals(3500, saved().clips.get(0).durationMs + saved().clips.get(1).durationMs);
        tap(ed, R.string.duplicate);
        assertEquals(5, saved().clips.size());
        tap(ed, R.string.delete);
        assertEquals(4, saved().clips.size());
        tap(ed, R.string.undoBtn);
        tap(ed, R.string.undoBtn);
        tap(ed, R.string.undoBtn);
        assertEquals(3, saved().clips.size());
        assertEquals(3500, saved().clips.get(0).durationMs);
        tap(ed, R.string.redoBtn);
        assertEquals(4, saved().clips.size());
    }

    @Test
    public void aFilterASliderAndAReset() throws Exception {
        assertEquals("vivid", saved().clips.get(0).filter);
        tap(ed, R.string.tabFilter);
        tap(ed, "Warm");
        assertEquals("warm", saved().clips.get(0).filter);
        tap(ed, R.string.tabAdjust);
        float before = saved().clips.get(0).brightness;
        nudge(ed.getString(R.string.brightness));
        assertNotEquals(before, saved().clips.get(0).brightness, 0.0001f);
        tap(ed, ed.getString(R.string.resetValue) + ": " + ed.getString(R.string.brightness));
        assertEquals(before, saved().clips.get(0).brightness, 0.0001f);
        tap(ed, R.string.tabSpeed);
        long whole = saved().videoDurationMs();
        tap(ed, "2x");
        assertEquals(2, saved().clips.get(0).speed, 0.001);
        assertTrue(saved().videoDurationMs() <= whole);
        tap(ed, R.string.tabEffects);
        tap(ed, R.string.reverse);
        assertTrue(saved().clips.get(0).reversed);
    }

    @Test
    public void textsShapesAndStickers() throws Exception {
        goTo(5000);
        tap(ed, R.string.dockText);
        tap(ed, R.string.addHeadline);
        assertEquals(3, saved().textLayers.size());
        TextLayer t = saved().textLayers.get(2);
        assertEquals(5000, t.startMs, 20);
        // It is chosen now: its panel is open and what is typed there is in the video.
        EditText field = find(ed.getWindow().getDecorView(), EditText.class);
        assertNotNull(field);
        field.setText("Summer sale");
        assertEquals("Summer sale", saved().textLayers.get(2).text);
        tap(ed, "#FF6B35");
        assertEquals(0xFFFF6B35, saved().textLayers.get(2).color);

        tap(ed, R.string.shelfStickers);
        tap(ed, "\uD83D\uDD25");
        assertEquals(4, saved().textLayers.size());
        tap(ed, "Arrow");
        assertEquals(2, saved().shapes.size());
        assertEquals("arrow", saved().shapes.get(1).shape);
    }

    @Test
    public void musicGoesOnTheTimeline() throws Exception {
        tap(ed, R.string.dockAudio);
        View row = find(ed.getWindow().getDecorView(), "Calm");
        while (!(row instanceof ViewGroup) || !row.hasOnClickListeners() && button((ViewGroup) row, ed.getString(R.string.addToTimeline)) == null) row = (View) row.getParent();
        View add = row.hasOnClickListeners() ? row : button((ViewGroup) row, ed.getString(R.string.addToTimeline));
        add.performClick();
        for (int i = 0; i < 200 && saved().audioTracks.isEmpty(); i++) {
            Thread.sleep(50);
            Shadows.shadowOf(Looper.getMainLooper()).idleFor(50, TimeUnit.MILLISECONDS);
        }
        assertEquals(1, saved().audioTracks.size());
        assertTrue(new java.io.File(saved().audioTracks.get(0).src).length() > 1000);
        assertNull("the dialog with the progress is closed", dialog());
    }

    private static View button(ViewGroup in, String startOfName) {
        for (int i = 0; i < in.getChildCount(); i++) {
            View v = in.getChildAt(i);
            if (v.hasOnClickListeners() && String.valueOf(v.getContentDescription()).startsWith(startOfName)) return v;
            View f = v instanceof ViewGroup ? button((ViewGroup) v, startOfName) : null;
            if (f != null) return f;
        }
        return null;
    }

    @Test
    public void theFormatIsPickedFromAList() throws Exception {
        tap(ed, ed.getString(R.string.ratioBtn) + ": 9:16");
        tap(ed, "1:1");
        assertNull(dialog());
        assertEquals(1080, saved().outW);
        assertEquals(1080, saved().outH);
        tap(ed, R.string.undoBtn);
        assertEquals(1920, saved().outH);
    }

    @Test
    public void turningTheScreenKeepsTheWork() throws Exception {
        tapTrack(ed, TimelineView.TEXT, 1000);
        assertNotNull(find(ed.getWindow().getDecorView(), EditText.class));
        RuntimeEnvironment.setQualifiers("w1280dp-h800dp-land-mdpi");
        ed.onConfigurationChanged(new Configuration(ed.getResources().getConfiguration()));
        settle();
        EditText field = find(ed.getWindow().getDecorView(), EditText.class);
        assertNotNull("the same text is still chosen", field);
        assertEquals("NOVACUT PRO", field.getText().toString());
        assertEquals(3, saved().clips.size());
    }

    @Test
    public void anotherLanguageAndThemeInTheEditor() throws Exception {
        tap(ed, R.string.settingsBtn);
        tap(ed, R.string.light);
        // The activity is made anew, and the settings are open again.
        controller.recreate();
        ed = controller.get();
        settle();
        assertNotNull(dialog());
        tap(ed, R.string.closeBtn);
        assertNull(dialog());
        assertEquals(3, saved().clips.size());
    }

    @Test
    public void hidingATrackChangesOnlyThePicture() throws Exception {
        TimelineView t = find(ed.getWindow().getDecorView(), TimelineView.class);
        float d = t.getResources().getDisplayMetrics().density;
        long now = android.os.SystemClock.uptimeMillis();
        t.dispatchTouchEvent(android.view.MotionEvent.obtain(now, now, android.view.MotionEvent.ACTION_DOWN, 30 * d, 109 * d, 0));
        t.dispatchTouchEvent(android.view.MotionEvent.obtain(now, now + 30, android.view.MotionEvent.ACTION_UP, 30 * d, 109 * d, 0));
        settle();
        assertTrue(t.isHidden(TimelineView.TEXT));
        goTo(1000);
        tap(ed, R.string.split);
        assertEquals("the texts are still in the project", 2, saved().textLayers.size());
    }

    @Test
    public void projectsAreRenamedCopiedAndDeleted() throws Exception {
        controller.pause().stop();
        MainActivity home = home();
        String name = saved().name;
        tap(home, home.getString(R.string.duplicate) + ": " + name);
        assertEquals(2, all());
        tap(home, home.getString(R.string.rename) + ": " + name);
        EditText field = find(dialog().getWindow().getDecorView(), EditText.class);
        assertEquals(name, field.getText().toString());
        field.setText("My trip");
        tap(home, R.string.saveBtn);
        assertEquals("My trip", saved().name);
        tap(home, home.getString(R.string.delete) + ": My trip");
        tap(home, R.string.delete);
        assertNull(dialog());
        assertEquals(1, all());

        EditText search = find(home.getWindow().getDecorView(), EditText.class);
        search.setText("nothing like this");
        assertNotNull(find(home.getWindow().getDecorView(), home.getString(R.string.noProjectsFound)));
        tap(home, R.string.clearSearch);
        assertNull(find(home.getWindow().getDecorView(), home.getString(R.string.noProjectsFound)));

        // A long press chooses, and then all that are chosen are deleted at once.
        View card = find(home.getWindow().getDecorView(), name + " (" + home.getString(R.string.copySuffix) + ")");
        while (!card.isLongClickable()) card = (View) card.getParent();
        assertTrue(card.performLongClick());
        assertNotNull(find(home.getWindow().getDecorView(), "1 selected"));
        tap(home, R.string.delete);
        tap(home, R.string.delete);
        assertEquals(0, all());
        assertNotNull(find(home.getWindow().getDecorView(), "Demo reel"));
    }

    private static int all() {
        ProjectStore.flush();
        return new ProjectStore(RuntimeEnvironment.getApplication()).listAll().size();
    }

    @Test
    public void anExportThatFailsSaysSo() throws Exception {
        tap(ed, R.string.export);
        tap(ed, "Export video");
        for (int i = 0; i < 100 && (dialog() == null || find(dialog().getWindow().getDecorView(), ed.getString(R.string.exportFailed)) == null); i++) {
            Thread.sleep(50);
            Shadows.shadowOf(Looper.getMainLooper()).idleFor(50, TimeUnit.MILLISECONDS);
        }
        assertNotNull("there is no encoder in this test", dialog());
        assertNotNull(find(dialog().getWindow().getDecorView(), ed.getString(R.string.exportFailed)));
        assertFalse(ed.isFinishing());
    }
}
