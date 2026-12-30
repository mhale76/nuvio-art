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

## Building

GitHub builds it (`.github/workflows/home-tv-android.yml`) when this folder changes on the
`home-tv-stage1` branch.

- **Signing.** The repository secret `HOMETV_KEY_PASS` holds a long passphrase (20 characters
  or more). The first build with it makes the signing key and saves it here as
  `signing/hometv.jks.enc`, locked with that passphrase. Every later build unlocks the same
  key, so a new build installs over the old one. Lose the passphrase and the key is lost:
  the app would have to be removed from each TV and installed fresh.
- **Release.** Each signed build is published as a GitHub Release, the file always named
  `home-tv.apk`. The newest is at
  `https://github.com/mhale76/nuvio-art/releases/latest/download/home-tv.apk`, and Home TV
  itself forwards to it from `http://192.168.1.29:8412/app`.
- Without the secret, only a test build is made and kept with the run.

## Installing on a TV

1. On the TV, install the **Downloader** app from the app store.
2. Allow Downloader to install apps (Fire TV: Settings > My Fire TV > Developer options >
   Install unknown apps. Shield: Settings > Apps > Security and restrictions > Unknown sources).
3. In Downloader, type `192.168.1.29:8412/app` and press Go, then Install.

Updating is the same third step.

Plain Java, one activity, no libraries. Android 5.1 (API 22) and later.

First build: 30 Dec 2026.
