# Home TV for Android TV and Fire TV

A thin shell app. It shows the big-screen pages that the Home TV server already serves
(`http://192.168.1.29:8412/tv`), full screen, driven by the remote. Everything on screen is
the web page, so a change to Home TV shows on the TVs with no new app build.

What the app adds:

- **Back** goes to the page (`window.hometvBack()`): it closes what is open, then returns to
  the top of the home page, then "Press Back again to leave".
- **Other apps.** Any link that is not Home TV's own is handed over. An app's own kind of
  link (`nuvio:`) goes to that app. A web link goes, in order, to an app that claims it;
  else to the service's own app, found by its name on the TV (iPlayer, ITVX, Channel 4, 5,
  Netflix, Prime Video, Disney+, YouTube, NOW, U); if that app will not take the link, the
  app is opened and a line on screen says so; else to a browser, if the TV has a real one.
- **It reports what it finds** to the Home TV server only (`/api/app/log`): the TV's model
  and Android version, the apps on its home screen, which apps say they open each kind of
  link, and the outcome of every hand-off. That is what the hand-offs are tuned from.
- **The TV's keyboard** opens when the Search page asks for it (OK on the box) and is put
  away by Back. The page is not squashed when the keyboard is up.
- **Leaving stops the stream.** When another app comes to the front, the page is told to
  stop what is playing (`window.hometvStop()`), so the provider connection is given back.
- **Screen stays awake** while a video is playing, and only then.
- **Server not reachable:** a plain message, a retry every 20 seconds, and a way to change
  the address. The Menu key on the remote also opens the address box.

Not here yet: the native player for live TV (the page's own player is used for now), and
launching each catch-up app directly.

## Building: on the NAS

The app is built and signed at home, by a small app on the NAS called `home-tv-build`
(a Java container that runs `nas-build.sh` from this folder once, then stops). Nothing is
published anywhere.

- **Tools.** Gradle (from gradle.org) and the Android build tools and libraries (from
  Google) are downloaded on the first run into the builder's folder,
  `/mnt/mainpool/apps/home-tv-build`, about 2 GB, and reused after that.
- **Signing.** The first run makes the signing key in `signing/` in that folder. It never
  leaves the NAS. Every build uses the same key, so a new build installs over the old one.
  Lose that folder and the app has to be removed from each TV and installed fresh.
- **Result.** `home-tv.apk` and a `version.json` beside it go to
  `/mnt/mainpool/apps/home-tv/app`, which Home TV serves at `http://192.168.1.29:8412/app`.
- **Log.** `build.log` and `status.json` in the builder's folder.
- **A new build:** start the `home-tv-build` app again (TrueNAS > Apps > home-tv-build > Start).
  It takes the code from the `home-tv-stage1` branch as it is at that moment.

GitHub (`.github/workflows/home-tv-android.yml`) is only a compile check, run by hand. It
publishes nothing and uses no secret.

## Installing on a TV

1. On the TV, install the **Downloader** app from the app store.
2. Allow Downloader to install apps (Fire TV: Settings > My Fire TV > Developer options >
   Install unknown apps. Shield: Settings > Apps > Security and restrictions > Unknown sources).
3. In Downloader, type `192.168.1.29:8412/app` and press Go, then Install.

Updating is the same third step.

Plain Java, one activity, no libraries. Android 5.1 (API 22) and later.

## The app's own player (0.1.6 on)

`LivePlayer.java`: Google's Media3 (ExoPlayer 1.4.1, with its HLS module) on a `SurfaceView` placed behind the
`WebView`. The page asks for a stream with `HomeTVApp.playerLoad(address, fit)` and stops it with `playerStop()`; the
page's background goes transparent while it plays, so the page's own controls show over the picture. Only Home TV's
own stream addresses are accepted. Events go back to the page through `window.hometvPlayer(...)`.

The build now pulls the Media3 library from Google's repository (the same place the Android build tools come from),
and the app file grows from about 45 KB to a few MB. When a build ends, the builder leaves its outcome and the end of
its log in Home TV's app folder, shown at `/api/app?log=1`.

The Fire TV step that offered a broadcaster's link to Amazon's link handler (0.1.5) is taken out again in 0.1.6: it
did not land on the programme.

## Which app the builder makes

The file `TARGET` beside `nas-build.sh` holds one word. `shell` builds this app. `base` builds TVphile's code under
our name instead (`tools/home-tv-base`), to `/app2`. The two builds keep separate files, build numbers and logs.
