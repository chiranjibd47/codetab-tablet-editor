package com.codetab.editor;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.res.AssetManager;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Log;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends Activity {

    private static final String TAG = "CodeTab";
    private static final String VIRTUAL_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + VIRTUAL_HOST + "/assets/www/index.html";
    private static final int REQ_OPEN_FILE = 1001;
    private static final int REQ_SAVE_FILE = 1002;
    private static final String WORKSPACE_FILE = "codetab_workspace.json";
    private static final String SETTINGS_FILE = "codetab_settings.json";

    private FrameLayout rootLayout;
    private TextView bootLabel;
    private WebView webView;
    private boolean pageReady = false;
    private String pendingExportContent = null;
    private String pendingOpenName = null;
    private String pendingOpenContent = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        try {
            rootLayout = new FrameLayout(this);
            rootLayout.setBackgroundColor(Color.parseColor("#181818"));
            rootLayout.setLayoutParams(new ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));

            bootLabel = new TextView(this);
            bootLabel.setText("Starting CodeTab v2.0.0...");
            bootLabel.setTextColor(Color.parseColor("#9DA0A6"));
            bootLabel.setTextSize(15);
            bootLabel.setGravity(Gravity.CENTER);
            rootLayout.addView(bootLabel, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                rootLayout.setOnApplyWindowInsetsListener((view, insets) -> {
                    try {
                        Insets bars = insets.getInsets(
                                WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                        );
                        Insets ime = insets.getInsets(WindowInsets.Type.ime());
                        int bottom = Math.max(bars.bottom, ime.bottom);
                        view.setPadding(bars.left, bars.top, bars.right, bottom);
                    } catch (Throwable ignored) {}
                    return insets;
                });
            } else {
                rootLayout.setFitsSystemWindows(true);
            }

            setContentView(rootLayout);
            handleIncomingIntent(getIntent());

            rootLayout.post(() -> {
                applySystemBars(true);
                initWebViewSafely();
            });
        } catch (Throwable t) {
            Log.e(TAG, "Fatal onCreate error", t);
            showStartupErrorScreen(t);
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void initWebViewSafely() {
        try {
            webView = new WebView(this);
            webView.setBackgroundColor(Color.parseColor("#181818"));
            webView.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));

            WebSettings settings = webView.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            settings.setSupportZoom(false);
            settings.setBuiltInZoomControls(false);
            settings.setDisplayZoomControls(false);
            settings.setUseWideViewPort(true);
            settings.setLoadWithOverviewMode(false);
            settings.setMediaPlaybackRequiresUserGesture(true);
            settings.setCacheMode(WebSettings.LOAD_DEFAULT);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            try {
                CookieManager cm = CookieManager.getInstance();
                cm.setAcceptCookie(true);
                cm.setAcceptThirdPartyCookies(webView, true);
            } catch (Throwable ignored) {}

            webView.addJavascriptInterface(new CodeTabBridge(this), "AndroidBridge");
            webView.setWebChromeClient(new WebChromeClient() {
                @Override
                public boolean onConsoleMessage(ConsoleMessage cm) {
                    if (cm != null) {
                        Log.d(TAG, "JS [" + cm.messageLevel() + "] " + cm.message() + " @" + cm.lineNumber());
                    }
                    return super.onConsoleMessage(cm);
                }
            });
            webView.setWebViewClient(new AssetWebViewClient(getAssets()));

            rootLayout.addView(webView);
            if (bootLabel != null) {
                rootLayout.removeView(bootLabel);
                bootLabel = null;
            }
            webView.loadUrl(START_URL);
        } catch (Throwable t) {
            Log.e(TAG, "WebView init failed", t);
            showStartupErrorScreen(t);
        }
    }

    private void showStartupErrorScreen(Throwable t) {
        try {
            StringWriter sw = new StringWriter();
            sw.write("CodeTab v1.0.2 Startup Error\n\n");
            t.printStackTrace(new PrintWriter(sw));
            final String trace = sw.toString();

            LinearLayout box = new LinearLayout(this);
            box.setOrientation(LinearLayout.VERTICAL);
            box.setBackgroundColor(Color.parseColor("#181818"));
            int pad = (int) (20 * getResources().getDisplayMetrics().density);
            box.setPadding(pad, pad * 2, pad, pad);

            TextView title = new TextView(this);
            title.setText("CodeTab hit a startup error");
            title.setTextColor(Color.parseColor("#F85149"));
            title.setTextSize(18);
            title.setTypeface(Typeface.DEFAULT_BOLD);
            box.addView(title);

            Button copyBtn = new Button(this);
            copyBtn.setText("Copy Error Details");
            copyBtn.setOnClickListener(v -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("CodeTab Error", trace));
                    Toast.makeText(this, "Copied error details", Toast.LENGTH_SHORT).show();
                }
            });
            box.addView(copyBtn);

            ScrollView scroll = new ScrollView(this);
            TextView detail = new TextView(this);
            detail.setText(trace);
            detail.setTextColor(Color.parseColor("#E6EDF3"));
            detail.setTextSize(11);
            detail.setTypeface(Typeface.MONOSPACE);
            detail.setTextIsSelectable(true);
            scroll.addView(detail);
            box.addView(scroll, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f
            ));

            setContentView(box);
        } catch (Throwable ignored) {}
    }

    private void showRendererGoneView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.parseColor("#181818"));
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad, pad, pad);

        TextView msg = new TextView(this);
        msg.setText("WebView renderer stopped (low memory or GPU reset).");
        msg.setTextColor(Color.parseColor("#D4D4D4"));
        msg.setTextSize(15);
        msg.setGravity(Gravity.CENTER);
        box.addView(msg);

        Button reload = new Button(this);
        reload.setText("Reload CodeTab");
        reload.setOnClickListener(v -> {
            setContentView(rootLayout);
            initWebViewSafely();
        });
        box.addView(reload);

        setContentView(box);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    private void handleIncomingIntent(Intent intent) {
        try {
            if (intent == null) return;
            String action = intent.getAction();
            Uri data = intent.getData();
            if ((Intent.ACTION_VIEW.equals(action) || Intent.ACTION_EDIT.equals(action)) && data != null) {
                readUriAndDispatch(data);
            }
        } catch (Throwable t) {
            Log.w(TAG, "handleIncomingIntent error", t);
        }
    }

    private void readUriAndDispatch(Uri uri) {
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) return;
            String content = readAllUtf8(in);
            String name = queryDisplayName(uri);
            if (name == null || name.trim().isEmpty()) name = "opened_file.txt";
            if (pageReady && webView != null) {
                dispatchFileToWeb(name, content);
            } else {
                pendingOpenName = name;
                pendingOpenContent = content;
            }
        } catch (Throwable e) {
            Toast.makeText(this, "Could not open file: " + e.getMessage(), Toast.LENGTH_SHORT).show();
        }
    }

    private void dispatchFileToWeb(String name, String content) {
        if (webView == null) return;
        String js = "window.onNativeFileOpened && window.onNativeFileOpened("
                + JSONObject.quote(name) + "," + JSONObject.quote(content) + ");";
        webView.post(() -> {
            try {
                if (webView != null) webView.evaluateJavascript(js, null);
            } catch (Throwable ignored) {}
        });
    }

    private void dispatchToastToWeb(String msg) {
        if (webView == null) return;
        String js = "window.onNativeToast && window.onNativeToast(" + JSONObject.quote(msg) + ");";
        webView.post(() -> {
            try {
                if (webView != null) webView.evaluateJavascript(js, null);
            } catch (Throwable ignored) {}
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        try {
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                if (requestCode == REQ_SAVE_FILE) pendingExportContent = null;
                return;
            }
            Uri uri = data.getData();
            if (requestCode == REQ_OPEN_FILE) {
                readUriAndDispatch(uri);
            } else if (requestCode == REQ_SAVE_FILE && pendingExportContent != null) {
                try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                    if (out != null) {
                        out.write(pendingExportContent.getBytes(StandardCharsets.UTF_8));
                        out.flush();
                        String name = queryDisplayName(uri);
                        dispatchToastToWeb("Saved to device: " + (name != null ? name : "file"));
                    }
                } catch (Throwable e) {
                    dispatchToastToWeb("Export failed: " + e.getMessage());
                } finally {
                    pendingExportContent = null;
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "onActivityResult error", t);
        }
    }

    @SuppressWarnings("deprecation")
    private void applySystemBars(boolean isDark) {
        try {
            Window window = getWindow();
            if (window == null) return;
            View decor = window.peekDecorView();
            if (decor == null) return;

            int bgColor = Color.parseColor(isDark ? "#181818" : "#F3F3F3");
            if (rootLayout != null) rootLayout.setBackgroundColor(bgColor);
            window.setStatusBarColor(bgColor);
            window.setNavigationBarColor(bgColor);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                WindowInsetsController controller = decor.getWindowInsetsController();
                if (controller != null) {
                    int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                            | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    controller.setSystemBarsAppearance(isDark ? 0 : mask, mask);
                }
            } else {
                int flags = decor.getSystemUiVisibility();
                if (isDark) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                else flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                decor.setSystemUiVisibility(flags);
            }
        } catch (Throwable t) {
            Log.w(TAG, "applySystemBars skipped: " + t.getMessage());
        }
    }

    private String queryDisplayName(Uri uri) {
        String result = null;
        if ("content".equals(uri.getScheme())) {
            try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (idx >= 0) result = cursor.getString(idx);
                }
            } catch (Throwable ignored) {}
        }
        if (result == null) {
            String path = uri.getPath();
            if (path != null) {
                int cut = path.lastIndexOf('/');
                result = cut >= 0 ? path.substring(cut + 1) : path;
            }
        }
        return result;
    }

    private String readInternalFile(String filename) {
        try {
            File file = new File(getFilesDir(), filename);
            if (!file.exists()) return null;
            try (FileInputStream in = new FileInputStream(file)) {
                return readAllUtf8(in);
            }
        } catch (Throwable e) {
            return null;
        }
    }

    private void writeInternalFile(String filename, String content) {
        try {
            File file = new File(getFilesDir(), filename);
            try (FileOutputStream out = new FileOutputStream(file, false)) {
                out.write(content.getBytes(StandardCharsets.UTF_8));
                out.flush();
            }
        } catch (Throwable ignored) {}
    }

    private static String readAllUtf8(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
        return out.toString(StandardCharsets.UTF_8.name());
    }

    private static String guessMimeType(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".ttf")) return "font/ttf";
        if (lower.endsWith(".ts")) return "text/plain";
        return "application/octet-stream";
    }

    public final class AssetWebViewClient extends WebViewClient {
        private final AssetManager assets;

        AssetWebViewClient(AssetManager assets) {
            this.assets = assets;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            try {
                if (request == null) return null;
                Uri url = request.getUrl();
                if (url == null || !VIRTUAL_HOST.equalsIgnoreCase(url.getHost())) {
                    return super.shouldInterceptRequest(view, request);
                }
                String path = url.getPath();
                if (path == null || !path.startsWith("/assets/")) return null;
                String assetPath = path.substring("/assets/".length());
                if (assetPath.contains("..")) {
                    return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", null, null);
                }
                InputStream stream = assets.open(assetPath);
                Map<String, String> headers = new HashMap<>();
                headers.put("Access-Control-Allow-Origin", "*");
                headers.put("Cache-Control", "no-cache");
                return new WebResourceResponse(guessMimeType(assetPath), "utf-8", 200, "OK", headers, stream);
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
            } catch (Throwable t) {
                Log.e(TAG, "shouldInterceptRequest error", t);
                return new WebResourceResponse("text/plain", "utf-8", 500, "Error", null, null);
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            try {
                pageReady = true;
                if (pendingOpenName != null && pendingOpenContent != null) {
                    dispatchFileToWeb(pendingOpenName, pendingOpenContent);
                    pendingOpenName = null;
                    pendingOpenContent = null;
                }
            } catch (Throwable t) {
                Log.w(TAG, "onPageFinished error", t);
            }
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            Log.e(TAG, "WebView render process gone");
            runOnUiThread(() -> {
                try {
                    if (webView != null) {
                        if (rootLayout != null) rootLayout.removeView(webView);
                        webView.destroy();
                        webView = null;
                    }
                    showRendererGoneView();
                } catch (Throwable ignored) {}
            });
            return true;
        }
    }

    public static final class CodeTabBridge {
        private final MainActivity activity;

        public CodeTabBridge(MainActivity activity) {
            this.activity = activity;
        }

        @JavascriptInterface
        public String loadWorkspace() {
            try { return activity.readInternalFile(WORKSPACE_FILE); }
            catch (Throwable t) { return null; }
        }

        @JavascriptInterface
        public void saveWorkspace(String json) {
            try { if (json != null) activity.writeInternalFile(WORKSPACE_FILE, json); }
            catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public String loadSettings() {
            try { return activity.readInternalFile(SETTINGS_FILE); }
            catch (Throwable t) { return null; }
        }

        @JavascriptInterface
        public void saveSettings(String json) {
            try { if (json != null) activity.writeInternalFile(SETTINGS_FILE, json); }
            catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void openDeviceFile() {
            activity.runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    activity.startActivityForResult(intent, REQ_OPEN_FILE);
                } catch (Throwable e) {
                    Toast.makeText(activity, "No file picker available", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void saveDeviceFile(String suggestedName, String content) {
            activity.pendingExportContent = content;
            activity.runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("text/plain");
                    intent.putExtra(Intent.EXTRA_TITLE, suggestedName != null ? suggestedName : "code.txt");
                    activity.startActivityForResult(intent, REQ_SAVE_FILE);
                } catch (Throwable e) {
                    activity.pendingExportContent = null;
                    Toast.makeText(activity, "Could not open save dialog", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void hapticTick() {
            activity.runOnUiThread(() -> {
                try {
                    if (activity.webView != null) {
                        activity.webView.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                    }
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface
        public void setSystemBarTheme(boolean isDark) {
            activity.runOnUiThread(() -> activity.applySystemBars(isDark));
        }

        @JavascriptInterface
        public String remoteRequest(String method, String urlStr, String token, String bodyJson) {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod(method);
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(25000);
                conn.setDoInput(true);
                if (token != null && !token.isEmpty()) {
                    conn.setRequestProperty("Authorization", "Bearer " + token);
                }
                if (bodyJson != null && !bodyJson.isEmpty()
                        && ("POST".equals(method) || "PUT".equals(method) || "PATCH".equals(method))) {
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                    byte[] payload = bodyJson.getBytes(StandardCharsets.UTF_8);
                    try (OutputStream out = conn.getOutputStream()) {
                        out.write(payload);
                        out.flush();
                    }
                }
                int code = conn.getResponseCode();
                InputStream is = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
                String respBody = is != null ? readAllUtf8(is) : "";
                JSONObject res = new JSONObject();
                res.put("status", code);
                res.put("body", respBody);
                return res.toString();
            } catch (Throwable t) {
                try {
                    JSONObject err = new JSONObject();
                    err.put("status", 0);
                    err.put("error", t.getMessage() != null ? t.getMessage() : t.toString());
                    return err.toString();
                } catch (Throwable ignored) {
                    return "{\"status\":0,\"error\":\"request failed\"}";
                }
            } finally {
                if (conn != null) {
                    try { conn.disconnect(); } catch (Throwable ignored) {}
                }
            }
        }
    }

    @Override
    protected void onDestroy() {
        try {
            if (webView != null) {
                webView.destroy();
                webView = null;
            }
        } catch (Throwable ignored) {}
        super.onDestroy();
    }
}
