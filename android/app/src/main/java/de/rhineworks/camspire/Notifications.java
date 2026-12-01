package de.rhineworks.camspire;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Map;

/** Baut die Benachrichtigungen aus den Firebase-Daten des CamSpire-Servers. */
final class Notifications {
    static final String CH_EVENTS = "events";
    static final String CH_DOORBELL = "doorbell";
    static final String CH_PACKAGES = "packages";
    static final String CH_TEST = "test";
    static final String CH_APP = "app";
    private static final long[] RING_VIBRATE = {0, 400, 150, 400, 150, 400, 150, 800};

    private Notifications() { }

    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ev = new NotificationChannel(CH_EVENTS, "Ereignisse", NotificationManager.IMPORTANCE_HIGH);
        ev.setDescription("Erkannte Personen, Fahrzeuge, Tiere, Linien und Verweilen");
        ev.enableLights(true);
        ev.setLightColor(Color.parseColor("#5EEAD4"));
        NotificationChannel ring = new NotificationChannel(CH_DOORBELL, "Klingel", NotificationManager.IMPORTANCE_HIGH);
        ring.setDescription("Es klingelt an der Tür");
        ring.enableVibration(true);
        ring.setVibrationPattern(RING_VIBRATE);
        ring.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        ring.setBypassDnd(false);
        NotificationChannel pk = new NotificationChannel(CH_PACKAGES, "Pakete", NotificationManager.IMPORTANCE_DEFAULT);
        pk.setDescription("Paket abgelegt / weggenommen");
        NotificationChannel test = new NotificationChannel(CH_TEST, "Test", NotificationManager.IMPORTANCE_DEFAULT);
        nm.createNotificationChannel(ev);
        nm.createNotificationChannel(ring);
        nm.createNotificationChannel(pk);
        nm.createNotificationChannel(test);
        NotificationChannel app = new NotificationChannel(CH_APP, "App-Updates", NotificationManager.IMPORTANCE_DEFAULT);
        app.setDescription("Neue Version der CamSpire-App verfügbar");
        nm.createNotificationChannel(app);
    }

    static String server(Context c) {
        android.content.SharedPreferences p = c.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE);
        return p.getString("push_server", p.getString("server", ""));
    }

    static PendingIntent open(Context c, String url, int req) {
        Intent i = new Intent(c, ServerActivity.class);
        i.setData(Uri.parse(url));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        return PendingIntent.getActivity(c, req, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static String opt(Map<String, String> d, String k, String def) {
        String v = d.get(k);
        return v == null ? def : v;
    }

    static void show(Context c, Map<String, String> d) {
        channels(c);
        String base = server(c);
        String title = opt(d, "title", "CamSpire");
        String body = opt(d, "body", "");
        String tag = opt(d, "tag", "");
        String channel = opt(d, "channel", CH_EVENTS);
        String url = opt(d, "url", "/");
        int id = tag.isEmpty() ? (int) (System.currentTimeMillis() & 0x7fffffff) : tag.hashCode();
        String target = url.startsWith("http") ? url : base + (url.startsWith("/") ? url : "/" + url);

        PendingIntent content = open(c, target, id);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, channel)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(Color.parseColor("#5EEAD4"))
                .setContentTitle(title)
                .setContentText(body)
                .setAutoCancel(true)
                .setContentIntent(content)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_EVENT);
        String ts = d.get("ts");
        if (ts != null) {
            try { b.setWhen((long) (Double.parseDouble(ts) * 1000)).setShowWhen(true); } catch (Exception ignored) { }
        }

        if ("1".equals(d.get("silent"))) {
            b.setOnlyAlertOnce(true).setSilent(true);      // KI-Beschreibung: vorhandene Meldung still ersetzen
        }

        if (CH_DOORBELL.equals(channel)) {
            b.setCategory(NotificationCompat.CATEGORY_CALL)
             .setPriority(NotificationCompat.PRIORITY_MAX)
             .setOngoing(false)
             .setTimeoutAfter(120_000)
             .setVibrate(RING_VIBRATE)
             .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))
             // Vollbild über dem Sperrbildschirm – wenn in den Android-Einstellungen erlaubt
             .setFullScreenIntent(content, true);
        }

        // Bild
        String image = d.get("image");
        if (image != null && !image.isEmpty() && !base.isEmpty()) {
            try {
                byte[] raw = Net.get(image.startsWith("http") ? image : base + image, 3_000_000);
                Bitmap bmp = BitmapFactory.decodeByteArray(raw, 0, raw.length);
                if (bmp != null) {
                    b.setLargeIcon(bmp).setStyle(new NotificationCompat.BigPictureStyle().bigPicture(bmp).bigLargeIcon((Bitmap) null)
                            .setSummaryText(body));
                }
            } catch (Exception ignored) { }
        }

        // Knöpfe: Clip/Live ansehen + 1 Std. stumm
        try {
            JSONArray actions = new JSONArray(opt(d, "actions", "[]"));
            for (int k = 0; k < actions.length() && k < 3; k++) {
                JSONObject a = actions.getJSONObject(k);
                String act = a.optString("action");
                String label = a.optString("title");
                if ("mute".equals(act) && d.get("mute") != null) {
                    Intent mi = new Intent(c, ActionReceiver.class).setAction(ActionReceiver.ACTION_MUTE)
                            .putExtra("url", base + d.get("mute")).putExtra("id", id);
                    PendingIntent mp = PendingIntent.getBroadcast(c, id + 1, mi,
                            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
                    b.addAction(0, label, mp);
                } else {
                    b.addAction(0, label, content);
                }
            }
        } catch (Exception ignored) { }

        try {
            NotificationManagerCompat.from(c).notify(id, b.build());
        } catch (SecurityException ignored) {
            // Benachrichtigungen nicht erlaubt
        }
    }
}
