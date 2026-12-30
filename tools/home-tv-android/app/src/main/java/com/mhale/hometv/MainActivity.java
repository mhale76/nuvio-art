package com.mhale.hometv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputType;
import android.text.TextUtils;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

/**
 * Home TV for Android TV and Fire TV: a thin shell.
 *
 * It shows the big-screen pages that the Home TV server on the home network already serves (/tv), full screen, driven
 * by the remote. Everything on screen is the web page, so a change to Home TV shows here with no new app build.
 * The app adds only what a page cannot do on a TV: the Back key, opening other apps (Nuvio, the catch-up services),
 * keeping the screen awake while something plays, and a plain message when the server cannot be reached.
 */
public class MainActivity extends Activity {

    private static final String DEFAULT_URL = "http://192.168.1.29:8412/tv";
    private static final String PREF_URL = "url";
    private static final int BG = 0xFF0C0F14;

    // Asks the page to handle Back. "did": it did something. "top": nothing left to go back from. "none": this page
    // has no such hook (an older Home TV, or a page that is not the big-screen one).
    private static final String JS_BACK = "(function(){try{return typeof window.hometvBack==='function'"
            + "?(window.hometvBack()?'did':'top'):'none'}catch(e){return 'none'}})()";
    // Stops what is playing, so the provider connection is given back when the app leaves the screen.
    private static final String JS_STOP = "(function(){try{if(typeof window.hometvStop==='function'){window.hometvStop();return}"
            + "var v=document.querySelectorAll('video');for(var i=0;i<v.length;i++){v[i].pause()}}catch(e){}})()";
    private static final String JS_PLAYING = "(function(){try{var v=document.querySelectorAll('video');"
            + "for(var i=0;i<v.length;i++){if(!v[i].paused&&!v[i].ended&&v[i].readyState>2)return 1}}catch(e){}return 0})()";

    private final Handler ui = new Handler(Looper.getMainLooper());
    private SharedPreferences prefs;
    private FrameLayout root;
    private WebView web;
    private View fullView;
    private WebChromeClient.CustomViewCallback fullCallback;
    private boolean offline;
    private long lastBack;

    private final Runnable retry = new Runnable() {
        @Override public void run() {
            if (offline) load();
        }
    };

    private final Runnable awake = new Runnable() {
        @Override public void run() {
            if (web != null && !offline) {
                web.evaluateJavascript(JS_PLAYING, r -> {
                    if ("1".equals(r)) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                });
            }
            ui.postDelayed(this, 10000);
        }
    };

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        prefs = getSharedPreferences("hometv", MODE_PRIVATE);

        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        web = new WebView(this);
        web.setBackgroundColor(BG);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " HomeTVApp/" + BuildConfig.VERSION_NAME);

        web.addJavascriptInterface(new Bridge(), "HomeTVApp");

        web.setWebViewClient(new WebViewClient() {
            // Home TV's own pages load here. Anything else (nuvio:, a service's link, YouTube) goes to the app that
            // handles it, and this page stays where it was.
            @SuppressWarnings("deprecation")
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (isHomeTv(url)) return false;
                handOff(url);
                return true;
            }

            // Called for the page itself on every Android version: the server is off, or this TV is off the network.
            @SuppressWarnings("deprecation")
            @Override public void onReceivedError(WebView view, int code, String description, String failingUrl) {
                if (failingUrl != null && isHomeTv(failingUrl)) showOffline();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullView != null) { callback.onCustomViewHidden(); return; }
                fullView = view;
                fullCallback = callback;
                root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
            }

            @Override public void onHideCustomView() {
                leaveFull();
            }
        });

        load();
    }

    private String home() {
        return prefs.getString(PREF_URL, DEFAULT_URL);
    }

    private void load() {
        ui.removeCallbacks(retry);
        offline = false;
        web.loadUrl(home());
        web.requestFocus();
    }

    /** True for an address on the Home TV server itself. */
    private boolean isHomeTv(String url) {
        try {
            Uri a = Uri.parse(url), b = Uri.parse(home());
            String scheme = a.getScheme();
            if (!"http".equals(scheme) && !"https".equals(scheme)) return false;
            return TextUtils.equals(a.getHost(), b.getHost()) && a.getPort() == b.getPort();
        } catch (Exception e) {
            return false;
        }
    }

    /** Gives an address to whichever app on this TV opens it. */
    private void handOff(String url) {
        try {
            Intent i;
            if (url.startsWith("intent:")) {
                i = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
                i.addCategory(Intent.CATEGORY_BROWSABLE);
                i.setComponent(null);
                i.setSelector(null);
            } else {
                i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            }
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Exception e) {
            Toast.makeText(this, "No app on this TV opens that link", Toast.LENGTH_LONG).show();
        }
    }

    private void showOffline() {
        if (offline) return;
        offline = true;
        String at = TextUtils.htmlEncode(home());
        String page = "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width, initial-scale=1'>"
                + "<style>body{margin:0;background:#0C0F14;color:#fff;font:28px sans-serif;display:flex;height:100vh;"
                + "align-items:center;justify-content:center}div{max-width:900px;padding:40px}h1{font-size:44px;margin:0 0 16px}"
                + "p{color:#A3ADBB;margin:0 0 28px;line-height:1.4}button{font:inherit;padding:14px 28px;margin-right:16px;"
                + "border-radius:12px;border:3px solid transparent;background:#1B2130;color:#fff}"
                + "button:focus{border-color:#fff;outline:0}</style>"
                + "<div><h1>Home TV can't be reached</h1><p>Tried " + at + ". Check that this TV is on the home network and "
                + "that Home TV is running. Trying again every 20 seconds.</p>"
                + "<button id=a onclick='HomeTVApp.retry()'>Try again</button>"
                + "<button onclick='HomeTVApp.address()'>Change the address</button></div>"
                + "<script>document.getElementById('a').focus();document.addEventListener('keydown',function(e){"
                + "var b=[].slice.call(document.querySelectorAll('button')),i=b.indexOf(document.activeElement);"
                + "if(e.key==='ArrowRight'&&i<b.length-1)b[i+1].focus();if(e.key==='ArrowLeft'&&i>0)b[i-1].focus()})</script>";
        web.loadDataWithBaseURL(null, page, "text/html", "UTF-8", null);
        web.requestFocus();
        ui.removeCallbacks(retry);
        ui.postDelayed(retry, 20000);
    }

    private void askAddress() {
        final EditText in = new EditText(this);
        in.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        in.setSingleLine(true);
        in.setText(home());
        new AlertDialog.Builder(this)
                .setTitle("Home TV address")
                .setMessage("Where Home TV is on your network. It ends in /tv.")
                .setView(in)
                .setPositiveButton("Save", (d, w) -> {
                    String u = in.getText().toString().trim();
                    if (u.isEmpty()) return;
                    if (!u.startsWith("http://") && !u.startsWith("https://")) u = "http://" + u;
                    prefs.edit().putString(PREF_URL, u).apply();
                    load();
                })
                .setNeutralButton("Use the usual one", (d, w) -> {
                    prefs.edit().remove(PREF_URL).apply();
                    load();
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    private void leaveFull() {
        if (fullView == null) return;
        root.removeView(fullView);
        fullView = null;
        web.setVisibility(View.VISIBLE);
        web.requestFocus();
        if (fullCallback != null) fullCallback.onCustomViewHidden();
        fullCallback = null;
    }

    private void onBack() {
        if (fullView != null) { leaveFull(); return; }
        if (offline) { finish(); return; }
        web.evaluateJavascript(JS_BACK, v -> {
            String r = v == null ? "" : v.replace("\"", "");
            if ("did".equals(r)) return;
            if ("none".equals(r) && web.canGoBack()) { web.goBack(); return; }
            long now = SystemClock.uptimeMillis();
            if (now - lastBack < 2500) {
                finish();
            } else {
                lastBack = now;
                Toast.makeText(this, "Press Back again to leave Home TV", Toast.LENGTH_SHORT).show();
            }
        });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int c = e.getKeyCode();
        if (c == KeyEvent.KEYCODE_BACK) {
            if (e.getAction() == KeyEvent.ACTION_UP && !e.isCanceled()) onBack();
            return true;
        }
        if (c == KeyEvent.KEYCODE_MENU) {                       // the Menu key (Fire TV remote): change the address
            if (e.getAction() == KeyEvent.ACTION_UP) askAddress();
            return true;
        }
        // The remote's OK button reaches the page as Enter, which is what the page listens for.
        if (c == KeyEvent.KEYCODE_DPAD_CENTER || c == KeyEvent.KEYCODE_NUMPAD_ENTER || c == KeyEvent.KEYCODE_BUTTON_A) {
            return super.dispatchKeyEvent(new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(), KeyEvent.KEYCODE_ENTER,
                    e.getRepeatCount(), e.getMetaState(), e.getDeviceId(), e.getScanCode(), e.getFlags(), e.getSource()));
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        ui.removeCallbacks(awake);
        ui.postDelayed(awake, 10000);
        if (offline) ui.postDelayed(retry, 1000);
    }

    @Override
    protected void onPause() {
        ui.removeCallbacks(awake);
        ui.removeCallbacks(retry);
        web.onPause();
        super.onPause();
    }

    // Another app is on screen (Home pressed, or a hand-off to Nuvio or a catch-up app): stop the stream.
    @Override
    protected void onStop() {
        if (!offline) web.evaluateJavascript(JS_STOP, null);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        root.removeAllViews();
        web.destroy();
        super.onDestroy();
    }

    /** What the built-in "can't be reached" page may ask of the app. */
    private class Bridge {
        @JavascriptInterface public void retry() {
            ui.post(MainActivity.this::load);
        }

        @JavascriptInterface public void address() {
            ui.post(MainActivity.this::askAddress);
        }

        @JavascriptInterface public String version() {
            return BuildConfig.VERSION_NAME;
        }
    }
}
