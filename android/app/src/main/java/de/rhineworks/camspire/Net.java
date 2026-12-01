package de.rhineworks.camspire;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Kleine HTTP-Hilfen (Hintergrund-Threads). */
final class Net {
    private Net() { }

    /** Gekoppeltes Gerät (Push-Kopplung): Server-Adresse und Anmeldung – oder null. */
    static String[] device(android.content.Context ctx) {
        android.content.SharedPreferences p = ctx.getSharedPreferences(MainActivity.PREFS, android.content.Context.MODE_PRIVATE);
        int id = p.getInt("push_id", 0);
        String secret = p.getString("push_secret", null), server = p.getString("push_server", null);
        if (id == 0 || secret == null || server == null) return null;
        return new String[]{server, id + ":" + secret};
    }

    static String post(String url, String json) throws Exception {
        return post(url, json, null);
    }

    static String post(String url, String json, String device) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        if (device != null) c.setRequestProperty("X-CamSpire-Device", device);
        c.setConnectTimeout(10000);
        c.setReadTimeout(15000);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/json");
        try (OutputStream o = c.getOutputStream()) {
            o.write((json == null ? "{}" : json).getBytes(StandardCharsets.UTF_8));
        }
        int code = c.getResponseCode();
        String body = read(code >= 400 ? c.getErrorStream() : c.getInputStream());
        if (code >= 400) {
            String msg = body;
            try { msg = new org.json.JSONObject(body).optString("detail", body); } catch (Exception ignored) { }
            throw new Exception(msg.isEmpty() ? "HTTP " + code : msg);
        }
        return body;
    }

    static byte[] get(String url, int maxBytes) throws Exception {
        return get(url, maxBytes, null);
    }

    static byte[] get(String url, int maxBytes, String device) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(6000);
        c.setReadTimeout(8000);
        if (device != null) c.setRequestProperty("X-CamSpire-Device", device);
        if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
        try (InputStream in = c.getInputStream()) {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > maxBytes) break;
            }
            return out.toByteArray();
        }
    }

    private static String read(InputStream in) throws Exception {
        if (in == null) return "";
        StringBuilder sb = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) sb.append(line);
        }
        return sb.toString();
    }
}
