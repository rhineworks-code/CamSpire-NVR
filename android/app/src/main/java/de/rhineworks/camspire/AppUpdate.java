package de.rhineworks.camspire;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.widget.ProgressBar;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;

/**
 * App-Update: prüft die GitHub-Release „android“ (version.json) und öffnet den Download der neuen APK im Browser.
 * Aufruf: camspire://update (aus der Web-Oberfläche), App-Verknüpfung „Nach App-Update suchen“ oder Benachrichtigung.
 */
public class AppUpdate extends Activity {
    static final String BASE = "https://github.com/rhineworks-code/CamSpire-NVR/releases/download/android/";
    static final String ACTION = "de.rhineworks.camspire.UPDATE";
    private static final int NOTIF_ID = 4711;

    private JSONObject latest;
    private AlertDialog dialog;

    // ------------------------------------------------------------------ Hilfen (auch für die Hintergrund-Prüfung)
    static long installedCode(Context c) {
        try {
            PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    static String installedName(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "?";
        }
    }

    static JSONObject fetchLatest() throws Exception {
        byte[] raw = Net.get(BASE + "version.json?t=" + System.currentTimeMillis(), 64_000);
        return new JSONObject(new String(raw, StandardCharsets.UTF_8));
    }

    /** Beim App-Start (höchstens alle 12 Std.): bei neuer Version eine Benachrichtigung zeigen. */
    static void backgroundCheck(Context ctx) {
        Context c = ctx.getApplicationContext();
        SharedPreferences p = c.getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE);
        long now = System.currentTimeMillis();
        if (now - p.getLong("upd_checked", 0) < 12 * 3600_000L) return;
        p.edit().putLong("upd_checked", now).apply();
        new Thread(() -> {
            try {
                JSONObject v = fetchLatest();
                long code = v.optLong("versionCode");
                if (code <= installedCode(c) || code == p.getLong("upd_notified", 0)) return;
                p.edit().putLong("upd_notified", code).apply();
                Notifications.channels(c);
                Intent i = new Intent(c, AppUpdate.class).setAction(ACTION).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                PendingIntent pi = PendingIntent.getActivity(c, NOTIF_ID, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
                NotificationCompat.Builder b = new NotificationCompat.Builder(c, Notifications.CH_APP)
                        .setSmallIcon(R.drawable.ic_notification)
                        .setContentTitle("App-Update verfügbar: " + v.optString("versionName"))
                        .setContentText(v.optString("notes", "Antippen zum Installieren"))
                        .setAutoCancel(true)
                        .setContentIntent(pi);
                NotificationManagerCompat.from(c).notify(NOTIF_ID, b.build());
            } catch (Exception ignored) { }
        }).start();
    }

    // ------------------------------------------------------------------ Ablauf
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(NOTIF_ID);
        progress("Suche nach App-Updates …");
        new Thread(() -> {
            try {
                JSONObject v = fetchLatest();
                runOnUiThread(() -> show(v));
            } catch (Exception e) {
                runOnUiThread(() -> fail("Update-Prüfung fehlgeschlagen: " + e.getMessage()));
            }
        }).start();
    }

    private AlertDialog.Builder builder() {
        return new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setOnCancelListener(d -> finish());
    }

    private ProgressBar bar;
    private TextView barText;

    private void progress(String text) {
        if (dialog != null) dialog.dismiss();
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        l.setPadding(pad, pad / 2, pad, 0);
        barText = new TextView(this);
        barText.setText(text);
        bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setIndeterminate(true);
        bar.setMax(100);
        l.addView(barText);
        l.addView(bar);
        dialog = builder().setTitle("CamSpire").setView(l).setCancelable(true).show();
    }

    private void show(JSONObject v) {
        latest = v;
        if (dialog != null) dialog.dismiss();
        long code = v.optLong("versionCode");
        String mine = installedName(this);
        if (code <= installedCode(this)) {
            dialog = builder().setTitle("CamSpire ist aktuell")
                    .setMessage("Installiert ist die neueste Version " + mine + ".")
                    .setPositiveButton("OK", (d, w) -> finish()).show();
            return;
        }
        String notes = v.optString("notes");
        dialog = builder().setTitle("Update verfügbar: " + v.optString("versionName"))
                .setMessage("Installiert: " + mine + (notes.isEmpty() ? "" : "\n\nNeu: " + notes)
                        + "\n\nEinstellungen und gekoppelte Server bleiben erhalten.")
                .setNegativeButton("Später", (d, w) -> finish())
                .setPositiveButton("Herunterladen", (d, w) -> start())
                .show();
    }

    /**
     * Die neue APK lädt bewusst der Browser (nicht die App selbst): Apps, die eigenständig APKs laden und
     * installieren, stuft Google Play Protect als gefährlich ein.
     */
    private void start() {
        String url = BASE + latest.optString("apk", "CamSpire.apk");
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            Toast.makeText(this, "Download startet – danach die Datei öffnen und „Aktualisieren“ tippen", Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            fail("Kein Browser gefunden: " + e.getMessage());
            return;
        }
        finish();
    }

    private void fail(String msg) {
        if (dialog != null) dialog.dismiss();
        dialog = builder().setTitle("CamSpire").setMessage(msg).setPositiveButton("OK", (d, w) -> finish()).show();
    }
}
