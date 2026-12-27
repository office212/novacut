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
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.SeekBar;

import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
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
        tap(home, R.string.demoReel);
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
        s.onKeyDown(KeyEvent.KEYCODE_DPAD_RIGHT, new KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT));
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
        assertEquals(3600, saved().clips.get(0).durationMs + saved().clips.get(1).durationMs);
        tap(ed, R.string.duplicate);
        assertEquals(5, saved().clips.size());
        tap(ed, R.string.delete);
        assertEquals(4, saved().clips.size());
        tap(ed, R.string.undoBtn);
        tap(ed, R.string.undoBtn);
        tap(ed, R.string.undoBtn);
        assertEquals(3, saved().clips.size());
        assertEquals(3600, saved().clips.get(0).durationMs);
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
        assertEquals(0.04f, saved().clips.get(0).brightness, 0.0001f);
        nudge(ed.getString(R.string.brightness));
        assertNotEquals(0.04f, saved().clips.get(0).brightness, 0.0001f);
        tap(ed, ed.getString(R.string.resetValue) + ": " + ed.getString(R.string.brightness));
        assertEquals(0, saved().clips.get(0).brightness, 0.0001f);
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
        tap(ed, R.string.musicCat_hiphop);
        assertNull("other kinds are hidden", find(ed.getWindow().getDecorView(), "Lo-fi Study"));
        tap(ed, ed.getString(R.string.addToTimeline) + " Trap Night");
        assertEquals(3, saved().audioTracks.size());
        AudioClip music = saved().audioTracks.get(2);
        assertEquals("builtin:music:trap", music.src);
        assertEquals("as long as the video", saved().videoDurationMs(), music.durationMs);
        tap(ed, R.string.libEffects);
        tap(ed, ed.getString(R.string.addToTimeline) + " " + ed.getString(R.string.sfx_pop));
        assertEquals("builtin:sfx:pop", saved().audioTracks.get(3).src);

        // Its panel is open: the switches and buttons there are the web's.
        tap(ed, R.string.duck);
        assertTrue(saved().audioTracks.get(3).duck);
        tap(ed, R.string.split);
        assertEquals("too short to be cut", 4, saved().audioTracks.size());
        tapTrack(ed, TimelineView.AUDIO, 6000);
        int markers = saved().markers.size();
        tap(ed, R.string.markBeats);
        for (int i = 0; i < 200 && saved().markers.size() == markers; i++) {
            Thread.sleep(50);
            Shadows.shadowOf(Looper.getMainLooper()).idleFor(50, TimeUnit.MILLISECONDS);
        }
        assertTrue(saved().markers.size() + " markers", saved().markers.size() > markers + 5);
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
    public void aClipMovesFromOneKeyframeToTheNext() throws Exception {
        goTo(1000);
        tap(ed, R.string.tabTransform);
        tap(ed, R.string.addKeyframe);
        assertEquals(1, saved().clips.get(0).keyframes.size());
        goTo(3000);
        nudge(ed.getString(R.string.zoomScale));
        Clip c = saved().clips.get(0);
        assertEquals("a change at another moment makes a keyframe there", 2, c.keyframes.size());
        assertEquals(1, c.pose(1000).scale, 0.001);
        assertEquals(1.05, c.pose(3000).scale, 0.001);
        assertEquals("half-way it is half as large", 1.025, c.pose(2000).scale, 0.002);
        tap(ed, R.string.smoothMotion);
        assertEquals("smooth", saved().clips.get(0).keyEase);
        goTo(2000);
        tap(ed, R.string.split);
        assertEquals("the cut doesn't move the picture", saved().clips.get(0).pose(2000).scale, saved().clips.get(1).pose(0).scale, 0.001);
        tap(ed, ed.getString(R.string.motion_panLeft));
        assertTrue(saved().clips.get(1).pose(0).posX > saved().clips.get(1).pose(1600).posX);
        tap(ed, ed.getString(R.string.motion_none));
        assertEquals(0, saved().clips.get(1).keyframes.size());
    }

    @Test
    public void allLooksTransitionsAndTextStylesCanBeChosen() throws Exception {
        tapTrack(ed, TimelineView.VIDEO, 5000);
        tap(ed, R.string.tabAdjust);
        for (int name : new int[]{R.string.hue, R.string.blurAmount, R.string.vignetteAmount, R.string.grainAmount}) nudge(ed.getString(name));
        Clip c = saved().clips.get(1);
        assertTrue(c.hue > 0 && c.blur > 0 && c.vignette > 0 && c.grain > 0);
        tap(ed, R.string.tabTransition);
        for (String id : new String[]{"slideUp", "push", "spin", "iris", "dip", "flash"}) {
            tap(ed, ed.getString(ed.getResources().getIdentifier("choice_" + id, "string", "com.novacut.mobile")));
            assertEquals(id, saved().clips.get(1).transitionIn);
        }
        tapTrack(ed, TimelineView.TEXT, 1000);
        tap(ed, R.string.fx_glow);
        nudge(ed.getString(R.string.outline));
        TextLayer t = saved().textLayers.get(0);
        assertEquals("glow", t.fx);
        assertEquals(0.5, t.stroke, 0.001);
    }

    @Test
    public void captionsAreTypedOneAfterAnother() throws Exception {
        goTo(2000);
        tap(ed, R.string.dockText);
        tap(ed, R.string.typeCaptions);
        for (String line : new String[]{"First", "Second"}) {
            find(dialog().getWindow().getDecorView(), EditText.class).setText(line);
            tap(ed, R.string.addToTimeline);
        }
        assertEquals(4, saved().textLayers.size());
        TextLayer first = saved().textLayers.get(2), second = saved().textLayers.get(3);
        assertEquals("First", first.text);
        assertEquals("Second", second.text);
        assertEquals(first.endMs(), second.startMs);
    }

    @Test
    public void magicEditCutsTheWholeProject() throws Exception {
        tap(ed, R.string.magicEdit);
        tap(ed, ed.getString(R.string.magic_energetic) + ", " + ed.getString(R.string.magicSub_energetic));
        for (int i = 0; i < 200 && saved().audioTracks.size() < 3; i++) {
            Thread.sleep(20);
            Shadows.shadowOf(Looper.getMainLooper()).idleFor(20, TimeUnit.MILLISECONDS);
        }
        Project p = saved();
        assertTrue(p.clips.size() + " clips", p.clips.size() >= 3);
        for (int i = 1; i < p.clips.size(); i++) assertEquals(p.clips.get(i - 1).endMs(), p.clips.get(i).startMs);
        assertTrue(p.audioTracks.stream().anyMatch(a -> a.magic && a.src.startsWith("builtin:music:")));
        tap(ed, R.string.magicEdit);
        assertNotNull(find(dialog().getWindow().getDecorView(), ed.getString(R.string.magicAgain).replace("{style}", ed.getString(R.string.magic_energetic))));
        close();
        tap(ed, R.string.undoBtn);
        assertEquals(3, saved().clips.size());
        assertEquals(2, saved().audioTracks.size());
    }

    @Test
    public void magicEditNeedsSomethingToCut() throws Exception {
        Project p = saved();
        p.clips.clear();
        ProjectStore store = new ProjectStore(RuntimeEnvironment.getApplication());
        store.save(p);
        ProjectStore.flush();
        controller = Robolectric.buildActivity(EditorActivity.class, new Intent().putExtra(MainActivity.EXTRA_PROJECT_ID, id)).setup();
        ed = controller.get();
        tap(ed, R.string.magicEdit);
        tap(ed, ed.getString(R.string.magic_energetic) + ", " + ed.getString(R.string.magicSub_energetic));
        assertNull(dialog());
        assertEquals(0, saved().clips.size());
    }

    @Test
    public void aKeyboardWorksAsOnTheWeb() throws Exception {
        int[] keys = {KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_M, KeyEvent.KEYCODE_S, KeyEvent.KEYCODE_D, KeyEvent.KEYCODE_FORWARD_DEL};
        for (int key : keys) assertTrue(ed.onKeyDown(key, new KeyEvent(KeyEvent.ACTION_DOWN, key)));
        settle();
        assertTrue(saved().markers.contains(1400L));
        assertEquals(4, saved().clips.size());
        KeyEvent undo = new KeyEvent(0, 0, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_Z, 0, KeyEvent.META_CTRL_ON);
        for (int i = 0; i < 4; i++) ed.onKeyDown(KeyEvent.KEYCODE_Z, undo);
        assertEquals(3, saved().clips.size());
        assertFalse(saved().markers.contains(1400L));
    }

    @Test
    public void aNewProjectBeginsWithABackground() throws Exception {
        MainActivity home = home();
        tap(home, R.string.newProject);
        id = Shadows.shadowOf(home).getNextStartedActivity().getStringExtra(MainActivity.EXTRA_PROJECT_ID);
        Project p = saved();
        assertTrue(p.clips.get(0).starter);
        p.dropStarter();
        assertEquals("the first own picture takes its place", 0, p.clips.size());
        p = saved();
        p.clips.get(0).filter = "warm";
        p.dropStarter();
        assertEquals("but not once it was edited", 1, p.clips.size());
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
        assertEquals("NOVACUT PRO v96", field.getText().toString());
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
        assertEquals(3, all());
        tap(home, home.getString(R.string.rename) + ": " + name);
        EditText field = find(dialog().getWindow().getDecorView(), EditText.class);
        assertEquals(name, field.getText().toString());
        field.setText("My trip");
        tap(home, R.string.saveBtn);
        assertEquals("My trip", saved().name);
        tap(home, home.getString(R.string.delete) + ": My trip");
        tap(home, R.string.delete);
        assertNull(dialog());
        assertEquals(2, all());

        EditText search = find(home.getWindow().getDecorView(), EditText.class);
        search.setText("nothing like this");
        assertNotNull(find(home.getWindow().getDecorView(), home.getString(R.string.noProjectsFound)));
        tap(home, R.string.clearSearch);
        assertNull(find(home.getWindow().getDecorView(), home.getString(R.string.noProjectsFound)));

        // A long press chooses, and then all that are chosen are deleted at once.
        String copy = name + " (" + home.getString(R.string.copySuffix) + ")";
        View card = find(home.getWindow().getDecorView(), copy);
        while (!card.isLongClickable()) card = (View) card.getParent();
        assertTrue(card.performLongClick());
        card = find(home.getWindow().getDecorView(), home.getString(R.string.demoVideo));
        while (!card.isLongClickable()) card = (View) card.getParent();
        card.performClick();
        assertNotNull(find(home.getWindow().getDecorView(), home.getString(R.string.chosenCount).replace("{n}", "2")));
        assertNull("nothing else can be done with a project now", find(home.getWindow().getDecorView(), home.getString(R.string.rename) + ": " + copy));
        home.onBackPressed();
        assertNotNull("back to the search", find(home.getWindow().getDecorView(), home.getString(R.string.importProject)));

        // The Select button begins with none chosen, and one more tap takes one out again.
        tap(home, R.string.selectBtn);
        String none = home.getString(R.string.chosenCount).replace("{n}", "0");
        assertNotNull(find(home.getWindow().getDecorView(), none));
        tapCard(home, copy);
        tapCard(home, copy);
        assertNotNull(find(home.getWindow().getDecorView(), none));
        tapCard(home, copy);
        tapCard(home, home.getString(R.string.demoVideo));
        tap(home, R.string.delete);
        tap(home, R.string.delete);
        assertEquals(0, all());
        assertNotNull(find(home.getWindow().getDecorView(), "Demo reel"));
    }

    private static void tapCard(MainActivity home, String name) {
        View card = find(home.getWindow().getDecorView(), name);
        while (!card.isLongClickable()) card = (View) card.getParent();
        card.performClick();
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
