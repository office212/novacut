package com.novacut.mobile.ui;

import android.Manifest;
import android.content.pm.PackageManager;
import android.media.MediaPlayer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.text.InputType;
import android.view.Gravity;
import android.widget.EditText;

import com.novacut.mobile.R;
import com.novacut.mobile.audio.MusicGen;
import com.novacut.mobile.audio.SfxBank;
import com.novacut.mobile.audio.SoundFiles;
import com.novacut.mobile.audio.VoiceRecorder;
import com.novacut.mobile.models.AudioClip;

import java.io.File;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Consumer;

/** The sounds that NovaCut makes itself, recordings with the microphone, and speech. */
final class Sounds {
    static final int ASK_MICROPHONE = 1004;

    private final EditorActivity ed;
    private final VoiceRecorder recorder = new VoiceRecorder();
    /** Built-in sounds that have been made already, by "music:calm" or "sfx:pop". */
    private final Map<String, File> made = new HashMap<>();
    private MediaPlayer player;
    private String listening;
    private TextToSpeech speech;

    Sounds(EditorActivity activity) {
        ed = activity;
    }

    private AudioClip track(String type, File f, String name, long startMs, float volume) {
        AudioClip a = new AudioClip();
        a.type = type;
        a.src = f.getAbsolutePath();
        a.name = name;
        a.startMs = startMs;
        a.volume = volume;
        return a;
    }

    private void add(AudioClip a) {
        stopListening();
        ed.commit(() -> {
            ed.project.audioTracks.add(a);
            ed.choose(a);
        });
        ed.toast(a.name + " \u2713");
    }

    // ---------- The library ----------

    /** Hands over a built-in sound; making music takes a moment, so it is made on a worker. */
    private void make(String key, Consumer<File> then) {
        File ready = made.get(key);
        if (ready != null && ready.exists()) {
            then.accept(ready);
            return;
        }
        new Thread(() -> {
            try {
                String id = key.substring(key.indexOf(':') + 1);
                File f = key.startsWith("music:") ? MusicGen.make(ed, id) : SfxBank.make(ed, id);
                ed.runOnUiThread(() -> {
                    made.put(key, f);
                    if (!ed.isFinishing() && !ed.isDestroyed()) then.accept(f);
                });
            } catch (Exception e) {
                ed.runOnUiThread(() -> {
                    stopListening();
                    ed.toast(ed.getString(R.string.mediaLoadFailed));
                });
            }
        }, "novacut-sound").start();
    }

    void addMusic(String id) {
        make("music:" + id, f -> {
            AudioClip a = track("music", f, Names.mood(ed, id), 0, 0.85f);
            long video = ed.project.videoDurationMs(), length = ed.sourceMs(a.src);
            a.durationMs = video > 0 && length > 0 ? Math.min(video, length) : length;
            a.fadeOutMs = 800;
            add(a);
        });
    }

    void addEffect(String id) {
        make("sfx:" + id, f -> add(track("sfx", f, Names.effect(ed, id), ed.preview.getTimeMs(), 0.9f)));
    }

    boolean isListening(String key) {
        return key.equals(listening);
    }

    /** Plays a sound of the library, or stops it. */
    void listen(String key) {
        boolean stop = key.equals(listening);
        stopListening();
        if (!stop) {
            ed.pause();
            listening = key;
            make(key, f -> {
                if (!key.equals(listening)) return;
                try {
                    player = new MediaPlayer();
                    player.setDataSource(f.getAbsolutePath());
                    player.setOnCompletionListener(p -> {
                        stopListening();
                        ed.renderShelf();
                    });
                    player.prepare();
                    player.start();
                } catch (Exception e) {
                    stopListening();
                    ed.renderShelf();
                }
            });
        }
        ed.renderShelf();
    }

    void stopListening() {
        listening = null;
        if (player != null) player.release();
        player = null;
    }

    // ---------- The microphone ----------

    boolean isRecording() {
        return recorder.isRecording();
    }

    void toggleRecording() {
        if (recorder.isRecording()) {
            stopRecording();
            return;
        }
        if (ed.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            ed.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, ASK_MICROPHONE);
            return;
        }
        stopListening();
        try {
            recorder.start(ed);
        } catch (Exception e) {
            ed.toast(ed.getString(R.string.micDenied));
        }
        ed.renderShelf();
    }

    void onPermission(boolean given) {
        if (given) toggleRecording();
        else ed.toast(ed.getString(R.string.micDenied));
    }

    void stopRecording() {
        File f = recorder.stop();
        if (f == null) {
            ed.toast("Recording too short");
            ed.renderShelf();
            return;
        }
        add(track("voice", f, ed.getString(R.string.voiceOver), ed.preview.getTimeMs(), 1));
    }

    /** Cuts what is quieter than -40 dB from the beginning and the end of a sound. */
    void cutSilence(AudioClip a) {
        new Thread(() -> {
            float[] peaks = new float[0];
            try {
                peaks = SoundFiles.peaks(a.src, a.srcOffsetMs, a.durationMs, 100);
            } catch (Exception ignored) {
                // Handled like a sound without any peaks.
            }
            int first = -1, last = -1;
            for (int i = 0; i < peaks.length; i++) {
                if (peaks[i] <= 0.01f) continue;
                if (first < 0) first = i;
                last = i;
            }
            final long from = first * 100L, to = a.durationMs > 0 ? Math.min((last + 1) * 100L, a.durationMs) : (last + 1) * 100L;
            final boolean nothing = first < 0 || (first == 0 && last == peaks.length - 1);
            ed.runOnUiThread(() -> {
                if (nothing || to - from < 100) {
                    ed.toast("Nothing to trim");
                    return;
                }
                ed.commit(() -> {
                    a.srcOffsetMs += from;
                    a.durationMs = to - from;
                });
                ed.toast("Trimmed silence");
            });
        }).start();
    }

    // ---------- Speech ----------

    void openSpeech() {
        ed.pause();
        Sheet s = new Sheet(ed, I18n.t(ed, "Text to speech", "\u05D8\u05E7\u05E1\u05D8 \u05DC\u05D3\u05D9\u05D1\u05D5\u05E8", "Texto a voz", "Synth\u00E8se vocale", "Text in Sprache"));
        EditText text = Ui.input(ed, "", null);
        text.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        text.setMinLines(3);
        text.setGravity(Gravity.TOP);
        s.add(Ui.field(ed, ed.getString(R.string.textContent), text));
        s.add(new Ui.Btn(ed, Ui.PRIMARY, R.drawable.ic_plus, ed.getString(R.string.addToTimeline)).large().tap(() -> {
            String say = text.getText().toString().trim();
            if (say.isEmpty()) return;
            s.dismiss();
            speak(say);
        }));
        s.show();
        text.requestFocus();
    }

    private void speak(String text) {
        final Progress progress = new Progress(ed, I18n.t(ed, "Text to speech", "\u05D8\u05E7\u05E1\u05D8 \u05DC\u05D3\u05D9\u05D1\u05D5\u05E8", "Texto a voz", "Synth\u00E8se vocale", "Text in Sprache"),
                I18n.t(ed, "Making the voice\u2026", "\u05D9\u05D5\u05E6\u05E8\u05D9\u05DD \u05D0\u05EA \u05D4\u05E7\u05D5\u05DC\u2026", "Creando la voz\u2026", "Cr\u00E9ation de la voix\u2026", "Die Stimme entsteht\u2026"));
        final File out = new File(ed.getFilesDir(), "tts_" + System.currentTimeMillis() + ".wav");
        final Runnable failed = () -> ed.runOnUiThread(() -> {
            progress.close();
            endSpeech();
            ed.toast("TTS failed");
        });
        speech = new TextToSpeech(ed, status -> {
            if (status != TextToSpeech.SUCCESS || speech == null) {
                failed.run();
                return;
            }
            speech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String id) {
                }

                @Override
                public void onDone(String id) {
                    ed.runOnUiThread(() -> {
                        progress.close();
                        endSpeech();
                        if (ed.isFinishing() || ed.isDestroyed()) return;
                        if (out.length() < 1024) ed.toast("TTS produced no audio");
                        else add(track("tts", out, ed.getString(R.string.voiceOver), ed.preview.getTimeMs(), 1));
                    });
                }

                @Override
                public void onError(String id) {
                    failed.run();
                }
            });
            if (speech.synthesizeToFile(text, null, out, "novacut") != TextToSpeech.SUCCESS) failed.run();
        });
    }

    private void endSpeech() {
        if (speech != null) speech.shutdown();
        speech = null;
    }

    /** The editor closes. Built-in sounds that were only listened to can go. */
    java.util.Collection<String> close() {
        stopListening();
        endSpeech();
        java.util.List<String> paths = new java.util.ArrayList<>();
        for (File f : made.values()) paths.add(f.getAbsolutePath());
        return paths;
    }
}
