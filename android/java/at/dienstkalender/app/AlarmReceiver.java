package at.dienstkalender.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import org.json.JSONObject;

public class AlarmReceiver extends BroadcastReceiver {
    static final int SNOOZE_MINUTES = 9;

    @Override
    public void onReceive(Context c, Intent in) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        String key = in.getStringExtra("key"), title = in.getStringExtra("title"), note = in.getStringExtra("note");
        int id = key.hashCode();

        if ("stop".equals(in.getAction())) {
            nm.cancel(id);
            return;
        }
        if ("snooze".equals(in.getAction())) {
            nm.cancel(id);
            try {
                Alarms.schedule(c, new JSONObject()
                        .put("key", key.startsWith("snooze|") ? key : "snooze|" + key)
                        .put("at", System.currentTimeMillis() + SNOOZE_MINUTES * 60_000L)
                        .put("kind", "alarm").put("title", title).put("note", note));
            } catch (Exception e) {
                android.util.Log.e("Dienstkalender", "Schlummern", e);
            }
            return;
        }

        Alarms.channels(c);
        boolean alarm = "alarm".equals(in.getStringExtra("kind"));
        Notification.Builder b = new Notification.Builder(c, alarm ? Alarms.ALARM_CHANNEL : Alarms.NOTE_CHANNEL)
                .setSmallIcon(R.drawable.notify)
                .setContentTitle(title)
                .setContentText(note)
                .setStyle(new Notification.BigTextStyle().bigText(note))
                .setAutoCancel(true);
        if (!alarm) {
            b.setContentIntent(PendingIntent.getActivity(c, id, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE));
            nm.notify(id, b.build());
            return;
        }
        Intent screen = new Intent(c, AlarmActivity.class).setData(in.getData()).putExtras(in)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent full = PendingIntent.getActivity(c, id, screen, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        b.setCategory(Notification.CATEGORY_ALARM)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setContentIntent(full)
                .setFullScreenIntent(full, true)
                .addAction(action(c, in, "stop", "Aus"))
                .addAction(action(c, in, "snooze", "Schlummern"));
        Notification n = b.build();
        n.flags |= Notification.FLAG_INSISTENT; // klingelt, bis man reagiert
        nm.notify(id, n);
    }

    private Notification.Action action(Context c, Intent in, String name, String label) {
        Intent i = new Intent(c, AlarmReceiver.class).setAction(name).setData(in.getData()).putExtras(in);
        PendingIntent p = PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder((Icon) null, label, p).build();
    }
}
