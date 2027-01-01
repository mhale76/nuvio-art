package app.tiviate.hometv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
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

import app.tiviate.BuildConfig;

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
 * Home TV's Discover screen: the big-screen page that the Home TV server on the home network serves, shown inside
 * this app. Everything on it is the web page, so a change to Home TV shows here with no new app build.
 *
 * This view adds what the page cannot do by itself: asking the app to play a channel or open one of its screens
 * (through {@link Host}), opening other apps (Nuvio, the catch-up services), the TV's keyboard, and a plain message
 * when the server cannot be reached. It tells the Home TV server what it finds on this TV and what happened each time
 * something was handed over (read back at /api/app/log there). Nothing is sent anywhere else.
 *
 * Ported from the thin Home TV app (tools/home-tv-android), which this app replaces on a TV once it is trusted.
 */
@SuppressLint("ViewConstructor")
public class HomeTvView extends FrameLayout {

    /** What the page may ask of the app around it. Every call arrives on the main thread, except look(). */
    public interface Host {
        /** Play this live channel in the app's own player. */
        void playChannel(String id, String name, int number);
        /** Open one of the app's screens: player, guide, sports, radar, search, recordings, settings. */
        void openScreen(String which);
        /** The app's look, as JSON, for the page to follow. May be called on another thread. */
        String look();
        /** Back at the top of the page (or on the page the app opened it at): go back to the app's screen before this one. */
        void leave();
    }

    private static final String DEFAULT_URL = "http://192.168.1.29:8412/tvw";
    private static final String PREF_URL = "url";
    private static final int BG = 0xFF0C0F14;

    // A service's web address, and how its app is named on a TV (matched against the names of the installed apps,
    // lower case, as a whole name). The link is offered to that app when no app claims the link by itself.
    // An app's own kind of link (its first part), and how that app is named on a TV.
    private static final String[][] OWN_LINKS = {
            {"bbc", ".*iplayer.*"},
            {"bbciplayer", ".*iplayer.*"},
            {"itvx", "itvx.*|itv hub.*|itv"},
            {"itvplayer", "itvx.*|itv hub.*|itv"},
            {"all4", "channel 4.*|all 4"},
            {"my5", "my5|5|channel 5"},
            {"uktvplay", "u|uktv play"},
    };
    // Made-up examples of each kind of link, to ask the catch-up apps which they take (see probe). Nothing is opened.
    private static final String[] PROBE_LINKS = {
            "https://www.bbc.co.uk/iplayer/episode/m0000000/example", "https://www.bbc.co.uk/iplayer/episodes/m0000000/example",
            "bbc://iplayer/browse", "bbc://iplayer/browse/episode/m0000000", "bbc://iplayer/playback/episode/m0000000", "bbc://iplayer/playback",
            "bbciplayer://play/m0000000", "bbciplayer://www.bbc.co.uk/iplayer/episode/m0000000",
            "https://www.itv.com/watch/example/1a1234", "https://www.itv.com/watch/example/1a1234/1a1234a0001", "itvx://watch/example", "itvplayer://freeview_app/play/1_2345_0001.001",
            "https://www.channel4.com/programmes/example", "https://www.channel4.com/programmes/example/on-demand/12345-001", "all4://views/brands?brand=example",
            "https://www.channel5.com/show/example", "https://www.channel5.com/example/season-1/episode-1", "https://www.my5.tv/example/season-1/episode-1", "my5://watch/C5",
            "https://u.co.uk/shows/example/watch-online", "uktvplay://video/ABCD1234",
    };
    private static boolean probed = false;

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

    // Asks the page to handle Back. "did": it did something. "top": nothing left to go back from. "none": this page
    // has no such hook.
    private static final String JS_BACK = "(function(){try{return typeof window.hometvBack==='function'"
            + "?(window.hometvBack()?'did':'top'):'none'}catch(e){return 'none'}})()";
    // True when the page is still on the page the app opened it at, with nothing open over it (%s: that page, quoted).
    private static final String JS_ENTRY = "(function(){try{var p=typeof window.hometvPlain==='function'?window.hometvPlain():true;"
            + "return p&&location.hash===%s?'entry':'no'}catch(e){return 'no'}})()";
    // Stops anything the page itself is playing (a trailer), when the screen is left.
    private static final String JS_STOP = "(function(){try{if(typeof window.hometvStop==='function'){window.hometvStop();return}"
            + "var v=document.querySelectorAll('video');for(var i=0;i<v.length;i++){v[i].pause()}}catch(e){}})()";

    // Kept for as long as its activity lives, so the page is where it was when the screen comes back.
    @SuppressLint("StaticFieldLeak")
    private static HomeTvView kept;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Activity activity;
    private final SharedPreferences prefs;
    private final WebView web;
    private Host host;
    private View fullView;
    private WebChromeClient.CustomViewCallback fullCallback;
    private boolean offline;
    private boolean reported;
    private boolean loaded;         // a Home TV page has finished loading here
    private String entry = "";      // the page (its #... part) the app's own Discover opened this at; Back there leaves
    private static long lastBack;
    private static boolean startSent;
    private int softInput = -1;     // the window's keyboard behaviour before this screen changed it

    private final Runnable retry = new Runnable() {
        @Override public void run() {
            if (offline) load();
        }
    };

    private final Runnable focusWeb = new Runnable() {
        @Override public void run() {
            if (getParent() != null && fullView == null) web.requestFocus();
        }
    };

    /** The one Discover view of this activity: made the first time, then kept, so the page stays where it was. */
    public static HomeTvView obtain(Context context) {
        if (kept == null || kept.getContext() != context) {
            if (kept != null) kept.destroy();
            kept = new HomeTvView(context);
        }
        return kept;
    }

    /** This view, taken out of wherever it was last shown, ready to be shown again. */
    public HomeTvView detached() {
        if (getParent() instanceof ViewGroup) ((ViewGroup) getParent()).removeView(this);
        return this;
    }

    @SuppressLint("SetJavaScriptEnabled")
    private HomeTvView(Context context) {
        super(context);
        activity = context instanceof Activity ? (Activity) context : null;
        prefs = context.getSharedPreferences("hometv", Context.MODE_PRIVATE);
        setBackgroundColor(BG);
        setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        web = new WebView(context);
        web.setBackgroundColor(BG);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        // The page chooses the width it is laid out at (its viewport tag), and that is fitted to the screen.
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setUserAgentString(s.getUserAgentString() + " HomeTVApp/" + BuildConfig.VERSION_NAME + " HomeTVBase");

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
                if (!offline && url != null && isHomeTv(url)) loaded = true;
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
                addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
            }

            @Override public void onHideCustomView() {
                leaveFull();
            }
        });

        load();
    }

    public void setHost(Host h) {
        host = h;
    }

    private void destroy() {
        ui.removeCallbacksAndMessages(null);
        detached();
        removeAllViews();
        web.destroy();
    }

    /** The screen is on show (again): the page takes the remote. */
    public void shown() {
        // The TV's keyboard is drawn over the page and does not squeeze it (a squeezed page re-lays itself out and the
        // keyboard goes away again). The app's own screens get their usual behaviour back in leaving().
        if (activity != null && softInput == -1) {
            softInput = activity.getWindow().getAttributes().softInputMode;
            activity.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING);
        }
        web.onResume();
        ui.removeCallbacks(focusWeb);
        ui.post(focusWeb);
        ui.postDelayed(focusWeb, 300);
        if (offline) { ui.removeCallbacks(retry); ui.postDelayed(retry, 1000); }
    }

    /** The screen is being left for another of the app's screens. */
    public void leaving() {
        ui.removeCallbacks(focusWeb);
        ui.removeCallbacks(retry);
        keyboard(false);
        if (!offline) web.evaluateJavascript(JS_STOP, null);
        leaveFull();
        web.onPause();
        if (activity != null && softInput != -1) {
            activity.getWindow().setSoftInputMode(softInput);
            softInput = -1;
        }
    }

    private String home() {
        return prefs.getString(PREF_URL, DEFAULT_URL);
    }

    private static String homeOf(Context context) {
        return context.getSharedPreferences("hometv", Context.MODE_PRIVATE).getString(PREF_URL, DEFAULT_URL);
    }

    /** The Home TV server's address (no page, no trailing slash), for the app's own screens to ask it for data. */
    public static String base(Context context) {
        try {
            Uri h = Uri.parse(homeOf(context));
            return h.getScheme() + "://" + h.getAuthority();
        } catch (Exception e) {
            return "http://192.168.1.29:8412";
        }
    }

    private void load() {
        ui.removeCallbacks(retry);
        offline = false;
        loaded = false;
        web.loadUrl(home() + entry);       // the page the app's Discover opened it at, if it was opened at one
        ui.post(focusWeb);
    }

    /** Opens one page of Home TV (its #... part: a title, a programme). Back on that page leaves this screen. */
    public void openPage(String hash) {
        if (hash == null || !hash.startsWith("#")) return;
        entry = hash;
        ui.removeCallbacks(retry);
        if (loaded && !offline) {
            web.evaluateJavascript("location.hash=" + JSONObject.quote(hash), null);
        } else {
            offline = false;
            loaded = false;
            web.loadUrl(home() + hash);
        }
    }

    /** Opened from the menu, not at a page: if it was left on a page the app opened, it goes back to its own home. */
    public void openHome() {
        if (entry.isEmpty()) return;
        entry = "";
        if (loaded && !offline) web.evaluateJavascript("location.replace('#/home')", null);
    }

    /** Gives a link (another app's, or a service's web link) to whichever app on this TV opens it. */
    public void openLink(String url) {
        if (url == null || url.isEmpty()) return;
        handOff(url);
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

    private void say(String text) {
        Toast.makeText(getContext(), text, Toast.LENGTH_LONG).show();
    }

    /** A short message on screen, from any thread. */
    public void tell(final String text) {
        ui.post(() -> say(text));
    }

    /** The same, for the app's own screens. */
    public static void tell(final Context context, final String text) {
        new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(context, text, Toast.LENGTH_LONG).show());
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
                getContext().startActivity(i);
                opened = "intent";
            } else if (!scheme.equals("http") && !scheme.equals("https")) {
                // An app's own kind of link (nuvio: and the like): whichever app owns it. Started afresh each time: an
                // app that is already open (Nuvio on an earlier title) otherwise comes back showing what it had.
                try {
                    getContext().startActivity(new Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
                    opened = "own link";
                } catch (android.content.ActivityNotFoundException none) {
                    // No app says it takes it. Some TV apps take their links only on a screen they do not announce
                    // (the Shield's iPlayer, 1 Jan 2027): the service's own app is offered it there, by name.
                    tried.put("no app claims it");
                    opened = sendOwnLink(uri, scheme, tried);
                }
            } else {
                opened = openWebLink(uri, tried);
            }
        } catch (Exception e) {
            tried.put("failed: " + e.getClass().getSimpleName());
        }
        if (opened.isEmpty()) say("No app on this TV opens that link");
        try {
            note.put("opened", opened);
            note.put("tried", tried);
        } catch (Exception ignored) { }
        report(note);
    }

    /** A web link: an app that claims it, else the service's own app, else a browser. Returns how it was opened, or "". */
    private String openWebLink(Uri uri, JSONArray tried) {
        PackageManager pm = getContext().getPackageManager();
        String me = getContext().getPackageName();
        Set<String> browsers = handlers(pm, Uri.parse("https://example.com/"));
        // 1. an app that says it opens this very link (not a browser, not this app)
        for (String pkg : handlers(pm, uri)) {
            if (pkg.equals(me) || browsers.contains(pkg)) continue;
            if (start(new Intent(Intent.ACTION_VIEW, uri).setPackage(pkg).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK))) return "link, claimed by " + pkg;
            tried.put("claimed by " + pkg + " but would not start");
        }
        // 2. the service's own app: offer it the link; if it will not take it, open the app at least
        String site = String.valueOf(uri.getHost()).toLowerCase(Locale.ROOT);
        for (String[] rule : SERVICE_APPS) {
            if (!site.equals(rule[0]) && !site.endsWith("." + rule[0])) continue;
            for (Map.Entry<String, String> entry : tvApps(pm).entrySet()) {
                if (!entry.getValue().toLowerCase(Locale.ROOT).matches(rule[1])) continue;
                String pkg = entry.getKey();
                if (start(new Intent(Intent.ACTION_VIEW, uri).setPackage(pkg).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK))) return "link, given to " + pkg;
                tried.put(pkg + " does not take the link");
                // Some TV apps have a screen made for links that they do not announce. Try it by name.
                for (String act : screens(pm, pkg, true)) {
                    if (start(new Intent(Intent.ACTION_VIEW, uri).setClassName(pkg, act).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK))) return "link, sent to " + act;
                    tried.put(act + " would not start");
                }
                Intent launch = pm.getLeanbackLaunchIntentForPackage(pkg);
                if (launch == null) launch = pm.getLaunchIntentForPackage(pkg);
                if (launch != null && start(launch)) {
                    say(entry.getValue() + " is open, but it would not go straight to the programme");
                    return "app only, " + pkg;
                }
                tried.put(pkg + " would not start");
            }
        }
        // 3. a browser, if this TV has a real one (the Downloader app is not one)
        for (String pkg : browsers) {
            if (pkg.equals(me) || pkg.equals("com.esaba.downloader")) continue;
            if (start(new Intent(Intent.ACTION_VIEW, uri).setPackage(pkg))) return "browser, " + pkg;
        }
        tried.put("no app and no browser");
        return "";
    }

    /** An app's own kind of link that no app claims: given to that service's app, on the screen that matches it or its link screen. */
    private String sendOwnLink(Uri uri, String scheme, JSONArray tried) {
        PackageManager pm = getContext().getPackageManager();
        for (String[] rule : OWN_LINKS) {
            if (!scheme.equals(rule[0])) continue;
            for (Map.Entry<String, String> entry : tvApps(pm).entrySet()) {
                if (!entry.getValue().toLowerCase(Locale.ROOT).matches(rule[1])) continue;
                String pkg = entry.getKey();
                List<String> acts = new ArrayList<>(takers(pm, pkg, uri));
                for (String act : screens(pm, pkg, true)) if (!acts.contains(act)) acts.add(act);
                for (String act : acts) {
                    if (start(new Intent(Intent.ACTION_VIEW, uri).setClassName(pkg, act).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK))) return "own link, sent to " + act;
                    tried.put(act + " would not start");
                }
                tried.put(pkg + " has no screen for it");
            }
        }
        return "";
    }

    /** The screens of one app whose declared links match this one, whether or not the app lets others start them that way. */
    private static List<String> takers(PackageManager pm, String pkg, Uri uri) {
        List<String> out = new ArrayList<>();
        try {
            for (ResolveInfo r : pm.queryIntentActivities(new Intent(Intent.ACTION_VIEW, uri).setPackage(pkg), PackageManager.MATCH_ALL)) {
                if (r.activityInfo != null && r.activityInfo.exported && !out.contains(r.activityInfo.name)) out.add(r.activityInfo.name);
            }
        } catch (Exception ignored) { }
        return out;
    }

    /**
     * Once per start: for each catch-up app on this TV, which of its screens can be started from outside, and which kinds
     * of link each says it takes. Sent to the Home TV server as a note, so link forms need not be guessed. Nothing is opened.
     */
    private static void probe(final Context context) {
        if (probed) return;
        probed = true;
        final String home = homeOf(context);
        new Thread(() -> {
            try {
                PackageManager pm = context.getPackageManager();
                JSONObject note = new JSONObject();
                note.put("kind", "probe");
                note.put("base", true);
                note.put("device", Build.MANUFACTURER + " " + Build.MODEL);
                JSONArray apps = new JSONArray();
                for (Map.Entry<String, String> a : tvApps(pm).entrySet()) {
                    String name = a.getValue().toLowerCase(Locale.ROOT), pkg = a.getKey();
                    if (!name.matches(".*iplayer.*|itvx.*|itv hub.*|itv|channel 4.*|all 4|my5|5|channel 5|u|uktv play")) continue;
                    JSONObject o = new JSONObject();
                    o.put("app", a.getValue() + " | " + pkg);
                    try { o.put("version", String.valueOf(pm.getPackageInfo(pkg, 0).versionName)); } catch (Exception ignored) { }
                    JSONArray open = new JSONArray();
                    List<String> all = screens(pm, pkg, false);
                    for (int i = 0; i < all.size() && i < 40; i++) open.put(all.get(i));
                    o.put("screens", open);
                    JSONObject takes = new JSONObject();
                    for (String link : PROBE_LINKS) {
                        List<String> t = takers(pm, pkg, Uri.parse(link));
                        if (!t.isEmpty()) takes.put(link, new JSONArray(t));
                    }
                    o.put("takes", takes);
                    apps.put(o);
                }
                note.put("apps", apps);
                report(home, note);
            } catch (Exception ignored) { }
        }).start();
    }

    private boolean start(Intent i) {
        return start(getContext(), i);
    }

    private static boolean start(Context context, Intent i) {
        try {
            context.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** The apps that say they open this link, by package name. */
    private static Set<String> handlers(PackageManager pm, Uri uri) {
        Set<String> out = new HashSet<>();
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE);
            for (ResolveInfo r : pm.queryIntentActivities(i, PackageManager.MATCH_ALL)) if (r.activityInfo != null) out.add(r.activityInfo.packageName);
        } catch (Exception ignored) { }
        return out;
    }

    /** An app's screens that other apps may open, by name. With linksOnly, just those whose name says they are for links. */
    private static List<String> screens(PackageManager pm, String pkg, boolean linksOnly) {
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

    /** The apps on this TV's home screen: package name to the name shown. */
    private static Map<String, String> tvApps(PackageManager pm) {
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

    /** Opens the Nuvio app, from the side menu. True when it started. */
    public static boolean openNuvio(Context context) {
        PackageManager pm = context.getPackageManager();
        for (Map.Entry<String, String> a : tvApps(pm).entrySet()) {
            if (!a.getValue().toLowerCase(Locale.ROOT).contains("nuvio")) continue;
            Intent launch = pm.getLeanbackLaunchIntentForPackage(a.getKey());
            if (launch == null) launch = pm.getLaunchIntentForPackage(a.getKey());
            if (launch != null && start(context, launch)) return true;
        }
        Toast.makeText(context, "Nuvio is not on this TV", Toast.LENGTH_LONG).show();
        return false;
    }

    /** Lower case letters and digits only: how a channel's name is compared between Home TV and this app. */
    public static String plain(String name) {
        return name == null ? "" : name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "");
    }

    /** Once per start: which TV this is and which apps it has. */
    private void reportStart() {
        try {
            PackageManager pm = getContext().getPackageManager();
            JSONObject note = new JSONObject();
            note.put("kind", startSent ? "web" : "start");
            startSent = true;
            note.put("base", true);
            note.put("app", BuildConfig.VERSION_NAME);
            note.put("android", Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")");
            note.put("device", Build.MANUFACTURER + " " + Build.MODEL);
            note.put("browser", web.getSettings().getUserAgentString());
            JSONArray apps = new JSONArray();
            for (Map.Entry<String, String> a : tvApps(pm).entrySet()) apps.put(a.getValue() + " | " + a.getKey());
            note.put("apps", apps);
            report(note);
        } catch (Exception ignored) { }
        probe(getContext());
    }

    /** A note for the Home TV server about something the app did for the page. */
    public void note(String kind, String what, boolean ok) {
        note(getContext(), kind, what, ok);
    }

    /** The same, for the app's own screens. */
    public static void note(Context context, String kind, String what, boolean ok) {
        try {
            JSONObject n = new JSONObject();
            n.put("kind", kind);
            n.put("what", what);
            n.put("ok", ok);
            n.put("base", true);
            report(homeOf(context), n);
        } catch (Exception ignored) { }
    }

    /** Once per start, from the app's own Discover (which shows before any page loads): which TV this is and its apps. */
    public static void started(Context context) {
        if (startSent) return;
        startSent = true;
        try {
            JSONObject note = new JSONObject();
            note.put("kind", "start");
            note.put("base", true);
            note.put("screen", "discover");
            note.put("app", BuildConfig.VERSION_NAME);
            note.put("android", Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")");
            note.put("device", Build.MANUFACTURER + " " + Build.MODEL);
            JSONArray apps = new JSONArray();
            for (Map.Entry<String, String> a : tvApps(context.getPackageManager()).entrySet()) apps.put(a.getValue() + " | " + a.getKey());
            note.put("apps", apps);
            report(homeOf(context), note);
        } catch (Exception ignored) { }
        probe(context);
    }

    private void report(JSONObject note) {
        report(home(), note);
    }

    /** Sends a note to the Home TV server (and nowhere else), off the main thread. Losing one does not matter. */
    private static void report(final String home, final JSONObject note) {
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
        InputMethodManager imm = (InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm == null) return;
        if (show) { web.requestFocus(); imm.showSoftInput(web, 0); }
        else imm.hideSoftInputFromWindow(web.getWindowToken(), 0);
    }

    private void showOffline() {
        if (offline) return;
        offline = true;
        loaded = false;
        String at = TextUtils.htmlEncode(home());
        String page = "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width, initial-scale=1'>"
                + "<style>body{margin:0;background:#0C0F14;color:#fff;font:28px sans-serif;display:flex;height:100vh;"
                + "align-items:center;justify-content:center}div{max-width:900px;padding:40px}h1{font-size:44px;margin:0 0 16px}"
                + "p{color:#A3ADBB;margin:0 0 28px;line-height:1.4}button{font:inherit;padding:14px 28px;margin-right:16px;"
                + "border-radius:12px;border:3px solid transparent;background:#1B2130;color:#fff}"
                + "button:focus{border-color:#fff;outline:0}</style>"
                + "<div><h1>Home TV can't be reached</h1><p>Tried " + at + ". Check that this TV is on the home network and "
                + "that Home TV is running. Trying again every 20 seconds. Live TV still works: press Back, or open the guide.</p>"
                + "<button id=a onclick='HomeTVApp.retry()'>Try again</button>"
                + "<button onclick='HomeTVApp.address()'>Change the address</button>"
                + "<button onclick='HomeTVApp.openScreen(\"guide\")'>TV guide</button></div>"
                + "<script>document.getElementById('a').focus();document.addEventListener('keydown',function(e){"
                + "var b=[].slice.call(document.querySelectorAll('button')),i=b.indexOf(document.activeElement);"
                + "if(e.key==='ArrowRight'&&i<b.length-1)b[i+1].focus();if(e.key==='ArrowLeft'&&i>0)b[i-1].focus()})</script>";
        web.loadDataWithBaseURL(null, page, "text/html", "UTF-8", null);
        ui.post(focusWeb);
        ui.removeCallbacks(retry);
        ui.postDelayed(retry, 20000);
    }

    private void askAddress() {
        if (activity == null) return;
        final EditText in = new EditText(activity);
        in.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        in.setSingleLine(true);
        in.setText(home());
        new AlertDialog.Builder(activity)
                .setTitle("Home TV address")
                .setMessage("Where Home TV is on your network. It ends in /tvw.")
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
        removeView(fullView);
        fullView = null;
        web.setVisibility(View.VISIBLE);
        ui.post(focusWeb);
        if (fullCallback != null) fullCallback.onCustomViewHidden();
        fullCallback = null;
    }

    /** Back on the remote: the page first; at its top (or on the page the app opened it at), back to the app's own screen. */
    public void back() {
        if (fullView != null) { leaveFull(); return; }
        keyboard(false);                                        // Back always puts the TV's keyboard away
        if (offline) { leave(); return; }
        if (entry.isEmpty()) { pageBack(); return; }
        web.evaluateJavascript(String.format(JS_ENTRY, JSONObject.quote(entry)), v -> {
            if (v != null && v.contains("entry")) {
                entry = "";
                web.evaluateJavascript("location.replace('#/home')", null);
                leave();
            } else {
                pageBack();
            }
        });
    }

    private void pageBack() {
        web.evaluateJavascript(JS_BACK, v -> {
            String r = v == null ? "" : v.replace("\"", "");
            if ("did".equals(r)) return;
            if ("none".equals(r) && web.canGoBack()) { web.goBack(); return; }
            leave();
        });
    }

    private void leave() {
        entry = "";
        if (host != null) host.leave(); else askLeave(getContext());
    }

    /** Back with nowhere left to go: a second press within a moment leaves the app. */
    public static void askLeave(Context context) {
        long now = SystemClock.uptimeMillis();
        if (now - lastBack < 2500) {
            if (context instanceof Activity) ((Activity) context).finish();
        } else {
            lastBack = now;
            Toast.makeText(context, "Press Back again to leave", Toast.LENGTH_SHORT).show();
        }
    }

    // The remote's OK button reaches the page as Enter, which is what the page listens for.
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int c = e.getKeyCode();
        if (c == KeyEvent.KEYCODE_DPAD_CENTER || c == KeyEvent.KEYCODE_NUMPAD_ENTER || c == KeyEvent.KEYCODE_BUTTON_A) {
            return super.dispatchKeyEvent(new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(), KeyEvent.KEYCODE_ENTER,
                    e.getRepeatCount(), e.getMetaState(), e.getDeviceId(), e.getScanCode(), e.getFlags(), e.getSource()));
        }
        return super.dispatchKeyEvent(e);
    }

    // Another app is on screen, or this one is again.
    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        super.onWindowVisibilityChanged(visibility);
        if (visibility == View.VISIBLE) {
            if (getParent() != null) { web.onResume(); ui.post(focusWeb); }
        } else {
            if (!offline) web.evaluateJavascript(JS_STOP, null);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasWindowFocus) {
        super.onWindowFocusChanged(hasWindowFocus);
        if (hasWindowFocus) ui.post(focusWeb);
    }

    /** What Home TV's pages, and the built-in "can't be reached" page, may ask of the app. */
    private class Bridge {
        /** A live channel, as JSON: {"id": "...", "name": "...", "num": 101}. Played by the app's own player. */
        @JavascriptInterface public void playChannel(final String json) {
            ui.post(() -> {
                try {
                    JSONObject o = new JSONObject(json);
                    if (host != null) host.playChannel(o.optString("id"), o.optString("name"), o.optInt("num", -1));
                } catch (Exception e) {
                    say("That channel could not be opened");
                }
            });
        }

        @JavascriptInterface public void openScreen(final String which) {
            ui.post(() -> { if (host != null) host.openScreen(String.valueOf(which)); });
        }

        /** Another app on this TV, by name: only Nuvio for now. */
        @JavascriptInterface public void openApp(final String which) {
            ui.post(() -> {
                if ("nuvio".equals(which)) note("app", "nuvio", openNuvio(getContext()));
            });
        }

        @JavascriptInterface public String look() {
            try {
                return host == null ? "{}" : String.valueOf(host.look());
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface public void retry() {
            ui.post(HomeTvView.this::load);
        }

        @JavascriptInterface public void address() {
            ui.post(HomeTvView.this::askAddress);
        }

        @JavascriptInterface public String version() {
            return BuildConfig.VERSION_NAME;
        }

        /** The Search page asks for the TV's keyboard when OK is pressed on its box, and sends it away after. */
        @JavascriptInterface public void keyboard(final boolean show) {
            ui.post(() -> HomeTvView.this.keyboard(show));
        }
    }
}
