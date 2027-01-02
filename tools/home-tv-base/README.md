# Home TV base

A build of **TVphile** (https://github.com/Amitk2108/tiviate, GPL-3.0) made on the NAS under our own package name,
label and signing key. It is the first step of the plan to put Home TV's discovery page inside TVphile
(project doc `claude/home-tv-tvphile-base-plan.md`).

## What our version adds (N1 to N3, to 1 Jan 2027)

- **Discover**: the app's home on a TV and the first entry of the side menu, drawn by the app itself in TVphile's own
  cards, colours and focus (`DiscoverHome.kt`). A hero at the top shows whichever card has the focus; under it are
  Home TV's rows (picks, Live now, Continue watching, Up next, New on your services, Films on TV, Catch up, New
  episodes coming, Watched lately, Watchlist), asked for from `/api/discover` on the NAS every two minutes. OK on
  something on now plays it in the app's player. OK on a film or a series opens its page (below); OK on a later
  programme opens Home TV's own page for it; Back returns to Discover, on the card it was opened from. OK on a
  catch-up card opens the broadcaster's app. Left at the start of a row, or Back, opens the side menu; Back again
  there asks before leaving the app.
- **A film's or series' page** (N2, `DiscoverTitle.kt`): the picture behind, the title, facts and ratings, the
  description, and the buttons Home TV lists for it: Play (films, from the AIOStreams add-on in TVphile's own film
  player, once `AIOSTREAMS_URL` is set on the NAS), Open in Nuvio, Watch live, the services that have it, Trailer,
  Watchlist, Watched. A series shows its series and episode cards (OK opens the series in Nuvio), then the cast (OK
  opens the person's page, still Home TV's) and More like this (OK opens that title's page). A film played here
  resumes from where this app stopped it, else from how far Home TV says it was watched.
- **Build 5 (1 Jan 2027):** a **Sources** button beside Play (the add-on's list, in its order; OK plays that one); the
  **top source** named in a line under the buttons, read once a page has been open a moment; **series Play**: the main
  button is "Play S3 E5", OK on an episode card plays that episode, and a series is asked for through Series Fix first;
  after an episode is played to its end the next comes on by itself after a few seconds (Back stops it; three in a row
  at most); a film or episode **played to its end is reported** to Home TV, which marks it watched on MDBList; and
  **service chips** (All, Netflix, BBC...) on New on your services.
- **Build 6 (1 Jan 2027):** a live card on Discover **opens the player's screen first**, with that channel set as the
  one it starts on, and only then hands the channel over. (Written when build 5's live cards sat loading; the cause
  turned out to be Dispatcharr refusing the channel, not the app. The change is harmless and was kept.) The channel stopped when Discover opened
  no longer comes back first (`forgetStopped` in their `PlayerController`, one more edit). The app then tells Home TV's
  log whether the channel came on (`started`, with the seconds) or not (`notstarted`, with how the player stands and
  its last notes, addresses taken out).
- **Build 7 (1 Jan 2027, from Mark's photos of build 5):**
  - **A programme's page and a cast member's page are the app's own** (`DiscoverTitle.kt` in its programme mode,
    `DiscoverPerson.kt`), so a programme card, a catch-up card with no link and a cast picture no longer open Home
    TV's web page. They travel as `Screen.DiscoverTitle` with a kind of `prog:<channel>` (the number is the start
    time) or `person`; `titleOf` makes those from Home TV's page addresses.
  - **The title page has three main buttons at most**: Live (when it is on now), Play, Sources. **Trailer, Watchlist
    and Watched are round icons** (what the focused one does is said beside them; a fourth opens the whole
    description). **The services that have it are round logos**, shown and not pressed. Nuvio and the services'
    links are in the Sources list, under the add-on's sources. When it is on TV later is a line of words.
  - **New on your services**: the chips are on the row's title line, so the row is the height of the others and
    stays put under the hero.
  - **Pictures behind the hero and the title page keep their top edge** (`TopImage`), so heads are not cut off.
  - **The film player has the TV player's info line** (title, quality, frame rate, bitrate, sound, clock) **and its
    icon tiles** (`FilmInfo`, `FilmTile` in `DiscoverParts.kt`; one more edit, `edits/03-filmplayer.edit`). A film
    cannot run in the TV player's own screen, which is built around a channel and the guide; both use one engine.
  - Not in this build: search (still Home TV's web page), and taking "Discover (web)" out of the menu.
- **Build 8 (1 Jan 2027):** **Search is the app's own** (`DiscoverSearch.kt`): one box (TVphile's own text field), and
  under it what the guide has, any film or series, and people; OK opens the app's page for the result, and coming back
  shows the same list. It opens from Search in Discover's side menu, as `Screen.DiscoverTitle("search", 0)`; TVphile's
  own search of its channels is still in the TV guide's menu. The rows on Discover have a little more height (248),
  because the row with chips on its title line was still cut under the hero. A film's showing is now the film's own
  page (Home TV 0.47.0), so a film card and the film's page are no longer two nearly identical pages.
- **Build 9 (1 Jan 2027):** **Browse** (`DiscoverBrowse.kt`): the viewer's own collections and folders, as built for
  Nuvio in Xperience, a row of folder tiles for each collection; OK opens a folder, whose rows are posters read by Home
  TV from the Xperience add-on, arriving one after another; OK on a poster opens the app's own title page. It takes
  the side menu entry that was Nuvio (`rail_nuvio`, so it stays where it was put) and opens as
  `Screen.DiscoverTitle("browse", 0)`; a folder is `("folder:<collection>", <folder>)`. **"Discover (web)" is out of
  the menu** (Mark, 1 Jan: "I dont use discover web"); the screen itself is still in the code as a fallback for a link
  the app has no page for. Nuvio is still reachable from a title's Sources list.
- **Discover (web)**: Home TV's own page (`/tvw`) inside the app, as stage 1 had it (`DiscoverScreen.kt`,
  `HomeTvView.java`). Kept as a menu entry until the app's own Discover and title pages cover everything.
- **Nuvio** in the side menu: opens the Nuvio app.
- **Back**: from a channel started on Discover, Back returns to Discover. Back on the bare TV guide goes to Discover.
- Problem reports are not sent to TVphile's developer from this build.
- **Build 10 (1 Jan 2027):** **the rows keep still.** Mark, on builds 8 and 9: in Browse "when I scroll left and
  right through the cards, the row jumps up and down again", and on New on your services "the pill and the row jump to
  different heights". Cause: TVphile's rule for lists (`ComfortableScroll` in `ui/theme/Theme.kt`) moves a list so the
  focused thing keeps a fifth of the list's height clear round it. In a list of rows that is the focused chip or card,
  not its row, so a chip and a poster of one row wanted two different places; and Browse also put the row in place
  itself after every press, so the two fought. Now (`StillList`, `UsualScroll`, `RowToTop` in `DiscoverParts.kt`) the
  up-and-down list of Discover and of both Browse screens never moves by itself; the screen puts the row that has the
  focus at the top of the list, and moving along a row moves only that row. Nothing else in the app uses this.
- **Build 11 (1 Jan 2027):** **a film or episode stopped part-way is reported.** Mark watched part of a film from
  Browse: "it should appear in the continue. Are we not writing to mdb?" Until now only the end of a play was reported.
  `reportPlayed` (in `DiscoverTitle.kt`, run when the player has closed) now also reads the base app's own record of
  where it stopped and posts it to Home TV (`POST /api/discover/progress`, Home TV 0.49.0), which keeps it, shows it in
  Continue watching and saves it on MDBList. Play resumes from the later of this TV's own record and what Home TV holds,
  so a film stopped on one TV carries on from the same place on the other. Not reported: a play that ends because the
  app is closed or the TV is switched off while it is playing (the report is made when the player's screen closes).
- **Build 12 (1 Jan 2027):** Discover asks for its rows once more just after a play has been reported (Mark: "Continue
  watching needs refreshing whenever the viewer returns to discover"). Back pressed twice quickly from the player used
  to reach Discover before the report had left the title's page, and the rows were then two minutes stale.
  Also in build 12, for the catch-up apps (`HomeTvView.java`): **a link of an app's own kind that no app claims is
  given to that service's app on its link screen, by name** (on the Shield all five test links, `bbciplayer://...` and
  `bbc://iplayer/...`, gave "No app on this TV opens that link", while the ordinary web link does reach iPlayer's
  `DeepLinkActivity` and lands nowhere); and a **probe** note once per start, which asks each catch-up app on the TV
  which of its screens can be started from outside and which kinds of link each takes (made-up example links; nothing
  is opened), so the forms need not be guessed.
- **Build 13 (2 Jan 2027):** **OK held on a card of Discover opens a short menu for it** (Mark: "on nuvio, I can long
  press a card which opens a pop up menu ... it would be great to have an option to mark a card 'Ignore from row'").
  The menu: Open (or Watch now), **Hide from <the row's name>**, and Hidden titles. Hiding takes the title out of that
  row at once, moves the focus to the next card, and tells Home TV (`POST /api/discover/hide`), which keeps the list on
  the NAS, so it holds on both TVs; the rows are then asked for again and the gap is filled. Hidden titles lists what
  is hidden and from which row; OK on one puts it back. Posters in the rows are now our own tile (`PosterTile`),
  because the app's poster card has no hold. Needs Home TV 0.51.0. Also: an episode with no name of its own is not
  listed as "Episode 1" twice on a series' page.
  Also in build 13: **a "Now watching" card** (Discover names the channel the app stopped when it opened, through a new
  `stoppedChannel()` on the player, and Home TV puts its card first in Picks; it has no Hide in its menu and is not
  remembered between visits); and **a channel card is looked for in every playlist of the app**, the one in use first,
  so a Live-profile channel plays once that login has been added as a second playlist (opening it makes that playlist
  the one in use; the next Lounge channel switches back). Needs Home TV 0.54.0.

Where it lives: `overlay/` holds our own files (`app/tiviate/hometv/`: `DiscoverHome.kt`, `DiscoverTitle.kt`, `DiscoverScreen.kt`, and
`HomeTvView.java`, ported from the thin app), copied into their code. `edits/` holds the few changes to their files, each a find-and-replace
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
