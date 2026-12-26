package at.dienstkalender.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.json.JSONArray;
import org.json.JSONObject;

/** Sieht alle paar Stunden nach, ob sich ein geteilter Plan geändert hat. Nur für Pläne, bei denen das eingeschaltet ist. */
public class PlanWatch extends JobService {
    private static final int JOB = 71;
    private static final long EVERY = 3 * 3600_000L;

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("planwatch", MODE_PRIVATE);
    }

    /** plans: [{ id, server, key, plan }], alle eingeschalteten. Was die App selbst schon geladen hat, zählt mit. */
    static synchronized void watch(Context c, String plans) throws Exception {
        JSONArray wanted = new JSONArray(plans), old = new JSONArray(prefs(c).getString("list", "[]")), next = new JSONArray();
        for (int i = 0; i < wanted.length(); i++) {
            JSONObject w = wanted.getJSONObject(i), have = null;
            for (int k = 0; k < old.length(); k++) if (old.getJSONObject(k).getString("id").equals(w.getString("id"))) have = old.getJSONObject(k);
            JSONObject entry = have != null ? have : new JSONObject().put("id", w.getString("id")).put("server", w.getString("server")).put("key", w.getString("key"));
            take(c, entry, w.getJSONObject("plan"));
            next.put(entry);
        }
        prefs(c).edit().putString("list", next.toString()).apply();
        JobScheduler jobs = c.getSystemService(JobScheduler.class);
        if (next.length() == 0) jobs.cancel(JOB);
        else if (jobs.getPendingJob(JOB) == null)
            jobs.schedule(new JobInfo.Builder(JOB, new ComponentName(c, PlanWatch.class)).setPeriodic(EVERY)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build());
    }

    /** Neuen Stand merken und melden, was anders ist. Beim ersten Mal wird nur gemerkt. */
    private static void take(Context c, JSONObject entry, JSONObject plan) throws Exception {
        long updated = plan.optLong("updated");
        if (entry.has("days") && updated <= entry.optLong("updated")) return;
        Map<String, String> after = duties(plan), before = new HashMap<>();
        if (entry.has("days")) {
            JSONObject days = entry.getJSONObject("days");
            for (Iterator<String> it = days.keys(); it.hasNext(); ) {
                String d = it.next();
                before.put(d, days.getString(d));
            }
            List<String> lines = PlanDiff.changes(before, after, LocalDate.now().toString(), entry.optString("to", "9999"));
            if (!lines.isEmpty()) tell(c, entry.getString("id"), plan.optString("owner"), lines);
        }
        entry.put("days", new JSONObject(after)).put("updated", updated).put("to", plan.optString("to", "9999"));
    }

    private static Map<String, String> duties(JSONObject plan) throws Exception {
        Map<String, String> names = new HashMap<>(), out = new TreeMap<>();
        JSONArray types = plan.getJSONArray("types");
        for (int i = 0; i < types.length(); i++) {
            JSONObject t = types.getJSONObject(i);
            // die Gutschrift gehört zum Nachtdienst und wäre nur doppelt
            if (!t.optString("name").toLowerCase().contains("nachtdienstguthaben")) names.put(t.getString("id"), t.optString("short").isEmpty() ? t.optString("name") : t.optString("short"));
        }
        JSONObject days = plan.getJSONObject("days");
        for (Iterator<String> it = days.keys(); it.hasNext(); ) {
            String d = it.next();
            JSONArray entries = days.getJSONObject(d).getJSONArray("entries");
            java.util.TreeSet<String> list = new java.util.TreeSet<>();
            for (int i = 0; i < entries.length(); i++) {
                String name = names.get(entries.getJSONObject(i).getString("type"));
                if (name != null) list.add(name);
            }
            if (!list.isEmpty()) out.put(d, String.join(" + ", list));
        }
        return out;
    }

    private static void tell(Context c, String id, String owner, List<String> lines) {
        Alarms.channels(c);
        String text = PlanDiff.text(lines);
        c.getSystemService(NotificationManager.class).notify(("plan|" + id).hashCode(), new Notification.Builder(c, Alarms.PLAN_CHANNEL)
                .setSmallIcon(R.drawable.notify)
                .setContentTitle(owner.isEmpty() ? "Ein Dienstplan hat sich geändert" : "Dienstplan von " + owner + " geändert")
                .setContentText(lines.size() == 1 ? lines.get(0) : lines.size() + " Änderungen")
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE))
                .setAutoCancel(true).build());
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            boolean retry = false;
            try {
                retry = !check(this);
            } catch (Exception e) {
                android.util.Log.w("Dienstkalender", "Pläne prüfen", e);
            }
            jobFinished(params, retry);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    /** false: ein Plan war nicht erreichbar. */
    private static boolean check(Context c) throws Exception {
        boolean ok = true;
        JSONArray list = new JSONArray(prefs(c).getString("list", "[]"));
        for (int i = 0; i < list.length(); i++) {
            JSONObject e = list.getJSONObject(i);
            try {
                String body = get(e.getString("server").replaceAll("/$", "") + "/api/share/" + e.getString("id"));
                if (body == null) continue; // gesperrt: die App zeigt das beim Öffnen
                store(c, e.getString("id"), new JSONObject(PlanDiff.open(new JSONObject(body).getString("blob"), e.getString("key"))));
            } catch (java.io.IOException x) {
                ok = false;
            } catch (Exception x) { // ein unlesbarer Plan hält die anderen nicht auf
                android.util.Log.w("Dienstkalender", "Plan prüfen", x);
            }
        }
        return ok;
    }

    // Beim Laden kann die App die Liste geändert haben, darum neu lesen
    private static synchronized void store(Context c, String id, JSONObject plan) throws Exception {
        JSONArray list = new JSONArray(prefs(c).getString("list", "[]"));
        for (int i = 0; i < list.length(); i++) if (list.getJSONObject(i).getString("id").equals(id)) take(c, list.getJSONObject(i), plan);
        prefs(c).edit().putString("list", list.toString()).apply();
    }

    private static String get(String url) throws java.io.IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(20_000);
        h.setReadTimeout(20_000);
        try {
            int status = h.getResponseCode();
            if (status == 404) return null;
            if (status != 200) throw new java.io.IOException("Status " + status);
            try (InputStream in = h.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            h.disconnect();
        }
    }
}
