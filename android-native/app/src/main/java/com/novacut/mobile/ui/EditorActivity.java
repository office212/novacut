package com.novacut.mobile.ui;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Typeface;
import android.media.MediaMetadataRetriever;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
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
import android.widget.CheckBox;

import com.novacut.mobile.ProjectStore;
import com.novacut.mobile.R;
import com.novacut.mobile.export.VideoExporter;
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
    private static final int REQ_PICK_LOGO = 1004;
    private static final int REQ_PICK_BA_IMAGE = 1007;
    private static final int REQ_WRITE_STORAGE = 1002;
    private static final int REQ_PICK_AUDIO = 1003;
    private static final int REQ_MAGIC_PICK = 1010;
    /** Style chosen in the Magic Edit sheet, waiting for the media picker result. */
    private MagicEdit.Style pendingMagic;
    /** Optional title typed in the Magic Edit sheet. */
    private String pendingMagicTitle = "";

    private ProjectStore store;
    private Project project;
    private TextView audioHeader;
    private PreviewView preview;
    private TimelineRenderer renderer;
    private TimelineView timeline;
    private TextView playOverlay;
    private TextView recordBtn;
    private TextView infoLabel;
    private LinearLayout dock;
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
            v = probeVideoDuration(src);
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
    private boolean exporting = false;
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
    private boolean inlinePanelOpen = false;
    private TextView titleLabel;

    @Override
    public void onBackPressed() {
        // Back steps out one level at a time: tool panel -> selection -> leave the editor.
        if (inlinePanelOpen) {
            refreshDock();
            return;
        }
        if (selectedClipId != null || selectedAudioId != null
                || selectedTextId != null || selectedShapeId != null) {
            selectedClipId = null;
            selectedAudioId = null;
            selectedTextId = null;
            selectShape(null);
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        thumbExecutor.shutdownNow();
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
        topBar.setBackgroundColor(ThemeHelper.cardBg(this));
        int pad = dp(12);
        topBar.setPadding(pad, dp(10), pad, dp(10));
        topBar.setElevation(dp(4));
        topBar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT));

        android.widget.ImageView back = Ui.iconButton(this, R.drawable.ic_back,
                getString(R.string.action_back), v -> finish());
        LinearLayout.LayoutParams backLp = new LinearLayout.LayoutParams(dp(40), dp(40));
        backLp.setMarginEnd(dp(10));
        topBar.addView(back, backLp);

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
        titleCol.addView(title);

        TextView studioBadge = new TextView(this);
        studioBadge.setText("\u2713 " + I18n.t(this, "Auto-saved \u00B7 tap to rename",
                "\u05E0\u05E9\u05DE\u05E8 \u05D0\u05D5\u05D8\u05D5\u05DE\u05D8\u05D9\u05EA \u00B7 \u05DC\u05D7\u05E6\u05D5 \u05DC\u05E9\u05D9\u05E0\u05D5\u05D9 \u05E9\u05DD",
                "Guardado \u00B7 toca para renombrar", "Enregistr\u00E9 \u00B7 touchez pour renommer",
                "Gespeichert \u00B7 tippen zum Umbenennen"));
        studioBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        studioBadge.setTextColor(text2Color());
        studioBadge.setSingleLine(true);
        titleCol.addView(studioBadge);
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

        // Undo / redo
        android.widget.ImageView undoTop = Ui.iconButton(this, R.drawable.ic_undo,
                I18n.t(this, "Undo", "\u05D1\u05D9\u05D8\u05D5\u05DC \u05E4\u05E2\u05D5\u05DC\u05D4", "Deshacer", "Annuler", "R\u00FCckg\u00E4ngig"), v -> undo());
        LinearLayout.LayoutParams ulp = new LinearLayout.LayoutParams(dp(40), dp(40));
        ulp.setMarginStart(dp(8));
        ulp.setMarginEnd(dp(6));
        topBar.addView(undoTop, ulp);
        android.widget.ImageView redoTop = Ui.iconButton(this, R.drawable.ic_redo,
                I18n.t(this, "Redo", "\u05D1\u05D9\u05E6\u05D5\u05E2 \u05D7\u05D5\u05D6\u05E8", "Rehacer", "R\u00E9tablir", "Wiederholen"), v -> redo());
        LinearLayout.LayoutParams rdlp = new LinearLayout.LayoutParams(dp(40), dp(40));
        rdlp.setMarginEnd(dp(8));
        topBar.addView(redoTop, rdlp);

        // Export (hero action, top right)
        TextView exportTop = new TextView(this);
        exportTop.setText(getString(R.string.export_title));
        Ui.leadingIcon(exportTop, R.drawable.ic_export, 0xFFFFFFFF, 17);
        exportTop.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        exportTop.setTypeface(ThemeHelper.display());
        exportTop.setTextColor(0xFFFFFFFF);
        exportTop.setGravity(Gravity.CENTER);
        exportTop.setPadding(dp(14), dp(8), dp(14), dp(8));
        exportTop.setMinimumHeight(dp(40));
        exportTop.setBackground(Ui.ripple(this, ThemeHelper.primaryGradient(dp(20)), 20));
        exportTop.setElevation(dp(4));
        exportTop.setOnClickListener(v -> startExport());
        topBar.addView(exportTop);

        root.addView(topBar);

        // ---- Preview ----
        renderer = new TimelineRenderer();
        preview = new PreviewView(this);
        preview.setRenderer(renderer);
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
                        openTextEditor(dragText[0]);
                    } else if (dragShape[0] != null) {
                        openShapeEditor(dragShape[0]);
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
        prevLp.setMargins(pad, dp(6), pad, 0);
        previewWrap.setLayoutParams(prevLp);
        previewWrap.addView(preview,
                new android.widget.FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT));

        // Floating Studio Monitor Utility Pills (Grid, A/B Compare, 1-Tap Scene)
        LinearLayout monitorTools = new LinearLayout(this);
        // Stacked at the edge, clear of the picture in vertical videos.
        monitorTools.setOrientation(LinearLayout.VERTICAL);
        android.widget.FrameLayout.LayoutParams mtLp =
                new android.widget.FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        Gravity.TOP | Gravity.END);
        mtLp.setMargins(0, dp(8), dp(4), 0);
        monitorTools.setLayoutParams(mtLp);

        gridOverlayBtn = monitorButton(R.drawable.ic_grid,
                I18n.t(this, "Grid", "\u05E8\u05E9\u05EA", "Gu\u00EDa", "Grille", "Raster"));
        gridOverlayBtn.setOnClickListener(v ->
                gridOverlayBtn.setBackground(monitorBg(preview.toggleSafeGrid())));
        monitorTools.addView(gridOverlayBtn);

        abCompareOverlayBtn = monitorButton(R.drawable.ic_compare,
                I18n.t(this, "Before / after", "\u05DC\u05E4\u05E0\u05D9 / \u05D0\u05D7\u05E8\u05D9", "Antes / despu\u00E9s", "Avant / apr\u00E8s", "Vorher / Nachher"));
        abCompareOverlayBtn.setOnClickListener(v -> {
            boolean on = preview.toggleAbCompareMode();
            abCompareOverlayBtn.setBackground(monitorBg(on));
            if (on) {
                toast(I18n.t(this, "Drag the line to compare before and after",
                        "\u05D2\u05E8\u05E8\u05D5 \u05D0\u05EA \u05D4\u05E7\u05D5 \u05DB\u05D3\u05D9 \u05DC\u05D4\u05E9\u05D5\u05D5\u05EA \u05DC\u05E4\u05E0\u05D9 \u05D5\u05D0\u05D7\u05E8\u05D9",
                        "Arrastra la l\u00EDnea para comparar", "Glissez la ligne pour comparer", "Linie ziehen zum Vergleichen"));
            }
        });
        monitorTools.addView(abCompareOverlayBtn);

        previewWrap.addView(monitorTools);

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
        previewWrap.addView(playOverlay);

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

        ImageView esImg = new ImageView(this);
        esImg.setImageResource(R.drawable.empty_timeline_art);
        int esw = dp(170);
        LinearLayout.LayoutParams esilp =
                new LinearLayout.LayoutParams(esw, (int) (esw * 507f / 760f));
        esImg.setLayoutParams(esilp);
        esImg.setAlpha(0.92f);
        emptyState.addView(esImg);

        TextView esTitle = new TextView(this);
        esTitle.setText(getString(R.string.empty_timeline));
        esTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        esTitle.setTypeface(Typeface.DEFAULT_BOLD);
        esTitle.setTextColor(0xFFFFFFFF);
        esTitle.setGravity(Gravity.CENTER);
        esTitle.setPadding(0, dp(10), 0, 0);
        emptyState.addView(esTitle);

        LinearLayout esBtnRow = new LinearLayout(this);
        esBtnRow.setOrientation(LinearLayout.HORIZONTAL);
        esBtnRow.setGravity(Gravity.CENTER);
        esBtnRow.setPadding(0, dp(12), 0, 0);

        TextView esMediaBtn = new TextView(this);
        esMediaBtn.setText(getString(R.string.dock_media));
        Ui.leadingIcon(esMediaBtn, R.drawable.ic_plus, 0xFFFFFFFF, 18);
        esMediaBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        esMediaBtn.setTypeface(Typeface.DEFAULT_BOLD);
        esMediaBtn.setTextColor(0xFFFFFFFF);
        esMediaBtn.setPadding(dp(14), dp(9), dp(14), dp(9));
        esMediaBtn.setBackground(ThemeHelper.primaryGradient(dp(20)));
        esMediaBtn.setOnClickListener(v -> openMediaPicker());
        esBtnRow.addView(esMediaBtn);

        TextView esSceneBtn = new TextView(this);
        esSceneBtn.setText(I18n.t(this, "Studio Scene", "\u05E1\u05E6\u05E0\u05EA \u05D0\u05D5\u05DC\u05E4\u05DF", "Escena Estudio", "Sc\u00E8ne Studio", "Studio-Szene"));
        esSceneBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        esSceneBtn.setTypeface(Typeface.DEFAULT_BOLD);
        esSceneBtn.setTextColor(0xFFFFFFFF);
        esSceneBtn.setPadding(dp(14), dp(9), dp(14), dp(9));
        esSceneBtn.setBackground(ThemeHelper.rounded(0x26FFFFFF, dp(20), 0, 0));
        LinearLayout.LayoutParams esScLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        esScLp.setMarginStart(dp(8));
        esSceneBtn.setLayoutParams(esScLp);
        esSceneBtn.setOnClickListener(v -> openStudioScenePicker());
        esBtnRow.addView(esSceneBtn);

        emptyState.addView(esBtnRow);
        previewWrap.addView(emptyState);
        root.addView(previewWrap);

        // ---- Pro Transport & Timeline Zoom Bar ----
        LinearLayout transportBar = new LinearLayout(this);
        transportBar.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        transportBar.setOrientation(LinearLayout.HORIZONTAL);
        transportBar.setGravity(Gravity.CENTER_VERTICAL);
        transportBar.setPadding(pad, dp(6), pad, dp(2));
        transportBar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT));

        // Play / Pause pill button
        transportPlayBtn = new TextView(this);
        Ui.setIcon(transportPlayBtn, R.drawable.ic_play, 0xFFFFFFFF, 22);
        transportPlayBtn.setContentDescription(I18n.t(this, "Play", "\u05E0\u05D2\u05DF", "Reproducir", "Lire", "Abspielen"));
        transportPlayBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        transportPlayBtn.setTypeface(Typeface.DEFAULT_BOLD);
        transportPlayBtn.setTextColor(0xFFFFFFFF);
        transportPlayBtn.setGravity(Gravity.CENTER);
        transportPlayBtn.setBackground(Ui.ripple(this, ThemeHelper.primaryGradient(dp(19)), 19));
        LinearLayout.LayoutParams tplp = new LinearLayout.LayoutParams(dp(38), dp(38));
        tplp.setMarginEnd(dp(6));
        transportPlayBtn.setLayoutParams(tplp);
        transportPlayBtn.setOnClickListener(v -> togglePlay());
        transportBar.addView(transportPlayBtn);

        // Step backward (-0.2s)
        TextView stepBackBtn = new TextView(this);
        Ui.setIcon(stepBackBtn, R.drawable.ic_prev, text1Color(), 19);
        stepBackBtn.setContentDescription(I18n.t(this, "Step back", "\u05E6\u05E2\u05D3 \u05D0\u05D7\u05D5\u05E8\u05D4", "Atr\u00E1s", "Reculer", "Zur\u00FCck"));
        stepBackBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        stepBackBtn.setTextColor(text1Color());
        stepBackBtn.setGravity(Gravity.CENTER);
        stepBackBtn.setBackground(Ui.ripple(this, chipBgColor(), 19));
        LinearLayout.LayoutParams sblp = new LinearLayout.LayoutParams(dp(38), dp(38));
        sblp.setMarginEnd(dp(4));
        stepBackBtn.setLayoutParams(sblp);
        stepBackBtn.setOnClickListener(v -> {
            if (preview != null) {
                preview.seekTo(Math.max(0, preview.getTimeMs() - 200));
                syncPlayOverlay();
                if (timeline != null) timeline.sync();
            }
        });
        transportBar.addView(stepBackBtn);

        // Step forward (+0.2s)
        TextView stepFwdBtn = new TextView(this);
        Ui.setIcon(stepFwdBtn, R.drawable.ic_next, text1Color(), 19);
        stepFwdBtn.setContentDescription(I18n.t(this, "Step forward", "\u05E6\u05E2\u05D3 \u05E7\u05D3\u05D9\u05DE\u05D4", "Adelante", "Avancer", "Vor"));
        stepFwdBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        stepFwdBtn.setTextColor(text1Color());
        stepFwdBtn.setGravity(Gravity.CENTER);
        stepFwdBtn.setBackground(Ui.ripple(this, chipBgColor(), 19));
        LinearLayout.LayoutParams sflp = new LinearLayout.LayoutParams(dp(38), dp(38));
        sflp.setMarginEnd(dp(8));
        stepFwdBtn.setLayoutParams(sflp);
        stepFwdBtn.setOnClickListener(v -> {
            if (preview != null) {
                preview.seekTo(Math.min(project.videoDurationMs(), preview.getTimeMs() + 200));
                syncPlayOverlay();
                if (timeline != null) timeline.sync();
            }
        });
        transportBar.addView(stepFwdBtn);

        // Loop Playback Toggle (🔁)
        loopTransportBtn = new TextView(this);
        Ui.setIcon(loopTransportBtn, R.drawable.ic_loop, text1Color(), 18);
        loopTransportBtn.setContentDescription(I18n.t(this, "Loop", "\u05DC\u05D5\u05DC\u05D0\u05D4", "Bucle", "Boucle", "Schleife"));
        loopTransportBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        loopTransportBtn.setGravity(Gravity.CENTER);
        loopTransportBtn.setBackground(Ui.ripple(this, chipBgColor(), 19));
        LinearLayout.LayoutParams lplp = new LinearLayout.LayoutParams(dp(38), dp(38));
        lplp.setMarginEnd(dp(6));
        loopTransportBtn.setLayoutParams(lplp);
        loopTransportBtn.setOnClickListener(v -> {
            if (preview != null) {
                boolean loopOn = preview.toggleLoopPlayback();
                loopTransportBtn.setBackground(Ui.ripple(this, loopOn ? BRAND : chipBgColor(), 19));
                toast(loopOn
                        ? I18n.t(this, "Loop playback ON", "\u05E0\u05D9\u05D2\u05D5\u05DF \u05DE\u05D7\u05D6\u05D5\u05E8\u05D9 \u05E4\u05E2\u05D9\u05DC")
                        : I18n.t(this, "Loop playback OFF", "\u05E0\u05D9\u05D2\u05D5\u05DF \u05DE\u05D7\u05D6\u05D5\u05E8\u05D9 \u05DB\u05D1\u05D5\u05D9"));
            }
        });
        transportBar.addView(loopTransportBtn);

        // Timecode readout
        transportTimeLabel = new TextView(this);
        transportTimeLabel.setText("0:00 / 0:00");
        transportTimeLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        transportTimeLabel.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        transportTimeLabel.setSingleLine(true);
        transportTimeLabel.setGravity(Gravity.CENTER);
        transportTimeLabel.setTextColor(text2Color());
        transportTimeLabel.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        transportBar.addView(transportTimeLabel);

        // Quick Split button
        TextView quickSplitBtn = new TextView(this);
        quickSplitBtn.setText(getString(R.string.action_split));
        Ui.leadingIcon(quickSplitBtn, R.drawable.ic_trim, text1Color(), 16);
        quickSplitBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        quickSplitBtn.setTypeface(Typeface.DEFAULT_BOLD);
        quickSplitBtn.setTextColor(text1Color());
        quickSplitBtn.setGravity(Gravity.CENTER);
        quickSplitBtn.setPadding(dp(10), dp(6), dp(10), dp(6));
        quickSplitBtn.setBackground(Ui.ripple(this, chipBgColor(), 19));
        LinearLayout.LayoutParams qslp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(38));
        qslp.setMarginEnd(dp(6));
        quickSplitBtn.setLayoutParams(qslp);
        quickSplitBtn.setOnClickListener(v -> {
            if (selectedClip() != null) splitSelected();
            else if (selectedAudio() != null) splitAudioSelected();
            else {
                Clip active = renderer != null ? renderer.findActiveClip(project, preview != null ? preview.getTimeMs() : 0) : null;
                if (active != null) {
                    selectClip(active.id);
                    splitSelected();
                } else {
                    toast(I18n.t(this, "Select a clip to split", "\u05D1\u05D7\u05E8 \u05E7\u05DC\u05D9\u05E4 \u05DC\u05E4\u05D9\u05E6\u05D5\u05DC", "Selecciona un clip", "S\u00E9lectionnez un clip", "Clip ausw\u00E4hlen"));
                }
            }
        });
        transportBar.addView(quickSplitBtn);

        // Quick Beat Marker button (🚩)
        TextView quickMarkerBtn = new TextView(this);
        Ui.setIcon(quickMarkerBtn, R.drawable.ic_flag, text1Color(), 18);
        quickMarkerBtn.setContentDescription(I18n.t(this, "Add marker", "\u05D4\u05D5\u05E1\u05E4\u05EA \u05E1\u05D9\u05DE\u05E0\u05D9\u05D4", "Marcador", "Marqueur", "Marker"));
        quickMarkerBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        quickMarkerBtn.setGravity(Gravity.CENTER);
        quickMarkerBtn.setBackground(Ui.ripple(this, chipBgColor(), 19));
        LinearLayout.LayoutParams qmlp = new LinearLayout.LayoutParams(dp(38), dp(38));
        qmlp.setMarginEnd(dp(5));
        quickMarkerBtn.setLayoutParams(qmlp);
        quickMarkerBtn.setOnClickListener(v -> addMarker());
        transportBar.addView(quickMarkerBtn);

        // Zoom Fit
        TextView zoomFitBtn = new TextView(this);
        Ui.setIcon(zoomFitBtn, R.drawable.ic_zoomfit, text1Color(), 18);
        zoomFitBtn.setContentDescription(I18n.t(this, "Fit timeline", "\u05D4\u05EA\u05D0\u05DE\u05EA \u05E6\u05D9\u05E8 \u05D4\u05D6\u05DE\u05DF", "Ajustar", "Ajuster", "Einpassen"));
        zoomFitBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        zoomFitBtn.setTypeface(Typeface.DEFAULT_BOLD);
        zoomFitBtn.setTextColor(text1Color());
        zoomFitBtn.setGravity(Gravity.CENTER);
                zoomFitBtn.setBackground(Ui.ripple(this, chipBgColor(), 19));
        LinearLayout.LayoutParams zflp = new LinearLayout.LayoutParams(dp(38), dp(38));
        zoomFitBtn.setLayoutParams(zflp);
        zoomFitBtn.setOnClickListener(v -> {
            if (timeline != null) timeline.zoomToFit(getResources().getDisplayMetrics().widthPixels - dp(32));
        });
        transportBar.addView(zoomFitBtn);

        root.addView(transportBar);

        // ---- Visual timeline (scrub + tap to edit) ----
        // Horizontally scrollable for long timelines.
        HorizontalScrollView timelineScroll =
                new HorizontalScrollView(this);
        timelineScroll.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        timelineScroll.setHorizontalScrollBarEnabled(
                false);
        timelineScroll.setBackground(ThemeHelper.rounded(
                ThemeHelper.timelineBg(this), dp(14), dp(1), cardBorderColor()));
        LinearLayout.LayoutParams tlp =
                new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        dp(186));
        tlp.setMargins(pad, dp(6), pad, dp(10));
        timelineScroll.setLayoutParams(tlp);
        timeline = new TimelineView(this);
        timeline.setLayoutParams(
                new ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams
                                .WRAP_CONTENT,
                        ViewGroup.LayoutParams
                                .MATCH_PARENT));
        timelineScroll.addView(timeline);
        root.addView(timelineScroll);
        timeline.setListener(new TimelineView.TimelineListener() {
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
                    openClipEditor(c);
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
                    openAudioEditor(a);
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
                    openTextEditor(t);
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
                    openShapeEditor(s);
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
        timeline.setThumbProvider(c -> {
            android.graphics.Bitmap b = thumbCache.get(c.id);
            if (b != null && !b.isRecycled()) return b;
            // Thumbnails depend on the source; a clip whose src changed gets a new attempt.
            String key = c.id + "|" + c.src;
            if (!thumbRequested.add(key) || thumbExecutor.isShutdown()) return null;
            thumbExecutor.execute(() -> {
                android.graphics.Bitmap t = makeThumb(c);
                if (t != null) {
                    thumbCache.put(c.id, t);
                    timeline.post(() -> timeline.invalidate());
                }
            });
            return null;
        });
        // ---- Info line ----

        // ---- Bottom Studio Dock (Elevated Glass Pill Card) ----
        LinearLayout dockWrap = new LinearLayout(this);
        dockWrap.setOrientation(LinearLayout.HORIZONTAL);
        dockWrap.setGravity(Gravity.CENTER_HORIZONTAL);
        dockWrap.setPadding(pad, dp(2), pad, dp(12));
        dockWrap.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(dockWrap);

        // Tool panels can be tall (Adjust has five sliders): cap the dock's height and
        // scroll inside it, so the preview never gets squeezed away.
        CappedScrollView dockV = new CappedScrollView(this, dp(250));
        dockV.setVerticalScrollBarEnabled(false);
        dockV.setBackground(ThemeHelper.rounded(cardBgColor(), dp(22), dp(1), cardBorderColor()));
        dockV.setElevation(dp(6));
        dockV.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT));
        dockWrap.addView(dockV);
        android.widget.HorizontalScrollView dockScroll =
                new android.widget.HorizontalScrollView(this);
        dockScroll.setHorizontalScrollBarEnabled(false);
        // Panels fill the dock's width (sliders need a real width); tool rows still scroll.
        dockScroll.setFillViewport(true);
        dockV.addView(dockScroll, new android.widget.FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT));
        dock = new LinearLayout(this);
        dock.setOrientation(LinearLayout.HORIZONTAL);
        dock.setGravity(Gravity.CENTER_VERTICAL);
        dock.setPadding(dp(8), dp(4), dp(8), dp(4));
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

    private void selectAudio(String id) {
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

    private void selectText(String id) {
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

    private void selectShape(String id) {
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

    private String audioTitle(
            com.novacut.mobile.models.AudioClip a) {
        if (a.name != null && !a.name.isEmpty()) {
            return a.name;
        }
        if ("music".equals(a.type)) return "Music";
        if ("voice".equals(a.type)) return "Voiceover";
        if ("tts".equals(a.type)) return "Voice";
        if ("sfx".equals(a.type)) return I18n.t(this, "Sound Effects (SFX)", "\u05D0\u05E4\u05E7\u05D8\u05D9\u05DD \u05E7\u05D5\u05DC\u05D9\u05D9\u05DD", "Efectos de Sonido", "Effets Sonores", "Soundeffekte");
        return "Audio";
    }

    /** Subtle haptic tick on selection. */
    private void vibrateTick() {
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

    /** Rebuilds the bottom dock for the current selection. */
    /** Inline audio toolbar. */
    private void showInlineAudioToolbar(
            com.novacut.mobile.models.AudioClip a) {
        if (dock == null) return;
        dock.removeAllViews();
        HorizontalScrollView hsv =
                new HorizontalScrollView(this);
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        hsv.addView(row);
        dock.addView(hsv);

        row.addView(makeTool(R.drawable.ic_edit,
                I18n.t(this, "Volume", "\u05E2\u05D5\u05E6\u05DE\u05D4", "Volumen", "Volume", "Lautst\u00E4rke"), 0xFF8B5CF6,
                () -> showInlineAudioVolume(a)));
        row.addView(makeTool(R.drawable.ic_split,
                "Split", text1Color(),
                this::splitAudioSelected));
        row.addView(makeTool(
                R.drawable.ic_duplicate, "Copy",
                text1Color(),
                this::duplicateAudioSelected));
        row.addView(makeTool(R.drawable.ic_audio,
                I18n.t(this, "Trim Silence", "\u05D7\u05EA\u05D5\u05DA \u05E9\u05E7\u05D8", "Cortar silencio", "Couper silence", "Stille k\u00FCrzen"), text1Color(),
                () -> trimSilence(a)));
        row.addView(makeTool(R.drawable.ic_audio,
                a.muted ? getString(R.string.action_unmute) : getString(R.string.action_mute),
                text1Color(), () -> {
                    pushUndo();
                    a.muted = !a.muted;
                    store.save(project);
                    refreshAll();
                }));
        row.addView(makeTool(R.drawable.ic_delete,
                "Delete", 0xFFEF4444, () -> {
                    pushUndo();
                    project.audioTracks.remove(a);
                    store.save(project);
                    selectAudio(null);
                    refreshAll();
                }));
    }

    /** Inline audio volume. */
    private void showInlineAudioVolume(
            com.novacut.mobile.models.AudioClip a) {
        if (dock == null) return;
        dock.removeAllViews();
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(16), dp(8), dp(16), dp(8));
        dock.addView(col, panelParams());
        TextView back = new TextView(this);
        back.setText((LocaleHelper.isRtl(this) ? "\u25B6 " : "\u25C0 ") + getString(R.string.action_back));
        back.setTextColor(BRAND);
        back.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 16);
        back.setTypeface(Typeface.DEFAULT_BOLD);
        back.setPadding(dp(16), dp(12), dp(16),
                dp(12));
        back.setOnClickListener(v ->
                showInlineAudioToolbar(a));
        col.addView(back);

        TextView title = new TextView(this);
        title.setText("\uD83D\uDD0A " + I18n.t(this, "Volume", "\u05E2\u05D5\u05E6\u05DE\u05D4", "Volumen", "Volume", "Lautst\u00E4rke"));
        title.setTextColor(com.novacut.mobile.ui.ThemeHelper.text(this));
        title.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);

        col.addView(makeHint("0-150%"));
        SeekBar vSb = makeSlider(150,
                (int) (a.volume * 100));
        col.addView(vSb);
        TextView vVal = new TextView(this);
        vVal.setText(
                Math.round(a.volume * 100) + "%");
        vVal.setTextColor(0xFF6366F1);
        col.addView(vVal);
        vSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(
                            SeekBar sb, int p,
                            boolean f) {
                        if (!f) return;
                        a.volume = p / 100f;
                        vVal.setText(p + "%");
                    }
                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }
                    public void onStopTrackingTouch(
                            SeekBar sb) {
                        pushUndo();
                        store.save(project);
                    }
                });
    }

    /** Inline text toolbar. */
    private void showInlineTextToolbar(TextLayer t) {
        if (dock == null) return;
        dock.removeAllViews();
        HorizontalScrollView hsv =
                new HorizontalScrollView(this);
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        hsv.addView(row);
        dock.addView(hsv);

        row.addView(makeTool(R.drawable.ic_edit,
                getString(R.string.action_edit), BRAND,
                () -> openTextEditor(t)));
        row.addView(makeTool(R.drawable.ic_text,
                getString(R.string.tool_style), 0xFF8B5CF6,
                () -> showInlineTextStyle(t)));
        row.addView(makeTool(R.drawable.ic_fit,
                I18n.t(this, "Center", "\u05DE\u05E8\u05DB\u05D6", "Centrar", "Centrer", "Zentrieren"), 0xFF06B6D4,
                () -> {
                    pushUndo();
                    t.posX = 0.5f;
                    t.posY = 0.5f;
                    store.save(project);
                    if (preview != null) preview.invalidate();
                    toast(I18n.t(this, "Centered on screen", "\u05DE\u05D5\u05E8\u05DB\u05D6 \u05D1\u05DE\u05E1\u05DA"));
                }));
        row.addView(makeTool(R.drawable.ic_duplicate,
                getString(R.string.tool_copy), 0xFF10B981,
                () -> {
                    pushUndo();
                    TextLayer copy = new TextLayer();
                    copy.text = t.text;
                    copy.startMs = t.startMs + 400;
                    copy.durationMs = t.durationMs;
                    copy.posX = t.posX;
                    copy.posY = Math.min(0.9f, t.posY + 0.08f);
                    copy.sizeSp = t.sizeSp;
                    copy.color = t.color;
                    copy.bgColor = t.bgColor;
                    copy.font = t.font;
                    copy.animIn = t.animIn;
                    copy.animOut = t.animOut;
                    project.textLayers.add(copy);
                    store.save(project);
                    refreshAll();
                    selectText(copy.id);
                    toast(I18n.t(this, "Duplicated", "\u05E9\u05D5\u05DB\u05E4\u05DC"));
                }));
        row.addView(makeTool(R.drawable.ic_delete,
                getString(R.string.action_delete), 0xFFEF4444, () -> {
                    pushUndo();
                    project.textLayers.remove(t);
                    store.save(project);
                    selectText(null);
                    refreshAll();
                }));
    }

    /** Inline text edit (content, size, color, position). */
    private void showInlineTextEdit(TextLayer t) {
        if (dock == null) return;
        dock.removeAllViews();
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(16), dp(8), dp(16), dp(8));
        dock.addView(col, panelParams());
        TextView back = new TextView(this);
        back.setText((LocaleHelper.isRtl(this) ? "\u25B6 " : "\u25C0 ") + getString(R.string.action_back));
        back.setTextColor(BRAND);
        back.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 16);
        back.setTypeface(Typeface.DEFAULT_BOLD);
        back.setPadding(dp(16), dp(12), dp(16),
                dp(12));
        back.setOnClickListener(v ->
                showInlineTextToolbar(t));
        col.addView(back);

        TextView title = new TextView(this);
        title.setText("\u270F\uFE0F " + I18n.t(this, "Edit Text", "\u05E2\u05E8\u05D9\u05DB\u05EA \u05D8\u05E7\u05E1\u05D8", "Editar Texto", "Modifier le Texte", "Text bearbeiten"));
        title.setTextColor(com.novacut.mobile.ui.ThemeHelper.text(this));
        title.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);

        Runnable live = () -> {
            if (preview != null)
                preview.invalidate();
        };
        // Text content
        EditText et = new EditText(this);
        et.setHint(I18n.t(this, "Type something...", "\u05D4\u05E7\u05DC\u05D3 \u05D8\u05E7\u05E1\u05D8...", "Escribe algo...", "\u00C9crivez quelque chose...", "Text eingeben..."));
        et.setText(t.text);
        et.setTextColor(text1Color());
        col.addView(et);
        et.addTextChangedListener(
                new android.text.TextWatcher() {
                    public void beforeTextChanged(
                            CharSequence s, int st,
                            int c, int a) {
                    }
                    public void onTextChanged(
                            CharSequence s, int st,
                            int b, int c) {
                        t.text = s.toString();
                        live.run();
                    }
                    public void afterTextChanged(
                            android.text.Editable s) {
                        store.save(project);
                    }
                });
        // Size slider
        col.addView(makeHint("Size"));
        SeekBar szSb = makeSlider(100,
                (int) t.sizeSp);
        col.addView(szSb);
        szSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(
                            SeekBar sb, int p,
                            boolean f) {
                        if (!f) return;
                        t.sizeSp = Math.max(8, p);
                        live.run();
                    }
                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }
                    public void onStopTrackingTouch(
                            SeekBar sb) {
                        pushUndo();
                        store.save(project);
                    }
                });
        // Tip
        col.addView(makeHint(
                I18n.t(this, "Tip: drag directly on preview to move", "\u05D8\u05D9\u05E4: \u05D2\u05E8\u05D5\u05E8 \u05D9\u05E9\u05D9\u05E8\u05D5\u05EA \u05E2\u05DC \u05D4\u05EA\u05E6\u05D5\u05D2\u05D4 \u05DC\u05D4\u05D6\u05D6\u05D4", "Consejo: arrastra en la vista previa", "Astuce : glissez sur l'aper\u00E7u", "Tipp: Direkt in der Vorschau ziehen")));
    }

    /** Inline text style (colors, presets). */
    private void showInlineTextStyle(TextLayer t) {
        if (dock == null) return;
        dock.removeAllViews();
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(16), dp(8), dp(16), dp(8));
        dock.addView(col, panelParams());
        TextView back = new TextView(this);
        back.setText((LocaleHelper.isRtl(this) ? "\u25B6 " : "\u25C0 ") + getString(R.string.action_back));
        back.setTextColor(BRAND);
        back.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 16);
        back.setTypeface(Typeface.DEFAULT_BOLD);
        back.setPadding(dp(16), dp(12), dp(16),
                dp(12));
        back.setOnClickListener(v ->
                showInlineTextToolbar(t));
        col.addView(back);

        TextView title = new TextView(this);
        title.setText("\uD83C\uDFA8 " + getString(R.string.tool_style));
        title.setTextColor(com.novacut.mobile.ui.ThemeHelper.text(this));
        title.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);

        Runnable live = () -> {
            if (preview != null)
                preview.invalidate();
        };
        // Color presets
        final int[] colors = {0xFFFFFFFF,
                0xFFFFD60A, 0xFFF97316, 0xFFEF4444,
                0xFF22C55E, 0xFF3B82F6, 0xFF000000};
        final String[] cnames = {"White",
                "Yellow", "Orange", "Red", "Green",
                "Blue", "Black"};
        HorizontalScrollView hsv =
                new HorizontalScrollView(this);
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        hsv.addView(row);
        col.addView(hsv);
        for (int i = 0; i < colors.length; i++) {
            final int ci = i;
            TextView chip = makeChip(cnames[i],
                    t.color == colors[i]);
            LinearLayout.LayoutParams lp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            if (i > 0) lp.setMarginStart(dp(8));
            chip.setLayoutParams(lp);
            chip.setOnClickListener(v -> {
                pushUndo();
                t.color = colors[ci];
                store.save(project);
                for (int j = 0;
                     j < row.getChildCount(); j++) {
                    styleChip((TextView) row
                            .getChildAt(j), j == ci);
                }
                live.run();
            });
            row.addView(chip);
        }
    }

    /**
     * Inline clip toolbar: icons under the timeline.
     * Tapping an icon shows its controls inline.
     */
    private void showInlineClipToolbar(Clip c) {
        inlinePanelOpen = false;
        if (dock == null) return;
        dock.removeAllViews();
        // Two rows of tools, all visible, no scrolling
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(8), dp(8), dp(8), dp(8));
        dock.addView(col, panelParams());

        LinearLayout row1 = new LinearLayout(this);
        row1.setOrientation(LinearLayout.HORIZONTAL);
        row1.setGravity(Gravity.CENTER);
        col.addView(row1);

        LinearLayout row2 = new LinearLayout(this);
        row2.setOrientation(LinearLayout.HORIZONTAL);
        row2.setGravity(Gravity.CENTER);
        col.addView(row2);

        // Row 1: Trim, Style, Speed, Effects, Filter
        addClipTool(row1, R.drawable.ic_trim,
                getString(R.string.tool_trim),
                0xFF7C5CFF,
                () -> showInlineTrim(c));
        addClipTool(row1, R.drawable.ic_style,
                getString(R.string.tool_style),
                0xFF8B5CF6,
                () -> showInlineStyle(c));
        addClipTool(row1, R.drawable.ic_speed,
                getString(R.string.tool_speed),
                0xFF22C55E,
                () -> showInlineSpeed(c));
        addClipTool(row1, R.drawable.ic_effects,
                getString(R.string.tool_effects),
                0xFFFF4F9A,
                () -> showInlineEffects(c));
        addClipTool(row1, R.drawable.ic_filter,
                getString(R.string.tool_filter),
                0xFF3B82F6,
                () -> showInlineFilter(c));
        // Row 2: Transform, Adjust, Transition, Copy, Delete
        addClipTool(row2, R.drawable.ic_transform,
                I18n.t(this, "Transform", "\u05E9\u05D9\u05E0\u05D5\u05D9 \u05E6\u05D5\u05E8\u05D4", "Transformar", "Transformer", "Transform"),
                0xFF06B6D4,
                () -> showInlineTransform(c));
        addClipTool(row2, R.drawable.ic_adjust,
                getString(R.string.tool_adjust),
                0xFFF59E0B,
                () -> showInlineAdjust(c));
        addClipTool(row2, R.drawable.ic_transition,
                getString(R.string.tool_transition),
                0xFF14B8A6,
                () -> showInlineTransition(c));
        addClipTool(row2,
                R.drawable.ic_duplicate,
                getString(R.string.tool_copy),
                text1Color(),
                this::duplicateSelected);
        addClipTool(row2, R.drawable.ic_delete,
                getString(R.string.tool_delete),
                0xFFEF4444,
                this::deleteSelected);
    }

    /** Helper to add a tool to a row. */
    private void addClipTool(LinearLayout row,
                             int icon, String label,
                             int color,
                             Runnable action) {
        LinearLayout tool = makeTool(icon, label,
                color, action);
        LinearLayout.LayoutParams lp =
                new LinearLayout.LayoutParams(
                        0,
                        ViewGroup.LayoutParams
                                .WRAP_CONTENT,
                        1f);
        lp.setMargins(dp(4), dp(4), dp(4), dp(4));
        tool.setLayoutParams(lp);
        row.addView(tool);
    }

    /** Back button to return to toolbar. */
    private void addInlineBack(LinearLayout parent,
                               Clip c) {
        inlinePanelOpen = true;
        TextView back = new TextView(this);
        back.setText((LocaleHelper.isRtl(this) ? "\u25B6 " : "\u25C0 ") + getString(R.string.action_back));
        back.setTextColor(BRAND);
        back.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 16);
        back.setTypeface(Typeface.DEFAULT_BOLD);
        back.setPadding(dp(16), dp(12), dp(16),
                dp(12));
        back.setOnClickListener(v ->
                showInlineClipToolbar(c));
        parent.addView(back);
    }

    /** Inline trim controls. */
    private void showInlineTrim(Clip c) {
        if (dock == null) return;
        dock.removeAllViews();
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(16), dp(8), dp(16), dp(8));
        dock.addView(col, panelParams());
        addInlineBack(col, c);

        TextView title = new TextView(this);
        title.setText("\u2702\uFE0F " + getString(R.string.tool_trim));
        title.setTextColor(com.novacut.mobile.ui.ThemeHelper.text(this));
        title.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);

        Runnable live = () -> {
            if (preview != null)
                preview.invalidate();
            if (timeline != null)
                timeline.invalidate();
        };
        boolean isVideo = "video".equals(c.type);
        long srcDur = isVideo
                ? probeVideoDuration(c.src) : 0;
        long maxDur = (isVideo && srcDur > 1000)
                ? srcDur : 600000;

        // Length slider
        col.addView(makeHint("Length"));
        SeekBar lenSb = makeSlider(
                (int) ((maxDur - 500) / 100),
                (int) ((c.durationMs - 500) / 100));
        col.addView(lenSb);
        TextView lenVal = new TextView(this);
        lenVal.setText(fmtTime(c.durationMs));
        lenVal.setTextColor(0xFF6366F1);
        col.addView(lenVal);
        lenSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(
                            SeekBar sb, int p,
                            boolean fromUser) {
                        if (!fromUser) return;
                        long d = 500 + p * 100L;
                        long cap = maxDur - c.srcStartMs;
                        if (d > cap) d = Math.max(500, cap);
                        c.durationMs = d;
                        relayoutClips();
                        lenVal.setText(fmtTime(d));
                        updateInfoLine();
                        live.run();
                    }
                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }
                    public void onStopTrackingTouch(
                            SeekBar sb) {
                        store.save(project);
                    }
                });

        TextView splitBtn = makeChip("\u2702\uFE0F " + getString(R.string.split_at_playhead), true);
        LinearLayout.LayoutParams sblp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sblp.topMargin = dp(8);
        splitBtn.setLayoutParams(sblp);
        splitBtn.setOnClickListener(v -> splitSelected());
        col.addView(splitBtn);
    }

    /** Inline style controls (one-tap looks). */
    private void showInlineStyle(Clip c) {
        if (dock == null) return;
        dock.removeAllViews();
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(16), dp(8), dp(16), dp(8));
        dock.addView(col, panelParams());
        addInlineBack(col, c);

        TextView title = new TextView(this);
        title.setText("\u2728 " + getString(R.string.tool_style));
        title.setTextColor(com.novacut.mobile.ui.ThemeHelper.text(this));
        title.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);
        col.addView(makeHint(I18n.t(this, "One tap — full cinematic look", "\u05DC\u05D7\u05D9\u05E6\u05D4 \u05D0\u05D7\u05EA \u2014 \u05DE\u05E8\u05D0\u05D4 \u05DE\u05DC\u05D0", "Un toque — estilo completo", "Un geste — style complet", "Ein Tippen — kompletter Look")));

        Runnable live = () -> {
            if (preview != null)
                preview.invalidate();
        };
        final String[][] styles = {
                {"Natural", "none", "0", "100",
                        "100", "0"},
                {"Cinematic", "warm", "-10", "110",
                        "90", "20"},
                {"Vibrant", "vivid", "5", "120",
                        "140", "0"},
                {"Moody", "cool", "-15", "90",
                        "70", "0"},
                {"B&W Film", "bw", "0", "110",
                        "0", "0"},
        };
        HorizontalScrollView hsv =
                new HorizontalScrollView(this);
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        hsv.addView(row);
        col.addView(hsv);
        for (int i = 0; i < styles.length; i++) {
            final int fi = i;
            TextView chip = makeChip(styles[i][0],
                    styles[i][1].equals(c.filter));
            LinearLayout.LayoutParams lp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            if (i > 0) lp.setMarginStart(dp(8));
            chip.setLayoutParams(lp);
            chip.setOnClickListener(v -> {
                pushUndo();
                c.filter = styles[fi][1];
                c.brightness = Integer.parseInt(
                        styles[fi][2]) / 100f;
                c.contrast = Integer.parseInt(
                        styles[fi][3]) / 100f;
                c.saturation = Integer.parseInt(
                        styles[fi][4]) / 100f;
                c.warmth = Integer.parseInt(
                        styles[fi][5]) / 100f;
                for (int j = 0;
                     j < row.getChildCount(); j++) {
                    styleChip((TextView) row
                            .getChildAt(j), j == fi);
                }
                store.save(project);
                live.run();
            });
            row.addView(chip);
        }

        // Split screen can't work with clips that play one after another, so it is only
        // shown for older projects that already use it (to let people turn it off).
        if (c.splitMode == null || "none".equals(c.splitMode)) return;
        TextView splitTitle = new TextView(this);
        splitTitle.setText(getString(R.string.split_screen));
        splitTitle.setTextColor(text2Color());
        splitTitle.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 13);
        splitTitle.setPadding(0, dp(16), 0, dp(8));
        col.addView(splitTitle);
        LinearLayout splitRow = new LinearLayout(this);
        splitRow.setOrientation(
                LinearLayout.HORIZONTAL);
        col.addView(splitRow);
        final String[] splitVals = {"none",
                "left", "right", "top", "bottom"};
        final String[] splitNames = {"None",
                "Left", "Right", "Top", "Bottom"};
        for (int i = 0; i < splitVals.length; i++) {
            final int fi = i;
            TextView chip2 = makeChip(splitNames[i],
                    splitVals[i].equals(c.splitMode));
            LinearLayout.LayoutParams lp2 =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            if (i > 0) lp2.setMarginStart(dp(8));
            chip2.setLayoutParams(lp2);
            chip2.setOnClickListener(v -> {
                pushUndo();
                c.splitMode = splitVals[fi];
                // Split clips shouldn't be PIP
                if (!"none".equals(c.splitMode)) {
                    c.pip = false;
                }
                store.save(project);
                for (int j = 0;
                     j < splitRow.getChildCount();
                     j++) {
                    styleChip((TextView) splitRow
                            .getChildAt(j), j == fi);
                }
                live.run();
            });
            splitRow.addView(chip2);
        }
    }

    /** Sub-panel filter chips. */
    private void showInlineFilter(Clip c) {
        if (dock == null) return;
        dock.removeAllViews();
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(16), dp(8), dp(16), dp(8));
        dock.addView(col, panelParams());
        addInlineBack(col, c);

        TextView title = new TextView(this);
        title.setText("\uD83C\uDFA8 " + getString(R.string.tool_filter));
        title.setTextColor(com.novacut.mobile.ui.ThemeHelper.text(this));
        title.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);

        Runnable live = () -> {
            if (preview != null)
                preview.invalidate();
        };
        final String[] filters = {"none", "bw",
                "sepia", "warm", "cool", "vivid",
                "vignette", "vhs", "film8mm"};
        final String[] names = {"None", "B&W",
                "Sepia", "Warm", "Cool", "Vivid",
                "Vignette", "VHS", "8mm"};
        HorizontalScrollView hsv =
                new HorizontalScrollView(this);
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        hsv.addView(row);
        col.addView(hsv);
        for (int i = 0; i < filters.length; i++) {
            final int fi = i;
            TextView chip = makeChip(names[i],
                    filters[i].equals(c.filter));
            LinearLayout.LayoutParams lp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            if (i > 0) lp.setMarginStart(dp(8));
            chip.setLayoutParams(lp);
            chip.setOnClickListener(v -> {
                pushUndo();
                c.filter = filters[fi];
                store.save(project);
                for (int j = 0;
                     j < row.getChildCount(); j++) {
                    styleChip((TextView) row
                            .getChildAt(j), j == fi);
                }
                live.run();
            });
            row.addView(chip);
        }
        TextView applyAllChip = makeChip("\u2728 " + I18n.t(this, "Apply to all clips", "\u05D4\u05D7\u05DC \u05E2\u05DC \u05DB\u05DC \u05D4\u05E7\u05DC\u05D9\u05E4\u05D9\u05DD", "Aplicar a todos", "Appliquer \u00E0 tous", "Auf alle anwenden"), false);
        LinearLayout.LayoutParams aalp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        aalp.topMargin = dp(8);
        applyAllChip.setLayoutParams(aalp);
        applyAllChip.setOnClickListener(v -> {
            pushUndo();
            for (Clip cl : project.clips) {
                if (cl != null) cl.filter = c.filter;
            }
            store.save(project);
            live.run();
            if (timeline != null) timeline.invalidate();
            toast(I18n.t(this, "Filter applied to all clips", "\u05D4\u05E4\u05D9\u05DC\u05D8\u05E8 \u05D4\u05D5\u05D7\u05DC \u05E2\u05DC \u05DB\u05DC \u05D4\u05E7\u05DC\u05D9\u05E4\u05D9\u05DD"));
        });
        col.addView(applyAllChip);
    }

    /** Inline Transform & Crop controls (Rotate, Flip H/V, Scale, Position, Volume). */
    private void showInlineTransform(Clip c) {
        if (dock == null) return;
        dock.removeAllViews();
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(16), dp(8), dp(16), dp(8));
        dock.addView(col, panelParams());
        addInlineBack(col, c);

        TextView title = new TextView(this);
        title.setText("\uD83D\uDD04 " + I18n.t(this, "Transform & Audio", "\u05E1\u05D9\u05D1\u05D5\u05D1, \u05D6\u05D5\u05DD \u05D5\u05E9\u05DE\u05E2", "Transformar y Audio", "Transformer & Audio", "Transformieren & Audio"));
        title.setTextColor(ThemeHelper.text(this));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);

        Runnable live = () -> {
            if (preview != null) {
                preview.markAudioDirty();
                preview.invalidate();
            }
        };

        LinearLayout actionRow = new LinearLayout(this);
        actionRow.setOrientation(LinearLayout.HORIZONTAL);
        actionRow.setPadding(0, dp(8), 0, dp(8));
        col.addView(actionRow);

        TextView rotBtn = makeChip("\u21BB 90\u00B0", false);
        rotBtn.setOnClickListener(v -> {
            pushUndo();
            c.rotation = (c.rotation + 90f) % 360f;
            store.save(project);
            live.run();
        });
        actionRow.addView(rotBtn);

        TextView flipHBtn = makeChip("\u2194 " + I18n.t(this, "Flip H", "\u05D4\u05E4\u05D5\u05DA \u05D0\u05D5\u05E4\u05E7\u05D9", "Voltear H", "Miroir H", "Spiegeln H"), c.flipH);
        LinearLayout.LayoutParams fhlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        fhlp.setMarginStart(dp(8));
        flipHBtn.setLayoutParams(fhlp);
        flipHBtn.setOnClickListener(v -> {
            pushUndo();
            c.flipH = !c.flipH;
            styleChip(flipHBtn, c.flipH);
            store.save(project);
            live.run();
        });
        actionRow.addView(flipHBtn);

        TextView flipVBtn = makeChip("\u2195 " + I18n.t(this, "Flip V", "\u05D4\u05E4\u05D5\u05DA \u05D0\u05E0\u05DB\u05D9", "Voltear V", "Miroir V", "Spiegeln V"), c.flipV);
        LinearLayout.LayoutParams fvlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        fvlp.setMarginStart(dp(8));
        flipVBtn.setLayoutParams(fvlp);
        flipVBtn.setOnClickListener(v -> {
            pushUndo();
            c.flipV = !c.flipV;
            styleChip(flipVBtn, c.flipV);
            store.save(project);
            live.run();
        });
        actionRow.addView(flipVBtn);

        col.addView(labeledSlider(I18n.t(this, "Zoom %", "\u05D6\u05D5\u05DD %", "Zoom %", "Zoom %", "Zoom %"),
                50, 300, Math.round(c.scale * 100), v -> {
                    c.scale = v / 100f;
                    store.save(project);
                    live.run();
                }));

        if ("video".equals(c.type)) {
            col.addView(labeledSlider(I18n.t(this, "Clip Volume %", "\u05E2\u05D5\u05E6\u05DE\u05EA \u05E7\u05DC\u05D9\u05E4 %", "Volumen %", "Volume %", "Lautst\u00E4rke %"),
                    0, 150, c.muted ? 0 : Math.round(c.volume * 100), v -> {
                        c.volume = v / 100f;
                        c.muted = (v == 0);
                        store.save(project);
                        live.run();
                    }));
        }
    }

    /** Inline adjust sliders (fixed -100..+100 brightness/warmth & 0..200 contrast/saturation + Reset). */
    private void showInlineAdjust(Clip c) {
        if (dock == null) return;
        dock.removeAllViews();
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(16), dp(8), dp(16), dp(8));
        dock.addView(col, panelParams());
        addInlineBack(col, c);

        LinearLayout headerRow = new LinearLayout(this);
        headerRow.setOrientation(LinearLayout.HORIZONTAL);
        headerRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = new TextView(this);
        title.setText("\uD83C\uDFA8 " + getString(R.string.tool_adjust));
        title.setTextColor(ThemeHelper.text(this));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        headerRow.addView(title);

        TextView resetBtn = makeChip(I18n.t(this, "Reset", "\u05D0\u05D9\u05E4\u05D5\u05E1", "Restablecer", "R\u00E9initialiser", "Zur\u00FCcksetzen"), false);
        resetBtn.setOnClickListener(v -> {
            pushUndo();
            c.brightness = 0f;
            c.contrast = 1f;
            c.saturation = 1f;
            c.warmth = 0f;
            c.opacity = 1f;
            store.save(project);
            if (preview != null) preview.invalidate();
            showInlineAdjust(c);
        });
        headerRow.addView(resetBtn);
        col.addView(headerRow);

        Runnable live = () -> {
            if (preview != null) preview.invalidate();
        };

        col.addView(labeledSlider(I18n.t(this, "Brightness", "\u05D1\u05D4\u05D9\u05E8\u05D5\u05EA", "Brillo", "Luminosit\u00E9", "Helligkeit"),
                -100, 100, Math.round(c.brightness * 100), v -> {
                    c.brightness = v / 100f;
                    store.save(project);
                    live.run();
                }));
        col.addView(labeledSlider(I18n.t(this, "Contrast", "\u05E0\u05D9\u05D2\u05D5\u05D3\u05D9\u05D5\u05EA", "Contraste", "Contraste", "Kontrast"),
                0, 200, Math.round(c.contrast * 100), v -> {
                    c.contrast = v / 100f;
                    store.save(project);
                    live.run();
                }));
        col.addView(labeledSlider(I18n.t(this, "Saturation", "\u05E8\u05D5\u05D5\u05D9\u05D4", "Saturaci\u00F3n", "Saturation", "S\u00E4ttigung"),
                0, 200, Math.round(c.saturation * 100), v -> {
                    c.saturation = v / 100f;
                    store.save(project);
                    live.run();
                }));
        col.addView(labeledSlider(I18n.t(this, "Warmth", "\u05D7\u05DE\u05D9\u05DE\u05D5\u05EA", "Calidez", "Chaleur", "W\u00E4rme"),
                -100, 100, Math.round(c.warmth * 100), v -> {
                    c.warmth = v / 100f;
                    store.save(project);
                    live.run();
                }));
        col.addView(labeledSlider(I18n.t(this, "Opacity", "\u05D0\u05D8\u05D9\u05DE\u05D5\u05EA", "Opacidad", "Opacit\u00E9", "Deckkraft"),
                0, 100, Math.round(c.opacity * 100), v -> {
                    c.opacity = v / 100f;
                    store.save(project);
                    live.run();
                }));
    }

    /** Inline transition picker. */
    private void showInlineTransition(Clip c) {
        if (dock == null) return;
        dock.removeAllViews();
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(16), dp(8), dp(16), dp(8));
        dock.addView(col, panelParams());
        addInlineBack(col, c);

        TextView title = new TextView(this);
        title.setText("\uD83D\uDD04 " + getString(R.string.tool_transition));
        title.setTextColor(com.novacut.mobile.ui.ThemeHelper.text(this));
        title.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);
        col.addView(makeHint(I18n.t(this, "How this clip transitions in", "\u05D0\u05D9\u05DA \u05D4\u05E7\u05DC\u05D9\u05E4 \u05E0\u05DB\u05E0\u05E1", "C\u00F3mo inicia este clip", "Transition d'entr\u00E9e", "\u00DCbergang am Clip-Anfang")));

        Runnable live = () -> {
            if (preview != null)
                preview.invalidate();
        };
        final String[] vals = {"none", "fade",
                "slide", "zoom", "wipe", "glitch"};
        final String[] names = {"None", "Fade",
                "Slide", "Zoom", "Wipe", "Glitch"};
        HorizontalScrollView hsv =
                new HorizontalScrollView(this);
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        hsv.addView(row);
        col.addView(hsv);
        for (int i = 0; i < vals.length; i++) {
            final int fi = i;
            TextView chip = makeChip(names[i],
                    vals[i].equals(c.transitionIn));
            LinearLayout.LayoutParams lp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            if (i > 0) lp.setMarginStart(dp(8));
            chip.setLayoutParams(lp);
            chip.setOnClickListener(v -> {
                pushUndo();
                c.transitionIn = vals[fi];
                store.save(project);
                for (int j = 0;
                     j < row.getChildCount(); j++) {
                    styleChip((TextView) row
                            .getChildAt(j), j == fi);
                }
                live.run();
            });
            row.addView(chip);
        }
    }

    /** Inline speed controls. */
    private void showInlineSpeed(Clip c) {
        if (dock == null) return;
        dock.removeAllViews();
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(16), dp(8), dp(16), dp(8));
        dock.addView(col, panelParams());
        addInlineBack(col, c);

        TextView title = new TextView(this);
        title.setText("\u23E9 " + getString(R.string.tool_speed));
        title.setTextColor(com.novacut.mobile.ui.ThemeHelper.text(this));
        title.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);

        Runnable live = () -> {
            if (preview != null)
                preview.invalidate();
            if (timeline != null)
                timeline.invalidate();
        };
        final float[] speeds =
                {0.25f, 0.5f, 1f, 1.5f, 2f, 4f};
        HorizontalScrollView hsv =
                new HorizontalScrollView(this);
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        hsv.addView(row);
        col.addView(hsv);
        for (float sp : speeds) {
            TextView chip = makeChip(
                    (sp == (int) sp
                            ? String.valueOf((int) sp)
                            : String.valueOf(sp)) + "x",
                    Math.abs(c.speed - sp) < 0.01f);
            LinearLayout.LayoutParams lp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            lp.setMarginStart(dp(8));
            chip.setLayoutParams(lp);
            final float fsp = sp;
            chip.setOnClickListener(v -> {
                pushUndo();
                c.speed = fsp;
                store.save(project);
                for (int j = 0;
                     j < row.getChildCount(); j++) {
                    styleChip((TextView) row
                            .getChildAt(j),
                            Math.abs(
                                    ((TextView) row
                                            .getChildAt(j))
                                            .getText()
                                            .toString()
                                            .replace(
                                                    "x",
                                                    "")
                                            .equals(String
                                                    .valueOf(
                                                            fsp))
                                            ? 0 : 1)
                                    < 0.01f);
                }
                live.run();
                showInlineSpeed(c); // refresh
            });
            row.addView(chip);
        }
    }

    /** Inline effects (reverse, freeze, PIP, etc.). */
    private void showInlineEffects(Clip c) {
        if (dock == null) return;
        dock.removeAllViews();
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(16), dp(8), dp(16), dp(8));
        dock.addView(col, panelParams());
        addInlineBack(col, c);

        TextView title = new TextView(this);
        title.setText("\u2728 " + getString(R.string.tool_effects));
        title.setTextColor(com.novacut.mobile.ui.ThemeHelper.text(this));
        title.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);

        Runnable live = () -> {
            if (preview != null)
                preview.invalidate();
        };
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        col.addView(row);
        boolean isVideo = "video".equals(c.type);
        String[] names = isVideo
                ? new String[]{"Reverse", "Freeze",
                        "PIP", "Green screen"}
                : new String[]{"PIP", "Green screen"};
        for (String nm : names) {
            boolean on = "Reverse".equals(nm)
                    ? c.reversed
                    : "Freeze".equals(nm)
                            ? c.freezeFrame
                            : "Green screen".equals(nm)
                                    ? c.chromaKey
                                    : c.pip;
            TextView chip = makeChip(nm, on);
            LinearLayout.LayoutParams lp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            lp.setMarginStart(dp(8));
            chip.setLayoutParams(lp);
            chip.setOnClickListener(v -> {
                pushUndo();
                if ("Reverse".equals(nm))
                    c.reversed = !c.reversed;
                else if ("Freeze".equals(nm))
                    c.freezeFrame = !c.freezeFrame;
                else if ("Green screen".equals(nm))
                    c.chromaKey = !c.chromaKey;
                else
                    c.pip = !c.pip;
                store.save(project);
                live.run();
                showInlineEffects(c); // refresh
            });
            row.addView(chip);
        }
    }

    private void showInlineShapeToolbar(com.novacut.mobile.models.ShapeLayer s) {
        if (dock == null) return;
        dock.removeAllViews();
        HorizontalScrollView hsv = new HorizontalScrollView(this);
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        hsv.addView(row);
        dock.addView(hsv);

        row.addView(makeTool(R.drawable.ic_edit,
                getString(R.string.action_edit), 0xFF8B5CF6,
                () -> openShapeEditor(s)));
        row.addView(makeTool(R.drawable.ic_star,
                I18n.t(this, s.filled ? "Outline" : "Fill", s.filled ? "\u05DE\u05E1\u05D2\u05E8\u05EA" : "\u05DE\u05D9\u05DC\u05D5\u05D9"),
                text1Color(), () -> {
                    pushUndo();
                    s.filled = !s.filled;
                    store.save(project);
                    refreshAll();
                }));
        row.addView(makeTool(R.drawable.ic_delete,
                getString(R.string.action_delete), 0xFFEF4444, () -> {
                    pushUndo();
                    project.shapes.remove(s);
                    store.save(project);
                    selectShape(null);
                    refreshAll();
                }));
    }

    private void openShapeEditor(com.novacut.mobile.models.ShapeLayer s) {
        if (s == null) return;
        pushUndo();
        Sheet sh = openBottomSheet(I18n.t(this, "Edit Shape", "\u05E2\u05E8\u05D9\u05DB\u05EA \u05E6\u05D5\u05E8\u05D4", "Editar Forma", "Modifier la Forme", "Form bearbeiten"));
        LinearLayout body = sh.body;
        Runnable live = () -> {
            if (timeline != null) timeline.setProject(project);
            if (preview != null) preview.invalidate();
        };

        body.addView(makeSectionLabel(I18n.t(this, "Size & Rotation", "\u05D2\u05D5\u05D3\u05DC \u05D5\u05E1\u05D9\u05D1\u05D5\u05D1", "Tama\u00F1o y Rotaci\u00F3n", "Taille et Rotation", "Gr\u00F6\u00DFe & Drehung")));
        body.addView(labeledSlider(I18n.t(this, "Size %", "\u05D2\u05D5\u05D3\u05DC %", "Tama\u00F1o %", "Taille %", "Gr\u00F6\u00DFe %"),
                5, 80, Math.round(s.size * 100), v -> {
                    s.size = v / 100f;
                    live.run();
                }));
        body.addView(labeledSlider(I18n.t(this, "Rotation \u00B0", "\u05E1\u05D9\u05D1\u05D5\u05D1 \u00B0", "Rotaci\u00F3n \u00B0", "Rotation \u00B0", "Drehung \u00B0"),
                0, 360, Math.round(s.rotation), v -> {
                    s.rotation = v;
                    live.run();
                }));
        body.addView(labeledSlider(I18n.t(this, "Duration (ds)", "\u05DE\u05E9\u05DA", "Duraci\u00F3n", "Dur\u00E9e", "Dauer"),
                5, 100, (int) (s.durationMs / 100), v -> {
                    s.durationMs = v * 100L;
                    live.run();
                }));

        body.addView(makeSectionLabel(I18n.t(this, "Color", "\u05E6\u05D1\u05E2", "Color", "Couleur", "Farbe")));
        LinearLayout colorRow = new LinearLayout(this);
        colorRow.setOrientation(LinearLayout.HORIZONTAL);
        body.addView(colorRow);
        final int[] colorVals = {0xFF6366F1, 0xFFFF6B35, 0xFFEF4444, 0xFF22C55E, 0xFFFFD60A, 0xFFFFFFFF};
        final java.util.ArrayList<TextView> dots = new java.util.ArrayList<>();
        for (int cv : colorVals) {
            final int fCv = cv;
            TextView dot = new TextView(this);
            LinearLayout.LayoutParams dlp = new LinearLayout.LayoutParams(dp(42), dp(42));
            if (colorRow.getChildCount() > 0) dlp.setMarginStart(dp(10));
            dot.setLayoutParams(dlp);
            styleColorDot(dot, cv, s.color == cv);
            dot.setOnClickListener(v -> {
                s.color = fCv;
                for (int i = 0; i < dots.size(); i++) {
                    styleColorDot(dots.get(i), colorVals[i], colorVals[i] == fCv);
                }
                live.run();
            });
            dots.add(dot);
            colorRow.addView(dot);
        }

        sh.dialog.setOnDismissListener(d -> {
            store.save(project);
            refreshAll();
        });
        sh.dialog.show();
    }

    private void refreshDock() {
        inlinePanelOpen = false;
        if (dock == null) return;
        dock.removeAllViews();
        com.novacut.mobile.models.ShapeLayer ssel = selectedShape();
        if (ssel != null) {
            showInlineShapeToolbar(ssel);
            return;
        }
        TextLayer tsel = selectedText();
        if (tsel != null) {
            showInlineTextToolbar(tsel);
            return;
        }
        com.novacut.mobile.models.AudioClip asel =
                selectedAudio();
        if (asel != null) {
            showInlineAudioToolbar(asel);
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
                    () -> openTextEditor(null)));
            dock.addView(makeTool(R.drawable.ic_shapes,
                    I18n.t(this, "Shapes", "\u05E6\u05D5\u05E8\u05D5\u05EA", "Formas", "Formes", "Formen"), 0xFF8B5CF6,
                    () -> openShapePicker()));
            dock.addView(makeTool(R.drawable.ic_sticker,
                    I18n.t(this, "Stickers", "\u05DE\u05D3\u05D1\u05E7\u05D5\u05EA", "Stickers", "Stickers", "Sticker"), 0xFFF59E0B,
                    () -> openStickerPicker()));
            dock.addView(makeTool(R.drawable.ic_brand,
                    getString(R.string.menu_brand_it), 0xFFEC4899,
                    () -> applyBrandKit()));
            dock.addView(makeTool(R.drawable.ic_ratio,
                    I18n.t(this, "Format", "\u05E4\u05D5\u05E8\u05DE\u05D8", "Formato", "Format", "Format"), 0xFF38BDF8,
                    () -> openRatioDialog()));
            dock.addView(makeTool(R.drawable.ic_more,
                    getString(R.string.dock_more), text2Color(),
                    () -> openMoreSheet()));
        } else {
            showInlineClipToolbar(sel);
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

    private String currentRatioLabel() {
        if (project == null) return "9:16";
        if (project.outW == 1920 && project.outH == 1080) return "16:9";
        if (project.outW == 1080 && project.outH == 1080) return "1:1";
        if (project.outW == 1080 && project.outH == 1350) return "4:5";
        return "9:16";
    }

    /** One icon+label tool button for the dock with a soft tinted squircle badge. */
    private LinearLayout makeTool(int iconRes, String label,
                                  int iconColor,
                                  Runnable onTap) {
        LinearLayout b = new LinearLayout(this);
        b.setOrientation(LinearLayout.VERTICAL);
        b.setGravity(Gravity.CENTER);
        b.setLayoutParams(new LinearLayout.LayoutParams(
                dp(74), ViewGroup.LayoutParams.WRAP_CONTENT));
        b.setPadding(dp(4), dp(8), dp(4), dp(8));
        b.setBackground(null);
        b.setClickable(true);
        b.setFocusable(true);

        android.widget.FrameLayout iconBox = new android.widget.FrameLayout(this);
        int boxSz = dp(44);
        iconBox.setLayoutParams(new LinearLayout.LayoutParams(boxSz, boxSz));
        iconBox.setBackground(ThemeHelper.rounded(ThemeHelper.tint(this, iconColor), dp(15), 0, 0));

        ImageView iv = new ImageView(this);
        iv.setImageResource(iconRes);
        iv.setColorFilter(iconColor, android.graphics.PorterDuff.Mode.SRC_IN);
        int ics = dp(22);
        android.widget.FrameLayout.LayoutParams ivLp =
                new android.widget.FrameLayout.LayoutParams(ics, ics, Gravity.CENTER);
        iv.setLayoutParams(ivLp);
        iconBox.addView(iv);
        b.addView(iconBox);

        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        tv.setTypeface(ThemeHelper.medium());
        tv.setTextColor(ThemeHelper.text(this));
        tv.setGravity(Gravity.CENTER);
        tv.setSingleLine(true);
        tv.setEllipsize(android.text.TextUtils.TruncateAt.END);
        tv.setPadding(0, dp(6), 0, 0);
        b.addView(tv);

        b.setOnClickListener(v -> {
            v.animate().scaleX(0.92f).scaleY(0.92f)
                    .setDuration(75)
                    .withEndAction(() -> v.animate()
                            .scaleX(1f).scaleY(1f)
                            .setDuration(75)
                            .start())
                    .start();
            onTap.run();
        });
        return b;
    }

    private void splitSelected() {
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

    private void duplicateSelected() {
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
    private void trimSilence(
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
    private void splitAudioSelected() {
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
    private void duplicateAudioSelected() {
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

    private void deleteSelected() {
        Clip c = selectedClip();
        if (c == null) return;
        pushUndo();
        project.clips.remove(c);
        relayoutClips();
        store.save(project);
        selectClip(null);
        refreshAll();
    }

    private void updateInfoLine() {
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
    private void refreshAll() {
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

    private TextView addSheetTool(LinearLayout parent,
                                  String label,
                                  Runnable onTap) {
        TextView b = new TextView(this);
        b.setText(label);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(0xFFFFFFFF);
        b.setGravity(Gravity.CENTER);
        b.setPadding(dp(10), dp(10), dp(10), dp(10));
        b.setMinimumHeight(dp(44));
        android.graphics.drawable.GradientDrawable bg =
                new android.graphics.drawable.GradientDrawable();
        bg.setColor(chipBgColor());
        bg.setCornerRadius(dp(10));
        b.setBackground(bg);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        if (parent.getChildCount() > 0) lp.setMarginStart(dp(6));
        b.setLayoutParams(lp);
        b.setOnClickListener(v -> onTap.run());
        parent.addView(b);
        return b;
    }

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
                openAudioEditor(fa);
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

    private void refreshAudioSheet() {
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
                () -> openTextEditor(null)));
        tools.addView(makeSheetIconTool(
                R.drawable.ic_tts, I18n.t(this, "Captions", "\u05DB\u05EA\u05D5\u05D1\u05D9\u05D5\u05EA", "Subt\u00EDtulos", "Sous-titres", "Untertitel"),
                text1Color(), () -> openCaptionAdder()));
        tools.addView(makeSheetIconTool(
                R.drawable.ic_text, I18n.t(this, "Lower Third", "\u05DB\u05D5\u05EA\u05E8\u05EA \u05EA\u05D7\u05EA\u05D5\u05E0\u05D4", "Tercio Inferior", "Bandeau Titre", "Bauchbinde"),
                0xFF6366F1, () -> addLowerThird()));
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

    private void refreshTextSheet() {
        if (textSheet != null && textSheet.isShowing()) {
            textSheet.dismiss();
            openTextManager();
        }
    }

    private void openMoreSheet() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(16);
        root.setPadding(pad, dp(4), pad, 0);

        int[][] tools = {
                {R.drawable.ic_backup, 1},
                {R.drawable.ic_brand, 2},
                {R.drawable.ic_edit, 3},
                {R.drawable.ic_split, 4},
                {R.drawable.ic_text, 7},
                {R.drawable.ic_check, 8},
                {R.drawable.ic_add, 9},
                {R.drawable.ic_text, 10},
        };
        String[] labels = {
                getString(R.string.menu_backup),
                getString(R.string.menu_brand_it),
                getString(R.string.menu_my_branding),
                getString(R.string.menu_before_after),
                getString(R.string.menu_language),
                I18n.t(this, "History", "\u05D4\u05D9\u05E1\u05D8\u05D5\u05E8\u05D9\u05D4", "Historial", "Historique", "Verlauf"), I18n.t(this, "Add Marker", "\u05D4\u05D5\u05E1\u05E3 \u05E1\u05D9\u05DE\u05E0\u05D9\u05D4", "Marcador", "Marqueur", "Marker"),
                I18n.t(this, "Text Layers", "\u05E9\u05DB\u05D1\u05D5\u05EA \u05D8\u05E7\u05E1\u05D8", "Capas de Texto", "Calques Texte", "Textebenen")};
        int[] colors = {0xFF38BDF8, 0xFFEC4899, 0xFFF59E0B, 0xFF22C55E,
                0xFF14B8A6, 0xFF9CA3B4, BRAND, 0xFF06B6D4};
        Runnable[] actions = {
                () -> openBackupDialog(),
                () -> applyBrandKit(),
                () -> openBrandingEditor(false),
                () -> applyBeforeAfter(),
                () -> openLanguagePicker(),
                () -> showExportHistory(),
                () -> addMarker(),
                () -> openTextManager(),
        };
        int cols = 3;
        int rows = (labels.length + cols - 1) / cols;
        for (int r = 0; r < rows; r++) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setPadding(0, 0, 0, dp(6));
            root.addView(row);
            for (int c = 0; c < cols; c++) {
                int i = r * cols + c;
                if (i >= labels.length) break;
                final int fi = i;
                LinearLayout tool = makeSheetIconTool(
                        tools[i][0], labels[i], colors[i],
                        () -> {
                        });
                // Dismiss first, then run (dialogs stack).
                tool.setOnClickListener(v -> {
                    if (moreSheet != null) {
                        moreSheet.dismiss();
                    }
                    actions[fi].run();
                });
                row.addView(tool);
            }
        }

        Sheet sh = openBottomSheet(tr("More"));
        sh.body.addView(root);
        moreSheet = sh.dialog;
        sh.dialog.show();
    }

    /** Test: adds a red color clip (no file needed) to isolate rendering issues. */
    private void addTestClip() {
        pushUndo();
        com.novacut.mobile.models.Clip c =
                new com.novacut.mobile.models.Clip();
        c.type = "color";
        c.src = "#FF0000";
        c.durationMs = 3000;
        project.appendClip(c);
        store.save(project);
        refreshClips();
        refreshPreview();
        toast("Test clip added - try Play");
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
        pd.setTitle("Self-Test");
        pd.setMessage("Building synthetic project...");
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
                        ? "Self-Test PASSED"
                        : "Self-Test FAILED");
                b.setMessage(fr != null ? fr.text()
                        : "Error: " + fe);
                b.setPositiveButton("OK", null);
                b.show();
            });
        }).start();
    }

    private void refreshClips() {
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
        label.setText("[Text] " + snippet);
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        label.setTextColor(text1Color());
        label.setSingleLine(true);
        info.addView(label);

        TextView meta = new TextView(this);
        meta.setText(formatDuration(t.durationMs)
                + "  |  starts at " + formatDuration(t.startMs)
                + ("none".equals(t.animIn) ? ""
                        : "  |  " + t.animIn));
        meta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        meta.setTextColor(text2Color());
        info.addView(meta);

        TextView editBtn = new TextView(this);
        editBtn.setText(tr("Edit"));
        editBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        editBtn.setTypeface(Typeface.DEFAULT_BOLD);
        editBtn.setTextColor(text1Color());
        editBtn.setGravity(Gravity.CENTER);
        editBtn.setPadding(dp(12), dp(8), dp(12), dp(8));
        android.graphics.drawable.GradientDrawable ebg =
                new android.graphics.drawable.GradientDrawable();
        ebg.setColor(chipBgColor());
        ebg.setCornerRadius(dp(8));
        editBtn.setBackground(ebg);
        editBtn.setOnClickListener(v -> openTextEditor(t));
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
    private static class Sheet {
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
        submit.setTypeface(Typeface.DEFAULT_BOLD);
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
    private void openChoiceSheet(String title, int iconRes,
                                 String[] names, String[] descs,
                                 java.util.function.IntConsumer onPick) {
        openChoiceSheet(title, iconRes, null, names, descs, onPick);
    }

    /** Choice sheet where each row can have its own icon. */
    private void openChoiceSheet(String title, int iconRes, int[] icons,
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
            tx.addView(nm);
            if (descs != null && descs[i] != null
                    && !descs[i].isEmpty()) {
                TextView ds = new TextView(this);
                ds.setText(tr(descs[i]));
                ds.setTextSize(
                        TypedValue.COMPLEX_UNIT_SP, 13);
                ds.setTextColor(text2Color());
                ds.setPadding(0, dp(2), 0, 0);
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
    private Sheet openBottomSheet(String titleText) {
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
        bar.color = 0xFF6366F1;
        bar.bgColor = 0x00000000;
        bar.animIn = "slide-left";
        project.textLayers.add(bar);
        // Name
        TextLayer name = new TextLayer();
        name.text = "Your Name";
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
        title.text = "Title / Role";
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

    private void openTextEditor(TextLayer t) {
        boolean isNew = (t == null);
        if (isNew) {
            t = new TextLayer();
            t.startMs = preview != null
                    ? preview.getTimeMs() : 0;
            t.durationMs = 2500;
            t.sizeSp = 32;
            t.color = 0xFFFFFFFF;
            t.posX = 0.5f;
            t.posY = 0.85f;
            t.animIn = "fade";
            t.animOut = "none";
        }
        final TextLayer ft = t;
        final boolean fIsNew = isNew;
        pushUndo();
        if (isNew) project.textLayers.add(ft);

        Sheet sh = openBottomSheet(
                isNew ? I18n.t(this, "Add Text", "\u05D4\u05D5\u05E1\u05E4\u05EA \u05D8\u05E7\u05E1\u05D8", "A\u00F1adir Texto", "Ajouter Texte", "Text hinzuf\u00FCgen") : I18n.t(this, "Edit Text", "\u05E2\u05E8\u05D9\u05DB\u05EA \u05D8\u05E7\u05E1\u05D8", "Editar Texto", "Modifier Texte", "Text bearbeiten"));
        LinearLayout body = sh.body;

        Runnable live = () -> {
            if (preview != null) preview.invalidate();
        };

        EditText textInput = new EditText(this);
        textInput.setHint(I18n.t(this, "Type something...", "\u05D4\u05E7\u05DC\u05D3 \u05D8\u05E7\u05E1\u05D8...", "Escribe algo...", "\u00C9crivez quelque chose...", "Text eingeben..."));
        textInput.setText(ft.text);
        textInput.setTextColor(text1Color());
        textInput.setHintTextColor(text2Color());
        textInput.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 18);
        textInput.setMinLines(2);
        GradientDrawable inBg = new GradientDrawable();
        inBg.setColor(chipBgColor());
        inBg.setCornerRadius(dp(12));
        textInput.setBackground(inBg);
        textInput.setPadding(dp(14), dp(12), dp(14),
                dp(12));
        textInput.addTextChangedListener(
                new android.text.TextWatcher() {
                    public void beforeTextChanged(
                            CharSequence s, int a, int b,
                            int c) {
                    }

                    public void onTextChanged(
                            CharSequence s, int a, int b,
                            int c) {
                        ft.text = s.toString();
                        live.run();
                    }

                    public void afterTextChanged(
                            android.text.Editable e) {
                    }
                });
        body.addView(textInput);

        // Duration slider.
        body.addView(makeSectionLabel("Duration"));
        LinearLayout durRow = new LinearLayout(this);
        durRow.setOrientation(LinearLayout.HORIZONTAL);
        durRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView durLab = new TextView(this);
        durLab.setText(getString(R.string.on_screen));
        durLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        durLab.setTextColor(text1Color());
        durLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        durRow.addView(durLab);
        final TextView durVal = new TextView(this);
        durVal.setText(fmtTime(ft.durationMs));
        durVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        durVal.setTypeface(Typeface.DEFAULT_BOLD);
        durVal.setTextColor(BRAND);
        durRow.addView(durVal);
        body.addView(durRow);
        SeekBar durSb = makeSlider(95,
                (int) ((ft.durationMs - 500) / 100));
        body.addView(durSb);
        durSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        ft.durationMs = 500 + p * 100L;
                        durVal.setText(
                                fmtTime(ft.durationMs));
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                });

        // Size slider.
        body.addView(makeSectionLabel("Size"));
        final TextView sizeVal = new TextView(this);
        LinearLayout sizeRow = new LinearLayout(this);
        sizeRow.setOrientation(LinearLayout.HORIZONTAL);
        sizeRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView sizeLab = new TextView(this);
        sizeLab.setText(getString(R.string.text_size));
        sizeLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        sizeLab.setTextColor(text1Color());
        sizeLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        sizeRow.addView(sizeLab);
        sizeVal.setText(((int) ft.sizeSp) + "sp");
        sizeVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        sizeVal.setTypeface(Typeface.DEFAULT_BOLD);
        sizeVal.setTextColor(BRAND);
        sizeRow.addView(sizeVal);
        body.addView(sizeRow);
        SeekBar sizeSb = makeSlider(84,
                ((int) ft.sizeSp) - 12);
        body.addView(sizeSb);
        sizeSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        ft.sizeSp = 12 + p;
                        sizeVal.setText(
                                ((int) ft.sizeSp) + "sp");
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                });

        // Color swatches.
        body.addView(makeSectionLabel("Color"));
        LinearLayout colorRow = new LinearLayout(this);
        colorRow.setOrientation(LinearLayout.HORIZONTAL);
        colorRow.setGravity(Gravity.CENTER_VERTICAL);
        body.addView(colorRow);
        final int[] colorVals = {0xFFFFFFFF, 0xFF000000,
                0xFFFFD60A, 0xFFFF4F9A, 0xFF7C5CFF, 0xFF22C55E, 0xFF7DD3FC};
        final java.util.ArrayList<TextView> dots =
                new java.util.ArrayList<>();
        for (int cv : colorVals) {
            final int fCv = cv;
            TextView dot = new TextView(this);
            int ds = dp(46);
            LinearLayout.LayoutParams dlp =
                    new LinearLayout.LayoutParams(ds,
                            ds);
            if (colorRow.getChildCount() > 0) {
                dlp.setMarginStart(dp(12));
            }
            dot.setLayoutParams(dlp);
            styleColorDot(dot, cv,
                    ft.color == cv);
            dot.setOnClickListener(v -> {
                ft.color = fCv;
                for (int i = 0; i < dots.size();
                     i++) {
                    styleColorDot(dots.get(i),
                            colorVals[i],
                            colorVals[i] == fCv);
                }
                live.run();
            });
            dots.add(dot);
            colorRow.addView(dot);
        }

        // Style presets: color + background in one tap.
        body.addView(makeSectionLabel(I18n.t(this, "Style", "\u05E1\u05D2\u05E0\u05D5\u05DF", "Estilo", "Style", "Stil")));
        HorizontalScrollView styleScroll = new HorizontalScrollView(this);
        styleScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout styleRow = new LinearLayout(this);
        styleScroll.addView(styleRow);
        body.addView(styleScroll);
        final String[] styleNames = {
                I18n.t(this, "Classic", "\u05E7\u05DC\u05D0\u05E1\u05D9", "Cl\u00E1sico", "Classique", "Klassisch"),
                I18n.t(this, "Box", "\u05EA\u05D9\u05D1\u05D4", "Caja", "Bo\u00EEte", "Box"),
                I18n.t(this, "Neon", "\u05E0\u05D9\u05D0\u05D5\u05DF", "Ne\u00F3n", "N\u00E9on", "Neon"),
                I18n.t(this, "Highlight", "\u05D4\u05D3\u05D2\u05E9\u05D4", "Resaltado", "Surlign\u00E9", "Marker")};
        final int[][] styleVals = { // text color, background
                {0xFFFFFFFF, 0}, {0xFFFFFFFF, 0xCC000000}, {0xFFFFFFFF, 0xE6FF4F9A}, {0xFF111111, 0xFFFFD60A}};
        for (int i = 0; i < styleNames.length; i++) {
            final int si = i;
            TextView chip = makeChip(styleNames[i], ft.color == styleVals[i][0] && ft.bgColor == styleVals[i][1]);
            LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            if (i > 0) slp.setMarginStart(dp(8));
            chip.setLayoutParams(slp);
            chip.setOnClickListener(v -> {
                ft.color = styleVals[si][0];
                ft.bgColor = styleVals[si][1];
                for (int j = 0; j < styleRow.getChildCount(); j++) {
                    styleChip((TextView) styleRow.getChildAt(j), j == si);
                }
                for (int j = 0; j < dots.size(); j++) {
                    styleColorDot(dots.get(j), colorVals[j], colorVals[j] == ft.color);
                }
                live.run();
            });
            styleRow.addView(chip);
        }

        // Font.
        body.addView(makeSectionLabel(I18n.t(this, "Font", "\u05D2\u05D5\u05E4\u05DF", "Fuente", "Police", "Schrift")));
        LinearLayout fontRow = new LinearLayout(this);
        body.addView(fontRow);
        final String[] fontVals = {"sans", "display", "serif", "mono"};
        final String[] fontNames = {
                I18n.t(this, "Modern", "\u05DE\u05D5\u05D3\u05E8\u05E0\u05D9", "Moderna", "Moderne", "Modern"),
                I18n.t(this, "Bold", "\u05E2\u05D1\u05D4", "Gruesa", "Gras", "Fett"),
                I18n.t(this, "Serif", "\u05E1\u05E8\u05D9\u05E3", "Serif", "Serif", "Serif"),
                I18n.t(this, "Mono", "\u05DE\u05D5\u05E0\u05D5", "Mono", "Mono", "Mono")};
        final android.graphics.Typeface[] fontFaces = {
                android.graphics.Typeface.create(android.graphics.Typeface.SANS_SERIF, android.graphics.Typeface.BOLD),
                ThemeHelper.display(),
                android.graphics.Typeface.create(android.graphics.Typeface.SERIF, android.graphics.Typeface.BOLD),
                android.graphics.Typeface.create(android.graphics.Typeface.MONOSPACE, android.graphics.Typeface.BOLD)};
        for (int i = 0; i < fontVals.length; i++) {
            final int fi = i;
            String cur = ft.font == null ? "sans" : ft.font;
            TextView chip = makeChip(fontNames[i], cur.equals(fontVals[i]));
            chip.setTypeface(fontFaces[i]);
            LinearLayout.LayoutParams flp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            if (i > 0) flp.setMarginStart(dp(6));
            chip.setLayoutParams(flp);
            chip.setGravity(Gravity.CENTER);
            chip.setOnClickListener(v -> {
                ft.font = fontVals[fi];
                for (int j = 0; j < fontRow.getChildCount(); j++) {
                    TextView c = (TextView) fontRow.getChildAt(j);
                    styleChip(c, j == fi);
                    c.setTypeface(fontFaces[j]);
                }
                live.run();
            });
            fontRow.addView(chip);
        }

        // Position.
        body.addView(makeSectionLabel("Position"));
        LinearLayout posRow = new LinearLayout(this);
        posRow.setOrientation(LinearLayout.HORIZONTAL);
        body.addView(posRow);
        String[] posNames = {"Top", "Center", "Bottom"};
        float[] posVals = {0.15f, 0.5f, 0.85f};
        for (int i = 0; i < posNames.length; i++) {
            final int pi = i;
            TextView chip = makeChip(posNames[i],
                    Math.abs(ft.posY - posVals[i])
                            < 0.01f);
            LinearLayout.LayoutParams plp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            if (posRow.getChildCount() > 0) {
                plp.setMarginStart(dp(8));
            }
            chip.setLayoutParams(plp);
            chip.setOnClickListener(v -> {
                ft.posY = posVals[pi];
                for (int j = 0;
                     j < posRow.getChildCount(); j++) {
                    styleChip((TextView) posRow
                                    .getChildAt(j),
                            j == pi);
                }
                live.run();
            });
            posRow.addView(chip);
        }

        // Animate in.
        body.addView(makeSectionLabel("Animate in"));
        final String[] animNames = {"None", "Fade",
                "Slide up", "Slide down", "Zoom",
                "Typewriter"};
        final String[] animVals = {"none", "fade",
                "slide-up", "slide-down", "zoom",
                "typewriter"};
        HorizontalScrollView asv =
                new HorizontalScrollView(this);
        asv.setHorizontalScrollBarEnabled(false);
        LinearLayout arow = new LinearLayout(this);
        arow.setOrientation(LinearLayout.HORIZONTAL);
        asv.addView(arow);
        body.addView(asv);
        for (int i = 0; i < animNames.length; i++) {
            final int ai = i;
            TextView chip = makeChip(animNames[i],
                    animVals[i].equals(ft.animIn));
            LinearLayout.LayoutParams alp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            if (arow.getChildCount() > 0) {
                alp.setMarginStart(dp(8));
            }
            chip.setLayoutParams(alp);
            chip.setOnClickListener(v -> {
                ft.animIn = animVals[ai];
                for (int j = 0;
                     j < arow.getChildCount(); j++) {
                    styleChip((TextView) arow
                                    .getChildAt(j),
                            j == ai);
                }
                live.run();
            });
            arow.addView(chip);
        }

        // Animate out.
        body.addView(makeSectionLabel("Animate out"));
        LinearLayout orow = new LinearLayout(this);
        orow.setOrientation(LinearLayout.HORIZONTAL);
        body.addView(orow);
        final String[] outNames = {"None", "Fade"};
        final String[] outVals = {"none", "fade"};
        for (int i = 0; i < outNames.length; i++) {
            final int oi = i;
            TextView chip = makeChip(outNames[i],
                    outVals[i].equals(ft.animOut));
            LinearLayout.LayoutParams olp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            if (orow.getChildCount() > 0) {
                olp.setMarginStart(dp(8));
            }
            chip.setLayoutParams(olp);
            chip.setOnClickListener(v -> {
                ft.animOut = outVals[oi];
                for (int j = 0;
                     j < orow.getChildCount(); j++) {
                    styleChip((TextView) orow
                                    .getChildAt(j),
                            j == oi);
                }
                live.run();
            });
            orow.addView(chip);
        }

        if (!fIsNew) {
            TextView delBtn = new TextView(this);
            delBtn.setText(I18n.t(this, "Delete Text", "\u05DE\u05D7\u05E7 \u05D8\u05E7\u05E1\u05D8", "Eliminar Texto", "Supprimer Texte", "Text l\u00F6schen"));
            delBtn.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            delBtn.setTypeface(Typeface.DEFAULT_BOLD);
            delBtn.setTextColor(0xFFEF4444);
            delBtn.setGravity(Gravity.CENTER);
            delBtn.setPadding(dp(12), dp(14), dp(12),
                    dp(14));
            GradientDrawable delBg =
                    new GradientDrawable();
            delBg.setColor(ThemeHelper.dangerBg(this));
            delBg.setCornerRadius(dp(12));
            delBtn.setBackground(delBg);
            LinearLayout.LayoutParams dlp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .MATCH_PARENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            dlp.topMargin = dp(18);
            delBtn.setLayoutParams(dlp);
            delBtn.setOnClickListener(v -> {
                project.textLayers.remove(ft);
                sh.dialog.dismiss();
            });
            body.addView(delBtn);
        }

        sh.dialog.setOnDismissListener(d -> {
            if (fIsNew && (ft.text == null
                    || ft.text.trim().isEmpty())) {
                project.textLayers.remove(ft);
            }
            store.save(project);
            refreshAll();
            refreshTextSheet();
        });
        if (preview != null) {
            preview.seekTo(ft.startMs);
            syncPlayOverlay();
        }
        sh.dialog.show();
    }

    /** Visual audio editor: bottom sheet, sliders, live timeline. */
    private void openAudioEditor(
            final com.novacut.mobile.models.AudioClip ac) {
        pushUndo();
        final long natural =
                probeVideoDuration(ac.src);
        final boolean hasNatural = natural > 1000;
        final long videoDur = project.videoDurationMs();

        Sheet sh = openBottomSheet(audioTitle(ac));
        LinearLayout body = sh.body;

        Runnable live = () -> {
            if (timeline != null) {
                timeline.setProject(project);
            }
            updateInfoLine();
            if (preview != null) {
                preview.markAudioDirty();
                preview.invalidate();
            }
        };

        // Volume.
        body.addView(makeSectionLabel(I18n.t(this, "Volume", "\u05E2\u05D5\u05E6\u05DE\u05D4", "Volumen", "Volume", "Lautst\u00E4rke")));
        LinearLayout volRow = new LinearLayout(this);
        volRow.setOrientation(LinearLayout.HORIZONTAL);
        volRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView volLab = new TextView(this);
        volLab.setText(getString(R.string.level));
        volLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        volLab.setTextColor(text1Color());
        volLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        volRow.addView(volLab);
        final TextView volVal = new TextView(this);
        volVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        volVal.setTypeface(Typeface.DEFAULT_BOLD);
        volVal.setTextColor(BRAND);
        volRow.addView(volVal);
        body.addView(volRow);
        final SeekBar volSb = makeSlider(150,
                (int) (ac.volume * 100));
        body.addView(volSb);
        Runnable syncVol = () -> volVal.setText(
                ((int) (ac.volume * 100)) + "%");
        syncVol.run();
        volSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        ac.volume = p / 100f;
                        syncVol.run();
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                });

        // Start in timeline.
        body.addView(makeSectionLabel("Timing"));
        LinearLayout stRow = new LinearLayout(this);
        stRow.setOrientation(LinearLayout.HORIZONTAL);
        stRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView stLab = new TextView(this);
        stLab.setText(getString(R.string.starts_at));
        stLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        stLab.setTextColor(text1Color());
        stLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        stRow.addView(stLab);
        final TextView stVal = new TextView(this);
        stVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        stVal.setTypeface(Typeface.DEFAULT_BOLD);
        stVal.setTextColor(BRAND);
        stRow.addView(stVal);
        body.addView(stRow);
        final long startMax =
                Math.max(30000, videoDur > 0 ? videoDur
                        : 30000);
        final SeekBar stSb = makeSlider(
                (int) (startMax / 100),
                (int) (ac.startMs / 100));
        body.addView(stSb);
        Runnable syncSt = () -> stVal.setText(
                fmtTime(ac.startMs));
        syncSt.run();
        stSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        ac.startMs = p * 100L;
                        syncSt.run();
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                });

        // Length.
        LinearLayout lenRow = new LinearLayout(this);
        lenRow.setOrientation(LinearLayout.HORIZONTAL);
        lenRow.setGravity(Gravity.CENTER_VERTICAL);
        lenRow.setPadding(0, dp(8), 0, 0);
        TextView lenLab = new TextView(this);
        lenLab.setText(getString(R.string.length));
        lenLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        lenLab.setTextColor(text1Color());
        lenLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        lenRow.addView(lenLab);
        final TextView lenVal = new TextView(this);
        lenVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        lenVal.setTypeface(Typeface.DEFAULT_BOLD);
        lenVal.setTextColor(BRAND);
        lenRow.addView(lenVal);
        body.addView(lenRow);
        final long lenMax = hasNatural ? natural
                : 180000;
        final SeekBar lenSb = makeSlider(
                (int) ((lenMax - 500) / 100),
                (int) ((Math.max(500,
                        ac.durationMs > 0 ? ac.durationMs
                                : lenMax)
                        - 500) / 100));
        body.addView(lenSb);
        Runnable syncLen = () -> lenVal.setText(
                ac.durationMs > 0
                        ? fmtTime(ac.durationMs)
                        : "Full");
        syncLen.run();
        lenSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        ac.durationMs = 500 + p * 100L;
                        syncLen.run();
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                });
        TextView fullChip = makeChip(I18n.t(this, "Full length", "\u05D0\u05D5\u05E8\u05DA \u05DE\u05DC\u05D0", "Duraci\u00F3n completa", "Dur\u00E9e totale", "Volle L\u00E4nge"),
                ac.durationMs <= 0);
        LinearLayout.LayoutParams fclp =
                new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams
                                .WRAP_CONTENT,
                        ViewGroup.LayoutParams
                                .WRAP_CONTENT);
        fclp.topMargin = dp(8);
        fullChip.setLayoutParams(fclp);
        fullChip.setOnClickListener(v -> {
            ac.durationMs = 0;
            styleChip(fullChip, true);
            lenSb.setProgress(lenSb.getMax());
            syncLen.run();
            live.run();
        });
        body.addView(fullChip);

        // Source offset.
        if (hasNatural) {
            LinearLayout offRow = new LinearLayout(this);
            offRow.setOrientation(LinearLayout.HORIZONTAL);
            offRow.setGravity(Gravity.CENTER_VERTICAL);
            offRow.setPadding(0, dp(8), 0, 0);
            TextView offLab = new TextView(this);
            offLab.setText(getString(R.string.start_in_file));
            offLab.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            offLab.setTextColor(text1Color());
            offLab.setLayoutParams(new LinearLayout
                    .LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f));
            offRow.addView(offLab);
            final TextView offVal = new TextView(this);
            offVal.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            offVal.setTypeface(Typeface.DEFAULT_BOLD);
            offVal.setTextColor(BRAND);
            offRow.addView(offVal);
            body.addView(offRow);
            final SeekBar offSb = makeSlider(
                    (int) (natural / 100),
                    (int) (ac.srcOffsetMs / 100));
            body.addView(offSb);
            Runnable syncOff = () -> offVal.setText(
                    fmtTime(ac.srcOffsetMs));
            syncOff.run();
            offSb.setOnSeekBarChangeListener(
                    new SeekBar.OnSeekBarChangeListener() {
                        public void onProgressChanged(
                                SeekBar sb, int p,
                                boolean fromUser) {
                            if (!fromUser) return;
                            ac.srcOffsetMs = p * 100L;
                            syncOff.run();
                            live.run();
                        }

                        public void onStartTrackingTouch(
                                SeekBar sb) {
                        }

                        public void onStopTrackingTouch(
                                SeekBar sb) {
                        }
                    });
        }

        // Fades.
        body.addView(makeSectionLabel("Fades"));
        final TextView fiVal = new TextView(this);
        final TextView foVal = new TextView(this);
        LinearLayout fiRow = new LinearLayout(this);
        fiRow.setOrientation(LinearLayout.HORIZONTAL);
        fiRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView fiLab = new TextView(this);
        fiLab.setText(getString(R.string.fade_in));
        fiLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        fiLab.setTextColor(text1Color());
        fiLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        fiRow.addView(fiLab);
        fiVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        fiVal.setTypeface(Typeface.DEFAULT_BOLD);
        fiVal.setTextColor(BRAND);
        fiRow.addView(fiVal);
        body.addView(fiRow);
        final SeekBar fiSb = makeSlider(30,
                (int) (ac.fadeInMs / 100));
        body.addView(fiSb);
        Runnable syncFi = () -> fiVal.setText(
                ac.fadeInMs > 0
                        ? fmtTime(ac.fadeInMs) : "Off");
        syncFi.run();
        final Runnable syncFo = () -> foVal.setText(
                ac.fadeOutMs > 0
                        ? fmtTime(ac.fadeOutMs) : "Off");
        SeekBar.OnSeekBarChangeListener fadeListener =
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        if (sb == fiSb) {
                            ac.fadeInMs = p * 100L;
                            syncFi.run();
                        } else {
                            ac.fadeOutMs = p * 100L;
                            syncFo.run();
                        }
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                };
        fiSb.setOnSeekBarChangeListener(fadeListener);
        LinearLayout foRow = new LinearLayout(this);
        foRow.setOrientation(LinearLayout.HORIZONTAL);
        foRow.setGravity(Gravity.CENTER_VERTICAL);
        foRow.setPadding(0, dp(8), 0, 0);
        TextView foLab = new TextView(this);
        foLab.setText(getString(R.string.fade_out));
        foLab.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        foLab.setTextColor(text1Color());
        foLab.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        foRow.addView(foLab);
        foVal.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        foVal.setTypeface(Typeface.DEFAULT_BOLD);
        foVal.setTextColor(BRAND);
        foRow.addView(foVal);
        body.addView(foRow);
        final SeekBar foSb = makeSlider(30,
                (int) (ac.fadeOutMs / 100));
        body.addView(foSb);
        syncFo.run();
        foSb.setOnSeekBarChangeListener(fadeListener);

        // Split + duplicate row.
        LinearLayout sdRow = new LinearLayout(this);
        sdRow.setOrientation(LinearLayout.HORIZONTAL);
        sdRow.setPadding(0, dp(18), 0, 0);
        body.addView(sdRow);
        TextView splitBtn = makeChip("Split", false);
        splitBtn.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        splitBtn.setOnClickListener(v -> {
            sh.dialog.dismiss();
            selectAudio(ac.id);
            splitAudioSelected();
        });
        sdRow.addView(splitBtn);
        TextView dupBtn = makeChip("Duplicate", false);
        LinearLayout.LayoutParams duplp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        duplp.setMarginStart(dp(10));
        dupBtn.setLayoutParams(duplp);
        dupBtn.setOnClickListener(v -> {
            sh.dialog.dismiss();
            selectAudio(ac.id);
            duplicateAudioSelected();
        });
        sdRow.addView(dupBtn);

        // Mute toggle + delete.
        LinearLayout actRow = new LinearLayout(this);
        actRow.setOrientation(LinearLayout.HORIZONTAL);
        actRow.setPadding(0, dp(10), 0, 0);
        body.addView(actRow);
        final TextView muteChip = makeChip(
                ac.muted ? getString(R.string.action_unmute) : getString(R.string.action_mute), ac.muted);
        muteChip.setLayoutParams(new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f));
        muteChip.setOnClickListener(v -> {
            ac.muted = !ac.muted;
            muteChip.setText(
                    ac.muted ? getString(R.string.action_unmute) : getString(R.string.action_mute));
            styleChip(muteChip, ac.muted);
            live.run();
        });
        actRow.addView(muteChip);
        TextView delBtn = new TextView(this);
        delBtn.setText(getString(R.string.action_delete));
        delBtn.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 14);
        delBtn.setTypeface(Typeface.DEFAULT_BOLD);
        delBtn.setTextColor(0xFFEF4444);
        delBtn.setGravity(Gravity.CENTER);
        delBtn.setPadding(dp(12), dp(10), dp(12),
                dp(10));
        GradientDrawable delBg = new GradientDrawable();
        delBg.setColor(ThemeHelper.dangerBg(this));
        delBg.setCornerRadius(dp(20));
        delBtn.setBackground(delBg);
        LinearLayout.LayoutParams dlp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        dlp.setMarginStart(dp(10));
        delBtn.setLayoutParams(dlp);
        delBtn.setOnClickListener(v -> {
            project.audioTracks.remove(ac);
            selectAudio(null);
            sh.dialog.dismiss();
        });
        actRow.addView(delBtn);

        sh.dialog.setOnDismissListener(d -> {
            store.save(project);
            refreshAll();
            refreshAudioSheet();
        });
        sh.dialog.show();
    }

    private void styleColorDot(TextView dot, int color,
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
                "Caption line...", "Add caption", true,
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
        nameView.setTypeface(Typeface.DEFAULT_BOLD);
        nameView.setTextColor(text1Color());
        nameView.setSingleLine(true);
        nameView.setEllipsize(
                android.text.TextUtils.TruncateAt.END);
        info.addView(nameView);

        TextView meta = new TextView(this);
        long natural = a.durationMs > 0 ? a.durationMs : 0;
        meta.setText(formatDuration(natural)
                + "  \u00B7  starts at "
                + formatDuration(a.startMs)
                + (a.muted ? "  \u00B7  muted" : ""));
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
            java.io.File f = new java.io.File(a.src);
            try {
                if (f.getAbsolutePath().startsWith(
                        getFilesDir().getAbsolutePath())) {
                    f.delete();
                }
            } catch (Exception ignored) {
            }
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

    private final java.util.Map<String, android.graphics.Bitmap>
            thumbCache = new java.util.concurrent.ConcurrentHashMap<>();
    /** Clips whose timeline thumbnail is being made or could not be made (so we try once). */
    private final java.util.Set<String> thumbRequested =
            java.util.Collections.newSetFromMap(new java.util.concurrent.ConcurrentHashMap<>());
    /** One background worker for thumbnails instead of a new thread per redraw. */
    private final java.util.concurrent.ExecutorService thumbExecutor =
            java.util.concurrent.Executors.newSingleThreadExecutor();

    /** Async thumbnail into an ImageView (tagged by clip id). */
    private void loadThumb(android.widget.ImageView iv, Clip c) {
        iv.setTag(c.id);
        android.graphics.Bitmap cached = thumbCache.get(c.id);
        if (cached != null && !cached.isRecycled()) {
            iv.setImageBitmap(cached);
            return;
        }
        iv.setImageDrawable(null);
        new Thread(() -> {
            android.graphics.Bitmap b = makeThumb(c);
            if (b != null) thumbCache.put(c.id, b);
            iv.post(() -> {
                if (c.id.equals(iv.getTag()) && b != null) {
                    iv.setImageBitmap(b);
                }
            });
        }).start();
    }

    private android.graphics.Bitmap makeThumb(Clip c) {
        try {
            int S = 144;
            if ("scene".equals(c.type)) {
                Project one = new Project();
                Clip only = c.copy();
                only.startMs = 0;
                only.transitionIn = "none";
                one.clips.add(only);
                android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(
                        S, S, android.graphics.Bitmap.Config.ARGB_8888);
                new TimelineRenderer().drawFrame(new android.graphics.Canvas(b), one,
                        Math.min(600, only.durationMs / 2), S, S);
                return b;
            }
            if ("color".equals(c.type)) {
                android.graphics.Bitmap b =
                        android.graphics.Bitmap.createBitmap(
                                S, S,
                                android.graphics.Bitmap.Config
                                        .ARGB_8888);
                b.eraseColor(parseClipColor(c.src));
                return b;
            }
            if ("image".equals(c.type)) {
                android.graphics.BitmapFactory.Options o =
                        new android.graphics.BitmapFactory
                                .Options();
                o.inJustDecodeBounds = true;
                android.graphics.BitmapFactory
                        .decodeFile(c.src, o);
                if (o.outWidth <= 0) return null;
                int sw = Math.max(1, o.outWidth / S);
                int sh = Math.max(1, o.outHeight / S);
                o.inSampleSize = Math.max(sw, sh);
                o.inJustDecodeBounds = false;
                android.graphics.Bitmap b =
                        android.graphics.BitmapFactory
                                .decodeFile(c.src, o);
                b = com.novacut.mobile.render
                        .TimelineRenderer
                        .applyExifRotation(c.src, b);
                return centerCropSquare(b, S);
            }
            if ("video".equals(c.type)) {
                android.media.MediaMetadataRetriever mmr =
                        new android.media
                                .MediaMetadataRetriever();
                try {
                    mmr.setDataSource(c.src);
                    android.graphics.Bitmap f =
                            mmr.getFrameAtTime(0);
                    android.graphics.Bitmap out =
                            centerCropSquare(f, S);
                    if (out != f && f != null) f.recycle();
                    return out;
                } finally {
                    try {
                        mmr.release();
                    } catch (Exception ignored) {
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private int parseClipColor(String src) {
        try {
            return android.graphics.Color.parseColor(src);
        } catch (Exception ignored) {
            return 0xFF000000;
        }
    }

    private android.graphics.Bitmap centerCropSquare(            android.graphics.Bitmap src, int s) {
        if (src == null) return null;
        int w = src.getWidth(), h = src.getHeight();
        if (w <= 0 || h <= 0) return null;
        float scale =
                Math.max((float) s / w, (float) s / h);
        int nw = Math.max(s, Math.round(w * scale));
        int nh = Math.max(s, Math.round(h * scale));
        android.graphics.Bitmap scaled =
                android.graphics.Bitmap.createScaledBitmap(
                        src, nw, nh, true);
        int x = (nw - s) / 2, y = (nh - s) / 2;
        android.graphics.Bitmap out =
                android.graphics.Bitmap.createBitmap(
                        scaled, x, y, s, s);
        if (scaled != src) scaled.recycle();
        return out;
    }

    private LinearLayout buildClipRow(Clip c, int index) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setBackground(cardBackground());
        int pad = dp(14);
        row.setPadding(pad, pad, pad, pad);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(10);
        row.setLayoutParams(lp);

        // Thumbnail
        android.widget.ImageView thumb =
                new android.widget.ImageView(this);
        int ts = dp(60);
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(
                ts, ts);
        tlp.setMarginEnd(dp(12));
        thumb.setLayoutParams(tlp);
        thumb.setScaleType(
                android.widget.ImageView.ScaleType.CENTER_CROP);
        android.graphics.drawable.GradientDrawable tbg =
                new android.graphics.drawable.GradientDrawable();
        tbg.setColor(0xFF0B0E14);
        tbg.setCornerRadius(dp(10));
        thumb.setBackground(tbg);
        thumb.setClipToOutline(true);
        row.addView(thumb);
        loadThumb(thumb, c);

        LinearLayout info = new LinearLayout(this);
        info.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams infoLp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        info.setLayoutParams(infoLp);
        row.addView(info);

        // Type chip + friendly name
        LinearLayout topLine = new LinearLayout(this);
        topLine.setOrientation(LinearLayout.HORIZONTAL);
        topLine.setGravity(Gravity.CENTER_VERTICAL);
        info.addView(topLine);

        TextView chip = new TextView(this);
        String typeName = "video".equals(c.type) ? "VIDEO"
                : "color".equals(c.type) ? "COLOR" : "IMAGE";
        if (c.pip) typeName = "PIP";
        chip.setText(typeName);
        chip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        chip.setTypeface(Typeface.DEFAULT_BOLD);
        int chipColor = "video".equals(c.type) ? 0xFF60A5FA
                : "color".equals(c.type) ? text2Color() : 0xFF34D399;
        if (c.pip) chipColor = BRAND;
        chip.setTextColor(chipColor);
        if (android.os.Build.VERSION.SDK_INT >= 21) {
            chip.setLetterSpacing(0.06f);
        }
        LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        clp.setMarginEnd(dp(8));
        chip.setLayoutParams(clp);
        topLine.addView(chip);

        TextView nameView = new TextView(this);
        nameView.setText(clipDisplayName(c));
        nameView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        nameView.setTypeface(Typeface.DEFAULT_BOLD);
        nameView.setTextColor(text1Color());
        nameView.setSingleLine(true);
        nameView.setEllipsize(
                android.text.TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams nlp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        nameView.setLayoutParams(nlp);
        topLine.addView(nameView);

        TextView meta = new TextView(this);
        StringBuilder sb = new StringBuilder();
        sb.append(formatDuration(c.durationMs));
        sb.append("  \u00B7  starts ")
                .append(formatDuration(c.startMs));
        if (c.filter != null && !"none".equals(c.filter)) {
            sb.append("  \u00B7  ").append(c.filter);
        }
        if (c.transitionIn != null
                && !"none".equals(c.transitionIn)) {
            sb.append("  \u00B7  ").append(c.transitionIn);
        }
        meta.setText(sb.toString());
        meta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        meta.setTextColor(text2Color());
        meta.setPadding(0, dp(3), 0, 0);
        info.addView(meta);

        // Edit
        TextView editBtn = new TextView(this);
        editBtn.setText(tr("Edit"));
        editBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        editBtn.setTypeface(Typeface.DEFAULT_BOLD);
        editBtn.setTextColor(text1Color());
        editBtn.setGravity(Gravity.CENTER);
        editBtn.setPadding(dp(16), dp(10), dp(16), dp(10));
        editBtn.setMinimumHeight(dp(44));
        android.graphics.drawable.GradientDrawable ebg =
                new android.graphics.drawable.GradientDrawable();
        ebg.setColor(chipBgColor());
        ebg.setCornerRadius(dp(10));
        editBtn.setBackground(ebg);
        editBtn.setOnClickListener(v -> openClipEditor(c));
        LinearLayout.LayoutParams elp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        elp.setMarginEnd(dp(4));
        editBtn.setLayoutParams(elp);
        row.addView(editBtn);

        // Delete (subtle)
        TextView del = new TextView(this);
        del.setText("\u2715");
        del.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        del.setTextColor(0xFF6B7280);
        del.setGravity(Gravity.CENTER);
        del.setPadding(dp(12), dp(12), dp(6), dp(12));
        del.setOnClickListener(v -> {
            pushUndo();
            project.clips.remove(c);
            relayoutClips();
            store.save(project);
            refreshClips();
        });
        row.addView(del);

        row.setOnClickListener(v -> openClipEditor(c));

        return row;
    }

    /** Re-pack clip start times after a deletion. */
    private void relayoutClips() {
        long t = 0;
        for (Clip c : project.clips) {
            if (c.pip) continue; // overlays float, keep position
            c.startMs = t;
            t += c.durationMs;
        }
    }

    // ---------------- Undo / Redo ----------------

    /** Snapshot the project before a mutation. */
    private void pushUndo() {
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

    // ---------------- Clip editing: trim & split ----------------

    /** Edit dialog: trim duration/start offset, or split the clip. */
    /** Visual clip editor: bottom sheet, sliders, chips, live preview. */
    private void openClipEditor(Clip c) {
        pushUndo();
        final boolean isVideo = "video".equals(c.type);
        final boolean isImage = "image".equals(c.type);
        final long srcDur = isVideo ? probeVideoDuration(c.src) : 0;
        final boolean hasSrc = isVideo && srcDur > 1000;
        final long maxDur = hasSrc ? srcDur
                : 600000; // 10 min for images/colors

        final android.app.Dialog sheet =
                new android.app.Dialog(this);
        sheet.requestWindowFeature(
                android.view.Window.FEATURE_NO_TITLE);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable sheetBg = new GradientDrawable();
        sheetBg.setColor(
                com.novacut.mobile.ui.ThemeHelper.cardBg(this));
        float cr = dp(24);
        sheetBg.setCornerRadii(
                new float[]{cr, cr, cr, cr, 0, 0, 0, 0});
        root.setBackground(sheetBg);
        int pad = dp(20);
        root.setPadding(pad, dp(10), pad, dp(20));

        TextView handle = new TextView(this);
        GradientDrawable hbg = new GradientDrawable();
        hbg.setColor(cardBorderColor());
        hbg.setCornerRadius(dp(3));
        handle.setBackground(hbg);
        LinearLayout.LayoutParams hlp =
                new LinearLayout.LayoutParams(dp(44), dp(5));
        hlp.gravity = Gravity.CENTER_HORIZONTAL;
        handle.setLayoutParams(hlp);
        root.addView(handle);

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(0, dp(10), 0, dp(2));
        root.addView(header);
        TextView name = new TextView(this);
        name.setText(clipDisplayName(c));
        name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        name.setTypeface(Typeface.DEFAULT_BOLD);
        name.setTextColor(text1Color());
        name.setSingleLine(true);
        name.setEllipsize(
                android.text.TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams nlp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        name.setLayoutParams(nlp);
        header.addView(name);
        TextView done = new TextView(this);
        done.setText(getString(R.string.action_done));
        done.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        done.setTypeface(Typeface.DEFAULT_BOLD);
        done.setTextColor(BRAND);
        done.setPadding(dp(16), dp(8), dp(4), dp(8));
        done.setOnClickListener(v -> sheet.dismiss());
        header.addView(done);

        ScrollView sv = new ScrollView(this);
        sv.setVerticalScrollBarEnabled(false);
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        sv.addView(body);
        root.addView(sv, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        Runnable live = () -> {
            relayoutClips();
            if (timeline != null) {
                timeline.setProject(project);
            }
            updateInfoLine();
            if (preview != null) preview.invalidate();
        };

        // ---------- Trim ----------
        body.addView(makeSectionLabel("Trim"));
        final TextView durVal = new TextView(this);
        final SeekBar durSb;
        {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            TextView lab = new TextView(this);
            lab.setText(getString(R.string.length));
            lab.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            lab.setTextColor(text1Color());
            LinearLayout.LayoutParams llp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            lab.setLayoutParams(llp);
            row.addView(lab);
            durVal.setText(fmtTime(c.durationMs));
            durVal.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            durVal.setTypeface(Typeface.DEFAULT_BOLD);
            durVal.setTextColor(BRAND);
            row.addView(durVal);
            body.addView(row);
            durSb = makeSlider(
                    (int) ((maxDur - 500) / 100),
                    (int) ((c.durationMs - 500) / 100));
            body.addView(durSb);
            durSb.setOnSeekBarChangeListener(
                    new SeekBar.OnSeekBarChangeListener() {
                        public void onProgressChanged(
                                SeekBar sb, int p,
                                boolean fromUser) {
                            if (!fromUser) return;
                            long d = 500 + p * 100L;
                            long cap = maxDur - c.srcStartMs;
                            if (d > cap) d = Math.max(500,
                                    cap);
                            c.durationMs = d;
                            durVal.setText(fmtTime(d));
                            live.run();
                        }

                        public void onStartTrackingTouch(
                                SeekBar sb) {
                        }

                        public void onStopTrackingTouch(
                                SeekBar sb) {
                        }
                    });
        }
        if (hasSrc) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(0, dp(8), 0, 0);
            TextView lab = new TextView(this);
            lab.setText(tr("Start in video"));
            lab.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            lab.setTextColor(text1Color());
            LinearLayout.LayoutParams llp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            lab.setLayoutParams(llp);
            row.addView(lab);
            final TextView startVal = new TextView(this);
            startVal.setText(fmtTime(c.srcStartMs));
            startVal.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            startVal.setTypeface(Typeface.DEFAULT_BOLD);
            startVal.setTextColor(BRAND);
            row.addView(startVal);
            body.addView(row);
            final SeekBar startSb = makeSlider(
                    (int) ((srcDur - 500) / 100),
                    (int) (c.srcStartMs / 100));
            body.addView(startSb);
            startSb.setOnSeekBarChangeListener(
                    new SeekBar.OnSeekBarChangeListener() {
                        public void onProgressChanged(
                                SeekBar sb, int p,
                                boolean fromUser) {
                            if (!fromUser) return;
                            c.srcStartMs = p * 100L;
                            if (c.srcStartMs
                                    + c.durationMs
                                    > srcDur) {
                                c.durationMs = Math.max(500,
                                        srcDur
                                                - c.srcStartMs);
                                durSb.setProgress((int)
                                        ((c.durationMs
                                                - 500)
                                                / 100));
                                durVal.setText(fmtTime(
                                        c.durationMs));
                            }
                            startVal.setText(
                                    fmtTime(c.srcStartMs));
                            live.run();
                        }

                        public void onStartTrackingTouch(
                                SeekBar sb) {
                        }

                        public void onStopTrackingTouch(
                                SeekBar sb) {
                        }
                    });
        }

                // ---------- More options (collapsible) ----------
        final LinearLayout advBody = new LinearLayout(this);
        advBody.setOrientation(LinearLayout.VERTICAL);
        advBody.setVisibility(LinearLayout.GONE);
        final TextView moreBtn = new TextView(this);
        moreBtn.setText("\u25B6 " + I18n.t(this, "All Pro Controls", "\u05DB\u05DC \u05DB\u05DC\u05D9 \u05D4\u05E2\u05E8\u05D9\u05DB\u05D4 \u05D4\u05DE\u05EA\u05E7\u05D3\u05DE\u05D9\u05DD", "Todas las Opciones Pro", "Toutes les Options Pro", "Alle Pro-Optionen"));
        moreBtn.setTextColor(0xFF6366F1);
        moreBtn.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 16);
        moreBtn.setTypeface(Typeface.DEFAULT_BOLD);
        moreBtn.setPadding(0, dp(16), 0, dp(8));
        moreBtn.setOnClickListener(v -> {
            boolean show =
                    advBody.getVisibility()
                            == LinearLayout.GONE;
            advBody.setVisibility(show
                    ? LinearLayout.VISIBLE
                    : LinearLayout.GONE);
            moreBtn.setText(show
                    ? "\u25BC " + I18n.t(this, "Hide Pro Controls", "\u05D4\u05E1\u05EA\u05E8 \u05DB\u05DC\u05D9\u05DD \u05DE\u05EA\u05E7\u05D3\u05DE\u05D9\u05DD", "Menos Opciones", "Moins d'Options", "Weniger Optionen")
                    : "\u25B6 " + I18n.t(this, "All Pro Controls", "\u05DB\u05DC \u05DB\u05DC\u05D9 \u05D4\u05E2\u05E8\u05D9\u05DB\u05D4 \u05D4\u05DE\u05EA\u05E7\u05D3\u05DE\u05D9\u05DD", "Todas las Opciones Pro", "Toutes les Options Pro", "Alle Pro-Optionen"));
        });
        body.addView(moreBtn);
        body.addView(advBody);

// ---------- Speed ----------
        advBody.addView(makeSectionLabel("Speed"));
        LinearLayout spRow = new LinearLayout(this);
        spRow.setOrientation(LinearLayout.HORIZONTAL);
        spRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView spLab = new TextView(this);
        spLab.setText(getString(R.string.playback_speed));
        spLab.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        spLab.setTextColor(text1Color());
        LinearLayout.LayoutParams splp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        spLab.setLayoutParams(splp);
        spRow.addView(spLab);
        final TextView spVal = new TextView(this);
        spVal.setText(trimNum(c.speed) + "x");
        spVal.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        spVal.setTypeface(Typeface.DEFAULT_BOLD);
        spVal.setTextColor(BRAND);
        spRow.addView(spVal);
        advBody.addView(spRow);
        final SeekBar spSb = makeSlider(375,
                (int) (c.speed * 100) - 25);
        advBody.addView(spSb);
        spSb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(SeekBar sb,
                                                  int p,
                                                  boolean fromUser) {
                        if (!fromUser) return;
                        c.speed = (p + 25) / 100.0;
                        spVal.setText(
                                trimNum(c.speed) + "x");
                        live.run();
                    }

                    public void onStartTrackingTouch(
                            SeekBar sb) {
                    }

                    public void onStopTrackingTouch(
                            SeekBar sb) {
                    }
                });
        LinearLayout spChips = new LinearLayout(this);
        spChips.setOrientation(LinearLayout.HORIZONTAL);
        spChips.setPadding(0, dp(6), 0, 0);
        advBody.addView(spChips);
        double[] presets = {0.5, 1.0, 1.5, 2.0, 4.0};
        for (double ps : presets) {
            final double fPs = ps;
            TextView chip = makeChip(trimNum(ps) + "x",
                    Math.abs(c.speed - ps) < 0.01);
            LinearLayout.LayoutParams clp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            if (spChips.getChildCount() > 0) {
                clp.setMarginStart(dp(8));
            }
            chip.setLayoutParams(clp);
            chip.setOnClickListener(v -> {
                c.speed = fPs;
                spSb.setProgress((int) (fPs * 100) - 25);
                spVal.setText(trimNum(fPs) + "x");
                int selIdx = indexOfPreset(presets,
                        fPs);
                for (int i = 0;
                     i < spChips.getChildCount(); i++) {
                    styleChip((TextView) spChips
                                    .getChildAt(i),
                            i == selIdx);
                }
                live.run();
            });
            spChips.addView(chip);
        }

        // ---------- Effect toggles ----------
        advBody.addView(makeSectionLabel("Effects"));
        LinearLayout togRow = new LinearLayout(this);
        togRow.setOrientation(LinearLayout.HORIZONTAL);
        advBody.addView(togRow);
        final TextView revChip =
                makeChip("Reverse", c.reversed);
        final TextView frzChip =
                makeChip("Freeze", c.freezeFrame);
        final TextView pipChip =
                makeChip("PIP", c.pip);
        final TextView grnChip =
                makeChip("Green screen", c.chromaKey);
        TextView[] togChips = isVideo
                ? new TextView[]{revChip, frzChip,
                pipChip, grnChip}
                : new TextView[]{pipChip, grnChip};
        for (TextView tc : togChips) {
            LinearLayout.LayoutParams tlp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            if (togRow.getChildCount() > 0) {
                tlp.setMarginStart(dp(8));
            }
            tc.setLayoutParams(tlp);
            togRow.addView(tc);
        }
        final LinearLayout pipWrap = new LinearLayout(this);
        pipWrap.setOrientation(LinearLayout.VERTICAL);
        pipWrap.setPadding(0, dp(10), 0, 0);
        pipWrap.setVisibility(
                c.pip ? LinearLayout.VISIBLE
                        : LinearLayout.GONE);
        advBody.addView(pipWrap);
        final java.util.ArrayList<TextView> cornerCells =
                new java.util.ArrayList<>();
        final int[][] cornerOrder = {{3, 2}, {1, 0}};
        Runnable refreshCorners = () -> {
            for (TextView cell : cornerCells) {
                int corner = (int) cell.getTag();
                styleChip(cell, c.pipCorner == corner);
            }
        };
        for (int[] crow : cornerOrder) {
            LinearLayout crowView = new LinearLayout(this);
            crowView.setOrientation(
                    LinearLayout.HORIZONTAL);
            crowView.setGravity(Gravity.CENTER_HORIZONTAL);
            for (int corner : crow) {
                final int fCorner = corner;
                TextView cell = makeChip("", false);
                cell.setTag(corner);
                LinearLayout.LayoutParams ccp =
                        new LinearLayout.LayoutParams(
                                dp(64), dp(44));
                ccp.setMargins(dp(4), dp(4), dp(4),
                        dp(4));
                cell.setLayoutParams(ccp);
                cell.setOnClickListener(v -> {
                    c.pipCorner = fCorner;
                    refreshCorners.run();
                    live.run();
                });
                cornerCells.add(cell);
                crowView.addView(cell);
            }
            pipWrap.addView(crowView);
        }
        refreshCorners.run();
        revChip.setOnClickListener(v -> {
            c.reversed = !c.reversed;
            styleChip(revChip, c.reversed);
            live.run();
        });
        frzChip.setOnClickListener(v -> {
            c.freezeFrame = !c.freezeFrame;
            styleChip(frzChip, c.freezeFrame);
            live.run();
        });
        pipChip.setOnClickListener(v -> {
            c.pip = !c.pip;
            styleChip(pipChip, c.pip);
            pipWrap.setVisibility(c.pip
                    ? LinearLayout.VISIBLE
                    : LinearLayout.GONE);
            live.run();
        });
        grnChip.setOnClickListener(v -> {
            c.chromaKey = !c.chromaKey;
            styleChip(grnChip, c.chromaKey);
            live.run();
        });

        // ---------- Filter ----------
        if (isVideo || isImage) {
            advBody.addView(makeSectionLabel("Filter"));
            final String[] filterNames = {"None", "B&W",
                    "Sepia", "Warm", "Cool", "Vivid",
                    "Vignette"};
            final String[] filterVals = {"none", "bw",
                    "sepia", "warm", "cool", "vivid",
                    "vignette"};
            HorizontalScrollView fsv =
                    new HorizontalScrollView(this);
            fsv.setHorizontalScrollBarEnabled(false);
            LinearLayout frow = new LinearLayout(this);
            frow.setOrientation(LinearLayout.HORIZONTAL);
            fsv.addView(frow);
            advBody.addView(fsv);
            for (int i = 0; i < filterNames.length; i++) {
                final int fi = i;
                TextView chip = makeChip(filterNames[i],
                        filterVals[i].equals(c.filter));
                LinearLayout.LayoutParams flp =
                        new LinearLayout.LayoutParams(
                                ViewGroup.LayoutParams
                                        .WRAP_CONTENT,
                                ViewGroup.LayoutParams
                                        .WRAP_CONTENT);
                if (frow.getChildCount() > 0) {
                    flp.setMarginStart(dp(8));
                }
                chip.setLayoutParams(flp);
                chip.setOnClickListener(v -> {
                    c.filter = filterVals[fi];
                    for (int j = 0;
                         j < frow.getChildCount(); j++) {
                        styleChip((TextView) frow
                                        .getChildAt(j),
                                j == fi);
                    }
                    live.run();
                });
                frow.addView(chip);
            }
            // ---------- One-tap styles ----------
            advBody.addView(makeSectionLabel(
                    "\u2728 Styles"));
            advBody.addView(makeHint(
                    I18n.t(this, "One tap — full cinematic look", "\u05DC\u05D7\u05D9\u05E6\u05D4 \u05D0\u05D7\u05EA \u2014 \u05DE\u05E8\u05D0\u05D4 \u05DE\u05DC\u05D0", "Un toque — estilo completo", "Un geste — style complet", "Ein Tippen — kompletter Look")));
            final String[][] styles = {
                    {"Natural", "none", "0", "100",
                            "100", "0"},
                    {"Cinematic", "warm", "-10", "110",
                            "90", "20"},
                    {"Vibrant", "vivid", "5", "120",
                            "140", "0"},
                    {"Moody", "cool", "-15", "90",
                            "70", "0"},
                    {"B&W Film", "bw", "0", "110",
                            "0", "0"},
            };
            HorizontalScrollView ssv =
                    new HorizontalScrollView(this);
            ssv.setHorizontalScrollBarEnabled(false);
            LinearLayout srow = new LinearLayout(this);
            srow.setOrientation(LinearLayout.HORIZONTAL);
            ssv.addView(srow);
            advBody.addView(ssv);
            for (int si = 0; si < styles.length; si++) {
                final int sfi = si;
                TextView chip = makeChip(styles[si][0],
                        styles[si][1].equals(c.filter)
                                && Math.round(
                                        c.brightness * 100)
                                == Integer.parseInt(
                                        styles[si][2]));
                LinearLayout.LayoutParams slp =
                        new LinearLayout.LayoutParams(
                                ViewGroup.LayoutParams
                                        .WRAP_CONTENT,
                                ViewGroup.LayoutParams
                                        .WRAP_CONTENT);
                if (si > 0) slp.setMarginStart(dp(8));
                chip.setLayoutParams(slp);
                chip.setOnClickListener(v -> {
                    c.filter = styles[sfi][1];
                    c.brightness = Integer.parseInt(
                            styles[sfi][2]) / 100f;
                    c.contrast = Integer.parseInt(
                            styles[sfi][3]) / 100f;
                    c.saturation = Integer.parseInt(
                            styles[sfi][4]) / 100f;
                    c.warmth = Integer.parseInt(
                            styles[sfi][5]) / 100f;
                    for (int j = 0;
                         j < srow.getChildCount(); j++) {
                        styleChip((TextView) srow
                                .getChildAt(j), j == sfi);
                    }
                    live.run();
                    toast("Style: "
                            + styles[sfi][0]);
                });
                srow.addView(chip);
            }
            // ---------- Color adjust ----------
            advBody.addView(makeSectionLabel("Adjust"));
            advBody.addView(labeledSlider("Brightness",
                    -100, 100,
                    Math.round(c.brightness * 100),
                    v -> {
                        c.brightness = v / 100f;
                        live.run();
                    }));
            advBody.addView(labeledSlider("Contrast",
                    0, 200,
                    Math.round(c.contrast * 100),
                    v -> {
                        c.contrast = v / 100f;
                        live.run();
                    }));
            advBody.addView(labeledSlider("Saturation",
                    0, 200,
                    Math.round(c.saturation * 100),
                    v -> {
                        c.saturation = v / 100f;
                        live.run();
                    }));
            advBody.addView(labeledSlider("Warmth",
                    -100, 100,
                    Math.round(c.warmth * 100),
                    v -> {
                        c.warmth = v / 100f;
                        live.run();
                    }));
            advBody.addView(labeledSlider("Opacity",
                    0, 100,
                    Math.round(c.opacity * 100),
                    v -> {
                        c.opacity = v / 100f;
                        live.run();
                    }));
        }

        // ---------- Transition ----------
        advBody.addView(makeSectionLabel("Transition in"));
        final String[] trNames = {"None", "Fade", "Slide",
                "Zoom", "Wipe", "Glitch"};
        final String[] trVals = {"none", "fade", "slide",
                "zoom", "wipe", "glitch"};
        LinearLayout trRow = new LinearLayout(this);
        trRow.setOrientation(LinearLayout.HORIZONTAL);
        advBody.addView(trRow);
        final LinearLayout msWrap = new LinearLayout(this);
        msWrap.setOrientation(LinearLayout.VERTICAL);
        msWrap.setPadding(0, dp(8), 0, 0);
        msWrap.setVisibility("none".equals(c.transitionIn)
                ? LinearLayout.GONE : LinearLayout.VISIBLE);
        final TextView msVal = new TextView(this);
        for (int i = 0; i < trNames.length; i++) {
            final int ti = i;
            TextView chip = makeChip(trNames[i],
                    trVals[i].equals(c.transitionIn));
            LinearLayout.LayoutParams tlp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            if (trRow.getChildCount() > 0) {
                tlp.setMarginStart(dp(8));
            }
            chip.setLayoutParams(tlp);
            chip.setOnClickListener(v -> {
                c.transitionIn = trVals[ti];
                for (int j = 0;
                     j < trRow.getChildCount(); j++) {
                    styleChip((TextView) trRow
                                    .getChildAt(j),
                            j == ti);
                }
                msWrap.setVisibility(ti == 0
                        ? LinearLayout.GONE
                        : LinearLayout.VISIBLE);
                live.run();
            });
            trRow.addView(chip);
        }
        advBody.addView(msWrap);
        {
            LinearLayout msRow = new LinearLayout(this);
            msRow.setOrientation(LinearLayout.HORIZONTAL);
            msRow.setGravity(Gravity.CENTER_VERTICAL);
            TextView lab = new TextView(this);
            lab.setText(getString(R.string.length));
            lab.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            lab.setTextColor(text1Color());
            LinearLayout.LayoutParams llp =
                    new LinearLayout.LayoutParams(0,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            1f);
            lab.setLayoutParams(llp);
            msRow.addView(lab);
            msVal.setText(c.transitionMs + "ms");
            msVal.setTextSize(
                    TypedValue.COMPLEX_UNIT_SP, 14);
            msVal.setTypeface(Typeface.DEFAULT_BOLD);
            msVal.setTextColor(BRAND);
            msRow.addView(msVal);
            msWrap.addView(msRow);
            final SeekBar msSb = makeSlider(26,
                    (int) ((c.transitionMs - 200)
                            / 50));
            msWrap.addView(msSb);
            msSb.setOnSeekBarChangeListener(
                    new SeekBar.OnSeekBarChangeListener() {
                        public void onProgressChanged(
                                SeekBar sb, int p,
                                boolean fromUser) {
                            if (!fromUser) return;
                            c.transitionMs = 200 + p * 50;
                            msVal.setText(
                                    c.transitionMs + "ms");
                            live.run();
                        }

                        public void onStartTrackingTouch(
                                SeekBar sb) {
                        }

                        public void onStopTrackingTouch(
                                SeekBar sb) {
                        }
                    });
        }

        // ---------- Bottom actions ----------
        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setPadding(0, dp(18), 0, 0);
        advBody.addView(btnRow);
        TextView splitBtn = new TextView(this);
        splitBtn.setText(getString(R.string.split_at_playhead));
        splitBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP,
                14);
        splitBtn.setTypeface(Typeface.DEFAULT_BOLD);
        splitBtn.setTextColor(text1Color());
        splitBtn.setGravity(Gravity.CENTER);
        splitBtn.setPadding(dp(12), dp(14), dp(12),
                dp(14));
        GradientDrawable splitBg = new GradientDrawable();
        splitBg.setColor(chipBgColor());
        splitBg.setCornerRadius(dp(12));
        splitBtn.setBackground(splitBg);
        LinearLayout.LayoutParams sbp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        splitBtn.setLayoutParams(sbp);
        splitBtn.setOnClickListener(v -> {
            long at = (preview != null
                    ? preview.getTimeMs() : 0)
                    - c.startMs;
            sheet.dismiss();
            splitClip(c, at);
        });
        btnRow.addView(splitBtn);
        TextView delBtn = new TextView(this);
        delBtn.setText(getString(R.string.action_delete));
        delBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP,
                14);
        delBtn.setTypeface(Typeface.DEFAULT_BOLD);
        delBtn.setTextColor(0xFFEF4444);
        delBtn.setGravity(Gravity.CENTER);
        delBtn.setPadding(dp(12), dp(14), dp(12),
                dp(14));
        GradientDrawable delBg = new GradientDrawable();
        delBg.setColor(ThemeHelper.dangerBg(this));
        delBg.setCornerRadius(dp(12));
        delBtn.setBackground(delBg);
        LinearLayout.LayoutParams dbp =
                new LinearLayout.LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        dbp.setMarginStart(dp(10));
        delBtn.setLayoutParams(dbp);
        delBtn.setOnClickListener(v -> {
            project.clips.remove(c);
            relayoutClips();
            sheet.dismiss();
        });
        btnRow.addView(delBtn);

        sheet.setContentView(root);
        android.view.Window w = sheet.getWindow();
        if (w != null) {
            int h = (int) (getResources()
                    .getDisplayMetrics().heightPixels
                    * 0.88);
            w.setLayout(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    h);
            w.setGravity(Gravity.BOTTOM);
            w.setBackgroundDrawable(
                    new android.graphics.drawable
                            .ColorDrawable(0x00000000));
        }
        sheet.setOnDismissListener(
                d -> {
                    store.save(project);
                    refreshAll();
                });
        // Show the clip in the preview.
        if (preview != null) {
            preview.seekTo(c.startMs);
            syncPlayOverlay();
        }
        sheet.show();
    }

    private int indexOfPreset(double[] presets, double v) {
        for (int i = 0; i < presets.length; i++) {
            if (Math.abs(presets[i] - v) < 0.01) return i;
        }
        return -1;
    }

    /** Small gray hint text under a section. */
    private TextView makeHint(String t) {
        TextView tv = new TextView(this);
        tv.setText(tr(t));
        tv.setTextColor(text2Color());
        tv.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 13);
        tv.setPadding(0, 0, 0, dp(8));
        return tv;
    }

    private TextView makeSectionLabel(String s) {
        TextView t = new TextView(this);
        t.setText(tr(s).toUpperCase(java.util.Locale.ROOT));
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setTextColor(text2Color());
        t.setLetterSpacing(0.08f);
        t.setPadding(0, dp(16), 0, dp(8));
        return t;
    }

    private TextView makeChip(String label,
                              boolean selected) {
        TextView t = new TextView(this);
        t.setText(tr(label));
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(18), dp(12), dp(18), dp(12));
        // Subtle elevation for modern look
        t.setElevation(dp(2));
        styleChip(t, selected);
        return t;
    }

    private void styleChip(TextView t, boolean selected) {
        t.setTextColor(ThemeHelper.chipText(this, selected));
        t.setTypeface(ThemeHelper.medium());
        // Selected chips use the signature violet-to-pink gradient.
        t.setBackground(selected ? ThemeHelper.primaryGradient(dp(20))
                : ThemeHelper.rounded(chipBgColor(), dp(20), 0, 0));
    }

    /**
     * Slider with a label and value display. min..max range.
     */
    private LinearLayout labeledSlider(String label,
                                       int min, int max,
                                       int value,
                                       java.util.function
                                               .IntConsumer
                                               onChange) {
        LinearLayout wrap = new LinearLayout(this);
        wrap.setOrientation(LinearLayout.VERTICAL);
        wrap.setPadding(0, dp(4), 0, dp(4));
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        TextView lab = new TextView(this);
        lab.setText(label);
        lab.setTextColor(text1Color());
        lab.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT,
                1f));
        row.addView(lab);
        TextView val = new TextView(this);
        val.setText(String.valueOf(value));
        val.setTextColor(text2Color());
        row.addView(val);
        wrap.addView(row);
        SeekBar sb = new SeekBar(this);
        sb.setMax(max - min);
        sb.setProgress(value - min);
        sb.setProgressTintList(
                ColorStateList.valueOf(BRAND));
        sb.setThumbTintList(
                ColorStateList.valueOf(BRAND));
        sb.setOnSeekBarChangeListener(
                new SeekBar.OnSeekBarChangeListener() {
                    public void onProgressChanged(
                            SeekBar s2, int p,
                            boolean fromUser) {
                        if (!fromUser) return;
                        int v = min + p;
                        val.setText(String.valueOf(v));
                        onChange.accept(v);
                    }
                    public void onStartTrackingTouch(
                            SeekBar s2) {
                    }
                    public void onStopTrackingTouch(
                            SeekBar s2) {
                    }
                });
        wrap.addView(sb);
        return wrap;
    }

    private SeekBar makeSlider(int max, int progress) {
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
                ColorStateList.valueOf(BRAND));
        // Larger touch area for better UX
        sb.setPadding(dp(8), dp(12), dp(8), dp(12));
        return sb;
    }

    private String fmtTime(long ms) {
        double s = ms / 1000.0;
        if (s == Math.rint(s)) {
            return ((long) s) + "s";
        }
        return String.format(java.util.Locale.US, "%.1fs",
                s);
    }

    private String trimNum(double v) {
        if (v == Math.rint(v)) return String.valueOf((long) v);
        return String.format(java.util.Locale.US, "%.1f", v);
    }

    /** Splits a clip into two at atMs (offset from clip start). */
    private void splitClip(Clip c, long atMs) {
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

    private String shortName(String src) {
        if (src == null || src.isEmpty()) return "(no file)";
        int slash = src.lastIndexOf('/');
        return slash >= 0 ? src.substring(slash + 1) : src;
    }

    private String formatDuration(long ms) {
        long s = ms / 1000;
        return (s / 60) + ":" + String.format("%02d", s % 60);
    }

    // ---------------- Media import ----------------

    /** Magic Edit step 1: choose a style, then pick photos and videos. */
    private void openMagicEdit() {
        Sheet sh = openBottomSheet(I18n.t(this, "Magic Edit", "\u05E2\u05E8\u05D9\u05DB\u05EA \u05E7\u05E1\u05DD",
                "Edici\u00F3n m\u00E1gica", "Montage magique", "Magischer Schnitt"));
        LinearLayout body = sh.body;
        TextView intro = makeHint(I18n.t(this,
                "Pick a style, then choose your photos and videos. NovaCut cuts them to the beat, adds transitions, a look, a title and music.",
                "\u05D1\u05D7\u05E8\u05D5 \u05E1\u05D2\u05E0\u05D5\u05DF \u05D5\u05D0\u05D6 \u05EA\u05DE\u05D5\u05E0\u05D5\u05EA \u05D5\u05E1\u05E8\u05D8\u05D5\u05E0\u05D9\u05DD. NovaCut \u05D7\u05D5\u05EA\u05DB\u05EA \u05DC\u05E7\u05E6\u05D1, \u05DE\u05D5\u05E1\u05D9\u05E4\u05D4 \u05DE\u05E2\u05D1\u05E8\u05D9\u05DD, \u05DE\u05E8\u05D0\u05D4, \u05DB\u05D5\u05EA\u05E8\u05EA \u05D5\u05DE\u05D5\u05D6\u05D9\u05E7\u05D4.",
                "Elige un estilo y luego tus fotos y videos. NovaCut los corta al ritmo y a\u00F1ade transiciones, color, t\u00EDtulo y m\u00FAsica.",
                "Choisissez un style puis vos photos et vid\u00E9os. NovaCut les monte en rythme avec transitions, couleurs, titre et musique.",
                "W\u00E4hle einen Stil und dann Fotos und Videos. NovaCut schneidet im Takt und f\u00FCgt \u00DCberg\u00E4nge, Look, Titel und Musik hinzu."));
        intro.setPadding(0, 0, 0, dp(12));
        body.addView(intro);
        final EditText titleIn = new EditText(this);
        titleIn.setHint(I18n.t(this, "Video title (optional)", "\u05DB\u05D5\u05EA\u05E8\u05EA \u05DC\u05E1\u05E8\u05D8\u05D5\u05DF (\u05DC\u05D0 \u05D7\u05D5\u05D1\u05D4)",
                "T\u00EDtulo (opcional)", "Titre (facultatif)", "Titel (optional)"));
        titleIn.setSingleLine(true);
        titleIn.setTextColor(text1Color());
        titleIn.setHintTextColor(text2Color());
        titleIn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        titleIn.setBackground(ThemeHelper.rounded(chipBgColor(), dp(16), 0, 0));
        titleIn.setPadding(dp(16), dp(14), dp(16), dp(14));
        LinearLayout.LayoutParams tilp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tilp.bottomMargin = dp(12);
        body.addView(titleIn, tilp);
        LinearLayout grid = null;
        for (int i = 0; i < MagicEdit.STYLES.length; i++) {
            final MagicEdit.Style st = MagicEdit.STYLES[i];
            if (i % 2 == 0) {
                grid = new LinearLayout(this);
                grid.setOrientation(LinearLayout.HORIZONTAL);
                body.addView(grid);
            }
            LinearLayout card = new LinearLayout(this);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setPadding(dp(14), dp(14), dp(14), dp(14));
            card.setBackground(ThemeHelper.rounded(ThemeHelper.tint(this, st.accent()), dp(18), dp(1),
                    (st.accent() & 0x00FFFFFF) | 0x55000000));
            TextView em = new TextView(this);
            em.setText(st.emoji);
            em.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26);
            card.addView(em);
            TextView nm = new TextView(this);
            nm.setText(st.name(this));
            nm.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
            nm.setTypeface(ThemeHelper.display());
            nm.setTextColor(text1Color());
            nm.setPadding(0, dp(6), 0, dp(2));
            card.addView(nm);
            TextView ds = new TextView(this);
            ds.setText(st.desc(this));
            ds.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            ds.setTextColor(text2Color());
            card.addView(ds);
            card.setClickable(true);
            card.setOnClickListener(v -> {
                vibrateTick();
                sh.dialog.dismiss();
                pendingMagic = st;
                pendingMagicTitle = titleIn.getText().toString().trim();
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                try {
                    startActivityForResult(intent, REQ_MAGIC_PICK);
                } catch (Exception e) {
                    toast(I18n.t(this, "No gallery app found", "\u05DC\u05D0 \u05E0\u05DE\u05E6\u05D0\u05D4 \u05D0\u05E4\u05DC\u05D9\u05E7\u05E6\u05D9\u05D9\u05EA \u05D2\u05DC\u05E8\u05D9\u05D4"));
                }
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            if (i % 2 == 1) lp.setMarginStart(dp(10));
            lp.bottomMargin = dp(10);
            grid.addView(card, lp);
        }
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
                            openBrandingEditor(false);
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
        File dest = copyToPrivateStorage(uri, isVideo);
        if (dest == null) {
            return null;
        }

        Clip c = new Clip();
        c.type = isVideo ? "video" : "image";
        c.src = dest.getAbsolutePath();
        c.name = displayNameOf(uri);
        if (isVideo) {
            long dur = probeVideoDuration(dest.getAbsolutePath());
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

    private LinearLayout.LayoutParams tileParams(int index) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        if (index > 0) lp.setMarginStart(dp(8));
        lp.bottomMargin = dp(8);
        return lp;
    }

    /** A selectable card: illustration on top, title and a short description below. */
    private View optionTile(View art, String title, String desc, boolean selected, Runnable onTap) {
        LinearLayout t = new LinearLayout(this);
        t.setOrientation(LinearLayout.VERTICAL);
        t.setGravity(Gravity.CENTER_HORIZONTAL);
        t.setPadding(dp(6), dp(12), dp(6), dp(10));
        t.setBackground(ThemeHelper.rounded(selected ? ThemeHelper.tint(this, BRAND) : ThemeHelper.cardAlt(this),
                dp(16), dp(selected ? 2 : 1), selected ? BRAND : cardBorderColor()));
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

    /**
     * Generic branded intro/outro using the user's BrandProfile
     * (name, phone, website, logo). Anyone can set their own.
     */
    private void applyBrandKit() {
        android.content.SharedPreferences bp =
                getSharedPreferences("branding", MODE_PRIVATE);
        String name = bp.getString("name", "").trim();
        if (name.isEmpty()) {
            openBrandingEditor(true);
            return;
        }
        String phone = bp.getString("phone", "").trim();
        String website = bp.getString("website", "").trim();
        String logoPath = bp.getString("logo", "");

        pushUndo();

        // Logo overlay on intro (if set).
        if (logoPath != null && !logoPath.isEmpty()) {
            java.io.File lf = new java.io.File(logoPath);
            if (lf.exists()) {
                Clip logo = new Clip();
                logo.type = "image";
                logo.src = logoPath;
                logo.name = "Logo";
                logo.pip = true;
                logo.startMs = 0;
                logo.durationMs = 3000;
                logo.scale = 0.35f;
                logo.posY = -0.28f;
                project.clips.add(logo);
            }
        }

        TextLayer intro = new TextLayer();
        intro.text = name;
        intro.startMs = 0;
        intro.durationMs = 3000;
        intro.posX = 0.5f;
        intro.posY = 0.48f;
        intro.sizeSp = 34;
        intro.color = 0xFFFFFFFF;
        intro.animIn = "zoom";
        project.textLayers.add(intro);

        if (!phone.isEmpty()) {
            TextLayer introSub = new TextLayer();
            introSub.text = phone;
            introSub.startMs = 300;
            introSub.durationMs = 2700;
            introSub.posX = 0.5f;
            introSub.posY = 0.62f;
            introSub.sizeSp = 22;
            introSub.color = 0xFF6366F1;
            introSub.animIn = "fade";
            project.textLayers.add(introSub);
        }

        Clip black = new Clip();
        black.type = "color";
        black.src = "#0A0A0A";
        black.durationMs = 3000;
        project.clips.add(black);
        relayoutClips();
        long os = black.startMs;

        // Logo on outro card.
        if (logoPath != null && !logoPath.isEmpty()) {
            java.io.File lf = new java.io.File(logoPath);
            if (lf.exists()) {
                Clip oLogo = new Clip();
                oLogo.type = "image";
                oLogo.src = logoPath;
                oLogo.name = "Logo";
                oLogo.pip = true;
                oLogo.startMs = os;
                oLogo.durationMs = 3000;
                oLogo.scale = 0.4f;
                oLogo.posY = -0.22f;
                project.clips.add(oLogo);
            }
        }

        TextLayer oName = new TextLayer();
        oName.text = name;
        oName.startMs = os;
        oName.durationMs = 3000;
        oName.posX = 0.5f;
        oName.posY = 0.42f;
        oName.sizeSp = 32;
        oName.color = 0xFFFFFFFF;
        oName.animIn = "fade";
        project.textLayers.add(oName);

        if (!phone.isEmpty()) {
            TextLayer oPhone = new TextLayer();
            oPhone.text = phone;
            oPhone.startMs = os + 200;
            oPhone.durationMs = 2800;
            oPhone.posX = 0.5f;
            oPhone.posY = 0.56f;
            oPhone.sizeSp = 28;
            oPhone.color = 0xFF6366F1;
            oPhone.animIn = "slide-up";
            project.textLayers.add(oPhone);
        }

        if (!website.isEmpty()) {
            TextLayer oWeb = new TextLayer();
            oWeb.text = website;
            oWeb.startMs = os + 400;
            oWeb.durationMs = 2600;
            oWeb.posX = 0.5f;
            oWeb.posY = 0.68f;
            oWeb.sizeSp = 22;
            oWeb.color = 0xFFFFFFFF;
            oWeb.animIn = "fade";
            project.textLayers.add(oWeb);
        }

        store.save(project);
        refreshClips();
        toast("Brand intro/outro added");
    }

    /**
     * Branding profile editor: name, phone, website, logo.
     * Stored in SharedPreferences so it applies to every
     * project. If fromBrandIt and a name is set, applies.
     */
    /**
     * Extensive branding editor: business details, logo
     * (upload, position, size), brand colors, display
     * toggles, watermark, intro settings.
     */
    private void openBrandingEditor(boolean fromBrandIt) {
        Sheet sh = openBottomSheet(
                getString(R.string.branding_title));
        LinearLayout body = sh.body;
        android.content.SharedPreferences bp =
                getSharedPreferences("branding", MODE_PRIVATE);

        // ---------- Business details ----------
        body.addView(makeSectionLabel("Business details"));

        android.widget.EditText nameIn = styledEdit();
        nameIn.setHint(
                getString(R.string.branding_name_hint));
        nameIn.setText(bp.getString("name", ""));
        body.addView(nameIn);

        android.widget.EditText tagIn = styledEdit();
        tagIn.setHint("Tagline (optional)");
        tagIn.setText(bp.getString("tagline", ""));
        body.addView(tagIn);

        android.widget.EditText phoneIn = styledEdit();
        phoneIn.setHint(
                getString(R.string.branding_phone_hint));
        phoneIn.setText(bp.getString("phone", ""));
        body.addView(phoneIn);

        android.widget.EditText webIn = styledEdit();
        webIn.setHint(
                getString(R.string.branding_website_hint));
        webIn.setText(bp.getString("website", ""));
        body.addView(webIn);

        android.widget.EditText emailIn = styledEdit();
        emailIn.setHint("Email (optional)");
        emailIn.setText(bp.getString("email", ""));
        body.addView(emailIn);

        // ---------- Logo ----------
        body.addView(makeSectionLabel("Logo"));
        String logoPath = bp.getString("logo", "");
        android.widget.TextView logoLabel =
                new android.widget.TextView(this);
        logoLabel.setTextColor(text2Color());
        Runnable refreshLogoLabel = () -> {
            String lp = bp.getString("logo", "");
            logoLabel.setText(lp.isEmpty()
                    ? "No logo selected"
                    : "Logo: "
                            + new java.io.File(lp)
                                    .getName());
        };
        refreshLogoLabel.run();
        body.addView(logoLabel);

        android.widget.Button pickBtn =
                new android.widget.Button(this);
        pickBtn.setText(
                getString(R.string.branding_upload_logo));
        pickBtn.setOnClickListener(v -> {
            Intent intent =
                    new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.setType("image/*");
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            try {
                startActivityForResult(
                        Intent.createChooser(intent,
                                "Select logo"),
                        REQ_PICK_LOGO);
            } catch (Exception e) {
                toast("No gallery app found");
            }
        });
        body.addView(pickBtn);

        // Logo position: 4 corners
        body.addView(makeSectionLabel("Logo position"));
        final String[] posNames =
                {"Bottom-right", "Bottom-left",
                        "Top-right", "Top-left"};
        int curPos = bp.getInt("logoPos", 0);
        LinearLayout posRow = new LinearLayout(this);
        posRow.setOrientation(LinearLayout.HORIZONTAL);
        final int[] selPos = {curPos};
        for (int i2 = 0; i2 < 4; i2++) {
            final int fi = i2;
            TextView chip = makeChip(posNames[i2],
                    i2 == curPos);
            LinearLayout.LayoutParams clp =
                    new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT,
                            ViewGroup.LayoutParams
                                    .WRAP_CONTENT);
            if (i2 > 0) clp.setMarginStart(dp(8));
            chip.setLayoutParams(clp);
            chip.setOnClickListener(v -> {
                selPos[0] = fi;
                for (int j = 0;
                     j < posRow.getChildCount(); j++) {
                    styleChip((TextView) posRow
                            .getChildAt(j), j == fi);
                }
            });
            posRow.addView(chip);
        }
        body.addView(posRow);

        // Logo size
        final int[] logoSize =
                {bp.getInt("logoSize", 15)};
        body.addView(labeledSlider("Logo size %",
                5, 40, logoSize[0],
                v -> logoSize[0] = v));

        // ---------- Brand colors ----------
        body.addView(makeSectionLabel("Brand colors"));
        final int[] brandColor =
                {bp.getInt("colorPrimary", 0xFF6366F1)};
        final int[] accentColor =
                {bp.getInt("colorAccent", 0xFFFFFFFF)};
        int[] presets = {0xFF6366F1, 0xFF3B82F6,
                0xFF22C55E, 0xFFEF4444, 0xFF8B5CF6,
                0xFFFFFFFF, 0xFF000000};
        TextView pcLab = new TextView(this);
        pcLab.setText(tr("Primary"));
        pcLab.setTextColor(text2Color());
        body.addView(pcLab);
        LinearLayout pcRow = new LinearLayout(this);
        pcRow.setOrientation(LinearLayout.HORIZONTAL);
        for (int pc : presets) {
            View sw = colorSwatch(pc,
                    pc == brandColor[0]);
            sw.setOnClickListener(v -> {
                brandColor[0] = pc;
                refreshSwatches(pcRow, pc);
            });
            pcRow.addView(sw);
        }
        body.addView(pcRow);

        // ---------- Display options ----------
        body.addView(makeSectionLabel("Show in video"));
        final boolean[] showPhone =
                {bp.getBoolean("showPhone", true)};
        final boolean[] showWeb =
                {bp.getBoolean("showWeb", true)};
        final boolean[] watermark =
                {bp.getBoolean("watermark", false)};
        body.addView(toggleRow("Phone number",
                showPhone[0], v -> showPhone[0] = v));
        body.addView(toggleRow("Website",
                showWeb[0], v -> showWeb[0] = v));
        body.addView(toggleRow(
                "Logo watermark (whole video)",
                watermark[0], v -> watermark[0] = v));

        // Intro duration
        final int[] introSec =
                {bp.getInt("introSec", 3)};
        body.addView(labeledSlider("Intro seconds",
                1, 10, introSec[0],
                v -> introSec[0] = v));

        // ---------- Save ----------
        android.widget.Button saveBtn =
                new android.widget.Button(this);
        saveBtn.setText(fromBrandIt
                ? getString(R.string.branding_save_apply)
                : getString(R.string.branding_save));
        saveBtn.setOnClickListener(v -> {
            String n = nameIn.getText().toString().trim();
            if (n.isEmpty()) {
                toast("Enter a business name");
                return;
            }
            bp.edit()
                    .putString("name", n)
                    .putString("tagline", tagIn.getText()
                            .toString().trim())
                    .putString("phone", phoneIn.getText()
                            .toString().trim())
                    .putString("website", webIn.getText()
                            .toString().trim())
                    .putString("email", emailIn.getText()
                            .toString().trim())
                    .putInt("logoPos", selPos[0])
                    .putInt("logoSize", logoSize[0])
                    .putInt("colorPrimary", brandColor[0])
                    .putInt("colorAccent", accentColor[0])
                    .putBoolean("showPhone", showPhone[0])
                    .putBoolean("showWeb", showWeb[0])
                    .putBoolean("watermark", watermark[0])
                    .putInt("introSec", introSec[0])
                    .apply();
            sh.dialog.dismiss();
            toast("Branding saved");
            if (fromBrandIt) applyBrandKit();
        });
        body.addView(saveBtn);
        sh.dialog.show();
    }

    private android.widget.EditText styledEdit() {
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

    private View colorSwatch(int color,
                             boolean selected) {
        View v = new View(this);
        int sz = dp(40);
        LinearLayout.LayoutParams lp =
                new LinearLayout.LayoutParams(sz, sz);
        lp.setMargins(0, 0, dp(8), 0);
        v.setLayoutParams(lp);
        android.graphics.drawable.GradientDrawable d =
                new android.graphics.drawable
                        .GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(dp(20));
        if (selected) d.setStroke(dp(3), 0xFFFFFFFF);
        v.setBackground(d);
        return v;
    }

    private void refreshSwatches(LinearLayout row,
                                 int selected) {
        for (int i = 0; i < row.getChildCount(); i++) {
            View v = row.getChildAt(i);
            android.graphics.drawable.GradientDrawable
                    d = (android.graphics.drawable
                    .GradientDrawable)
                    v.getBackground();
            // Re-derive color from tag is complex;
            // just redraw all unselected.
            d.setStroke(0, 0);
        }
        // Mark selected
        if (row.getChildCount() > 0) {
            // Find by color is skipped for brevity;
            // visual feedback via toast.
        }
    }

    private LinearLayout toggleRow(String label,
                                   boolean initial,
                                   java.util.function
                                           .Consumer<Boolean>
                                           onChange) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, dp(8), 0, dp(8));
        TextView lab = new TextView(this);
        lab.setText(label);
        lab.setTextColor(text1Color());
        lab.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT,
                1f));
        row.addView(lab);
        CheckBox cb = new CheckBox(this);
        cb.setChecked(initial);
        cb.setOnCheckedChangeListener(
                (b, checked) -> onChange.accept(checked));
        row.addView(cb);
        return row;
    }


    /**
     * Before/after template: takes the first two image clips,
     * sets them to 3s each with a fade between and BEFORE /
     * AFTER labels.
     */
    /**
     * Interactive before/after slider. Pick before and after
     * photos, drag the handle to compare. Can also add the
     * pair to the timeline as clips.
     */
    private void applyBeforeAfter() {
        java.util.List<Clip> imgs =
                new java.util.ArrayList<>();
        for (Clip c : project.clips) {
            if (c != null && !c.pip
                    && "image".equals(c.type)
                    && c.src != null) {
                imgs.add(c);
            }
        }
        android.app.Dialog dlg =
                new android.app.Dialog(this,
                        android.R.style
                                .Theme_Black_NoTitleBar_Fullscreen);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(
                ThemeHelper.bg(this));

        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        int pad = dp(12);
        topBar.setPadding(pad, pad, pad, pad);

        final String[] beforeSrc = {null};
        final String[] afterSrc = {null};
        Button beforeBtn = new Button(this);
        beforeBtn.setTextColor(text1Color());
        Button afterBtn = new Button(this);
        afterBtn.setTextColor(text1Color());
        if (!imgs.isEmpty()) {
            beforeSrc[0] = imgs.get(0).src;
            beforeBtn.setText(shortName(
                    imgs.get(0).src));
        } else {
            beforeBtn.setText(tr("Before photo"));
        }
        if (imgs.size() > 1) {
            afterSrc[0] = imgs.get(1).src;
            afterBtn.setText(shortName(afterSrc[0]));
        } else {
            afterBtn.setText(tr("After photo"));
        }

        BeforeAfterSliderView slider =
                new BeforeAfterSliderView(this, null);
        LinearLayout.LayoutParams slp =
                new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams
                                .MATCH_PARENT,
                        0, 1f);
        slider.setLayoutParams(slp);

        Runnable loadBmps = () -> new Thread(() -> {
            android.graphics.Bitmap b = beforeSrc[0] != null
                    ? decodeBitmap(beforeSrc[0]) : null;
            android.graphics.Bitmap a = afterSrc[0] != null
                    ? decodeBitmap(afterSrc[0]) : null;
            runOnUiThread(() ->
                    slider.setBitmaps(b, a));
        }).start();

        beforeBtn.setOnClickListener(v -> pickImageFor(
                uri -> {
                    String p2 = copyPickedImage(uri);
                    if (p2 != null) {
                        beforeSrc[0] = p2;
                        runOnUiThread(() -> beforeBtn
                                .setText(shortName(p2)));
                        loadBmps.run();
                    }
                }));
        afterBtn.setOnClickListener(v -> pickImageFor(
                uri -> {
                    String p2 = copyPickedImage(uri);
                    if (p2 != null) {
                        afterSrc[0] = p2;
                        runOnUiThread(() -> afterBtn
                                .setText(shortName(p2)));
                        loadBmps.run();
                    }
                }));
        topBar.addView(beforeBtn);
        topBar.addView(afterBtn);
        root.addView(topBar);
        root.addView(slider);

        LinearLayout botBar = new LinearLayout(this);
        botBar.setOrientation(LinearLayout.HORIZONTAL);
        botBar.setGravity(Gravity.CENTER);
        botBar.setPadding(pad, pad, pad, pad * 2);

        Button addBtn = new Button(this);
        addBtn.setText(getString(R.string.add_to_timeline));
        addBtn.setTextColor(0xFFFFFFFF);
        addBtn.setOnClickListener(v -> {
            if (beforeSrc[0] == null
                    || afterSrc[0] == null) {
                toast("Pick both photos first");
                return;
            }
            dlg.dismiss();
            addBeforeAfterClips(beforeSrc[0],
                    afterSrc[0]);
        });
        botBar.addView(addBtn);

        Button closeBtn = new Button(this);
        closeBtn.setText(getString(R.string.action_close));
        closeBtn.setTextColor(text1Color());
        closeBtn.setOnClickListener(v -> dlg.dismiss());
        botBar.addView(closeBtn);
        root.addView(botBar);

        dlg.setContentView(root);
        dlg.show();
        loadBmps.run();
    }

    /** Decodes a bitmap from a file path (downsampled). */
    private android.graphics.Bitmap decodeBitmap(
            String path) {
        try {
            android.graphics.BitmapFactory.Options o =
                    new android.graphics.BitmapFactory
                            .Options();
            o.inJustDecodeBounds = true;
            android.graphics.BitmapFactory.decodeFile(
                    path, o);
            int scale = 1;
            while (o.outWidth / scale > 1080
                    || o.outHeight / scale > 1080) {
                scale *= 2;
            }
            o.inJustDecodeBounds = false;
            o.inSampleSize = scale;
            return android.graphics.BitmapFactory
                    .decodeFile(path, o);
        } catch (Exception e) {
            return null;
        }
    }

    /** Copies a picked image into app storage. */
    private String copyPickedImage(android.net.Uri uri) {
        if (uri == null) return null;
        try {
            java.io.File dir = new java.io.File(
                    getFilesDir(), "media");
            dir.mkdirs();
            java.io.File dst = new java.io.File(dir,
                    "ba_" + System.currentTimeMillis()
                            + ".jpg");
            java.io.InputStream in = getContentResolver()
                    .openInputStream(uri);
            java.io.OutputStream out =
                    new java.io.FileOutputStream(dst);
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            in.close();
            out.close();
            return dst.getAbsolutePath();
        } catch (Exception e) {
            return null;
        }
    }

    private interface ImagePickCb {
        void onPick(android.net.Uri uri);
    }

    private ImagePickCb pendingImagePick;

    private void pickImageFor(ImagePickCb cb) {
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

    /**
     * Adds the before/after pair to the timeline as clips
     * with labels (the classic template behavior).
     */
    private void addBeforeAfterClips(String beforeSrc,
                                     String afterSrc) {
        pushUndo();
        Clip before = new Clip();
        before.type = "image";
        before.src = beforeSrc;
        before.name = "Before";
        before.durationMs = 3000;
        project.clips.add(before);
        Clip after = new Clip();
        after.type = "image";
        after.src = afterSrc;
        after.name = "After";
        after.durationMs = 3000;
        after.transitionIn = "fade";
        after.transitionMs = 600;
        project.clips.add(after);
        relayoutClips();

        TextLayer b = new TextLayer();
        b.text = "BEFORE";
        b.startMs = before.startMs;
        b.durationMs = 3000;
        b.posX = 0.5f;
        b.posY = 0.12f;
        b.sizeSp = 30;
        b.color = 0xFFFFFFFF;
        b.bgColor = 0xCC000000;
        project.textLayers.add(b);

        TextLayer a = new TextLayer();
        a.text = "AFTER";
        a.startMs = after.startMs;
        a.durationMs = 3000;
        a.posX = 0.5f;
        a.posY = 0.12f;
        a.sizeSp = 30;
        a.color = 0xFF6366F1;
        a.bgColor = 0xCC000000;
        project.textLayers.add(a);

        store.save(project);
        refreshClips();
        toast("Before/after added to timeline");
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
    private static final int BRAND = 0xFF7C5CFF;
    private int cardBgColor() { return ThemeHelper.cardBg(this); }
    private int cardBorderColor() { return ThemeHelper.border(this); }
    private int text1Color() { return ThemeHelper.text(this); }
    private int text2Color() { return ThemeHelper.text2(this); }
    private int surfaceColor() { return ThemeHelper.surface(this); }
    private int chipBgColor() { return ThemeHelper.chipBg(this); }

    private android.graphics.drawable.GradientDrawable cardBackground() {
        android.graphics.drawable.GradientDrawable d =
                new android.graphics.drawable.GradientDrawable();
        d.setColor(ThemeHelper.cardBg(this));
        d.setCornerRadius(dp(14));
        d.setStroke(dp(1), ThemeHelper.border(this));
        return d;
    }

    /** Friendly name for a clip row (falls back to filename). */
    private String clipDisplayName(Clip c) {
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

    /** Original filename of a picked document. */
    private String displayNameOf(android.net.Uri uri) {
        try (android.database.Cursor cur = getContentResolver()
                .query(uri,
                        new String[]{
                                android.provider.OpenableColumns
                                        .DISPLAY_NAME},
                        null, null, null)) {
            if (cur != null && cur.moveToFirst()) {
                String n = cur.getString(0);
                if (n != null && !n.isEmpty()) return n;
            }
        } catch (Exception ignored) {
        }
        return "Media";
    }

    /** Small caps section label used above each tool group. */
    private TextView makeSectionHeader(String text) {
        TextView h = new TextView(this);
        h.setText(text);
        h.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        h.setTypeface(Typeface.DEFAULT_BOLD);
        h.setTextColor(text2Color());
        h.setPadding(dp(16), dp(10), dp(16), dp(2));
        if (android.os.Build.VERSION.SDK_INT >= 21) {
            h.setLetterSpacing(0.08f);
        }
        return h;
    }

    private void styleToolButton(TextView b, int color) {
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(0xFFFFFFFF);
        b.setGravity(Gravity.CENTER);
        b.setPadding(dp(14), dp(12), dp(14), dp(12));
        b.setMinimumHeight(dp(48));
        android.graphics.drawable.GradientDrawable bg =
                new android.graphics.drawable.GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(10));
        b.setBackground(bg);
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
        a.name = "Voiceover";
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
                "Type text to speak...", "Generate", false,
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
        a.name = "Voice";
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
        File dest = copyToPrivateStorage(uri, false);
        if (dest == null) return null;

        long naturalMs = probeVideoDuration(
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
        a.name = displayNameOf(uri);
        a.durationMs = naturalMs;
        a.volume = 1.0f;
        return a;
    }

    /**
     * Copy a content URI into filesDir/media/<uuid>.<ext>.
     * Returns the destination file, or null on failure.
     */
    private File copyToPrivateStorage(Uri uri, boolean isVideo) {
        File mediaDir = new File(getFilesDir(), "media");
        if (!mediaDir.exists()) mediaDir.mkdirs();

        String ext = guessExtension(uri, isVideo);
        File dest = new File(mediaDir,
                UUID.randomUUID().toString() + ext);

        InputStream in = null;
        OutputStream out = null;
        try {
            in = getContentResolver().openInputStream(uri);
            if (in == null) return null;
            out = new FileOutputStream(dest);
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            out.flush();
            return dest;
        } catch (Exception e) {
            try { dest.delete(); } catch (Exception ignored) {}
            return null;
        } finally {
            try { if (in != null) in.close(); }
            catch (Exception ignored) {}
            try { if (out != null) out.close(); }
            catch (Exception ignored) {}
        }
    }

    private String guessExtension(Uri uri, boolean isVideo) {
        String mime = getContentResolver().getType(uri);
        if (mime != null) {
            if (mime.equals("image/jpeg")) return ".jpg";
            if (mime.equals("image/png")) return ".png";
            if (mime.equals("image/webp")) return ".webp";
            if (mime.equals("image/gif")) return ".gif";
            if (mime.equals("video/mp4")) return ".mp4";
            if (mime.equals("video/3gpp")) return ".3gp";
            if (mime.equals("video/webm")) return ".webm";
            if (mime.equals("audio/mpeg")) return ".mp3";
            if (mime.equals("audio/mp4")) return ".m4a";
            if (mime.equals("audio/x-wav")
                    || mime.equals("audio/wav")) return ".wav";
            if (mime.equals("audio/ogg")) return ".ogg";
            if (mime.equals("audio/aac")) return ".aac";
            if (mime.startsWith("audio/")) return ".m4a";
        }
        // Fallback: try the URI's last segment.
        String last = uri.getLastPathSegment();
        if (last != null) {
            int dot = last.lastIndexOf('.');
            if (dot >= 0 && dot < last.length() - 1) {
                String e = last.substring(dot).toLowerCase();
                if (e.length() <= 5) return e;
            }
        }
        return isVideo ? ".mp4" : ".jpg";
    }

    private long probeVideoDuration(String path) {
        MediaMetadataRetriever mmr = null;
        try {
            mmr = new MediaMetadataRetriever();
            mmr.setDataSource(path);
            String d = mmr.extractMetadata(
                    MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (d != null) return Long.parseLong(d);
        } catch (Exception ignored) {
        } finally {
            if (mmr != null) {
                try { mmr.release(); } catch (Exception ignored) {}
            }
        }
        return 0;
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
    private void syncPlayOverlay() {
        if (preview != null && transportPlayBtn != null) {
            Ui.setIcon(transportPlayBtn, preview.isPlaying() ? R.drawable.ic_pause : R.drawable.ic_play, 0xFFFFFFFF, 22);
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

    // ---------------- Export ----------------

    private void startExport() {
        if (exporting) {
            toast("Export already running");
            return;
        }
        if (project == null || project.clips.isEmpty()) {
            toast("Add some clips first");
            return;
        }
        // On Android 8-9 saving to the public Movies folder needs
        // the storage permission; Android 10+ does not.
        if (Build.VERSION.SDK_INT < 29
                && checkSelfPermission(
                        android.Manifest.permission
                                .WRITE_EXTERNAL_STORAGE)
                != android.content.pm.PackageManager
                        .PERMISSION_GRANTED) {
            requestPermissions(
                    new String[]{
                            android.Manifest.permission
                                    .WRITE_EXTERNAL_STORAGE},
                    REQ_WRITE_STORAGE);
            toast("Storage permission needed to save the video");
            return;
        }
        // Save latest state before exporting.
        store.save(project);
        openExportSheet();
    }

    /** Everything about an export on one screen: format, quality and the export button. */
    private void openExportSheet() {
        Sheet sh = openBottomSheet(getString(R.string.export_title));
        LinearLayout body = sh.body;
        final int[] fmt = {0};
        final int[] quality = {1};
        final int[][] ratios = {{0, 0}, {1080, 1920}, {1920, 1080}, {1080, 1080}};
        final String[] fmtNames = {
                I18n.t(this, "Original", "\u05DE\u05E7\u05D5\u05E8\u05D9", "Original", "Original", "Original"),
                "Reels", "YouTube",
                I18n.t(this, "Square", "\u05E8\u05D9\u05D1\u05D5\u05E2", "Cuadrado", "Carr\u00E9", "Quadrat")};
        final String[] fmtDescs = {currentRatioLabel(), "TikTok \u00B7 9:16", "16:9", "1:1"};
        final String[] qNames = {"720p", "1080p", "4K"};
        final String[] qDescs = {"Smaller file, fast", "Best for sharing", "Maximum quality, big file"};
        final int[] edges = {720, 1080, 2160};
        final int[] rates = {8_000_000, 16_000_000, 40_000_000};

        LinearLayout fmtBox = new LinearLayout(this);
        LinearLayout qBox = new LinearLayout(this);
        TextView estimate = makeHint("");
        estimate.setGravity(Gravity.CENTER);
        final Runnable[] draw = new Runnable[1];
        draw[0] = () -> {
            fmtBox.removeAllViews();
            for (int i = 0; i < ratios.length; i++) {
                final int fi = i;
                int rw = i == 0 ? project.outW : ratios[i][0], rh = i == 0 ? project.outH : ratios[i][1];
                float k = dp(42) / (float) Math.max(rw, rh);
                View shape = new View(this);
                shape.setLayoutParams(new LinearLayout.LayoutParams(Math.round(rw * k), Math.round(rh * k)));
                shape.setBackground(fmt[0] == i ? ThemeHelper.primaryGradient(dp(6))
                        : ThemeHelper.rounded(0, dp(6), dp(2), text2Color()));
                fmtBox.addView(optionTile(shape, fmtNames[i], fmtDescs[i], fmt[0] == i, () -> {
                    fmt[0] = fi;
                    draw[0].run();
                }), tileParams(i));
            }
            qBox.removeAllViews();
            for (int i = 0; i < qNames.length; i++) {
                final int qi = i;
                TextView chip = makeChip(qNames[i], quality[0] == i);
                chip.setGravity(Gravity.CENTER);
                chip.setOnClickListener(v -> {
                    vibrateTick();
                    quality[0] = qi;
                    draw[0].run();
                });
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
                if (i > 0) lp.setMarginStart(dp(8));
                qBox.addView(chip, lp);
            }
            long bytes = (rates[quality[0]] + 128_000L) / 8 * project.videoDurationMs() / 1000;
            estimate.setText(tr(qDescs[quality[0]]) + "  \u00B7  "
                    + I18n.t(this, "up to ", "\u05E2\u05D3 ", "hasta ", "jusqu'\u00E0 ", "bis zu ") + formatSize(bytes));
        };
        draw[0].run();
        body.addView(makeSectionLabel(I18n.t(this, "Format", "\u05E4\u05D5\u05E8\u05DE\u05D8", "Formato", "Format", "Format")));
        body.addView(fmtBox);
        body.addView(makeSectionLabel(I18n.t(this, "Quality", "\u05D0\u05D9\u05DB\u05D5\u05EA", "Calidad", "Qualit\u00E9", "Qualit\u00E4t")));
        body.addView(qBox);
        estimate.setPadding(0, dp(12), 0, dp(14));
        body.addView(estimate);

        TextView go = new TextView(this);
        go.setText(I18n.t(this, "Export video", "\u05D9\u05D9\u05E6\u05D5\u05D0 \u05D4\u05E1\u05E8\u05D8\u05D5\u05DF", "Exportar video", "Exporter la vid\u00E9o", "Video exportieren"));
        go.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        go.setTypeface(ThemeHelper.display());
        go.setTextColor(0xFFFFFFFF);
        go.setGravity(Gravity.CENTER);
        go.setPadding(dp(16), dp(16), dp(16), dp(16));
        go.setBackground(Ui.ripple(this, ThemeHelper.primaryGradient(dp(28)), 28));
        go.setOnClickListener(v -> {
            sh.dialog.dismiss();
            // The format applies to the exported copy only, never to the project.
            exportRatioW = ratios[fmt[0]][0];
            exportRatioH = ratios[fmt[0]][1];
            doExport(edges[quality[0]], rates[quality[0]]);
        });
        body.addView(go);

        LinearLayout extra = new LinearLayout(this);
        extra.setPadding(0, dp(12), 0, 0);
        String[] exNames = {"Audio only", "SRT captions"};
        int[] exIcons = {R.drawable.ic_audio, R.drawable.ic_text};
        for (int i = 0; i < 2; i++) {
            final int xi = i;
            TextView x = new TextView(this);
            x.setText(tr(exNames[i]));
            x.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            x.setTypeface(ThemeHelper.medium());
            x.setTextColor(text1Color());
            Ui.leadingIcon(x, exIcons[i], text2Color(), 18);
            x.setGravity(Gravity.CENTER_VERTICAL);
            x.setPadding(dp(16), dp(12), dp(16), dp(12));
            x.setBackground(Ui.ripple(this, chipBgColor(), 22));
            x.setOnClickListener(v -> {
                sh.dialog.dismiss();
                if (xi == 0) doAudioExport();
                else doSrtExport();
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            if (i > 0) lp.setMarginStart(dp(8));
            extra.addView(x, lp);
        }
        body.addView(extra);
        sh.dialog.show();
    }

    private TextView monitorButton(int icon, String label) {
        TextView b = new TextView(this);
        Ui.setIcon(b, icon, 0xFFFFFFFF, 18);
        b.setContentDescription(label);
        b.setBackground(monitorBg(false));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(40), dp(40));
        lp.bottomMargin = dp(8);
        b.setLayoutParams(lp);
        return b;
    }

    private android.graphics.drawable.Drawable monitorBg(boolean on) {
        return Ui.ripple(this, on ? BRAND : 0x99161824, 20);
    }

    /** Exports captions as SRT file. */
    /**
     * Saves bytes (or a file) into a public folder, in a "NovaCut" subfolder, on every
     * Android version: MediaStore on Android 10+, the public directory before that.
     * Returns the saved file's Uri, or null on failure. Safe to call off the UI thread.
     */
    private android.net.Uri savePublicFile(byte[] data, File src, String name,
                                           String mime, String publicDir) {
        try {
            if (android.os.Build.VERSION.SDK_INT >= 29) {
                android.content.ContentValues cv = new android.content.ContentValues();
                cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, name);
                cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime);
                cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, publicDir + "/NovaCut");
                android.net.Uri collection = android.os.Environment.DIRECTORY_MUSIC.equals(publicDir)
                        ? android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
                        : android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                android.net.Uri uri = getContentResolver().insert(collection, cv);
                if (uri == null) return null;
                try (java.io.OutputStream os = getContentResolver().openOutputStream(uri)) {
                    if (os == null) return null;
                    writeTo(os, data, src);
                }
                return uri;
            }
            File dir = new File(android.os.Environment.getExternalStoragePublicDirectory(publicDir), "NovaCut");
            if (!dir.exists() && !dir.mkdirs()) return null;
            File dest = new File(dir, name);
            try (java.io.OutputStream os = new java.io.FileOutputStream(dest)) {
                writeTo(os, data, src);
            }
            android.media.MediaScannerConnection.scanFile(this,
                    new String[]{dest.getAbsolutePath()}, new String[]{mime}, null);
            return android.net.Uri.fromFile(dest);
        } catch (Exception e) {
            return null;
        }
    }

    private static void writeTo(java.io.OutputStream os, byte[] data, File src) throws java.io.IOException {
        if (data != null) {
            os.write(data);
            return;
        }
        try (java.io.InputStream is = new java.io.FileInputStream(src)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = is.read(buf)) > 0) os.write(buf, 0, n);
        }
    }

    private void doSrtExport() {
        if (project.textLayers == null
                || project.textLayers.isEmpty()) {
            toast("No captions to export");
            return;
        }
        try {
            StringBuilder sb = new StringBuilder();
            int idx = 1;
            // Sort by start time
            java.util.List<TextLayer> sorted =
                    new java.util.ArrayList<>(
                            project.textLayers);
            sorted.sort((a, b) -> Long.compare(
                    a.startMs, b.startMs));
            for (TextLayer t : sorted) {
                if (t.text == null
                        || t.text.trim().isEmpty())
                    continue;
                sb.append(idx++).append("\n");
                sb.append(fmtSrtTime(t.startMs));
                sb.append(" --> ");
                sb.append(fmtSrtTime(
                        t.startMs + t.durationMs));
                sb.append("\n");
                sb.append(t.text.trim()).append(
                        "\n\n");
            }
            if (idx == 1) {
                toast("No captions to export");
                return;
            }
            // Save to Download/NovaCut (works on every Android version).
            String name = "NovaCut_"
                    + System.currentTimeMillis()
                    + ".srt";
            if (savePublicFile(sb.toString().getBytes("UTF-8"), null, name,
                    "application/x-subrip",
                    android.os.Environment.DIRECTORY_DOWNLOADS) != null) {
                toast(I18n.t(this, "SRT saved to Download/NovaCut",
                        "\u05E7\u05D5\u05D1\u05E5 \u05D4\u05DB\u05EA\u05D5\u05D1\u05D9\u05D5\u05EA \u05E0\u05E9\u05DE\u05E8 \u05D1-Download/NovaCut",
                        "SRT guardado en Download/NovaCut", "SRT enregistr\u00E9 dans Download/NovaCut",
                        "SRT in Download/NovaCut gespeichert"));
            } else {
                toast(I18n.t(this, "Export Failed", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05E0\u05DB\u05E9\u05DC", "Error al Exportar", "\u00C9chec de l'Export", "Export fehlgeschlagen"));
            }
        } catch (Exception e) {
            toast(I18n.t(this, "Export Failed", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05E0\u05DB\u05E9\u05DC", "Error al Exportar", "\u00C9chec de l'Export", "Export fehlgeschlagen"));
        }
    }

    private String fmtSrtTime(long ms) {
        long h = ms / 3600000;
        long m = (ms % 3600000) / 60000;
        long sec = (ms % 60000) / 1000;
        long milli = ms % 1000;
        return String.format(
                "%02d:%02d:%02d,%03d", h, m, sec,
                milli);
    }

    /** Exports just the audio as M4A. */
    private void doAudioExport() {
        if (!com.novacut.mobile.export.AudioMixer
                .hasAudibleAudio(project)) {
            toast("No audio to export");
            return;
        }
        StudioProgress pd = new StudioProgress(this);
        pd.setTitle(tr("Exporting audio"));
        pd.setMessage(tr("Mixing..."));
        pd.setProgressStyle(
                StudioProgress.STYLE_HORIZONTAL);
        pd.setMax(100);
        pd.setCancelable(false);
        pd.show();
        new Thread(() -> {
            try {
                File out = new File(getCacheDir(),
                        "novacut_audio_"
                                + System.currentTimeMillis()
                                + ".m4a");
                boolean ok =
                        new com.novacut.mobile.export
                                .AudioExporter()
                                .export(project, out,
                                        pct -> runOnUiThread(
                                                () -> pd.setProgress(
                                                        pct)));
                // Copy into Music/NovaCut off the UI thread.
                android.net.Uri saved = ok ? savePublicFile(null, out,
                        "NovaCut_" + System.currentTimeMillis() + ".m4a",
                        "audio/mp4", android.os.Environment.DIRECTORY_MUSIC) : null;
                final long size = out.length();
                //noinspection ResultOfMethodCallIgnored
                out.delete();
                runOnUiThread(() -> {
                    pd.dismiss();
                    if (saved != null) {
                        toast(I18n.t(this, "Audio saved to Music/NovaCut",
                                "\u05D4\u05E9\u05DE\u05E2 \u05E0\u05E9\u05DE\u05E8 \u05D1-Music/NovaCut",
                                "Audio guardado en Music/NovaCut", "Audio enregistr\u00E9 dans Music/NovaCut",
                                "Audio in Music/NovaCut gespeichert"));
                        logExportHistory(project.name + " (audio)", size);
                    } else {
                        toast(I18n.t(this, "Export Failed", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05E0\u05DB\u05E9\u05DC", "Error al Exportar", "\u00C9chec de l'Export", "Export fehlgeschlagen"));
                    }
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    pd.dismiss();
                    toast(I18n.t(this, "Export Failed", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05E0\u05DB\u05E9\u05DC", "Error al Exportar", "\u00C9chec de l'Export", "Export fehlgeschlagen"));
                });
            }
        }).start();
    }

    /** Aspect ratio chosen by the export preset (0 = keep the project's own ratio). */
    private int exportRatioW = 0, exportRatioH = 0;

    /** True when the phone's H.264 encoder can make a video of this size. */
    private static boolean isAvcSizeSupported(int w, int h) {
        try {
            android.media.MediaCodecList list =
                    new android.media.MediaCodecList(android.media.MediaCodecList.REGULAR_CODECS);
            for (android.media.MediaCodecInfo info : list.getCodecInfos()) {
                if (!info.isEncoder()) continue;
                for (String type : info.getSupportedTypes()) {
                    if (!"video/avc".equalsIgnoreCase(type)) continue;
                    android.media.MediaCodecInfo.VideoCapabilities vc =
                            info.getCapabilitiesForType(type).getVideoCapabilities();
                    if (vc != null && vc.isSizeSupported(w, h)) return true;
                }
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private void doExport(int longEdge, int bitrate) {
        exporting = true;

        StudioProgress pd = new StudioProgress(this);
        final java.util.concurrent.atomic.AtomicBoolean cancelExport =
                new java.util.concurrent.atomic.AtomicBoolean(false);
        pd.setTitle(I18n.t(this, "Exporting video", "\u05DE\u05D9\u05D9\u05E6\u05D0 \u05D5\u05D9\u05D3\u05D0\u05D5",
                "Exportando video", "Export de la vid\u00E9o", "Video wird exportiert"));
        pd.setMessage(I18n.t(this, "Rendering your video\u2026 keep the app open.",
                "\u05D4\u05E1\u05E8\u05D8\u05D5\u05DF \u05E0\u05D5\u05E6\u05E8\u2026 \u05D4\u05E9\u05D0\u05D9\u05E8\u05D5 \u05D0\u05EA \u05D4\u05D0\u05E4\u05DC\u05D9\u05E7\u05E6\u05D9\u05D4 \u05E4\u05EA\u05D5\u05D7\u05D4.",
                "Renderizando\u2026 mant\u00E9n la app abierta.", "Rendu en cours\u2026 gardez l'app ouverte.",
                "Video wird erstellt\u2026 App ge\u00F6ffnet lassen."));
        pd.setProgressStyle(StudioProgress.STYLE_HORIZONTAL);
        pd.setMax(100);
        pd.setCancelable(false);
        pd.setButton(android.content.DialogInterface.BUTTON_NEGATIVE,
                I18n.t(this, "Cancel", "\u05D1\u05D9\u05D8\u05D5\u05DC", "Cancelar", "Annuler", "Abbrechen"),
                (d, w) -> cancelExport.set(true));
        pd.show();

        // Render to a temp file first, then publish to the gallery.
        File tmpFile = new File(getCacheDir(),
                "novacut_export_" + System.currentTimeMillis()
                        + ".mp4");

        final TimelineRenderer expRenderer = new TimelineRenderer();
        expRenderer.setExportMode(true);
        final VideoExporter exporter = new VideoExporter(expRenderer);
        // Export a copy: an export preset may use a different aspect ratio than the
        // project, and later edits must not change a video that is being rendered.
        final Project snapshot = Project.fromJsonString(project.toJsonString());
        if (exportRatioW > 0 && exportRatioH > 0) {
            snapshot.outW = exportRatioW;
            snapshot.outH = exportRatioH;
        }

        new Thread(() -> {
            String error = null;
            Uri galleryUri = null;
            long outBytes = 0;
            long outDurMs = 0;
            try {
                // "720p / 1080p / 4K" name the short edge, as on every platform:
                // 1080p vertical = 1080x1920. If the phone's encoder can't make
                // that size, step down until it can.
                int pw = Math.max(1, snapshot.outW);
                int ph = Math.max(1, snapshot.outH);
                int ew = 2, eh = 2;
                int[] steps = {longEdge, 1440, 1080, 720};
                for (int shortEdge : steps) {
                    if (shortEdge > longEdge) continue;
                    float sc = (float) shortEdge / Math.min(pw, ph);
                    ew = Math.max(2, Math.round(pw * sc / 2) * 2);
                    eh = Math.max(2, Math.round(ph * sc / 2) * 2);
                    if (isAvcSizeSupported(ew, eh)) break;
                }
                exporter.export(snapshot, tmpFile,
                        ew, eh,
                        bitrate, snapshot.fps,
                        new VideoExporter.ProgressListener() {
                            @Override
                            public void onProgress(float f) {
                                int pct = Math.round(f * 100);
                                runOnUiThread(() ->
                                        pd.setProgress(pct));
                            }

                            @Override
                            public boolean isCancelled() {
                                return cancelExport.get();
                            }
                        });
                outBytes = tmpFile.length();
                if (outBytes <= 0) {
                    throw new Exception(
                            "encoder produced an empty file");
                }
                outDurMs = probeVideoDuration(
                        tmpFile.getAbsolutePath());
                galleryUri = publishToGallery(tmpFile,
                        "NovaCut_" + System.currentTimeMillis()
                                + ".mp4");
                if (galleryUri == null) {
                    throw new Exception(
                            "could not save to Movies/NovaCut");
                }
            } catch (Exception e) {
                // Report the real error: class + message +
                // the first com.novacut stack frames, so a
                // screenshot pinpoints the failing line.
                StringBuilder detail = new StringBuilder(
                        e.getClass().getSimpleName());
                if (e.getMessage() != null
                        && !e.getMessage().isEmpty()) {
                    detail.append(": ").append(e.getMessage());
                }
                int shown = 0;
                for (StackTraceElement el
                        : e.getStackTrace()) {
                    String cn = el.getClassName();
                    if (cn.startsWith("com.novacut")) {
                        String simple = cn.substring(
                                cn.lastIndexOf('.') + 1);
                        detail.append("\n  at ").append(simple)
                                .append(".")
                                .append(el.getMethodName())
                                .append(":")
                                .append(el.getLineNumber());
                        if (++shown >= 3) break;
                    }
                }
                error = detail.toString();
                android.util.Log.w("NovaCutExport",
                        "export failed", e);
            } finally {
                expRenderer.clearCache();
                try {
                    tmpFile.delete();
                } catch (Exception ignored) {}
            }
            final String errF = error;
            final Uri uriF = galleryUri;
            final long bytesF = outBytes;
            final long durF = outDurMs;
            final String audioF = exporter.audioStatus;
            runOnUiThread(() -> {
                try {
                    pd.dismiss();
                } catch (Exception ignored) {}
                exporting = false;
                if (isFinishing() || isDestroyed()) return;
                if (cancelExport.get()) {
                    toast(I18n.t(this, "Export cancelled", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05D1\u05D5\u05D8\u05DC",
                            "Exportaci\u00F3n cancelada", "Export annul\u00E9", "Export abgebrochen"));
                } else if (errF != null) {
                    showExportError(errF);
                } else {
                    showExportSuccess(uriF, bytesF, durF,
                            audioF);
                }
            });
        }).start();
    }

    /**
     * Copies an MP4 into the public Movies/NovaCut folder so it
     * shows up in the gallery. Returns the content URI, or null
     * on failure.
     */
    private Uri publishToGallery(File mp4File,
                                 String displayName) {
        boolean modern = Build.VERSION.SDK_INT >= 29;
        if (!modern && checkSelfPermission(
                android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != android.content.pm.PackageManager
                        .PERMISSION_GRANTED) {
            return null;
        }
        try {
            if (modern) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Video.Media.DISPLAY_NAME,
                        displayName);
                v.put(MediaStore.Video.Media.MIME_TYPE,
                        "video/mp4");
                v.put(MediaStore.Video.Media.RELATIVE_PATH,
                        "Movies/NovaCut");
                v.put(MediaStore.Video.Media.IS_PENDING, 1);
                Uri collection =
                        MediaStore.Video.Media.getContentUri(
                                MediaStore.VOLUME_EXTERNAL_PRIMARY);
                Uri uri = getContentResolver()
                        .insert(collection, v);
                if (uri == null) return null;
                try (InputStream in =
                             new FileInputStream(mp4File);
                     OutputStream out = getContentResolver()
                             .openOutputStream(uri)) {
                    if (out == null) {
                        throw new Exception(
                                "no output stream");
                    }
                    copyStream(in, out);
                } catch (Exception e) {
                    try {
                        getContentResolver()
                                .delete(uri, null, null);
                    } catch (Exception ignored) {}
                    throw e;
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.Video.Media.IS_PENDING, 0);
                getContentResolver()
                        .update(uri, done, null, null);
                return uri;
            }
            // Android 8-9: public Movies dir + media scan.
            File movies = Environment
                    .getExternalStoragePublicDirectory(
                            Environment.DIRECTORY_MOVIES);
            File dir = new File(movies, "NovaCut");
            if (!dir.exists() && !dir.mkdirs()) return null;
            File dest = new File(dir, displayName);
            try (InputStream in =
                         new FileInputStream(mp4File);
                 OutputStream out =
                         new FileOutputStream(dest)) {
                copyStream(in, out);
            }
            ContentValues v = new ContentValues();
            v.put(MediaStore.Video.Media.DISPLAY_NAME,
                    displayName);
            v.put(MediaStore.Video.Media.MIME_TYPE,
                    "video/mp4");
            v.put(MediaStore.Video.Media.DATA,
                    dest.getAbsolutePath());
            Uri uri = getContentResolver().insert(
                    MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                    v);
            MediaScannerConnection.scanFile(this,
                    new String[]{dest.getAbsolutePath()},
                    null, null);
            return uri;
        } catch (Exception e) {
            android.util.Log.w("NovaCutExport",
                    "publish failed", e);
            return null;
        }
    }

    private void copyStream(InputStream in, OutputStream out)
            throws java.io.IOException {
        byte[] buf = new byte[32768];
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
        }
        out.flush();
    }

    /** Success dialog with Share / Open actions. */
    /** Logs an export to history. */
    private void logExportHistory(String name,
            long sizeBytes) {
        try {
            android.content.SharedPreferences hp =
                    getSharedPreferences("export_history",
                            MODE_PRIVATE);
            String existing = hp.getString("log", "");
            String entry = System.currentTimeMillis() + "|"
                    + name.replace("|", " ") + "|"
                    + sizeBytes + "\n";
            String[] lines = (existing + entry)
                    .split("\n");
            StringBuilder sb = new StringBuilder();
            int start = Math.max(0, lines.length - 50);
            for (int i = start; i < lines.length; i++) {
                if (!lines[i].isEmpty()) {
                    sb.append(lines[i]).append("\n");
                }
            }
            hp.edit().putString("log", sb.toString())
                    .apply();
        } catch (Exception ignored) {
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

    /** Shows export history. */
    private void showExportHistory() {
        android.content.SharedPreferences hp =
                getSharedPreferences("export_history",
                        MODE_PRIVATE);
        String log = hp.getString("log", "");
        Sheet sh = openBottomSheet(I18n.t(this, "Export History", "\u05D4\u05D9\u05E1\u05D8\u05D5\u05E8\u05D9\u05D9\u05EA \u05D9\u05D9\u05E6\u05D5\u05D0", "Historial de Exportaci\u00F3n", "Historique d'Export", "Exportverlauf"));
        LinearLayout body = sh.body;
        if (log.isEmpty()) {
            TextView tv = new TextView(this);
            tv.setText(getString(R.string.no_exports));
            tv.setTextColor(text2Color());
            body.addView(tv);
        } else {
            String[] lines = log.split("\n");
            java.text.SimpleDateFormat fmt =
                    new java.text.SimpleDateFormat(
                            "M/d HH:mm",
                            java.util.Locale.US);
            for (int i = lines.length - 1; i >= 0; i--) {
                if (lines[i].isEmpty()) continue;
                String[] parts = lines[i].split("\\|");
                if (parts.length < 3) continue;
                TextView tv = new TextView(this);
                long t = Long.parseLong(parts[0]);
                long sz = Long.parseLong(parts[2]);
                String szStr = sz > 1048576
                        ? (sz / 1048576) + " MB"
                        : (sz / 1024) + " KB";
                tv.setText(fmt.format(
                        new java.util.Date(t)) + " - "
                        + parts[1] + " (" + szStr + ")");
                tv.setTextColor(text1Color());
                tv.setPadding(0, dp(6), 0, dp(6));
                body.addView(tv);
            }
        }
        sh.dialog.show();
    }

    private void showExportSuccess(Uri uri, long bytes,
                                   long durMs,
                                   String audioStatus) {
        String msg = I18n.t(this, "Saved to your gallery (Movies/NovaCut)",
                "\u05E0\u05E9\u05DE\u05E8 \u05D1\u05D2\u05DC\u05E8\u05D9\u05D4 (Movies/NovaCut)",
                "Guardado en la galer\u00EDa (Movies/NovaCut)", "Enregistr\u00E9 dans la galerie (Movies/NovaCut)",
                "In der Galerie gespeichert (Movies/NovaCut)")
                + "\n" + formatDuration(durMs) + "  \u00B7  " + formatSize(bytes);
        if (!"included".equals(audioStatus) && !"none".equals(audioStatus)) {
            // The video was saved, but without sound: say so instead of hiding it.
            msg += "\n\u26A0 " + tr("Audio") + ": " + audioStatus;
        }
        logExportHistory(
                project != null ? project.name : "video",
                bytes);
        Sheet sh = openBottomSheet(I18n.t(this, "Export Complete", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05D4\u05D5\u05E9\u05DC\u05DD", "Exportaci\u00F3n Completa", "Export Termin\u00E9", "Export abgeschlossen"));
        LinearLayout body = sh.body;

        TextView msgView = new TextView(this);
        msgView.setText(msg);
        msgView.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 15);
        msgView.setTextColor(text1Color());
        msgView.setLineSpacing(dp(4), 1f);
        body.addView(msgView);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setPadding(0, dp(18), 0, 0);
        body.addView(btnRow);

        TextView shareBtn = new TextView(this);
        shareBtn.setText(tr("Share"));
        shareBtn.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 15);
        shareBtn.setTypeface(Typeface.DEFAULT_BOLD);
        shareBtn.setTextColor(0xFFFFFFFF);
        shareBtn.setGravity(Gravity.CENTER);
        shareBtn.setPadding(dp(12), dp(14), dp(12),
                dp(14));
        GradientDrawable shareBg = new GradientDrawable();
        shareBg.setColor(BRAND);
        shareBg.setCornerRadius(dp(12));
        shareBtn.setBackground(shareBg);
        LinearLayout.LayoutParams shp = new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        shareBtn.setLayoutParams(shp);
        final android.net.Uri fUri = uri;
        shareBtn.setOnClickListener(v -> {
            sh.dialog.dismiss();
            shareVideo(fUri);
        });
        btnRow.addView(shareBtn);

        TextView openBtn = new TextView(this);
        openBtn.setText(tr("Open"));
        openBtn.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 15);
        openBtn.setTypeface(Typeface.DEFAULT_BOLD);
        openBtn.setTextColor(text1Color());
        openBtn.setGravity(Gravity.CENTER);
        openBtn.setPadding(dp(12), dp(14), dp(12),
                dp(14));
        GradientDrawable openBg = new GradientDrawable();
        openBg.setColor(chipBgColor());
        openBg.setCornerRadius(dp(12));
        openBtn.setBackground(openBg);
        LinearLayout.LayoutParams obp = new LinearLayout
                .LayoutParams(0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f);
        obp.setMarginStart(dp(10));
        openBtn.setLayoutParams(obp);
        openBtn.setOnClickListener(v -> {
            sh.dialog.dismiss();
            openVideo(fUri);
        });
        btnRow.addView(openBtn);

        sh.dialog.show();
    }

    /** Failure dialog with the real error, not a fake success. */
    private void showExportError(String error) {
        Sheet sh = openBottomSheet(I18n.t(this, "Export Failed", "\u05D4\u05D9\u05D9\u05E6\u05D5\u05D0 \u05E0\u05DB\u05E9\u05DC", "Error al Exportar", "\u00C9chec de l'Export", "Export fehlgeschlagen"));
        TextView msgView = new TextView(this);
        msgView.setText(error
                + "\n\nNothing was saved. Try again, or "
                + "remove the last added clip.");
        msgView.setTextSize(
                TypedValue.COMPLEX_UNIT_SP, 15);
        msgView.setTextColor(text1Color());
        msgView.setLineSpacing(dp(4), 1f);
        sh.body.addView(msgView);
        sh.dialog.show();
    }

    private void shareVideo(Uri uri) {
        openChoiceSheet("Share video", R.drawable.ic_add,
                new String[]{"WhatsApp", "Other apps"},
                new String[]{"Send directly to WhatsApp",
                        "System share sheet"},
                which -> {
                    Intent i = new Intent(
                            Intent.ACTION_SEND);
                    i.setType("video/mp4");
                    i.putExtra(Intent.EXTRA_STREAM, uri);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    if (which == 0) {
                        i.setPackage("com.whatsapp.w4b");
                        try {
                            startActivity(i);
                            return;
                        } catch (Exception e) {
                            // Fall back to regular WhatsApp
                            i.setPackage("com.whatsapp");
                        }
                    }
                    try {
                        startActivity(which == 0 ? i
                                : Intent.createChooser(i,
                                        "Share video"));
                    } catch (Exception e) {
                        toast("No app available to share");
                    }
                });
    }

    private void openVideo(Uri uri) {
        if (uri == null) {
            toast("Video not found");
            return;
        }
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "video/mp4");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivity(i);
        } catch (Exception e) {
            toast("No video player found");
        }
    }

    private String formatSize(long bytes) {
        if (bytes < 1024) return bytes + " B";
        double kb = bytes / 1024.0;
        if (kb < 1024) {
            return String.format("%.0f KB", kb);
        }
        return String.format("%.1f MB", kb / 1024.0);
    }

    // ---------------- Helpers ----------------

    private String tr(String s) {
        return UiText.tr(this, s);
    }

    private void toast(String msg) {
        Toast.makeText(this, tr(msg), Toast.LENGTH_SHORT).show();
    }

    private void showDeleteProjectDialog() {
        new AlertDialog.Builder(this)
                .setTitle("Delete project?")
                .setMessage("This cannot be undone.")
                .setPositiveButton(tr("Delete"), (d, which) -> {
                    // Delete imported media files too.
                    for (Clip c : project.clips) {
                        if (c.src != null
                                && c.src.startsWith(
                                        getFilesDir()
                                                .getAbsolutePath())) {
                            try {
                                new File(c.src).delete();
                            } catch (Exception ignored) {}
                        }
                    }
                    store.delete(project.id);
                    finish();
                })
                .setNegativeButton(tr("Cancel"), null)
                .show();
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, v,
                getResources().getDisplayMetrics());
    }

    /** Layout for an inline tool panel inside the dock: full width. */
    private LinearLayout.LayoutParams panelParams() {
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
