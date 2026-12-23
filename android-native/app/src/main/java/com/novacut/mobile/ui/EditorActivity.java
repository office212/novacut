package com.novacut.mobile.ui;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.HorizontalScrollView;
import android.graphics.drawable.GradientDrawable;
import android.widget.SeekBar;
import android.content.res.ColorStateList;
import android.widget.TextView;
import android.widget.Toast;

import com.novacut.mobile.ProjectStore;
import com.novacut.mobile.R;
import com.novacut.mobile.models.AudioClip;
import com.novacut.mobile.models.Clip;
import com.novacut.mobile.models.Project;
import com.novacut.mobile.models.TextLayer;
import com.novacut.mobile.render.TimelineRenderer;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Editor screen: shows the project's clips and lets the user
 * import media (images/videos) from the gallery.
 *
 * Picked media is copied into the app's private files dir so the
 * renderer/exporter can always read it via plain file paths.
 */
public class EditorActivity extends Activity {
    @Override
    protected void attachBaseContext(
            android.content.Context newBase) {
        super.attachBaseContext(
                LocaleHelper.wrap(newBase));
    }


    private static final int REQ_PICK_MEDIA = 1001;

    final InlinePanels panels = new InlinePanels(this);
    final ClipEditor clipEditor = new ClipEditor(this);
    final TextEditor textEditor = new TextEditor(this);
    final AudioEditor audioEditor = new AudioEditor(this);
    final BrandTools brand = new BrandTools(this);
    final ExportFlow exports = new ExportFlow(this);
    final ClipThumbs thumbs = new ClipThumbs(this);
    final MediaFiles files = new MediaFiles(this);

    static final int REQ_PICK_LOGO = 1004;
    private static final int REQ_PICK_BA_IMAGE = 1007;
    static final int REQ_WRITE_STORAGE = 1002;
    private static final int REQ_PICK_AUDIO = 1003;
    private static final int REQ_MAGIC_PICK = 1010;
    /** Style chosen in the Magic Edit sheet, waiting for the media picker result. */
    private MagicEdit.Style pendingMagic;
    /** Optional title typed in the Magic Edit sheet. */
    private String pendingMagicTitle = "";

    ProjectStore store;
    Project project;
    private TextView audioHeader;
    PreviewView preview;
    private TimelineRenderer renderer;
    TimelineView timeline;
    private TextView playOverlay;
    private TextView recordBtn;
    private TextView infoLabel;
    LinearLayout dock;
    private LinearLayout emptyState;
    private String selectedClipId;
    private String lastTapClipId;
    private long lastTapTime;
    private String selectedAudioId;
    private String lastTapAudioId;
    private long lastTapAudioTime;
    private String selectedTextId;
    private String lastTapTextId;
    private long lastTapTextTime;
    private String selectedShapeId;
    private String lastTapShapeId;
    private long lastTapShapeTime;
    private TextView transportPlayBtn;
    private TextView gridOverlayBtn;
    private TextView abCompareOverlayBtn;
    private TextView loopTransportBtn;
    private TextView transportTimeLabel;
    private final java.util.HashMap<String, Long>
            srcDurCache = new java.util.HashMap<>();

    /** Probed source duration, cached per path. */
    private long cachedSrcDur(String src) {
        if (src == null || src.isEmpty()) return 0;
        Long v = srcDurCache.get(src);
        if (v == null) {
            v = files.probeVideoDuration(src);
            srcDurCache.put(src, v);
        }
        return v;
    }
    private android.app.AlertDialog audioSheet;
    private android.app.AlertDialog textSheet;
    private android.app.Dialog moreSheet;
    private com.novacut.mobile.audio.VoiceRecorder
            voiceRecorder =
            new com.novacut.mobile.audio.VoiceRecorder();
    /** Guards against concurrent exports (double-tap). */
    boolean exporting = false;
    /** Undo/redo stacks hold project JSON snapshots. */
    private final java.util.ArrayDeque<String> undoStack =
            new java.util.ArrayDeque<>();
    private final java.util.ArrayDeque<String> redoStack =
            new java.util.ArrayDeque<>();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        setTheme(ThemeHelper.themeRes(this));
        super.onCreate(savedInstanceState);
        LocaleHelper.applyDirection(this);
        ThemeHelper.applySystemBars(this);

        store = new ProjectStore(this);

        String projectId = getIntent().getStringExtra(
                MainActivity.EXTRA_PROJECT_ID);
        if (projectId != null) {
            project = store.load(projectId);
        }
        if (project == null) {
            // Fallback: create a transient project from the name extra
            // (keeps old callers working).
            project = new Project();
            String name = getIntent().getStringExtra(
                    MainActivity.EXTRA_PROJECT_NAME);
            if (name != null && !name.isEmpty()) {
                project.name = name;
            }
            store.save(project);
        }

        setContentView(buildLayout());
        refreshClips();
        // Started from "Magic Edit" on the home screen: go straight to the style picker.
        if (savedInstanceState == null
                && getIntent().getBooleanExtra(MainActivity.EXTRA_MAGIC, false)
                && project.clips.isEmpty()) {
            getWindow().getDecorView().post(this::openMagicEdit);
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        // Stop playback so it doesn't keep running in background.
        if (preview != null) preview.pause();
        syncPlayOverlay();
        // Don't keep the microphone open in the background: finish the take.
        if (voiceRecorder != null && voiceRecorder.isRecording()) {
            stopVoiceRecord();
        }
        // Backing out of Magic Edit without picking anything leaves no empty project behind.
        if (isFinishing() && project != null && getIntent().getBooleanExtra(MainActivity.EXTRA_MAGIC, false)
                && project.clips.isEmpty() && project.textLayers.isEmpty() && project.audioTracks.isEmpty()) {
            store.delete(project.id);
            return;
        }
        // Auto-save on leaving.
        if (project != null) {
            store.save(project);
        }
    }

    /** True while a tool panel (with its own "Back" row) is open in the dock. */
    boolean inlinePanelOpen = false;
    private TextView titleLabel;
    /** Sounds removed in this session; their files are deleted on closing if no project uses them. */
    private final java.util.Set<String> removedAudio = new java.util.HashSet<>();

    @Override
    public void onBackPressed() {
        // Back steps out one level at a time: tool panel -> selection -> leave the editor.
        if (inlinePanelOpen) {
            refreshDock();
            return;
        }
        if (selectedClipId != null || selectedAudioId != null
                || selectedTextId != null || selectedShapeId != null) {
            clearSelection();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        thumbs.thumbExecutor.execute(() -> {
            if (thumbs.frameReader != null) {
                try {
                    thumbs.frameReader.release();
                } catch (Exception ignored) {
                }
            }
        });
        thumbs.thumbExecutor.shutdown();
        if (isFinishing()) store.deleteUnusedFiles(removedAudio);
        super.onDestroy();
    }

    // ---------------- UI ----------------

    private LinearLayout buildLayout() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        // Use theme-aware background
        root.setBackgroundColor(
                com.novacut.mobile.ui.ThemeHelper.bg(this));
        root.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        // ---- Top bar ----
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(ThemeHelper.bg(this));
        int pad = dp(12);
        ThemeHelper.setPaddingStartEnd(topBar, dp(4), dp(4), pad, dp(4));
        topBar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT));

        android.widget.ImageView back = Ui.plainIcon(this, R.drawable.ic_back,
                getString(R.string.action_back), v -> finish());
        topBar.addView(back, new LinearLayout.LayoutParams(dp(44), dp(44)));

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        titleCol.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        TextView title = new TextView(this);
        titleLabel = title;
        title.setText(project.name);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        title.setTypeface(ThemeHelper.display());
        title.setTextColor(ThemeHelper.text(this));
        title.setSingleLine(true);
        title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        title.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
        titleCol.addView(title);

        titleCol.setOnClickListener(v -> openTextInputSheet(
                I18n.t(this, "Rename project", "\u05E9\u05D9\u05E0\u05D5\u05D9 \u05E9\u05DD \u05D4\u05E4\u05E8\u05D5\u05D9\u05E7\u05D8",
                        "Renombrar proyecto", "Renommer le projet", "Projekt umbenennen"),
                project.name,
                I18n.t(this, "Save", "\u05E9\u05DE\u05D5\u05E8", "Guardar", "Enregistrer", "Speichern"),
                false,
                name -> {
                    if (name == null || name.trim().isEmpty()) return;
                    project.name = name.trim();
                    store.save(project);
                    title.setText(project.name);
                }));
        topBar.addView(titleCol);

        // Export (hero action, top right)
        TextView exportTop = new TextView(this);
        exportTop.setText(getString(R.string.export_title));
        exportTop.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        exportTop.setTypeface(ThemeHelper.medium());
        exportTop.setTextColor(ThemeHelper.onAccent());
        exportTop.setGravity(Gravity.CENTER);
        exportTop.setPadding(dp(16), dp(8), dp(16), dp(8));
        exportTop.setMinimumHeight(dp(36));
        exportTop.setBackground(Ui.ripple(this, ThemeHelper.primaryGradient(dp(10)), 10));
        exportTop.setOnClickListener(v -> exports.startExport());
        topBar.addView(exportTop);

        root.addView(topBar);

        // ---- Preview ----
        renderer = new TimelineRenderer();
        preview = new PreviewView(this);
        preview.setRenderer(renderer);
        preview.setOnEnded(() -> {
            syncPlayOverlay();
            if (timeline != null) timeline.sync();
        });
        preview.setProject(project);
        android.graphics.drawable.GradientDrawable prvBg =
                new android.graphics.drawable.GradientDrawable();
        prvBg.setColor(0xFF06080D);
        prvBg.setCornerRadius(dp(20));
        prvBg.setStroke(dp(1), cardBorderColor());
        preview.setBackground(prvBg);
        preview.setClipToOutline(true);

        final float[] touchDown = new float[2];
        final boolean[] isDragging = {false};
        final boolean[] isCurtainDrag = {false};
        final TextLayer[] dragText = {null};
        final com.novacut.mobile.models.ShapeLayer[] dragShape = {null};
        preview.setOnTouchListener((v, e) -> {
            float x = e.getX();
            float y = e.getY();
            if (e.getAction() == android.view.MotionEvent.ACTION_DOWN) {
                touchDown[0] = x;
                touchDown[1] = y;
                isDragging[0] = false;
                isCurtainDrag[0] = false;

                float[] vc = screenToVideo(x, y);
                if (preview.isAbCompareMode() && Math.abs(vc[0] - preview.getAbSplitRatio()) < 0.10f) {
                    isCurtainDrag[0] = true;
                    return true;
                }

                dragText[0] = hitTestText(x, y);
                if (dragText[0] != null) {
                    dragShape[0] = null;
                    selectText(dragText[0].id);
                    pushUndo();
                } else {
                    dragShape[0] = hitTestShape(x, y);
                    if (dragShape[0] != null) {
                        selectShape(dragShape[0].id);
                        pushUndo();
                    }
                }
                return true;
            } else if (e.getAction() == android.view.MotionEvent.ACTION_MOVE) {
                float[] vc = screenToVideo(x, y);
                if (isCurtainDrag[0]) {
                    preview.setAbSplitRatio(vc[0]);
                    return true;
                }
                float dx = Math.abs(x - touchDown[0]);
                float dy = Math.abs(y - touchDown[1]);
                if ((dragText[0] != null || dragShape[0] != null) && (dx > dp(6) || dy > dp(6))) {
                    isDragging[0] = true;
                }
                if (isDragging[0]) {
                    boolean snapX = Math.abs(vc[0] - 0.5f) < 0.035f;
                    boolean snapY = Math.abs(vc[1] - 0.5f) < 0.035f;
                    if (snapX) vc[0] = 0.5f;
                    if (snapY) vc[1] = 0.5f;
                    preview.setSnapGuides(snapX, snapY);
                    if (dragText[0] != null) {
                        dragText[0].posX = vc[0];
                        dragText[0].posY = vc[1];
                    } else if (dragShape[0] != null) {
                        dragShape[0].posX = vc[0];
                        dragShape[0].posY = vc[1];
                    }
                    preview.invalidate();
                    return true;
                }
            } else if (e.getAction() == android.view.MotionEvent.ACTION_UP
                    || e.getAction() == android.view.MotionEvent.ACTION_CANCEL) {
                preview.setSnapGuides(false, false);
                if (isCurtainDrag[0]) {
                    isCurtainDrag[0] = false;
                    return true;
                }
                if (isDragging[0]) {
                    store.save(project);
                    isDragging[0] = false;
                    dragText[0] = null;
                    dragShape[0] = null;
                    return true;
                } else {
                    if (dragText[0] != null) {
                        textEditor.openTextEditor(dragText[0]);
                    } else if (dragShape[0] != null) {
                        panels.openShapeEditor(dragShape[0]);
                    } else {
                        togglePlay();
                    }
                    dragText[0] = null;
                    dragShape[0] = null;
                    return true;
                }
            }
            return false;
        });

        android.widget.FrameLayout previewWrap = new android.widget.FrameLayout(this);
        // Time runs left to right in every language: preview, transport and timeline stay LTR.
        previewWrap.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        LinearLayout.LayoutParams prevLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1.2f);
        prevLp.setMargins(0, dp(2), 0, 0);
        previewWrap.setLayoutParams(prevLp);
        previewWrap.addView(preview,
                new android.widget.FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT));

        playOverlay = new TextView(this);
        Ui.setIcon(playOverlay, R.drawable.ic_play, 0xFFFFFFFF, 34);
        playOverlay.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26);
        playOverlay.setTextColor(0xFFFFFFFF);
        playOverlay.setGravity(Gravity.CENTER);
        android.graphics.drawable.GradientDrawable olBg =
                new android.graphics.drawable.GradientDrawable();
        olBg.setColor(0x9906080D);
        olBg.setStroke(dp(1), 0x44FFFFFF);
        olBg.setShape(android.graphics.drawable.GradientDrawable.OVAL);
        playOverlay.setBackground(olBg);
        int ols = dp(68);
        android.widget.FrameLayout.LayoutParams olp =
                new android.widget.FrameLayout.LayoutParams(ols, ols, Gravity.CENTER);
        playOverlay.setLayoutParams(olp);
        playOverlay.setOnClickListener(v -> togglePlay());

        // Empty state: illustration + 1-tap studio actions when no clips.
        emptyState = new LinearLayout(this);
        emptyState.setOrientation(LinearLayout.VERTICAL);
        emptyState.setGravity(Gravity.CENTER);
        emptyState.setPadding(dp(24), dp(12), dp(24), dp(12));
        android.widget.FrameLayout.LayoutParams eslp =
                new android.widget.FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        Gravity.CENTER);
        emptyState.setLayoutParams(eslp);

        TextView esTitle = new TextView(this);
        esTitle.setText(I18n.t(this, "Start your video", "\u05DE\u05EA\u05D7\u05D9\u05DC\u05D9\u05DD \u05E1\u05E8\u05D8\u05D5\u05DF",
                "Empieza tu video", "Commencez votre vid\u00E9o", "Starte dein Video"));
        esTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 24);
        esTitle.setTypeface(ThemeHelper.display());
        esTitle.setTextColor(text1Color());
        esTitle.setGravity(Gravity.CENTER);
        emptyState.addView(esTitle);
        TextView esSub = new TextView(this);
        esSub.setText(I18n.t(this, "Add clips yourself, or let Magic Edit do it",
                "\u05DE\u05D5\u05E1\u05D9\u05E4\u05D9\u05DD \u05E7\u05DC\u05D9\u05E4\u05D9\u05DD \u05DC\u05D1\u05D3, \u05D0\u05D5 \u05E0\u05D5\u05EA\u05E0\u05D9\u05DD \u05DC\u05E2\u05E8\u05D9\u05DB\u05EA \u05D4\u05E7\u05E1\u05DD \u05DC\u05E2\u05D1\u05D5\u05D3",
                "A\u00F1ade clips o usa la Edici\u00F3n m\u00E1gica", "Ajoutez des clips ou utilisez le Montage magique",
                "Clips hinzuf\u00FCgen oder den Magischen Schnitt nutzen"));
        esSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        esSub.setTextColor(text2Color());
        esSub.setGravity(Gravity.CENTER);
        esSub.setPadding(0, dp(6), 0, dp(20));
        emptyState.addView(esSub);
        LinearLayout esRow = new LinearLayout(this);
        esRow.setGravity(Gravity.CENTER);
        TextView esMedia = pillButton(getString(R.string.dock_media), R.drawable.ic_plus, true, () -> openMediaPicker());
        TextView esMagic = pillButton(I18n.t(this, "Magic Edit", "\u05E2\u05E8\u05D9\u05DB\u05EA \u05E7\u05E1\u05DD", "Edici\u00F3n m\u00E1gica", "Montage magique", "Magischer Schnitt"),
                R.drawable.ic_magic, false, () -> openMagicEdit());
        LinearLayout.LayoutParams esmLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        esmLp.setMarginStart(dp(10));
        esRow.addView(esMedia);
        esRow.addView(esMagic, esmLp);
        emptyState.addView(esRow);
        previewWrap.addView(emptyState);
        root.addView(previewWrap);

        // ---- Playback row: time, play, undo and redo ----
        android.widget.FrameLayout transportBar = new android.widget.FrameLayout(this);
        transportBar.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        transportBar.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)));
        transportTimeLabel = new TextView(this);
        transportTimeLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        transportTimeLabel.setTypeface(ThemeHelper.medium());
        transportTimeLabel.setFontFeatureSettings("tnum");
        transportTimeLabel.setSingleLine(true);
        transportTimeLabel.setTextColor(text2Color());
        android.widget.FrameLayout.LayoutParams ttlp = new android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER_VERTICAL | Gravity.LEFT);
        ttlp.leftMargin = dp(16);
        transportBar.addView(transportTimeLabel, ttlp);
        transportPlayBtn = new TextView(this);
        Ui.setIcon(transportPlayBtn, R.drawable.ic_play, text1Color(), 26);
        transportPlayBtn.setContentDescription(I18n.t(this, "Play", "\u05E0\u05D2\u05DF", "Reproducir", "Lire", "Abspielen"));
        transportPlayBtn.setBackground(Ui.ripple(this, 0, 24));
        transportPlayBtn.setOnClickListener(v -> togglePlay());
        transportBar.addView(transportPlayBtn, new android.widget.FrameLayout.LayoutParams(dp(48), dp(48), Gravity.CENTER));
        LinearLayout history = new LinearLayout(this);
        history.addView(Ui.plainIcon(this, R.drawable.ic_undo,
                I18n.t(this, "Undo", "\u05D1\u05D9\u05D8\u05D5\u05DC \u05E4\u05E2\u05D5\u05DC\u05D4", "Deshacer", "Annuler", "R\u00FCckg\u00E4ngig"), v -> undo()),
                new LinearLayout.LayoutParams(dp(44), dp(44)));
        history.addView(Ui.plainIcon(this, R.drawable.ic_redo,
                I18n.t(this, "Redo", "\u05D1\u05D9\u05E6\u05D5\u05E2 \u05D7\u05D5\u05D6\u05E8", "Rehacer", "R\u00E9tablir", "Wiederholen"), v -> redo()),
                new LinearLayout.LayoutParams(dp(44), dp(44)));
        android.widget.FrameLayout.LayoutParams hlp = new android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER_VERTICAL | Gravity.RIGHT);
        hlp.rightMargin = dp(6);
        transportBar.addView(history, hlp);
        root.addView(transportBar);

        // ---- Visual timeline (scrub + tap to edit) ----
        timeline = new TimelineView(this);
        root.addView(timeline, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(214)));
        timeline.setListener(new TimelineView.TimelineListener() {
            @Override
            public void onScrubStart() {
                if (preview != null && preview.isPlaying()) {
                    preview.pause();
                    syncPlayOverlay();
                }
            }

            @Override
            public void onAddMedia() {
                openMediaPicker();
            }

            @Override
            public void onAddAudio() {
                openAudioManager();
            }

            @Override
            public void onAddText() {
                textEditor.openTextEditor(null);
            }

            @Override
            public void onTransitionTap(Clip clip) {
                selectClip(clip.id);
                panels.showInlineTransition(clip);
            }

            @Override
            public void onSeek(long ms) {
                if (preview != null) {
                    preview.seekTo(ms);
                    syncPlayOverlay();
                }
            }

            @Override
            public void onClipTap(Clip c) {
                long now =
                        android.os.SystemClock.uptimeMillis();
                if (c.id.equals(lastTapClipId)
                        && now - lastTapTime < 400) {
                    // Double-tap: straight to the editor.
                    lastTapClipId = null;
                    clipEditor.openClipEditor(c);
                } else {
                    selectClip(c.id);
                }
                lastTapClipId = c.id;
                lastTapTime = now;
            }

            @Override
            public void onAudioTap(
                    com.novacut.mobile.models.AudioClip a) {
                long now =
                        android.os.SystemClock.uptimeMillis();
                if (a.id.equals(lastTapAudioId)
                        && now - lastTapAudioTime < 400) {
                    lastTapAudioId = null;
                    audioEditor.openAudioEditor(a);
                } else {
                    selectAudio(a.id);
                }
                lastTapAudioId = a.id;
                lastTapAudioTime = now;
            }

            @Override
            public void onTextTap(TextLayer t) {
                long now =
                        android.os.SystemClock.uptimeMillis();
                if (t.id.equals(lastTapTextId)
                        && now - lastTapTextTime < 400) {
                    lastTapTextId = null;
                    textEditor.openTextEditor(t);
                } else {
                    selectText(t.id);
                }
                lastTapTextId = t.id;
                lastTapTextTime = now;
            }

            @Override
            public void onShapeTap(com.novacut.mobile.models.ShapeLayer s) {
                long now = android.os.SystemClock.uptimeMillis();
                if (s.id.equals(lastTapShapeId) && now - lastTapShapeTime < 400) {
                    lastTapShapeId = null;
                    panels.openShapeEditor(s);
                } else {
                    selectShape(s.id);
                }
                lastTapShapeId = s.id;
                lastTapShapeTime = now;
            }

            @Override
            public void onBlockDragStart(Object target) {
                pushUndo();
                if (target instanceof Clip) {
                    selectClip(((Clip) target).id);
                } else if (target instanceof com.novacut
                        .mobile.models.AudioClip) {
                    selectAudio(
                            ((com.novacut.mobile.models
                                    .AudioClip) target)
                                    .id);
                } else if (target instanceof TextLayer) {
                    selectText(((TextLayer) target).id);
                } else if (target instanceof com.novacut.mobile.models.ShapeLayer) {
                    selectShape(((com.novacut.mobile.models.ShapeLayer) target).id);
                }
            }

            @Override
            public void onBlockDrag(Object target,
                                    int edge,
                                    long newStartMs,
                                    long newDurMs,
                                    long newSrcOffMs) {
                if (target instanceof Clip) {
                    Clip c = (Clip) target;
                    if (edge == 0) {
                        if (c.pip) {
                            c.startMs = Math.max(0,
                                    newStartMs);
                        }
                    } else if (edge > 0) {
                        long dur = Math.max(500,
                                newDurMs);
                        if ("video".equals(c.type)) {
                            long srcDur =
                                    cachedSrcDur(c.src);
                            if (srcDur > 0) {
                                dur = Math.min(dur,
                                        Math.max(500,
                                                srcDur
                                                        - c.srcStartMs));
                            }
                        }
                        c.durationMs = dur;
                        relayoutClips();
                    } else {
                        c.srcStartMs = Math.max(0,
                                newSrcOffMs);
                        c.durationMs = Math.max(500,
                                newDurMs);
                        relayoutClips();
                    }
                } else if (target instanceof com.novacut
                        .mobile.models.AudioClip) {
                    com.novacut.mobile.models.AudioClip
                            a = (com.novacut.mobile.models
                                    .AudioClip) target;
                    if (edge == 0) {
                        a.startMs = Math.max(0,
                                newStartMs);
                    } else {
                        a.durationMs = Math.max(500,
                                newDurMs);
                        if (edge < 0) {
                            a.startMs = Math.max(0,
                                    newStartMs);
                            a.srcOffsetMs = Math.max(0,
                                    newSrcOffMs);
                        }
                    }
                } else if (target instanceof TextLayer) {
                    TextLayer t = (TextLayer) target;
                    if (edge == 0) {
                        t.startMs = Math.max(0, newStartMs);
                    } else {
                        t.durationMs = Math.max(500, newDurMs);
                        if (edge < 0) {
                            t.startMs = Math.max(0, newStartMs);
                        }
                    }
                } else if (target instanceof com.novacut.mobile.models.ShapeLayer) {
                    com.novacut.mobile.models.ShapeLayer s = (com.novacut.mobile.models.ShapeLayer) target;
                    if (edge == 0) {
                        s.startMs = Math.max(0, newStartMs);
                    } else {
                        s.durationMs = Math.max(500, newDurMs);
                        if (edge < 0) {
                            s.startMs = Math.max(0, newStartMs);
                        }
                    }
                }
                if (timeline != null) {
                    timeline.setProject(project);
                }
                updateInfoLine();
                if (preview != null) {
                    preview.markAudioDirty();
                    preview.invalidate();
                }
            }

            @Override
            public void onBlockDragEnd() {
                store.save(project);
                refreshAll();
            }

            @Override
            public void onVideoReorder(Clip clip,
                                       long dropMs) {
                java.util.ArrayList<Clip> mains =
                        new java.util.ArrayList<>();
                for (Clip c : project.clips) {
                    if (c != null && !c.pip) {
                        mains.add(c);
                    }
                }
                mains.remove(clip);
                int idx = 0;
                for (int i = 0; i < mains.size(); i++) {
                    Clip c = mains.get(i);
                    if (dropMs
                            >= c.startMs
                                    + c.durationMs / 2) {
                        idx = i + 1;
                    }
                }
                project.clips.remove(clip);
                int insertAt = project.clips.size();
                int seen = 0;
                for (int i = 0;
                     i < project.clips.size(); i++) {
                    Clip c = project.clips.get(i);
                    if (c != null && !c.pip) {
                        if (seen == idx) {
                            insertAt = i;
                            break;
                        }
                        seen++;
                    }
                }
                project.clips.add(insertAt, clip);
                relayoutClips();
            }

            @Override
            public long probeNaturalMs(Object target) {
                if (target instanceof com.novacut.mobile
                        .models.AudioClip) {
                    return cachedSrcDur(
                            ((com.novacut.mobile.models
                                    .AudioClip) target)
                                    .src);
                }
                if (target instanceof Clip) {
                    return cachedSrcDur(
                            ((Clip) target).src);
                }
                return 0;
            }

            @Override
            public void onEmptyTap() {
                selectClip(null);
                selectAudio(null);
                selectText(null);
                selectShape(null);
            }
        });
        timeline.setTimeSource(preview);
        timeline.setProject(project);
        timeline.setThumbProvider(thumbs::frameFor);
        // ---- Tools: one edge-to-edge bar; panels open in the same place ----
        LinearLayout dockWrap = new LinearLayout(this);
        dockWrap.setBackgroundColor(ThemeHelper.surface(this));
        root.addView(dockWrap, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        CappedScrollView dockV = new CappedScrollView(this, dp(250));
        dockV.setVerticalScrollBarEnabled(false);
        dockV.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT));
        dockWrap.addView(dockV);
        android.widget.HorizontalScrollView dockScroll = new DockScroll(this);
        dockScroll.setHorizontalScrollBarEnabled(false);
        // Panels fill the dock's width (sliders need a real width); tool rows still scroll.
        dockScroll.setFillViewport(true);
        dockV.addView(dockScroll, new android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT));
        dock = new LinearLayout(this);
        dock.setOrientation(LinearLayout.HORIZONTAL);
        dock.setGravity(Gravity.CENTER_VERTICAL);
        dock.setPadding(dp(4), dp(6), dp(4), dp(6));
        dockScroll.addView(dock,
                new android.widget.FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT));

        refreshAll();

        return root;
    }

    // ---------------- Selection + dock ----------------

    private Clip selectedClip() {
        if (selectedClipId == null) return null;
        for (Clip c : project.clips) {
            if (c != null && selectedClipId.equals(c.id)) {
                return c;
            }
        }
        return null;
    }

    private void selectClip(String id) {
        selectedClipId = id;
        if (id != null) {
            selectedAudioId = null;
            selectedTextId = null;
            selectedShapeId = null;
        }
        if (preview != null) preview.setSelectedOverlay(selectedTextId, selectedShapeId);
        if (timeline != null) {
            timeline.setSelectedClipId(id);
            timeline.setSelectedAudioId(selectedAudioId);
            timeline.setSelectedTextId(selectedTextId);
            timeline.setSelectedShapeId(selectedShapeId);
        }
        refreshDock();
        if (id != null) vibrateTick();
    }

    private com.novacut.mobile.models.AudioClip selectedAudio() {
        if (selectedAudioId == null) return null;
        for (com.novacut.mobile.models.AudioClip a :
                project.audioTracks) {
            if (a != null
                    && selectedAudioId.equals(a.id)) {
                return a;
            }
        }
        return null;
    }

    void selectAudio(String id) {
        selectedAudioId = id;
        if (id != null) {
            selectedClipId = null;
            selectedTextId = null;
            selectedShapeId = null;
        }
        if (preview != null) preview.setSelectedOverlay(selectedTextId, selectedShapeId);
        if (timeline != null) {
            timeline.setSelectedAudioId(id);
            timeline.setSelectedClipId(selectedClipId);
            timeline.setSelectedTextId(selectedTextId);
            timeline.setSelectedShapeId(selectedShapeId);
        }
        refreshDock();
        if (id != null) vibrateTick();
    }

    private TextLayer selectedText() {
        if (selectedTextId == null) return null;
        for (TextLayer t : project.textLayers) {
            if (t != null
                    && selectedTextId.equals(t.id)) {
                return t;
            }
        }
        return null;
    }

    void selectText(String id) {
        selectedTextId = id;
        if (id != null) {
            selectedClipId = null;
            selectedAudioId = null;
            selectedShapeId = null;
        }
        if (preview != null) preview.setSelectedOverlay(selectedTextId, selectedShapeId);
        if (timeline != null) {
            timeline.setSelectedTextId(id);
            timeline.setSelectedClipId(selectedClipId);
            timeline.setSelectedAudioId(selectedAudioId);
            timeline.setSelectedShapeId(selectedShapeId);
        }
        refreshDock();
        if (id != null) vibrateTick();
    }

    private com.novacut.mobile.models.ShapeLayer selectedShape() {
        if (selectedShapeId == null || project.shapes == null) return null;
        for (com.novacut.mobile.models.ShapeLayer s : project.shapes) {
            if (s != null && selectedShapeId.equals(s.id)) return s;
        }
        return null;
    }

    void selectShape(String id) {
        selectedShapeId = id;
        if (id != null) {
            selectedClipId = null;
            selectedAudioId = null;
            selectedTextId = null;
        }
        if (preview != null) preview.setSelectedOverlay(selectedTextId, selectedShapeId);
        if (timeline != null) {
            timeline.setSelectedShapeId(id);
            timeline.setSelectedClipId(selectedClipId);
            timeline.setSelectedAudioId(selectedAudioId);
            timeline.setSelectedTextId(selectedTextId);
        }
        refreshDock();
        if (id != null) vibrateTick();
    }

    String audioTitle(
            com.novacut.mobile.models.AudioClip a) {
        if (a.name != null && !a.name.isEmpty()) {
            return a.name;
        }
        if ("music".equals(a.type)) return "Music";
        if ("voice".equals(a.type)) return tr("Voiceover");
        if ("tts".equals(a.type)) return tr("Voice");
        if ("sfx".equals(a.type)) return I18n.t(this, "Sound Effects (SFX)", "\u05D0\u05E4\u05E7\u05D8\u05D9\u05DD \u05E7\u05D5\u05DC\u05D9\u05D9\u05DD", "Efectos de Sonido", "Effets Sonores", "Soundeffekte");
        return "Audio";
    }

    /** Subtle haptic tick on selection. */
    void vibrateTick() {
        try {
            android.os.Vibrator v =
                    (android.os.Vibrator) getSystemService(
                            VIBRATOR_SERVICE);
            if (v == null || !v.hasVibrator()) return;
            if (android.os.Build.VERSION.SDK_INT >= 26) {
                v.vibrate(android.os.VibrationEffect
                        .createOneShot(15,
                                android.os.VibrationEffect
                                        .DEFAULT_AMPLITUDE));
            } else {
                v.vibrate(15);
            }
        } catch (Exception ignored) {
        }
    }

    private void refreshDock() {
        inlinePanelOpen = false;
        if (dock == null) return;
        dock.removeAllViews();
        com.novacut.mobile.models.ShapeLayer ssel = selectedShape();
        if (ssel != null) {
            panels.showInlineShapeToolbar(ssel);
            return;
        }
        TextLayer tsel = selectedText();
        if (tsel != null) {
            panels.showInlineTextToolbar(tsel);
            return;
        }
        com.novacut.mobile.models.AudioClip asel =
                selectedAudio();
        if (asel != null) {
            panels.showInlineAudioToolbar(asel);
            return;
        }
        Clip sel = selectedClip();
        if (sel == null) {
            dock.addView(makeTool(R.drawable.ic_magic,
                    I18n.t(this, "Magic", "\u05E7\u05E1\u05DD", "Magia", "Magie", "Magie"), 0xFFFF4F9A,
                    () -> openMagicEdit()));
            dock.addView(makeTool(R.drawable.ic_media,
                    getString(R.string.dock_media), BRAND,
                    () -> openMediaPicker()));
            dock.addView(makeTool(R.drawable.ic_scenes,
                    I18n.t(this, "Scenes", "\u05E1\u05E6\u05E0\u05D5\u05EA", "Escenas", "Sc\u00E8nes", "Szenen"), 0xFFFF6B35,
                    () -> openStudioScenePicker()));
            dock.addView(makeTool(R.drawable.ic_audio,
                    getString(R.string.dock_audio), 0xFF10B981,
                    () -> openAudioManager()));
            dock.addView(makeTool(R.drawable.ic_text,
                    getString(R.string.dock_text), 0xFF06B6D4,
                    () -> textEditor.openTextEditor(null)));
            dock.addView(makeTool(R.drawable.ic_shapes,
                    I18n.t(this, "Shapes", "\u05E6\u05D5\u05E8\u05D5\u05EA", "Formas", "Formes", "Formen"), 0xFF8B5CF6,
                    () -> openShapePicker()));
            dock.addView(makeTool(R.drawable.ic_sticker,
                    I18n.t(this, "Stickers", "\u05DE\u05D3\u05D1\u05E7\u05D5\u05EA", "Stickers", "Stickers", "Sticker"), 0xFFF59E0B,
                    () -> openStickerPicker()));
            dock.addView(makeTool(R.drawable.ic_brand,
                    getString(R.string.menu_brand_it), 0xFFEC4899,
                    () -> brand.applyBrandKit()));
            dock.addView(makeTool(R.drawable.ic_ratio,
                    I18n.t(this, "Format", "\u05E4\u05D5\u05E8\u05DE\u05D8", "Formato", "Format", "Format"), 0xFF38BDF8,
                    () -> openRatioDialog()));
            dock.addView(makeTool(R.drawable.ic_more,
                    getString(R.string.dock_more), text2Color(),
                    () -> openMoreSheet()));
        } else {
            panels.showInlineClipToolbar(sel);
        }
    }

    /** Studio Scene Picker: 1-tap animated procedural scenes (no external file needed). */
    private void openStudioScenePicker() {
        final String[] sceneNames = {
                "\uD83C\uDF03 Cyber Neon City",
                "\uD83C\uDF05 Sunset Golden Waves",
                "\uD83C\uDF0C Northern Aurora Sky",
                "\uD83D\uDCBB Synthwave Matrix Grid",
                "\u2728 Luxury Gold Bokeh"
        };
        final String[] sceneDescs = {
                I18n.t(this, "Animated Indigo & Magenta Orbs", "\u05D0\u05E0\u05D9\u05DE\u05E6\u05D9\u05D9\u05EA \u05E0\u05D9\u05D0\u05D5\u05DF \u05E1\u05D2\u05D5\u05DC-\u05DB\u05D7\u05D5\u05DC"),
                I18n.t(this, "Warm Orange & Rose Cinema Glow", "\u05D6\u05D5\u05D4\u05E8 \u05E9\u05E7\u05D9\u05E2\u05D4 \u05D7\u05DD \u05D5\u05E7\u05D5\u05DC\u05E0\u05D5\u05E2\u05D9"),
                I18n.t(this, "Emerald & Deep Teal Lights", "\u05D6\u05D5\u05D4\u05E8 \u05E6\u05E4\u05D5\u05E0\u05D9 \u05D1\u05D2\u05D5\u05D5\u05E0\u05D9 \u05D8\u05D5\u05E8\u05E7\u05D9\u05D6"),
                I18n.t(this, "Deep Cybernetic Scanline Grid", "\u05E8\u05E9\u05EA \u05E1\u05D9\u05D9\u05D1\u05E8 \u05D3\u05D9\u05E0\u05DE\u05D9\u05EA"),
                I18n.t(this, "Warm Luxury Gold Highlights", "\u05E8\u05E7\u05E2 \u05D9\u05D5\u05E7\u05E8\u05EA\u05D9 \u05D1\u05D2\u05D5\u05D5\u05E0\u05D9 \u05D6\u05D4\u05D1")
        };
        final String[] sceneCodes = {
                "scene:neon", "scene:sunset", "scene:aurora", "scene:cyber", "scene:gold"
        };
        openChoiceSheet(I18n.t(this, "Add Animated Studio Scene", "\u05D4\u05D5\u05E1\u05E3 \u05E1\u05E6\u05E0\u05EA \u05D0\u05D5\u05DC\u05E4\u05DF \u05DE\u05D5\u05E0\u05E4\u05E9\u05EA", "A\u00F1adir Escena Animada", "Ajouter Sc\u00E8ne Anim\u00E9e", "Animierte Szene hinzuf\u00FCgen"),
                R.drawable.ic_star, sceneNames, sceneDescs,
                which -> {
                    pushUndo();
                    Clip c = new Clip();
                    c.type = "scene";
                    c.src = sceneCodes[which];
                    c.name = sceneNames[which].substring(2).trim();
                    c.durationMs = 3500;
                    c.transitionIn = project.clips.isEmpty() ? "none" : "fade";
                    c.transitionMs = 600;
                    project.appendClip(c);
                    store.save(project);
                    refreshAll();
                    selectClip(c.id);
                    toast(c.name + " \u2713");
                });
    }

    String currentRatioLabel() {
        if (project == null) return "9:16";
        if (project.outW == 1920 && project.outH == 1080) return "16:9";
        if (project.outW == 1080 && project.outH == 1080) return "1:1";
        if (project.outW == 1080 && project.outH == 1350) return "4:5";
        return "9:16";
    }

    /** One icon+label tool button for the dock with a soft tinted squircle badge. */
    LinearLayout makeTool(int iconRes, String label, int ignoredColor, Runnable onTap) {
        LinearLayout b = new LinearLayout(this);
        b.setOrientation(LinearLayout.VERTICAL);
        b.setGravity(Gravity.CENTER);
        b.setLayoutParams(new LinearLayout.LayoutParams(dp(70), dp(62)));
        b.setBackground(Ui.ripple(this, 0, 12));
        b.setContentDescription(tr(label));
        ImageView iv = new ImageView(this);
        // One accent only: Magic is the single highlighted tool.
        iv.setImageDrawable(Ui.icon(this, iconRes, iconRes == R.drawable.ic_magic ? BRAND : text1Color(), 23));
        b.addView(iv, new LinearLayout.LayoutParams(dp(26), dp(26)));
        TextView tv = new TextView(this);
        tv.setText(tr(label));
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        tv.setTextColor(ThemeHelper.isLight(this) ? 0xFF3A3A42 : 0xFFC9C9D0);
        tv.setGravity(Gravity.CENTER);
        tv.setSingleLine(true);
        tv.setEllipsize(android.text.TextUtils.TruncateAt.END);
        tv.setPadding(0, dp(6), 0, 0);
        b.addView(tv);
        b.setOnClickListener(v -> onTap.run());
        return b;
    }

    /** Starts a tool row for the selected item: a way back, then its tools side by side. */
    LinearLayout toolRow() {
        inlinePanelOpen = false;
        dock.removeAllViews();
        android.widget.ImageView up = Ui.plainIcon(this, R.drawable.ic_back, getString(R.string.action_back), v -> clearSelection());
        up.setBackground(ThemeHelper.rounded(chipBgColor(), dp(12), 0, 0));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(34), dp(54));
        lp.setMarginStart(dp(6));
        lp.setMarginEnd(dp(4));
        dock.addView(up, lp);
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        dock.addView(row);
        return row;
    }

    private void clearSelection() {
        selectedClipId = null;
        selectedAudioId = null;
        selectedTextId = null;
        selectShape(null);
    }

    /** Main (accent) or quiet button with an icon. */
    private TextView pillButton(String label, int icon, boolean main, Runnable onTap) {
        TextView t = new TextView(this);
        int fg = main ? ThemeHelper.onAccent() : text1Color();
        t.setText(label);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        t.setTypeface(ThemeHelper.medium());
        t.setTextColor(fg);
        Ui.leadingIcon(t, icon, fg, 18);
        t.setGravity(Gravity.CENTER_VERTICAL);
        t.setPadding(dp(18), dp(12), dp(20), dp(12));
        t.setBackground(Ui.ripple(this, main ? BRAND : chipBgColor(), 12));
        t.setOnClickListener(v -> onTap.run());
        return t;
    }

    void splitSelected() {
        Clip c = selectedClip();
        if (c == null) return;
        long at = preview != null ? preview.getTimeMs() : 0;
        long local = at - c.startMs;
        if (local <= 200 || local >= c.durationMs - 200) {
            local = c.durationMs / 2;
        }
        splitClip(c, local);
        selectClip(null);
    }

    void duplicateSelected() {
        Clip c = selectedClip();
        if (c == null) return;
        pushUndo();
        Clip s = copyClip(c);
        int idx = project.clips.indexOf(c);
        project.clips.add(idx + 1, s);
        relayoutClips();
        store.save(project);
        refreshAll();
        selectClip(s.id);
        toast(I18n.t(this, "Duplicated", "\u05E9\u05D5\u05DB\u05E4\u05DC", "Duplicado", "Dupliqu\u00E9", "Dupliziert"));
    }

    /**
     * Trims silence from start/end of selected audio.
     * Analyzes the decoded PCM for quiet regions.
     */
    void trimSilence(
            com.novacut.mobile.models.AudioClip ac) {
        if (ac == null || ac.src == null) return;
        toast("Analyzing audio...");
        new Thread(() -> {
            try {
                com.novacut.mobile.export.AudioMixer.Decoded
                        d = new com.novacut.mobile.export
                                .AudioMixer()
                                .decodeRange(ac.src, 0,
                                        Long.MAX_VALUE);
                if (d == null || d.pcm == null
                        || d.pcm.length == 0) {
                    runOnUiThread(() -> toast(
                            "Could not analyze"));
                    return;
                }
                short[] pcm = d.pcm;
                int ch = Math.max(1, d.channels);
                int frames = pcm.length / ch;
                int rate = d.rate > 0 ? d.rate : 44100;
                // Threshold: -40dB ~ 327
                int thresh = 327;
                int winFrames = rate / 10; // 100ms windows
                int firstAudible = -1;
                int lastAudible = -1;
                for (int w = 0; w * winFrames < frames;
                     w++) {
                    int start = w * winFrames;
                    int end = Math.min(frames,
                            start + winFrames);
                    int peak = 0;
                    for (int f = start; f < end; f++) {
                        for (int c = 0; c < ch; c++) {
                            int v = Math.abs(
                                    pcm[f * ch + c]);
                            if (v > peak) peak = v;
                        }
                    }
                    if (peak > thresh) {
                        if (firstAudible < 0)
                            firstAudible = start;
                        lastAudible = end;
                    }
                }
                if (firstAudible < 0) {
                    runOnUiThread(() -> toast(
                            "All silence"));
                    return;
                }
                long trimStartMs =
                        (firstAudible * 1000L) / rate;
                long trimEndMs =
                        (lastAudible * 1000L) / rate;
                long newDur = trimEndMs - trimStartMs;
                if (newDur <= 0) {
                    runOnUiThread(() -> toast(
                            "Nothing to trim"));
                    return;
                }
                runOnUiThread(() -> {
                    pushUndo();
                    ac.srcOffsetMs += trimStartMs;
                    ac.durationMs = newDur;
                    store.save(project);
                    refreshAll();
                    toast("Trimmed silence");
                });
            } catch (Exception e) {
                runOnUiThread(() -> toast(
                        "Analysis failed"));
            }
        }).start();
    }

    /** Split the selected audio clip at the playhead. */
    void splitAudioSelected() {
        com.novacut.mobile.models.AudioClip a =
                selectedAudio();
        if (a == null) return;
        long at = preview != null
                ? preview.getTimeMs() : 0;
        long dur = a.durationMs > 0 ? a.durationMs
                : cachedSrcDur(a.src);
        if (dur <= 1000) {
            toast("Cannot split this clip");
            return;
        }
        long local = at - a.startMs;
        if (local <= 500 || local >= dur - 500) {
            local = dur / 2;
        }
        pushUndo();
        com.novacut.mobile.models.AudioClip b =
                new com.novacut.mobile.models.AudioClip();
        b.id = java.util.UUID.randomUUID().toString();
        b.type = a.type;
        b.src = a.src;
        b.name = a.name;
        b.startMs = a.startMs + local;
        b.durationMs = dur - local;
        b.srcOffsetMs = a.srcOffsetMs + local;
        b.volume = a.volume;
        b.muted = a.muted;
        b.fadeInMs = 0;
        b.fadeOutMs = a.fadeOutMs;
        a.durationMs = local;
        a.fadeOutMs = 0;
        int idx = project.audioTracks.indexOf(a);
        project.audioTracks.add(idx + 1, b);
        store.save(project);
        refreshAll();
        selectAudio(b.id);
        toast("Split");
    }

    /** Duplicate the selected audio clip right after it. */
    void duplicateAudioSelected() {
        com.novacut.mobile.models.AudioClip a =
                selectedAudio();
        if (a == null) return;
        pushUndo();
        com.novacut.mobile.models.AudioClip b =
                new com.novacut.mobile.models.AudioClip();
        b.id = java.util.UUID.randomUUID().toString();
        b.type = a.type;
        b.src = a.src;
        b.name = a.name;
        long dur = a.durationMs > 0 ? a.durationMs
                : cachedSrcDur(a.src);
        b.startMs = a.startMs
                + (dur > 0 ? dur : 5000);
        b.durationMs = a.durationMs;
        b.srcOffsetMs = a.srcOffsetMs;
        b.volume = a.volume;
        b.muted = a.muted;
        b.fadeInMs = a.fadeInMs;
        b.fadeOutMs = a.fadeOutMs;
        int idx = project.audioTracks.indexOf(a);
        project.audioTracks.add(idx + 1, b);
        store.save(project);
        refreshAll();
        selectAudio(b.id);
        toast(I18n.t(this, "Duplicated", "\u05E9\u05D5\u05DB\u05E4\u05DC", "Duplicado", "Dupliqu\u00E9", "Dupliziert"));
    }

    void deleteSelected() {
        Clip c = selectedClip();
        if (c == null) return;
        pushUndo();
        project.clips.remove(c);
        relayoutClips();
        store.save(project);
        selectClip(null);
        refreshAll();
    }

    void updateInfoLine() {
        updateTransportTime();
        if (infoLabel == null) return;
        StringBuilder sb = new StringBuilder();
        sb.append(formatDuration(project.videoDurationMs()));
        sb.append("  \u00B7  ").append(project.clips.size()).append(" ")
                .append(I18n.t(this, "clips", "\u05E7\u05DC\u05D9\u05E4\u05D9\u05DD", "clips", "clips", "Clips"));
        if (!project.audioTracks.isEmpty()) {
            sb.append("  \u00B7  ").append(project.audioTracks.size()).append(" ")
                    .append(getString(R.string.dock_audio));
        }
        if (!project.textLayers.isEmpty()) {
            sb.append("  \u00B7  ").append(project.textLayers.size()).append(" ")
                    .append(getString(R.string.dock_text));
        }
        if (project.shapes != null && !project.shapes.isEmpty()) {
            sb.append("  \u00B7  ").append(project.shapes.size()).append(" ")
                    .append(I18n.t(this, "shapes", "\u05E6\u05D5\u05E8\u05D5\u05EA", "formas", "formes", "Formen"));
        }
        infoLabel.setText(sb.toString());
    }

    /** Full UI refresh: timeline, info, dock, preview frame. */
    void refreshAll() {
        if (timeline != null) {
            timeline.setProject(project);
            if (selectedClipId != null
                    && selectedClip() == null) {
                selectedClipId = null;
            }
            if (selectedAudioId != null
                    && selectedAudio() == null) {
                selectedAudioId = null;
            }
            if (selectedTextId != null
                    && selectedText() == null) {
                selectedTextId = null;
            }
            timeline.setSelectedClipId(selectedClipId);
            timeline.setSelectedAudioId(selectedAudioId);
            timeline.setSelectedTextId(selectedTextId);
        }
        updateInfoLine();
        refreshDock();
        if (preview != null) {
            preview.updateProject(project);
        }
        if (emptyState != null) {
            emptyState.setVisibility(project.clips.isEmpty()
                    ? LinearLayout.VISIBLE : LinearLayout.GONE);
        }
        if (preview != null) preview.invalidate();
    }

    // ---------------- Manager sheets ----------------



    /** Small icon+label tool button for manager sheets. */
    private LinearLayout makeSheetIconTool(int iconRes,
                                           String label,
                                           int iconColor,
                                           Runnable onTap) {
        LinearLayout b = new LinearLayout(this);
        b.setOrientation(LinearLayout.VERTICAL);
        b.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams blp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        b.setLayoutParams(blp);
        b.setPadding(0, dp(8), 0, dp(8));
        b.setClickable(true);
        b.setFocusable(true);

        ImageView iv = new ImageView(this);
        iv.setImageResource(iconRes);
        iv.setColorFilter(iconColor,
                android.graphics.PorterDuff.Mode.SRC_IN);
        int ics = dp(26);
        iv.setLayoutParams(new LinearLayout.LayoutParams(
                ics, ics));
        b.addView(iv);

        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        tv.setTextColor(text1Color());
        tv.setGravity(Gravity.CENTER);
        tv.setPadding(0, dp(4), 0, 0);
        b.addView(tv);

        b.setOnClickListener(v -> onTap.run());
        return b;
    }

    private void openAudioManager() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(16);
        root.setPadding(pad, dp(4), pad, 0);

        LinearLayout tools = new LinearLayout(this);
        tools.setOrientation(LinearLayout.HORIZONTAL);
        tools.setGravity(Gravity.CENTER_VERTICAL);
        tools.setPadding(0, 0, 0, dp(10));
        root.addView(tools);
        tools.addView(makeSheetIconTool(
                R.drawable.ic_add, I18n.t(this, "Import", "\u05D9\u05D9\u05D1\u05D5\u05D0", "Importar", "Importer", "Importieren"), BRAND,
                () -> openAudioPicker()));
        LinearLayout recTool = makeSheetIconTool(
                R.drawable.ic_mic,
                voiceRecorder.isRecording() ? tr("Stop")
                        : "Record",
                0xFFEF4444, () -> toggleVoiceRecord());
        tools.addView(recTool);
        tools.addView(makeSheetIconTool(
                R.drawable.ic_sfx, "SFX", text1Color(),
                () -> openSfxDialog()));
        tools.addView(makeSheetIconTool(
                R.drawable.ic_tts, "TTS", text1Color(),
                () -> openTtsDialog()));
        tools.addView(makeSheetIconTool(
                R.drawable.ic_audio, "Music", text1Color(),
                () -> openMusicDialog()));
        tools.addView(makeSheetIconTool(
                R.drawable.ic_fit, I18n.t(this, "Fit video", "\u05D4\u05EA\u05D0\u05DD \u05D5\u05D9\u05D3\u05D0\u05D5", "Ajustar video", "Ajuster vid\u00E9o", "Video anpassen"),
                text1Color(), () -> fitClipsToAudio()));
        // Keep the record button reference for the
        // Stop/Record label toggle.
        recordBtn = (TextView) recTool.getChildAt(1);

        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        if (project.audioTracks.isEmpty()) {
            TextView hint = new TextView(this);
            hint.setText(
                    I18n.t(this, "No audio yet. Import, record or generate some.", "\u05D0\u05D9\u05DF \u05E9\u05DE\u05E2 \u05E2\u05D3\u05D9\u05D9\u05DF. \u05D9\u05D9\u05D1\u05D0, \u05D4\u05E7\u05DC\u05D8 \u05D0\u05D5 \u05E6\u05D5\u05E8 \u05DE\u05D5\u05D6\u05D9\u05E7\u05D4.", "Sin audio a\u00FAn. Importa, graba o genera.", "Aucun audio. Importez, enregistrez ou g\u00E9n\u00E9rez.", "Noch kein Audio. Importieren, aufnehmen oder generieren."));
            hint.setTextColor(text2Color());
            hint.setGravity(Gravity.CENTER);
            hint.setPadding(0, dp(20), 0, dp(20));
            list.addView(hint);
        }
        for (com.novacut.mobile.models.AudioClip a :
                project.audioTracks) {
            final com.novacut.mobile.models.AudioClip fa =
                    a;
            LinearLayout row = buildAudioRow(a);
            row.setOnClickListener(v -> {
                if (audioSheet != null) {
                    audioSheet.dismiss();
                }
                audioEditor.openAudioEditor(fa);
            });
            list.addView(row);
        }
        ScrollView sv = new ScrollView(this);
        sv.addView(list);
        root.addView(sv, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(340)));

        audioSheet = new AlertDialog.Builder(this)
                .setTitle(tr("Audio"))
                .setView(root)
                .setPositiveButton(tr("Done"), null)
                .show();
    }

    void refreshAudioSheet() {
        if (audioSheet != null && audioSheet.isShowing()) {
            audioSheet.dismiss();
            openAudioManager();
        }
    }

    private void openTextManager() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(16);
        root.setPadding(pad, dp(4), pad, 0);

        LinearLayout tools = new LinearLayout(this);
        tools.setOrientation(LinearLayout.HORIZONTAL);
        tools.setGravity(Gravity.CENTER_VERTICAL);
        tools.setPadding(0, 0, 0, dp(10));
        root.addView(tools);
        tools.addView(makeSheetIconTool(
                R.drawable.ic_text, I18n.t(this, "Add Text", "\u05D4\u05D5\u05E1\u05E3 \u05D8\u05E7\u05E1\u05D8", "A\u00F1adir Texto", "Ajouter Texte", "Text hinzuf\u00FCgen"), BRAND,
                () -> textEditor.openTextEditor(null)));
        tools.addView(makeSheetIconTool(
                R.drawable.ic_tts, I18n.t(this, "Captions", "\u05DB\u05EA\u05D5\u05D1\u05D9\u05D5\u05EA", "Subt\u00EDtulos", "Sous-titres", "Untertitel"),
                text1Color(), () -> openCaptionAdder()));
        tools.addView(makeSheetIconTool(
                R.drawable.ic_text, I18n.t(this, "Lower Third", "\u05DB\u05D5\u05EA\u05E8\u05EA \u05EA\u05D7\u05EA\u05D5\u05E0\u05D4", "Tercio Inferior", "Bandeau Titre", "Bauchbinde"),
                BRAND, () -> addLowerThird()));
        tools.addView(makeSheetIconTool(
                R.drawable.ic_add, I18n.t(this, "Shape", "\u05E6\u05D5\u05E8\u05D4", "Forma", "Forme", "Form"),
                0xFF22C55E, () -> openShapePicker()));
        tools.addView(makeSheetIconTool(
                R.drawable.ic_text, I18n.t(this, "Sticker", "\u05DE\u05D3\u05D1\u05E7\u05D4", "Sticker", "Autocollant", "Sticker"),
                0xFFFFD700, () -> openStickerPicker()));

        // Style presets
        TextView styleLabel = new TextView(this);
        styleLabel.setText(getString(R.string.caption_styles));
        styleLabel.setTextColor(text2Color());
        styleLabel.setPadding(0, dp(4), 0, dp(4));
        root.addView(styleLabel);
        LinearLayout styleRow = new LinearLayout(this);
        styleRow.setOrientation(LinearLayout.HORIZONTAL);
        root.addView(styleRow);
        String[] styleNames = {"Classic", "Bold", "Outline",
                "Highlight"};
        int[][] styleVals = {
                {0xFFFFFFFF, 0xFF000000, 0}, // white on black
                {0xFFFFD700, 0xFF000000, 1}, // gold bold
                {0xFFFFFFFF, 0x00000000, 2}, // white outline
                {0xFF000000, 0xFFFFFF00, 0}, // black on yellow
        };
        for (int i = 0; i < styleNames.length; i++) {
            final int fi = i;
            TextView chip = makeChip(styleNames[i], false);
            LinearLayout.LayoutParams slp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            if (i > 0) slp.setMarginStart(dp(8));
            chip.setLayoutParams(slp);
            chip.setOnClickListener(v -> {
                // Apply to new captions via a stored pref
                getSharedPreferences("caption_style",
                        MODE_PRIVATE).edit()
                        .putInt("textColor",
                                styleVals[fi][0])
                        .putInt("bgColor",
                                styleVals[fi][1])
                        .putInt("style",
                                styleVals[fi][2])
                        .apply();
                for (int j = 0;
                     j < styleRow.getChildCount(); j++) {
                    styleChip((TextView) styleRow
                            .getChildAt(j), j == fi);
                }
                toast("Style: " + styleNames[fi]);
            });
            styleRow.addView(chip);
        }

        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        if (project.textLayers.isEmpty()) {
            TextView hint = new TextView(this);
            hint.setText(getString(R.string.no_text));
            hint.setTextColor(text2Color());
            hint.setGravity(Gravity.CENTER);
            hint.setPadding(0, dp(20), 0, dp(20));
            list.addView(hint);
        }
        for (TextLayer t : project.textLayers) {
            list.addView(buildTextRow(t));
        }
        ScrollView sv = new ScrollView(this);
        sv.addView(list);
        root.addView(sv, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(340)));

        textSheet = new AlertDialog.Builder(this)
                .setTitle(tr("Text"))
                .setView(root)
                .setPositiveButton(tr("Done"), null)
                .show();
    }

    void refreshTextSheet() {
        if (textSheet != null && textSheet.isShowing()) {
            textSheet.dismiss();
            openTextManager();
        }
    }

    private void openMoreSheet() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);

        Object[][] items = {
                {R.drawable.ic_grid, I18n.t(this, "Grid", "\u05E8\u05E9\u05EA", "Gu\u00EDa", "Grille", "Raster"), (Runnable) () -> preview.toggleSafeGrid()},
                {R.drawable.ic_compare, I18n.t(this, "Compare", "\u05D4\u05E9\u05D5\u05D5\u05D0\u05D4", "Comparar", "Comparer", "Vergleich"), (Runnable) () -> {
                    if (preview.toggleAbCompareMode()) {
                        toast(I18n.t(this, "Drag the line to compare before and after",
                                "\u05D2\u05E8\u05E8\u05D5 \u05D0\u05EA \u05D4\u05E7\u05D5 \u05DB\u05D3\u05D9 \u05DC\u05D4\u05E9\u05D5\u05D5\u05EA \u05DC\u05E4\u05E0\u05D9 \u05D5\u05D0\u05D7\u05E8\u05D9",
                                "Arrastra la l\u00EDnea para comparar", "Glissez la ligne pour comparer", "Linie ziehen zum Vergleichen"));
                    }
                }},
                {R.drawable.ic_loop, I18n.t(this, "Loop", "\u05DC\u05D5\u05DC\u05D0\u05D4", "Bucle", "Boucle", "Schleife"), (Runnable) () -> toast(preview.toggleLoopPlayback()
                        ? I18n.t(this, "Loop playback on", "\u05E0\u05D9\u05D2\u05D5\u05DF \u05D1\u05DC\u05D5\u05DC\u05D0\u05D4 \u05E4\u05E2\u05D9\u05DC", "Bucle activado", "Boucle activ\u00E9e", "Schleife an")
                        : I18n.t(this, "Loop playback off", "\u05E0\u05D9\u05D2\u05D5\u05DF \u05D1\u05DC\u05D5\u05DC\u05D0\u05D4 \u05DB\u05D1\u05D5\u05D9", "Bucle desactivado", "Boucle d\u00E9sactiv\u00E9e", "Schleife aus"))},
                {R.drawable.ic_flag, I18n.t(this, "Marker", "\u05E1\u05D9\u05DE\u05E0\u05D9\u05D4", "Marcador", "Marqueur", "Marker"), (Runnable) () -> addMarker()},
                {R.drawable.ic_brand, getString(R.string.menu_brand_it), (Runnable) () -> brand.applyBrandKit()},
                {R.drawable.ic_edit, getString(R.string.menu_my_branding), (Runnable) () -> brand.openBrandingEditor(false)},
                {R.drawable.ic_split, getString(R.string.menu_before_after), (Runnable) () -> brand.applyBeforeAfter()},
                {R.drawable.ic_text, I18n.t(this, "Text layers", "\u05E9\u05DB\u05D1\u05D5\u05EA \u05D8\u05E7\u05E1\u05D8", "Capas de texto", "Calques texte", "Textebenen"), (Runnable) () -> openTextManager()},
                {R.drawable.ic_backup, getString(R.string.menu_backup), (Runnable) () -> openBackupDialog()},
                {R.drawable.ic_history, I18n.t(this, "History", "\u05D4\u05D9\u05E1\u05D8\u05D5\u05E8\u05D9\u05D4", "Historial", "Historique", "Verlauf"), (Runnable) () -> exports.showExportHistory()},
                {R.drawable.ic_language, getString(R.string.menu_language), (Runnable) () -> openLanguagePicker()},
        };
        int cols = 4;
        int rows = (items.length + cols - 1) / cols;
        for (int r = 0; r < rows; r++) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setPadding(0, 0, 0, dp(6));
            root.addView(row);
            for (int c = 0; c < cols; c++) {
                int i = r * cols + c;
                if (i >= items.length) break;
                final int fi = i;
                LinearLayout tool = makeTool(
                        (Integer) items[i][0], (String) items[i][1], 0,
                        () -> {
                        });
                // Dismiss first, then run (dialogs stack).
                tool.setOnClickListener(v -> {
                    if (moreSheet != null) {
                        moreSheet.dismiss();
                    }
                    ((Runnable) items[fi][2]).run();
                });
                row.addView(tool, new LinearLayout.LayoutParams(0, dp(74), 1f));
            }
            // Keep the last row aligned with the ones above.
            for (int c = Math.min(cols, items.length - r * cols); c < cols; c++) {
                row.addView(new View(this), new LinearLayout.LayoutParams(0, 1, 1f));
            }
        }

        Sheet sh = openBottomSheet(tr("More"));
        sh.body.addView(root);
        moreSheet = sh.dialog;
        sh.dialog.show();
    }

    /**
     * One-tap end-to-end self-test: a synthetic project (color
     * clips + generated tone) goes through the real export
     * pipeline and the output is verified with MediaExtractor.
     * Shows a PASS/FAIL report, no user media needed.
     */
    private void runSelfTest() {
        if (exporting) {
            toast("Export already running");
            return;
        }
        exporting = true;

        StudioProgress pd = new StudioProgress(this);
        pd.setTitle(tr("Self-Test"));
        pd.setMessage(tr("Building synthetic project..."));
        pd.setProgressStyle(StudioProgress.STYLE_HORIZONTAL);
        pd.setMax(100);
        pd.setCancelable(false);
        pd.show();

        new Thread(() -> {
            com.novacut.mobile.export.SelfTest.Report rep =
                    null;
            String error = null;
            try {
                rep = com.novacut.mobile.export.SelfTest.run(
                        EditorActivity.this,
                        (stage, f) -> runOnUiThread(() -> {
                            pd.setMessage(stage);
                            pd.setProgress(
                                    Math.round(f * 100));
                        }));
            } catch (Exception e) {
                error = e.getClass().getSimpleName() + ": "
                        + e.getMessage();
                android.util.Log.w("NovaCutSelfTest",
                        "self-test failed", e);
            }
            final com.novacut.mobile.export.SelfTest.Report fr =
                    rep;
            final String fe = error;
            runOnUiThread(() -> {
                exporting = false;
                try {
                    pd.dismiss();
                } catch (Exception ignored) {
                }
                AlertDialog.Builder b = new AlertDialog.Builder(
                        EditorActivity.this);
                b.setTitle(fr != null && fr.passed()
                        ? tr("Self-Test PASSED")
                        : tr("Self-Test FAILED"));
                b.setMessage(fr != null ? fr.text()
                        : tr("Error: " + fe));
                b.setPositiveButton("OK", null);
                b.show();
            });
        }).start();
    }

    void refreshClips() {
        refreshAll();
    }

    private LinearLayout buildTextRow(TextLayer t) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setBackground(cardBackground());
        int pad = dp(14);
        row.setPadding(pad, dp(10), pad, dp(10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(10);
        row.setLayoutParams(lp);

        LinearLayout info = new LinearLayout(this);
        info.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams infoLp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        info.setLayoutParams(infoLp);
        row.addView(info);

        TextView label = new TextView(this);
        String snippet = t.text != null ? t.text : "";
        if (snippet.length() > 28) {
            snippet = snippet.substring(0, 28) + "...";
        }
        snippet = snippet.replace("\n", " ");
        label.setText("[" + tr("Text") + "] " + snippet);
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        label.setTextColor(text1Color());
        label.setSingleLine(true);
        info.addView(label);

        TextView meta = new TextView(this);
        meta.setText(formatDuration(t.durationMs)
                + "  |  " + tr("starts at") + " " + formatDuration(t.startMs)
                + ("none".equals(t.animIn) ? ""
                        : "  |  " + t.animIn));
        meta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        meta.setTextColor(text2Color());
        info.addView(meta);

        TextView editBtn = new TextView(this);
        editBtn.setText(tr("Edit"));
        editBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        editBtn.setTypeface(ThemeHelper.medium());
        editBtn.setTextColor(text1Color());
        editBtn.setGravity(Gravity.CENTER);
        editBtn.setPadding(dp(12), dp(8), dp(12), dp(8));
        android.graphics.drawable.GradientDrawable ebg =
                new android.graphics.drawable.GradientDrawable();
        ebg.setColor(chipBgColor());
        ebg.setCornerRadius(dp(8));
        editBtn.setBackground(ebg);
        editBtn.setOnClickListener(v -> textEditor.openTextEditor(t));
        LinearLayout.LayoutParams elp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        elp.setMarginEnd(dp(4));
        editBtn.setLayoutParams(elp);
        row.addView(editBtn);

        TextView del = new TextView(this);
        del.setText("X");
        del.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        del.setTextColor(0xFFEF4444);
        del.setPadding(dp(12), dp(8), dp(4), dp(8));
        del.setOnClickListener(v -> {
            pushUndo();
            project.textLayers.remove(t);
            store.save(project);
            refreshClips();
            refreshTextSheet();
        });
        row.addView(del);

        return row;
    }

    /** Text editor dialog; pass null to create a new layer. */
    /** Small holder for a bottom-sheet dialog. */
    static class Sheet {
        android.app.Dialog dialog;
        LinearLayout body;
    }

    /**
     * Bottom sheet with a big text input and a submit button.
     * If stayOpen, the sheet stays for repeated entries.
     */
    private void openTextInputSheet(String title,
                                    String hint,
                                    String submitLabel,
                                    boolean stayOpen,
                                    java.util.function.Consumer<String> onSubmit) {
        Sheet sh = openBottomSheet(title);
        LinearLayout body = sh.body;

        EditText input = new EditText(this);
        input.setHint(hint);
        input.setTextColor(text1Color());
        input.setHintTextColor(text2Color());
        input.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        input.setMinLines(2);
        GradientDrawable inBg = new GradientDrawable();
        inBg.setColor(chipBgColor());
        inBg.setCornerRadius(dp(12));
        input.setBackground(inBg);
        input.setPadding(dp(14), dp(12), dp(14), dp(12));
        body.addView(input);

        TextView submit = new TextView(this);
        submit.setText(submitLabel);
        submit.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        submit.setTypeface(ThemeHelper.medium());
        submit.setTextColor(0xFFFFFFFF);
        submit.setGravity(Gravity.CENTER);
        submit.setPadding(dp(12), dp(14), dp(12), dp(14));
        GradientDrawable sbg = new GradientDrawable();
        sbg.setColor(BRAND);
        sbg.setCornerRadius(dp(12));
        submit.setBackground(sbg);
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        slp.topMargin = dp(14);
        submit.setLayoutParams(slp);
        submit.setOnClickListener(v -> {
            String text = input.getText().toString().trim();
            if (text.isEmpty()) {
                toast("Type something first");
                return;
            }
            onSubmit.accept(text);
            if (stayOpen) {
                input.setText("");
            } else {
                sh.dialog.dismiss();
            }
        });
        body.addView(submit);

        sh.dialog.show();
    }

    /** Bottom sheet with a list of tappable choices (icon + name + desc). */
    void openChoiceSheet(String title, int iconRes,
                                 String[] names, String[] descs,
                                 java.util.function.IntConsumer onPick) {
        openChoiceSheet(title, iconRes, null, names, descs, onPick);
    }

    /** Choice sheet where each row can have its own icon. */
    void openChoiceSheet(String title, int iconRes, int[] icons,
                                 String[] names, String[] descs,
                                 java.util.function.IntConsumer onPick) {
        Sheet sh = openBottomSheet(tr(title));
        LinearLayout body = sh.body;
        for (int i = 0; i < names.length; i++) {
            final int fi = i;
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(dp(8), dp(9), dp(8), dp(9));
            row.setBackground(Ui.ripple(this, 0, 16));
            row.setClickable(true);
            row.setFocusable(true);

            ImageView iv = new ImageView(this);
            iv.setImageResource(icons != null ? icons[i] : iconRes);
            iv.setColorFilter(BRAND,
                    android.graphics.PorterDuff.Mode.SRC_IN);
            iv.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
            iv.setPadding(dp(11), dp(11), dp(11), dp(11));
            iv.setBackground(ThemeHelper.rounded(ThemeHelper.tint(this, BRAND), dp(14), 0, 0));
            int ics = dp(44);
            LinearLayout.LayoutParams ilp =
                    new LinearLayout.LayoutParams(ics, ics);
            ilp.setMarginEnd(dp(14));
            iv.setLayoutParams(ilp);
            row.addView(iv);

            LinearLayout tx = new LinearLayout(this);
            tx.setOrientation(LinearLayout.VERTICAL);
            tx.setLayoutParams(new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT,
                    1f));
            row.addView(tx);

            TextView nm = new TextView(this);
            nm.setText(tr(names[i]));
            nm.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
            nm.setTypeface(ThemeHelper.medium());
            nm.setTextColor(text1Color());
            nm.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
            tx.addView(nm);
            if (descs != null && descs[i] != null
                    && !descs[i].isEmpty()) {
                TextView ds = new TextView(this);
                ds.setText(tr(descs[i]));
                ds.setTextSize(
                        TypedValue.COMPLEX_UNIT_SP, 13);
                ds.setTextColor(text2Color());
                ds.setPadding(0, dp(2), 0, 0);
                ds.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
                tx.addView(ds);
            }

            row.setOnClickListener(v -> {
                sh.dialog.dismiss();
                onPick.accept(fi);
            });
            body.addView(row);
        }
        sh.dialog.show();
    }

    /** Reusable modern bottom sheet (handle + title + Done + scroll body). */
    Sheet openBottomSheet(String titleText) {
        Sheet sh = new Sheet();
        sh.dialog = new android.app.Dialog(this);
        sh.dialog.requestWindowFeature(
                android.view.Window.FEATURE_NO_TITLE);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable sheetBg = new GradientDrawable();
        sheetBg.setColor(ThemeHelper.cardBg(this));
        float cr = dp(28);
        sheetBg.setCornerRadii(
                new float[]{cr, cr, cr, cr, 0, 0, 0, 0});
        root.setBackground(sheetBg);
        int pad = dp(20);
        root.setPadding(pad, dp(10), pad, dp(20));

        TextView handle = new TextView(this);
        GradientDrawable hbg = new GradientDrawable();
        hbg.setColor(ThemeHelper.border(this));
        hbg.setCornerRadius(dp(3));
        handle.setBackground(hbg);
        LinearLayout.LayoutParams hlp =
                new LinearLayout.LayoutParams(dp(44),
                        dp(5));
        hlp.gravity = Gravity.CENTER_HORIZONTAL;
        handle.setLayoutParams(hlp);
        root.addView(handle);

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(0, dp(14), 0, dp(8));
        root.addView(header);
        TextView name = new TextView(this);
        name.setText(titleText);
        name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 21);
        name.setTypeface(ThemeHelper.display());
        name.setTextColor(
                com.novacut.mobile.ui.ThemeHelper.text(this));
        LinearLayout.LayoutParams nlp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        name.setLayoutParams(nlp);
        header.addView(name);
        TextView done = new TextView(this);
        done.setText(getString(R.string.action_done));
        done.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        done.setTypeface(ThemeHelper.medium());
        done.setTextColor(text1Color());
        done.setBackground(Ui.ripple(this, chipBgColor(), 18));
        done.setPadding(dp(16), dp(8), dp(16), dp(8));
        done.setOnClickListener(
                v -> sh.dialog.dismiss());
        header.addView(done);

        int maxH = (int) (getResources().getDisplayMetrics().heightPixels * 0.72f);
        ScrollView sv = new CappedScrollView(this, maxH);
        sv.setVerticalScrollBarEnabled(false);
        sh.body = new LinearLayout(this);
        sh.body.setOrientation(LinearLayout.VERTICAL);
        sh.body.setPadding(0, dp(6), 0, dp(12));
        sv.addView(sh.body);
        root.addView(sv, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        root.setLayoutDirection(LocaleHelper.isRtl(this) ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        sh.dialog.setContentView(root);
        ThemeHelper.keepClearOfSystemBars(root);
        android.view.Window w = sh.dialog.getWindow();
        if (w != null) {
            // As tall as its content (up to most of the screen), so short sheets have no empty space.
            w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            w.setGravity(Gravity.BOTTOM);
            w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0x00000000));
            w.setWindowAnimations(R.style.NovaCut_SheetAnimation);
            w.setNavigationBarColor(ThemeHelper.cardBg(this));
            w.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }
        return sh;
    }

    /** Visual text editor: bottom sheet, sliders, swatches, live preview. */
    /** Emoji sticker picker. */
    private void openStickerPicker() {
        String[] emojis = {"🔥", "😱", "✅", "⭐", "🎉",
                "💯", "👍", "⚠️", "💡", "🎯", "🚨", "💰"};
        String[] names = new String[emojis.length];
        String[] descs = new String[emojis.length];
        for (int i = 0; i < emojis.length; i++) {
            names[i] = emojis[i];
            descs[i] = "";
        }
        openChoiceSheet("Add sticker",
                R.drawable.ic_text, names, descs,
                which -> {
                    pushUndo();
                    TextLayer t = new TextLayer();
                    t.text = emojis[which];
                    long at = 0;
                    try {
                        if (preview != null) {
                            at = preview.getTimeMs();
                        }
                    } catch (Exception ignored) {
                    }
                    t.startMs = at;
                    t.durationMs = 3000;
                    t.posX = 0.5f;
                    t.posY = 0.5f;
                    t.sizeSp = 72;
                    t.color = 0xFFFFFFFF;
                    t.bgColor = 0x00000000;
                    t.animIn = "pop";
                    project.textLayers.add(t);
                    store.save(project);
                    refreshAll();
                    toast("Sticker added");
                });
    }

    /** Shape picker: arrow, circle, rect, line. */
    private void openShapePicker() {
        openChoiceSheet("Add shape", R.drawable.ic_add,
                new String[]{"Arrow", "Circle",
                        "Rectangle", "Line", "Pixelate"},
                new String[]{"Point at something",
                        "Highlight area",
                        "Frame area", "Underline",
                        "Hide face/plate"},
                which -> {
                    String[] types = {"arrow", "circle",
                            "rect", "line", "pixelate"};
                    pushUndo();
                    com.novacut.mobile.models
                            .ShapeLayer sh =
                            new com.novacut.mobile.models
                                    .ShapeLayer();
                    sh.shape = types[which];
                    long at = 0;
                    try {
                        if (preview != null) {
                            at = preview.getTimeMs();
                        }
                    } catch (Exception ignored) {
                    }
                    sh.startMs = at;
                    sh.durationMs = 3000;
                    project.shapes.add(sh);
                    store.save(project);
                    refreshAll();
                    selectShape(sh.id);
                    toast(I18n.t(this, "Shape added — tap or drag to edit", "\u05E6\u05D5\u05E8\u05D4 \u05E0\u05D5\u05E1\u05E4\u05D4 \u2014 \u05DC\u05D7\u05E5 \u05D0\u05D5 \u05D2\u05E8\u05D5\u05E8 \u05DC\u05E2\u05E8\u05D9\u05DB\u05D4"));
                });
    }

    /** Adds a lower-third preset (name + title). */
    private void addLowerThird() {
        pushUndo();
        long at = 0;
        try {
            if (preview != null) {
                at = preview.getTimeMs();
            }
        } catch (Exception ignored) {
        }
        // Background bar
        TextLayer bar = new TextLayer();
        bar.text = "\u2588\u2588\u2588\u2588\u2588"
                + "\u2588\u2588\u2588\u2588\u2588";
        bar.startMs = at;
        bar.durationMs = 4000;
        bar.posX = 0.28f;
        bar.posY = 0.82f;
        bar.sizeSp = 42;
        bar.color = BRAND;
        bar.bgColor = 0x00000000;
        bar.animIn = "slide-left";
        project.textLayers.add(bar);
        // Name
        TextLayer name = new TextLayer();
        name.text = tr("Your Name");
        name.startMs = at + 200;
        name.durationMs = 3800;
        name.posX = 0.28f;
        name.posY = 0.78f;
        name.sizeSp = 26;
        name.color = 0xFFFFFFFF;
        name.bgColor = 0x00000000;
        name.animIn = "fade";
        project.textLayers.add(name);
        // Title
        TextLayer title = new TextLayer();
        title.text = tr("Title / Role");
        title.startMs = at + 400;
        title.durationMs = 3600;
        title.posX = 0.28f;
        title.posY = 0.85f;
        title.sizeSp = 18;
        title.color = text1Color();
        title.bgColor = 0x00000000;
        title.animIn = "fade";
        project.textLayers.add(title);
        store.save(project);
        refreshAll();
        toast("Lower third added - tap to edit text");
    }

    void styleColorDot(TextView dot, int color,
                               boolean selected) {
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(color);
        if (selected) {
            bg.setStroke(dp(3), BRAND);
        } else {
            bg.setStroke(dp(1), cardBorderColor());
        }
        dot.setBackground(bg);
    }

    private android.widget.Spinner makeSpinner(
            LinearLayout form, String label, String[] items,
            int selected) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(text2Color());
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        tv.setPadding(0, dp(8), 0, 0);
        form.addView(tv);
        android.widget.Spinner spin =
                new android.widget.Spinner(this);
        android.widget.ArrayAdapter<String> ad =
                new android.widget.ArrayAdapter<>(this,
                        android.R.layout
                                .simple_spinner_item,
                        items);
        ad.setDropDownViewResource(android.R.layout
                .simple_spinner_dropdown_item);
        spin.setAdapter(ad);
        if (selected >= 0 && selected < items.length) {
            spin.setSelection(selected);
        }
        form.addView(spin);
        return spin;
    }

    private int indexOf(String[] arr, String val) {
        if (val == null) return 0;
        for (int i = 0; i < arr.length; i++) {
            if (val.equals(arr[i])) return i;
        }
        return 0;
    }

    private int indexOf(int[] arr, int val) {
        for (int i = 0; i < arr.length; i++) {
            if (arr[i] == val) return i;
        }
        return 0;
    }

    /**
     * Quick caption entry: type a line, Add stamps it at the
     * playhead with subtitle styling; the dialog stays open
     * so you can seek and add the next line fast.
     */
    private void openCaptionAdder() {
        openTextInputSheet(tr("Quick captions"),
                tr("Caption line..."), tr("Add caption"), true,
                line -> {
                    pushUndo();
                    TextLayer t = new TextLayer();
                    t.text = line;
                    t.startMs = preview != null
                            ? preview.getTimeMs() : 0;
                    t.durationMs = 2500;
                    t.posX = 0.5f;
                    t.posY = 0.85f;
                    t.sizeSp = 20;
                    t.color = 0xFFFFFFFF;
                    t.bgColor = 0xCC000000;
                    project.textLayers.add(t);
                    store.save(project);
                    refreshClips();
                    refreshTextSheet();
                    toast("Added - seek and add the next");
                });
    }

    /**
     * Stretches the visual clips proportionally so the video
     * timeline matches the audio timeline length (no black
     * tail, no trimmed song).
     */
    private void fitClipsToAudio() {
        if (project.clips.isEmpty()) {
            toast("Add clips first");
            return;
        }
        long audioLen = maxAudioEnd();
        if (audioLen <= 0) {
            toast("Add audio first");
            return;
        }
        long videoLen = project.videoDurationMs();
        if (audioLen <= videoLen) {
            toast("Video already covers the audio");
            return;
        }
        double factor = (double) audioLen / videoLen;
        pushUndo();
        for (Clip c : project.clips) {
            c.durationMs = Math.max(500,
                    Math.round(c.durationMs * factor));
        }
        relayoutClips();
        store.save(project);
        refreshClips();
        toast("Fitted to audio: "
                + formatDuration(project.videoDurationMs()));
    }

    private LinearLayout buildAudioRow(
            com.novacut.mobile.models.AudioClip a) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setBackground(cardBackground());
        int pad = dp(14);
        row.setPadding(pad, dp(10), pad, dp(10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(10);
        row.setLayoutParams(lp);

        // Icon box
        ImageView icon = new ImageView(this);
        int iconRes = "voice".equals(a.type)
                ? R.drawable.ic_mic
                : "sfx".equals(a.type) ? R.drawable.ic_sfx
                : "tts".equals(a.type) ? R.drawable.ic_tts
                : R.drawable.ic_audio;
        icon.setImageResource(iconRes);
        icon.setColorFilter(0xFF8B5CF6,
                android.graphics.PorterDuff.Mode.SRC_IN);
        int bs = dp(52);
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(
                bs, bs);
        blp.setMarginEnd(dp(12));
        icon.setLayoutParams(blp);
        icon.setPadding(dp(13), dp(13), dp(13), dp(13));
        android.graphics.drawable.GradientDrawable ibg =
                new android.graphics.drawable.GradientDrawable();
        ibg.setColor(0xFF1E1B2E);
        ibg.setCornerRadius(dp(10));
        icon.setBackground(ibg);
        row.addView(icon);

        LinearLayout info = new LinearLayout(this);
        info.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams infoLp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        info.setLayoutParams(infoLp);
        row.addView(info);

        TextView nameView = new TextView(this);
        nameView.setText(audioDisplayName(a));
        nameView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        nameView.setTypeface(ThemeHelper.medium());
        nameView.setTextColor(text1Color());
        nameView.setSingleLine(true);
        nameView.setEllipsize(
                android.text.TextUtils.TruncateAt.END);
        info.addView(nameView);

        TextView meta = new TextView(this);
        long natural = a.durationMs > 0 ? a.durationMs : 0;
        meta.setText(formatDuration(natural)
                + "  \u00B7  " + tr("starts at") + " "
                + formatDuration(a.startMs)
                + (a.muted ? "  \u00B7  " + tr("muted") : ""));
        meta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        meta.setTextColor(text2Color());
        meta.setPadding(0, dp(3), 0, 0);
        info.addView(meta);

        TextView del = new TextView(this);
        del.setText("\u2715");
        del.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        del.setTextColor(0xFF6B7280);
        del.setGravity(Gravity.CENTER);
        del.setPadding(dp(12), dp(12), dp(6), dp(12));
        del.setOnClickListener(v -> {
            pushUndo();
            project.audioTracks.remove(a);
            // The file stays until the editor closes: undo, or another part of the same sound, may need it.
            removedAudio.add(a.src);
            store.save(project);
            refreshClips();
            refreshAudioSheet();
        });
        row.addView(del);

        return row;
    }

    /** End of the audio timeline (for appending). */
    private long maxAudioEnd() {
        long d = 0;
        for (AudioClip a : project.audioTracks) {
            long dur = a.durationMs > 0 ? a.durationMs : 0;
            d = Math.max(d, a.startMs + dur);
        }
        return d;
    }



    /** Re-pack clip start times after a deletion. */
    void relayoutClips() {
        long t = 0;
        for (Clip c : project.clips) {
            if (c.pip) continue; // overlays float, keep position
            c.startMs = t;
            t += c.durationMs;
        }
    }

    // ---------------- Undo / Redo ----------------

    /** Snapshot the project before a mutation. */
    void pushUndo() {
        undoStack.push(project.toJsonString());
        while (undoStack.size() > 50) undoStack.removeLast();
        redoStack.clear();
    }

    private void undo() {
        if (undoStack.isEmpty()) {
            toast(I18n.t(this, "Nothing to undo", "\u05D0\u05D9\u05DF \u05DE\u05D4 \u05DC\u05D1\u05D8\u05DC", "Nada que deshacer", "Rien \u00E0 annuler", "Nichts r\u00FCckg\u00E4ngig zu machen"));
            return;
        }
        redoStack.push(project.toJsonString());
        Project p = Project.fromJsonString(undoStack.pop());
        if (p == null) {
            toast("Undo failed");
            return;
        }
        project = p;
        store.save(project);
        refreshClips();
        toast(I18n.t(this, "Undone", "\u05D1\u05D5\u05D8\u05DC", "Deshecho", "Annul\u00E9", "R\u00FCckg\u00E4ngig"));
    }

    private void redo() {
        if (redoStack.isEmpty()) {
            toast(I18n.t(this, "Nothing to redo", "\u05D0\u05D9\u05DF \u05DE\u05D4 \u05DC\u05D1\u05E6\u05E2 \u05E9\u05D5\u05D1", "Nada que rehacer", "Rien \u00E0 r\u00E9tablir", "Nichts wiederherzustellen"));
            return;
        }
        undoStack.push(project.toJsonString());
        Project p = Project.fromJsonString(redoStack.pop());
        if (p == null) {
            toast("Redo failed");
            return;
        }
        project = p;
        store.save(project);
        refreshClips();
        toast(I18n.t(this, "Redone", "\u05D1\u05D5\u05E6\u05E2 \u05E9\u05D5\u05D1", "Rehecho", "R\u00E9tabli", "Wiederhergestellt"));
    }

    /** Small gray hint text under a section. */
    TextView makeHint(String t) {
        TextView tv = new TextView(this);
        tv.setText(tr(t));
        tv.setTextColor(text2Color());
        tv.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 13);
        tv.setPadding(0, 0, 0, dp(8));
        return tv;
    }

    TextView makeSectionLabel(String s) {
        TextView t = new TextView(this);
        t.setText(tr(s).toUpperCase(java.util.Locale.ROOT));
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        t.setTypeface(ThemeHelper.medium());
        t.setTextColor(text2Color());
        t.setLetterSpacing(0.08f);
        t.setPadding(0, dp(16), 0, dp(8));
        return t;
    }

    TextView makeChip(String label,
                              boolean selected) {
        TextView t = new TextView(this);
        t.setText(tr(label));
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        t.setTypeface(ThemeHelper.medium());
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(15), dp(10), dp(15), dp(10));
        // Subtle elevation for modern look
        styleChip(t, selected);
        return t;
    }

    void styleChip(TextView t, boolean selected) {
        t.setTextColor(ThemeHelper.chipText(this, selected));
        t.setBackground(Ui.ripple(this, selected ? ThemeHelper.selected(this) : chipBgColor(), 10));
    }

    /**
     * Slider with a label and value display. min..max range.
     */
    LinearLayout labeledSlider(String label, int min, int max, int value,
                                       java.util.function.IntConsumer onChange) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        TextView lab = new TextView(this);
        lab.setText(tr(label));
        lab.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        lab.setTextColor(text1Color());
        lab.setSingleLine(true);
        row.addView(lab, new LinearLayout.LayoutParams(dp(92), ViewGroup.LayoutParams.WRAP_CONTENT));
        SeekBar sb = makeSlider(max - min, value - min);
        row.addView(sb, new LinearLayout.LayoutParams(0, dp(38), 1f));
        TextView val = new TextView(this);
        val.setText(String.valueOf(value));
        val.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        val.setTextColor(text2Color());
        val.setFontFeatureSettings("tnum");
        val.setGravity(Gravity.END);
        row.addView(val, new LinearLayout.LayoutParams(dp(36), ViewGroup.LayoutParams.WRAP_CONTENT));
        sb.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar s, int p, boolean fromUser) {
                if (!fromUser) return;
                val.setText(String.valueOf(min + p));
                onChange.accept(min + p);
            }

            @Override
            public void onStartTrackingTouch(SeekBar s) {
                pushUndo(); // one undo step per drag
            }

            @Override
            public void onStopTrackingTouch(SeekBar s) {
            }
        });
        return row;
    }

    SeekBar makeSlider(int max, int progress) {
        SeekBar sb = new SeekBar(this);
        sb.setMax(Math.max(1, max));
        sb.setProgress(
                Math.max(0, Math.min(sb.getMax(),
                        progress)));
        // Modern: brand-colored progress, subtle track
        sb.setProgressTintList(
                ColorStateList.valueOf(BRAND));
        sb.setSecondaryProgressTintList(
                ColorStateList.valueOf(cardBorderColor()));
        sb.setThumbTintList(
                ColorStateList.valueOf(text1Color()));
        // Larger touch area for better UX
        sb.setPadding(dp(8), dp(12), dp(8), dp(12));
        return sb;
    }

    String fmtTime(long ms) {
        double s = ms / 1000.0;
        if (s == Math.rint(s)) {
            return ((long) s) + "s";
        }
        return String.format(java.util.Locale.US, "%.1fs",
                s);
    }

    String trimNum(double v) {
        if (v == Math.rint(v)) return String.valueOf((long) v);
        return String.format(java.util.Locale.US, "%.1f", v);
    }

    /** Splits a clip into two at atMs (offset from clip start). */
    void splitClip(Clip c, long atMs) {
        if (atMs <= 200 || atMs >= c.durationMs - 200) {
            toast("Split point must be inside the clip");
            return;
        }
        pushUndo();
        Clip s = copyClip(c);
        // Account for speed/reversed when splitting video.
        if ("video".equals(c.type) && !c.freezeFrame) {
            double sp = c.speed > 0 ? c.speed : 1.0;
            if (c.reversed) {
                // Reversed: second half keeps the earlier src.
                s.srcStartMs = c.srcStartMs;
                c.srcStartMs = c.srcStartMs
                        + Math.round((c.durationMs - atMs)
                                * sp);
            } else {
                s.srcStartMs = c.srcStartMs
                        + Math.round(atMs * sp);
            }
        } else {
            s.srcStartMs = c.srcStartMs + atMs;
        }
        s.durationMs = c.durationMs - atMs;
        c.durationMs = atMs;
        int idx = project.clips.indexOf(c);
        project.clips.add(idx + 1, s);
        relayoutClips();
        store.save(project);
        refreshClips();
        toast(I18n.t(this, "Clip split", "\u05D4\u05E7\u05DC\u05D9\u05E4 \u05E4\u05D5\u05E6\u05DC", "Clip dividido", "Clip divis\u00E9", "Clip geteilt"));
    }

    /** Copies a clip's editable fields (fresh id). */
    private Clip copyClip(Clip c) {
        return c != null ? c.copy() : new Clip();
    }

    String shortName(String src) {
        if (src == null || src.isEmpty()) return "(no file)";
        int slash = src.lastIndexOf('/');
        return slash >= 0 ? src.substring(slash + 1) : src;
    }

    String formatDuration(long ms) {
        long s = ms / 1000;
        return (s / 60) + ":" + String.format("%02d", s % 60);
    }

    // ---------------- Media import ----------------

    /** Magic Edit step 1: style and optional title, then pick photos and videos. */
    private void openMagicEdit() {
        Sheet sh = openBottomSheet(I18n.t(this, "Magic Edit", "\u05E2\u05E8\u05D9\u05DB\u05EA \u05E7\u05E1\u05DD",
                "Edici\u00F3n m\u00E1gica", "Montage magique", "Magischer Schnitt"));
        LinearLayout body = sh.body;
        TextView intro = makeHint(I18n.t(this,
                "Choose a style and your clips. You get a finished video with cuts, transitions, color and music.",
                "\u05D1\u05D5\u05D7\u05E8\u05D9\u05DD \u05E1\u05D2\u05E0\u05D5\u05DF \u05D5\u05E7\u05DC\u05D9\u05E4\u05D9\u05DD, \u05D5\u05DE\u05E7\u05D1\u05DC\u05D9\u05DD \u05E1\u05E8\u05D8\u05D5\u05DF \u05DE\u05D5\u05DB\u05DF \u05E2\u05DD \u05D7\u05D9\u05EA\u05D5\u05DB\u05D9\u05DD, \u05DE\u05E2\u05D1\u05E8\u05D9\u05DD, \u05E6\u05D1\u05E2 \u05D5\u05DE\u05D5\u05D6\u05D9\u05E7\u05D4.",
                "Elige un estilo y tus clips. Obtienes un video terminado con cortes, transiciones, color y m\u00FAsica.",
                "Choisissez un style et vos clips. Vous obtenez une vid\u00E9o finie avec coupes, transitions, couleurs et musique.",
                "Stil und Clips w\u00E4hlen. Du bekommst ein fertiges Video mit Schnitten, \u00DCberg\u00E4ngen, Look und Musik."));
        intro.setPadding(0, 0, 0, dp(14));
        body.addView(intro);
        final MagicEdit.Style[] pick = {MagicEdit.STYLES[0]};
        String asked = getIntent().getStringExtra(MainActivity.EXTRA_MAGIC_STYLE);
        for (MagicEdit.Style s : MagicEdit.STYLES) if (s.id.equals(asked)) pick[0] = s;
        LinearLayout row = new LinearLayout(this);
        body.addView(row, new LinearLayout.LayoutParams(-1, dp(118)));
        final Runnable[] draw = new Runnable[1];
        draw[0] = () -> {
            row.removeAllViews();
            for (int i = 0; i < MagicEdit.STYLES.length; i++) {
                final MagicEdit.Style st = MagicEdit.STYLES[i];
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -1, 1f);
                if (i > 0) lp.setMarginStart(dp(8));
                row.addView(Ui.styleCard(this, st, st == pick[0], false, () -> {
                    vibrateTick();
                    pick[0] = st;
                    draw[0].run();
                }), lp);
            }
        };
        draw[0].run();

        final EditText titleIn = new EditText(this);
        titleIn.setHint(I18n.t(this, "Video title (optional)", "\u05DB\u05D5\u05EA\u05E8\u05EA \u05DC\u05E1\u05E8\u05D8\u05D5\u05DF (\u05DC\u05D0 \u05D7\u05D5\u05D1\u05D4)",
                "T\u00EDtulo (opcional)", "Titre (facultatif)", "Titel (optional)"));
        titleIn.setSingleLine(true);
        titleIn.setTextColor(text1Color());
        titleIn.setHintTextColor(text2Color());
        titleIn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        titleIn.setBackground(ThemeHelper.rounded(chipBgColor(), dp(12), 0, 0));
        titleIn.setPadding(dp(16), dp(14), dp(16), dp(14));
        LinearLayout.LayoutParams tilp = new LinearLayout.LayoutParams(-1, -2);
        tilp.topMargin = dp(14);
        body.addView(titleIn, tilp);

        TextView go = pillButton(I18n.t(this, "Choose photos and videos", "\u05D1\u05D7\u05D9\u05E8\u05EA \u05EA\u05DE\u05D5\u05E0\u05D5\u05EA \u05D5\u05E1\u05E8\u05D8\u05D5\u05E0\u05D9\u05DD",
                "Elegir fotos y videos", "Choisir photos et vid\u00E9os", "Fotos und Videos w\u00E4hlen"), R.drawable.ic_media, true, () -> {
            sh.dialog.dismiss();
            pendingMagic = pick[0];
            pendingMagicTitle = titleIn.getText().toString().trim();
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            try {
                startActivityForResult(intent, REQ_MAGIC_PICK);
            } catch (Exception e) {
                toast("No gallery app found");
            }
        });
        // Button content centered across the full width.
        android.widget.FrameLayout wrap = new android.widget.FrameLayout(this);
        wrap.setBackground(Ui.ripple(this, BRAND, 14));
        go.setBackground(null);
        go.setClickable(false);
        wrap.setOnClickListener(v -> go.callOnClick());
        wrap.addView(go, new android.widget.FrameLayout.LayoutParams(-2, dp(52), Gravity.CENTER));
        LinearLayout.LayoutParams glp = new LinearLayout.LayoutParams(-1, dp(52));
        glp.topMargin = dp(12);
        body.addView(wrap, glp);
        sh.dialog.show();
    }

    /** Magic Edit step 2: import the picked media, make music, build the montage and play it. */
    private void runMagicEdit(List<Uri> uris) {
        final MagicEdit.Style style = pendingMagic != null ? pendingMagic : MagicEdit.STYLES[0];
        pendingMagic = null;
        if (uris.isEmpty()) return;
        prepareClipsAsync(uris, clips -> {
            if (clips.isEmpty()) {
                toast(I18n.t(this, "Could not import media", "\u05DC\u05D0 \u05D4\u05E6\u05DC\u05D7\u05E0\u05D5 \u05DC\u05D9\u05D9\u05D1\u05D0"));
                return;
            }
            final StudioProgress pd = new StudioProgress(this);
            pd.setMessage("\u2728 " + I18n.t(this, "Creating your video\u2026", "\u05D9\u05D5\u05E6\u05E8\u05D9\u05DD \u05D0\u05EA \u05D4\u05E1\u05E8\u05D8\u05D5\u05DF \u05E9\u05DC\u05DA\u2026",
                    "Creando tu video\u2026", "Cr\u00E9ation de votre vid\u00E9o\u2026", "Dein Video entsteht\u2026"));
            pd.setCancelable(false);
            pd.show();
            final long startMs = project.clipsEnd();
            final long planned = MagicEdit.plannedDuration(clips, style);
            new Thread(() -> {
                final List<com.novacut.mobile.models.AudioClip> music =
                        MagicEdit.makeMusic(this, style, planned, startMs);
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    try {
                        pd.dismiss();
                    } catch (Exception ignored) {
                    }
                    pushUndo();
                    final String title = pendingMagicTitle;
                    if (project.name == null || project.name.startsWith("Untitled")) {
                        project.name = title.isEmpty() ? style.name(this) : title;
                        if (titleLabel != null) titleLabel.setText(project.name);
                    }
                    MagicEdit.apply(project, clips, music, style, title);
                    store.save(project);
                    refreshAll();
                    if (preview != null) {
                        preview.seekTo(startMs);
                        preview.play();
                        syncPlayOverlay();
                    }
                    toast("\u2728 " + I18n.t(this, "Your video is ready", "\u05D4\u05E1\u05E8\u05D8\u05D5\u05DF \u05DE\u05D5\u05DB\u05DF",
                            "Tu video est\u00E1 listo", "Votre vid\u00E9o est pr\u00EAte", "Dein Video ist fertig"));
                });
            }, "novacut-magic").start();
        });
    }

    private void openMediaPicker() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES,
                new String[]{"image/*", "video/*"});
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        try {
            startActivityForResult(
                    Intent.createChooser(intent, "Select media"),
                    REQ_PICK_MEDIA);
        } catch (Exception e) {
            toast("No gallery app found");
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode,
                                    Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (resultCode != RESULT_OK || data == null) {
            return;
        }
        if (requestCode == REQ_MAGIC_PICK) {
            runMagicEdit(collectUris(data));
        } else if (requestCode == REQ_PICK_MEDIA) {
            importMediaList(collectUris(data));
        } else if (requestCode == REQ_PICK_AUDIO) {
            List<Uri> uris = collectUris(data);
            if (!uris.isEmpty()) importAudioList(uris);
            else toast("Nothing selected");
        } else if (requestCode == REQ_PICK_BA_IMAGE) {
            ImagePickCb cb = pendingImagePick;
            pendingImagePick = null;
            if (cb != null && data != null
                    && data.getData() != null) {
                cb.onPick(data.getData());
            }
        } else if (requestCode == REQ_PICK_LOGO) {
            Uri uri = data.getData();
            if (uri != null) {
                try {
                    getContentResolver().takePersistableUriPermission(
                            uri,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (Exception ignored) {
                }
                new Thread(() -> {
                    try {
                        java.io.File dir = new java.io.File(
                                getFilesDir(), "branding");
                        dir.mkdirs();
                        java.io.File dst = new java.io.File(
                                dir, "logo.png");
                        java.io.InputStream in =
                                getContentResolver()
                                        .openInputStream(uri);
                        java.io.OutputStream out =
                                new java.io.FileOutputStream(
                                        dst);
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            out.write(buf, 0, n);
                        }
                        in.close();
                        out.close();
                        getSharedPreferences("branding",
                                MODE_PRIVATE).edit()
                                .putString("logo",
                                        dst.getAbsolutePath())
                                .apply();
                        runOnUiThread(() -> {
                            toast("Logo uploaded");
                            brand.openBrandingEditor(false);
                        });
                    } catch (Exception e) {
                        runOnUiThread(() -> toast(
                                "Logo copy failed"));
                    }
                }).start();
            }
        } else if (requestCode == REQ_BACKUP_SAVE) {
            Uri dest = data.getData();
            java.io.File zip = pendingBackupZip;
            pendingBackupZip = null;
            if (dest != null && zip != null && zip.exists()) {
                new Thread(() -> {
                    try {
                        java.io.InputStream in =
                                new java.io.FileInputStream(
                                        zip);
                        java.io.OutputStream out =
                                getContentResolver()
                                        .openOutputStream(
                                                dest);
                        if (out == null) {
                            throw new Exception(
                                    "cannot write");
                        }
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            out.write(buf, 0, n);
                        }
                        in.close();
                        out.close();
                        runOnUiThread(() -> toast(
                                "Backup saved"));
                    } catch (Exception e) {
                        runOnUiThread(() -> toast(
                                "Save failed: "
                                        + e.getMessage()));
                    } finally {
                        try {
                            zip.delete();
                        } catch (Exception ignored) {
                        }
                    }
                }).start();
            }
        } else if (requestCode == REQ_BACKUP_OPEN) {
            Uri src = data.getData();
            if (src != null) {
                StudioProgress pd = new StudioProgress(this);
                pd.setTitle(tr("Restore"));
                pd.setMessage(tr("Restoring backup..."));
                pd.setCancelable(false);
                pd.show();
                new Thread(() -> {
                    try {
                        com.novacut.mobile.models.Project p =
                                com.novacut.mobile.backup
                                        .ProjectBundle
                                        .restoreBackup(this,
                                                src, store);
                        runOnUiThread(() -> {
                            pd.dismiss();
                            project = p;
                            refreshClips();
                            refreshPreview();
                            toast("Restored: " + p.name);
                        });
                    } catch (Exception e) {
                        runOnUiThread(() -> {
                            pd.dismiss();
                            toast("Restore failed: "
                                    + e.getMessage());
                        });
                    }
                }).start();
            }
        }
    }

    /** Multi-select comes back as ClipData; single pick as data. */
    private List<Uri> collectUris(Intent data) {
        List<Uri> uris = new ArrayList<>();
        ClipData clipData = data.getClipData();
        if (clipData != null) {
            for (int i = 0; i < clipData.getItemCount(); i++) {
                Uri u = clipData.getItemAt(i).getUri();
                if (u != null) uris.add(u);
            }
        }
        if (uris.isEmpty() && data.getData() != null) {
            uris.add(data.getData());
        }
        return uris;
    }

    /** Imports every selected URI in order, in one pass. */
    private void importMediaList(List<Uri> uris) {
        if (uris.isEmpty()) {
            toast(I18n.t(this, "Nothing selected", "\u05DC\u05D0 \u05E0\u05D1\u05D7\u05E8 \u05D3\u05D1\u05E8"));
            return;
        }
        prepareClipsAsync(uris, clips -> {
            if (clips.isEmpty()) {
                toast(I18n.t(this, "Could not import media", "\u05DC\u05D0 \u05D4\u05E6\u05DC\u05D7\u05E0\u05D5 \u05DC\u05D9\u05D9\u05D1\u05D0"));
                return;
            }
            pushUndo();
            for (Clip c : clips) project.appendClip(c);
            store.save(project);
            refreshClips();
            toast(I18n.t(this, clips.size() + " added \u2713", "\u05E0\u05D5\u05E1\u05E4\u05D5 " + clips.size() + " \u2713"));
        });
    }

    /**
     * Copies the picked media into app storage and probes durations on a background
     * thread, with a progress dialog, then hands the ready clips to {@code onReady}
     * on the UI thread. Large videos no longer freeze the app while they copy.
     */
    private void prepareClipsAsync(List<Uri> uris, java.util.function.Consumer<List<Clip>> onReady) {
        final StudioProgress pd = new StudioProgress(this);
        pd.setMessage(I18n.t(this, "Importing media\u2026", "\u05DE\u05D9\u05D9\u05D1\u05D0 \u05DE\u05D3\u05D9\u05D4\u2026",
                "Importando\u2026", "Importation\u2026", "Importiere\u2026"));
        pd.setProgressStyle(StudioProgress.STYLE_HORIZONTAL);
        pd.setMax(uris.size());
        pd.setCancelable(false);
        pd.show();
        new Thread(() -> {
            final List<Clip> ready = new java.util.ArrayList<>();
            int i = 0;
            for (Uri uri : uris) {
                Clip c = buildClipFromUri(uri);
                if (c != null) ready.add(c);
                final int done = ++i;
                runOnUiThread(() -> pd.setProgress(done));
            }
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                try {
                    pd.dismiss();
                } catch (Exception ignored) {
                }
                onReady.accept(ready);
            });
        }, "novacut-import").start();
    }

    /** Copies one URI into app storage and returns a clip for it (null on failure). */
    private Clip buildClipFromUri(Uri uri) {
        String mime = getContentResolver().getType(uri);
        boolean isVideo = mime != null
                && mime.startsWith("video");

        // Copy into private storage so renderer/exporter can use
        // a plain file path (no content-URI permission issues).
        File dest = files.copyToPrivateStorage(uri, isVideo);
        if (dest == null) {
            return null;
        }

        Clip c = new Clip();
        c.type = isVideo ? "video" : "image";
        c.src = dest.getAbsolutePath();
        c.name = files.displayNameOf(uri);
        if (isVideo) {
            long dur = files.probeVideoDuration(dest.getAbsolutePath());
            c.durationMs = dur > 0 ? dur : 5000;
        } else {
            c.durationMs = 4000;
        }
        return c;
    }

    // ---------------- Audio import ----------------

    // ---------------- Business tools: Ratio / Brand / Before-After ----------------

    /** Format & canvas sheet: aspect ratio tiles + how to fill the frame (fit / fill / blur). */
    private void openRatioDialog() {
        Sheet sh = openBottomSheet(I18n.t(this, "Format & Canvas", "\u05E4\u05D5\u05E8\u05DE\u05D8 \u05D5\u05E7\u05E0\u05D1\u05E1",
                "Formato y lienzo", "Format et cadre", "Format & Bildfl\u00E4che"));
        LinearLayout body = sh.body;

        body.addView(makeSectionLabel(I18n.t(this, "Aspect ratio", "\u05D9\u05D7\u05E1 \u05DE\u05E1\u05DA",
                "Relaci\u00F3n de aspecto", "Format d'image", "Seitenverh\u00E4ltnis")));
        final String[] names = {"9:16", "1:1", "4:5", "16:9"};
        final String[] descs = {"Reels \u00B7 TikTok \u00B7 Shorts",
                I18n.t(this, "Feed", "\u05E4\u05D9\u05D3", "Feed", "Fil", "Feed"),
                I18n.t(this, "Portrait", "\u05DC\u05D0\u05D5\u05E8\u05DA", "Retrato", "Portrait", "Hochformat"),
                "YouTube"};
        final int[][] dims = {{1080, 1920}, {1080, 1080}, {1080, 1350}, {1920, 1080}};
        LinearLayout ratioRow = new LinearLayout(this);
        ratioRow.setOrientation(LinearLayout.HORIZONTAL);
        body.addView(ratioRow);
        for (int i = 0; i < names.length; i++) {
            final int fi = i;
            boolean sel = project.outW == dims[i][0] && project.outH == dims[i][1];
            // A rectangle drawn at the ratio's real proportions.
            View shape = new View(this);
            float k = dp(46) / (float) Math.max(dims[i][0], dims[i][1]);
            LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                    Math.round(dims[i][0] * k), Math.round(dims[i][1] * k));
            shape.setLayoutParams(slp);
            shape.setBackground(sel ? ThemeHelper.primaryGradient(dp(6))
                    : ThemeHelper.rounded(0, dp(6), dp(2), text2Color()));
            View tile = optionTile(shape, names[i], descs[i], sel, () -> {
                sh.dialog.dismiss();
                if (project.outW == dims[fi][0] && project.outH == dims[fi][1]) return;
                pushUndo();
                project.outW = dims[fi][0];
                project.outH = dims[fi][1];
                store.save(project);
                refreshAll();
                toast("\uD83D\uDCD0 " + names[fi]);
            });
            ratioRow.addView(tile, tileParams(i));
        }

        body.addView(makeSectionLabel(I18n.t(this, "Fill the frame", "\u05DE\u05D9\u05DC\u05D5\u05D9 \u05D4\u05DE\u05E1\u05D2\u05E8\u05EA",
                "Rellenar el cuadro", "Remplir le cadre", "Bild f\u00FCllen")));
        final String[] modes = {"fit", "fill", "blur"};
        final String[] modeNames = {
                I18n.t(this, "Fit", "\u05D4\u05EA\u05D0\u05DE\u05D4", "Ajustar", "Ajuster", "Einpassen"),
                I18n.t(this, "Fill", "\u05DE\u05D9\u05DC\u05D5\u05D9", "Rellenar", "Remplir", "F\u00FCllen"),
                I18n.t(this, "Blur", "\u05D8\u05E9\u05D8\u05D5\u05E9", "Desenfoque", "Flou", "Unsch\u00E4rfe")};
        final String[] modeDescs = {
                I18n.t(this, "Whole picture, with bars", "\u05DB\u05DC \u05D4\u05EA\u05DE\u05D5\u05E0\u05D4, \u05E2\u05DD \u05E4\u05E1\u05D9\u05DD"),
                I18n.t(this, "Zoom to cover, no bars", "\u05D6\u05D5\u05DD \u05DC\u05DB\u05D9\u05E1\u05D5\u05D9, \u05D1\u05DC\u05D9 \u05E4\u05E1\u05D9\u05DD"),
                I18n.t(this, "Blurred backdrop", "\u05E8\u05E7\u05E2 \u05DE\u05D8\u05D5\u05E9\u05D8\u05E9")};
        LinearLayout modeRow = new LinearLayout(this);
        modeRow.setOrientation(LinearLayout.HORIZONTAL);
        body.addView(modeRow);
        String cur = project.canvasMode == null ? "fit" : project.canvasMode;
        for (int i = 0; i < modes.length; i++) {
            final int fi = i;
            View art = canvasModeArt(modes[i]);
            View tile = optionTile(art, modeNames[i], modeDescs[i], modes[i].equals(cur), () -> {
                sh.dialog.dismiss();
                if (modes[fi].equals(project.canvasMode)) return;
                pushUndo();
                project.canvasMode = modes[fi];
                store.save(project);
                refreshAll();
                toast(modeNames[fi] + " \u2713");
            });
            modeRow.addView(tile, tileParams(i));
        }
        sh.dialog.show();
    }

    LinearLayout.LayoutParams tileParams(int index) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f);
        if (index > 0) lp.setMarginStart(dp(8));
        lp.bottomMargin = dp(8);
        return lp;
    }

    /** A selectable card: illustration on top, title and a short description below. */
    View optionTile(View art, String title, String desc, boolean selected, Runnable onTap) {
        LinearLayout t = new LinearLayout(this);
        t.setOrientation(LinearLayout.VERTICAL);
        t.setGravity(Gravity.CENTER_HORIZONTAL);
        t.setPadding(dp(6), dp(12), dp(6), dp(10));
        t.setBackground(ThemeHelper.rounded(ThemeHelper.cardAlt(this), dp(12), selected ? dp(2) : 0, BRAND));
        android.widget.FrameLayout artBox = new android.widget.FrameLayout(this);
        artBox.setLayoutParams(new LinearLayout.LayoutParams(dp(56), dp(52)));
        android.widget.FrameLayout.LayoutParams alp = new android.widget.FrameLayout.LayoutParams(
                art.getLayoutParams() != null ? art.getLayoutParams().width : dp(40),
                art.getLayoutParams() != null ? art.getLayoutParams().height : dp(40), Gravity.CENTER);
        artBox.addView(art, alp);
        t.addView(artBox);
        TextView tt = new TextView(this);
        tt.setText(title);
        tt.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        tt.setTypeface(ThemeHelper.display());
        tt.setTextColor(text1Color());
        tt.setGravity(Gravity.CENTER);
        tt.setPadding(0, dp(6), 0, 0);
        t.addView(tt);
        TextView dd = new TextView(this);
        dd.setText(desc);
        dd.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        dd.setTextColor(text2Color());
        dd.setGravity(Gravity.CENTER);
        dd.setMaxLines(2);
        t.addView(dd);
        t.setClickable(true);
        t.setOnClickListener(v -> {
            vibrateTick();
            onTap.run();
        });
        return t;
    }

    /** Small illustration of a canvas mode: a frame with a landscape picture inside. */
    private View canvasModeArt(String mode) {
        android.widget.FrameLayout f = new android.widget.FrameLayout(this);
        f.setLayoutParams(new LinearLayout.LayoutParams(dp(30), dp(50)));
        if ("blur".equals(mode)) {
            f.setBackground(ThemeHelper.aurora(dp(6)));
            f.setAlpha(0.95f);
        } else {
            f.setBackground(ThemeHelper.rounded(0xFF0B0C10, dp(6), dp(1), text2Color()));
        }
        View pic = new View(this);
        pic.setBackground(ThemeHelper.primaryGradient(dp(3)));
        int pw = "fill".equals(mode) ? dp(30) : dp(30);
        int ph = "fill".equals(mode) ? dp(50) : dp(18);
        f.addView(pic, new android.widget.FrameLayout.LayoutParams(pw, ph, Gravity.CENTER));
        return f;
    }

    /** Language picker: switches cleanly across all 5 languages without killing the process. */
    private void openLanguagePicker() {
        String cur = LocaleHelper.getLang(this);
        openChoiceSheet(getString(R.string.language_title),
                R.drawable.ic_text,
                LocaleHelper.NAMES,
                new String[]{"RTL \u2022 \u05E2\u05D1\u05E8\u05D9\u05EA", "LTR \u2022 English", "LTR \u2022 Espa\u00F1ol", "LTR \u00B7 Fran\u00E7ais", "LTR \u00B7 Deutsch"},
                which -> {
                    String lang = LocaleHelper.CODES[which];
                    if (!lang.equals(cur)) {
                        if (project != null) store.save(project);
                        LocaleHelper.setLang(this, lang);
                        LocaleHelper.applyLanguageChange(this);
                    }
                });
    }

    android.widget.EditText styledEdit() {
        android.widget.EditText et =
                new android.widget.EditText(this);
        et.setTextColor(text1Color());
        et.setHintTextColor(text2Color());
        int pad = dp(12);
        et.setPadding(pad, pad, pad, pad);
        LinearLayout.LayoutParams lp =
                new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams
                                .MATCH_PARENT,
                        LinearLayout.LayoutParams
                                .WRAP_CONTENT);
        lp.setMargins(0, 0, 0, dp(8));
        et.setLayoutParams(lp);
        return et;
    }

    interface ImagePickCb {
        void onPick(android.net.Uri uri);
    }

    private ImagePickCb pendingImagePick;

    void pickImageFor(ImagePickCb cb) {
        pendingImagePick = cb;
        Intent intent =
                new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.setType("image/*");
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        try {
            startActivityForResult(
                    Intent.createChooser(intent,
                            "Pick photo"),
                    REQ_PICK_BA_IMAGE);
        } catch (Exception e) {
            toast("No gallery app found");
        }
    }


    // ---------------- Backup / Restore ----------------

    private static final int REQ_BACKUP_SAVE = 1005;
    private static final int REQ_BACKUP_OPEN = 1006;
    private java.io.File pendingBackupZip;

    private void openBackupDialog() {
        openChoiceSheet(getString(R.string.menu_backup),
                R.drawable.ic_backup,
                new String[]{"Save backup",
                        "Restore backup"},
                new String[]{
                        "Pick a folder, e.g. Google Drive",
                        "Load a .novacut.zip file"},
                which -> {
                    if (which == 0) saveBackupTo();
                    else restoreBackupFrom();
                });
    }

    private void saveBackupTo() {
        new Thread(() -> {
            try {
                java.io.File zip = com.novacut.mobile.backup
                        .ProjectBundle.createBackup(this,
                                project);
                pendingBackupZip = zip;
                runOnUiThread(() -> {
                    android.content.Intent i =
                            new android.content.Intent(
                                    android.content.Intent
                                            .ACTION_CREATE_DOCUMENT);
                    i.addCategory(
                            android.content.Intent
                                    .CATEGORY_OPENABLE);
                    i.setType("application/zip");
                    String safe = project.name.replaceAll(
                            "[^\\p{L}\\p{N}_-]", "_");
                    i.putExtra(
                            android.content.Intent
                                    .EXTRA_TITLE,
                            safe + ".novacut.zip");
                    startActivityForResult(i,
                            REQ_BACKUP_SAVE);
                });
            } catch (Exception e) {
                runOnUiThread(() -> toast("Backup failed: "
                        + e.getMessage()));
            }
        }).start();
    }

    private void restoreBackupFrom() {
        android.content.Intent i = new android.content.Intent(
                android.content.Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(
                android.content.Intent.CATEGORY_OPENABLE);
        i.setType("application/zip");
        startActivityForResult(i, REQ_BACKUP_OPEN);
    }

    /** Generated music: pick a mood, it becomes a music clip. */
    private void openMusicDialog() {
        String[] names = new String[com.novacut.mobile.audio
                .MusicGen.MOODS.length];
        for (int i = 0; i < names.length; i++) {
            com.novacut.mobile.audio.MusicGen.Mood m =
                    com.novacut.mobile.audio
                            .MusicGen.MOODS[i];
            names[i] = m.name + " - " + m.desc;
        }
        String[] descs = new String[com.novacut.mobile.audio
                .MusicGen.MOODS.length];
        String[] shortNames = new String[names.length];
        for (int i = 0; i < descs.length; i++) {
            com.novacut.mobile.audio.MusicGen.Mood m =
                    com.novacut.mobile.audio
                            .MusicGen.MOODS[i];
            shortNames[i] = m.name;
            descs[i] = m.desc;
        }
        openChoiceSheet(I18n.t(this, "Background Music", "\u05DE\u05D5\u05D6\u05D9\u05E7\u05EA \u05E8\u05E7\u05E2", "M\u00FAsica de Fondo", "Musique de Fond", "Hintergrundmusik"),
                R.drawable.ic_audio, shortNames, descs,
                which -> {
                    StudioProgress pd =
                            new StudioProgress(this);
                    pd.setTitle(tr("Music"));
                    pd.setMessage(tr("Composing..."));
                    pd.setCancelable(false);
                    pd.show();
                    new Thread(() -> {
                        try {
                            java.io.File f =
                                    com.novacut.mobile.audio
                                            .MusicGen.make(this,
                                                    com.novacut.mobile
                                                            .audio.MusicGen
                                                            .MOODS[which]
                                                            .id);
                            runOnUiThread(() -> {
                                pd.dismiss();
                                pushUndo();
                                com.novacut.mobile.models
                                        .AudioClip a =
                                        new com.novacut.mobile
                                                .models.AudioClip();
                                a.type = "music";
                                a.src = f.getAbsolutePath();
                                a.name = com.novacut.mobile.audio
                                        .MusicGen.MOODS[which]
                                        .name + " music";
                                a.startMs = 0;
                                a.volume = 0.8f;
                                project.audioTracks.add(a);
                                store.save(project);
                                refreshClips();
                                refreshAudioSheet();
                                toast("Music added");
                            });
                        } catch (Exception e) {
                            runOnUiThread(() -> {
                                pd.dismiss();
                                toast("Music failed: "
                                        + e.getMessage());
                            });
                        }
                    }).start();
                });
    }

    // ---------------- Audio tools: Record / SFX / TTS ----------------

    // ---- Semantic Theme-Aware Palette ----
    static final int BRAND = 0xFFFF7A1A;
    private int cardBgColor() { return ThemeHelper.cardBg(this); }
    int cardBorderColor() { return ThemeHelper.border(this); }
    int text1Color() { return ThemeHelper.text(this); }
    int text2Color() { return ThemeHelper.text2(this); }
    private int surfaceColor() { return ThemeHelper.surface(this); }
    int chipBgColor() { return ThemeHelper.chipBg(this); }

    private android.graphics.drawable.GradientDrawable cardBackground() {
        android.graphics.drawable.GradientDrawable d =
                new android.graphics.drawable.GradientDrawable();
        d.setColor(ThemeHelper.cardBg(this));
        d.setCornerRadius(dp(14));
        d.setStroke(dp(1), ThemeHelper.border(this));
        return d;
    }

    /** Friendly name for a clip row (falls back to filename). */
    String clipDisplayName(Clip c) {
        if (c.name != null && !c.name.isEmpty()) return c.name;
        if ("color".equals(c.type)) return "Color";
        return shortName(c.src);
    }

    /** Friendly name for an audio row (falls back to filename). */
    private String audioDisplayName(
            com.novacut.mobile.models.AudioClip a) {
        if (a.name != null && !a.name.isEmpty()) return a.name;
        return shortName(a.src);
    }



    /** Toggles microphone voiceover recording. */
    private void toggleVoiceRecord() {
        if (voiceRecorder.isRecording()) {
            stopVoiceRecord();
            return;
        }
        if (Build.VERSION.SDK_INT >= 23
                && checkSelfPermission(
                        android.Manifest.permission
                                .RECORD_AUDIO)
                != android.content.pm.PackageManager
                        .PERMISSION_GRANTED) {
            requestPermissions(
                    new String[]{
                            android.Manifest.permission
                                    .RECORD_AUDIO},
                    1004);
            toast("Microphone permission needed");
            return;
        }
        try {
            voiceRecorder.start(this);
            if (recordBtn != null) recordBtn.setText(tr("Stop"));
            toast("Recording voiceover...");
        } catch (Exception e) {
            toast("Record failed: " + e.getMessage());
        }
    }

    private void stopVoiceRecord() {
        java.io.File f = voiceRecorder.stop();
        if (recordBtn != null) recordBtn.setText(tr("Record"));
        if (f == null) {
            toast("Recording too short");
            return;
        }
        pushUndo();
        com.novacut.mobile.models.AudioClip a =
                new com.novacut.mobile.models.AudioClip();
        a.type = "voice";
        a.src = f.getAbsolutePath();
        a.name = tr("Voiceover");
        a.startMs = preview != null ? preview.getTimeMs()
                : 0;
        a.volume = 1.0f;
        project.audioTracks.add(a);
        store.save(project);
        refreshClips();
        toast("Voiceover added");
    }

    /** Picks a built-in sound effect and adds it at the playhead. */
    private void openSfxDialog() {
        String[] names = new String[com.novacut.mobile.audio
                .SfxBank.EFFECTS.length];
        for (int i = 0; i < names.length; i++) {
            com.novacut.mobile.audio.SfxBank.Effect e =
                    com.novacut.mobile.audio
                            .SfxBank.EFFECTS[i];
            names[i] = e.name + " - " + e.desc;
        }
        String[] descs = new String[com.novacut.mobile.audio
                .SfxBank.EFFECTS.length];
        for (int i = 0; i < descs.length; i++) {
            descs[i] = com.novacut.mobile.audio
                    .SfxBank.EFFECTS[i].desc;
        }
        openChoiceSheet(I18n.t(this, "Sound Effects (SFX)", "\u05D0\u05E4\u05E7\u05D8\u05D9\u05DD \u05E7\u05D5\u05DC\u05D9\u05D9\u05DD", "Efectos de Sonido", "Effets Sonores", "Soundeffekte"),
                R.drawable.ic_sfx, names, descs,
                which -> {
                    try {
                        java.io.File f = com.novacut.mobile
                                .audio.SfxBank.make(this,
                                        com.novacut.mobile.audio
                                                .SfxBank.EFFECTS[which]
                                                .name);
                        pushUndo();
                        com.novacut.mobile.models.AudioClip
                                a = new com.novacut.mobile.models
                                .AudioClip();
                        a.type = "sfx";
                        a.src = f.getAbsolutePath();
                        a.name = com.novacut.mobile.audio
                                .SfxBank.EFFECTS[which].name;
                        a.startMs = preview != null
                                ? preview.getTimeMs() : 0;
                        a.volume = 1.0f;
                        project.audioTracks.add(a);
                        store.save(project);
                        refreshClips();
                        refreshAudioSheet();
                        toast("SFX added");
                    } catch (Exception e) {
                        toast("SFX failed: "
                                + e.getMessage());
                    }
                });
    }

    /** Generates speech from text and adds it as an audio clip. */
    private void openTtsDialog() {
        openTextInputSheet(I18n.t(this, "Text to Speech (TTS)", "\u05D4\u05E7\u05E8\u05D0\u05EA \u05D8\u05E7\u05E1\u05D8 \u05DC\u05D3\u05D9\u05D1\u05D5\u05E8", "Texto a Voz", "Synth\u00E8se Vocale", "Text-zu-Sprache"),
                tr("Type text to speak..."), tr("Generate"), false,
                text -> generateTts(text));
    }

    private void generateTts(String text) {
        StudioProgress pd = new StudioProgress(this);
        pd.setTitle(tr("TTS"));
        pd.setMessage(tr("Generating speech..."));
        pd.setCancelable(false);
        pd.show();
        final android.speech.tts.TextToSpeech[] holder =
                new android.speech.tts.TextToSpeech[1];
        holder[0] = new android.speech.tts.TextToSpeech(this,
                status -> {
                    android.speech.tts.TextToSpeech tts =
                            holder[0];
                    if (status != android.speech.tts
                            .TextToSpeech.SUCCESS) {
                        runOnUiThread(() -> {
                            pd.dismiss();
                            toast("TTS engine not ready");
                        });
                        return;
                    }
                    try {
                        java.io.File out =
                                new java.io.File(
                                        getFilesDir(),
                                        "tts_"
                                                + System
                                                .currentTimeMillis()
                                                + ".wav");
                        String uid = "novacut_tts";
                        tts.setOnUtteranceProgressListener(
                                new android.speech.tts
                                        .UtteranceProgressListener() {
                                    @Override
                                    public void onStart(
                                            String id) {
                                    }

                                    @Override
                                    public void onDone(
                                            String id) {
                                        runOnUiThread(() -> {
                                            pd.dismiss();
                                            addTtsClip(out);
                                        });
                                    }

                                    @Override
                                    public void onError(
                                            String id) {
                                        runOnUiThread(() -> {
                                            pd.dismiss();
                                            toast("TTS failed");
                                        });
                                    }

                                    @Override
                                    public void onError(
                                            String id,
                                            int code) {
                                        onError(id);
                                    }
                                });
                        java.util.HashMap<String,
                                String> params =
                                new java.util.HashMap<>();
                        params.put(android.speech.tts
                                        .TextToSpeech.Engine
                                        .KEY_PARAM_UTTERANCE_ID,
                                uid);
                        //noinspection deprecation
                        int r = tts.synthesizeToFile(
                                text, params,
                                out.getAbsolutePath());
                        if (r != android.speech.tts
                                .TextToSpeech.SUCCESS) {
                            runOnUiThread(() -> {
                                pd.dismiss();
                                toast("TTS failed to start");
                            });
                        }
                    } catch (Exception e) {
                        runOnUiThread(() -> {
                            pd.dismiss();
                            toast("TTS error: "
                                    + e.getMessage());
                        });
                    }
                });
        // Shut the engine down after a grace period; the
        // utterance listener fires before this.
        new Thread(() -> {
            try {
                Thread.sleep(30000);
            } catch (InterruptedException ignored) {
            }
            try {
                if (holder[0] != null) holder[0].shutdown();
            } catch (Exception ignored) {
            }
        }).start();
    }

    private void addTtsClip(java.io.File out) {
        if (!out.exists() || out.length() < 1024) {
            toast("TTS produced no audio");
            return;
        }
        pushUndo();
        com.novacut.mobile.models.AudioClip a =
                new com.novacut.mobile.models.AudioClip();
        a.type = "tts";
        a.src = out.getAbsolutePath();
        a.name = tr("Voice");
        a.startMs = preview != null ? preview.getTimeMs()
                : 0;
        a.volume = 1.0f;
        project.audioTracks.add(a);
        store.save(project);
        refreshClips();
        refreshAudioSheet();
        toast("Voice clip added");
    }

    @Override
    public void onRequestPermissionsResult(int requestCode,
                                           String[] permissions,
                                           int[] grantResults) {
        super.onRequestPermissionsResult(requestCode,
                permissions, grantResults);
        if (requestCode == 1004
                && grantResults.length > 0
                && grantResults[0]
                == android.content.pm.PackageManager
                .PERMISSION_GRANTED) {
            // Mic granted: start recording right away.
            toggleVoiceRecord();
        }
    }

    private void openAudioPicker() {        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.setType("audio/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        try {
            startActivityForResult(
                    Intent.createChooser(intent, "Select audio"),
                    REQ_PICK_AUDIO);
        } catch (Exception e) {
            toast("No file app found");
        }
    }

    private void importAudioList(List<Uri> uris) {
        final StudioProgress pd = new StudioProgress(this);
        pd.setMessage(I18n.t(this, "Importing audio\u2026", "\u05DE\u05D9\u05D9\u05D1\u05D0 \u05E9\u05DE\u05E2\u2026",
                "Importando audio\u2026", "Importation audio\u2026", "Importiere Audio\u2026"));
        pd.setCancelable(false);
        pd.show();
        new Thread(() -> {
            final List<AudioClip> ready = new java.util.ArrayList<>();
            for (Uri uri : uris) {
                AudioClip a = buildAudioFromUri(uri);
                if (a != null) ready.add(a);
            }
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                try {
                    pd.dismiss();
                } catch (Exception ignored) {
                }
                if (ready.isEmpty()) {
                    toast(I18n.t(this, "Could not import audio", "\u05DC\u05D0 \u05D4\u05E6\u05DC\u05D7\u05E0\u05D5 \u05DC\u05D9\u05D9\u05D1\u05D0 \u05E9\u05DE\u05E2"));
                    return;
                }
                pushUndo();
                for (AudioClip a : ready) {
                    a.startMs = maxAudioEnd();
                    project.audioTracks.add(a);
                }
                store.save(project);
                refreshClips();
                toast(I18n.t(this, ready.size() + " added \u2713", "\u05E0\u05D5\u05E1\u05E4\u05D5 " + ready.size() + " \u2713"));
            });
        }, "novacut-audio-import").start();
    }

    /** Copies one audio URI into app storage and returns a track for it (null on failure). */
    private AudioClip buildAudioFromUri(Uri uri) {
        File dest = files.copyToPrivateStorage(uri, false);
        if (dest == null) return null;

        long naturalMs = files.probeVideoDuration(
                dest.getAbsolutePath());
        if (naturalMs <= 0) {
            try {
                dest.delete();
            } catch (Exception ignored) {}
            return null;
        }

        AudioClip a = new AudioClip();
        a.type = "music";
        a.src = dest.getAbsolutePath();
        a.name = files.displayNameOf(uri);
        a.durationMs = naturalMs;
        a.volume = 1.0f;
        return a;
    }

    // ---------------- Preview ----------------

    /** Converts preview screen coords to 0..1 video coords. */
    private float[] screenToVideo(float sx, float sy) {
        int vw = preview.getWidth();
        int vh = preview.getHeight();
        if (vw == 0 || vh == 0)
            return new float[]{0.5f, 0.5f};
        // Account for letterboxing (centered video)
        float videoAspect = project.outW > 0
                && project.outH > 0
                        ? (float) project.outW
                                / project.outH
                        : 9f / 16f;
        float viewAspect = (float) vw / vh;
        float dw, dh, ox, oy;
        if (viewAspect > videoAspect) {
            dh = vh;
            dw = vh * videoAspect;
            ox = (vw - dw) / 2;
            oy = 0;
        } else {
            dw = vw;
            dh = vw / videoAspect;
            ox = 0;
            oy = (vh - dh) / 2;
        }
        float vx = (sx - ox) / dw;
        float vy = (sy - oy) / dh;
        vx = Math.max(0, Math.min(1, vx));
        vy = Math.max(0, Math.min(1, vy));
        return new float[]{vx, vy};
    }

    /** Finds text layer at screen point (topmost first). */
    private TextLayer hitTestText(float sx, float sy) {
        if (project.textLayers == null) return null;
        float[] vc = screenToVideo(sx, sy);
        long now = 0;
        try {
            if (preview != null)
                now = preview.getTimeMs();
        } catch (Exception ignored) {
        }
        // Check from topmost (last) to bottom
        for (int i = project.textLayers.size() - 1;
             i >= 0; i--) {
            TextLayer t = project.textLayers.get(i);
            if (t == null) continue;
            if (now < t.startMs
                    || now > t.startMs + t.durationMs)
                continue;
            // Approximate hit box (generous)
            float dx = Math.abs(vc[0] - t.posX);
            float dy = Math.abs(vc[1] - t.posY);
            if (dx < 0.25f && dy < 0.15f) {
                return t;
            }
        }
        return null;
    }

    /** Finds shape at screen point. */
    private com.novacut.mobile.models.ShapeLayer
            hitTestShape(float sx, float sy) {
        if (project.shapes == null) return null;
        float[] vc = screenToVideo(sx, sy);
        long now = 0;
        try {
            if (preview != null)
                now = preview.getTimeMs();
        } catch (Exception ignored) {
        }
        for (int i = project.shapes.size() - 1;
             i >= 0; i--) {
            com.novacut.mobile.models.ShapeLayer sh =
                    project.shapes.get(i);
            if (sh == null) continue;
            if (now < sh.startMs
                    || now > sh.startMs + sh.durationMs)
                continue;
            float dx = Math.abs(vc[0] - sh.posX);
            float dy = Math.abs(vc[1] - sh.posY);
            float r = sh.size / 2 + 0.05f;
            if (dx < r && dy < r) {
                return sh;
            }
        }
        return null;
    }

    private void togglePlay() {
        if (preview == null) return;
        if (preview.isPlaying()) {
            preview.pause();
        } else {
            preview.play();
        }
        syncPlayOverlay();
        if (timeline != null) timeline.sync();
    }



    /** Shows the centered play button only when paused. */
    void syncPlayOverlay() {
        if (preview != null && transportPlayBtn != null) {
            Ui.setIcon(transportPlayBtn, preview.isPlaying() ? R.drawable.ic_pause : R.drawable.ic_play, text1Color(), 26);
        }
        updateTransportTime();
        if (playOverlay == null || preview == null) return;
        playOverlay.setVisibility(
                preview.isPlaying() ? TextView.GONE
                        : TextView.VISIBLE);
    }

    private void updateTransportTime() {
        if (transportTimeLabel == null || project == null) return;
        long now = preview != null ? preview.getTimeMs() : 0;
        long total = project.videoDurationMs();
        transportTimeLabel.setText(formatDuration(now) + " / " + formatDuration(total));
    }

    /** Push project changes to the preview. */
    private void refreshPreview() {
        if (preview != null) {
            preview.setProject(project);
            preview.setSelectedOverlay(selectedTextId, selectedShapeId);
            syncPlayOverlay();
        }
    }

    /** Adds a marker at the playhead. */
    private void addMarker() {
        long at = 0;
        try {
            if (preview != null) {
                at = preview.getTimeMs();
            }
        } catch (Exception ignored) {
        }
        pushUndo();
        project.markers.add(at);
        java.util.Collections.sort(project.markers);
        store.save(project);
        refreshAll();
        toast(I18n.t(this, "Marker added", "\u05E1\u05D9\u05DE\u05E0\u05D9\u05D4 \u05E0\u05D5\u05E1\u05E4\u05D4", "Marcador a\u00F1adido", "Marqueur ajout\u00E9", "Marker hinzugef\u00FCgt"));
    }

    // ---------------- Helpers ----------------

    String tr(String s) {
        return UiText.tr(this, s);
    }

    void toast(String msg) {
        Toast.makeText(this, tr(msg), Toast.LENGTH_SHORT).show();
    }

    int dp(int v) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, v,
                getResources().getDisplayMetrics());
    }

    /** Tool rows scroll sideways; an open panel is exactly as wide as the screen. */
    private final class DockScroll extends HorizontalScrollView {
        DockScroll(android.content.Context ctx) {
            super(ctx);
        }

        @Override
        protected void measureChildWithMargins(View child, int parentW, int usedW, int parentH, int usedH) {
            if (!inlinePanelOpen) {
                super.measureChildWithMargins(child, parentW, usedW, parentH, usedH);
                return;
            }
            child.measure(MeasureSpec.makeMeasureSpec(MeasureSpec.getSize(parentW), MeasureSpec.EXACTLY),
                    MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
        }

        @Override
        public boolean onInterceptTouchEvent(android.view.MotionEvent ev) {
            return !inlinePanelOpen && super.onInterceptTouchEvent(ev);
        }
    }

    /** Layout for an inline tool panel inside the dock: full width. */
    LinearLayout.LayoutParams panelParams() {
        return new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
    }

    /** A vertical ScrollView that never grows taller than {@code maxHeight}. */
    static class CappedScrollView extends android.widget.ScrollView {
        private final int maxHeight;

        CappedScrollView(android.content.Context ctx, int maxHeight) {
            super(ctx);
            this.maxHeight = maxHeight;
        }

        @Override
        protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
            int size = MeasureSpec.getSize(heightMeasureSpec);
            int mode = MeasureSpec.getMode(heightMeasureSpec);
            int cap = (mode == MeasureSpec.UNSPECIFIED) ? maxHeight : Math.min(maxHeight, size);
            super.onMeasure(widthMeasureSpec, MeasureSpec.makeMeasureSpec(cap, MeasureSpec.AT_MOST));
        }
    }
}
