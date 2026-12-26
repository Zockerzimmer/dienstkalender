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

    @Override
    public void onReceive(Context c, Intent in) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        String key = in.getStringExtra("key"), title = in.getStringExtra("title"), note = in.getStringExtra("note");
        int id = key.hashCode(), snooze = in.getIntExtra("snooze", Alarms.SNOOZE_MINUTES);
        boolean vib = in.getBooleanExtra("vib", false);

        if (in.getAction() != null) {
            AlarmActivity.close(key);
            Alarms.cancelLoud(c, key);
            SoftAlarm.stop(c, key);
            if (vib) Alarms.stopVibration();
        }
        if ("stop".equals(in.getAction())) {
            nm.cancel(id);
            return;
        }
        if ("snooze".equals(in.getAction())) {
            nm.cancel(id);
            try {
                Alarms.schedule(c, new JSONObject()
                        .put("key", key.startsWith("snooze|") ? key : "snooze|" + key)
                        .put("at", System.currentTimeMillis() + snooze * 60_000L)
                        .put("kind", "alarm").put("title", title).put("note", note).put("vib", vib).put("snooze", snooze)
                        .put("soft", in.getBooleanExtra("soft", false) || in.getBooleanExtra("again", false))
                        .put("code", in.getStringExtra("code")).put("color", in.getStringExtra("color")).put("ink", in.getStringExtra("ink")).put("time", in.getStringExtra("time")));
            } catch (Exception e) {
                android.util.Log.e("Dienstkalender", "Schlummern", e);
            }
            return;
        }

        Alarms.channels(c);
        if (!"alarm".equals(in.getStringExtra("kind"))) {
            Notification.Builder b = builder(c, in, Alarms.NOTE_CHANNEL);
            b.setContentIntent(PendingIntent.getActivity(c, id, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE));
            nm.notify(id, b.build());
            return;
        }
        // Leise beginnen, nach einer Minute kommt derselbe Wecker noch einmal hier an, dann mit voller Lautstärke
        if (in.getBooleanExtra("soft", false) && !vib && Alarms.exact(c) && SoftAlarm.start(c, in)) return;
        if (in.getBooleanExtra("loud", false)) SoftAlarm.stop(c, key);
        Notification n = ringing(c, in, vib ? Alarms.VIBRATION_CHANNEL : Alarms.ringChannel(c));
        n.flags |= Notification.FLAG_INSISTENT; // klingelt, bis man reagiert
        nm.notify(id, n);
        if (vib) Alarms.vibrate(c);
    }

    private static Notification.Builder builder(Context c, Intent in, String channel) {
        String note = in.getStringExtra("note");
        return new Notification.Builder(c, channel)
                .setSmallIcon(R.drawable.notify)
                .setContentTitle(in.getStringExtra("title"))
                .setContentText(note)
                .setStyle(new Notification.BigTextStyle().bigText(note))
                .setAutoCancel(true);
    }

    /** Mitteilung zum klingelnden Wecker, mit Vollbild, Aus und Schlummern. */
    static Notification ringing(Context c, Intent in, String channel) {
        int id = in.getStringExtra("key").hashCode(), snooze = in.getIntExtra("snooze", Alarms.SNOOZE_MINUTES);
        Notification.Builder b = builder(c, in, channel);
        Intent screen = new Intent(c, AlarmActivity.class).setData(in.getData()).putExtras(in)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent full = PendingIntent.getActivity(c, id, screen, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        b.setCategory(Notification.CATEGORY_ALARM)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setContentIntent(full)
                .setFullScreenIntent(full, true)
                .setDeleteIntent(send(c, in, "stop"))
                .addAction(action(c, in, "stop", "Aus"))
                .addAction(action(c, in, "snooze", "Schlummern (" + snooze + " Min.)"));
        return b.build();
    }

    private static PendingIntent send(Context c, Intent in, String name) {
        Intent i = new Intent(c, AlarmReceiver.class).setAction(name).setData(in.getData()).putExtras(in);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static Notification.Action action(Context c, Intent in, String name, String label) {
        return new Notification.Action.Builder((Icon) null, label, send(c, in, name)).build();
    }
}
