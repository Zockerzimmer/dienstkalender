package at.dienstkalender.app;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Lädt die neueste Version und öffnet die Installation. Android nimmt nur Dateien mit derselben Signatur an. */
final class Updater {
    // fest eingebaut: die Oberfläche kann keine andere Adresse vorgeben
    private static final String APK = "https://github.com/Zockerzimmer/dienstkalender/releases/latest/download/Dienstkalender.apk";
    private static final String ACTION = "at.dienstkalender.app.INSTALL";
    private static boolean running;
    private static BroadcastReceiver receiver;

    interface Listener { void on(String state, int value); }

    static synchronized void start(Activity a, Listener out) {
        if (running) return;
        if (!a.getPackageManager().canRequestPackageInstalls()) {
            out.on("erlaubnis", 0);
            a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName())));
            return;
        }
        running = true;
        new Thread(() -> {
            File apk = new File(a.getCacheDir(), "update.apk");
            try {
                download(apk, out);
                PackageInfo info = a.getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
                int own = a.getPackageManager().getPackageInfo(a.getPackageName(), 0).versionCode;
                if (info == null || !a.getPackageName().equals(info.packageName) || info.versionCode <= own) throw new IOException("keine neuere Version");
                install(a, apk, out);
            } catch (Exception e) {
                android.util.Log.w("Dienstkalender", "Update", e);
                out.on("fehler", 0);
            } finally {
                apk.delete();
                synchronized (Updater.class) { running = false; }
            }
        }).start();
    }

    private static void download(File to, Listener out) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(APK).openConnection();
        c.setConnectTimeout(15_000);
        c.setReadTimeout(30_000);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            long size = c.getContentLengthLong(), done = 0;
            int shown = -1;
            try (InputStream in = c.getInputStream(); OutputStream file = new FileOutputStream(to)) {
                byte[] buf = new byte[65536];
                for (int n; (n = in.read(buf)) > 0; ) {
                    file.write(buf, 0, n);
                    done += n;
                    int part = size > 0 ? (int) (done * 100 / size) : 0;
                    if (part / 5 != shown / 5 || shown < 0) out.on("laden", shown = part);
                }
            }
            if (size > 0 && done != size) throw new IOException("unvollständig");
        } finally {
            c.disconnect();
        }
    }

    private static void install(Activity a, File apk, Listener out) throws Exception {
        Context app = a.getApplicationContext();
        PackageInstaller installer = app.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(app.getPackageName());
        params.setSize(apk.length());
        int id = installer.createSession(params);
        try (PackageInstaller.Session s = installer.openSession(id)) {
            try (InputStream in = new FileInputStream(apk); OutputStream to = s.openWrite("app", 0, apk.length())) {
                byte[] buf = new byte[65536];
                for (int n; (n = in.read(buf)) > 0; ) to.write(buf, 0, n);
                s.fsync(to);
            }
            if (receiver != null) app.unregisterReceiver(receiver);
            receiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context c, Intent i) {
                    int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                        out.on("installieren", 0);
                        Intent confirm = i.getParcelableExtra(Intent.EXTRA_INTENT);
                        try {
                            a.startActivity(confirm);
                        } catch (Exception e) {
                            out.on("fehler", 0);
                        }
                    } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
                        out.on("", 0); // selbst abgebrochen
                    } else if (status != PackageInstaller.STATUS_SUCCESS) {
                        android.util.Log.w("Dienstkalender", "Installation: " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
                        out.on("fehler", 0);
                    }
                }
            };
            IntentFilter filter = new IntentFilter(ACTION);
            if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
            else app.registerReceiver(receiver, filter);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            s.commit(PendingIntent.getBroadcast(app, id, new Intent(ACTION).setPackage(app.getPackageName()), flags).getIntentSender());
        } catch (Exception e) {
            try { installer.abandonSession(id); } catch (Exception ignored) { }
            throw e;
        }
    }
}
