package com.novacut.mobile.export;

import android.graphics.Canvas;
import android.graphics.SurfaceTexture;
import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLExt;
import android.opengl.EGLSurface;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.os.Handler;
import android.os.HandlerThread;
import android.view.Surface;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/**
 * Hands frames to a video encoder with their exact time in the video.
 *
 * Drawing straight on the encoder's surface stamps each frame with the time it was drawn, so an
 * export had to run in real time. Here a frame is drawn on a texture first and copied to the
 * encoder with OpenGL, which takes the time as a number: a fast phone exports faster than the
 * video plays, and a slow one still gets every frame in the right place.
 *
 * Use from one thread only.
 */
final class GlFrameSurface implements AutoCloseable {

    interface Painter {
        void paint(Canvas canvas);
    }

    private static final int EGL_RECORDABLE_ANDROID = 0x3142;
    private static final String VERTEX = "attribute vec2 p; uniform mat4 m; varying vec2 t;"
            + "void main() { gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); t = (m * vec4(p, 0.0, 1.0)).xy; }";
    private static final String FRAGMENT = "#extension GL_OES_EGL_image_external : require\n"
            + "precision mediump float; uniform samplerExternalOES s; varying vec2 t;"
            + "void main() { gl_FragColor = texture2D(s, t); }";

    private final int width, height;
    private final float[] matrix = new float[16];
    private final Semaphore arrived = new Semaphore(0);
    private EGLDisplay display = EGL14.EGL_NO_DISPLAY;
    private EGLContext context = EGL14.EGL_NO_CONTEXT;
    private EGLSurface target = EGL14.EGL_NO_SURFACE;
    private SurfaceTexture texture;
    private Surface canvasSurface;
    private HandlerThread callbacks;
    private int matrixAt;

    GlFrameSurface(Surface encoderInput, int width, int height) throws GlException {
        this.width = width;
        this.height = height;
        try {
            openEgl(encoderInput);
            int program = buildProgram();
            matrixAt = GLES20.glGetUniformLocation(program, "m");

            int[] id = new int[1];
            GLES20.glGenTextures(1, id, 0);
            GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, id[0]);
            for (int[] param : new int[][]{
                    {GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_NEAREST}, {GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_NEAREST},
                    {GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE}, {GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE}}) {
                GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, param[0], param[1]);
            }
            texture = new SurfaceTexture(id[0]);
            texture.setDefaultBufferSize(width, height);
            callbacks = new HandlerThread("export-frames");
            callbacks.start();
            texture.setOnFrameAvailableListener(t -> arrived.release(), new Handler(callbacks.getLooper()));
            canvasSurface = new Surface(texture);
            check("setup");
        } catch (GlException | RuntimeException e) {
            close();
            throw e instanceof GlException ? (GlException) e : new GlException(e.toString());
        }
    }

    /** Draws one frame and gives it to the encoder, stamped with timeUs. */
    void draw(long timeUs, Painter painter) throws GlException, InterruptedException {
        arrived.drainPermits();
        Canvas canvas;
        try {
            canvas = canvasSurface.lockHardwareCanvas();
        } catch (RuntimeException e) {
            throw new GlException("no canvas: " + e);
        }
        try {
            painter.paint(canvas);
        } finally {
            canvasSurface.unlockCanvasAndPost(canvas);
        }
        if (!arrived.tryAcquire(5, TimeUnit.SECONDS)) throw new GlException("frame did not arrive");
        texture.updateTexImage();
        texture.getTransformMatrix(matrix);
        GLES20.glUniformMatrix4fv(matrixAt, 1, false, matrix, 0);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        check("draw");
        EGLExt.eglPresentationTimeANDROID(display, target, timeUs * 1000L);
        if (!EGL14.eglSwapBuffers(display, target)) throw new GlException("swap " + EGL14.eglGetError());
    }

    private void openEgl(Surface encoderInput) throws GlException {
        display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
        int[] version = new int[2];
        if (!EGL14.eglInitialize(display, version, 0, version, 1)) throw new GlException("no display");
        int[] wanted = {
                EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8,
                EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL_RECORDABLE_ANDROID, 1, EGL14.EGL_NONE};
        EGLConfig[] configs = new EGLConfig[1];
        int[] count = new int[1];
        if (!EGL14.eglChooseConfig(display, wanted, 0, configs, 0, 1, count, 0) || count[0] < 1) {
            throw new GlException("no recordable config");
        }
        context = EGL14.eglCreateContext(display, configs[0], EGL14.EGL_NO_CONTEXT,
                new int[]{EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE}, 0);
        target = EGL14.eglCreateWindowSurface(display, configs[0], encoderInput, new int[]{EGL14.EGL_NONE}, 0);
        if (!EGL14.eglMakeCurrent(display, target, target, context)) {
            throw new GlException("make current " + EGL14.eglGetError());
        }
    }

    private int buildProgram() throws GlException {
        int program = GLES20.glCreateProgram();
        for (Object[] part : new Object[][]{{GLES20.GL_VERTEX_SHADER, VERTEX}, {GLES20.GL_FRAGMENT_SHADER, FRAGMENT}}) {
            int shader = GLES20.glCreateShader((Integer) part[0]);
            GLES20.glShaderSource(shader, (String) part[1]);
            GLES20.glCompileShader(shader);
            GLES20.glAttachShader(program, shader);
        }
        GLES20.glLinkProgram(program);
        int[] ok = new int[1];
        GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, ok, 0);
        if (ok[0] == 0) throw new GlException("shader: " + GLES20.glGetProgramInfoLog(program));
        GLES20.glUseProgram(program);
        GLES20.glViewport(0, 0, width, height);
        FloatBuffer corners = ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer();
        corners.put(new float[]{0, 0, 1, 0, 0, 1, 1, 1}).position(0);
        // Copied into OpenGL. It doesn't keep a Java buffer alive: once that was cleaned up, in the middle of
        // an export, pictures were drawn at random places or not at all.
        int[] buffer = new int[1];
        GLES20.glGenBuffers(1, buffer, 0);
        GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, buffer[0]);
        GLES20.glBufferData(GLES20.GL_ARRAY_BUFFER, 32, corners, GLES20.GL_STATIC_DRAW);
        int p = GLES20.glGetAttribLocation(program, "p");
        GLES20.glEnableVertexAttribArray(p);
        GLES20.glVertexAttribPointer(p, 2, GLES20.GL_FLOAT, false, 0, 0);
        return program;
    }

    private static void check(String step) throws GlException {
        int error = GLES20.glGetError();
        if (error != GLES20.GL_NO_ERROR) throw new GlException(step + " 0x" + Integer.toHexString(error));
    }

    @Override
    public void close() {
        if (canvasSurface != null) canvasSurface.release();
        if (texture != null) texture.release();
        if (callbacks != null) callbacks.quitSafely();
        if (display != EGL14.EGL_NO_DISPLAY) {
            EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
            if (target != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display, target);
            if (context != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(display, context);
            EGL14.eglReleaseThread();
            display = EGL14.EGL_NO_DISPLAY;
        }
    }

    /** OpenGL can't be used for this export; the caller falls back to drawing in real time. */
    static final class GlException extends Exception {
        GlException(String message) {
            super(message);
        }
    }
}
