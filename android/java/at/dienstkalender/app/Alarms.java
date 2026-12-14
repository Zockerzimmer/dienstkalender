package at.dienstkalender.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONObject;

/** Plant die von der Oberfläche berechneten Zeitpunkte als echte Android-Wecker. */
final class Alarms {
    static final String ALARM_CHANNEL = "wecker";
    static final String NOTE_CHANNEL = "erinnerung";

    // Gerätegeschützter Speicher: auch nach Neustart vor dem Entsperren lesbar.
    private static SharedPreferences prefs(Context c) {
        return c.createDeviceProtectedStorageContext().getSharedPreferences("alarms", Context.MODE_PRIVATE);
    }

    static synchronized void replace(Context c, String json) {
        try {
            cancel(c, new JSONArray(prefs(c).getString("list", "[]")));
            prefs(c).edit().putString("list", new JSONArray(json).toString()).commit();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        reschedule(c);
    }

    static synchronized void reschedule(Context c) {
        try {
            JSONArray list = new JSONArray(prefs(c).getString("list", "[]"));
            long now = System.currentTimeMillis();
            for (int i = 0; i < list.length(); i++) {
                JSONObject a = list.getJSONObject(i);
                if (a.getLong("at") > now) schedule(c, a);
            }
        } catch (Exception e) {
            android.util.Log.e("Dienstkalender", "Wecker planen", e);
        }
    }

    static void schedule(Context c, JSONObject a) throws Exception {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        PendingIntent fire = pending(c, a);
        long at = a.getLong("at");
        boolean exact = android.os.Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
        if (!exact) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire);
        } else if ("alarm".equals(a.optString("kind"))) {
            PendingIntent show = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), fire);
        } else {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire);
        }
    }

    private static PendingIntent pending(Context c, JSONObject a) throws Exception {
        Intent i = new Intent(c, AlarmReceiver.class)
                .setData(Uri.parse("dk://alarm/" + Uri.encode(a.getString("key"))))
                .putExtra("key", a.getString("key"))
                .putExtra("kind", a.optString("kind"))
                .putExtra("title", a.optString("title"))
                .putExtra("note", a.optString("note"));
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void cancel(Context c, JSONArray list) throws Exception {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        for (int i = 0; i < list.length(); i++) am.cancel(pending(c, list.getJSONObject(i)));
    }

    static void channels(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel alarm = new NotificationChannel(ALARM_CHANNEL, "Wecker", NotificationManager.IMPORTANCE_HIGH);
        alarm.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
        alarm.enableVibration(true);
        alarm.setVibrationPattern(new long[]{0, 800, 600});
        alarm.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(alarm);
        nm.createNotificationChannel(new NotificationChannel(NOTE_CHANNEL, "Erinnerungen", NotificationManager.IMPORTANCE_DEFAULT));
    }
}
