package com.novacut.mobile;

import org.junit.Test;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

/** Every screen in the other languages, on a small phone, a tablet and a computer. */
public class ScreenSizesTest extends ScreenTour {
    @Test
    public void otherLanguagesFit() throws Exception {
        pictures = false;
        for (String lang : new String[]{"es", "fr", "de"}) {
            settings(lang, true, lang + "-dark-");
            tour();
            for (com.novacut.mobile.models.Project p : new ProjectStore(RuntimeEnvironment.getApplication()).listAll()) {
                new ProjectStore(RuntimeEnvironment.getApplication()).delete(p.id);
            }
        }
        nothingWrong();
    }

    @Test
    @Config(sdk = 36, qualifiers = "w360dp-h640dp-xhdpi")
    public void smallPhone() throws Exception {
        settings("de", true, "small-");
        tour();
        nothingWrong();
    }

    @Test
    @Config(sdk = 36, qualifiers = "w320dp-h568dp-xhdpi")
    public void smallestPhone() throws Exception {
        pictures = false;
        settings("fr", true, "smallest-");
        tour();
        nothingWrong();
    }

    @Test
    @Config(sdk = 36, qualifiers = "w800dp-h1280dp-mdpi")
    public void tablet() throws Exception {
        settings("en", true, "tablet-");
        tour();
        nothingWrong();
    }

    @Test
    @Config(sdk = 36, qualifiers = "w1280dp-h800dp-land-mdpi")
    public void wideScreen() throws Exception {
        settings("en", true, "wide-");
        tour();
        nothingWrong();
    }

    @Test
    @Config(sdk = 36, qualifiers = "w1024dp-h700dp-land-mdpi")
    public void narrowComputerInGerman() throws Exception {
        pictures = false;
        settings("de", false, "wide-de-");
        tour();
        nothingWrong();
    }

    @Test
    @Config(sdk = 36, qualifiers = "w800dp-h360dp-land-xhdpi")
    public void phoneOnItsSide() throws Exception {
        pictures = false;
        settings("he", true, "side-");
        tour();
        nothingWrong();
    }
}
