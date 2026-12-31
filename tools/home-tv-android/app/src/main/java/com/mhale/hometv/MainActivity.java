package com.mhale.hometv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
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
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Home TV for Android TV and Fire TV: a thin shell.
 *
 * It shows the big-screen pages that the Home TV server on the home network already serves (/tv), full screen, driven
 * by the remote. Everything on screen is the web page, so a change to Home TV shows here with no new app build.
 * The app adds only what a page cannot do on a TV: the Back key, opening other apps (Nuvio, the catch-up services),
 * keeping the screen awake while something plays, and a plain message when the server cannot be reached.
 *
 * It tells the Home TV server what it finds on this TV (which apps are installed, which of them say they open a
 * service's links) and what happened each time a link was handed over. That is read back at /api/app/log on the
 * server, so a hand-off that fails can be put right from the facts. Nothing is sent anywhere else.
 */
public class MainActivity extends Activity {

    private static final String DEFAULT_URL = "http://192.168.1.29:8412/tv";
    private static final String PREF_URL = "url";
    private static final int BG = 0xFF0C0F14;

    // A service's web address, and how its app is named on a TV (matched against the names of the installed apps,
    // lower case, as a whole name). The link is offered to that app when no app claims the link by itself.
    private static final String[][] SERVICE_APPS = {
            {"bbc.co.uk", ".*iplayer.*"},
            {"itv.com", "itvx.*|itv hub.*|itv"},
            {"channel4.com", "channel 4.*|all 4"},
            {"channel5.com", "my5|5|channel 5"},
            {"my5.tv", "my5|5|channel 5"},
            {"u.co.uk", "u|uktv play"},
            {"netflix.com", "netflix.*"},
            {"primevideo.com", ".*prime video.*"},
            {"amazon.co.uk", ".*prime video.*"},
            {"disneyplus.com", "disney.*"},
            {"youtube.com", "youtube"},
            {"youtu.be", "youtube"},
            {"nowtv.com", "now|now tv"},
            {"sky.com", "sky go|sky"},
    };
    // Links tried against the installed apps once at the start, only to learn which app says it opens which kind.
    private static final String[] PROBES = {
            "https://www.bbc.co.uk/iplayer/episode/m0035zby", "https://www.bbc.co.uk/iplayer/episodes/b006t0bv", "bbciplayer://www.bbc.co.uk/iplayer/episode/m0035zby",
            "bbc://iplayer/episode/m0035zby", "iplayer://episode/m0035zby",
            "https://www.itv.com/watch/coronation-street/1a3bfb", "itvx://watch/1a3bfb",
            "https://www.channel4.com/programmes/gogglebox", "all4://programmes/gogglebox",
            "https://www.channel5.com/show/all-creatures-great-and-small", "my5://show/all-creatures-great-and-small",
            "https://www.netflix.com/title/80057281", "netflix://title/80057281", "nflx://www.netflix.com/title/80057281",
            "https://www.primevideo.com/detail/0QX2JPFI4YX3GDUMJH2DAHMLCO", "https://app.primevideo.com/detail?gti=amzn1.dv.gti.0", "https://watch.amazon.co.uk/detail?gti=amzn1.dv.gti.0",
            "https://www.disneyplus.com/series/x/1", "disneyplus://series/1",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "vnd.youtube:dQw4w9WgXcQ",
            "https://www.nowtv.com/watch/x", "https://u.co.uk/shows/x", "https://example.com/", "nuvio://series/tt0081912",
    };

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
    private LivePlayer live;          // the app's own player for live TV, drawn behind the page
    private View fullView;
    private WebChromeClient.CustomViewCallback fullCallback;
    private boolean offline;
    private boolean reported;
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
                    if ("1".equals(r) || (live != null && live.active())) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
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

        // The app's own player. Its picture sits behind the page; what it has to say goes to the page's window.hometvPlayer.
        live = new LivePlayer(this, root, ev -> {
            if (web != null) web.evaluateJavascript("window.hometvPlayer&&window.hometvPlayer(" + ev.toString() + ")", null);
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        // Let the page choose the width it is laid out at (its viewport tag), then fit that to the screen. The page uses
        // this for its text size setting: a narrower layout on the same screen is bigger text.
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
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

            // The same, where Android says which frame is asking: a frame inside the page (a trailer playing over it)
            // loads where it is and is never handed to another app.
            @Override public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                String url = String.valueOf(request.getUrl());
                if (isHomeTv(url)) return false;
                handOff(url);
                return true;
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (!reported && !offline && url != null && isHomeTv(url)) { reported = true; reportStart(); }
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

    /** Gives an address to whichever app on this TV opens it, and tells the server what happened. */
    private void handOff(String url) {
        JSONObject note = new JSONObject();
        JSONArray tried = new JSONArray();
        String opened = "";
        try {
            note.put("kind", "handoff");
            note.put("url", url);
            Uri uri = Uri.parse(url);
            String scheme = String.valueOf(uri.getScheme()).toLowerCase(Locale.ROOT);
            if (url.startsWith("intent:")) {
                Intent i = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
                i.addCategory(Intent.CATEGORY_BROWSABLE);
                i.setComponent(null);
                i.setSelector(null);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
                startActivity(i);
                opened = "intent";
            } else if (!scheme.equals("http") && !scheme.equals("https")) {
                // an app's own kind of link (nuvio: and the like): whichever app owns it
                // Started afresh each time: an app that is already open (Nuvio on an earlier title) otherwise comes
                // back showing what it had, not the title asked for (seen on the Shield, 30 Dec).
                startActivity(new Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
                opened = "own link";
            } else {
                opened = openWebLink(uri, tried);
            }
        } catch (Exception e) {
            tried.put("failed: " + e.getClass().getSimpleName());
        }
        if (opened.isEmpty()) Toast.makeText(this, "No app on this TV opens that link", Toast.LENGTH_LONG).show();
        try {
            note.put("opened", opened);
            note.put("tried", tried);
        } catch (Exception ignored) { }
        report(note);
    }

    /** A web link: an app that claims it, else the service's own app, else a browser. Returns how it was opened, or "". */
    private String openWebLink(Uri uri, JSONArray tried) {
        PackageManager pm = getPackageManager();
        Set<String> browsers = handlers(pm, Uri.parse("https://example.com/"));
        // 1. an app that says it opens this very link (not a browser, not this app)
        for (String pkg : handlers(pm, uri)) {
            if (pkg.equals(getPackageName()) || browsers.contains(pkg)) continue;
            if (start(new Intent(Intent.ACTION_VIEW, uri).setPackage(pkg).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK))) return "link, claimed by " + pkg;
            tried.put("claimed by " + pkg + " but would not start");
        }
        // 2. the service's own app: offer it the link; if it will not take it, open the app at least
        String host = String.valueOf(uri.getHost()).toLowerCase(Locale.ROOT);
        for (String[] rule : SERVICE_APPS) {
            if (!host.equals(rule[0]) && !host.endsWith("." + rule[0])) continue;
            for (Map.Entry<String, String> app : tvApps(pm).entrySet()) {
                if (!app.getValue().toLowerCase(Locale.ROOT).matches(rule[1])) continue;
                String pkg = app.getKey();
                if (start(new Intent(Intent.ACTION_VIEW, uri).setPackage(pkg).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK))) return "link, given to " + pkg;
                tried.put(pkg + " does not take the link");
                // Some TV apps (the Shield's iPlayer) have a screen made for links that they do not announce. Try it by name.
                for (String act : deepLinkScreens(pm, pkg)) {
                    if (start(new Intent(Intent.ACTION_VIEW, uri).setClassName(pkg, act).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK))) return "link, sent to " + act;
                    tried.put(act + " would not start");
                }
                Intent launch = pm.getLeanbackLaunchIntentForPackage(pkg);
                if (launch == null) launch = pm.getLaunchIntentForPackage(pkg);
                if (launch != null && start(launch)) {
                    Toast.makeText(this, app.getValue() + " is open, but it would not go straight to the programme", Toast.LENGTH_LONG).show();
                    return "app only, " + pkg;
                }
                tried.put(pkg + " would not start");
            }
        }
        // 3. a browser, if this TV has a real one (the Downloader app is not one)
        for (String pkg : browsers) {
            if (pkg.equals(getPackageName()) || pkg.equals("com.esaba.downloader")) continue;
            if (start(new Intent(Intent.ACTION_VIEW, uri).setPackage(pkg))) return "browser, " + pkg;
        }
        tried.put("no app and no browser");
        return "";
    }

    private boolean start(Intent i) {
        try {
            startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** The apps that say they open this link, by package name. */
    private Set<String> handlers(PackageManager pm, Uri uri) {
        Set<String> out = new HashSet<>();
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE);
            int all = Build.VERSION.SDK_INT >= 23 ? PackageManager.MATCH_ALL : 0;
            for (ResolveInfo r : pm.queryIntentActivities(i, all)) if (r.activityInfo != null) out.add(r.activityInfo.packageName);
        } catch (Exception ignored) { }
        return out;
    }

    /** An app's screens that other apps may open, by name. With only true, just those whose name says they are for links. */
    private List<String> screens(PackageManager pm, String pkg, boolean linksOnly) {
        List<String> out = new ArrayList<>();
        try {
            PackageInfo pi = pm.getPackageInfo(pkg, PackageManager.GET_ACTIVITIES);
            if (pi.activities != null) for (ActivityInfo a : pi.activities) {
                if (!a.exported || !a.enabled) continue;
                if (!linksOnly || a.name.toLowerCase(Locale.ROOT).contains("deeplink")) out.add(a.name);
            }
        } catch (Exception ignored) { }
        return out;
    }

    private List<String> deepLinkScreens(PackageManager pm, String pkg) {
        return screens(pm, pkg, true);
    }

    /** The apps on this TV's home screen: package name to the name shown. */
    private Map<String, String> tvApps(PackageManager pm) {
        Map<String, String> out = new LinkedHashMap<>();
        for (String cat : new String[]{Intent.CATEGORY_LEANBACK_LAUNCHER, Intent.CATEGORY_LAUNCHER}) {
            try {
                for (ResolveInfo r : pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(cat), 0)) {
                    if (r.activityInfo == null || out.containsKey(r.activityInfo.packageName)) continue;
                    out.put(r.activityInfo.packageName, String.valueOf(r.loadLabel(pm)).trim());
                }
            } catch (Exception ignored) { }
        }
        return out;
    }

    /** Once per start: which TV this is, which apps it has, and which of them say they open each kind of link. */
    private void reportStart() {
        try {
            PackageManager pm = getPackageManager();
            JSONObject note = new JSONObject();
            note.put("kind", "start");
            note.put("app", BuildConfig.VERSION_NAME);
            note.put("android", Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")");
            note.put("device", Build.MANUFACTURER + " " + Build.MODEL);
            note.put("browser", web.getSettings().getUserAgentString());
            JSONArray apps = new JSONArray();
            for (Map.Entry<String, String> a : tvApps(pm).entrySet()) apps.put(a.getValue() + " | " + a.getKey());
            note.put("apps", apps);
            JSONObject probes = new JSONObject();
            for (String link : PROBES) {
                List<String> who = new ArrayList<>(handlers(pm, Uri.parse(link)));
                probes.put(link, new JSONArray(who));
            }
            note.put("opens", probes);
            // for the services' own apps: the screens other apps may open (to find one that takes a link)
            JSONObject acts = new JSONObject();
            for (Map.Entry<String, String> a : tvApps(pm).entrySet()) {
                String name = a.getValue().toLowerCase(Locale.ROOT);
                for (String[] rule : SERVICE_APPS) {
                    if (!name.matches(rule[1]) || acts.has(a.getKey())) continue;
                    acts.put(a.getKey(), new JSONArray(screens(pm, a.getKey(), false)));
                }
            }
            note.put("screens", acts);
            report(note);
        } catch (Exception ignored) { }
    }

    /** Sends a note to the Home TV server (and nowhere else), off the main thread. Losing one does not matter. */
    private void report(final JSONObject note) {
        final String home = home();
        new Thread(() -> {
            try {
                Uri h = Uri.parse(home);
                URL u = new URL(h.getScheme() + "://" + h.getAuthority() + "/api/app/log");
                HttpURLConnection c = (HttpURLConnection) u.openConnection();
                c.setConnectTimeout(4000);
                c.setReadTimeout(4000);
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                byte[] body = note.toString().getBytes("UTF-8");
                try (OutputStream o = c.getOutputStream()) { o.write(body); }
                c.getResponseCode();
                c.disconnect();
            } catch (Exception ignored) { }
        }).start();
    }

    private void keyboard(boolean show) {
        InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        if (imm == null) return;
        if (show) { web.requestFocus(); imm.showSoftInput(web, 0); }
        else imm.hideSoftInputFromWindow(web.getWindowToken(), 0);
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
        keyboard(false);                                        // Back always puts the TV's keyboard away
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
        playerStop();
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        if (live != null) live.release();
        root.removeAllViews();
        web.destroy();
        super.onDestroy();
    }

    // ----- the app's own player, asked for by the page (HomeTVApp.playerLoad and the rest)
    private void playerLoad(String url, String fit) {
        if (live == null || !isHomeTv(url)) {      // only Home TV's own streams
            if (web != null) web.evaluateJavascript("window.hometvPlayer&&window.hometvPlayer({state:'error',code:'not a Home TV stream'})", null);
            return;
        }
        web.setBackgroundColor(Color.TRANSPARENT);  // the page goes see-through where the picture is
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        live.load(url, fit);
    }

    private void playerStop() {
        if (live == null || !live.active()) return;
        live.stop();
        web.setBackgroundColor(BG);
    }

    /** What Home TV's pages, and the built-in "can't be reached" page, may ask of the app. */
    private class Bridge {
        /** Play one of Home TV's streams with the app's own player, behind the page. */
        @JavascriptInterface public void playerLoad(final String url, final String fit) {
            ui.post(() -> MainActivity.this.playerLoad(url, fit));
        }

        @JavascriptInterface public void playerStop() {
            ui.post(MainActivity.this::playerStop);
        }

        @JavascriptInterface public void playerPause(final boolean on) {
            ui.post(() -> { if (live != null) live.pause(on); });
        }

        @JavascriptInterface public void playerFit(final String how) {
            ui.post(() -> { if (live != null) live.fit(how); });
        }

        @JavascriptInterface public void retry() {
            ui.post(MainActivity.this::load);
        }

        @JavascriptInterface public void address() {
            ui.post(MainActivity.this::askAddress);
        }

        @JavascriptInterface public String version() {
            return BuildConfig.VERSION_NAME;
        }

        /** The Search page asks for the TV's keyboard when OK is pressed on its box, and sends it away after. */
        @JavascriptInterface public void keyboard(final boolean show) {
            ui.post(() -> MainActivity.this.keyboard(show));
        }
    }
}
