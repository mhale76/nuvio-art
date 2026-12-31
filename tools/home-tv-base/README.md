# Home TV base

A build of **TVphile** (https://github.com/Amitk2108/tiviate, GPL-3.0) made on the NAS under our own package name,
label and signing key. It is the first step of the plan to put Home TV's discovery page inside TVphile
(project doc `claude/home-tv-tvphile-base-plan.md`).

## What our version adds (stage 1, 31 Dec 2026)

- **Discover**: a new screen that shows Home TV's own page (`/tvw` on the NAS) inside the app. It is the first entry
  of the side menu and where the app starts on a TV. A live card on the page plays in the app's own player; the
  page's menu opens the app's Live TV, TV guide, Sports and Radar, and Nuvio. Film and catch-up links open Nuvio and
  the services' apps, as in the thin app.
- **Nuvio** in the side menu: opens the Nuvio app.
- **Back**: from a channel started on Discover, Back returns to Discover. Back on the bare TV guide goes to Discover.
  Back at the top of Discover asks before leaving the app.
- Problem reports are not sent to TVphile's developer from this build.

Where it lives: `overlay/` holds our own files (`app/tiviate/hometv/HomeTvView.java`, ported from the thin app, and
`DiscoverScreen.kt`), copied into their code. `edits/` holds the few changes to their files, each a find-and-replace
that must match exactly once; `Apply.java` makes them and stops the build if one no longer fits. That is how a newer
TVphile is taken in: change `UPSTREAM`, build, and fix any edit the build names.

Nothing of TVphile's code is kept in this repository. The builder downloads it from GitHub at the commit named in
`UPSTREAM` and changes only what `nas-build-base.sh` lists at its top: the package name (`com.mhale.hometv.tv`), the
label ("Home TV base"), the version number, the memory the build may use, the signing key, and our own part above. It is built with
TVphile's own `-Pfdroid` switch, which leaves out the self-update check.

- **Build it:** set `tools/home-tv-android/TARGET` to `base`, push, wait about six minutes, start the
  `home-tv-build` app on the NAS. Set it back to `shell` to build the thin Home TV app again.
- **Get it:** `http://192.168.1.29:8412/app2` (Downloader on a TV). `http://192.168.1.29:8412/api/app2` says which
  build is there and how the last build went; add `?log=1` for the end of the build log, which is also refreshed every
  20 seconds while a build runs.
- **A newer TVphile:** change `version` and `commit` in `UPSTREAM` together, then build.

Licence: TVphile is GPL-3.0, and so is this build of it. At home that asks nothing. If the app is ever given to
anyone else, its source (their code at that commit plus our changes) goes with it, and the TVphile name and icons stay
theirs.
