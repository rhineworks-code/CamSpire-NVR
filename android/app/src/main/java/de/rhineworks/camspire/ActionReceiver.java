package de.rhineworks.camspire;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

import androidx.core.app.NotificationManagerCompat;

/** Knopf „1 Std. stumm“ in einer Benachrichtigung – ohne die App zu öffnen. */
public class ActionReceiver extends BroadcastReceiver {
    static final String ACTION_MUTE = "de.rhineworks.camspire.MUTE";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!ACTION_MUTE.equals(intent.getAction())) return;
        String url = intent.getStringExtra("url");
        int id = intent.getIntExtra("id", 0);
        NotificationManagerCompat.from(context).cancel(id);
        PendingResult pr = goAsync();
        Context app = context.getApplicationContext();
        new Thread(() -> {
            String msg;
            try {
                Net.post(url, "{}");
                msg = "CamSpire: 1 Stunde stummgeschaltet";
            } catch (Exception e) {
                msg = "Stummschalten fehlgeschlagen: " + e.getMessage();
            }
            final String m = msg;
            new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(app, m, Toast.LENGTH_SHORT).show());
            pr.finish();
        }).start();
    }
}
