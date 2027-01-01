package com.novacut.mobile.text;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.TextLayer;

import org.junit.Test;

import java.util.List;

public class CaptionsTest {
    @Test
    public void subtitleFilesOfBothKindsAreRead() {
        String srt = "\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\nHello <i>there</i>\r\nsecond line\r\n\r\n2\r\n00:01:00,000 --> 00:01:02,250\r\n\u05E9\u05DC\u05D5\u05DD\r\n";
        List<TextLayer> read = Captions.parse(srt);
        assertEquals(2, read.size());
        assertEquals("Hello there\nsecond line", read.get(0).text);
        assertEquals(1500, read.get(0).startMs);
        assertEquals(1500, read.get(0).durationMs);
        assertEquals(60_000, read.get(1).startMs);
        assertEquals("\u05E9\u05DC\u05D5\u05DD", read.get(1).text);

        read = Captions.parse("WEBVTT\n\nNOTE made by hand\n\nintro\n00:02.000 --> 00:04.500 align:start\nFrom a VTT file\n");
        assertEquals(1, read.size());
        assertEquals(2000, read.get(0).startMs);
        assertEquals(2500, read.get(0).durationMs);
        assertEquals("From a VTT file", read.get(0).text);
        assertEquals(0, Captions.parse("just some text\n\nand more").size());
    }

    @Test
    public void aLongTalkIsReadWhole() {
        StringBuilder srt = new StringBuilder();
        for (int i = 0; i < 6000; i++) srt.append(i + 1).append("\n00:00:01,000 --> 00:00:02,000\nline ").append(i).append("\n\n");
        List<TextLayer> read = Captions.parse(srt.toString());
        assertEquals(6000, read.size());
        assertEquals("line 5999", read.get(5999).text);
    }

    @Test
    public void whatIsWrittenCanBeReadAgain() {
        Project p = new Project();
        assertNull(Captions.srt(p));
        p.textLayers.add(Captions.layer(3_725_040, 2500, "Later"));
        p.textLayers.add(Captions.layer(500, 1000, "First\nof two lines"));
        String srt = Captions.srt(p);
        assertEquals("1\n00:00:00,500 --> 00:00:01,500\nFirst\nof two lines", srt.substring(0, srt.indexOf("\n\n")).replace("\r", ""));
        List<TextLayer> read = Captions.parse(srt);
        assertEquals(2, read.size());
        assertEquals(3_725_040, read.get(1).startMs);
        assertEquals("Later", read.get(1).text);
    }
}
