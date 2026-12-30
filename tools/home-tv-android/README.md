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
`home-tv-stage1` branch. The build is a test build, kept with the run; nothing is published.
There is no signing key yet, so each test build is signed with a throwaway key and will not
install over the one before it.

Plain Java, one activity, no libraries. Android 5.1 (API 22) and later.
