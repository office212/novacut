package com.novacut.mobile.audio;

import java.io.File;
import java.io.FileOutputStream;

/**
 * Writes 16-bit stereo WAV files from float samples.
 * Shared by the SFX bank and other synthetic audio.
 */
public class WavWriter {

    /**
     * Writes interleaved stereo float samples (-1..1) as a
     * 16-bit 44.1kHz WAV.
     */
    public static void writeStereoWav(File out,
                                      float[] stereo,
                                      int rate)
            throws Exception {
        int frames = stereo.length / 2;
        int dataBytes = frames * 2 * 2;
        FileOutputStream fos = new FileOutputStream(out);
        try {
            byte[] hdr = new byte[44];
            hdr[0] = 'R';
            hdr[1] = 'I';
            hdr[2] = 'F';
            hdr[3] = 'F';
            putInt(hdr, 4, 36 + dataBytes);
            hdr[8] = 'W';
            hdr[9] = 'A';
            hdr[10] = 'V';
            hdr[11] = 'E';
            hdr[12] = 'f';
            hdr[13] = 'm';
            hdr[14] = 't';
            hdr[15] = ' ';
            putInt(hdr, 16, 16);
            putShort(hdr, 20, (short) 1);
            putShort(hdr, 22, (short) 2);
            putInt(hdr, 24, rate);
            putInt(hdr, 28, rate * 2 * 2);
            putShort(hdr, 32, (short) 4);
            putShort(hdr, 34, (short) 16);
            hdr[36] = 'd';
            hdr[37] = 'a';
            hdr[38] = 't';
            hdr[39] = 'a';
            putInt(hdr, 40, dataBytes);
            fos.write(hdr);

            byte[] chunk = new byte[8192];
            int ci = 0;
            for (float s : stereo) {
                int v = (int) (s * 32767f);
                if (v > 32767) v = 32767;
                else if (v < -32768) v = -32768;
                chunk[ci++] = (byte) (v & 0xff);
                chunk[ci++] = (byte) ((v >> 8) & 0xff);
                if (ci >= chunk.length - 1) {
                    fos.write(chunk, 0, ci);
                    ci = 0;
                }
            }
            if (ci > 0) fos.write(chunk, 0, ci);
            fos.flush();
        } finally {
            try {
                fos.close();
            } catch (Exception ignored) {
            }
        }
    }

    private static void putInt(byte[] b, int o, int v) {
        b[o] = (byte) (v & 0xff);
        b[o + 1] = (byte) ((v >> 8) & 0xff);
        b[o + 2] = (byte) ((v >> 16) & 0xff);
        b[o + 3] = (byte) ((v >> 24) & 0xff);
    }

    private static void putShort(byte[] b, int o, short v) {
        b[o] = (byte) (v & 0xff);
        b[o + 1] = (byte) ((v >> 8) & 0xff);
    }
}
