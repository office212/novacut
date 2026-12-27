package com.novacut.mobile.ui;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.SweepGradient;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.graphics.drawable.LayerDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.drawable.StateListDrawable;
import android.text.InputType;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.TextUtils;
import android.text.style.LineHeightSpan;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;

import com.novacut.mobile.R;

import java.util.function.IntConsumer;

/**
 * The components of the design system: the same as the web editor's on a phone, with the same names
 * and sizes as in app/css/editor.css. Colors come from {@link Tokens}. Sizes are in dp.
 */
final class Ui {
    private Ui() {
    }

    static final int REGULAR = 400, MEDIUM = 500, SEMI = 600, BOLD = 700, MONO = -1;
    static final int FILL = ViewGroup.LayoutParams.MATCH_PARENT, WRAP = ViewGroup.LayoutParams.WRAP_CONTENT;

    // ---------- Measures and drawables ----------

    static int dp(Context ctx, float v) {
        return Math.round(v * ctx.getResources().getDisplayMetrics().density);
    }

    static GradientDrawable box(Context ctx, int fill, float radius) {
        return box(ctx, fill, radius, 0, 0);
    }

    static GradientDrawable box(Context ctx, int fill, float radius, float border, int borderColor) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setCornerRadius(dp(ctx, radius));
        if (border > 0) d.setStroke(dp(ctx, border), borderColor);
        return d;
    }

    /** A background that answers to touch, and to the focus of a keyboard. */
    static Drawable press(Context ctx, Drawable content, float radius) {
        int color = (Tokens.of(ctx).text & 0x00FFFFFF) | 0x24000000;
        return new RippleDrawable(ColorStateList.valueOf(color), content, box(ctx, 0xFFFFFFFF, radius));
    }

    /** A surface with a line along its top or bottom edge. */
    static Drawable edge(Context ctx, int fill, int gravity) {
        int line = dp(ctx, 1);
        return new LayerDrawable(new Drawable[]{new ColorDrawable(Tokens.of(ctx).line), new InsetDrawable(
                new ColorDrawable(fill), 0, gravity == Gravity.TOP ? line : 0, 0, gravity == Gravity.TOP ? 0 : line)}) {
            @Override
            public boolean getPadding(android.graphics.Rect padding) {
                return false; // the view keeps its own
            }
        };
    }

    static ImageView icon(Context ctx, int res, int color, float size) {
        ImageView v = new ImageView(ctx);
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(ctx, size), dp(ctx, size)));
        v.setImageDrawable(ctx.getDrawable(res).mutate());
        v.setColorFilter(color);
        return v;
    }

    // ---------- Texts ----------

    static TextView text(Context ctx, CharSequence s, float sp, int weight, int color) {
        TextView v = new TextView(ctx);
        v.setText(s);
        v.setTextSize(sp);
        v.setTypeface(ThemeHelper.font(weight));
        v.setTextColor(color);
        v.setIncludeFontPadding(false);
        v.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START); // a Latin name starts at the right in Hebrew too
        if (weight == MONO) v.setTextDirection(View.TEXT_DIRECTION_LTR);
        return v;
    }

    /** Sets the height of each line, in parts of the size of the letters, like line-height on the web. */
    static TextView lines(TextView v, float height) {
        final int px = Math.round(v.getTextSize() * height);
        SpannableString s = new SpannableString(v.getText().toString());
        s.setSpan((LineHeightSpan) (text, start, end, top, at, fm) -> {
            int more = px - (fm.descent - fm.ascent);
            fm.descent += Math.floorDiv(more, 2);
            fm.ascent = fm.descent - px;
            fm.top = fm.ascent;
            fm.bottom = fm.descent;
        }, 0, s.length(), Spanned.SPAN_INCLUSIVE_INCLUSIVE);
        v.setText(s);
        return v;
    }

    static TextView oneLine(TextView v) {
        v.setSingleLine(true);
        v.setEllipsize(TextUtils.TruncateAt.END);
        return v;
    }

    static TextView hint(Context ctx, CharSequence s) {
        return lines(text(ctx, s, 12, REGULAR, Tokens.of(ctx).text2), 1.5f);
    }

    /** The name of a part of a panel. */
    static TextView section(Context ctx, CharSequence s) {
        TextView v = text(ctx, s, 12, BOLD, Tokens.of(ctx).text2);
        v.setPadding(0, dp(ctx, 4), 0, 0);
        if (android.os.Build.VERSION.SDK_INT >= 28) v.setAccessibilityHeading(true);
        return v;
    }

    /** The name of a field or of a group of choices. */
    static TextView label(Context ctx, CharSequence s) {
        return text(ctx, s, 13, SEMI, Tokens.of(ctx).text);
    }

    // ---------- Layout ----------

    static LinearLayout col(Context ctx, float gap) {
        LinearLayout l = new LinearLayout(ctx);
        l.setOrientation(LinearLayout.VERTICAL);
        return gap(l, gap);
    }

    static LinearLayout row(Context ctx, float gap) {
        LinearLayout l = new LinearLayout(ctx);
        l.setGravity(Gravity.CENTER_VERTICAL);
        return gap(l, gap);
    }

    /** Room between the children that are shown. */
    private static LinearLayout gap(LinearLayout l, float gap) {
        l.setClipChildren(false); // the outline of a chosen tile lies around it
        l.setClipToPadding(false);
        l.setBaselineAligned(false);
        GradientDrawable room = new GradientDrawable();
        room.setColor(0);
        room.setSize(dp(l.getContext(), gap), dp(l.getContext(), gap));
        l.setDividerDrawable(room);
        l.setShowDividers(LinearLayout.SHOW_DIVIDER_MIDDLE);
        return l;
    }

    static LinearLayout.LayoutParams size(int w, int h) {
        return new LinearLayout.LayoutParams(w, h);
    }

    /** Takes the room that the others leave. */
    static LinearLayout.LayoutParams rest() {
        return new LinearLayout.LayoutParams(0, WRAP, 1f);
    }

    static View line(Context ctx) {
        View v = new View(ctx);
        v.setBackgroundColor(Tokens.of(ctx).line);
        v.setLayoutParams(size(FILL, dp(ctx, 1)));
        return v;
    }

    /** The bar with a panel's name. */
    static LinearLayout bar(Context ctx) {
        LinearLayout l = row(ctx, 8);
        l.setMinimumHeight(dp(ctx, Tokens.BAR));
        l.setPadding(dp(ctx, 12), 0, dp(ctx, 12), 0);
        l.setBackground(edge(ctx, Tokens.of(ctx).card, Gravity.BOTTOM));
        l.setLayoutParams(size(FILL, WRAP));
        return l;
    }

    static LinearLayout panelBody(Context ctx) {
        LinearLayout l = col(ctx, 12);
        l.setPadding(dp(ctx, 12), dp(ctx, 12), dp(ctx, 12), dp(ctx, 12));
        return l;
    }

    static LinearLayout group(Context ctx, CharSequence name, View... views) {
        LinearLayout l = col(ctx, 8);
        l.addView(label(ctx, name));
        for (View v : views) l.addView(v, size(FILL, WRAP));
        return l;
    }

    /** Columns of the same width, as many as asked for or as fit. */
    static final class Grid extends ViewGroup {
        private final int columns, cell, gapX, gapY;
        private final boolean fixed;

        private Grid(Context ctx, int columns, float cell, boolean fixed, float gapX, float gapY) {
            super(ctx);
            this.columns = columns;
            this.cell = dp(ctx, cell);
            this.fixed = fixed;
            this.gapX = dp(ctx, gapX);
            this.gapY = dp(ctx, gapY);
            setClipChildren(false);
            setLayoutParams(size(FILL, WRAP));
        }

        static Grid columns(Context ctx, int columns, float gap) {
            return new Grid(ctx, columns, 0, false, gap, gap);
        }

        /** As many columns as fit, each at least this wide. */
        static Grid fill(Context ctx, float cell, float gapX, float gapY) {
            return new Grid(ctx, 0, cell, false, gapX, gapY);
        }

        /** Things of one size, side by side and then on the next line. */
        static Grid wrap(Context ctx, float cell, float gap) {
            return new Grid(ctx, 0, cell, true, gap, gap);
        }

        Grid with(View... views) {
            for (View v : views) addView(v);
            return this;
        }

        private int columnsIn(int width) {
            return columns > 0 ? columns : Math.max(1, (width + gapX) / (cell + gapX));
        }

        private int cellIn(int width) {
            return fixed ? cell : (width - gapX * (columnsIn(width) - 1)) / columnsIn(width);
        }

        @Override
        protected void onMeasure(int widthSpec, int heightSpec) {
            int width = MeasureSpec.getSize(widthSpec), n = columnsIn(width), h = 0;
            int w = MeasureSpec.makeMeasureSpec(cellIn(width), MeasureSpec.EXACTLY);
            for (int i = 0; i < getChildCount(); i += n) {
                int row = 0;
                for (int k = i; k < Math.min(i + n, getChildCount()); k++) {
                    getChildAt(k).measure(w, MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
                    row = Math.max(row, getChildAt(k).getMeasuredHeight());
                }
                for (int k = i; k < Math.min(i + n, getChildCount()); k++) {
                    if (getChildAt(k).getMeasuredHeight() < row) {
                        getChildAt(k).measure(w, MeasureSpec.makeMeasureSpec(row, MeasureSpec.EXACTLY));
                    }
                }
                h += row + (i > 0 ? gapY : 0);
            }
            setMeasuredDimension(width, h);
        }

        @Override
        protected void onLayout(boolean changed, int l, int t, int r, int b) {
            int width = r - l, n = columnsIn(width), y = 0;
            boolean rtl = LocaleHelper.isRtl(getContext()) && getLayoutDirection() == LAYOUT_DIRECTION_RTL;
            for (int i = 0; i < getChildCount(); i += n) {
                for (int k = i; k < Math.min(i + n, getChildCount()); k++) {
                    View v = getChildAt(k);
                    int x = (k - i) * (cellIn(width) + gapX);
                    if (rtl) x = width - x - v.getMeasuredWidth();
                    v.layout(x, y, x + v.getMeasuredWidth(), y + v.getMeasuredHeight());
                }
                y += getChildAt(i).getMeasuredHeight() + gapY;
            }
        }
    }

    /** A row that scrolls sideways when it is too long. */
    static HorizontalScrollView sideways(Context ctx, View content) {
        HorizontalScrollView s = new HorizontalScrollView(ctx);
        s.setHorizontalScrollBarEnabled(false);
        s.setFillViewport(true);
        s.addView(content, new ViewGroup.LayoutParams(WRAP, WRAP));
        s.setLayoutParams(size(FILL, WRAP));
        return s;
    }

    // ---------- Buttons ----------

    static final int CHIP = 0, GHOST = 1, TONAL = 2, PRIMARY = 3, DANGER = 4, PLAY = 5, RECORDING = 6, DANGER_CHIP = 7;

    static final class Btn extends LinearLayout {
        final ImageView image;
        final TextView label;
        private int kind;
        private boolean active;
        private float radius = Tokens.R_MD;

        /** @param icon 0 for none; {@code text} null for a button that only has an icon: give it a name with {@link #named} */
        Btn(Context ctx, int kind, int icon, CharSequence text) {
            super(ctx);
            this.kind = kind;
            setGravity(Gravity.CENTER);
            Ui.gap(this, 8);
            setMinimumHeight(dp(ctx, Tokens.CONTROL));
            setMinimumWidth(dp(ctx, Tokens.CONTROL));
            image = icon == 0 ? null : Ui.icon(ctx, icon, 0, 18);
            if (image != null) addView(image);
            label = text == null ? null : Ui.text(ctx, text, 13, kind == PRIMARY ? BOLD : SEMI, 0);
            if (label != null) {
                label.setTextAlignment(TEXT_ALIGNMENT_CENTER);
                addView(label, size(WRAP, WRAP));
                setPadding(dp(ctx, 12), dp(ctx, 4), dp(ctx, 12), dp(ctx, 4));
                setContentDescription(text);
            }
            setLayoutParams(text == null ? size(dp(ctx, Tokens.CONTROL), dp(ctx, Tokens.CONTROL)) : size(FILL, WRAP));
            paint();
        }

        private void paint() {
            Tokens t = Tokens.of(getContext());
            boolean on = active && kind != PRIMARY && kind != PLAY;
            int fill = on || kind == TONAL ? t.accentSoft : kind == PRIMARY ? Tokens.ACCENT : kind == PLAY ? t.inverse
                    : kind == RECORDING ? 0xFFB91C1C : kind == CHIP || kind == DANGER_CHIP ? t.chip : 0;
            int color = on || kind == TONAL ? t.accentText : kind == PRIMARY ? Tokens.ON_ACCENT : kind == PLAY ? t.onInverse
                    : kind == RECORDING ? 0xFFFFFFFF : kind == DANGER || kind == DANGER_CHIP ? t.danger : t.text;
            setBackground(press(getContext(), box(getContext(), fill, radius, on ? 1 : 0, t.accentLine), radius));
            if (image != null) image.setColorFilter(color);
            if (label != null) label.setTextColor(color);
        }

        Btn tap(Runnable r) {
            setOnClickListener(v -> r.run());
            return this;
        }

        /** What a screen reader says, and what shows on a long press of an icon. */
        Btn named(CharSequence name) {
            setContentDescription(name);
            if (label == null) setTooltipText(name);
            return this;
        }

        Btn large() {
            setMinimumHeight(dp(getContext(), 48));
            label.setTextSize(15);
            label.setTypeface(ThemeHelper.font(BOLD));
            return this;
        }

        /** The icon above the text. */
        Btn stacked() {
            setOrientation(VERTICAL);
            Ui.gap(this, 6);
            setMinimumHeight(dp(getContext(), 60));
            setPadding(dp(getContext(), 8), dp(getContext(), 4), dp(getContext(), 8), dp(getContext(), 4));
            label.setTextSize(12);
            lines(label, 1.25f);
            return this;
        }

        /** Half or less of a row. */
        Btn narrow() {
            setPadding(dp(getContext(), 8), dp(getContext(), 4), dp(getContext(), 8), dp(getContext(), 4));
            return this;
        }

        Btn pill() {
            radius = 99;
            label.setTextSize(12);
            setLayoutParams(size(WRAP, WRAP));
            paint();
            return this;
        }

        Btn wrap() {
            setLayoutParams(size(WRAP, WRAP));
            return this;
        }

        Btn setActive(boolean on) {
            active = on;
            setSelected(on);
            paint();
            return this;
        }

        void setKind(int kind) {
            this.kind = kind;
            paint();
        }

        void setIcon(int res) {
            image.setImageDrawable(getContext().getDrawable(res).mutate());
        }

        void setText(CharSequence s) {
            label.setText(s);
            setContentDescription(s);
        }

        @Override
        public void setEnabled(boolean enabled) {
            super.setEnabled(enabled);
            setAlpha(enabled ? 1f : 0.45f);
        }

        @Override
        public CharSequence getAccessibilityClassName() {
            return "android.widget.Button";
        }
    }

    static Btn btn(Context ctx, int icon, CharSequence text, Runnable tap) {
        return new Btn(ctx, CHIP, icon, text).tap(tap);
    }

    static Btn iconBtn(Context ctx, int icon, CharSequence name, Runnable tap) {
        return new Btn(ctx, GHOST, icon, null).named(name).tap(tap);
    }

    /** A row of choices of which one is on. */
    static final class Seg extends LinearLayout {
        private int selected;

        Seg(Context ctx, float sp, String[] names, int[] icons, int selected, IntConsumer onPick) {
            super(ctx);
            this.selected = selected;
            Ui.gap(this, 2);
            int pad = dp(ctx, 3);
            setPadding(pad, pad, pad, pad);
            setBackground(box(ctx, Tokens.of(ctx).chip, Tokens.R_MD));
            setLayoutParams(size(FILL, WRAP));
            for (int i = 0; i < names.length; i++) {
                final int at = i;
                LinearLayout b = Ui.row(ctx, 6);
                b.setGravity(Gravity.CENTER);
                b.setMinimumHeight(dp(ctx, 40));
                b.setPadding(dp(ctx, 4), dp(ctx, 4), dp(ctx, 4), dp(ctx, 4));
                if (icons != null) b.addView(Ui.icon(ctx, icons[i], 0, 14));
                TextView name = Ui.text(ctx, names[i], sp, SEMI, 0);
                name.setTextAlignment(TEXT_ALIGNMENT_CENTER);
                b.addView(name, size(WRAP, WRAP));
                b.setContentDescription(names[i]);
                b.setOnClickListener(v -> {
                    if (this.selected == at) return;
                    select(at);
                    onPick.accept(at);
                });
                addView(b, new LayoutParams(0, FILL, 1f));
            }
            select(selected);
        }

        void select(int at) {
            selected = at;
            Tokens t = Tokens.of(getContext());
            for (int i = 0; i < getChildCount(); i++) {
                LinearLayout b = (LinearLayout) getChildAt(i);
                boolean on = i == at;
                b.setSelected(on);
                b.setBackground(press(getContext(), box(getContext(), on ? t.thumb : 0, Tokens.R_SM), Tokens.R_SM));
                b.setElevation(on ? dp(getContext(), 1) : 0);
                for (int k = 0; k < b.getChildCount(); k++) {
                    int color = on ? t.text : t.text2;
                    if (b.getChildAt(k) instanceof TextView) ((TextView) b.getChildAt(k)).setTextColor(color);
                    else ((ImageView) b.getChildAt(k)).setColorFilter(color);
                }
            }
        }
    }

    static Seg seg(Context ctx, String[] names, int selected, IntConsumer onPick) {
        return new Seg(ctx, 12, names, null, selected, onPick);
    }

    /** On or off, for the whole width. */
    static final class SwitchRow extends LinearLayout {
        private final ImageView image;
        private final Knob knob;
        private boolean on;

        SwitchRow(Context ctx, int icon, CharSequence name, boolean on, java.util.function.Consumer<Boolean> onChange) {
            super(ctx);
            setGravity(Gravity.CENTER_VERTICAL);
            Ui.gap(this, 10);
            setMinimumHeight(dp(ctx, 44));
            setPadding(dp(ctx, 10), dp(ctx, 6), dp(ctx, 10), dp(ctx, 6));
            setBackground(press(ctx, box(ctx, Tokens.of(ctx).chip, Tokens.R_MD), Tokens.R_MD));
            setLayoutParams(size(FILL, WRAP));
            image = Ui.icon(ctx, icon, 0, 18);
            addView(image);
            addView(Ui.text(ctx, name, 13, SEMI, Tokens.of(ctx).text), rest());
            knob = new Knob(ctx);
            addView(knob, size(dp(ctx, 34), dp(ctx, 20)));
            setContentDescription(name);
            set(on);
            setOnClickListener(v -> {
                set(!this.on);
                onChange.accept(this.on);
            });
        }

        void set(boolean on) {
            this.on = on;
            image.setColorFilter(on ? Tokens.of(getContext()).accentText : Tokens.of(getContext()).text2);
            knob.set(on);
        }

        @Override
        public CharSequence getAccessibilityClassName() {
            return "android.widget.Switch";
        }

        @Override
        public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
            super.onInitializeAccessibilityNodeInfo(info);
            info.setCheckable(true);
            info.setChecked(on);
        }
    }

    private static final class Knob extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private boolean on;
        private float at;

        Knob(Context ctx) {
            super(ctx);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        void set(boolean to) {
            on = to;
            if (!isLaidOut()) at = to ? 1 : 0;
            invalidate();
        }

        @Override
        protected void onDraw(Canvas c) {
            Tokens t = Tokens.of(getContext());
            float w = getWidth(), h = getHeight(), one = dp(getContext(), 1), to = on ? 1 : 0;
            if (at != to) {
                float step = 16f / 200 * Math.signum(to - at);
                at = step > 0 ? Math.min(to, at + step) : Math.max(to, at + step);
                postInvalidateOnAnimation();
            }
            p.setStyle(Paint.Style.FILL);
            p.setColor(on ? Tokens.ACCENT : t.thumb);
            c.drawRoundRect(0, 0, w, h, h / 2, h / 2, p);
            if (!on) {
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(one);
                p.setColor(t.lineStrong);
                c.drawRoundRect(one / 2, one / 2, w - one / 2, h - one / 2, h / 2, h / 2, p);
                p.setStyle(Paint.Style.FILL);
            }
            p.setColor(0xFFFFFFFF);
            float from = h / 2, x = from + (w - h) * at;
            c.drawCircle(LocaleHelper.isRtl(getContext()) ? w - x : x, h / 2, dp(getContext(), 8), p);
        }
    }

    // ---------- Sliders ----------

    interface Format {
        String of(float v);
    }

    interface Change {
        void to(float v);
    }

    /** A name, a value that sets the slider back when it is tapped, and the slider. */
    static final class Slider extends LinearLayout {
        final Track track;
        private final LinearLayout value;
        private final TextView number;
        private final ImageView back;
        private final float min, step;
        private float rest, max;
        private final Format format;

        /**
         * @param rest    the value that changes nothing; NaN if there is none
         * @param onStart before the first change of a drag: the place for an undo step
         */
        Slider(Context ctx, CharSequence name, float min, float max, float step, float rest, float now, Format format,
               Runnable onStart, Change change) {
            super(ctx);
            this.min = min;
            this.max = max;
            this.step = step;
            this.rest = rest;
            this.format = format;
            setOrientation(VERTICAL);
            setClipChildren(false);
            setLayoutParams(size(FILL, WRAP));
            Tokens t = Tokens.of(ctx);
            LinearLayout head = Ui.row(ctx, 8);
            head.addView(Ui.text(ctx, name, 13, MEDIUM, t.text), Ui.rest());
            value = Ui.row(ctx, 6);
            value.setGravity(Gravity.CENTER);
            value.setMinimumWidth(dp(ctx, 40));
            value.setMinimumHeight(dp(ctx, 40));
            value.setPadding(dp(ctx, 12), 0, dp(ctx, 12), 0);
            value.setBackground(press(ctx, box(ctx, 0, Tokens.R_SM), Tokens.R_SM));
            back = Ui.icon(ctx, R.drawable.ic_rotate_ccw, t.accentText, 12);
            number = Ui.text(ctx, "", 12, MONO, t.text2);
            value.addView(back);
            value.addView(number, size(WRAP, WRAP));
            LayoutParams vp = size(WRAP, WRAP);
            vp.setMargins(0, -dp(ctx, 6), 0, -dp(ctx, 6));
            vp.setMarginEnd(-dp(ctx, 12));
            head.addView(value, vp);
            addView(head, size(FILL, WRAP));

            track = new Track(ctx);
            track.setMax(Math.round((max - min) / step));
            track.setKeyProgressIncrement(1);
            track.setContentDescription(name);
            // Orange starts at the resting value: in the middle for "less or more", else at the beginning.
            boolean middle = !Float.isNaN(rest) && (min < 0 || Math.abs(rest - (min + max) / 2) < step / 2);
            track.from = middle ? (rest - min) / (max - min) : 0;
            addView(track, size(FILL, dp(ctx, 32)));
            set(now);
            track.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
                private boolean dragging;

                @Override
                public void onProgressChanged(SeekBar s, int p, boolean byUser) {
                    if (!byUser) return;
                    if (!dragging) onStart.run();
                    show();
                    change.to(get());
                }

                @Override
                public void onStartTrackingTouch(SeekBar s) {
                    onStart.run();
                    dragging = true;
                }

                @Override
                public void onStopTrackingTouch(SeekBar s) {
                    dragging = false;
                }
            });
            value.setOnClickListener(v -> {
                onStart.run();
                set(this.rest);
                change.to(this.rest);
            });
            value.setContentDescription(ctx.getString(R.string.resetValue) + ": " + name);
        }

        float get() {
            return min + track.getProgress() * step;
        }

        void set(float v) {
            track.setProgress(Math.round((v - min) / step));
            show();
        }

        /** Shows another value, for example when another slider changed it, and maybe another largest one. */
        void show(float v, float most) {
            if (rest == max) rest = most;
            max = most;
            track.setMax(Math.round((max - min) / step));
            set(v);
        }

        private void show() {
            Tokens t = Tokens.of(getContext());
            boolean changed = !Float.isNaN(rest) && Math.abs(get() - rest) > step / 2;
            number.setText(format.of(get()));
            number.setTextColor(changed ? t.accentText : t.text2);
            back.setVisibility(changed ? VISIBLE : GONE);
            value.setClickable(changed);
            value.setFocusable(changed);
            value.setImportantForAccessibility(changed ? IMPORTANT_FOR_ACCESSIBILITY_YES : IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            if (android.os.Build.VERSION.SDK_INT >= 30) track.setStateDescription(format.of(get()));
        }
    }

    /** Android's slider, drawn like the web's. */
    static final class Track extends SeekBar {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float from;

        Track(Context ctx) {
            super(ctx);
            setPadding(dp(ctx, 12), 0, dp(ctx, 12), 0);
            setThumb(new ColorDrawable(0));
            setBackground(null);
            setSplitTrack(false);
        }

        @Override
        protected void onDraw(Canvas c) {
            Context ctx = getContext();
            float w = getWidth(), y = getHeight() / 2f, h = dp(ctx, 2), pad = dp(ctx, 12), room = w - 2 * pad;
            boolean rtl = getLayoutDirection() == LAYOUT_DIRECTION_RTL;
            float at = pad + room * (getMax() == 0 ? 0 : (float) getProgress() / getMax()), zero = from == 0 ? 0 : pad + room * from;
            if (rtl) {
                at = w - at;
                zero = w - zero;
            }
            p.setStyle(Paint.Style.FILL);
            p.setColor(ThemeHelper.isLight(ctx) ? 0xFFC9C9D2 : Tokens.of(ctx).thumb);
            c.drawRect(0, y - h, w, y + h, p);
            p.setColor(Tokens.ACCENT);
            c.drawRect(Math.min(at, zero), y - h, Math.max(at, zero), y + h, p);
            float r = dp(ctx, isFocused() && !isInTouchMode() ? 14 : 12), ring = dp(ctx, 3);
            c.drawCircle(at, y, r, p);
            p.setColor(0xFFFFFFFF);
            c.drawCircle(at, y, dp(ctx, 12) - ring, p);
        }
    }

    // ---------- Fields ----------

    static EditText input(Context ctx, CharSequence value, CharSequence hint) {
        Tokens t = Tokens.of(ctx);
        EditText e = new EditText(ctx);
        e.setTypeface(ThemeHelper.font(REGULAR));
        e.setTextSize(16);
        e.setIncludeFontPadding(false);
        e.setTextColor(t.text);
        e.setHintTextColor(t.text2);
        e.setHint(hint);
        e.setText(value);
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        e.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
        e.setMinimumHeight(dp(ctx, Tokens.CONTROL));
        StateListDrawable bg = new StateListDrawable();
        bg.addState(new int[]{android.R.attr.state_focused}, box(ctx, t.chip, Tokens.R_MD, 2, t.accentText));
        bg.addState(new int[0], box(ctx, t.chip, Tokens.R_MD, 1, t.lineStrong));
        e.setBackground(bg);
        e.setPadding(dp(ctx, 12), dp(ctx, 8), dp(ctx, 12), dp(ctx, 8));
        e.setLayoutParams(size(FILL, WRAP));
        return e;
    }

    static LinearLayout field(Context ctx, CharSequence name, EditText input) {
        LinearLayout l = col(ctx, 6);
        TextView label = label(ctx, name);
        input.setId(View.generateViewId());
        label.setLabelFor(input.getId());
        l.addView(label);
        l.addView(input);
        l.setLayoutParams(size(FILL, WRAP));
        return l;
    }

    /**
     * Colors to choose from.
     *
     * @param colors 0 stands for no color
     * @param any    also offer a color of one's own
     */
    static View swatches(Context ctx, int[] colors, int now, boolean any, IntConsumer onPick) {
        Grid g = Grid.wrap(ctx, 44, 0); // circles of 36, with the room between them to touch as well
        LinearLayout.LayoutParams at = size(FILL, WRAP);
        at.setMargins(-dp(ctx, 4), -dp(ctx, 4), -dp(ctx, 4), -dp(ctx, 4));
        g.setLayoutParams(at);
        boolean known = false;
        for (int color : colors) {
            boolean on = color == now;
            known |= on;
            Swatch s = new Swatch(ctx, color, false);
            s.setContentDescription(color == 0 ? ctx.getString(R.string.choice_none) : String.format("#%06X", color & 0xFFFFFF));
            s.setOnClickListener(v -> {
                for (int i = 0; i < g.getChildCount(); i++) g.getChildAt(i).setSelected(g.getChildAt(i) == v);
                onPick.accept(color);
            });
            s.setSelected(on);
            g.addView(s);
        }
        if (any) {
            Swatch s = new Swatch(ctx, now, true);
            s.setContentDescription(ctx.getString(R.string.customColor));
            s.setSelected(!known);
            s.setOnClickListener(v -> Sheet.color(ctx, now == 0 ? 0xFF6366F1 : now, color -> {
                for (int i = 0; i < g.getChildCount(); i++) g.getChildAt(i).setSelected(g.getChildAt(i) == v);
                onPick.accept(color);
            }));
            g.addView(s);
        }
        return g;
    }

    private static final class Swatch extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final int color;
        private final boolean any;

        Swatch(Context ctx, int color, boolean any) {
            super(ctx);
            this.color = color;
            this.any = any;
        }

        @Override
        protected void onMeasure(int w, int h) {
            setMeasuredDimension(dp(getContext(), 44), dp(getContext(), 44));
        }

        @Override
        public CharSequence getAccessibilityClassName() {
            return "android.widget.Button";
        }

        @Override
        protected void onDraw(Canvas c) {
            Tokens t = Tokens.of(getContext());
            float one = dp(getContext(), 1), r = getWidth() / 2f - 4 * one;
            c.translate(4 * one, 4 * one);
            p.setStyle(Paint.Style.FILL);
            p.setShader(!any ? null : new SweepGradient(r, r, new int[]{0xFFEF4444, 0xFFF59E0B, 0xFFEAB308, 0xFF22C55E,
                    0xFF06B6D4, 0xFF6366F1, 0xFFD946EF, 0xFFEF4444}, null));
            p.setColor(any ? 0xFFFFFFFF : color == 0 ? t.chip : color | 0xFF000000);
            c.drawCircle(r, r, r, p);
            p.setShader(null);
            p.setStyle(Paint.Style.STROKE);
            if (color == 0 && !any) {
                float d = r * 0.7f;
                p.setColor(t.danger);
                p.setStrokeWidth(2 * one);
                c.drawLine(r - d, r + d, r + d, r - d, p);
            }
            p.setColor(t.lineStrong);
            p.setStrokeWidth(one);
            c.drawCircle(r, r, r - one / 2, p);
            if (!isSelected() && !(isFocused() && !isInTouchMode())) return;
            p.setStrokeWidth(2 * one);
            p.setColor(Tokens.ACCENT);
            c.drawCircle(r, r, r + 3 * one, p);
        }
    }

    // ---------- Pictures ----------

    /** A picture with round corners; the chosen one has an orange outline around it. */
    static final class Picture extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        private final RectF r = new RectF();
        private final float ratio, radius;
        private Drawable art;
        private Bitmap bitmap;

        /** @param ratio width divided by height */
        Picture(Context ctx, float ratio, float radius) {
            super(ctx);
            this.ratio = ratio;
            this.radius = dp(ctx, radius);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        void setBitmap(Bitmap b) {
            bitmap = b;
            invalidate();
        }

        Picture setArt(Drawable d) {
            art = d;
            return this;
        }

        @Override
        protected void onMeasure(int widthSpec, int heightSpec) {
            int w = MeasureSpec.getSize(widthSpec);
            setMeasuredDimension(w, Math.round(w / ratio));
        }

        @Override
        protected void onDraw(Canvas c) {
            Tokens t = Tokens.of(getContext());
            float w = getWidth(), h = getHeight(), one = dp(getContext(), 1);
            if (bitmap == null && art != null && w > 0 && h > 0) {
                bitmap = Bitmap.createBitmap((int) w, (int) h, Bitmap.Config.ARGB_8888);
                art.setBounds(0, 0, (int) w, (int) h);
                art.draw(new Canvas(bitmap));
            }
            p.setStyle(Paint.Style.FILL);
            p.setColor(t.chip);
            r.set(0, 0, w, h);
            c.drawRoundRect(r, radius, radius, p);
            if (bitmap != null && !bitmap.isRecycled()) {
                float k = Math.max(w / bitmap.getWidth(), h / bitmap.getHeight());
                Matrix m = new Matrix();
                m.setScale(k, k);
                m.postTranslate((w - bitmap.getWidth() * k) / 2, (h - bitmap.getHeight() * k) / 2);
                BitmapShader s = new BitmapShader(bitmap, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
                s.setLocalMatrix(m);
                p.setShader(s);
                p.setColor(0xFFFFFFFF);
                c.drawRoundRect(r, radius, radius, p);
                p.setShader(null);
            }
            if (radius == 0) return;
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(one);
            p.setColor(t.line);
            r.inset(one / 2, one / 2);
            c.drawRoundRect(r, radius, radius, p);
            if (!isSelected()) return;
            p.setStrokeWidth(2 * one);
            p.setColor(Tokens.ACCENT);
            r.set(-3 * one, -3 * one, w + 3 * one, h + 3 * one);
            c.drawRoundRect(r, radius + 3 * one, radius + 3 * one, p);
        }
    }

    /** A picture with its name under it: looks, scenes and transitions. */
    static final class Tile extends LinearLayout {
        final Picture picture;
        private final TextView name;

        Tile(Context ctx, CharSequence text, float ratio, Runnable tap) {
            super(ctx);
            setOrientation(VERTICAL);
            Ui.gap(this, 6);
            picture = new Picture(ctx, ratio, Tokens.R_MD);
            addView(picture, size(FILL, WRAP));
            name = Ui.lines(Ui.text(ctx, text, 12, MEDIUM, 0), 1.25f);
            name.setTextAlignment(TEXT_ALIGNMENT_CENTER);
            addView(name, size(FILL, WRAP));
            setContentDescription(text);
            setSelected(false);
            setOnClickListener(v -> tap.run());
        }

        @Override
        public void setSelected(boolean on) {
            super.setSelected(on);
            if (name == null) return;
            name.setTextColor(on ? Tokens.of(getContext()).accentText : Tokens.of(getContext()).text2);
            name.setTypeface(ThemeHelper.font(on ? BOLD : MEDIUM));
        }

        @Override
        public CharSequence getAccessibilityClassName() {
            return "android.widget.Button";
        }
    }

    /** The frame of a video format, drawn in its own proportions. */
    static View ratioShape(Context ctx, int w, int h, float height, float radius, int color) {
        View v = new View(ctx);
        v.setBackground(box(ctx, 0, radius, 2, color));
        v.setLayoutParams(size(dp(ctx, height * w / h), dp(ctx, height)));
        return v;
    }

    // ---------- Rows ----------

    /** @param lead what stands before the text; {@code sub} and {@code endIcon} can be missing: null and 0 */
    static LinearLayout listRow(Context ctx, View lead, CharSequence name, CharSequence sub, int endIcon, Runnable tap) {
        Tokens t = Tokens.of(ctx);
        LinearLayout l = row(ctx, 12);
        l.setMinimumHeight(dp(ctx, 52));
        ThemeHelper.setPaddingStartEnd(l, dp(ctx, 6), dp(ctx, 6), dp(ctx, 12), dp(ctx, 6));
        l.setLayoutParams(size(FILL, WRAP));
        l.addView(lead);
        LinearLayout texts = col(ctx, 0);
        texts.addView(lines(text(ctx, name, 13, SEMI, t.text), 1.3f), size(FILL, WRAP));
        if (sub != null) texts.addView(lines(hint(ctx, sub), 1.3f), size(FILL, WRAP));
        l.addView(texts, rest());
        if (endIcon != 0) l.addView(icon(ctx, endIcon, t.text2, 18));
        if (tap != null) {
            l.setOnClickListener(v -> tap.run());
            l.setBackground(press(ctx, box(ctx, t.chip, Tokens.R_MD), Tokens.R_MD));
            l.setContentDescription(sub == null ? name : name + ", " + sub);
        } else {
            l.setBackground(box(ctx, t.chip, Tokens.R_MD));
        }
        return l;
    }

    /** The orange square with an icon that begins a list row. */
    static View listIcon(Context ctx, int icon) {
        FrameLayout f = new FrameLayout(ctx);
        f.setBackground(box(ctx, Tokens.of(ctx).accentSoft, Tokens.R_SM));
        f.addView(icon(ctx, icon, Tokens.of(ctx).accentText, 18), new FrameLayout.LayoutParams(dp(ctx, 18), dp(ctx, 18), Gravity.CENTER));
        f.setLayoutParams(size(dp(ctx, 40), dp(ctx, 40)));
        return f;
    }

    /** "Aa" in the style of a ready-made text. */
    static View textSample(Context ctx, com.novacut.mobile.models.TextLayer t) {
        TextView v = text(ctx, "Aa", 16, BOLD, t.color);
        v.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        v.setGravity(Gravity.CENTER);
        v.setBackground(box(ctx, t.bgColor >>> 24 == 0 ? 0xFF3F3F46 : t.bgColor, Tokens.R_SM));
        if ("glow".equals(t.fx)) v.setShadowLayer(dp(ctx, 8), 0, 0, t.color);
        else if (t.stroke > 0) v.setShadowLayer(dp(ctx, 2), 0, 0, 0xFF000000);
        v.setLayoutParams(size(dp(ctx, 56), dp(ctx, 40)));
        return v;
    }

    /** One of several choices in a dialog. */
    static LinearLayout pickRow(Context ctx, View lead, CharSequence name, boolean mono, CharSequence sub, boolean on, Runnable tap) {
        Tokens t = Tokens.of(ctx);
        LinearLayout l = row(ctx, 12);
        l.setMinimumHeight(dp(ctx, 44));
        l.setPadding(dp(ctx, 14), dp(ctx, 6), dp(ctx, 14), dp(ctx, 6));
        l.setBackground(press(ctx, box(ctx, on ? t.accentSoft : t.chip, Tokens.R_MD, on ? 1 : 0, t.accentLine), Tokens.R_MD));
        l.setLayoutParams(size(FILL, WRAP));
        if (lead != null) l.addView(lead);
        l.addView(text(ctx, name, 14, mono ? MONO : SEMI, on ? t.accentText : t.text), sub == null ? rest() : size(WRAP, WRAP));
        if (sub != null) l.addView(text(ctx, sub, 12, MEDIUM, t.text2), rest());
        if (on) l.addView(icon(ctx, R.drawable.ic_check, t.accentText, 18));
        l.setContentDescription(sub == null ? name : name + ", " + sub);
        l.setSelected(on);
        l.setOnClickListener(v -> tap.run());
        return l;
    }

    /** Names and values, one under the other. */
    static LinearLayout facts(Context ctx, String[]... rows) {
        Tokens t = Tokens.of(ctx);
        LinearLayout l = col(ctx, 0);
        l.setBackground(box(ctx, t.chip, Tokens.R_MD));
        for (String[] r : rows) {
            if (l.getChildCount() > 0) l.addView(line(ctx));
            LinearLayout f = row(ctx, 16);
            f.setMinimumHeight(dp(ctx, 36));
            f.setPadding(dp(ctx, 12), dp(ctx, 6), dp(ctx, 12), dp(ctx, 6));
            f.addView(text(ctx, r[0], 13, REGULAR, t.text), rest());
            f.addView(text(ctx, r[1], 13, SEMI, t.text), size(WRAP, WRAP));
            l.addView(f, size(FILL, WRAP));
        }
        l.setLayoutParams(size(FILL, WRAP));
        return l;
    }

    // ---------- Messages ----------

    private static Toast last;

    /** A short message above the dock. */
    static void toast(Context ctx, CharSequence s) {
        Tokens t = Tokens.of(ctx);
        TextView v = text(ctx, s, 13, SEMI, t.onInverse);
        v.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        v.setMaxWidth(ctx.getResources().getDisplayMetrics().widthPixels - dp(ctx, 32));
        v.setBackground(box(ctx, t.inverse, Tokens.R_MD));
        v.setPadding(dp(ctx, 16), dp(ctx, 10), dp(ctx, 16), dp(ctx, 10));
        if (last != null) last.cancel();
        last = new Toast(ctx);
        last.setView(v);
        last.setGravity(Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL, 0, dp(ctx, 76));
        last.setDuration(s.length() > 60 ? Toast.LENGTH_LONG : Toast.LENGTH_SHORT);
        last.show();
    }
}
