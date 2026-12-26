package at.dienstkalender.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextClock;
import android.widget.TextView;

/** Vollbild beim Klingeln, mit der Notiz zum Wecker. */
public class AlarmActivity extends Activity {
    private static AlarmActivity open;
    private static final int INDIGO = 0xFF34318C;
    private String key;

    /** Aus oder Schlummern in der Mitteilung schließt auch das Vollbild. */
    static void close(String key) {
        if (open != null && key.equals(open.key)) open.finishAndRemoveTask();
    }

    @Override
    protected void onDestroy() {
        if (open == this) open = null;
        super.onDestroy();
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        show(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        show(intent);
    }

    private void show(Intent in) {
        open = this;
        key = in.getStringExtra("key");
        int dp = Math.max(1, Math.round(getResources().getDisplayMetrics().density));
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(24 * dp, 40 * dp, 24 * dp, 40 * dp);

        TextClock clock = new TextClock(this);
        clock.setFormat12Hour("HH:mm");
        clock.setFormat24Hour("HH:mm");
        box.addView(style(clock, 72, dp));

        // Dienst in seiner Farbe; Testwecker und Erinnerungen haben keinen
        String code = text(in, "code"), title = text(in, "title"), note = text(in, "note"), time = text(in, "time");
        if (!code.isEmpty()) {
            TextView chip = style(new TextView(this), 30, dp);
            chip.setText(code);
            chip.setTypeface(Typeface.DEFAULT_BOLD);
            chip.setTextColor(Widget.color(text(in, "ink"), Color.BLACK));
            chip.setBackground(round(Widget.color(text(in, "color"), Color.LTGRAY), 0, 12 * dp));
            chip.setPadding(22 * dp, 6 * dp, 22 * dp, 6 * dp);
            LinearLayout.LayoutParams wrap = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            wrap.topMargin = 8 * dp;
            box.addView(chip, wrap);
            if (!time.isEmpty()) line(box, time, 20, dp);
            if (title.startsWith(code + " · ")) title = title.substring(code.length() + 3);
        }
        line(box, title, 22, dp);
        if (!note.isEmpty()) line(box, note, 26, dp);

        box.addView(new View(this), new LinearLayout.LayoutParams(1, 28 * dp));
        box.addView(button("Aus", "stop", in, Color.WHITE, INDIGO, 96, dp));
        box.addView(button("Schlummern · " + in.getIntExtra("snooze", Alarms.SNOOZE_MINUTES) + " Min.", "snooze", in, INDIGO, Color.WHITE, 76, dp));

        ScrollView scroll = new ScrollView(this); // bei großer Schrift oder quer bleibt alles erreichbar
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(INDIGO);
        scroll.setFitsSystemWindows(true);
        scroll.addView(box);
        setContentView(scroll);
    }

    private static String text(Intent in, String name) {
        String s = in.getStringExtra(name);
        return s == null ? "" : s;
    }

    private <T extends TextView> T style(T t, int size, int dp) {
        t.setTextSize(size);
        t.setTextColor(Color.WHITE);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, 6 * dp, 0, 6 * dp);
        return t;
    }

    private void line(LinearLayout box, String s, int size, int dp) {
        TextView t = style(new TextView(this), size, dp);
        t.setText(s);
        box.addView(t);
    }

    private static GradientDrawable round(int fill, int stroke, int radius) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(radius);
        if (stroke > 0) g.setStroke(stroke, Color.WHITE);
        return g;
    }

    private Button button(String label, String action, Intent in, int fill, int ink, int height, int dp) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(24);
        b.setTextColor(ink);
        b.setMinHeight(height * dp);
        b.setStateListAnimator(null);
        b.setBackground(round(fill, fill == INDIGO ? 2 * dp : 0, height * dp / 2));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        p.topMargin = 14 * dp;
        b.setLayoutParams(p);
        b.setOnClickListener(v -> {
            sendBroadcast(new Intent(this, AlarmReceiver.class).setAction(action).setData(in.getData()).putExtras(in));
            finishAndRemoveTask();
        });
        return b;
    }
}
