package de.rhineworks.camspire;

import android.net.Uri;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Öffnet den gespeicherten CamSpire-Server als Trusted Web Activity (Vollbild, Push, Passkeys). */
public class ServerActivity extends LauncherActivity {
    @Override
    protected Uri getLaunchingUrl() {
        Uri data = getIntent() != null ? getIntent().getData() : null;
        if (data != null && "https".equals(data.getScheme())) return data;
        String s = getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE).getString("server", null);
        if (s != null) return Uri.parse(s + "/?app=android&av=" + Uri.encode(AppUpdate.installedName(this)));
        return super.getLaunchingUrl();
    }
}
