package de.rhineworks.camspire;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Android-App: Adresse des eigenen CamSpire-Servers eintragen, Verbindung prüfen, merken –
 * danach öffnet die App CamSpire direkt im Vollbild (Trusted Web Activity über Chrome).
 */
public class MainActivity extends Activity {
    static final String PREFS = "camspire";
    static final String ACTION_EDIT = "de.rhineworks.camspire.EDIT";

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private EditText urlInput;
    private TextView status;
    private Button connect;
    private LinearLayout serverList;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Notifications.channels(this);
        AppUpdate.backgroundCheck(this);
        PushService.syncToken(this);
        SharedPreferences p = prefs();
        String current = p.getString("server", null);
        boolean edit = ACTION_EDIT.equals(getIntent().getAction());
        if (current != null && !edit) {
            pending = current;
            if (!askNotifications()) open(current);
            return;
        }
        setContentView(R.layout.activity_setup);
        urlInput = findViewById(R.id.url);
        status = findViewById(R.id.status);
        connect = findViewById(R.id.connect);
        serverList = findViewById(R.id.servers);
        if (current != null) urlInput.setText(current);
        connect.setOnClickListener(v -> check(urlInput.getText().toString()));
        urlInput.setOnEditorActionListener((v, id, e) -> {
            if (id == EditorInfo.IME_ACTION_GO) { check(urlInput.getText().toString()); return true; }
            return false;
        });
        renderServers();
    }

    private static final int REQ_NOTIF = 7;
    private String pending;

    /**
     * Android 13+: Ohne eigene Benachrichtigungs-Erlaubnis zeigt Chrome die Meldungen unter „Chrome“ an
     * (und stuft sie u. U. als Spam ein). Mit Erlaubnis erscheinen sie als „CamSpire“.
     * @return true, wenn gefragt wird (open() folgt dann in onRequestPermissionsResult)
     */
    private boolean askNotifications() {
        if (Build.VERSION.SDK_INT < 33) return false;
        if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED) return false;
        if (prefs().getBoolean("notif_asked", false)) return false;
        prefs().edit().putBoolean("notif_asked", true).apply();
        requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTIF);
        return true;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_NOTIF && pending != null) open(pending);
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }

    static String normalize(String raw) {
        String s = raw == null ? "" : raw.trim();
        if (s.isEmpty()) return "";
        if (!s.startsWith("http://") && !s.startsWith("https://")) s = "https://" + s;
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        return s;
    }

    private void setStatus(String text, boolean error) {
        status.setText(text);
        status.setTextColor(error ? Color.parseColor("#F87171") : Color.parseColor("#8A94B0"));
        status.setVisibility(text.isEmpty() ? View.GONE : View.VISIBLE);
    }

    /** Prüft, ob unter der Adresse ein CamSpire-Server antwortet. */
    private void check(String raw) {
        String base = normalize(raw);
        if (base.isEmpty()) { setStatus("Bitte die Adresse deines CamSpire-Servers eintragen.", true); return; }
        connect.setEnabled(false);
        setStatus("Verbinde mit " + base + " …", false);
        io.execute(() -> {
            String error = null;
            String version = "";
            boolean linked = false;
            try {
                JSONObject h = new JSONObject(get(base + "/api/health"));
                if (!h.optBoolean("ok")) throw new Exception("Keine gültige Antwort");
                version = h.optString("version");
                try {
                    linked = get(base + "/.well-known/assetlinks.json").contains(getPackageName());
                } catch (Exception ignored) { }
            } catch (javax.net.ssl.SSLException e) {
                error = "Zertifikat ungültig – CamSpire muss über HTTPS mit gültigem Zertifikat erreichbar sein (z. B. Nginx Proxy Manager + Let's Encrypt).";
            } catch (java.net.UnknownHostException e) {
                error = "Adresse nicht gefunden – Schreibweise prüfen.";
            } catch (java.net.SocketTimeoutException | java.net.ConnectException e) {
                error = "Server nicht erreichbar – läuft CamSpire und ist die Adresse von hier erreichbar?";
            } catch (Exception e) {
                error = "Das ist kein CamSpire-Server (" + e.getMessage() + ").";
            }
            final String err = error, ver = version;
            final boolean ok = linked;
            ui.post(() -> {
                connect.setEnabled(true);
                if (err != null) { setStatus(err, true); return; }
                remember(base);
                pending = base;
                if (askNotifications()) return;      // danach geht es in onRequestPermissionsResult weiter
                if (!ok) {
                    setStatus("Verbunden (CamSpire " + ver + "). Hinweis: Server bitte aktualisieren, sonst erscheint eine Adressleiste.", false);
                    ui.postDelayed(() -> open(base), 2500);
                } else {
                    setStatus("Verbunden mit CamSpire " + ver + " ✓", false);
                    ui.postDelayed(() -> open(base), 400);
                }
            });
        });
    }

    private static String get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(8000);
        c.setRequestProperty("Accept", "application/json");
        int code = c.getResponseCode();
        if (code >= 400) throw new Exception("HTTP " + code);
        StringBuilder sb = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"))) {
            String line;
            while ((line = r.readLine()) != null) sb.append(line);
        }
        return sb.toString();
    }

    private JSONArray servers() {
        try { return new JSONArray(prefs().getString("servers", "[]")); } catch (Exception e) { return new JSONArray(); }
    }

    private void remember(String base) {
        JSONArray list = servers();
        JSONArray out = new JSONArray();
        out.put(base);
        for (int i = 0; i < list.length(); i++) {
            String s = list.optString(i);
            if (!s.equals(base) && out.length() < 8) out.put(s);
        }
        prefs().edit().putString("server", base).putString("servers", out.toString()).apply();
    }

    private void forget(String base) {
        JSONArray list = servers();
        JSONArray out = new JSONArray();
        for (int i = 0; i < list.length(); i++) if (!list.optString(i).equals(base)) out.put(list.optString(i));
        SharedPreferences.Editor e = prefs().edit().putString("servers", out.toString());
        if (base.equals(prefs().getString("server", ""))) e.remove("server");
        e.apply();
        renderServers();
    }

    private void renderServers() {
        serverList.removeAllViews();
        JSONArray list = servers();
        findViewById(R.id.servers_title).setVisibility(list.length() > 0 ? View.VISIBLE : View.GONE);
        for (int i = 0; i < list.length(); i++) {
            final String s = list.optString(i);
            TextView item = new TextView(this);
            item.setText(s.replaceFirst("^https?://", ""));
            item.setTextColor(Color.parseColor("#E6EAF5"));
            item.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
            int pad = dp(14);
            item.setPadding(pad, pad, pad, pad);
            item.setBackgroundResource(R.drawable.bg_item);
            item.setGravity(Gravity.CENTER_VERTICAL);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = dp(8);
            item.setLayoutParams(lp);
            item.setOnClickListener(v -> { urlInput.setText(s); check(s); });
            item.setOnLongClickListener(v -> {
                new android.app.AlertDialog.Builder(this)
                        .setTitle("Server entfernen?")
                        .setMessage(s)
                        .setPositiveButton("Entfernen", (d, w) -> forget(s))
                        .setNegativeButton("Abbrechen", null)
                        .show();
                return true;
            });
            serverList.addView(item);
        }
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void open(String base) {
        Intent i = new Intent(this, ServerActivity.class);
        i.setData(Uri.parse(base + "/?app=android&av=" + Uri.encode(AppUpdate.installedName(this))));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        startActivity(i);
        finish();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        io.shutdownNow();
    }
}
