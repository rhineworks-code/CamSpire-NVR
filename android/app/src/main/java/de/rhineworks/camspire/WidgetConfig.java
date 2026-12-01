package de.rhineworks.camspire;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

/** Kamera für ein neues Widget auswählen. */
public class WidgetConfig extends Activity {
    private int widgetId;
    private LinearLayout list;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setResult(RESULT_CANCELED);
        widgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return; }
        int pad = dp(24);
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(Color.parseColor("#0A0E1A"));
        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(pad, dp(48), pad, pad);
        sv.addView(list);
        setContentView(sv);
        title("Kamera fürs Widget");
        String[] dev = Net.device(this);
        if (dev == null) {
            text("Das Widget nutzt die Kopplung der Benachrichtigungen. Bitte zuerst in der App unter Mein Konto → "
                    + "Benachrichtigungen „Auf diesem Gerät aktivieren“ tippen.");
            return;
        }
        text("lädt …");
        new Thread(() -> {
            try {
                JSONArray cams = new JSONObject(new String(Net.get(dev[0] + "/api/app/cameras", 200_000, dev[1]), "UTF-8"))
                        .getJSONArray("cameras");
                runOnUiThread(() -> show(cams));
            } catch (Exception e) {
                runOnUiThread(() -> text("Server nicht erreichbar: " + e.getMessage()));
            }
        }).start();
    }

    private void show(JSONArray cams) {
        list.removeViews(1, list.getChildCount() - 1);
        if (cams.length() == 0) { text("Keine Kameras freigegeben."); return; }
        for (int i = 0; i < cams.length(); i++) {
            JSONObject c = cams.optJSONObject(i);
            Button b = new Button(this);
            b.setText(c.optString("name"));
            b.setAllCaps(false);
            b.setTextColor(Color.parseColor("#E6EAF5"));
            b.setBackgroundResource(R.drawable.bg_item);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, dp(54));
            lp.topMargin = dp(10);
            b.setOnClickListener(v -> pick(c.optString("id"), c.optString("name")));
            list.addView(b, lp);
        }
    }

    private void pick(String cam, String name) {
        CamWidget.prefs(this).edit().putString("widget_cam_" + widgetId, cam).putString("widget_name_" + widgetId, name).apply();
        AppWidgetManager mgr = AppWidgetManager.getInstance(this);
        new Thread(() -> CamWidget.update(getApplicationContext(), mgr, widgetId)).start();
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        finish();
    }

    private void title(String s) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextColor(Color.parseColor("#E6EAF5"));
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 24);
        t.setTypeface(null, android.graphics.Typeface.BOLD);
        list.addView(t);
    }

    private void text(String s) {
        if (list.getChildCount() > 1) list.removeViews(1, list.getChildCount() - 1);
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextColor(Color.parseColor("#8A94B0"));
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        t.setPadding(0, dp(12), 0, 0);
        list.addView(t);
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density);
    }
}
