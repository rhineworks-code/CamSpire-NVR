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
import android.provider.Settings;
import android.widget.ProgressBar;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * App-Update: prüft die GitHub-Release „android“ (version.json), lädt die neue APK und startet die Installation.
 * Aufruf: camspire://update (aus der Web-Oberfläche), App-Verknüpfung „Nach App-Update suchen“ oder Benachrichtigung.
 */
public class AppUpdate extends Activity {
    static final String BASE = "https://github.com/rhineworks-code/CamSpire-NVR/releases/download/android/";
    static final String ACTION = "de.rhineworks.camspire.UPDATE";
    private static final int NOTIF_ID = 4711;
    private static final int REQ_UNKNOWN = 21;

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
                .setPositiveButton("Installieren", (d, w) -> start())
                .show();
    }

    /** Android 8+: „Unbekannte Apps installieren“ muss für CamSpire erlaubt sein. */
    private void start() {
        if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            Toast.makeText(this, "Bitte „Installation aus dieser Quelle zulassen“ für CamSpire einschalten und zurückkehren",
                    Toast.LENGTH_LONG).show();
            startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getPackageName())), REQ_UNKNOWN);
            return;
        }
        download();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_UNKNOWN) return;
        if (Build.VERSION.SDK_INT >= 26 && getPackageManager().canRequestPackageInstalls()) download();
        else fail("Ohne die Erlaubnis kann CamSpire sich nicht selbst aktualisieren.");
    }

    private void download() {
        progress("Lade " + latest.optString("versionName") + " …");
        String url = BASE + latest.optString("apk", "CamSpire.apk");
        new Thread(() -> {
            try {
                File dir = new File(getCacheDir(), "updates");
                dir.mkdirs();
                File apk = new File(dir, "CamSpire.apk");
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                c.setInstanceFollowRedirects(true);
                if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
                long total = c.getContentLengthLong();
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(apk)) {
                    byte[] buf = new byte[32768];
                    long done = 0;
                    int n, last = -1;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        done += n;
                        if (total > 0) {
                            int pct = (int) (done * 100 / total);
                            if (pct != last) {
                                last = pct;
                                final long d = done;
                                runOnUiThread(() -> {
                                    bar.setIndeterminate(false);
                                    bar.setProgress(pct);
                                    barText.setText(String.format("Lade %s … %d %% (%.1f MB)", latest.optString("versionName"), pct, d / 1048576.0));
                                });
                            }
                        }
                    }
                }
                runOnUiThread(() -> install(apk));
            } catch (Exception e) {
                runOnUiThread(() -> fail("Download fehlgeschlagen: " + e.getMessage()));
            }
        }).start();
    }

    private void install(File apk) {
        if (dialog != null) dialog.dismiss();
        Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", apk);
        Intent i = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(i);
        } catch (Exception e) {
            fail("Installation konnte nicht gestartet werden: " + e.getMessage());
            return;
        }
        finish();
    }

    private void fail(String msg) {
        if (dialog != null) dialog.dismiss();
        dialog = builder().setTitle("CamSpire").setMessage(msg).setPositiveButton("OK", (d, w) -> finish()).show();
    }
}
