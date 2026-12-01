package de.rhineworks.camspire;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.widget.Toast;

import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Kopplung mit dem CamSpire-Server: Die Web-Oberfläche (in der App) holt einen Einmal-Code und öffnet
 * camspire://register?code=…&server=… – hier wird der Firebase-Token damit beim Server angemeldet.
 */
public class RegisterActivity extends Activity {
    private static final int REQ = 11;
    private String code, server;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri data = getIntent().getData();
        code = data != null ? data.getQueryParameter("code") : null;
        server = pickServer(data != null ? data.getQueryParameter("server") : null);
        if (code == null || server == null) { done("Kopplung fehlgeschlagen: ungültiger Aufruf"); return; }
        if (FirebaseApp.getApps(this).isEmpty()) {
            done("Diese App-Version wurde ohne Firebase gebaut – bitte die aktuelle App installieren");
            return;
        }
        Notifications.channels(this);
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ);
        } else {
            register();
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (grantResults.length > 0 && grantResults[0] != PackageManager.PERMISSION_GRANTED) {
            done("Ohne Erlaubnis kann CamSpire keine Benachrichtigungen zeigen (Android-Einstellungen → Apps → CamSpire)");
            return;
        }
        register();
    }

    /** Nur Server zulassen, die in der App gespeichert sind. */
    private String pickServer(String wanted) {
        SharedPreferences p = getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE);
        String current = p.getString("server", null);
        if (wanted == null) return current;
        String w = MainActivity.normalize(wanted);
        if (w.equals(current)) return w;
        try {
            JSONArray list = new JSONArray(p.getString("servers", "[]"));
            for (int i = 0; i < list.length(); i++) if (w.equals(list.optString(i))) return w;
        } catch (Exception ignored) { }
        return current;
    }

    private void register() {
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
            if (!task.isSuccessful() || task.getResult() == null) {
                Exception e = task.getException();
                done("Firebase-Token nicht erhalten" + (e != null ? ": " + e.getMessage() : ""));
                return;
            }
            String token = task.getResult();
            new Thread(() -> {
                try {
                    JSONObject b = new JSONObject();
                    b.put("code", code);
                    b.put("token", token);
                    b.put("name", "Android-App · " + Build.MANUFACTURER + " " + Build.MODEL);
                    JSONObject r = new JSONObject(Net.post(server + "/api/push/app/register", b.toString()));
                    if (r.has("kid")) PushService.storeKey(this, r.getString("kid"), r.getString("key"));
                    getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE).edit()
                            .putInt("push_id", r.getInt("id"))
                            .putString("push_secret", r.getString("secret"))
                            .putString("push_server", server)
                            .apply();
                    runOnUiThread(() -> done("Benachrichtigungen aktiviert ✓"));
                } catch (Exception e) {
                    runOnUiThread(() -> done("Kopplung fehlgeschlagen: " + e.getMessage()));
                }
            }).start();
        });
    }

    private void done(String msg) {
        Toast.makeText(getApplicationContext(), msg, Toast.LENGTH_LONG).show();
        finish();
    }

    /** Firebase hat einen neuen Token vergeben – beim Server nachtragen. */
    static void updateToken(Context c, String token) {
        SharedPreferences p = c.getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE);
        int id = p.getInt("push_id", 0);
        String secret = p.getString("push_secret", null);
        String server = p.getString("push_server", null);
        if (id == 0 || secret == null || server == null) return;
        new Thread(() -> {
            try {
                JSONObject b = new JSONObject();
                b.put("id", id);
                b.put("secret", secret);
                b.put("token", token);
                Net.post(server + "/api/push/app/token", b.toString());
            } catch (Exception ignored) { }
        }).start();
    }
}
