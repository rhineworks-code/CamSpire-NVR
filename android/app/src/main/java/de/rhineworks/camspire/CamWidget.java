package de.rhineworks.camspire;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.widget.RemoteViews;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Startbildschirm-Widget: aktuelles Bild einer Kamera. Antippen öffnet das Live-Bild, ↻ lädt neu. */
public class CamWidget extends AppWidgetProvider {
    static final String ACTION_REFRESH = "de.rhineworks.camspire.WIDGET_REFRESH";

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        PendingResult pr = goAsync();
        Context app = context.getApplicationContext();
        new Thread(() -> {
            try {
                for (int id : ids) update(app, mgr, id);
            } finally {
                pr.finish();
            }
        }).start();
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (ACTION_REFRESH.equals(intent.getAction())) {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0);
            int[] ids = id != 0 ? new int[]{id} : mgr.getAppWidgetIds(new ComponentName(context, CamWidget.class));
            onUpdate(context, mgr, ids);
            return;
        }
        super.onReceive(context, intent);
    }

    @Override
    public void onDeleted(Context context, int[] ids) {
        SharedPreferences.Editor e = prefs(context).edit();
        for (int id : ids) e.remove("widget_cam_" + id).remove("widget_name_" + id);
        e.apply();
    }

    /** Alle Widgets neu laden (z. B. nach einer Push-Meldung). */
    static void refreshAll(Context c) {
        Intent i = new Intent(c, CamWidget.class).setAction(ACTION_REFRESH);
        c.sendBroadcast(i);
    }

    static void update(Context c, AppWidgetManager mgr, int id) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_cam);
        String cam = prefs(c).getString("widget_cam_" + id, null);
        String name = prefs(c).getString("widget_name_" + id, "CamSpire");
        String[] dev = Net.device(c);
        v.setTextViewText(R.id.w_name, name);
        // Antippen: Live-Bild dieser Kamera in der App
        Intent open = new Intent(c, ServerActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        if (dev != null && cam != null) open.setData(Uri.parse(dev[0] + "/?app=android#/live?cam=" + cam));
        v.setOnClickPendingIntent(R.id.w_img, PendingIntent.getActivity(c, id, open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        Intent ref = new Intent(c, CamWidget.class).setAction(ACTION_REFRESH).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        v.setOnClickPendingIntent(R.id.w_refresh, PendingIntent.getBroadcast(c, 10000 + id, ref,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        if (dev == null || cam == null) {
            v.setTextViewText(R.id.w_time, dev == null ? "In der App Benachrichtigungen aktivieren" : "Kamera wählen");
            mgr.updateAppWidget(id, v);
            return;
        }
        v.setTextViewText(R.id.w_time, "lädt …");
        mgr.partiallyUpdateAppWidget(id, v);
        try {
            byte[] raw = Net.get(dev[0] + "/api/app/frame/" + cam + ".jpg?w=640", 2_000_000, dev[1]);
            Bitmap bmp = BitmapFactory.decodeByteArray(raw, 0, raw.length);
            if (bmp != null) v.setImageViewBitmap(R.id.w_img, bmp);
            v.setTextViewText(R.id.w_time, new SimpleDateFormat("HH:mm", Locale.GERMANY).format(new Date()));
        } catch (Exception e) {
            v.setTextViewText(R.id.w_time, "nicht erreichbar");
        }
        mgr.updateAppWidget(id, v);
    }
}
