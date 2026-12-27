package com.novacut.mobile.ui;

import android.animation.ObjectAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.LinearInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.novacut.mobile.R;

/** A dialog for work that takes a while: how far it is, and a button to stop it if that can be done. */
final class Progress {
    private final Sheet sheet;
    private final Context ctx;
    private final FrameLayout orb;
    private final TextView what, percent;
    private final Bar bar;

    Progress(Context ctx, CharSequence name, CharSequence text) {
        this.ctx = ctx;
        Tokens t = Tokens.of(ctx);
        sheet = new Sheet(ctx, name);
        sheet.lock(true);
        // A long export must not end because the screen turns off.
        sheet.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        orb = new FrameLayout(ctx);
        View round = new View(ctx);
        round.setBackground(Ui.box(ctx, t.accentSoft, 28));
        orb.addView(round, new FrameLayout.LayoutParams(Ui.dp(ctx, 56), Ui.dp(ctx, 56), Gravity.CENTER));
        ImageView wheel = Ui.icon(ctx, R.drawable.ic_loader_circle, t.accentText, 28);
        orb.addView(wheel, new FrameLayout.LayoutParams(Ui.dp(ctx, 28), Ui.dp(ctx, 28), Gravity.CENTER));
        ObjectAnimator turn = ObjectAnimator.ofFloat(wheel, View.ROTATION, 0, 360);
        turn.setDuration(900);
        turn.setRepeatCount(ObjectAnimator.INFINITE);
        turn.setInterpolator(new LinearInterpolator());
        turn.start();
        sheet.setOnDismissListener(d -> turn.cancel());
        sheet.add(orb);

        what = Ui.text(ctx, text, 14, Ui.SEMI, t.text);
        what.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        LinearLayout row = Ui.row(ctx, 12);
        row.addView(what, Ui.rest());
        percent = Ui.text(ctx, "0%", 14, Ui.MONO, t.text);
        percent.setVisibility(View.GONE);
        row.addView(percent, Ui.size(Ui.WRAP, Ui.WRAP));

        LinearLayout known = Ui.col(ctx, 12);
        known.addView(row, Ui.size(Ui.FILL, Ui.WRAP));
        bar = new Bar(ctx);
        bar.setVisibility(View.GONE);
        known.addView(bar, Ui.size(Ui.FILL, Ui.dp(ctx, 8)));
        sheet.add(known);
        sheet.show();
    }

    /** @param f from 0 to 1 */
    void at(float f) {
        if (bar.getVisibility() != View.VISIBLE) {
            orb.setVisibility(View.GONE);
            what.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
            percent.setVisibility(View.VISIBLE);
            bar.setVisibility(View.VISIBLE);
        }
        bar.at = Math.max(0, Math.min(1, f));
        bar.invalidate();
        percent.setText(Math.round(bar.at * 100) + "%");
    }

    void canStop(CharSequence name, Runnable stop) {
        Ui.Btn b = new Ui.Btn(ctx, Ui.CHIP, 0, name);
        sheet.add(b.tap(() -> {
            b.setEnabled(false);
            stop.run();
        }));
    }

    void close() {
        try {
            sheet.dismiss();
        } catch (Exception ignored) {
            // Its screen is gone already.
        }
    }

    private static final class Bar extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float at;

        Bar(Context ctx) {
            super(ctx);
        }

        @Override
        protected void onDraw(Canvas c) {
            float w = getWidth(), h = getHeight(), to = Math.max(h, w * at);
            boolean rtl = getLayoutDirection() == LAYOUT_DIRECTION_RTL;
            p.setColor(Tokens.of(getContext()).chip);
            c.drawRoundRect(0, 0, w, h, h / 2, h / 2, p);
            p.setColor(Tokens.ACCENT);
            if (at > 0) c.drawRoundRect(rtl ? w - to : 0, 0, rtl ? w : to, h, h / 2, h / 2, p);
        }
    }
}
