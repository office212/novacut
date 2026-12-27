package com.novacut.mobile.ui;

import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.novacut.mobile.R;

import java.util.function.Consumer;
import java.util.function.IntConsumer;

/**
 * A dialog: it comes up from the bottom edge, where the thumb is, with its name, a button to close it
 * and content that scrolls. On a wide screen it stands in the middle. The same as the web's dialogs.
 */
final class Sheet extends Dialog {
    /** Add the content here. */
    final LinearLayout body;
    private final Context ctx;
    private final TextView title;
    private final Ui.Btn close;

    Sheet(Context ctx, CharSequence name) {
        super(ctx);
        this.ctx = ctx;
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        Tokens t = Tokens.of(ctx);
        DisplayMetrics screen = ctx.getResources().getDisplayMetrics();
        boolean wide = screen.widthPixels >= Ui.dp(ctx, 1024);

        LinearLayout root = new LinearLayout(ctx) {
            @Override
            protected void onMeasure(int w, int h) {
                int room = MeasureSpec.getMode(h) == MeasureSpec.UNSPECIFIED ? screen.heightPixels : MeasureSpec.getSize(h);
                super.onMeasure(w, MeasureSpec.makeMeasureSpec(Math.min(room, (int) (screen.heightPixels * 0.9f)), MeasureSpec.AT_MOST));
            }
        };
        root.setOrientation(LinearLayout.VERTICAL);
        float r = Ui.dp(ctx, Tokens.R_XL), low = wide ? r : 0;
        GradientDrawable bg = Ui.box(ctx, t.card, 0, 1, t.lineStrong);
        bg.setCornerRadii(new float[]{r, r, r, r, low, low, low, low});
        root.setBackground(bg);

        LinearLayout head = Ui.row(ctx, 16);
        ThemeHelper.setPaddingStartEnd(head, Ui.dp(ctx, 20), Ui.dp(ctx, 12), Ui.dp(ctx, 12), Ui.dp(ctx, 12));
        head.setMinimumHeight(Ui.dp(ctx, 64));
        title = Ui.text(ctx, name, 17, Ui.BOLD, t.text);
        if (Build.VERSION.SDK_INT >= 28) title.setAccessibilityHeading(true);
        head.addView(title, Ui.rest());
        close = Ui.iconBtn(ctx, R.drawable.ic_x, ctx.getString(R.string.closeBtn), this::cancel);
        head.addView(close);
        root.addView(head);
        root.addView(Ui.line(ctx));

        body = Ui.col(ctx, 16);
        int pad = Ui.dp(ctx, 20);
        body.setPadding(pad, pad, pad, pad);
        ScrollView scroll = new ScrollView(ctx);
        scroll.setClipToPadding(false);
        scroll.addView(body);
        root.addView(scroll, new LinearLayout.LayoutParams(Ui.FILL, 0, 1f));
        setContentView(root);
        if (!wide) ThemeHelper.keepClearOfSystemBars(root);

        Window w = getWindow();
        w.setBackgroundDrawable(new ColorDrawable(0));
        w.setLayout(Math.min(screen.widthPixels, Ui.dp(ctx, wide ? 480 : 640)), Ui.WRAP);
        w.setGravity(wide ? Gravity.CENTER : Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        w.setDimAmount(0.72f);
        w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        w.setWindowAnimations(R.style.NovaCut_SheetAnimation);
        w.getDecorView().setPadding(0, 0, 0, 0);
        w.setTitle(name); // for screen readers
    }

    /** Adds something as wide as the dialog. */
    <T extends View> T add(T v) {
        body.addView(v, new LinearLayout.LayoutParams(Ui.FILL, Ui.WRAP));
        return v;
    }

    void name(CharSequence name) {
        title.setText(name);
    }

    /** For work that must not be left by accident: no way out but the content's own buttons. */
    void lock(boolean on) {
        setCancelable(!on);
        close.setVisibility(on ? View.GONE : View.VISIBLE);
    }

    /** A question with a button that does it, and one that doesn't. */
    static Sheet confirm(Context ctx, CharSequence name, CharSequence text, CharSequence yes, boolean danger, Runnable onYes) {
        Sheet s = new Sheet(ctx, name);
        if (text != null) s.add(Ui.text(ctx, text, 14, Ui.REGULAR, Tokens.of(ctx).text2));
        Ui.Btn go = new Ui.Btn(ctx, danger ? Ui.RECORDING : Ui.PRIMARY, 0, yes).narrow().tap(() -> {
            s.dismiss();
            onYes.run();
        });
        s.add(Ui.Grid.columns(ctx, 2, 8).with(Ui.btn(ctx, 0, I18n.t(ctx, "Cancel", "\u05D1\u05D9\u05D8\u05D5\u05DC", "Cancelar", "Annuler",
                "Abbrechen"), s::cancel).narrow(), go));
        s.show();
        return s;
    }

    /** Asks for a line of text. */
    static Sheet ask(Context ctx, CharSequence name, CharSequence label, String value, Consumer<String> onSave) {
        Sheet s = new Sheet(ctx, name);
        EditText e = Ui.input(ctx, value, null);
        e.setSelectAllOnFocus(true);
        e.setSingleLine(true);
        s.add(Ui.field(ctx, label, e));
        Runnable save = () -> {
            String to = e.getText().toString().trim();
            s.dismiss();
            if (!to.isEmpty()) onSave.accept(to);
        };
        e.setOnEditorActionListener((v, id, ev) -> {
            save.run();
            return true;
        });
        s.add(new Ui.Btn(ctx, Ui.PRIMARY, 0, ctx.getString(R.string.saveBtn)).tap(save));
        s.show();
        e.requestFocus();
        s.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
                | WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE);
        return s;
    }

    /** A color of one's own. */
    static void color(Context ctx, int now, IntConsumer onPick) {
        Sheet s = new Sheet(ctx, ctx.getString(R.string.customColor));
        float[] hsv = new float[3];
        Color.colorToHSV(now, hsv);
        View sample = new View(ctx);
        sample.setBackground(Ui.box(ctx, now, Tokens.R_MD, 1, Tokens.of(ctx).lineStrong));
        s.body.addView(sample, Ui.size(Ui.FILL, Ui.dp(ctx, 48)));
        Runnable show = () -> {
            int color = Color.HSVToColor(hsv);
            sample.setBackground(Ui.box(ctx, color, Tokens.R_MD, 1, Tokens.of(ctx).lineStrong));
            onPick.accept(color);
        };
        Runnable nothing = () -> { };
        s.add(new Ui.Slider(ctx, ctx.getString(R.string.hue), 0, 359, 1, Float.NaN, hsv[0], v -> Math.round(v) + "\u00B0", nothing, v -> {
            hsv[0] = v;
            show.run();
        }));
        s.add(new Ui.Slider(ctx, ctx.getString(R.string.saturation), 0, 100, 1, Float.NaN, hsv[1] * 100, v -> Math.round(v) + "%", nothing, v -> {
            hsv[1] = v / 100;
            show.run();
        }));
        s.add(new Ui.Slider(ctx, ctx.getString(R.string.brightness), 0, 100, 1, Float.NaN, hsv[2] * 100, v -> Math.round(v) + "%", nothing, v -> {
            hsv[2] = v / 100;
            show.run();
        }));
        s.show();
    }
}
