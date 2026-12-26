package ai.arena.arta;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;

public final class MainActivity extends Activity {
    private static final String DEFAULT_SERVER = "https://unlimited313.site/arta-studio";
    private static final String PREFS = "arta_android";
    private static final String PREF_SERVER = "server_url";
    private static final int FILE_REQUEST = 7101;
    private static final int WEB_PERMISSION_REQUEST = 7102;
    private static final int DOWNLOAD_PERMISSION_REQUEST = 7103;

    private final ArrayList<String> pendingWebPermissions = new ArrayList<String>();
    private WebView webView;
    private View loadingView;
    private View errorView;
    private ProgressBar progressBar;
    private TextView errorMessage;
    private PermissionRequest pendingPermissionRequest;
    private String serverUrl;
    private boolean pageFailed;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        Window window = getWindow();
        window.setStatusBarColor(Color.WHITE);
        window.setNavigationBarColor(Color.WHITE);
        int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= 27) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        window.getDecorView().setSystemUiVisibility(flags);

        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        serverUrl = cleanServerUrl(prefs.getString(PREF_SERVER, DEFAULT_SERVER));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        setContentView(root);

        webView = new WebView(this);
        webView.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
        webView.setBackgroundColor(Color.WHITE);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setScrollBarStyle(View.SCROLLBARS_INSIDE_OVERLAY);
        webView.setVisibility(View.INVISIBLE);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    new android.window.OnBackInvokedCallback() {
                        @Override
                        public void onBackInvoked() {
                            handleBack();
                        }
                    });
        }
        configureWebView();
        loadingView = buildLoadingView();
        root.addView(loadingView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        errorView = buildErrorView();
        errorView.setVisibility(View.GONE);
        root.addView(errorView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        if (savedInstanceState == null) {
            loadHome();
        } else {
            webView.restoreState(savedInstanceState);
            showWebView();
        }
    }

    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportMultipleWindows(false);
        settings.setUserAgentString(settings.getUserAgentString() + " Simorgh-Android/2.0");
        WebView.setWebContentsDebuggingEnabled(false);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, false);

        webView.setWebViewClient(new ArtaWebViewClient());
        webView.setWebChromeClient(new ArtaWebChromeClient());
        webView.setDownloadListener(new ArtaDownloadListener());
    }

    private View buildLoadingView() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(Color.WHITE);
        layout.setPadding(dp(32), dp(32), dp(32), dp(32));

        TextView mark = new TextView(this);
        mark.setText("س");
        mark.setTextColor(Color.WHITE);
        mark.setTextSize(42);
        mark.setTypeface(Typeface.create("sans", Typeface.BOLD));
        mark.setGravity(Gravity.CENTER);
        GradientDrawable logo = new GradientDrawable();
        logo.setColor(Color.rgb(5, 5, 5));
        logo.setCornerRadius(dp(20));
        mark.setBackground(logo);
        LinearLayout.LayoutParams markParams = new LinearLayout.LayoutParams(dp(88), dp(88));
        layout.addView(mark, markParams);

        TextView title = new TextView(this);
        title.setText("سیمرغ");
        title.setTextColor(Color.rgb(5, 5, 5));
        title.setTextSize(22);
        title.setLetterSpacing(0f);
        title.setTypeface(Typeface.create("sans", Typeface.BOLD));
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        titleParams.topMargin = dp(22);
        layout.addView(title, titleParams);

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgress(8);
        LinearLayout.LayoutParams progressParams = new LinearLayout.LayoutParams(
                dp(180), ViewGroup.LayoutParams.WRAP_CONTENT);
        progressParams.topMargin = dp(24);
        layout.addView(progressBar, progressParams);

        TextView note = new TextView(this);
        note.setText("در حال اتصال به سیمرغ…");
        note.setTextColor(Color.rgb(100, 100, 100));
        note.setTextSize(13);
        note.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams noteParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        noteParams.topMargin = dp(12);
        layout.addView(note, noteParams);
        return layout;
    }

    private View buildErrorView() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(Color.WHITE);
        layout.setPadding(dp(34), dp(34), dp(34), dp(34));

        TextView title = new TextView(this);
        title.setText("ارتباط با سیمرغ برقرار نشد");
        title.setTextColor(Color.rgb(10, 10, 10));
        title.setTextSize(22);
        title.setTypeface(Typeface.create("sans", Typeface.BOLD));
        title.setGravity(Gravity.CENTER);
        layout.addView(title);

        errorMessage = new TextView(this);
        errorMessage.setText("اتصال اینترنت یا وضعیت سرور را بررسی کن و دوباره تلاش کن.");
        errorMessage.setTextColor(Color.rgb(90, 90, 90));
        errorMessage.setTextSize(14);
        errorMessage.setLineSpacing(0, 1.35f);
        errorMessage.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams messageParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        messageParams.topMargin = dp(14);
        layout.addView(errorMessage, messageParams);

        Button retry = new Button(this);
        retry.setText("تلاش دوباره");
        retry.setTextColor(Color.WHITE);
        retry.setBackgroundColor(Color.rgb(5, 5, 5));
        retry.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                loadHome();
            }
        });
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(50));
        retryParams.topMargin = dp(26);
        layout.addView(retry, retryParams);

        Button settings = new Button(this);
        settings.setText("تنظیم نشانی سرور");
        settings.setTextColor(Color.rgb(5, 5, 5));
        settings.setBackgroundColor(Color.TRANSPARENT);
        settings.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                showServerDialog();
            }
        });
        LinearLayout.LayoutParams settingsParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(48));
        settingsParams.topMargin = dp(6);
        layout.addView(settings, settingsParams);
        return layout;
    }

    private void showServerDialog() {
        final EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setText(serverUrl);
        input.setTextDirection(View.TEXT_DIRECTION_LTR);
        input.setGravity(Gravity.LEFT | Gravity.CENTER_VERTICAL);
        input.setSelectAllOnFocus(true);
        int pad = dp(20);
        input.setPadding(pad, pad / 2, pad, pad / 2);
        final AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle("نشانی سرور سیمرغ")
                .setMessage("نشانی HTTPS سرور را وارد کن؛ مثلاً https://unlimited313.site/arta-studio")
                .setView(input)
                .setPositiveButton("ذخیره و اتصال", null)
                .setNeutralButton("پیش‌فرض", null)
                .setNegativeButton("انصراف", null)
                .create();
        dialog.setOnShowListener(new android.content.DialogInterface.OnShowListener() {
            @Override
            public void onShow(android.content.DialogInterface ignored) {
                dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(new View.OnClickListener() {
                    @Override
                    public void onClick(View view) {
                        String candidate = cleanServerUrl(input.getText().toString());
                        if (!isHttpUrl(candidate)) {
                            input.setError("نشانی باید با http:// یا https:// شروع شود");
                            return;
                        }
                        serverUrl = candidate;
                        getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                                .putString(PREF_SERVER, serverUrl).apply();
                        dialog.dismiss();
                        loadHome();
                    }
                });
                dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(new View.OnClickListener() {
                    @Override
                    public void onClick(View view) {
                        input.setText(DEFAULT_SERVER);
                    }
                });
            }
        });
        dialog.show();
    }

    private void loadHome() {
        pageFailed = false;
        errorView.setVisibility(View.GONE);
        webView.setVisibility(View.INVISIBLE);
        loadingView.setVisibility(View.VISIBLE);
        progressBar.setProgress(5);
        webView.loadUrl(serverUrl);
    }

    private void showWebView() {
        loadingView.setVisibility(View.GONE);
        errorView.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
    }

    private void showError(String detail) {
        pageFailed = true;
        loadingView.setVisibility(View.GONE);
        webView.setVisibility(View.INVISIBLE);
        errorView.setVisibility(View.VISIBLE);
        String safeDetail = detail == null ? "" : detail.trim();
        errorMessage.setText(safeDetail.isEmpty()
                ? "اتصال اینترنت یا وضعیت سرور را بررسی کن و دوباره تلاش کن."
                : safeDetail + "\n\nسرور: " + serverUrl);
    }

    private boolean routeExternal(Uri uri) {
        if (uri == null) return true;
        String scheme = uri.getScheme();
        if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
            String host = uri.getHost();
            String ownHost = Uri.parse(serverUrl).getHost();
            if (host != null && host.equalsIgnoreCase(ownHost)) return false;
            openExternal(uri);
            return true;
        }
        if ("blob".equalsIgnoreCase(scheme) || "data".equalsIgnoreCase(scheme)) return false;
        if ("tel".equalsIgnoreCase(scheme) || "mailto".equalsIgnoreCase(scheme)) {
            openExternal(uri);
            return true;
        }
        Toast.makeText(this, "این پیوند در اپ پشتیبانی نمی‌شود.", Toast.LENGTH_SHORT).show();
        return true;
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException exc) {
            Toast.makeText(this, "برنامه‌ای برای باز کردن این پیوند پیدا نشد.", Toast.LENGTH_SHORT).show();
        }
    }

    private void requestWebPermissions(PermissionRequest request) {
        pendingPermissionRequest = request;
        pendingWebPermissions.clear();
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)
                    && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                pendingWebPermissions.add(Manifest.permission.RECORD_AUDIO);
            }
        }
        if (pendingWebPermissions.isEmpty()) {
            grantWebPermissions();
            return;
        }
        requestPermissions(pendingWebPermissions.toArray(new String[0]), WEB_PERMISSION_REQUEST);
    }

    private void grantWebPermissions() {
        PermissionRequest request = pendingPermissionRequest;
        pendingPermissionRequest = null;
        if (request == null) return;
        ArrayList<String> granted = new ArrayList<String>();
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)
                    && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                granted.add(resource);
            }
        }
        if (granted.isEmpty()) request.deny();
        else request.grant(granted.toArray(new String[0]));
    }

    private void enqueueDownload(String url, String userAgent, String contentDisposition, String mimeType) {
        if (url == null || url.startsWith("blob:") || url.startsWith("data:")) {
            Toast.makeText(this, "برای این فایل، گزینهٔ دانلود را از صفحه استفاده کن.", Toast.LENGTH_LONG).show();
            return;
        }
        try {
            String filename = URLUtil.guessFileName(url, contentDisposition, mimeType);
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            request.setMimeType(mimeType);
            request.addRequestHeader("User-Agent", userAgent);
            String cookies = CookieManager.getInstance().getCookie(url);
            if (cookies != null) request.addRequestHeader("Cookie", cookies);
            request.setTitle(filename);
            request.setDescription("سیمرغ");
            request.setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);
            DownloadManager manager = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            manager.enqueue(request);
            Toast.makeText(this, "دانلود در پوشهٔ Downloads آغاز شد.", Toast.LENGTH_LONG).show();
        } catch (Exception exc) {
            Toast.makeText(this, "دانلود آغاز نشد؛ دوباره تلاش کن.", Toast.LENGTH_LONG).show();
        }
    }

    private void checkDownloadPermission(String url, String userAgent,
                                         String contentDisposition, String mimeType) {
        if (Build.VERSION.SDK_INT <= 28
                && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED) {
            pendingDownload = new String[]{url, userAgent, contentDisposition, mimeType};
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE},
                    DOWNLOAD_PERMISSION_REQUEST);
            return;
        }
        enqueueDownload(url, userAgent, contentDisposition, mimeType);
    }

    private String[] pendingDownload;

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == WEB_PERMISSION_REQUEST) {
            grantWebPermissions();
        } else if (requestCode == DOWNLOAD_PERMISSION_REQUEST && pendingDownload != null) {
            String[] pending = pendingDownload;
            pendingDownload = null;
            boolean granted = grantResults.length > 0
                    && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted) enqueueDownload(pending[0], pending[1], pending[2], pending[3]);
            else Toast.makeText(this, "برای دانلود، اجازهٔ ذخیره‌سازی لازم است.", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_REQUEST) {
            if (filePathCallback != null) {
                Uri[] result = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                if (result != null && data != null) {
                    for (Uri uri : result) {
                        try {
                            getContentResolver().takePersistableUriPermission(
                                    uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        } catch (Exception ignored) {
                        }
                    }
                }
                filePathCallback.onReceiveValue(result);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    private android.webkit.ValueCallback<Uri[]> filePathCallback;

    @Override
    public void onBackPressed() {
        handleBack();
    }

    private void handleBack() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else finish();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private static boolean isHttpUrl(String value) {
        return value.startsWith("https://") || value.startsWith("http://");
    }

    private static String cleanServerUrl(String value) {
        String clean = value == null ? "" : value.trim();
        while (clean.endsWith("/")) clean = clean.substring(0, clean.length() - 1);
        return clean.isEmpty() ? DEFAULT_SERVER : clean;
    }

    private final class ArtaWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (request == null) return false;
            return routeExternal(request.getUrl());
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return routeExternal(Uri.parse(url));
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            pageFailed = false;
            errorView.setVisibility(View.GONE);
            loadingView.setVisibility(View.VISIBLE);
            webView.setVisibility(View.INVISIBLE);
            super.onPageStarted(view, url, favicon);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (pageFailed) showError(null);
            else showWebView();
            super.onPageFinished(view, url);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (Build.VERSION.SDK_INT >= 23 && request != null && request.isForMainFrame()) {
                showError(error == null ? null : String.valueOf(error.getDescription()));
            }
            super.onReceivedError(view, request, error);
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request,
                                        WebResourceResponse response) {
            if (request != null && request.isForMainFrame()
                    && response != null && response.getStatusCode() >= 500) {
                showError("سرور موقتاً در دسترس نیست (HTTP " + response.getStatusCode() + ").");
            }
            super.onReceivedHttpError(view, request, response);
        }

        @Override
        public void onReceivedSslError(WebView view, android.webkit.SslErrorHandler handler,
                                       android.net.http.SslError error) {
            handler.cancel();
            showError("گواهی امن HTTPS سرور معتبر نیست.");
        }
    }

    private final class ArtaWebChromeClient extends WebChromeClient {
        @Override
        public void onProgressChanged(WebView view, int newProgress) {
            if (progressBar != null) progressBar.setProgress(Math.max(3, newProgress));
            super.onProgressChanged(view, newProgress);
        }

        @Override
        public boolean onShowFileChooser(WebView view, android.webkit.ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (filePathCallback != null) filePathCallback.onReceiveValue(null);
            filePathCallback = callback;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                    | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            if (params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            }
            try {
                startActivityForResult(Intent.createChooser(intent, "انتخاب فایل برای سیمرغ"), FILE_REQUEST);
            } catch (ActivityNotFoundException exc) {
                filePathCallback = null;
                callback.onReceiveValue(null);
                Toast.makeText(MainActivity.this, "مدیریت فایل پیدا نشد.", Toast.LENGTH_SHORT).show();
            }
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    requestWebPermissions(request);
                }
            });
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (pendingPermissionRequest == request) pendingPermissionRequest = null;
            super.onPermissionRequestCanceled(request);
        }
    }

    private final class ArtaDownloadListener implements android.webkit.DownloadListener {
        @Override
        public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                    String mimeType, long contentLength) {
            checkDownloadPermission(url, userAgent, contentDisposition, mimeType);
        }
    }
}