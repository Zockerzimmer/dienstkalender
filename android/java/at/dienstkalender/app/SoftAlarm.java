package at.dienstkalender.app;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

/**
 * Die erste Minute eines Weckers: Der Ton beginnt leise und wird lauter.
 * Danach übernimmt immer der normale, volle Wecker. Der ist schon gestellt, bevor dieser Dienst startet;
 * geht hier etwas schief, klingelt es also trotzdem, höchstens eine Minute später.
 */
public class SoftAlarm extends Service {
    static final int SECONDS = 60;
    private static final int RAMP = 45;
    private static PowerManager.WakeLock awake; // ohne Verweis gäbe Android sie zu früh frei
    static volatile String ringing = ""; // Schlüssel des Weckers, der gerade leise beginnt

    private final Handler handler = new Handler(Looper.getMainLooper());
    private MediaPlayer player;
    private long started;

    /** false: lieber gleich laut klingeln. */
    static boolean start(Context c, Intent in) {
        if (!ringing.isEmpty()) return false; // zwei Wecker zugleich: der zweite klingelt normal
        try {
            Alarms.scheduleLoud(c, in, System.currentTimeMillis() + SECONDS * 1000L);
            // hält das Handy wach, bis der Ton selbst dafür sorgt
            awake = c.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dienstkalender:wecker");
            awake.acquire((SECONDS + 5) * 1000L);
            ringing = in.getStringExtra("key");
            c.startForegroundService(new Intent(c, SoftAlarm.class).setData(in.getData()).putExtras(in));
            return true;
        } catch (Exception e) {
            android.util.Log.w("Dienstkalender", "Sanfter Wecker", e);
            ringing = "";
            Alarms.cancelLoud(c, in.getStringExtra("key"));
            return false;
        }
    }

    static void stop(Context c, String key) {
        if (!key.equals(ringing)) return;
        ringing = "";
        c.stopService(new Intent(c, SoftAlarm.class));
    }

    @Override
    public int onStartCommand(Intent in, int flags, int startId) {
        String key = in == null ? null : in.getStringExtra("key");
        if (key == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        int id = key.hashCode() ^ 0x5f;
        try {
            startForeground(id == 0 ? 1 : id, AlarmReceiver.ringing(this, in, Alarms.SOFT_CHANNEL));
        } catch (RuntimeException e) {
            android.util.Log.w("Dienstkalender", "Sanfter Wecker", e);
            loud(in);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!key.equals(ringing)) { // in der Zwischenzeit schon ausgeschaltet
            stopSelf();
            return START_NOT_STICKY;
        }
        String tone = Alarms.tone(this);
        Uri standard = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if ((tone.isEmpty() || !play(Uri.parse(tone))) && !play(standard)) loud(in);
        return START_NOT_STICKY;
    }

    private boolean play(Uri tone) {
        MediaPlayer p = new MediaPlayer();
        try {
            p.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            p.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
            p.setDataSource(this, tone);
            p.setLooping(true);
            p.setVolume(0.02f, 0.02f);
            p.prepare();
            p.start();
        } catch (Exception e) {
            android.util.Log.w("Dienstkalender", "Sanfter Weckton", e);
            p.release();
            return false;
        }
        player = p;
        started = System.currentTimeMillis();
        handler.post(this::louder);
        return true;
    }

    private void louder() {
        if (player == null) return;
        float part = Math.min(1f, (System.currentTimeMillis() - started) / (RAMP * 1000f));
        float volume = Math.max(0.02f, part * part); // das Ohr hört Lautstärke nicht linear
        player.setVolume(volume, volume);
        if (part < 1f) handler.postDelayed(this::louder, 400);
    }

    // Ton lässt sich nicht abspielen: nicht warten, sofort normal klingeln
    private void loud(Intent in) {
        try {
            Alarms.scheduleLoud(this, in, System.currentTimeMillis() + 500);
        } catch (Exception e) {
            android.util.Log.e("Dienstkalender", "Wecker", e);
        }
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (player != null) player.release();
        player = null;
        ringing = "";
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent in) {
        return null;
    }
}
