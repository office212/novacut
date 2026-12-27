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
import com.novacut.mobile.audio.BuiltIn;
import com.novacut.mobile.audio.SoundFiles;
import com.novacut.mobile.audio.Synth;
import com.novacut.mobile.audio.VoiceRecorder;
import com.novacut.mobile.models.AudioClip;

import java.io.File;

/** The sounds that NovaCut makes itself, recordings with the microphone, and speech. */
final class Sounds {
    static final int ASK_MICROPHONE = 1004;

    private final EditorActivity ed;
    private final VoiceRecorder recorder = new VoiceRecorder();
    /** Where the recording that is being made begins on the timeline. */
    private long recordingFrom;
    private MediaPlayer player;
    private String listening;
    private int requests;
    private TextToSpeech speech;

    Sounds(EditorActivity activity) {
        ed = activity;
    }

    private AudioClip track(String type, String src, String name, long startMs, float volume) {
        AudioClip a = new AudioClip();
        a.type = type;
        a.src = src;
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

    /** A track of the library, under the whole video. */
    void addMusic(Synth.Track track) {
        AudioClip a = track("music", BuiltIn.music(track.id), track.name, 0, 0.85f);
        a.durationMs = ed.project.clips.isEmpty() ? track.ms() : ed.project.videoDurationMs();
        a.fadeOutMs = 800;
        add(a);
    }

    void addEffect(Synth.Effect effect) {
        AudioClip a = track("sfx", BuiltIn.effect(effect.id), Names.effect(ed, effect.id), ed.preview.getTimeMs(), 0.9f);
        a.durationMs = effect.ms;
        add(a);
    }

    boolean isListening(String key) {
        return key.equals(listening);
    }

    /** Plays a sound of the library, or stops it. Music is made when it is first heard, which takes a moment. */
    void listen(String key) {
        boolean stop = key.equals(listening);
        stopListening();
        if (!stop) {
            ed.pause();
            listening = key;
            final int asked = ++requests;
            new Thread(() -> {
                File made = null;
                try {
                    made = BuiltIn.file(key);
                } catch (Exception e) {
                    android.util.Log.w("NovaCut", "no sound", e);
                }
                final File file = made;
                ed.runOnUiThread(() -> {
                    if (asked == requests && key.equals(listening)) start(file); // not when it was stopped and asked for again
                });
            }, "novacut-sound").start();
        }
        showListening();
    }

    private void start(File file) {
        try {
            player = new MediaPlayer();
            player.setDataSource(file.getAbsolutePath());
            player.setOnCompletionListener(p -> {
                if (p != player) return;
                stopListening();
                showListening();
            });
            player.prepare();
            player.start();
        } catch (Exception e) {
            stopListening();
            showListening();
            ed.toast(ed.getString(R.string.mediaLoadFailed));
        }
    }

    private void showListening() {
        ed.renderShelf();
        ed.magic.draw();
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
            ed.renderShelf();
            return;
        }
        // The project plays along, so that the words land where they belong.
        recordingFrom = ed.preview.getTimeMs();
        if (recordingFrom >= ed.project.videoDurationMs() - 200) ed.preview.seekTo(recordingFrom = 0);
        ed.preview.playOnce(true);
        ed.play();
        ed.renderShelf();
    }

    void onPermission(boolean given) {
        if (given) toggleRecording();
        else ed.toast(ed.getString(R.string.micDenied));
    }

    void stopRecording() {
        File f = recorder.stop();
        ed.preview.playOnce(false);
        ed.pause();
        if (f == null) {
            ed.toast("Recording too short");
            ed.renderShelf();
            return;
        }
        add(track("voice", f.getAbsolutePath(), ed.getString(R.string.voiceOver), recordingFrom, 0.9f));
        ed.renderShelf();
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
                    ed.toast(ed.getString(R.string.nothingToTrim));
                    return;
                }
                // A sound that is repeated goes on for as long as before.
                boolean repeats = a.durationMs > ed.sourceMs(a.src) - a.srcOffsetMs + 100;
                ed.commit(() -> {
                    a.srcOffsetMs += from;
                    if (!repeats) a.durationMs = to - from;
                });
                ed.toast(ed.getString(R.string.silenceCut));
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
                        else add(track("tts", out.getAbsolutePath(), ed.getString(R.string.voiceOver), ed.preview.getTimeMs(), 1));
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

    /** The editor closes. */
    void close() {
        stopListening();
        endSpeech();
    }
}
