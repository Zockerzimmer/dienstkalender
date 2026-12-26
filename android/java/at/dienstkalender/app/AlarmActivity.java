package at.dienstkalender.app;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Vollbild beim Klingeln, mit der Notiz zum Wecker. */
public class AlarmActivity extends Activity {
    private static AlarmActivity open;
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
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad, pad, pad);
        box.addView(text(android.text.format.DateFormat.getTimeFormat(this).format(new java.util.Date()), 52));
        box.addView(text(in.getStringExtra("title"), 24));
        box.addView(text(in.getStringExtra("note"), 20));
        box.addView(button("Aus", "stop", in, pad));
        box.addView(button("Schlummern (" + in.getIntExtra("snooze", Alarms.SNOOZE_MINUTES) + " Min.)", "snooze", in, pad));
        setContentView(box);
    }

    private TextView text(String s, int size) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(size);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, 16, 0, 16);
        return t;
    }

    private Button button(String label, String action, Intent in, int pad) {
        Button b = new Button(this);
        b.setText(label);
        b.setTextSize(22);
        b.setMinHeight(pad * 3);
        b.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        b.setOnClickListener(v -> {
            sendBroadcast(new Intent(this, AlarmReceiver.class).setAction(action).setData(in.getData()).putExtras(in));
            finishAndRemoveTask();
        });
        return b;
    }
}
