package com.codetab.editor;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;

public class CrashActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        String trace = getIntent() != null ? getIntent().getStringExtra("trace") : null;
        if (trace == null || trace.isEmpty()) {
            trace = readSavedCrash();
        }
        if (trace == null || trace.isEmpty()) {
            trace = "No crash details recorded.";
        }
        final String finalTrace = trace;

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundColor(Color.parseColor("#181818"));
        int pad = (int) (18 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad * 2, pad, pad);

        TextView title = new TextView(this);
        title.setText("CodeTab v1.0.2 — Crash Report");
        title.setTextColor(Color.parseColor("#F85149"));
        title.setTextSize(18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        box.addView(title);

        TextView info = new TextView(this);
        info.setText("Tap Copy Error and share it so this can be fixed immediately.");
        info.setTextColor(Color.parseColor("#D4D4D4"));
        info.setTextSize(13);
        info.setPadding(0, pad / 2, 0, pad / 2);
        box.addView(info);

        LinearLayout buttons = new LinearLayout(this);
        buttons.setOrientation(LinearLayout.HORIZONTAL);

        Button copy = new Button(this);
        copy.setText("Copy Error");
        copy.setOnClickListener(v -> {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                cm.setPrimaryClip(ClipData.newPlainText("CodeTab Crash", finalTrace));
                Toast.makeText(this, "Copied crash report", Toast.LENGTH_SHORT).show();
            }
        });
        buttons.addView(copy);

        Button retry = new Button(this);
        retry.setText("Retry");
        retry.setOnClickListener(v -> {
            Intent i = new Intent(this, MainActivity.class);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            startActivity(i);
            finish();
        });
        buttons.addView(retry);
        box.addView(buttons);

        ScrollView scroll = new ScrollView(this);
        scroll.setPadding(0, pad / 2, 0, 0);
        TextView detail = new TextView(this);
        detail.setText(finalTrace);
        detail.setTextColor(Color.parseColor("#E6EDF3"));
        detail.setTextSize(11);
        detail.setTypeface(Typeface.MONOSPACE);
        detail.setTextIsSelectable(true);
        scroll.addView(detail);
        box.addView(scroll, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f
        ));

        setContentView(box);
    }

    private String readSavedCrash() {
        File file = new File(getFilesDir(), CodeTabApp.CRASH_FILE);
        if (!file.exists()) return null;
        try (FileInputStream in = new FileInputStream(file)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        } catch (Throwable ignored) {
            return null;
        }
    }
}
