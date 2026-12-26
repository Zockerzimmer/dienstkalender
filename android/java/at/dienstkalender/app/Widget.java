package at.dienstkalender.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** Startbildschirm-Widget: die nächsten Tage eines Plans. Die Oberfläche liefert die Daten fertig. */
public class Widget extends AppWidgetProvider {
    private static final String REFRESH = "at.dienstkalender.app.WIDGET";

    // Gerätegeschützt: auch nach einem Neustart vor dem Entsperren lesbar.
    static SharedPreferences prefs(Context c) {
        return c.createDeviceProtectedStorageContext().getSharedPreferences("widget", Context.MODE_PRIVATE);
    }

    static void store(Context c, String json) {
        prefs(c).edit().putString("data", json).apply();
        updateAll(c);
    }

    static void updateAll(Context c) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            int[] ids = m.getAppWidgetIds(new ComponentName(c, Widget.class));
            for (int id : ids) render(c, m, id);
            boolean month = MonthWidget.updateAll(c);
            if (ids.length > 0 || month) atMidnight(c);
        } catch (Exception e) {
            android.util.Log.w("Dienstkalender", "Widget", e);
        }
    }

    @Override
    public void onReceive(Context c, Intent in) {
        if (REFRESH.equals(in.getAction())) updateAll(c);
        else super.onReceive(c, in);
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        updateAll(c);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) {
        render(c, m, id);
    }

    private static void render(Context c, AppWidgetManager m, int id) {
        int height = m.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        int rows = height <= 0 ? 5 : Math.max(2, Math.min(14, (height - 36) / 24));
        m.updateAppWidget(id, views(c, rows));
    }

    // Nach Mitternacht rückt "Heute" weiter. Weckt das Handy dafür nicht auf.
    private static void atMidnight(Context c) {
        Calendar next = Calendar.getInstance();
        next.add(Calendar.DAY_OF_MONTH, 1);
        next.set(Calendar.HOUR_OF_DAY, 0);
        next.set(Calendar.MINUTE, 0);
        next.set(Calendar.SECOND, 30);
        PendingIntent refresh = PendingIntent.getBroadcast(c, 1, new Intent(c, Widget.class).setAction(REFRESH), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        c.getSystemService(AlarmManager.class).set(AlarmManager.RTC, next.getTimeInMillis(), refresh);
    }

    static RemoteViews views(Context c, int rows) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        v.setOnClickPendingIntent(R.id.widget, PendingIntent.getActivity(c, 1, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE));
        v.removeAllViews(R.id.rows);
        String title = "Dienstkalender", message = "Öffne die App, damit das Widget deinen Plan bekommt.";
        try {
            JSONObject data = new JSONObject(prefs(c).getString("data", "{}"));
            title = data.optString("title", title);
            long stamp = data.optLong("stamp");
            if (stamp > 0) title += " · Stand " + new SimpleDateFormat("d.M. HH:mm", Locale.GERMANY).format(new Date(stamp));
            if (data.optBoolean("gone")) message = "Diese Freigabe wurde gesperrt.";
            JSONArray days = data.optJSONArray("days");
            SimpleDateFormat key = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            String today = key.format(new Date());
            String tomorrowKey = null;
            Calendar tomorrow = Calendar.getInstance();
            tomorrow.add(Calendar.DAY_OF_MONTH, 1);
            tomorrowKey = key.format(tomorrow.getTime());
            int shown = 0;
            for (int i = 0; days != null && i < days.length() && shown < rows; i++) {
                JSONObject day = days.getJSONObject(i);
                String date = day.getString("d");
                if (date.compareTo(today) < 0) continue;
                String label = date.equals(today) ? "Heute" : date.equals(tomorrowKey) ? "Morgen"
                        : new SimpleDateFormat("EE d.", Locale.GERMANY).format(key.parse(date)).replace(".,", "").replaceFirst("^(\\w\\w)\\. ", "$1 ");
                v.addView(R.id.rows, row(c, label, day, date.equals(today)));
                shown++;
            }
            if (shown > 0) message = null;
        } catch (Exception e) {
            android.util.Log.w("Dienstkalender", "Widget-Daten", e);
        }
        v.setTextViewText(R.id.title, title);
        v.setViewVisibility(R.id.message, message == null ? View.GONE : View.VISIBLE);
        if (message != null) v.setTextViewText(R.id.message, message);
        return v;
    }

    private static RemoteViews row(Context c, String label, JSONObject day, boolean today) throws Exception {
        RemoteViews r = new RemoteViews(c.getPackageName(), today ? R.layout.widget_today : R.layout.widget_row);
        r.setTextViewText(R.id.day, label);
        JSONArray shifts = day.getJSONArray("s"), items = day.getJSONArray("i");
        StringBuilder chip = new StringBuilder(), text = new StringBuilder();
        boolean vacation = false;
        for (int i = 0; i < shifts.length(); i++) {
            JSONObject s = shifts.getJSONObject(i);
            boolean v = s.optInt("v") == 1;
            vacation |= v;
            if (i > 0) chip.append('+');
            chip.append(v ? "\uD83C\uDF34" : s.optString("k"));
            if (v) add(text, s.optString("n").equalsIgnoreCase("Urlaub") ? "URLAUB" : "URLAUB (" + s.optString("n") + ")");
            else add(text, s.optString("t").isEmpty() ? s.optString("n") : s.optString("t"));
        }
        for (int i = 0; i < items.length(); i++) add(text, items.getString(i));
        r.setViewVisibility(R.id.chip, shifts.length() == 0 ? View.INVISIBLE : View.VISIBLE);
        if (shifts.length() > 0) {
            JSONObject first = shifts.getJSONObject(0);
            r.setTextViewText(R.id.chip, chip.toString());
            if (!vacation) {
                r.setInt(R.id.chip, "setBackgroundColor", color(first.optString("c"), Color.LTGRAY));
                r.setTextColor(R.id.chip, color(first.optString("f"), Color.BLACK));
            }
        }
        if (vacation) {
            // ganze Zeile gestrichelt umrandet, damit Urlaub nicht wie ein Dienst aussieht
            r.setInt(R.id.row, "setBackgroundResource", R.drawable.widget_vac);
            for (int id : new int[]{R.id.day, R.id.chip, R.id.text}) r.setTextColor(id, 0xFF003D36);
        }
        r.setTextViewText(R.id.text, text.length() == 0 ? "–" : text.toString());
        return r;
    }

    private static void add(StringBuilder b, String s) {
        if (b.length() > 0) b.append(" · ");
        b.append(s);
    }

    static int color(String value, int fallback) {
        try {
            return Color.parseColor(value);
        } catch (Exception e) {
            return fallback;
        }
    }
}
