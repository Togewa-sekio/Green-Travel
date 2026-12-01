package cn.greensteps.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

/** Small online Android client: one trusted website, no JavaScript/native bridge. */
public final class MainActivity extends Activity {
    private static final int SAVE_CSV = 20;
    private static final int GREEN = Color.rgb(33, 120, 91);
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService files = Executors.newSingleThreadExecutor();
    private WebView web;
    private ProgressBar progress;
    private LinearLayout errorPanel;
    private TextView errorMessage;
    private boolean pageFailed;
    private boolean exporting;
    private byte[] pendingCsv;
    private final Runnable pageTimeout = () -> {
        if (web != null && progress.getVisibility() == View.VISIBLE) {
            web.stopLoading();
            showError("页面加载超时，请检查网络后重试。已提交的业务操作请先查询记录确认。");
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(245, 248, 244));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                android.graphics.Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
        });
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setPadding(dp(12), 0, dp(8), 0);
        TextView title = new TextView(this);
        title.setText("绿行 Green Steps");
        title.setTextSize(17);
        title.setTextColor(GREEN);
        toolbar.addView(title, new LinearLayout.LayoutParams(0, dp(48), 1));
        title.setGravity(Gravity.CENTER_VERTICAL);
        Button reload = new Button(this);
        reload.setText("刷新");
        reload.setOnClickListener(v -> new AlertDialog.Builder(this)
            .setMessage("刷新会丢弃尚未提交的输入。若刚才提交结果未知，请刷新后查询记录确认。")
            .setNegativeButton("取消", null).setPositiveButton("刷新", (d, w) -> loadHome()).show());
        toolbar.addView(reload);
        root.addView(toolbar);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        root.addView(progress, new LinearLayout.LayoutParams(-1, dp(3)));
        FrameLayout content = new FrameLayout(this);
        root.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
        web = new WebView(this);
        content.addView(web, new FrameLayout.LayoutParams(-1, -1));
        errorPanel = new LinearLayout(this);
        errorPanel.setOrientation(LinearLayout.VERTICAL);
        errorPanel.setGravity(Gravity.CENTER);
        errorPanel.setPadding(dp(28), dp(20), dp(28), dp(20));
        errorPanel.setBackgroundColor(Color.rgb(245, 248, 244));
        errorMessage = new TextView(this);
        errorMessage.setTextSize(17);
        errorMessage.setGravity(Gravity.CENTER);
        errorPanel.addView(errorMessage);
        Button retry = new Button(this);
        retry.setText("重新连接");
        retry.setOnClickListener(v -> loadHome());
        errorPanel.addView(retry);
        content.addView(errorPanel, new FrameLayout.LayoutParams(-1, -1));
        errorPanel.setVisibility(View.GONE);
        setContentView(root);
        configureWebView();
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::onBackPressed);
        }
        loadHome();
    }

    @SuppressWarnings("deprecation")
    private void configureWebView() {
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setSafeBrowsingEnabled(true);
        settings.setSaveFormData(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setUserAgentString(settings.getUserAgentString() + " GreenStepsAndroid/1.0");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        WebView.setWebContentsDebuggingEnabled(false);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int value) {
                progress.setProgress(value);
                if (value == 100) progress.setVisibility(View.GONE);
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (request.isForMainFrame() && SitePolicy.isExport(url)) {
                    exportCsv(url);
                    return true;
                }
                if (!SitePolicy.allows(url)) {
                    toast("仅允许访问绿行网站，请使用浏览器打开其他链接");
                    return true;
                }
                return false;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String resource = request.getUrl().toString();
                // Login captchas are generated as SVG data images by the existing API.
                boolean captcha = !request.isForMainFrame() && resource.startsWith("data:image/svg+xml;base64,");
                if (!SitePolicy.allows(resource) && !captcha) {
                    return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", null,
                        new ByteArrayInputStream(new byte[0]));
                }
                return null;
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                if (!SitePolicy.allows(url)) { view.stopLoading(); showError("页面地址不在本站范围内。"); return; }
                pageFailed = false;
                progress.setVisibility(View.VISIBLE);
                main.removeCallbacks(pageTimeout);
                main.postDelayed(pageTimeout, 30000);
            }
            @Override public void onPageCommitVisible(WebView view, String url) {
                if (!pageFailed) errorPanel.setVisibility(View.GONE);
            }
            @Override public void onPageFinished(WebView view, String url) {
                main.removeCallbacks(pageTimeout);
                progress.setVisibility(View.GONE);
                CookieManager.getInstance().flush();
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showError("暂时无法连接绿行服务器，请检查Wi-Fi或移动网络后重试。业务数据保存在云端。");
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame()) showError("服务器暂时无法提供页面，请稍后重试。");
            }
            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                showError("无法验证服务器证书，已停止连接。请检查手机日期或联系小组维护者更新应用。");
            }
        });
        web.setDownloadListener((url, userAgent, disposition, mime, length) -> {
            if (SitePolicy.isExport(url)) exportCsv(url);
            else toast("此下载方式暂不支持，请使用网页中的CSV导出入口");
        });
    }

    private void loadHome() {
        pageFailed = false;
        errorPanel.setVisibility(View.GONE);
        web.loadUrl(SitePolicy.HOME);
    }

    private void showError(String text) {
        pageFailed = true;
        main.removeCallbacks(pageTimeout);
        progress.setVisibility(View.GONE);
        errorMessage.setText(text);
        errorPanel.setVisibility(View.VISIBLE);
    }

    private void exportCsv(String url) {
        if (!SitePolicy.isExport(url) || exporting) return;
        exporting = true;
        String cookie = CookieManager.getInstance().getCookie(url);
        toast("正在生成CSV，请稍候选择保存位置");
        files.execute(() -> {
            HttpsURLConnection connection = null;
            try {
                connection = (HttpsURLConnection) new URL(url).openConnection();
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(15000);
                connection.setInstanceFollowRedirects(false);
                connection.setRequestProperty("Accept", "text/csv");
                if (cookie != null) connection.setRequestProperty("Cookie", cookie);
                int status = connection.getResponseCode();
                if (status == 401 || status == 403) throw new java.io.IOException("请先登录并确认导出权限");
                String type = connection.getContentType();
                if (status != 200 || type == null || !type.toLowerCase(java.util.Locale.ROOT).startsWith("text/csv"))
                    throw new java.io.IOException("服务器没有返回CSV，请稍后重试");
                long deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(30);
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                try (InputStream input = connection.getInputStream()) {
                    byte[] block = new byte[8192];
                    for (int size; (size = input.read(block)) != -1;) {
                        if (System.nanoTime() > deadline) throw new java.io.IOException("导出超时，请稍后重试");
                        if (buffer.size() + size > SitePolicy.MAX_EXPORT_BYTES)
                            throw new java.io.IOException("导出文件较大，请使用电脑导出");
                        buffer.write(block, 0, size);
                    }
                }
                byte[] bytes = buffer.toByteArray();
                main.post(() -> chooseSaveLocation(bytes, SitePolicy.exportFileName(url)));
            } catch (Exception error) {
                main.post(() -> { exporting = false; toast(error instanceof javax.net.ssl.SSLException
                    ? "证书校验失败，已停止导出" : (error.getMessage() == null ? "导出失败，请检查网络后重试" : error.getMessage())); });
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    private void chooseSaveLocation(byte[] bytes, String name) {
        if (isFinishing() || isDestroyed()) { exporting = false; return; }
        pendingCsv = bytes;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("text/csv");
        intent.putExtra(Intent.EXTRA_TITLE, name);
        try { startActivityForResult(intent, SAVE_CSV); }
        catch (ActivityNotFoundException error) {
            pendingCsv = null; exporting = false;
            toast("未找到文件保存工具，请使用电脑导出");
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != SAVE_CSV) return;
        byte[] bytes = pendingCsv;
        pendingCsv = null;
        if (resultCode != RESULT_OK || data == null || data.getData() == null || bytes == null) {
            exporting = false;
            toast("已取消保存");
            return;
        }
        Uri target = data.getData();
        files.execute(() -> {
            boolean saved = false;
            try (OutputStream output = getContentResolver().openOutputStream(target, "wt")) {
                if (output == null) throw new java.io.IOException("无法写入文件");
                output.write(bytes);
                saved = true;
            } catch (Exception error) {
                main.post(() -> toast("文件保存失败，请重新导出"));
            } finally {
                boolean result = saved;
                main.post(() -> {
                    exporting = false;
                    if (result) toast("CSV已保存，请妥善保管");
                });
            }
        });
    }

    @Override public void onBackPressed() {
        if (errorPanel.getVisibility() == View.VISIBLE) {
            new AlertDialog.Builder(this).setMessage("退出绿行？")
                .setNegativeButton("取消", null).setPositiveButton("退出", (d,w) -> finish()).show();
        } else {
            web.evaluateJavascript("(function(){var close=document.querySelector('dialog[open] .modal-head button[title=\"关闭\"]');"
                + "if(close){close.click();return true;}var drawer=document.querySelector('.sidebar.open');"
                + "if(drawer){var mask=document.querySelector('.sidebar-mask');if(mask){mask.click();return true;}}return false;})()",
                closed -> {
                    if ("true".equals(closed)) return;
                    if (web.canGoBack()) web.goBack();
                    else new AlertDialog.Builder(this).setMessage("退出绿行？")
                        .setNegativeButton("取消", null).setPositiveButton("退出", (d,w) -> finish()).show();
                });
        }
    }

    @Override protected void onPause() {
        super.onPause();
        if (web != null) { web.onPause(); CookieManager.getInstance().flush(); }
    }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); }
    @Override protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        pendingCsv = null;
        files.shutdownNow();
        if (web != null) { web.stopLoading(); web.destroy(); web = null; }
        super.onDestroy();
    }
    private void toast(String text) { if (!isFinishing() && !isDestroyed()) Toast.makeText(this, text, Toast.LENGTH_LONG).show(); }
    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
}
