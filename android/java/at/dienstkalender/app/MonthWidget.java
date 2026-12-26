package at.dienstkalender.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** Zweites Widget: der laufende Monat in den Schichtfarben. Nutzt dieselben gespeicherten Daten wie Widget. */
public class MonthWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        Widget.updateAll(c); // stellt auch das Weiterrücken um Mitternacht
    }

    /** true, wenn dieses Widget auf dem Startbildschirm liegt. */
    static boolean updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, MonthWidget.class));
        if (ids.length > 0) m.updateAppWidget(ids, views(c));
        return ids.length > 0;
    }

    private static RemoteViews views(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_month);
        Intent open = new Intent(c, MainActivity.class).setAction(Intent.ACTION_VIEW).setData(Uri.parse("dienstkalender://go/kalender"));
        v.setOnClickPendingIntent(R.id.widget, PendingIntent.getActivity(c, 2, open, PendingIntent.FLAG_IMMUTABLE));
        v.removeAllViews(R.id.rows);
        String message = c.getString(R.string.widget_empty);
        Date now = new Date();
        String title = new SimpleDateFormat("LLLL yyyy", new Locale("de", "AT")).format(now);
        try {
            JSONObject data = new JSONObject(Widget.prefs(c).getString("data", "{}")), months = data.optJSONObject("months");
            String owner = data.optString("title");
            if (!owner.isEmpty() && !owner.equals("Mein Dienst")) title = owner + " · " + title;
            if (data.optBoolean("gone")) message = "Diese Freigabe wurde gesperrt.";
            // Daten reichen einige Monate; danach muss die App einmal geöffnet werden
            else if (months != null && new SimpleDateFormat("yyyy-MM", Locale.US).format(now).compareTo(data.optString("until")) <= 0) {
                fill(c, v, months, now);
                message = null;
            }
        } catch (Exception e) {
            android.util.Log.w("Dienstkalender", "Monats-Widget", e);
        }
        v.setTextViewText(R.id.title, title);
        v.setViewVisibility(R.id.message, message == null ? View.GONE : View.VISIBLE);
        if (message != null) v.setTextViewText(R.id.message, message);
        return v;
    }

    private static void fill(Context c, RemoteViews v, JSONObject months, Date now) {
        SimpleDateFormat key = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        String today = key.format(now);
        Calendar d = Calendar.getInstance();
        d.setTime(now);
        d.set(Calendar.HOUR_OF_DAY, 12);
        d.set(Calendar.DAY_OF_MONTH, 1);
        int month = d.get(Calendar.MONTH), lead = (d.get(Calendar.DAY_OF_WEEK) + 5) % 7;
        int weeks = (lead + d.getActualMaximum(Calendar.DAY_OF_MONTH) + 6) / 7;
        d.add(Calendar.DAY_OF_MONTH, -lead);
        String[] names = {"Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"};
        for (int w = 0; w < weeks; w++) {
            RemoteViews week = new RemoteViews(c.getPackageName(), R.layout.widget_week);
            for (int i = 0; i < 7; i++, d.add(Calendar.DAY_OF_MONTH, 1)) {
                RemoteViews cell = new RemoteViews(c.getPackageName(), R.layout.widget_cell);
                String date = key.format(d.getTime());
                boolean here = d.get(Calendar.MONTH) == month;
                String number = String.valueOf(d.get(Calendar.DAY_OF_MONTH));
                cell.setTextViewText(R.id.day, !here ? "" : w == 0 || lead > i && w == 1 ? names[i] + " " + number : number);
                if (here && date.equals(today)) cell.setInt(R.id.cell, "setBackgroundResource", R.drawable.widget_today_bg);
                JSONArray s = here ? months.optJSONArray(date) : null; // [Kürzel, Farbe, Schrift, Urlaub]
                cell.setViewVisibility(R.id.chip, s == null ? View.INVISIBLE : View.VISIBLE);
                if (s != null) {
                    boolean vacation = s.optInt(3) == 1;
                    cell.setTextViewText(R.id.chip, vacation ? "\uD83C\uDF34" : s.optString(0));
                    if (vacation) cell.setInt(R.id.chip, "setBackgroundResource", R.drawable.widget_vac);
                    else {
                        cell.setInt(R.id.chip, "setBackgroundColor", Widget.color(s.optString(1), Color.LTGRAY));
                        cell.setTextColor(R.id.chip, Widget.color(s.optString(2), Color.BLACK));
                    }
                }
                week.addView(R.id.week, cell);
            }
            v.addView(R.id.rows, week);
        }
    }
}
