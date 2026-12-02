package de.rhineworks.camspire;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;

import androidx.annotation.NonNull;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Empfängt die Meldungen des CamSpire-Servers über Firebase (direkt oder über das Push-Relay).
 * Der Inhalt ist Ende-zu-Ende verschlüsselt: Schlüssel aus der Kopplung, AES-256-GCM.
 */
public class PushService extends FirebaseMessagingService {
    private static final String KEYS = "push_keys";

    @Override
    public void onMessageReceived(@NonNull RemoteMessage msg) {
        Map<String, String> d = msg.getData();
        if (d.isEmpty()) return;
        if (d.containsKey("e")) {
            Map<String, String> plain = open(this, d.get("k"), d.get("e"));
            if (plain == null) {
                // Schlüssel passt nicht (z. B. Kopplung erneuert oder App-Daten gelöscht): nicht still verwerfen
                Map<String, String> hint = new HashMap<>();
                hint.put("title", "CamSpire: neue Meldung");
                hint.put("body", "Konnte nicht geöffnet werden – bitte in der App Benachrichtigungen aus- und wieder einschalten.");
                hint.put("tag", "key-mismatch");
                hint.put("url", "/#/account");
                Notifications.show(this, hint);
                ack(this, "Schlüssel " + d.get("k") + " unbekannt – App neu koppeln");
                return;
            }
            d = plain;
        }
        try {
            Notifications.show(this, d);
            ack(this, null);
        } catch (Exception e) {
            ack(this, e.getClass().getSimpleName() + ": " + e.getMessage());
        }
        if (!"1".equals(d.get("silent"))) CamWidget.refreshAll(this);
    }

    /** Empfang an den Server bestätigen – so sieht man dort, ob Meldungen wirklich ankommen. */
    static void ack(Context c, String error) {
        SharedPreferences p = c.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE);
        int id = p.getInt("push_id", 0);
        String secret = p.getString("push_secret", null);
        String server = p.getString("push_server", null);
        if (id == 0 || secret == null || server == null) return;
        new Thread(() -> {
            try {
                JSONObject b = new JSONObject();
                b.put("id", id);
                b.put("secret", secret);
                if (error != null) b.put("error", error);
                Net.post(server + "/api/push/app/ack", b.toString());
            } catch (Exception ignored) { }
        }).start();
    }

    /** Beim App-Start: aktuellen Firebase-Token an den Server melden (falls ein Token-Wechsel verloren ging). */
    static void syncToken(Context c) {
        try {
            com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken().addOnCompleteListener(t -> {
                if (t.isSuccessful() && t.getResult() != null) RegisterActivity.updateToken(c.getApplicationContext(), t.getResult());
            });
        } catch (Exception ignored) { }
    }

    @Override
    public void onNewToken(@NonNull String token) {
        RegisterActivity.updateToken(this, token);
    }

    static void storeKey(Context c, String kid, String key) {
        SharedPreferences p = c.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE);
        try {
            JSONObject keys = new JSONObject(p.getString(KEYS, "{}"));
            keys.put(kid, key);
            p.edit().putString(KEYS, keys.toString()).apply();
        } catch (Exception ignored) { }
    }

    static Map<String, String> open(Context c, String kid, String sealed) {
        try {
            JSONObject keys = new JSONObject(c.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE).getString(KEYS, "{}"));
            String key = keys.optString(kid, null);
            if (key == null) return null;
            byte[] raw = Base64.decode(sealed, Base64.DEFAULT);
            Cipher ci = Cipher.getInstance("AES/GCM/NoPadding");
            ci.init(Cipher.DECRYPT_MODE, new SecretKeySpec(Base64.decode(key, Base64.DEFAULT), "AES"),
                    new GCMParameterSpec(128, raw, 0, 12));
            byte[] plain = ci.doFinal(raw, 12, raw.length - 12);
            JSONObject o = new JSONObject(new String(plain, StandardCharsets.UTF_8));
            Map<String, String> out = new HashMap<>();
            for (Iterator<String> it = o.keys(); it.hasNext(); ) {
                String k = it.next();
                out.put(k, o.optString(k));
            }
            return out;
        } catch (Exception e) {
            return null;
        }
    }
}
