package de.rhineworks.camspire;

import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

import androidx.annotation.RequiresApi;

import org.json.JSONObject;

/** Schnellkachel im Benachrichtigungsfeld: CamSpire scharf / unscharf schalten. */
@RequiresApi(24)
public class ArmTile extends TileService {
    @Override
    public void onStartListening() {
        refresh(null);
    }

    @Override
    public void onClick() {
        String[] dev = Net.device(this);
        if (dev == null) {
            Intent i = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (Build.VERSION.SDK_INT >= 34) {
                startActivityAndCollapse(android.app.PendingIntent.getActivity(this, 0, i, android.app.PendingIntent.FLAG_IMMUTABLE));
            } else {
                startActivityAndCollapse(i);
            }
            return;
        }
        Tile t = getQsTile();
        if (t != null) { t.setState(Tile.STATE_UNAVAILABLE); setSub(t, "schaltet …"); t.updateTile(); }
        refresh("{\"toggle\":true}");
    }

    private void refresh(String body) {
        String[] dev = Net.device(this);
        Tile t = getQsTile();
        if (t == null) return;
        t.setIcon(Icon.createWithResource(this, R.drawable.ic_shield));
        t.setLabel("CamSpire");
        if (dev == null) {
            t.setState(Tile.STATE_INACTIVE);
            setSub(t, "nicht gekoppelt");
            t.updateTile();
            return;
        }
        new Thread(() -> {
            String sub;
            int state;
            try {
                String raw = body == null ? new String(Net.get(dev[0] + "/api/app/alarm", 100_000, dev[1]), "UTF-8")
                        : Net.post(dev[0] + "/api/app/alarm", body, dev[1]);
                JSONObject o = new JSONObject(raw);
                boolean armed = o.optBoolean("armed", true);
                state = armed ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE;
                sub = (armed ? "Scharf" : "Unscharf") + ("schedule".equals(o.optString("mode")) ? " (Zeitplan)" : "");
                if (!o.optBoolean("can_arm", true)) sub += " · nur Anzeige";
            } catch (Exception e) {
                state = Tile.STATE_UNAVAILABLE;
                sub = "nicht erreichbar";
            }
            final int st = state;
            final String s = sub;
            Tile tile = getQsTile();
            if (tile == null) return;
            tile.setState(st);
            setSub(tile, s);
            tile.updateTile();
        }).start();
    }

    private static void setSub(Tile t, String s) {
        if (Build.VERSION.SDK_INT >= 29) t.setSubtitle(s);
        else t.setLabel("CamSpire: " + s);
    }
}
