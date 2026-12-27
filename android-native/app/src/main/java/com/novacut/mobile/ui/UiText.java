package com.novacut.mobile.ui;

import android.content.Context;

import java.util.HashMap;
import java.util.Map;

/**
 * Translations for short interface texts that the editor writes in English.
 * tr() returns the text in the app language, or the original when it is not listed.
 */
final class UiText {
    /** English to {Hebrew, Spanish, French, German}. */
    private static final Map<String, String[]> WORDS = new HashMap<>();

    static {
        WORDS.put("Cancel", new String[]{"ביטול", "Cancelar", "Annuler", "Abbrechen"});
        WORDS.put("Open", new String[]{"פתיחה", "Abrir", "Ouvrir", "Öffnen"});
        WORDS.put("Add audio first", new String[]{"קודם מוסיפים שמע", "Añade audio primero", "Ajoutez d'abord un son", "Zuerst Audio hinzufügen"});
        WORDS.put("Add clips first", new String[]{"קודם מוסיפים קליפים", "Añade clips primero", "Ajoutez d'abord des clips", "Zuerst Clips hinzufügen"});
        WORDS.put("Add some clips first", new String[]{"קודם מוסיפים קליפים", "Añade clips primero", "Ajoutez d'abord des clips", "Zuerst Clips hinzufügen"});
        WORDS.put("Export already running", new String[]{"ייצוא כבר מתבצע", "Ya se está exportando", "Export déjà en cours", "Export läuft bereits"});
        WORDS.put("No gallery app found", new String[]{"לא נמצאה אפליקציית גלריה", "No hay galería", "Aucune galerie", "Keine Galerie-App"});
        WORDS.put("No video player found", new String[]{"לא נמצא נגן וידאו", "No hay reproductor", "Aucun lecteur vidéo", "Kein Videoplayer"});
        WORDS.put("Recording too short", new String[]{"ההקלטה קצרה מדי", "Grabación muy corta", "Enregistrement trop court", "Aufnahme zu kurz"});
        WORDS.put("Storage permission needed to save the video", new String[]{"נדרשת הרשאת אחסון לשמירת הסרטון", "Se necesita permiso de almacenamiento", "Autorisation de stockage requise", "Speicherberechtigung nötig"});
        WORDS.put("TTS failed", new String[]{"ההקראה נכשלה", "Falló la voz", "Échec de la synthèse", "Sprachausgabe fehlgeschlagen"});
        WORDS.put("TTS produced no audio", new String[]{"ההקראה נכשלה", "Falló la voz", "Échec de la synthèse", "Sprachausgabe fehlgeschlagen"});
        WORDS.put("Video already covers the audio", new String[]{"הסרטון כבר מכסה את השמע", "El video ya cubre el audio", "La vidéo couvre déjà le son", "Video deckt Audio bereits ab"});
        WORDS.put("muted", new String[]{"מושתק", "silenciado", "muet", "stumm"});
    }

    private UiText() {
    }

    static String tr(Context ctx, String s) {
        if (s == null) return null;
        int lang = index(LocaleHelper.getLang(ctx));
        if (lang < 0) return s;
        String[] w = WORDS.get(s);
        if (w != null) return w[lang];
        return s;
    }

    private static int index(String lang) {
        switch (lang) {
            case "he":
                return 0;
            case "es":
                return 1;
            case "fr":
                return 2;
            case "de":
                return 3;
            default:
                return -1;
        }
    }
}
