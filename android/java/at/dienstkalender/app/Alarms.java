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
import android.os.VibrationEffect;
import android.os.Vibrator;
import org.json.JSONArray;
import org.json.JSONObject;

/** Plant die von der Oberfläche berechneten Zeitpunkte als echte Android-Wecker. */
final class Alarms {
    static final String ALARM_CHANNEL = "wecker";
    static final String NOTE_CHANNEL = "erinnerung";
    static final String VIBRATION_CHANNEL = "wecker_vibration";
    static final String SOFT_CHANNEL = "wecker_sanft"; // ohne Ton: den spielt SoftAlarm
    static final String PLAN_CHANNEL = "planaenderung";
    static final int SNOOZE_MINUTES = 10;
    private static final long[] PATTERN = {0, 800, 600};
    private static Vibrator vibrator; // dieselbe Instanz muss starten und stoppen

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
        boolean exact = exact(c);
        if (!exact) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire);
        } else if ("alarm".equals(a.optString("kind"))) {
            PendingIntent show = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), fire);
        } else {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire);
        }
    }

    /** Der volle Wecker nach dem sanften Beginn. Eigene Adresse, damit er den ursprünglichen nicht ersetzt. */
    static void scheduleLoud(Context c, Intent in, long at) throws Exception {
        JSONObject a = new JSONObject().put("at", at).put("loud", true).put("kind", "alarm").put("snooze", in.getIntExtra("snooze", SNOOZE_MINUTES)).put("again", in.getBooleanExtra("soft", false) || in.getBooleanExtra("again", false));
        for (String k : new String[]{"key", "title", "note", "code", "color", "ink", "time"}) a.put(k, in.getStringExtra(k));
        schedule(c, a);
    }

    static void cancelLoud(Context c, String key) {
        try {
            c.getSystemService(AlarmManager.class).cancel(pending(c, new JSONObject().put("key", key).put("loud", true)));
        } catch (Exception e) {
            android.util.Log.e("Dienstkalender", "Wecker abbrechen", e);
        }
    }

    static boolean exact(Context c) {
        return android.os.Build.VERSION.SDK_INT < 31 || c.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    private static PendingIntent pending(Context c, JSONObject a) throws Exception {
        Intent i = new Intent(c, AlarmReceiver.class)
                .setData(Uri.parse((a.optBoolean("loud") ? "dk://laut/" : "dk://alarm/") + Uri.encode(a.getString("key"))))
                .putExtra("key", a.getString("key"))
                .putExtra("kind", a.optString("kind"))
                .putExtra("title", a.optString("title"))
                .putExtra("note", a.optString("note"))
                .putExtra("code", a.optString("code"))
                .putExtra("color", a.optString("color"))
                .putExtra("ink", a.optString("ink"))
                .putExtra("time", a.optString("time"))
                .putExtra("vib", a.optBoolean("vib"))
                .putExtra("soft", a.optBoolean("soft"))
                .putExtra("loud", a.optBoolean("loud"))
                .putExtra("again", a.optBoolean("again"))
                .putExtra("snooze", a.optInt("snooze", SNOOZE_MINUTES));
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void cancel(Context c, JSONArray list) throws Exception {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        for (int i = 0; i < list.length(); i++) am.cancel(pending(c, list.getJSONObject(i)));
    }

    static void channels(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        // Der Kanal mit dem Standardton bleibt immer da: Ersatz, falls der gewählte Ton nicht lesbar ist
        nm.createNotificationChannel(channel(ALARM_CHANNEL, "Wecker", RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)));
        String tone = tone(c);
        if (!tone.isEmpty()) {
            try {
                nm.createNotificationChannel(channel(alarmChannel(c), "Wecker (eigener Ton)", Uri.parse(tone)));
            } catch (RuntimeException e) {
                android.util.Log.w("Dienstkalender", "Weckton", e);
            }
        }
        nm.createNotificationChannel(channel(VIBRATION_CHANNEL, "Wecker nur mit Vibration", null));
        NotificationChannel soft = new NotificationChannel(SOFT_CHANNEL, "Wecker, die leise beginnen", NotificationManager.IMPORTANCE_HIGH);
        soft.setSound(null, null);
        soft.enableVibration(false);
        soft.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(soft);
        nm.createNotificationChannel(new NotificationChannel(PLAN_CHANNEL, "Änderungen in Plänen von anderen", NotificationManager.IMPORTANCE_LOW));
        nm.createNotificationChannel(new NotificationChannel(NOTE_CHANNEL, "Erinnerungen", NotificationManager.IMPORTANCE_DEFAULT));
    }

    private static NotificationChannel channel(String id, String name, Uri sound) {
        NotificationChannel ch = new NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH);
        ch.setSound(sound, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
        ch.enableVibration(true);
        ch.setVibrationPattern(PATTERN);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        return ch;
    }

    /** Gewählter Weckton; leer = Standardton des Handys. */
    static String tone(Context c) {
        return prefs(c).getString("tone", "");
    }

    // Android lässt den Ton eines Kanals nicht nachträglich ändern, darum hat jeder Ton seinen eigenen.
    static String alarmChannel(Context c) {
        String tone = tone(c);
        return tone.isEmpty() ? ALARM_CHANNEL : ALARM_CHANNEL + "_" + Integer.toHexString(tone.hashCode());
    }

    /** Kanal für das Klingeln jetzt. Ist der gewählte Ton gelöscht oder vor dem Entsperren nicht lesbar, klingelt der Standardton. */
    static String ringChannel(Context c) {
        String tone = tone(c), id = alarmChannel(c);
        if (tone.isEmpty()) return id;
        boolean exists = c.getSystemService(NotificationManager.class).getNotificationChannel(id) != null;
        return exists && readable(c, Uri.parse(tone)) ? id : ALARM_CHANNEL;
    }

    private static boolean readable(Context c, Uri uri) {
        try (android.content.res.AssetFileDescriptor f = c.getContentResolver().openAssetFileDescriptor(uri, "r")) {
            return f != null;
        } catch (Exception e) {
            return false;
        }
    }

    /** false, wenn sich der Ton nicht abspielen lässt; dann bleibt der bisherige. */
    static boolean setTone(Context c, Uri uri) {
        String before = alarmChannel(c);
        String tone = uri == null || RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM).equals(uri) ? "" : uri.toString();
        if (!tone.isEmpty() && !readable(c, uri)) return false;
        String old = tone(c);
        prefs(c).edit().putString("tone", tone).commit();
        channels(c);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(alarmChannel(c)) == null) {
            prefs(c).edit().putString("tone", old).commit();
            return false;
        }
        if (!before.equals(ALARM_CHANNEL) && !before.equals(alarmChannel(c))) nm.deleteNotificationChannel(before);
        return true;
    }

    /** Vibriert, bis stopVibration aufgerufen wird. Auch bei stumm geschaltetem Handy, wo Android die Vibration des Kanals auslässt. */
    static synchronized void vibrate(Context c) {
        if (vibrator == null) vibrator = c.getApplicationContext().getSystemService(Vibrator.class);
        vibrator.vibrate(VibrationEffect.createWaveform(PATTERN, 0), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
    }

    static synchronized void stopVibration() {
        if (vibrator != null) vibrator.cancel();
    }
}
