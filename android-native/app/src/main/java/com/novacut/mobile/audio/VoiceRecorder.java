package com.novacut.mobile.audio;

import android.content.Context;
import android.media.MediaRecorder;

import java.io.File;

/**
 * Records microphone voiceovers to private storage (M4A/AAC).
 * One recording at a time; stop() returns the file.
 */
public class VoiceRecorder {

    private MediaRecorder rec;
    private File outFile;
    private boolean recording = false;

    public boolean isRecording() {
        return recording;
    }

    /** Starts recording. Returns the destination file. */
    public File start(Context ctx) throws Exception {
        if (recording) throw new Exception("already recording");
        outFile = new File(ctx.getFilesDir(),
                "voiceover_" + System.currentTimeMillis()
                        + ".m4a");
        rec = new MediaRecorder();
        rec.setAudioSource(MediaRecorder.AudioSource.MIC);
        rec.setOutputFormat(
                MediaRecorder.OutputFormat.MPEG_4);
        rec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
        rec.setAudioSamplingRate(44100);
        rec.setAudioEncodingBitRate(128000);
        rec.setOutputFile(outFile.getAbsolutePath());
        rec.prepare();
        rec.start();
        recording = true;
        return outFile;
    }

    /** Stops and returns the recorded file (null if too short). */
    public File stop() {
        recording = false;
        if (rec != null) {
            try {
                rec.stop();
            } catch (Exception ignored) {
                // too short / interrupted
            }
            try {
                rec.release();
            } catch (Exception ignored) {
            }
            rec = null;
        }
        if (outFile != null && outFile.exists()
                && outFile.length() > 1024) {
            return outFile;
        }
        if (outFile != null) {
            try {
                outFile.delete();
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    /** Aborts and deletes the partial file. */
    public void cancel() {
        recording = false;
        if (rec != null) {
            try {
                rec.stop();
            } catch (Exception ignored) {
            }
            try {
                rec.release();
            } catch (Exception ignored) {
            }
            rec = null;
        }
        if (outFile != null) {
            try {
                outFile.delete();
            } catch (Exception ignored) {
            }
            outFile = null;
        }
    }
}
