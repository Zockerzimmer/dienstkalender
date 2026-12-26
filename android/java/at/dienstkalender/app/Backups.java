package at.dienstkalender.app;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Collections;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;

/** Automatische Sicherungen: die letzten in der App und Kopien unter Downloads, die auch nach dem Löschen der App bleiben. */
final class Backups {
    private static final String PREFIX = "Automatische-Sicherung_", FOLDER = "Download/Dienstkalender/";
    private static final int KEEP_APP = 5, KEEP_DOWNLOADS = 4;

    private static File dir(Context c) {
        return new File(c.getFilesDir(), "backups");
    }

    static synchronized String write(Context c, String json, boolean downloads) {
        String name = PREFIX + new SimpleDateFormat("yyyy-MM-dd_HH-mm-ss", Locale.US).format(new Date()) + ".json";
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        try {
            dir(c).mkdirs();
            File part = new File(dir(c), "neu.tmp"), file = new File(dir(c), name);
            try (FileOutputStream out = new FileOutputStream(part)) {
                out.write(bytes);
                out.getFD().sync();
            }
            if (!part.renameTo(file)) return "Speichern in der App";
            String[] all = names(c);
            for (int i = KEEP_APP; i < all.length; i++) new File(dir(c), all[i]).delete();
        } catch (Exception e) {
            android.util.Log.w("Dienstkalender", "Sicherung", e);
            return "Speichern in der App";
        }
        if (!downloads || Build.VERSION.SDK_INT < 29) return "";
        ContentResolver r = c.getContentResolver();
        Uri uri = null;
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, name);
            v.put(MediaStore.Downloads.MIME_TYPE, "application/json");
            v.put(MediaStore.Downloads.RELATIVE_PATH, FOLDER);
            v.put(MediaStore.Downloads.IS_PENDING, 1);
            uri = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            try (OutputStream out = r.openOutputStream(uri)) {
                out.write(bytes);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Downloads.IS_PENDING, 0);
            r.update(uri, done, null, null);
        } catch (Exception e) {
            android.util.Log.w("Dienstkalender", "Sicherung in Downloads", e);
            if (uri != null) try { r.delete(uri, null, null); } catch (Exception ignored) { }
            return "Speichern unter Downloads";
        }
        // Android zeigt der App hier nur ihre eigenen Dateien; andere werden nie gelöscht
        try (Cursor q = r.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, new String[]{MediaStore.Downloads._ID},
                MediaStore.Downloads.RELATIVE_PATH + "=? AND " + MediaStore.Downloads.DISPLAY_NAME + " LIKE ?", new String[]{FOLDER, PREFIX + "%"},
                MediaStore.Downloads.DISPLAY_NAME + " DESC")) {
            for (int n = 0; q != null && q.moveToNext(); n++) {
                if (n >= KEEP_DOWNLOADS) r.delete(ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, q.getLong(0)), null, null);
            }
        } catch (Exception e) {
            android.util.Log.w("Dienstkalender", "Alte Sicherungen", e);
        }
        return "";
    }

    // neueste zuerst
    private static String[] names(Context c) {
        String[] all = dir(c).list((d, n) -> n.startsWith(PREFIX));
        if (all == null) return new String[0];
        Arrays.sort(all, Collections.reverseOrder());
        return all;
    }

    static JSONArray list(Context c) {
        return new JSONArray(Arrays.asList(names(c)));
    }

    static String read(Context c, String name) throws Exception {
        if (!Arrays.asList(names(c)).contains(name)) throw new IllegalArgumentException(name);
        return new String(Files.readAllBytes(new File(dir(c), name).toPath()), StandardCharsets.UTF_8);
    }
}
