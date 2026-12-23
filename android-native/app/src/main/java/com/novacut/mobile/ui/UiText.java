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
    /** The same, for messages that end with a detail ("Save failed: ..."). */
    private static final Map<String, String[]> PREFIXES = new HashMap<>();

    static {
        WORDS.put("None", new String[]{"ללא", "Ninguno", "Aucun", "Ohne"});
        WORDS.put("Natural", new String[]{"טבעי", "Natural", "Naturel", "Natürlich"});
        WORDS.put("Cinematic", new String[]{"קולנועי", "Cinemático", "Cinéma", "Filmisch"});
        WORDS.put("Vibrant", new String[]{"תוסס", "Vibrante", "Éclatant", "Lebhaft"});
        WORDS.put("Moody", new String[]{"אווירתי", "Melancólico", "Sombre", "Stimmungsvoll"});
        WORDS.put("B&W Film", new String[]{"שחור־לבן", "B/N", "Noir et blanc", "S/W-Film"});
        WORDS.put("B&W", new String[]{"שחור־לבן", "B/N", "N&B", "S/W"});
        WORDS.put("Sepia", new String[]{"ספיה", "Sepia", "Sépia", "Sepia"});
        WORDS.put("Warm", new String[]{"חם", "Cálido", "Chaud", "Warm"});
        WORDS.put("Cool", new String[]{"קר", "Frío", "Froid", "Kühl"});
        WORDS.put("Vivid", new String[]{"עז", "Vívido", "Vif", "Kräftig"});
        WORDS.put("Vignette", new String[]{"וינייט", "Viñeta", "Vignette", "Vignette"});
        WORDS.put("Fade", new String[]{"דעיכה", "Fundido", "Fondu", "Blende"});
        WORDS.put("Slide", new String[]{"החלקה", "Deslizar", "Glisser", "Schieben"});
        WORDS.put("Slide up", new String[]{"החלקה מעלה", "Subir", "Vers le haut", "Nach oben"});
        WORDS.put("Slide down", new String[]{"החלקה מטה", "Bajar", "Vers le bas", "Nach unten"});
        WORDS.put("Zoom", new String[]{"זום", "Zoom", "Zoom", "Zoom"});
        WORDS.put("Wipe", new String[]{"מחיקה", "Barrido", "Balayage", "Wischen"});
        WORDS.put("Glitch", new String[]{"גליץ׳", "Glitch", "Glitch", "Glitch"});
        WORDS.put("Typewriter", new String[]{"מכונת כתיבה", "Máquina", "Machine à écrire", "Schreibmaschine"});
        WORDS.put("Top", new String[]{"למעלה", "Arriba", "Haut", "Oben"});
        WORDS.put("Center", new String[]{"מרכז", "Centro", "Centre", "Mitte"});
        WORDS.put("Bottom", new String[]{"למטה", "Abajo", "Bas", "Unten"});
        WORDS.put("White", new String[]{"לבן", "Blanco", "Blanc", "Weiß"});
        WORDS.put("Yellow", new String[]{"צהוב", "Amarillo", "Jaune", "Gelb"});
        WORDS.put("Orange", new String[]{"כתום", "Naranja", "Orange", "Orange"});
        WORDS.put("Red", new String[]{"אדום", "Rojo", "Rouge", "Rot"});
        WORDS.put("Green", new String[]{"ירוק", "Verde", "Vert", "Grün"});
        WORDS.put("Blue", new String[]{"כחול", "Azul", "Bleu", "Blau"});
        WORDS.put("Black", new String[]{"שחור", "Negro", "Noir", "Schwarz"});
        WORDS.put("Duplicate", new String[]{"שכפל", "Duplicar", "Dupliquer", "Duplizieren"});
        WORDS.put("Freeze", new String[]{"הקפאה", "Congelar", "Figer", "Standbild"});
        WORDS.put("Green screen", new String[]{"מסך ירוק", "Pantalla verde", "Fond vert", "Greenscreen"});
        WORDS.put("PIP", new String[]{"תמונה בתמונה", "PIP", "Incrustation", "Bild in Bild"});
        WORDS.put("Reverse", new String[]{"הילוך אחורי", "Invertir", "Inverser", "Rückwärts"});
        WORDS.put("Split", new String[]{"פצל", "Dividir", "Couper", "Teilen"});
        WORDS.put("Brightness", new String[]{"בהירות", "Brillo", "Luminosité", "Helligkeit"});
        WORDS.put("Contrast", new String[]{"ניגודיות", "Contraste", "Contraste", "Kontrast"});
        WORDS.put("Saturation", new String[]{"רוויה", "Saturación", "Saturation", "Sättigung"});
        WORDS.put("Warmth", new String[]{"חמימות", "Calidez", "Chaleur", "Wärme"});
        WORDS.put("Opacity", new String[]{"אטימות", "Opacidad", "Opacité", "Deckkraft"});
        WORDS.put("Intro seconds", new String[]{"שניות פתיחה", "Segundos de intro", "Secondes d'intro", "Intro-Sekunden"});
        WORDS.put("Logo size %", new String[]{"גודל לוגו %", "Tamaño del logo %", "Taille du logo %", "Logogröße %"});
        WORDS.put("Length", new String[]{"אורך", "Duración", "Durée", "Länge"});
        WORDS.put("Size", new String[]{"גודל", "Tamaño", "Taille", "Größe"});
        WORDS.put("Styles", new String[]{"סגנונות", "Estilos", "Styles", "Stile"});
        WORDS.put("Adjust", new String[]{"כוונון", "Ajustes", "Réglages", "Anpassen"});
        WORDS.put("Animate in", new String[]{"אנימציית כניסה", "Entrada", "Animation d'entrée", "Einblenden"});
        WORDS.put("Animate out", new String[]{"אנימציית יציאה", "Salida", "Animation de sortie", "Ausblenden"});
        WORDS.put("Brand colors", new String[]{"צבעי המותג", "Colores de marca", "Couleurs de marque", "Markenfarben"});
        WORDS.put("Business details", new String[]{"פרטי העסק", "Datos del negocio", "Coordonnées", "Geschäftsdaten"});
        WORDS.put("Color", new String[]{"צבע", "Color", "Couleur", "Farbe"});
        WORDS.put("Duration", new String[]{"משך", "Duración", "Durée", "Dauer"});
        WORDS.put("Effects", new String[]{"אפקטים", "Efectos", "Effets", "Effekte"});
        WORDS.put("Fades", new String[]{"דעיכות", "Fundidos", "Fondus", "Blenden"});
        WORDS.put("Filter", new String[]{"פילטר", "Filtro", "Filtre", "Filter"});
        WORDS.put("Logo position", new String[]{"מיקום הלוגו", "Posición del logo", "Position du logo", "Logo-Position"});
        WORDS.put("Logo", new String[]{"לוגו", "Logo", "Logo", "Logo"});
        WORDS.put("Position", new String[]{"מיקום", "Posición", "Position", "Position"});
        WORDS.put("Show in video", new String[]{"הצגה בסרטון", "Mostrar en el video", "Afficher dans la vidéo", "Im Video zeigen"});
        WORDS.put("Speed", new String[]{"מהירות", "Velocidad", "Vitesse", "Tempo"});
        WORDS.put("Timing", new String[]{"תזמון", "Tiempo", "Minutage", "Timing"});
        WORDS.put("Transition in", new String[]{"מעבר כניסה", "Transición", "Transition", "Übergang"});
        WORDS.put("Trim", new String[]{"חיתוך", "Recortar", "Rogner", "Trimmen"});
        WORDS.put("Add shape", new String[]{"הוספת צורה", "Añadir forma", "Ajouter une forme", "Form hinzufügen"});
        WORDS.put("Add sticker", new String[]{"הוספת מדבקה", "Añadir sticker", "Ajouter un sticker", "Sticker hinzufügen"});
        WORDS.put("Share video", new String[]{"שיתוף הסרטון", "Compartir video", "Partager la vidéo", "Video teilen"});
        WORDS.put("Quick captions", new String[]{"כתוביות מהירות", "Subtítulos rápidos", "Sous-titres rapides", "Schnelle Untertitel"});
        WORDS.put("Composing...", new String[]{"מלחינים…", "Componiendo…", "Composition…", "Komponiere…"});
        WORDS.put("Generating speech...", new String[]{"מייצרים דיבור…", "Generando voz…", "Synthèse vocale…", "Sprache wird erzeugt…"});
        WORDS.put("Mixing...", new String[]{"ממקססים…", "Mezclando…", "Mixage…", "Mische…"});
        WORDS.put("Restoring backup...", new String[]{"משחזרים גיבוי…", "Restaurando…", "Restauration…", "Wiederherstellen…"});
        WORDS.put("Cancel", new String[]{"ביטול", "Cancelar", "Annuler", "Abbrechen"});
        WORDS.put("Close", new String[]{"סגירה", "Cerrar", "Fermer", "Schließen"});
        WORDS.put("Delete", new String[]{"מחיקה", "Eliminar", "Supprimer", "Löschen"});
        WORDS.put("Done", new String[]{"סיום", "Listo", "Terminé", "Fertig"});
        WORDS.put("Edit", new String[]{"עריכה", "Editar", "Modifier", "Bearbeiten"});
        WORDS.put("Open", new String[]{"פתיחה", "Abrir", "Ouvrir", "Öffnen"});
        WORDS.put("Share", new String[]{"שיתוף", "Compartir", "Partager", "Teilen"});
        WORDS.put("Record", new String[]{"הקלטה", "Grabar", "Enregistrer", "Aufnehmen"});
        WORDS.put("Stop", new String[]{"עצירה", "Detener", "Arrêter", "Stopp"});
        WORDS.put("Start in video", new String[]{"נקודת התחלה בסרטון", "Inicio en el video", "Début dans la vidéo", "Start im Video"});
        WORDS.put("Primary", new String[]{"ראשי", "Principal", "Principale", "Primär"});
        WORDS.put("Before photo", new String[]{"תמונת לפני", "Foto antes", "Photo avant", "Vorher-Foto"});
        WORDS.put("After photo", new String[]{"תמונת אחרי", "Foto después", "Photo après", "Nachher-Foto"});
        WORDS.put("Audio", new String[]{"אודיו", "Audio", "Audio", "Audio"});
        WORDS.put("Text", new String[]{"טקסט", "Texto", "Texte", "Text"});
        WORDS.put("More", new String[]{"עוד", "Más", "Plus", "Mehr"});
        WORDS.put("Music", new String[]{"מוזיקה", "Música", "Musique", "Musik"});
        WORDS.put("Restore", new String[]{"שחזור", "Restaurar", "Restaurer", "Wiederherstellen"});
        WORDS.put("TTS", new String[]{"הקראת טקסט", "Texto a voz", "Synthèse vocale", "Sprachausgabe"});
        WORDS.put("Exporting audio", new String[]{"מייצאים שמע", "Exportando audio", "Export audio", "Audio-Export"});
        WORDS.put("Phone number", new String[]{"מספר טלפון", "Teléfono", "Téléphone", "Telefonnummer"});
        WORDS.put("Website", new String[]{"אתר", "Sitio web", "Site web", "Website"});
        WORDS.put("Logo watermark (whole video)", new String[]{"לוגו קבוע לאורך הסרטון", "Marca de agua (todo el video)", "Filigrane (toute la vidéo)", "Logo-Wasserzeichen (ganzes Video)"});
        WORDS.put("Audio only", new String[]{"שמע בלבד", "Solo audio", "Audio seul", "Nur Audio"});
        WORDS.put("SRT captions", new String[]{"כתוביות SRT", "Subtítulos SRT", "Sous-titres SRT", "SRT-Untertitel"});
        WORDS.put("Custom (current)", new String[]{"הפורמט הנוכחי", "Formato actual", "Format actuel", "Aktuelles Format"});
        WORDS.put("9:16 vertical", new String[]{"9:16 לאורך", "9:16 vertical", "9:16 vertical", "9:16 hochkant"});
        WORDS.put("16:9 landscape", new String[]{"16:9 לרוחב", "16:9 horizontal", "16:9 paysage", "16:9 quer"});
        WORDS.put("M4A audio file", new String[]{"קובץ שמע M4A", "Archivo M4A", "Fichier M4A", "M4A-Datei"});
        WORDS.put("SRT subtitle file", new String[]{"קובץ כתוביות SRT", "Archivo SRT", "Fichier SRT", "SRT-Datei"});
        WORDS.put("Keep project ratio", new String[]{"שומר על יחס הפרויקט", "Mantiene la relación", "Garde le format", "Projektformat behalten"});
        WORDS.put("Smaller file, fast", new String[]{"קובץ קטן, מהיר", "Archivo pequeño, rápido", "Fichier léger, rapide", "Kleine Datei, schnell"});
        WORDS.put("Best for sharing", new String[]{"הכי טוב לשיתוף", "Ideal para compartir", "Idéal pour partager", "Ideal zum Teilen"});
        WORDS.put("Maximum quality, big file", new String[]{"איכות מרבית, קובץ גדול", "Máxima calidad, archivo grande", "Qualité maximale, fichier lourd", "Beste Qualität, große Datei"});
        WORDS.put("Other apps", new String[]{"אפליקציות אחרות", "Otras apps", "Autres apps", "Andere Apps"});
        WORDS.put("Send directly to WhatsApp", new String[]{"שליחה ישירה לוואטסאפ", "Enviar por WhatsApp", "Envoyer sur WhatsApp", "Direkt an WhatsApp"});
        WORDS.put("System share sheet", new String[]{"תפריט השיתוף של אנדרואיד", "Menú del sistema", "Menu du système", "System-Menü"});
        WORDS.put("Calm", new String[]{"רגוע", "Tranquila", "Calme", "Ruhig"});
        WORDS.put("Upbeat", new String[]{"קצבי", "Alegre", "Entraînant", "Fröhlich"});
        WORDS.put("Dramatic", new String[]{"דרמטי", "Dramática", "Dramatique", "Dramatisch"});
        WORDS.put("Soft piano-like pads", new String[]{"צלילים רכים דמויי פסנתר", "Pads suaves de piano", "Nappes douces", "Sanfte Flächen"});
        WORDS.put("Bright arpeggio, 120 BPM", new String[]{"ארפג׳יו מואר, 120 BPM", "Arpegio brillante, 120 BPM", "Arpège lumineux, 120 BPM", "Helles Arpeggio, 120 BPM"});
        WORDS.put("Deep pulse with dark pads", new String[]{"פעימה עמוקה ואפלה", "Pulso profundo", "Pulsation profonde", "Tiefer Puls"});
        WORDS.put("Add audio first", new String[]{"קודם מוסיפים שמע", "Añade audio primero", "Ajoutez d'abord un son", "Zuerst Audio hinzufügen"});
        WORDS.put("Add clips first", new String[]{"קודם מוסיפים קליפים", "Añade clips primero", "Ajoutez d'abord des clips", "Zuerst Clips hinzufügen"});
        WORDS.put("Add some clips first", new String[]{"קודם מוסיפים קליפים", "Añade clips primero", "Ajoutez d'abord des clips", "Zuerst Clips hinzufügen"});
        WORDS.put("Added - seek and add the next", new String[]{"נוסף. עברו לנקודה הבאה והוסיפו עוד", "Añadido. Ve al siguiente punto", "Ajouté. Passez au suivant", "Hinzugefügt. Weiter zum nächsten"});
        WORDS.put("All silence", new String[]{"הכול שקט", "Todo es silencio", "Tout est silencieux", "Alles still"});
        WORDS.put("Analysis failed", new String[]{"הניתוח נכשל", "Falló el análisis", "Échec de l'analyse", "Analyse fehlgeschlagen"});
        WORDS.put("Could not analyze", new String[]{"הניתוח נכשל", "Falló el análisis", "Échec de l'analyse", "Analyse fehlgeschlagen"});
        WORDS.put("Analyzing audio...", new String[]{"מנתחים שמע…", "Analizando audio…", "Analyse du son…", "Audio wird analysiert…"});
        WORDS.put("Backup saved", new String[]{"הגיבוי נשמר", "Copia guardada", "Sauvegarde enregistrée", "Backup gespeichert"});
        WORDS.put("Before/after added to timeline", new String[]{"לפני/אחרי נוסף לציר הזמן", "Antes/después añadido", "Avant/après ajouté", "Vorher/Nachher hinzugefügt"});
        WORDS.put("Brand intro/outro added", new String[]{"פתיח וסיום ממותגים נוספו", "Intro y cierre añadidos", "Intro et outro ajoutés", "Intro/Outro hinzugefügt"});
        WORDS.put("Branding saved", new String[]{"המיתוג נשמר", "Marca guardada", "Marque enregistrée", "Branding gespeichert"});
        WORDS.put("Cannot split this clip", new String[]{"אי אפשר לפצל את הקליפ הזה", "No se puede dividir", "Impossible de couper ce clip", "Clip kann nicht geteilt werden"});
        WORDS.put("Enter a business name", new String[]{"הזינו שם עסק", "Escribe un nombre", "Saisissez un nom", "Namen eingeben"});
        WORDS.put("Export already running", new String[]{"ייצוא כבר מתבצע", "Ya se está exportando", "Export déjà en cours", "Export läuft bereits"});
        WORDS.put("Logo copy failed", new String[]{"העתקת הלוגו נכשלה", "Falló el logo", "Échec du logo", "Logo fehlgeschlagen"});
        WORDS.put("Logo uploaded", new String[]{"הלוגו הועלה", "Logo subido", "Logo importé", "Logo hochgeladen"});
        WORDS.put("Lower third added - tap to edit text", new String[]{"כותרת תחתונה נוספה. לחצו לעריכה", "Rótulo añadido. Toca para editar", "Bandeau ajouté. Touchez pour modifier", "Bauchbinde hinzugefügt. Zum Bearbeiten tippen"});
        WORDS.put("Microphone permission needed", new String[]{"נדרשת הרשאת מיקרופון", "Se necesita el micrófono", "Autorisation micro requise", "Mikrofonberechtigung nötig"});
        WORDS.put("Music added", new String[]{"המוזיקה נוספה", "Música añadida", "Musique ajoutée", "Musik hinzugefügt"});
        WORDS.put("No app available to share", new String[]{"לא נמצאה אפליקציה לשיתוף", "No hay app para compartir", "Aucune app de partage", "Keine App zum Teilen"});
        WORDS.put("No audio to export", new String[]{"אין שמע לייצוא", "No hay audio", "Aucun son à exporter", "Kein Audio vorhanden"});
        WORDS.put("No captions to export", new String[]{"אין כתוביות לייצוא", "No hay subtítulos", "Aucun sous-titre", "Keine Untertitel"});
        WORDS.put("No file app found", new String[]{"לא נמצאה אפליקציית קבצים", "No hay app de archivos", "Aucune app de fichiers", "Keine Datei-App"});
        WORDS.put("No gallery app found", new String[]{"לא נמצאה אפליקציית גלריה", "No hay galería", "Aucune galerie", "Keine Galerie-App"});
        WORDS.put("No video player found", new String[]{"לא נמצא נגן וידאו", "No hay reproductor", "Aucun lecteur vidéo", "Kein Videoplayer"});
        WORDS.put("Nothing selected", new String[]{"לא נבחר דבר", "Nada seleccionado", "Rien de sélectionné", "Nichts ausgewählt"});
        WORDS.put("Nothing to trim", new String[]{"אין מה לחתוך", "Nada que recortar", "Rien à rogner", "Nichts zu kürzen"});
        WORDS.put("Pick both photos first", new String[]{"בחרו קודם את שתי התמונות", "Elige ambas fotos", "Choisissez les deux photos", "Zuerst beide Fotos wählen"});
        WORDS.put("Recording too short", new String[]{"ההקלטה קצרה מדי", "Grabación muy corta", "Enregistrement trop court", "Aufnahme zu kurz"});
        WORDS.put("Recording voiceover...", new String[]{"מקליטים קריינות…", "Grabando voz…", "Enregistrement…", "Aufnahme läuft…"});
        WORDS.put("Redo failed", new String[]{"ביצוע חוזר נכשל", "Falló rehacer", "Échec du rétablissement", "Wiederholen fehlgeschlagen"});
        WORDS.put("Undo failed", new String[]{"הביטול נכשל", "Falló deshacer", "Échec de l'annulation", "Rückgängig fehlgeschlagen"});
        WORDS.put("SFX added", new String[]{"האפקט נוסף", "Efecto añadido", "Effet ajouté", "Effekt hinzugefügt"});
        WORDS.put("Split point must be inside the clip", new String[]{"נקודת הפיצול חייבת להיות בתוך הקליפ", "El corte debe estar dentro del clip", "Le point doit être dans le clip", "Punkt muss im Clip liegen"});
        WORDS.put("Sticker added", new String[]{"המדבקה נוספה", "Sticker añadido", "Sticker ajouté", "Sticker hinzugefügt"});
        WORDS.put("Storage permission needed to save the video", new String[]{"נדרשת הרשאת אחסון לשמירת הסרטון", "Se necesita permiso de almacenamiento", "Autorisation de stockage requise", "Speicherberechtigung nötig"});
        WORDS.put("TTS engine not ready", new String[]{"מנוע ההקראה לא מוכן", "Voz no disponible", "Synthèse vocale indisponible", "Sprachausgabe nicht bereit"});
        WORDS.put("TTS failed to start", new String[]{"ההקראה נכשלה", "Falló la voz", "Échec de la synthèse", "Sprachausgabe fehlgeschlagen"});
        WORDS.put("TTS failed", new String[]{"ההקראה נכשלה", "Falló la voz", "Échec de la synthèse", "Sprachausgabe fehlgeschlagen"});
        WORDS.put("TTS produced no audio", new String[]{"ההקראה נכשלה", "Falló la voz", "Échec de la synthèse", "Sprachausgabe fehlgeschlagen"});
        WORDS.put("Trimmed silence", new String[]{"השקט נחתך", "Silencio recortado", "Silence rogné", "Stille gekürzt"});
        WORDS.put("Type something first", new String[]{"כתבו משהו קודם", "Escribe algo primero", "Écrivez d'abord", "Zuerst etwas eingeben"});
        WORDS.put("Video already covers the audio", new String[]{"הסרטון כבר מכסה את השמע", "El video ya cubre el audio", "La vidéo couvre déjà le son", "Video deckt Audio bereits ab"});
        WORDS.put("Video not found", new String[]{"הסרטון לא נמצא", "Video no encontrado", "Vidéo introuvable", "Video nicht gefunden"});
        WORDS.put("Voice clip added", new String[]{"הקריינות נוספה", "Voz añadida", "Voix ajoutée", "Stimme hinzugefügt"});
        WORDS.put("Voiceover added", new String[]{"הקריינות נוספה", "Voz añadida", "Voix ajoutée", "Stimme hinzugefügt"});
        WORDS.put("Full", new String[]{"מלא", "Completo", "Entier", "Voll"});
        WORDS.put("Off", new String[]{"כבוי", "No", "Non", "Aus"});
        WORDS.put("Tagline (optional)", new String[]{"סלוגן (לא חובה)", "Eslogan (opcional)", "Slogan (facultatif)", "Slogan (optional)"});
        WORDS.put("Email (optional)", new String[]{"אימייל (לא חובה)", "Correo (opcional)", "E-mail (facultatif)", "E-Mail (optional)"});
        WORDS.put("No logo selected", new String[]{"לא נבחר לוגו", "Sin logotipo", "Aucun logo", "Kein Logo gewählt"});
        WORDS.put("Before", new String[]{"לפני", "Antes", "Avant", "Vorher"});
        WORDS.put("After", new String[]{"אחרי", "Después", "Après", "Nachher"});
        WORDS.put("Add caption", new String[]{"הוסף כתובית", "Añadir subtítulo", "Ajouter le sous-titre", "Untertitel hinzufügen"});
        WORDS.put("Caption line...", new String[]{"שורת כתובית...", "Línea de subtítulo...", "Ligne de sous-titre...", "Untertitelzeile..."});
        WORDS.put("Arrow", new String[]{"חץ", "Flecha", "Flèche", "Pfeil"});
        WORDS.put("Circle", new String[]{"עיגול", "Círculo", "Cercle", "Kreis"});
        WORDS.put("Rectangle", new String[]{"מלבן", "Rectángulo", "Rectangle", "Rechteck"});
        WORDS.put("Line", new String[]{"קו", "Línea", "Ligne", "Linie"});
        WORDS.put("Pixelate", new String[]{"פיקסול", "Pixelar", "Pixéliser", "Verpixeln"});
        WORDS.put("Point at something", new String[]{"להצביע על משהו", "Señalar algo", "Montrer quelque chose", "Auf etwas zeigen"});
        WORDS.put("Highlight area", new String[]{"להדגיש אזור", "Resaltar un área", "Mettre en valeur une zone", "Bereich hervorheben"});
        WORDS.put("Frame area", new String[]{"למסגר אזור", "Enmarcar un área", "Encadrer une zone", "Bereich umrahmen"});
        WORDS.put("Underline", new String[]{"קו תחתון", "Subrayar", "Souligner", "Unterstreichen"});
        WORDS.put("Hide face/plate", new String[]{"להסתיר פנים או לוחית", "Ocultar cara o matrícula", "Masquer visage ou plaque", "Gesicht/Kennzeichen verbergen"});
        WORDS.put("Classic", new String[]{"קלאסי", "Clásico", "Classique", "Klassisch"});
        WORDS.put("Bold", new String[]{"מודגש", "Negrita", "Gras", "Fett"});
        WORDS.put("Outline", new String[]{"קו מתאר", "Contorno", "Contour", "Kontur"});
        WORDS.put("Highlight", new String[]{"הדגשה", "Resaltado", "Surligné", "Hervorgehoben"});
        WORDS.put("Self-Test", new String[]{"בדיקה עצמית", "Autoprueba", "Autotest", "Selbsttest"});
        WORDS.put("Self-Test PASSED", new String[]{"הבדיקה עברה", "Autoprueba correcta", "Autotest réussi", "Selbsttest bestanden"});
        WORDS.put("Self-Test FAILED", new String[]{"הבדיקה נכשלה", "Autoprueba fallida", "Échec de l'autotest", "Selbsttest fehlgeschlagen"});
        WORDS.put("Building synthetic project...", new String[]{"יוצר פרויקט בדיקה...", "Creando proyecto de prueba...", "Création du projet de test...", "Testprojekt wird erstellt..."});
        WORDS.put("Generate", new String[]{"צור", "Generar", "Générer", "Erzeugen"});
        WORDS.put("Type text to speak...", new String[]{"כתבו טקסט להקראה...", "Escribe el texto...", "Texte à lire...", "Text zum Vorlesen..."});
        WORDS.put("Your Name", new String[]{"השם שלך", "Tu nombre", "Votre nom", "Dein Name"});
        WORDS.put("Title / Role", new String[]{"תפקיד", "Cargo", "Titre / fonction", "Titel / Rolle"});
        WORDS.put("Voice", new String[]{"קריינות", "Voz", "Voix", "Stimme"});
        WORDS.put("Voiceover", new String[]{"קריינות", "Voz en off", "Voix off", "Voiceover"});
        WORDS.put("muted", new String[]{"מושתק", "silenciado", "muet", "stumm"});
        WORDS.put("starts at", new String[]{"מתחיל ב־", "empieza en", "commence à", "beginnt bei"});
        WORDS.put("Copy", new String[]{"שכפל", "Copiar", "Copier", "Kopieren"});
        WORDS.put("Left", new String[]{"שמאל", "Izquierda", "Gauche", "Links"});
        WORDS.put("Right", new String[]{"ימין", "Derecha", "Droite", "Rechts"});
        WORDS.put("\u2728 Styles", new String[]{"✨ סגנונות", "✨ Estilos", "✨ Styles", "✨ Stile"});
        WORDS.put("Nothing was saved. Try again, or remove the last added clip.", new String[]{"שום דבר לא נשמר. נסו שוב, או הסירו את הקליפ האחרון שהוספתם.", "No se guardó nada. Inténtalo de nuevo o quita el último clip.", "Rien n'a été enregistré. Réessayez, ou retirez le dernier clip.", "Nichts wurde gespeichert. Versuche es erneut oder entferne den letzten Clip."});
        PREFIXES.put("Error: ", new String[]{"שגיאה: ", "Error: ", "Erreur : ", "Fehler: "});
        PREFIXES.put("Backup failed: ", new String[]{"הגיבוי נכשל: ", "Falló la copia: ", "Échec de la sauvegarde : ", "Backup fehlgeschlagen: "});
        PREFIXES.put("Restore failed: ", new String[]{"השחזור נכשל: ", "Falló la restauración: ", "Échec de la restauration : ", "Wiederherstellung fehlgeschlagen: "});
        PREFIXES.put("Restored: ", new String[]{"שוחזר: ", "Restaurado: ", "Restauré : ", "Wiederhergestellt: "});
        PREFIXES.put("Fitted to audio: ", new String[]{"הותאם לשמע: ", "Ajustado al audio: ", "Adapté au son : ", "An Audio angepasst: "});
        PREFIXES.put("Music failed: ", new String[]{"המוזיקה נכשלה: ", "Falló la música: ", "Échec musique : ", "Musik fehlgeschlagen: "});
        PREFIXES.put("Record failed: ", new String[]{"ההקלטה נכשלה: ", "Falló la grabación: ", "Échec de l'enregistrement : ", "Aufnahme fehlgeschlagen: "});
        PREFIXES.put("SFX failed: ", new String[]{"האפקט נכשל: ", "Falló el efecto: ", "Échec de l'effet : ", "Effekt fehlgeschlagen: "});
        PREFIXES.put("Save failed: ", new String[]{"השמירה נכשלה: ", "Falló al guardar: ", "Échec de l'enregistrement : ", "Speichern fehlgeschlagen: "});
        PREFIXES.put("Style: ", new String[]{"סגנון: ", "Estilo: ", "Style : ", "Stil: "});
        PREFIXES.put("TTS error: ", new String[]{"שגיאת הקראה: ", "Error de voz: ", "Erreur vocale : ", "Sprachfehler: "});
    }

    private UiText() {
    }

    static String tr(Context ctx, String s) {
        if (s == null) return null;
        int lang = index(LocaleHelper.getLang(ctx));
        if (lang < 0) return s;
        String[] w = WORDS.get(s);
        if (w != null) return w[lang];
        int colon = s.indexOf(": ");
        if (colon > 0) {
            String[] p = PREFIXES.get(s.substring(0, colon + 2));
            if (p != null) return p[lang] + tr(ctx, s.substring(colon + 2));
        }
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
