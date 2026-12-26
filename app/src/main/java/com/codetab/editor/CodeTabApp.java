package com.codetab.editor;

import android.app.Application;
import android.content.Intent;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;

public class CodeTabApp extends Application {
    public static final String CRASH_FILE = "last_crash.txt";
    private static final String TAG = "CodeTabApp";

    @Override
    public void onCreate() {
        super.onCreate();
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, throwable) -> {
            try {
                StringWriter sw = new StringWriter();
                sw.write("CodeTab v1.0.2 Uncaught Crash\n");
                sw.write("Thread: " + (thread != null ? thread.getName() : "unknown") + "\n\n");
                throwable.printStackTrace(new PrintWriter(sw));
                String text = sw.toString();
                Log.e(TAG, text);
                writeCrash(text);

                Intent intent = new Intent(CodeTabApp.this, CrashActivity.class);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
                intent.putExtra("trace", text);
                startActivity(intent);
            } catch (Throwable ignored) {
                if (prev != null) {
                    prev.uncaughtException(thread, throwable);
                    return;
                }
            }
            android.os.Process.killProcess(android.os.Process.myPid());
            System.exit(2);
        });
    }

    private void writeCrash(String text) {
        try (FileOutputStream out = new FileOutputStream(new File(getFilesDir(), CRASH_FILE), false)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
            out.flush();
        } catch (Throwable ignored) {}
    }
}
