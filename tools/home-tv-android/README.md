# Home TV for Android TV and Fire TV

A thin shell app. It shows the big-screen pages that the Home TV server already serves
(`http://192.168.1.29:8412/tv`), full screen, driven by the remote. Everything on screen is
the web page, so a change to Home TV shows on the TVs with no new app build.

What the app adds:

- **Back** goes to the page (`window.hometvBack()`): it closes what is open, then returns to
  the top of the home page, then "Press Back again to leave".
- **Other apps.** Any link that is not Home TV's own (`nuvio:`, a service's link, YouTube)
  is given to the app on the TV that opens it.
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
