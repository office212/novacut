package com.novacut.mobile.backup;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import com.novacut.mobile.StudioData;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.TextLayer;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;

import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;

/** A project can be started in the web editor and finished in the app, and the other way round. */
@RunWith(RobolectricTestRunner.class)
public class WebProjectTest {
    @Test
    public void aProjectOfTheWebEditorComesThroughUnchanged() throws Exception {
        JSONArray demos = new JSONArray(StudioData.DEMOS);
        for (int i = 0; i < demos.length(); i++) {
            JSONObject web = demos.getJSONObject(i);
            Project p = WebProject.read(new JSONObject(web.toString()), new HashMap<>());
            JSONObject back = WebProject.write(Project.fromJsonString(p.toJsonString()), new HashMap<>(), f -> 0);
            for (String list : new String[]{"clips", "textLayers", "audioTracks", "shapes"}) {
                assertEquals(web.getJSONArray(list).length(), back.getJSONArray(list).length());
                for (int k = 0; k < web.getJSONArray(list).length(); k++) {
                    JSONObject was = web.getJSONArray(list).getJSONObject(k), is = back.getJSONArray(list).getJSONObject(k);
                    for (Iterator<String> keys = was.keys(); keys.hasNext(); ) {
                        String key = keys.next();
                        if ("srcOffsetMs".equals(key)) continue; // the web has it as srcStartMs
                        Object a = was.get(key), b = is.opt(key);
                        if (a instanceof Number) assertEquals(list + "." + key, ((Number) a).doubleValue(), ((Number) b).doubleValue(), 0.0001);
                        else assertEquals(list + "." + key, a, b);
                    }
                }
            }
        }
    }

    @Test
    public void everythingAnEditCanChangeIsWrittenDown() throws Exception {
        Project p = new Project();
        Clip c = new Clip();
        c.type = "video";
        c.src = "/files/a.mp4";
        c.hue = 40;
        c.blur = 2.5f;
        c.vignette = 0.4f;
        c.grain = 0.2f;
        c.fit = "blur";
        c.magic = true;
        c.keyEase = "smooth";
        c.addKeyframe(500).scale = 1.5f;
        p.clips.add(c);
        TextLayer t = new TextLayer();
        t.fx = "glow";
        t.stroke = 2;
        t.color = 0x80FF0000;
        p.textLayers.add(t);
        AudioClip voice = new AudioClip();
        voice.type = "voice";
        voice.src = "/files/v.wav";
        voice.durationMs = 1200;
        voice.srcOffsetMs = 300;
        voice.duck = true;
        p.audioTracks.add(voice);

        HashMap<String, String> keys = new HashMap<>();
        keys.put(c.src, "id_a");
        keys.put(voice.src, "id_v");
        JSONObject web = WebProject.write(p, keys, f -> 9000);
        assertEquals("id_a", web.getJSONArray("clips").getJSONObject(0).getString("mediaKey"));
        assertEquals(9000, web.getJSONArray("clips").getJSONObject(0).getLong("sourceDurationMs"));
        assertEquals("#FF000080", web.getJSONArray("textLayers").getJSONObject(0).getString("color"));
        assertEquals("file", web.getJSONArray("audioTracks").getJSONObject(0).getString("type"));
        assertEquals(300, web.getJSONArray("audioTracks").getJSONObject(0).getLong("srcStartMs"));

        Project q = WebProject.read(web, Collections.singletonMap("id_a", "/new/a.mp4"));
        Clip d = q.clips.get(0);
        assertEquals("/new/a.mp4", d.src);
        assertEquals(40, d.hue, 0.001);
        assertEquals(2.5, d.blur, 0.001);
        assertEquals(0.4, d.vignette, 0.001);
        assertEquals(0.2, d.grain, 0.001);
        assertEquals("blur", d.fit);
        assertEquals("smooth", d.keyEase);
        assertTrue(d.magic);
        assertEquals(1.5, d.pose(500).scale, 0.001);
        assertEquals("glow", q.textLayers.get(0).fx);
        assertEquals(0x80FF0000, q.textLayers.get(0).color);
        assertEquals("voice", q.audioTracks.get(0).type);
        assertEquals(300, q.audioTracks.get(0).srcOffsetMs);
        assertTrue(q.audioTracks.get(0).duck);
    }

    @Test
    public void aBackupCannotNameAFileThatItDoesNotBring() throws Exception {
        JSONObject web = new JSONObject("{clips: [{type: 'video', mediaKey: '/data/user/0/app/files/private.txt'}, {type: 'image', imgKey: 'k'}],"
                + "audioTracks: [{type: 'file', mediaKey: '../secret.wav'}, {type: 'file', mediaKey: 'k', effect: true}]}");
        Project p = WebProject.read(web, Collections.singletonMap("k", "/files/restored/0.jpg"));
        assertEquals("missing", p.clips.get(0).src);
        assertEquals("/files/restored/0.jpg", p.clips.get(1).src);
        assertEquals("missing", p.audioTracks.get(0).src);
        assertEquals("an effect is not taken for music", "sfx", p.audioTracks.get(1).type);
        assertTrue(WebProject.write(p, new HashMap<>(), f -> 0).getJSONArray("audioTracks").getJSONObject(1).getBoolean("effect"));
    }
}
