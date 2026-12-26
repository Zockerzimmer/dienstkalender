package at.dienstkalender.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.AtomicFile;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final int PICK_BACKUP = 1, SAVE_FILE = 2, CHOOSE_FILE = 3, PICK_TONE = 4;

    private WebView web;
    private String backupQueries, pendingContent;
    private ValueCallback<Uri[]> fileCallback;
    private Uri photo;
    private String pendingLink = "";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Alarms.channels(this);
        web = new WebView(this);
        FrameLayout root = new FrameLayout(this);
        root.addView(web);
        // Platz für Status-, Navigationsleiste und Tastatur lassen
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            }
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                return HOST.equals(u.getHost()) ? asset(u.getPath()) : null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Nur die eigene Oberfläche darf die Brücke benutzen
                return !HOST.equals(request.getUrl().getHost());
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                photo = null;
                String[] accept = params.getAcceptTypes();
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                if (accept.length > 0 && accept[0].startsWith("image/")) {
                    pick.setType("image/*");
                    // Zusätzlich direkt fotografieren; das Bild landet in der Galerie
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Images.Media.DISPLAY_NAME, "Dienstplan_" + System.currentTimeMillis() + ".jpg");
                    values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                    if (Build.VERSION.SDK_INT >= 29) {
                        photo = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                    }
                }
                Intent chooser = Intent.createChooser(pick, "Foto");
                if (photo != null) {
                    Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photo)
                            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    camera.setClipData(ClipData.newRawUri("", photo));
                    chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
                }
                startActivityForResult(chooser, CHOOSE_FILE);
                return true;
            }
        });
        handleLink(getIntent());
        web.loadUrl("https://" + HOST + "/index.html");

        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    // Ein geöffneter Link zu einem geteilten Plan: merken, die Oberfläche holt ihn ab
    private void handleLink(Intent i) {
        if (i != null && Intent.ACTION_VIEW.equals(i.getAction()) && i.getData() != null) {
            boolean again = (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
            // Aus der Liste der letzten Apps kommt der alte Kurzbefehl noch einmal; er soll nur einmal wirken
            if (!again || !"go".equals(i.getData().getHost())) pendingLink = i.getDataString();
            setIntent(new Intent());
        }
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        handleLink(i);
        web.evaluateJavascript("window.onLink && window.onLink()", null);
    }

    private WebResourceResponse asset(String path) {
        String name = path.substring(1);
        String mime = name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css" : "text/html";
        try {
            return new WebResourceResponse(mime, "UTF-8", getAssets().open(name));
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", null, new ByteArrayInputStream(new byte[0]));
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.onAndroidBack ? window.onAndroidBack() : false", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == CHOOSE_FILE && fileCallback != null) {
            // Die Kamera liefert keine Adresse zurück, das Bild liegt in "photo"
            if (uri == null && result == RESULT_OK) uri = photo;
            if (photo != null && !photo.equals(uri)) getContentResolver().delete(photo, null, null);
            photo = null;
            fileCallback.onReceiveValue(uri == null ? null : new Uri[]{uri});
            fileCallback = null;
        } else if (request == PICK_TONE) {
            if (result != RESULT_OK || data == null) return;
            boolean ok = Alarms.setTone(this, data.getParcelableExtra(android.media.RingtoneManager.EXTRA_RINGTONE_PICKED_URI));
            web.evaluateJavascript("window.onTone && window.onTone(" + ok + ")", null);
        } else if (request == PICK_BACKUP) {
            if (uri == null) backup(null, "Keine Datei gewählt.");
            else {
                Uri chosen = uri;
                new Thread(() -> readBackup(chosen)).start();
            }
        } else if (request == SAVE_FILE && uri != null && pendingContent != null) {
            try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                out.write(pendingContent.getBytes(StandardCharsets.UTF_8));
            } catch (Exception e) {
                android.widget.Toast.makeText(this, "Speichern fehlgeschlagen", android.widget.Toast.LENGTH_LONG).show();
            }
            pendingContent = null;
        }
    }

    private void backup(String json, String error) {
        runOnUiThread(() -> web.evaluateJavascript("window.onBackup && window.onBackup("
                + (json == null ? "null" : JSONObject.quote(json)) + "," + (error == null ? "null" : JSONObject.quote(error)) + ")", null));
    }

    private void readBackup(Uri uri) {
        File copy = new File(getCacheDir(), "import.db");
        try {
            try (InputStream in = getContentResolver().openInputStream(uri); OutputStream out = new FileOutputStream(copy)) {
                byte[] buf = new byte[65536];
                for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            }
            JSONObject queries = new JSONObject(backupQueries), result = new JSONObject();
            try (SQLiteDatabase db = SQLiteDatabase.openDatabase(copy.getPath(), null,
                    SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.NO_LOCALIZED_COLLATORS)) {
                for (java.util.Iterator<String> it = queries.keys(); it.hasNext(); ) {
                    String name = it.next();
                    result.put(name, rows(db, queries.getString(name)));
                }
            }
            backup(result.toString(), null);
        } catch (Exception e) {
            backup(null, "Das ist keine lesbare Shifter-Sicherung.");
        } finally {
            SQLiteDatabase.deleteDatabase(copy);
        }
    }

    private static JSONArray rows(SQLiteDatabase db, String sql) throws Exception {
        JSONArray out = new JSONArray();
        try (Cursor c = db.rawQuery(sql, null)) {
            while (c.moveToNext()) {
                JSONObject row = new JSONObject();
                for (int i = 0; i < c.getColumnCount(); i++) {
                    switch (c.getType(i)) {
                        case Cursor.FIELD_TYPE_INTEGER: row.put(c.getColumnName(i), c.getLong(i)); break;
                        case Cursor.FIELD_TYPE_FLOAT: row.put(c.getColumnName(i), c.getDouble(i)); break;
                        case Cursor.FIELD_TYPE_STRING: row.put(c.getColumnName(i), c.getString(i)); break;
                        default: row.put(c.getColumnName(i), JSONObject.NULL);
                    }
                }
                out.put(row);
            }
        }
        return out;
    }

    /** Funktionen, die die Oberfläche als window.Android aufruft. */
    private class Bridge {
        private final AtomicFile store = new AtomicFile(new File(getFilesDir(), "data.json"));

        @JavascriptInterface
        public synchronized String load() {
            try {
                return new String(store.readFully(), StandardCharsets.UTF_8);
            } catch (java.io.FileNotFoundException e) {
                return "";
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }

        @JavascriptInterface
        public synchronized void save(String json) throws Exception {
            FileOutputStream out = store.startWrite();
            try {
                out.write(json.getBytes(StandardCharsets.UTF_8));
                store.finishWrite(out);
            } catch (Exception e) {
                store.failWrite(out);
                throw e;
            }
        }

        @JavascriptInterface
        public void setAlarms(String json) {
            Alarms.replace(MainActivity.this, json);
        }

        /** Pläne, bei denen Änderungen gemeldet werden sollen. */
        @JavascriptInterface
        public void watchPlans(String json) throws Exception {
            PlanWatch.watch(MainActivity.this, json);
        }

        @JavascriptInterface
        public synchronized String takeLink() {
            String link = pendingLink;
            pendingLink = "";
            return link;
        }

        @JavascriptInterface
        public void setWidget(String json) {
            Widget.store(MainActivity.this, json);
        }

        /** Fragt den Startbildschirm, ob er das Widget ablegen soll; false, wenn er das nicht kann. */
        @JavascriptInterface
        public boolean pinWidget() {
            android.appwidget.AppWidgetManager m = android.appwidget.AppWidgetManager.getInstance(MainActivity.this);
            return m.isRequestPinAppWidgetSupported()
                    && m.requestPinAppWidget(new android.content.ComponentName(MainActivity.this, Widget.class), null, null);
        }

        @JavascriptInterface
        public boolean pinMonthWidget() {
            android.appwidget.AppWidgetManager m = android.appwidget.AppWidgetManager.getInstance(MainActivity.this);
            return m.isRequestPinAppWidgetSupported()
                    && m.requestPinAppWidget(new android.content.ComponentName(MainActivity.this, MonthWidget.class), null, null);
        }

        /** Androids Druckdialog; dort geht auch „Als PDF speichern“. */
        @JavascriptInterface
        public void print(String name) {
            printPage(name, android.print.PrintAttributes.MediaSize.ISO_A4.asLandscape());
        }

        @JavascriptInterface
        public void printPortrait(String name) {
            printPage(name, android.print.PrintAttributes.MediaSize.ISO_A4);
        }

        private void printPage(String name, android.print.PrintAttributes.MediaSize size) {
            runOnUiThread(() -> getSystemService(android.print.PrintManager.class).print(name, web.createPrintDocumentAdapter(name),
                    new android.print.PrintAttributes.Builder().setMediaSize(size).build()));
        }

        /** Sicherung in der App und, wenn gewünscht, unter Downloads/Dienstkalender. Ergebnis: Fehlertext oder leer. */
        @JavascriptInterface
        public String backup(String json, boolean downloads) {
            return Backups.write(MainActivity.this, json, downloads);
        }

        @JavascriptInterface
        public String listBackups() {
            return Backups.list(MainActivity.this).toString();
        }

        @JavascriptInterface
        public String readBackup(String name) throws Exception {
            return Backups.read(MainActivity.this, name);
        }

        @JavascriptInterface
        public int version() throws Exception {
            return (int) getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        }

        @JavascriptInterface
        public String versionName() throws Exception {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        }

        @JavascriptInterface
        public void installUpdate() {
            Updater.start(MainActivity.this, (state, value) -> runOnUiThread(() ->
                    web.evaluateJavascript("window.onUpdate && window.onUpdate('" + state + "'," + value + ")", null)));
        }

        @JavascriptInterface
        public void openUrl(String url) {
            // nur GitHub (Download) und die Google-Anmeldung im Browser öffnen
            if (url.startsWith("https://github.com/") || url.startsWith("https://accounts.google.com/o/oauth2/")) startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        }

        @JavascriptInterface
        public void recognize(int id, String dataUrls) {
            ocr(id, () -> Ocr.read(dataUrls).toString());
        }

        @JavascriptInterface
        public void recognizePage(int id, String dataUrl) {
            ocr(id, () -> Ocr.page(dataUrl).toString());
        }

        private void ocr(int id, java.util.concurrent.Callable<String> work) {
            new Thread(() -> {
                String result;
                try {
                    result = work.call();
                } catch (Throwable e) { // auch fehlende Bibliothek: dann liest nur das eigene Verfahren
                    android.util.Log.w("Dienstkalender", "Texterkennung", e);
                    result = "null";
                }
                String js = "window.onOcr && window.onOcr(" + id + "," + result + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            }).start();
        }

        @JavascriptInterface
        public void pickTone() {
            Uri standard = android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_ALARM);
            String tone = Alarms.tone(MainActivity.this);
            startActivityForResult(new Intent(android.media.RingtoneManager.ACTION_RINGTONE_PICKER)
                    .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_TYPE, android.media.RingtoneManager.TYPE_ALARM)
                    .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_TITLE, "Weckton")
                    .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false)
                    .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true)
                    .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_DEFAULT_URI, standard)
                    .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, tone.isEmpty() ? standard : Uri.parse(tone)), PICK_TONE);
        }

        @JavascriptInterface
        public String toneName() {
            String tone = Alarms.tone(MainActivity.this);
            if (tone.isEmpty()) return "Standardton des Handys";
            try {
                return android.media.RingtoneManager.getRingtone(MainActivity.this, Uri.parse(tone)).getTitle(MainActivity.this);
            } catch (Exception e) {
                return "Eigener Ton";
            }
        }

        @JavascriptInterface
        public void testAlarm(boolean vib, int snooze, boolean soft) throws Exception {
            Alarms.schedule(MainActivity.this, new JSONObject().put("key", "test").put("soft", soft).put("kind", "alarm").put("vib", vib).put("snooze", snooze)
                    .put("at", System.currentTimeMillis() + 60_000).put("title", "Testwecker").put("note", "So sieht die Notiz zum Wecker aus."));
        }

        private boolean open(NotificationManager nm, String channel) {
            android.app.NotificationChannel ch = nm.getNotificationChannel(channel);
            return ch != null && ch.getImportance() != NotificationManager.IMPORTANCE_NONE;
        }

        @JavascriptInterface
        public String alarmStatus() throws Exception {
            NotificationManager nm = getSystemService(NotificationManager.class);
            return new JSONObject()
                    .put("notifications", nm.areNotificationsEnabled()
                            && open(nm, Alarms.alarmChannel(MainActivity.this)) && open(nm, Alarms.VIBRATION_CHANNEL))
                    .put("exact", Build.VERSION.SDK_INT < 31 || getSystemService(AlarmManager.class).canScheduleExactAlarms())
                    .put("fullScreen", Build.VERSION.SDK_INT < 34 || nm.canUseFullScreenIntent())
                    .put("battery", getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName()))
                    .toString();
        }

        @JavascriptInterface
        public void openSetting(String which) {
            Uri pkg = Uri.parse("package:" + getPackageName());
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg);
            if ("notifications".equals(which)) i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
            else if ("exact".equals(which) && Build.VERSION.SDK_INT >= 31) i = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkg);
            else if ("fullscreen".equals(which) && Build.VERSION.SDK_INT >= 34) i = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pkg);
            else if ("battery".equals(which)) i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            try {
                startActivity(i);
            } catch (Exception e) {
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg));
            }
        }

        @JavascriptInterface
        public void pickBackup(String queries) {
            backupQueries = queries;
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), PICK_BACKUP);
        }

        @JavascriptInterface
        public void shareText(String text) {
            startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), "Senden"));
        }

        // Bild (PNG als data-URL) in „Bilder/Dienstkalender“ ablegen und an WhatsApp übergeben.
        // phone: nur Ziffern mit Landesvorwahl, dann ist der Chat gleich offen; leer = Auswahl in WhatsApp.
        @JavascriptInterface
        public boolean shareImage(String dataUrl, String phone, String text) {
            try {
                byte[] png = android.util.Base64.decode(dataUrl.substring(dataUrl.indexOf(',') + 1), android.util.Base64.DEFAULT);
                ContentValues v = new ContentValues();
                v.put(MediaStore.Images.Media.DISPLAY_NAME, "Dienstplan-" + System.currentTimeMillis() + ".png");
                v.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
                if (Build.VERSION.SDK_INT >= 29) v.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Dienstkalender");
                Uri uri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
                try (OutputStream out = getContentResolver().openOutputStream(uri)) { out.write(png); }
                Intent send = new Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, uri)
                        .putExtra(Intent.EXTRA_TEXT, text).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                boolean whatsapp = false;
                try { getPackageManager().getPackageInfo("com.whatsapp", 0); whatsapp = true; } catch (Exception e) { }
                if (whatsapp) {
                    send.setPackage("com.whatsapp");
                    if (phone != null && phone.matches("\\d{8,15}")) send.putExtra("jid", phone + "@s.whatsapp.net");
                    startActivity(send);
                } else {
                    startActivity(Intent.createChooser(send, "Senden"));
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void saveFile(String name, String mime, String content) {
            pendingContent = content;
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name), SAVE_FILE);
        }
    }
}
