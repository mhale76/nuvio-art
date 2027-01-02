# Home TV

A small web client for the Dispatcharr line-up: channels, guide and playback in any
browser on the home network. Stage 1 of the plan in the project doc
`claude/home-tv-app-plan.md`.

## What stage 1 does

- Reads the playlist and guide Dispatcharr already publishes (`/output/m3u`,
  `/output/epg`). No login or key needed.
- Home, Guide, Search, Settings and a player page. Dark and light themes, six
  highlight colours, favourites. Bottom bar on phones, left menu on wider screens.
- Plays a channel by pulling it through Dispatcharr and repackaging it as HLS with
  AAC stereo sound. The picture is copied untouched. This is what makes channels
  with AC3 or MP2 sound audible in a browser.
- Streams go through Dispatcharr, so its connection counting stays correct. If
  Dispatcharr refuses the stream because the connections are in use, the player
  says so.

Added in 0.2.0: a slide-out channel list on the player. It opens on the group of
the channel being watched, has a group switcher, and shows now and next. In full
screen, swipe up or down to change channel and swipe right to open the list. On a
keyboard, C toggles the list and Page Up and Page Down change channel. Changing
channel releases the old stream at once.

Added in 0.3.0: a programme details page. Open it with More details on the Guide
sheet, or by tapping the programme title or an Up next row under the player. It
shows the guide description, other showings across the line-up, and, when
`TMDB_KEY` is set and the title matches exactly, artwork, certificate, cast and
a series and episode list with expanding rows. Without a key or a match it shows
guide details only. TMDB answers are kept in `/data/tmdb-cache.json` for a week.

Added in 0.4.0: a mini player. Leaving the player page no longer stops the
stream: the picture shrinks to a small floating player that carries on with
sound on Home, Guide, Search, Settings and details pages. Tap it to go back to
full size, or its X to stop. A stream paused for two minutes is stopped to free
the connection, and closing the tab always stops it.

Fixed in 0.4.1: the channel pop-up was unreadable in the light theme.

Added in 0.5.0: a labelled Back button on the player, which returns to the page
the player was opened from (the stream carries on in the mini player). While
paused, the programme's details show over the left of the picture, and the
title there opens the details page. The video's own full-screen button is
switched off, because it filled the screen with the video alone, where Back,
Channels and the paused details cannot show; use the app's full-screen button.

Added in 0.5.1: on a phone, turning it sideways on the player page opens the
app's full screen, and turning it upright closes it again.

Added in 0.6.0: the TVs come first.

- The app now asks Dispatcharr for the stream itself and feeds ffmpeg, so it can
  tell "all connections in use" from "stream down". When there is no free
  connection the phone waits and starts by itself when one is free.
- With `DISPATCHARR_USER` and `DISPATCHARR_PASS` set (an administrator sign-in),
  the app reads Dispatcharr's log once a second while a phone is watching. When a
  TV is refused a connection that a phone is holding on its own, the phone's
  stream is stopped and the TV gets the connection. A phone sharing a TV's
  channel, or on a channel that uses other connections, is left alone. Without
  the sign-in this part is off; `/health` and the Settings page say which.
- A stream paused with the page out of sight (phone locked, another app in
  front) is stopped after `AWAY_SECONDS` (60). The two-minute pause rule is now
  also kept by the server, because a locked phone cannot be trusted to keep time.
  The page says why a stream stopped.

Added in 0.7.0: player extras.

- A More button on the player opens picture size (Fit, Fill, Stretch), a sleep
  timer (15, 30, 60, 90 minutes) and a screen lock (tap, then hold the button for
  a second to unlock).
- A last-channel button swaps back to the channel watched before this one.
- The channel pop-up is now a now-and-next strip, shown with the controls. In
  full screen and on wide screens it also shows the end time and what is next.
- The app notes what each channel carries (picture, sound tracks, subtitle
  tracks) every time one is played, in `/data/tracks.json`. Read it at
  `/api/tracks`. This is what reaches the app after Dispatcharr.

Added in 0.8.0: programme search and wide-screen pages.

- Search finds programmes by title across the whole guide (`/api/search?q=`),
  one row per title with its next showing and how many more there are, and
  channels by name or number. Coming back from a details page keeps the search.
- On screens 900 wide and up, Home shows channels in columns with favourites
  beside the carry-on card. From 1100 wide, the details page has two columns
  (episodes and other showings on the right) and the Guide's quick sheet is a
  panel on the right.

Added in 0.9.0: other ways to watch, on the details page (needs a TMDB match).

- **Nuvio**: a `nuvio://series/<imdb id>` or `nuvio://movie/<imdb id>` link, which
  the Nuvio phone app opens on that title's page. Falls back to
  `nuvio://tmdb/tv/<id>` when TMDB has no IMDb id.
- **UK streaming services** that have the title, from TMDB's where-to-watch data
  (JustWatch's, and credited on the page): free, subscription and with-adverts.
  BBC iPlayer and Netflix open that service's search for the title, Channel 4
  opens its programme page, and the others open TMDB's where-to-watch page for
  the title. Nothing is played by this app.

Changed in 0.9.2: the broadcaster's own app is offered from the channel a
programme is shown on (BBC channels: iPlayer; ITV: ITVX; Channel 4, E4, More4,
Film4: Channel 4; Channel 5 channels: 5), because TMDB's UK list often misses
those. It shows even when the title has no TMDB match.

Added in 0.9.4 and 0.10.0: direct links, sourced from open data.

- A service's address for a title carries the service's own id for it. Wikidata
  records those ids for many titles. TMDB gives the title's Wikidata entry; the
  app reads the ids on it, finds the id property belonging to each listed service
  by name ("Netflix ID", "Disney+ series ID"), and fills in that property's
  address pattern. A button then says "its own page". No id, no direct link.
  Amazon is left out: its ids differ between countries.
- BBC: the Wikidata id is checked against the BBC's programme data
  (`bbc.co.uk/programmes/<id>.json`), followed up to the top-level programme and
  used only if the title matches. The iPlayer button then opens the programme's
  page ("all episodes"). The programme's available episodes are read from the
  same data, and the one in the guide is matched by episode title or by
  description, giving a second button, "This episode". A tie or a weak match
  gives no episode button.
- Settings for tests only: `WIKIDATA_URL`, `WIKIDATA_API`, `BBC_PROGRAMMES_URL`.

Added in 0.11.0: links into services from the Streaming Availability API
(Movie of the Night). Off until `STREAM_KEY` is set.

- One request per title, by IMDb id (or TMDB id), for the UK. The answer gives
  each service's own address for the title, and for each episode a service has
  now. Free and subscription options only; rent, buy and add-ons are not listed.
- A service already on the page gets its own address ("its own page"). A service
  only this API knows about is added. These links are used before Wikidata's.
- "This episode": matched by episode title. By number only when the service's
  own title is just "Episode N". Otherwise no episode button.
- Kept for a day (episodes come and go). At most `STREAM_DAILY` requests a day,
  90 by default; the free plan allows about 100. Two pages asking at once make
  one request. A refused key is not asked again for an hour.
- Only `https` addresses are accepted from the answer.
- `/health` shows `service_links` and `service_links_today`. Settings shows the
  same. The details page credits the API when its links are used.
- A key from RapidAPI is recognised by its shape and sent to RapidAPI's address.

Added in 0.12.0: our own store of links (`/data/links.json`).

- Every link found or given is kept per title and per service, with its source.
  The best wins: checked by you (5), the service's own data (4), Wikidata or a
  guess whose page matched (3), an unchecked guess (2). Search pages, front
  pages and TMDB's page are fallbacks and are not kept.
- A title is keyed by IMDb id, else TMDB id, else its guide title.
- **Guesses.** An address built from the title (Channel 4, and 5's
  `channel5.com/show/<title>`) is opened once in the background. If the page's
  title contains the programme's title it is kept as "its own page"; if the page
  is about something else or missing, the guess is dropped. Until checked,
  Channel 4's shows as "Best guess" and 5's is not shown at all.
- **After a tap** on a direct link the page asks "Did it open the right
  place?". Right place keeps it as checked by you. Wrong means it is never
  offered again for that title, and the next best link takes its place.
- **Paste a link** under the buttons takes text with an `https` address in it
  (a share from an app), for the programme or for this one episode. The
  service is read from the address. `utm_` tracking is removed.
- All links are kept for good (0.12.1; episode links used to expire after 30
  days). An episode is identified by its number, else its episode title, else
  the day. An episode link found by the links service goes when that service
  answers and no longer lists it. One you gave or checked goes only when you
  mark it wrong.
- A link from the links service is dropped when that service answers and no
  longer lists it. When the service cannot be asked, kept links are still offered.
- `POST /api/link` with `{ch, s, text|url, name, scope, ok}`. `/health` shows
  `links_kept`, `links_checked_by_you`, `links_marked_wrong`.
- Tests only: `CHECK_VIA`.

Added in 0.12.2: on a touch screen, a tap on the picture toggles the player's
controls. A second tap puts them away at once. They still go by themselves
after four seconds. A tap on a control keeps them up. A mouse is unchanged.

Fixed in 0.12.3: choosing a group on the Guide or Home no longer sends the row
of groups back to its start. It keeps its place through redraws, and goes back
to the start only when a button on the menu bar is pressed.

Added in 0.13.0: a big screen page at `/tv`, driven by a remote's arrows, OK
and Back.

- Menu across the top in words: Home and Live TV. Guide, Search, Apps and
  Settings are in the mockup and not built.
- Home: a spotlight on what is on now (a film first), then rows: On now, Carry
  on watching (channels played on this screen), Films on TV today and tomorrow,
  Catch up (programmes with a link kept for iPlayer, ITVX, Channel 4 or 5).
- Live TV: groups and a grid of channels. OK plays. Up and Down change channel
  while playing. Back stops and returns to where you were.
- OK on a film or on "More ways to watch" opens details with Watch live, Nuvio
  and the service links.
- The page is drawn at 1920 by 1080 and scaled to fit the screen.
- Each layer is a step in the browser's history, so a remote's Back button
  works where the browser keeps that key to itself.
- `GET /api/tv/home` builds the page's data, kept for a minute.
- The phone and laptop pages do not load on `/tv`, and the TV page does not
  load anywhere else.

Changed in 0.13.0: 5's programme page (`channel5.com/show/<name>`) is offered
at once as a best guess and is never fetched to check, because the check gave
wrong answers on 5's pages. Wrong still removes it.

Added in 0.14.0:

- **A new Home for the phone, tablet and laptop ("Discover").** A spotlight on
  what is on now (Watch, Details), then rows that scroll sideways: Favourites,
  Carry on watching (the last 12 channels played on this device), On now, Films
  on TV today and tomorrow, Catch up. A channel card plays. A film card opens
  details. A catch-up card opens the service. Home keeps its place, down and
  sideways, so Back from a film returns to the same row. The Home button on the
  menu bar goes back to the start. Uses `/api/tv/home`.
- **The old Home (the channel list) is kept and hidden.** Settings > Layout >
  Home page > Channel list brings it back on that device (`hometv.homestyle`).
- **Big screen layout.** Settings > Layout > Big screen layout: Auto, On, Off
  (`hometv.tvmode`). Auto sends a TV that opens the normal address to `/tv`,
  going by the browser's name (Android TV, Shield, Fire TV, Bravia, Tizen,
  webOS and others). On does the same on any device. The TV page has a "Phone
  layout" button on its menu, which needs two presses and sets it to Off.
  `/tv` typed by hand always opens the TV page.
- On the TV page, Up into the menu always lands on the current page's name.

Added in 0.15.0:

- **Card pictures, on the phone Home and the TV page.** Fixed: only the first 30
  channels carried a picture, so most Live TV cards, and favourites and recent
  channels further down the list, were blank. Now `/api/channels` gives every
  channel the picture of what is on (`img`). A programme with no picture
  borrows one from another showing of the same title. With none at all, or a
  picture that will not load, the channel's logo shows on the plain card. Films
  use TMDB's wide still where there is one (`wide`). A poster-shaped picture is
  shown whole over a blurred copy of itself, not cropped.
- **TV page: Guide.** One group at a time, twelve hours from the last half
  hour (`/api/guide?group=`). Left and Right walk a channel's programmes and
  the grid slides. Up and Down keep the same time on the next channel. A line
  at the top names the programme in focus, its times and channel. OK on a
  programme opens details. OK on the channel name plays it. A red line marks
  now.
- **TV page: Search.** Channels by name or number, programmes across the whole
  guide. Letters, Backspace, Left and Right belong to the box. Down goes to
  the results.
- TV page: Down from the menu lands on the group in use. Back from any page
  other than Home is one press.

Changed in 0.15.1: a film whose guide title is not quite TMDB's is now matched
("Star Wars: Attack of the Clones" in the guide is "Star Wars: Episode II -
Attack of the Clones" on TMDB). Films only, only when the guide gives a year
and TMDB's is within one of it, and only when every word of one title is in the
other, with two or more words that carry meaning. Misses kept under the old
rule are asked again. A film with no match now says "Watch any time", not
"Watch other episodes".

Added in 0.16.0: **seven days back.**

- The feed from Dispatcharr only carries today onwards, so the app keeps its own
  record of programmes as they finish, in `HISTORY_FILE` (`/data/history.json`),
  for `HISTORY_DAYS` days (default 7, 0 turns it off). It starts from the day it
  is switched on. Saved every 15 minutes and when the app stops.
- Guide (phone): a row of days, back and forward. Earlier keeps going back to
  the start of the history. Programmes already shown are dimmed and still open.
  Their sheet leads with Catch up.
- A programme already shown: no Watch live, its links sit under "Catch up".
  Every details page lists "Shown this week" for the same title.
- Search still leads with what is coming: the next showing and how many more.
  0.16.1 adds how often the title was shown this week. Programmes only shown
  in the past come after, marked "Shown".
- Home (phone and TV): a "Shown this week" row. Evening programmes on channels
  whose broadcaster has a catch-up app, newest first, one card per title.
- `/api/guide` gives `from` and `to`. `/api/channel/<id>?s=` gives one programme
  at any time. `/health` has `history_days`, `history_programmes`, `guide_from`.

Changed in 0.16.0: the NAS no longer opens a guessed programme page to confirm
it (`CHECK_GUESSES`, off). Channel 4's terms of use do not allow automated tools
on its services. A guess is offered as "Best guess" and Right place or Wrong
decides. Guesses confirmed before this stay as they are.

Added in 0.17.0: **exact iPlayer episode links for BBC channels.** For a
programme on a BBC channel the app asks iPlayer's own schedule for that channel
and day (`BBC_SCHEDULE_URL`, default `https://ibl.api.bbci.co.uk/ibl/v1`,
`/channels/<id>/schedule/<date>`), finds the slot that starts within five
minutes and has a title that agrees, and offers "This episode" with the
episode's iPlayer address. Where the slot belongs to a series it also gives the
programme's "all episodes" page. Works for programmes on now, coming up, and
shown in the days kept. One request per channel and day, kept an hour for
today and a day for past days. The feed is not documented by the BBC for
outside use. Mark's decision, 28 Dec 2026: personal use at home, and the link
only opens the iPlayer app. `BBC_EPISODES=0` turns it off.
`/api/programme?...&debug=1` shows `bbcSchedule` (channel id, day, status,
slots, matched).

Changed in 0.17.1: the check of a guessed programme page is back on by default
(Mark's decision, 28 Dec 2026). `CHECK_GUESSES=0` turns it off. 5's pages are
still never opened.

Added in 0.18.0: `CHANNEL_PROFILES`, the Dispatcharr channel profiles that make
up the line-up, by name and in order (for example `Lounge,Live`). The app reads
`/output/m3u/<name>` for each, counts a channel once and keeps number order.
Empty (the default) reads `/output/m3u`, which is every channel Dispatcharr has,
including ones that are in no profile and so never reach the TVs. `/health`
shows `profiles`. A profile name Dispatcharr does not know fails the refresh and
the last good line-up stays.

Changed in 0.18.1: any group whose name starts "Live:" (the provider's event
channels, for example "Live: Motorsport") is shown as one group, "Live Sport".
In this app only.

Changed in 0.18.2: a film on a BBC channel. iPlayer's schedule gives the film's
page for that slot, and the BBC iPlayer button now opens it ("its own page").
Before, the page was found and then not used, because a film has no episodes.

Changed in 0.18.3: the Live profile is one group, "Live Sport". With
`CHANNEL_PROFILES` set, a channel takes that group when it is in the profile
named `Live` and in no other, or when it is in `Live` and numbered 1000 to 1999
(the event channels, which can sit in a second profile too). Plex channels that
are in both profiles keep their own groups. In this app only. Settings, all with
defaults: `LIVE_PROFILE` (`Live`), `LIVE_GROUP` (`Live Sport`; empty leaves the
groups as Dispatcharr names them), `LIVE_RANGE` (`1000-1999`).

Changed in 0.19.0: inside Live Sport. Each event channel carries its competition
(`sub`, from the provider's group name: "UK| EPL PREMIER LEAGUE PPV" is "EPL")
and whether it is an empty slot (`empty`, going by its name: "NO EVENT", a name
that stops at its separator such as "Live Football 18:", a numbered placeholder
such as "| Event 19", or a "#### ... ####" heading). Empty ones are left out of
every list unless asked for: a line under the groups ("243 with events, Show
all"), and Settings > Layout > Empty event channels. Kept per device
(`hometv.hideempty`). With Live Sport chosen, a second row picks one
competition. Phone Home list, Guide, Search and the player's channel list, and
the TV page's Live TV, Guide and Search. A team channel with no fixture in its
name cannot be told from one with a match on, so those always show.

Changed in 0.20.0: Pop out. On a computer or tablet the player has a Pop out
button (beside Full screen on wide screens, on the picture at tablet width; P on
the keyboard). It puts the picture in the browser's small always-on-top window
(picture-in-picture), so it stays in view over other apps. The stream carries on
with the tab in the background. The small window's previous and next buttons,
and the keyboard's media keys, change channel within the group. Shown only where
the browser can do it; not on narrow phones.

Changed in 0.20.1: starting without waiting for ffmpeg. The start command now
installs ffmpeg in the background and keeps the packages on the pool
(`/data/apk`, linked as apk's cache), so a later start puts it back without the
internet. The app answers as soon as its four files are fetched (20 second limit
each, then the last-good copy is used). Until ffmpeg is back, `/health` says
`player: setting up` and a channel asked for gets "the player is still being set
up", without taking a connection. `/data/start-ffmpeg.log` shows what the last
start did and how long it took.

Changed in 0.21.0: clearer link checks. Each button under "Watch other episodes"
or "Catch up" now starts with where it lands (Programme page, All episodes, This
episode, Film page, Search). The question after a tap names the programme and
says that any episode counts when the link is to the programme. A series page
says so when the guide gives no episode for that showing.

Changed in 0.21.1: changing channel when a TV holds the other connection.
Dispatcharr takes about three seconds to count a connection as free after the
app lets it go, and gives up on a new request after about two and a half. So a
change of channel was refused and the page showed "Waiting for a free
connection" for ten seconds. Now, when the app has let a stream go in the last
nine seconds and is refused, it asks again after two seconds, twice at most,
before saying the connections are busy.

Changed in 0.22.0: the big screen page fills the screen, and has a text size.
The stage is no longer a fixed 1920 by 1080: it is as wide as the screen and
takes the screen's shape, so a browser's own bar no longer leaves empty strips at
the sides. Text size (Normal, Large, Extra large) is a zoom of 1, 1.25 or 1.5: the
stage is 1920, 1536 or 1280 wide on the same screen. A TV starts on Large. The
menu has a Settings page: Text size, Full screen, Empty event channels, Phone
layout (moved from the menu bar). Full screen asks the browser to hide its own
bar: tried once on the first key press on a TV, and from Settings. Kept per
device (`hometv.tvtext`, `hometv.tvfs`).

Changed in 0.23.0: update from the app. Settings (phone and TV) has an Update
part: "Check for update" asks GitHub which version is there (`GET /api/update`,
the same address the start command fetches from, `SOURCE_URL` to change it), and
"Update now" restarts the app (`POST /api/update`), which makes the container
fetch the code again. It refuses while someone is watching unless told to go
ahead, and only takes the request from Home TV's own pages (a header another
website cannot send). The page waits for the app to come back, then loads itself
again. Anyone who can open Home TV can press it. Also: the notes on what each
channel carries now include frame rate, bit depth and the kind of HDR, and on
the TV page Up goes to the row above even when it has scrolled out of sight.

Changed in 0.24.0: an add-on for Nuvio. `http://<the NAS>:8412/addon/manifest.json` is a
Stremio-style add-on, read by Nuvio (TV and phone) and anything else that takes them.
It offers: a row "On TV now" (one card per channel with something on, titled by the
programme); "Films on TV" and "Shown this week" (films and series TMDB knows, by IMDb
id, so a card opens the app's own page for the title); one list per channel group,
kept off the home screen, for use in a collection; and search by channel name or by
what is on. A channel is type `channel`, which Nuvio treats as live TV. Its stream is
Dispatcharr's own address, on the host name the request came in on (so Tailscale
works), so the app's player gets picture and sound untouched. Nothing passes through
this app's ffmpeg, and the waiting and TVs-come-first rules of the web pages do not
apply: a play through the add-on takes a Dispatcharr connection the same way
TiviMate does. Empty event channels are left out. Settings has a card with the
address and a Copy button, and `/health` counts what the add-on has been asked
(`addon`). Settings: `ADDON_STREAM_HOST`, `ADDON_NOW_SKIP` (groups left out of
"On TV now", default Timeshift). Read from Nuvio TV's source (commit 3fddb18 of
29 Dec 2026), not yet tried in Nuvio itself.

Changed in 0.25.0: a third home page, "For you", chosen in Settings > Layout > Home
page. Discover and Channel list are unchanged, and Discover is still what a new
device opens on. With `MDBLIST_KEY` set, the app reads the MDBList account (read
only, every 10 minutes, six requests): watched films and episodes, part-watched
titles, the watchlist and the names of the account's lists. Nuvio reports viewing to
MDBList once MDBList is connected in Nuvio's Tracking settings. The read is kept in
`/data/me.json` (`ME_FILE`), without the key, and still serves if MDBList cannot be
reached. The page shows: Carry on watching (1 to 95 per cent watched), Next episode
(the one after the furthest watched, for series watched in the last 200 days, if
TMDB says it has been shown), On your watchlist and on TV (titles in the guide, which
open the programme page), Watchlist, New episodes coming, then the live rows, then
Watched lately. Cards open Nuvio (`nuvio://movie/<imdb>`, `nuvio://series/<imdb>`).
A switch in Settings hides the personal rows on one device. `/api/foryou` is the page
data, `/api/me` the status and counts (`?debug=1` adds the outline of each MDBList
answer: field names and sizes, never contents), and `/health` has `mdblist` and
`mdblist_counts`. The key is never sent to a browser. Settings: `MDBLIST_KEY`,
`MDBLIST_URL`, `MDBLIST_MINUTES`, `ME_FILE`. Note that the page is open to anyone who
can open Home TV, as the rest of the app is.

Changed in 0.25.1: "on TV" matching for the For you page is stricter. A series is no longer
matched to a film of the same name (a showing that looks like a film is skipped), each
match is checked against TMDB (a showing TMDB says is a different title is skipped), and
the always-on 24/7 channels are listed after real showings and marked as such.

Changed in 0.26.0: the For you page has a hero. It steps through the picks for now
(left and right arrows, or a swipe), each with its reason: carry on, next episode, on
your watchlist and on TV in the next day, new on a service. Tapping any card below puts
that title or channel in the hero; the card is ringed, and a second tap follows the
card's own link. While the hero is out of sight a slim bar is pinned at the top with
the title and the main button. **A title's main button is always Nuvio**, even from a
service row; the service, or the channel it is on, is the second button. A live
channel's main button is Watch live. Details, the Nuvio link by IMDb id, where else it
is and a trailer link come from `/api/title?kind=tv|movie&tmdb=<id>` when a card is
shown. New rows: Carry on (part-watched and next episodes together), On TV for you
(favourite channels, watchlist titles and series from the history that are on in the
next two days) and New on your services, with a chip per service. The service lists
are TMDB "discover" for the UK by where-to-watch provider (series first shown in the
last 12 months, films from the last 18 months, most popular first, no anime; 0.26.1
changed this from "an episode in the last 45 days", which let long-running shows in), kept for six hours; films already
seen are left out and series already started are marked. `FY_SERVICES` picks and
orders them (default netflix, bbc, itv, c4, c5, u, sky, prime, hbo, disney, apple,
paramount). Not on the big-screen page yet.

Changed in 0.26.2: in the hero the trailer is an icon beside the arrows, and the other
places to watch are round buttons with the source's logo, on one row with the Nuvio
button: the channel it is on (ringed red when on now), then up to four services. A
service button goes through `/go?kind=&tmdb=&svc=`, which works out the best link kept
or found for that service when it is tapped (the same link builder the programme page
uses) and sends the browser there. New episodes coming, and Next episode, now cover
every series in the history: each is asked for its air dates once a day (`/tv/<id>`),
and a series followed to its latest or previous run is listed when its next episode is
due within 45 days, or offered as a next episode when a new run started in the last 45
days, however long ago it was last watched.

Changed in 0.27.0: Search reaches beyond the guide. Under the guide's results it lists
any film or series by name from TMDB (`/api/find?q=`), marked when seen, on the
watchlist or on TV. A result opens the title's own page (`#/title/<tv|movie>/<tmdb id>`):
the same hero as For you (Nuvio first, round source buttons, trailer icon), the full
description, genres, what has been seen, where it is on TV and which services have it.
The title in the For you hero opens the same page. Carry on has films too: after the
part-watched titles and next episodes come **next films**, the next film of a series
(a TMDB collection) of which one has been watched in the last 400 days, if it is out
and not yet seen; one can also be a hero pick.

Changed in 0.28.0: one details layout. The programme page (from the guide) now opens
with the same hero as For you and the title page: when TMDB knows the title the main
button is Nuvio, the channel is the first round button (Watch live, ringed red, when
on now) and the services follow with the links the page already worked out; with no
TMDB match the main button is Watch live. The Nuvio button says what Nuvio will offer:
"Resume S3 E5" when the history gives the viewer's next or part-watched episode,
else "Play in Nuvio" (a Nuvio link opens the title, never one episode; Nuvio's own
Resume button does the rest). Under the hero a line says what has been watched,
whether this showing's episode has been seen, and which episode the viewer is on.
The episode list stays: watched episodes are ticked, it opens on the viewer's next
episode when the guide gives none, and an opened episode has "Open series in Nuvio".
The title page gains the same line, the episode list (by series) and the cast. The
detailed links, the paste-a-link box, cast and other showings are unchanged below.
`/api/programme` and `/api/title` carry `mine` (history for the title) and `trailer`.
Nuvio links no longer open in a new tab.

Fixed in 0.28.1 (layout, from Mark's phone): the live channel's round button sat lower
than its neighbours (it carried the old full-width Watch button's top gap; on a wide
screen it would also have been 260px wide), and its red ring is now drawn inside the
circle so it is the same size as the others; facts rows keep a gap after the label and
right-align a value that wraps; Back and the top-right icons line up with the text
column; the times beside the progress bar in the hero are readable over artwork; a
row of series chips that runs off the side opens on the chosen series.

Changed in 0.28.2 (Mark, 30 Dec: the live option was not obvious, and the ring had gone):
on the programme page of something that is on now, **Watch live is the main button**, in
the live red, and Nuvio is the labelled second button ("Nuvio", "Nuvio: S3 E5" when the
history gives the episode, "Nuvio: resume"); the services follow as round buttons. A
programme that is not on now keeps Nuvio as the main button with the channel as a round
button. For you and the title page are unchanged (Nuvio first), but a channel that is on
now gets its red ring back, drawn over the logo this time (0.28.1 drew it under), and a
LIVE tag on the button's bottom edge.

Fixed in 0.28.3: a title's round service buttons showed a service twice when TMDB lists
its paid tier as well ("ITVX" and "ITVX Premium"); the title routes now fold tiers the
way the programme page always did. The For you hero has an info icon beside the arrows
that opens the title's full page (the title itself was the only way in), and on a phone
the date above "For you" is shortened so four icons fit.

New in 0.29.0: the For you hero follows the time of day, and a viewing log is started
(Mark, 30 Dec: "more clever, so it changes through out the day, and learns").

- **Slots.** Part of the day (morning 05 to 11, daytime 11 to 17, evening 17 to 22, late
  22 to 05, the small hours belonging to the evening before) by weekday, weekend or
  holiday. Holiday is a UK bank holiday (read once a day from gov.uk's public list,
  `BANK_URL`; empty turns that off), Christmas week (24 Dec to 1 Jan), or the per-device
  switch in Settings > Your viewing ("Today counts as: Auto / Holiday", sent as `?hol=1`).
- **Candidates**, each scored for the slot: carry on, next episode, next film, a
  watchlist title on TV, new on a service (as before), plus what is on TV now or within
  the hour: a regular live programme (`live`), a main channel's well-rated or followed
  programme (`poplive`), a film TMDB knows (`filmtv`), and live sport (`sport`).
- **Score** = a starting weight for the kind in this part of the day (`PRIOR`, from what
  Mark said he watches when) x what the history says. For a title: how much more than
  usual it is watched in this slot (0.3 to 2.5; 1 when there is too little to tell). For
  on-demand kinds as a whole: how much on-demand viewing happens in this part of the day.
  History is MDBList's watch times plus the viewing log, each halving in weight every
  180 days. Watch times shared by three or more entries, or with no time of day, were
  marked in bulk and are left out.
- **Starting habits** until the log has evidence: `FY_SEEDS`, default
  `morning:Good Morning Britain|Everybody Loves Raymond`.
- **Live sport** is a programme on a sports channel whose title starts "Live" (Sky's own
  convention), an hour or longer, not a studio show ("Live: Sky Sports ..."). It counts
  as big when the same event is on two or more channels, on Sky Sports Main Event, or on
  channels 101 to 105. `FY_SPORT` (comma-separated words: sports, competitions, teams)
  favours matches. The event channels (1000 to 1999) are not used: their names carry a
  fixture and a time but no date.
- **Not teaching itself.** At most two picks of a kind, six scored picks, and a seventh,
  "Something different", chosen per slot from unseen titles further down the service rows
  and the watchlist. A press on a hero button is logged, and a watch that follows one
  counts half when habits are worked out. Near-ties take turns from day to day.
- **A live pick** (on now, or within two hours) has Watch live as the hero's main button
  and Nuvio as the labelled second, as on the programme page.
- **Viewing log**, `VIEW_FILE` (default `/data/viewing.json`): programmes watched through
  Home TV for five minutes or more (channel, programme, minutes, whether the hero
  suggested it) and hero button presses. TVs watching through TiviMate are not in it yet:
  that needs the Dispatcharr sign-in settings.
- `/api/fy/debug` shows the slot, the habit figures and the scored candidates. `/health`
  has `viewing_log`. `FY_ORDER=fixed` puts the hero back to its old set order.

Fixed in 0.29.1: the first real read led with "Modern Family, on at 09:55" on a Plex Shows
channel, which only ever plays that series. Live candidates now come from broadcast
channels only (not Timeshift, 24/7, Live Sport event channels or the Plex-built groups).

New in 0.30.0: the TVs' viewing goes into the log (Mark, 30 Dec: "so you can see what
live items we watch for the hero (and for continue watching)"). Needs `DISPATCHARR_USER`
and `DISPATCHARR_PASS`.

- Once a minute (`TVW_MS`) the app reads Dispatcharr's `/proxy/ts/status`, which names
  each stream and every device on it. Each device on a channel is a view, from the time
  Dispatcharr says it connected. A programme is logged when it ends, and the rest when
  the device leaves: channel, programme, its start and end, minutes watched, the device's
  address, `src: tv`. Five minutes or more only. Home TV's own streams are not counted
  here (they are logged when they end, `src: hometv`).
- The same device, channel and start is one line: a restart reads the same streams again
  and keeps the longer of the two.
- **Hero:** TV viewing is "live" history. A title or channel watched in this slot scores
  up as a live pick, and once there is enough of it the live kinds as a whole follow how
  much live viewing happens in this part of the day.
- **Carry on** gets a live side, `tvPart` in `/api/foryou`: a programme left part-way,
  watched for ten minutes or more. Still on: go back to it (not while a TV is on it).
  Ended in the last three days with a fair part unseen: "Part-watched on TV", opening
  that showing's page, where the catch-up links are. Not news, sport, or the rolling
  daytime shows, and nothing over two and a half hours.
- A programme is picked once for the hero, whether it came as a title or as a channel.
- `/health`: `tv_watch` (how many devices are on now) and `viewing_log.from_tvs`.
- It cannot tell a TV that is on from a TiviMate left running with the screen off.

Added in 0.30.1: `/api/mdb/probe?path=/lists/...` shows the outline of what MDBList's API
answers for a list path (to learn the API before building on it). GET only, list paths
only (`/lists`, `/franchises`, `/justwatch`, `/catalog`), only with Home TV's own header,
and the key is never in the answer.

New in 0.31.0: MDBList's public lists, read and scored (Mark, 30 Dec: "develop some kind
of scoring system for them as there are lots of crossovers"). Nothing on the pages changes
yet: `/api/lists/survey` shows the result (`?part=rows|folded|all|titles|franchises`).

- **Catalogue.** Popular (`/lists/top`, 50 by likes), Curated (`/lists/curated`, 50) and
  Official (`/lists/official`, 7 for films and 7 for series) come from the API. "Most
  used" and the franchise index have no API, so two snapshots of MDBList's own pages are
  in the code (`USED_SEED`: 50 lists with the people using each that week, 30 Dec 2026;
  `FRANCHISE_SEED`: the 84 most popular franchises, 23 Dec 2026); every list in them is
  then read through the API. A franchise is a list of MDBList's "system" user and its
  items are only returned by numeric id. The first 100 titles of each list are read.
  Kept in `LISTS_FILE` (default `/data/lists.json`); lists that change are read again
  after a day, the rest after a week. About 360 requests the first time. It reads the
  day's allowance first and stops if fewer than 800 requests are left. `LISTS=0` turns
  it off.
- **A list's score, 0 to 100** = standing x size x taste x what is left, where standing
  is likes and people-this-week on a log scale (use counts for more than likes), plus a
  little for being curated or in two catalogues; size marks down lists under 20 or over
  600 titles; taste goes from 0.7 to 1.3 with how much of the list's head he has already
  watched; and a list with under 16 unseen titles is marked down. Lists about anime,
  Korean drama, Hulu, discs and picture formats, adult or exploitation films, or not in
  English score 0 with the reason (`LIST_SKIP`).
- **Crossovers.** (1) One list in several catalogues is one entry with all its signals.
  (2) Lists whose heads share 60% or more of their titles, and are within three times
  each other's size, are one cluster: the best-scored is kept and the rest are named as
  folded into it. (3) A list that sits inside a much bigger one is marked "part of".
  (4) Rows are chosen best first, each later row worth less for the titles earlier rows
  already offer. (5) Titles: an unseen title gets a vote from each cluster that has it,
  weighted by that list's score and how high it sits, so several lists agreeing counts
  once each, not once per copy.
- **Franchises.** For each: released titles, how many he has watched, the first unwatched
  one in the franchise's own order. Where one franchise sits inside another and both
  offer the same next title, the smaller one speaks for it and names the bigger.

Fixed in 0.31.1: the first real read stopped after about 40 requests: four at a time with
no gap was refused by MDBList. The catalogue is now read one request at a time, 300 ms
apart (`LISTS_GAP_MS`), and a refusal (429) is waited out and tried again, up to four
times. A seed list MDBList no longer has is noted as not found for a week, not counted as
a failure and not asked for again each time. `/api/lists/survey` `state` says how many
were slowed, failed or not found.

Fixed in 0.31.2, after the first full real read (232 lists, 321 requests): a franchise's
next title is now the first unwatched one after the furthest one watched. Unwatched titles
before that are gaps (mostly seen before the watch history began): they are counted
(`gaps`) and only offered when nothing later is left. A next title released under 75 days
ago is marked `may_be_cinema_only` and scores 40% lower. A list that is left out is no
longer folded into another list's cluster, and a title that is not out yet gets no votes.

### 0.32.0: the For you rows, as decided on 30 Dec

Rows, top to bottom: hero, **Live now**, **Continue watching**, **Up next**, New on your
services, Films on TV, **Catch up**, New episodes coming, Watched lately, Watchlist.

- **Hero**: two "Something different" picks (the second of the other kind, film or series,
  where there is one). A film that can only be seen in cinemas is not offered: `filmOut`
  asks TMDB for its release dates and wants a digital, disc or TV release that has passed,
  or four months since the cinema release when none is listed. This also applies to the
  next film in Up next.
- **Horse racing** is left out of the live picks unless it is a big race (Grand National,
  Gold Cup, Derby, Royal Ascot, Cheltenham Festival, King George and the like, in the
  title or the description). Naming it in `FY_SPORT` brings it back.
- **`FY_SKIP_GROUPS`** (default `Plex Shows`): channel groups kept off the For you page.
- **Live now** replaces "On TV for you": favourite channels with something on, then
  watchlist titles on now, the live picks that are on now, and series from the history
  that are on now. Nothing that starts later. A title here leads with Watch live.
- **Carry on** is split: Continue watching (part-watched, on a TV or in Nuvio) and Up next
  (next episodes, next films).
- **On now** is gone from this page (Discover and the Guide have it).
- **Films on TV** is ordered by `time x rating x list standing`: on now or soon first, well
  rated first, and a lift for films well placed in the MDBList lists that are kept.
- **Catch up** replaces "Shown this week": programmes already shown on channels whose
  broadcaster has an app, scored by how recent, prime time, main channel, a series in the
  history, watched live before, left part-way on a TV, and TMDB's rating. It learns: a
  programme or channel caught up on from this row before counts for more (taps logged
  with `why: catch`). A card's button is `/go/catch?ch=&s=`, which works out the best
  link into the broadcaster's app when tapped (this episode, else the programme page) and
  falls back to the showing's page in Home TV.
- **Any row can be switched off** on a device: Settings > Layout > Rows on the For you page.

0.32.1: **Catch up is first run only.** A series TMDB knows is kept only if it had a new
episode in the fortnight before the showing, so repeats of older series (the comedies on
E4 and the like) drop out; a programme TMDB does not know is kept only from channels 101
to 105; one left part-way on a TV stays. And the shows that the `FY_SKIP_GROUPS` channels
are for (the channel names, so Gavin & Stacey, The IT Crowd, Modern Family, Ghosts) are
kept out of **every** For you list by title, not just off Live now.

0.32.2: **the same event on two channels is one pick.** Channels word a title differently
("Live 3rd Women's T20 SA v IND" on one, "Live Women's 3rd T20 - SA v IND" on another), so
live titles are compared as sets of words in any order (seven in ten shared is the same),
and a fixture "X v Y" also matches when both sides match however the rest is worded or
shortened ("Perth.S v Sydney.T", "Perth Scorchers v Sydney Thunder"). The two showings
must also overlap in time. The lowest channel number is kept; a pick's `also` lists the
other channel numbers. Applies to the hero's picks and the Live now row.

### 0.33.0: a cast member's page

A cast picture on a programme or title page opens `#/person/<TMDB person id>`. Nuvio has
no link that opens a person (its links take a film or a series id only), so the page is
Home TV's own: what they have been in from TMDB (`/api/person?id=`), best known first,
each row marked seen, on your watchlist, or on TV, with tabs for Not seen, Seen, Films,
Series and On TV. A row opens the title's page, where Nuvio is the main button. Chat
shows, news and appearances as themselves are left out; from the crew list only
directing and writing count. Kept a week. Title answers are re-read once (cache key
`w4`) so that cast lists carry the person ids.

0.33.1, from the first real use (Omar Sy's page marked Inferno "On TV"; the showing was a
1953 film of the same name):

- **A film of the same name from another time is a different film.** The guide's year is
  now also read from a description that starts with it ("1953. Drama. ...") or has it in
  brackets near the start. With a year, a TMDB film more than three years away is never
  chosen; a film-length programme with a year is searched as a film of that year first.
  Kept matches are asked again (cache key `find3`).
- **"On TV" marks are checked.** On the cast member page and in the any-title search they
  went by title alone; each showing is now checked against TMDB, as title pages do.
- **Cast member page:** a lead role counts for much more than a small part in a big film,
  and a series counts by how many episodes they are in. On All, what you have seen is a
  strip of posters at the top and the list below is the rest.

0.34.0, For you on the big screen (`/tv`), the page the Android TV app will show:

- **Home on `/tv` is now For you.** The same rows as the phone page, in the same order,
  from the same `/api/foryou` answer: For you now (the picks), Live now, Continue
  watching, Up next, New on your services, Films on TV, Catch up, New episodes coming,
  Watched lately, Watchlist. The row switches and the personal rows switch from the
  phone Settings apply here too (same stored settings).
- **A hero pinned at the top follows the focus.** It has no buttons of its own: it shows
  the card the remote is on (why it is offered, where, title, details, description).
  Title details arrive about half a second after a card is focused. The rows move
  under it, and the row in focus always sits directly below it.
- **OK on a card:** a channel that is on now plays; a film, a catch-up showing or a later
  showing opens the programme panel; a title opens its ways to watch (Watch live first
  when it is on now, otherwise Nuvio, then up to four services, Trailer, Back).
- **Classic is kept.** Settings on `/tv` has Home page: For you or Classic. Classic is
  the page as it was (spotlight, On now, Carry on watching, Films, Shown this week,
  Catch up). Until `/api/foryou` has answered, Classic is what shows.
- On a short stage (Extra large text) the hero shows one line of description and no hint.

0.34.1 and 0.34.2: `/app` is the Android TV app's install file, the address to type into
the Downloader app on a TV (`192.168.1.29:8412/app`). 0.34.1 forwarded to GitHub; from
0.34.2 the file is served from Home TV's own folder (`/data/app/home-tv.apk`), where the
NAS builder puts it, so nothing is published. `/api/app` says which build is there.
`window.hometvBack()` and `window.hometvStop()` on `/tv` are for that app (Back, and
stopping the stream when the app leaves the screen).

0.35.0, from the first evening on the Shield (30 Dec):

- **The hero on `/tv` steps through the picks.** It takes the focus itself: Left and Right
  go through the picks (dots show which), OK acts on the one shown, Down goes to the rows.
  With the focus on a card below, the hero shows that card, as before. The "For you now"
  row is gone, since the hero is that list.
- **New on your services has its service chips** on `/tv`: All, or one service at a time.
- **Search on `/tv` finds any film or series**, not only what is in the guide (the phone
  page's `/api/find`), under "Films and series"; OK opens its ways to watch.
- **The Search box and the TV's keyboard.** The box takes typing only after OK is pressed
  on it, so the keyboard does not appear just because the focus landed there. The
  keyboard's Search key, Back, Down or Up end the typing and put the keyboard away.
- `/api/app/log`: the Android TV app reports here which TV it is on, which apps it found
  and what happened at each hand-off of a link (kept beside the app file, newest first).

0.35.1: the Live TV tab is gone from `/tv` (Mark, 30 Dec: "Why is there a live tv and guide
tab?"). The menu is Home, Guide, Search, Settings, as on the phone and PC. In the Guide, OK
on a channel's name plays it; OK on a programme opens its panel, with Watch live in focus
when it is on now.

### 0.36.0: one set of pages for web and TV (30 Dec)

Mark, 30 Dec: "we need one code set, built around the Web app, which looks better, acts
better, has more features all round, including the player". So the pages a phone and a PC
use can now be driven by a remote. The old TV page stays, and stays the default, until he
picks the new one.

- **Where.** `/tvw` is always the web pages in TV mode. `/tv` shows the old TV page until
  the TV chooses otherwise: Settings (old page) > Big screen version > New. From then on
  that TV's `/tv` is the web pages. The way back is Settings > This TV > Old TV page, or
  the address `/tv?old`. The choice is kept per TV (`hometv.tvui`).
- **What changes on a TV, and nothing else.** A TV layer at the end of the first part of
  `app.js` (`if (TVW)`), and one block of `html.tvw` rules at the end of `app.css`. The
  pages themselves are the same code, so a change to the web version reaches the TV.
- **Size.** The page is laid out at a fixed width and fitted to the screen: 1280 Normal,
  1120 Large (the default), 960 Extra large. The TV app (0.1.4 on) honours the page's own
  width; a browser that does not is zoomed instead. Settings > This TV > Text size.
- **Moving.** Arrows move to the nearest thing that way, within the part of the page the
  focus is in first (side menu, hero, rows). Left from the first thing goes to the side
  menu. Where there is nothing to land on, Up and Down scroll the page.
- **For you.** The hero is pinned to the top half and shows whatever card the focus is on.
  OK on a card goes up to the hero's buttons (Nuvio first, then the services, then the
  full page); Down or Back returns to the card. Left and Right at the ends of the hero's
  buttons step through the picks.
- **Back.** Ends typing; closes the channel list, the options or a programme panel; leaves
  the player (and stops the stream: there is no small player on a TV); otherwise goes back
  a page, to the thing the remote was on. On Home it goes to the top, then says "top" so
  the app can ask before leaving.
- **Typing.** A box takes typing only after OK is pressed on it, as on the old TV page.
- **Player.** Fills the screen. Up and Down (and the channel keys) change channel while the
  controls are hidden; OK shows the controls; Channels opens the list.
- **Not on a TV.** "Paste a link" and the add-on address row are hidden. A TV starts dark
  and on For you.
- The old TV page gains one row at the top of its Settings, Big screen version, and both
  versions report the screen size they found to `/api/app/log`.

0.36.1: on the real system the first page arrives a few seconds after the side menu, so the
focus landed on Home in the side menu and stayed there. A landing place chosen by default is
now bettered once the page has drawn its main button, until the remote is first touched.

0.36.2, TV mode only: a change of channel inside the player stops the old stream at once and
holds the new one for 0.6 seconds, so a run of presses on the remote starts one stream, not
one per channel passed. Rows that slide sideways no longer clip the focus ring, and on a
service chip the row's heading and cards stay in view.


### 0.37.0: the TV version on Nuvio's pattern (31 Dec)

Mark, 31 Dec, after a morning with 0.36 on the TVs: "The hero with all the options does not
work as it is too hard to scroll through because of all the buttons. So let's pull UXUI from
Nuvio", then "Dive straight in... each card changes the hero focus. A click opens details
page... I'm happy for live content to also open the details page."

No fork. Nuvio's pattern and numbers, read from NuvioTV (`ModernHomeContent.kt`,
`ModernHomeHero.kt`, `DetailBackground.kt`, the theme token files) and NuvioWeb (GPL-3.0),
rebuilt in Home TV's own TV layer. All of it is TV mode only (`TVW`, `html.tvw`).

- **Home.** The hero is the top half and only shows: words on the left, the picture on the
  right 72% fading into the page at its left and bottom edges (Nuvio's gradient stops).
  Nothing in it takes the focus. The picks, which had the hero's arrows, are now the first
  row, "Picks for now". Films on TV are hero cards too, so every card shows in the hero.
- **The hero follows the card** once the focus has rested on it for 350 ms (400 when moving
  fast), with a fade out and in, so running along a row does not redraw it per card.
- **Rows.** The row in focus always comes to the same place just under the hero; the card
  in focus comes to the row's left edge. All scrolling is smooth. A held arrow steps every
  110 ms.
- **OK on a card** opens its page: a film's or a series' own page, the programme's page for
  something on a channel. Settings > This TV > On select switches that to Play (Nuvio, or
  the channel when it is on now).
- **Focus.** A button changes colour (light, dark text); a thing with a picture gets a 2 px
  light border and grows 3%. Both ease over 180 ms. No ring, no glow. A chosen chip is a
  mid tone and a chosen setting is the highlight colour, so neither is mistaken for the
  focus.
- **Title and programme pages.** The picture fills the screen behind the page, clearest on
  the right, and fades to 15% once the page is scrolled (400 ms). The first screen is the
  title, what it is, and one line of buttons: the main one, then the round ones (the
  trailer and favourite buttons join that line). Further down, the thing in focus comes to
  the middle of the screen.
- **Back on Home** goes to the first card of the first row, then hands over to the TV app.

Not done yet from Nuvio: the side menu collapsed to icons; a long-press menu on a card;
trailers playing in the hero; poster-shaped cards; logos in place of titles.

### 0.38.0: icon side menu, Nuvio's title page, every move a glide (31 Dec)

Mark, 11:24, with 0.37 on the TV ("Great update"): the side menu uses too much space
(Nuvio has icons, opening on Back or all the way left); the title page still jumps (to the
Resume button, to the table of info) and says too much; copy Nuvio for series and episodes;
use Nuvio's details page with our button strip. TV mode only.

- **Side menu.** Icons only, 68 wide, on the four main pages. It opens out over the page
  (the page does not move) when it has the focus: Left from the first thing on a line, or
  Back on Home. Back again there is for the TV app. A title's or a programme's page has no
  menu, so it has the full width.
- **Title page.** Nuvio's order on the first screen: title, the line of buttons, who made
  it, what it is, the description. The About text, the "You are on" card and the table of
  facts are left out on a TV: everything in them is already on the first screen.
- **Episodes.** Season chips, then one line of picture cards that slides (picture, number,
  name, what happens, length, date, a tick when watched, "you are here"). OK on a card opens
  the series in Nuvio; a Nuvio link cannot name an episode.
- **Glide.** Every move of the page, down or sideways, is animated by the TV layer itself
  (ease-out, about a third of a second), not left to the browser, so it is the same on a TV
  whose animations are switched off. On a details page the line in focus settles in the
  middle of the screen; the top buttons bring the page back to the top.

0.38.1: coming up or down into a line of choices lands on the one in use (the season being
shown, the episode he is on, the setting chosen), not whichever is nearest.

Still to do on this pattern: the programme page's body (still the phone's list of
sections); title logos; a long-press menu; trailers in the hero.

### 0.39.0: the whole description, trailers in the page, More like this, bigger cast (31 Dec)

Mark, 12:17: how is the text on a details page opened to read it all (Nuvio just shows it);
Nuvio plays the trailer without leaving for YouTube, has bigger cast pictures and a "More
like this" line.

- **Description.** On a TV the first screen shows the whole description, as Nuvio does.
  Nothing to open.
- **Trailer.** On a TV, OK on the trailer button plays it over the page in a YouTube frame
  (`youtube-nocookie.com/embed`), not in the YouTube app. OK pauses, Left and Right skip
  ten seconds, Back closes, and it closes itself at the end. The TV app from 0.1.5 lets a
  frame inside the page load where it is.
- **More like this.** `/api/title` gains `more`: TMDB's recommendations, twelve at most,
  kept a week. A line of cards at the foot of a title's page, on every device.
- **Cast.** Pictures 104 across on a TV (56 before).

### 0.40.0: ratings from the rating sites; watchlist and watched buttons (31 Dec)

Mark, 12:17 and 12:50: Nuvio shows more ratings, and can add to the watchlist and mark as
watched. He agreed that Home TV may change those two things on his MDBList account, which
until now it only read. The episode screen (Nuvio's long press) is not being built: Nuvio
cannot be opened on an episode, so it would add a step and nothing else.

- **Ratings.** `/api/title` gains `ratings`: IMDb (out of 10), Rotten Tomatoes critics and
  audience, Metacritic, Letterboxd (out of 5) and Trakt, read from MDBList
  (`/tmdb/movie|show/<id>`), one read a title, kept three days. A title's page shows them as a
  line under the facts, which no longer say "Rated". On a TV they stay on one line.
- **Watchlist.** A round button on a title's page (top right on a phone or PC, on the
  buttons' line on a TV): add to the watchlist, or take off. Films and series.
- **Watched.** A second round button, films only: mark as watched. Taking the mark off
  removes the film from the history on MDBList, so it asks for a second press. A series is
  watched episode by episode, which stays in Nuvio.
- **How it changes the account.** `POST /api/me/mark` (`{what, on, kind, tmdb}`), taken only
  from Home TV's own pages (header `X-Home-TV: mark`). It sends one request to MDBList
  (`/watchlist/items/add|remove`, `/sync/watched`, `/sync/watched/remove`, the same shapes
  Nuvio's own app sends), updates what the app holds at once, and reads the account again
  twenty seconds later. Nothing else on the account is ever changed, and nothing is changed
  without a button press. `MDBLIST_READONLY=1` hides the buttons and refuses the route.

### 0.40.1: the TV's browser may not zoom; typing starts on key release (31 Dec)

Mark on the Shield with app 0.1.5, 14:36: the Guide's panel was off the side, then
everything was scaled wrong (both edges cut off, the side menu gone); a channel started
behind a huge play sign; OK on the Search box flashed the keyboard up and away.

- **Scale.** From 0.36 the TV version asked the TV app's browser for a wider view
  (1120 or 1280 across) and let the browser shrink it to the screen. App 0.1.4 was the first
  to honour that, and on the Shield the browser then zoomed itself back in, showing the
  middle 960 of 1120. Now the view is always the device's own width, fixed at scale 1 and not
  allowed to zoom (`user-scalable=no`, minimum and maximum scale 1); the text size setting
  works by the page's own `zoom` alone, which is how app 0.1.2 ran it. The old TV page pins
  the scale the same way. The page also puts itself back if the browser scrolls it sideways.
- **Typing.** OK on a box now starts the typing when the key is let go, and an Enter in the
  first 0.7 seconds is not taken as "done": the TV's keyboard was getting the tail of the
  same press and closing itself.
- **Player.** The video has a blank stand-in picture, so the browser no longer draws its own
  play sign across the screen while a channel starts.
- The screen report to `/api/app/log` now carries the browser's own zoom and scroll width.

### 0.41.0: the TV app's own player for live TV, first version (31 Dec)

Mark, 16:01 and 16:09: pull in what sources and plays streams, so Nuvio becomes a choice.
Agreed order: a native player for live TV, then films and series from his AIOStreams add-on
through the same player, then progress reporting and the polish. This is step one.

- **How.** The TV app (0.1.6 on) carries Google's Media3 player (ExoPlayer), the engine
  under Nuvio's player too. It decodes the picture with the TV's own decoders on a surface
  **behind the page**; the page goes see-through where the video was (`html.nplay`) and keeps
  drawing the controls, the channel list and the messages. One set of pages still.
- **What the page asks of the app:** `HomeTVApp.playerLoad(address, fit)`, `playerStop()`,
  `playerFit(how)`, `playerPause(on)`. What the app tells the page, through
  `window.hometvPlayer(event)`: `playing` (first picture), `format` (codec, size, frame
  rate, HDR kind, decoder: noted once a channel at `/api/app/log`), `error`, `ended`.
- **The stream** is Home TV's own (the same `/hls/...` address the page's player takes), so
  the connection count and the TVs-come-first rule are unchanged. Sound is still the stereo
  AAC Home TV makes; surround is a later step.
- **If it fails.** No picture within 20 seconds, or an error before one: the app's player is
  stopped and the page's own player takes the same stream, and that is noted. Settings >
  This TV > Player for live TV switches between the two; an app without a player (0.1.5 and
  before) sees no change.
- **Not in this version:** pause, sound track and subtitle choice, frame-rate matching,
  surround sound, films and series.
- `/api/app` now also says how the last app build went; `/api/app?log=1` adds the end of its
  log, left there by the builder.

Not built yet: sound track choice, subtitles, reminders.

### 0.41.1: a second app download, /app2 (31 Dec)

The NAS builder can now make a second app: TVphile's own code under our name ("Home TV base", see
`tools/home-tv-base`). Home TV serves it at `/app2`, and `/api/app2` (with `?log=1`) says which build is there and
how the last build went. `/app` and `/api/app` are unchanged and still serve the thin Home TV app. Nothing else in
Home TV changed.

### 0.42.0: the page inside the TVphile-based app (31 Dec)

"Home TV base" (TVphile's code with our Discover screen, `tools/home-tv-base`) shows `/tvw` as its Discover screen.
The app says so by offering `HomeTVApp.playChannel`. There, and only there:

- a live card (any link to `#/watch/<id>`) asks the app for the channel by name and the page stays where it is; the
  page starts no stream of its own
- the menu reads Home, Live TV, TV guide, Sports, Radar, Nuvio, Search, Settings; the four in the middle open the
  app's own screens (`HomeTVApp.openScreen`) and Nuvio opens the Nuvio app (`HomeTVApp.openApp`)

Nothing changes in a browser, on a phone, or in the thin app. Tested on the stand-in against a fake app (t47, 18 of
18); the app itself is compiled on the NAS and first run on a TV by Mark.

### 0.43.0: rows ready to draw, for the app's own Discover (31 Dec)

`GET /api/discover` gives the For you page as rows of cards ready to draw: the same content and order as the page's
own rows (`drawForYou` in `app.js`), worked out on the server (`discoverRows` in `server.js`) so the TVphile-based
app only has to draw them. Each card carries what it shows (title, a line under it, a tag, a picture, progress), what
the hero says when it has the focus (why it is here, facts, description, backdrop), and what OK does: `channel` (play
it in the app), `page` (a page of Home TV, by its `#/...` part), `link` (a Home TV link that sends on to a service's
app, as catch-up does) or `app` (another app's link). Rows: picks, live, continue, upnext, new, films, catch, soon,
recent, watchlist; empty rows are left out, and the personal ones need MDBList connected.

The page gains `window.hometvPlain` (true when no trailer, text box or programme sheet is open over it), which the
app uses to tell when Back should leave a page it opened. Nothing else changes for a browser, a phone or the thin app.
Tested on the stand-in: 10 rows from the test data, every card with a title and something for OK to do.

### 0.44.0: a title's page ready to draw, and the top source for a film (31 Dec)

For the app's own title page (`tools/home-tv-base`, step N2):

- `GET /api/discover/title?kind=movie|tv&tmdb=N`: one film or series as a page ready to draw: the hero's words (kicker,
  facts, ratings, description, who made it, where the viewer is), the buttons in order, each saying what OK does
  (`play`, `app`, `channel`, `page`, `link`, `mark`), a series' seasons and the one to open on, the cast, More like this.
- `GET /api/discover/season?tmdb=N&n=S`: a series' episodes with full picture addresses, a tick on the ones watched and
  the one the viewer is on.
- `GET /api/discover/play?kind=movie&tmdb=N` (header `X-Home-TV: play`): the top source for a film from the
  **AIOStreams add-on**, for the app's own player: the first source in the add-on's own order that has a plain address,
  with the title, poster, running time and how far it was watched. Asked once per film per ten minutes.

New setting, **`AIOSTREAMS_URL`**: the add-on's manifest link (or the same without `/manifest.json`). It carries the
viewer's own details, so it is typed into the app's settings on the NAS by the viewer, and it is never logged, never
sent to a page or the app, and not written to the cache file. Until it is set there is no Play button and
`/health` says `aiostreams: address not set`. The address of the source itself does go to the app, since that is what
plays; only a request with the app's header gets it, and Home TV is reachable only on the home network and Tailscale.

Nothing changes for a browser, a phone or the thin app. Tested on the stand-in against a stand-in add-on (t49, 19 of
19). **Not tested against the real add-on**: what it answers is read as the usual Stremio stream list (`streams[]` with
`url`, `name`, `description`, `behaviorHints`), which is what its documentation and other players use.

### 0.48.0: Browse, his Nuvio collections with rows from the Xperience add-on (1 Jan 2027)

For build 9 of the app. Nothing older changes.

- **Two sources.** The layout (collections, folders, artwork, which catalogues each folder shows) is a copy of his
  Nuvio account's collections, handed over with `POST /api/browse/layout` (header `X-Home-TV: browse`) and kept in
  `BROWSE_FILE` (default `/data/browse.json`). It holds no address. The rows' contents come from his Xperience
  catalogue add-on, whose address is the new setting **`XPERIENCE_URL`** (private: never logged, kept in a file, or sent
  to a page or the app). One question to the add-on at a time, answers kept an hour in memory, the list of catalogues
  six hours.
- `GET /api/discover/browse`: the collections and their folders with covers. `GET /api/discover/folder?c=&f=`: a
  folder's rows by name (the catalogue's name without the folder's name in front; a film row and a series row of the
  same name each say which). `GET /api/discover/row?c=&f=&r=`: a row's titles, each with the number the app opens it by.
- `GET /api/discover/title?tmdb=<a number below zero>` is an IMDb number (tt0162222 is -162222): the add-on names most
  titles that way.
- `/health`: `xperience` and `browse_layout`.
- If the folders change in Xperience or Nuvio, the layout has to be handed over again; the rows follow by themselves.
- Tested on the stand-in against a stand-in add-on: t53, 14 of 14; t50, t51, t52 unchanged.


### 0.48.1 and 0.48.2 (1 Jan 2027)

- **0.48.1:** the Browse layout keeps catalogues whose names have `=` or `?` in them (19 of his 381 were left out by
  0.48.0's rule for what a name may look like). They are only ever sent encoded.
- **0.48.2:** **a Catch up card opens that showing's own page**, not the broadcaster's app (Mark: "I thought they would
  jump to the series page first rather than straight to itvx. Play is still the preferred option to watch, source apps
  are a choice"). The card's `go` is `{type:'page', hash:'#/prog/<ch>/<s>'}`, which the app from build 7 draws itself.
  On that page: Play for the episode the guide names, then Sources (the broadcaster's app is first in its "other apps"
  part, as "Catch up on ..."), then Series page. For a series whose episode the guide does not name, nothing can be
  played from the showing, so **Series page is the main button** and there is no "Play on ITVX" button; the app stays
  under Sources. A programme Home TV cannot match to a title still gets "Play on <app>", as nothing else can play it.
  The web page's own Catch up row is unchanged.


### 0.49.0: part-watched positions from the app's player (1 Jan 2027)

For build 11 of the app. Agreed by Mark on 1 Jan 2027 ("Yep") as a wider write to his MDBList account.

- `POST /api/discover/progress` (header `X-Home-TV: play`), body `{kind, tmdb, s, e, pos, dur}` in milliseconds. Under a
  minute in, under 1%, or past 95% is not kept (the end of a play is `/api/discover/watched`).
- **Kept on the NAS** in `POS_FILE` (default `/data/positions.json`): one place per film, one per series (the latest
  episode). Dropped when the title is watched later, when MDBList's list had it and no longer does (finished or taken
  off in Nuvio), when MDBList holds a later, different place (carried on in Nuvio), or after 120 days.
- **Saved on MDBList** as a paused playback: `POST /scrobble/start` then `POST /scrobble/pause`, body
  `{movie:{ids}, progress}` or `{show:{ids, season:{number, episode:{number}}}, progress}` (percent). Neither call marks
  anything watched. If MDBList does not take it, the place is still kept here and the answer says so.
- The places kept here are folded into the part-watched list read from MDBList, so Continue watching, a title's page
  ("Resume") and Play all see one list. Play's answer gains `pos` (milliseconds, 0 when only a percentage is known) and
  `at` (when that was noted).
- `/health`: `positions` (how many are kept) and `position_report` (the last one: what, percent, sent or not, the shape
  of MDBList's answer, never a key).
- Nothing is sent for live TV, and nothing for Nuvio's own plays (Nuvio reports those itself).


### 0.49.1 and 0.49.2: from Mark's photos of build 11 (1 Jan 2027)

- **On now on a title's card.** A film or series that is on a channel now (Wonka in Picks for now) had the green
  mark in the hero but no "On now" on its card; a channel's card had it. Also "A evening regular" is "An evening regular".
- **Continue watching is latest first**, whether it is live TV left part-way or something stopped in the app's player
  (the TV ones all came first, so a film just stopped was sixth).
- **A new episode due today stays in New episodes coming until it has been shown.** On the day itself it fell out of the
  row (the rule was "after today") and, for a series last watched long ago, out of Up next too. Now: the guide's showing
  of it today decides (the one numbered as that episode, else the first from 17:00, else the last of the day). Until
  that showing ends the card says "Today 20:00 · 101 BBC One" (OK plays the channel once it is on); after it, the
  episode is in Up next. Not in the guide at all: it counts as out.
- **Matching a guide programme to a title:** a result found under another name stands when the guide's title is one of
  the names TMDB lists for it ("Zootropolis" is "Zootopia" there; it had only a Back button); "Part One" equals
  "Part 1"; and for two series of one name, the British one is taken on a British broadcaster's channel (The Traitors).
  Kept answers are asked again (`find4`). A film found under another name keeps the guide's name on its page.


### 0.54.0: a "Now watching" card, and a favourite's own match channel (2 Jan 2027)

- **Now watching.** `/api/discover?watching=<channel name>`: the TV app names the channel it stopped when Discover
  opened, and the answer has a card for it as the first of Picks (what is on it now; OK plays the channel). Any other
  card in Picks for the same channel gives way. A name Home TV does not know still gets a card that plays it by name.
  Mark: "When I go to discover, it stops the current feed, and I have to go back to Guide to find it"; he chose the
  card alone, with the channel still stopped while browsing.
- **A favourite's match channel.** An event channel of the Live profile named for a favourite ("UK: EPL LIVERPOOL" for
  the favourite Liverpool) is a card in Your sport, marked "Match channel", after what is on now. The guide holds no
  fixtures for these channels, so the card is always there. Named favourites only: a followed competition would bring
  every club's channel. Test: t59.

### 0.53.0: competitions can be followed one by one, and "big" is a list of events (2 Jan 2027)

Mark: "Big only should not mean BBC1 etc. They have very little sports coverage these days. You'll need to research
which events are large and see if a match exists in the schedule. Football, how do i select a league? I dont want every
football game."

- **A catalogue of competitions** per sport (`COMPS`, about 120): each with the forms a guide uses ("PL", "SNF", "EFL",
  "SPFL", "UCL", "3rd Test") and whether it is big. A programme's competition is read from its title; from its
  description only by a full name.
- **Big** is no longer "on one of the five main channels". It is a competition marked big and named in the title, or a
  final of anything. The big ones come from the UK's listed events (the Olympics, the World Cup and Euros, Wimbledon,
  the Grand National and the Derby, the Ryder Cup, the Open, the Six Nations, the Rugby World Cup) and each sport's own
  majors (the tennis and golf majors, the Ashes, the darts World Championship, snooker's three, an F1 race and so on).
- **Following a competition:** `POST /api/sports` with `act: 'comp'`, `id` and `on`. A followed competition is offered
  whatever its sport's level, so football can be left with no level and only the Premier League followed. On the page:
  each sport has Competitions, a set of chips; a dot marks a big one.
- **0.53.1:** the Catch up row is in time order, the latest showing first (which programmes are in it is still by
  score); two competition names are plainer on a card (World Darts Championship, EFL).
- `GET /api/sports/why?t=&d=&ch=` says what the list makes of one title: its sport, competition, whether it is big, and
  whether it is offered. For tuning. A new sport, "Olympics and multi-sport games". Test: t58 (46 checks).

### 0.52.0: the household's sports list (2 Jan 2027)

Mark: "I dont watch tennis unless a big tournament ... the darts was on a different channel, whilst a football match was
on main event. I should have been offered both", then "it needs to be more detailed, teams, players, events, channels".

- **One list for every screen**, kept in `SPORTS_FILE` (`/data/sports.json`): a level for a whole sport (`always`,
  `big`, `never`, or none) and favourites: a team, a player, a competition, a channel, or words as typed. Each
  favourite has names to look for and its own level (`always` or `big`).
- **Matching is against the guide itself.** A live event is a programme of an hour or more whose title starts "Live", on
  a sports channel (or on one of the five main channels when its title names a sport). Its sport comes from its title,
  then its description, then the channel's name. A favourite matches when one of its names is in the title or the
  description as whole words, or the event is on a favourite channel. No fixtures are fetched from anywhere.
- **What it changes.** A favourite, or a sport set to always, is wanted on any channel: it scores high, may lead Picks
  while it is on, and is in Live now. A sport set to never is not offered (a favourite in it still is). Big only: on
  BBC One, BBC Two, ITV 1, Channel 4 or 5, a final, or one of that sport's majors. A sport with no level is scored as
  before and no longer leads (0.51.0 let any "big" event on a watched channel lead, which put tennis first).
- **Your sport**, a new row after Live now: wanted events on now and in the next twelve hours, each once, on now first.
  On the TV app's Discover (`sport`) and on the For you page. It can have titles hidden like any row.
- **Routes.** `GET /api/sports` (sports with their level and how often each was watched live, and the favourites);
  `GET /api/sports/search?q=` (teams, players and competitions from Wikidata, only entries that name a sport, plus the
  household's own channels; kept a day); `POST /api/sports` with header `X-Home-TV: sports` and `act` of `level`,
  `add`, `remove` or `set`. `/health` has `sports`.
- **The page:** Settings, Sports, "Sports and favourites" (`#/sports`) on the phone and PC page.
- **0.52.1, seen on the real system:** a "big" event is read from the title alone (a description that mentioned a
  Wimbledon champion made an ordinary tennis tie big); a competition's names also include the one without its
  organiser in front ("World Darts Championship" for "PDC World Darts Championship").
- Why not SofaScore or TheSportsDB: SofaScore offers no API and keeps favourites inside its account; TheSportsDB's
  free key gives one exact-name result per search. Wikidata is open and was already used here. Test: t58.

### 0.51.0: Picks lead with what is on now; a title can be hidden from a row (2 Jan 2027)

From Mark's photos of the evening of 1 Jan ("why is a 11am show on picks for you in the evening? It also led with Not
Going Out, a catchup show, when the live darts was near the end of the list") and his request for "an option to mark a
card 'Ignore from row'".

- **Picks, what leads.** Up to two cards lead because they are on now and are his: on his watchlist, a live regular
  or a morning seed, a series he follows, a programme he left part-way that is still on, or live sport that is both
  big (on Main Event, a main channel, or two channels) and on a channel or of a kind he watches. A programme leads
  only in its first half; sport while it is on. Not when the same title scores higher as something on demand (his
  next episode beats a repeat). Then the rest by score as before. `FY_LEAD=0` switches it off.
- **Picks, part-watched TV.** A programme left part-way on a TV is a pick while it is still on and for two hours
  after it ends. After that it is in Continue watching only (three days, as before).
- **Hidden titles.** `POST /api/discover/hide` (header `X-Home-TV: play`, body `{row, t, hide}`; `hide:false` puts it
  back) takes a title out of one row: `picks`, `live`, `continue`, `upnext`, `new`, `films`, `catch`, `soon`,
  `recent`, `watchlist`. Kept by the title's plain form in `HIDE_FILE` (`/data/hidden.json`), so every episode of a
  hidden series is hidden in that row; other rows are not touched. Catch up, Picks and New on your services fill the
  gap with the next title. `GET /api/discover/hidden` lists them; `/api/discover` and `/api/foryou` carry `hidden`
  (how many); `/health` has `hidden_titles`. The phone and PC page reads the same data, so it leaves them out too;
  it has no button for it yet. Test: t57.

### 0.49.3 and 0.50.0: links into the catch-up apps (1 Jan 2027)

- **0.49.3, a test, to be taken out:** a BBC programme's Sources list offers the same episode as five kinds of link
  (`LINK_TEST=0` switches it off). On the Shield none lands on the programme: its iPlayer (Nvidia's build) declares no
  link of any kind.
- **0.50.0, ITVX's and 5's own listings** (agreed by Mark, "Yes pls"; `LISTINGS=0` switches both off). The apps on
  the Shield say they take an ordinary web address for a programme and for an episode, but the address is made of the
  service's own ids and names:
  - **ITVX:** its search (`textsearch.prd.oasvc.itv.com/search`) gives the programme's id; the programme's page on
    itv.com lists every episode with its id, numbers and when it last went out. Link:
    `https://www.itv.com/watch/<ITVX's name>/<programme id>[/<episode id>]`, ids with `/` written as `a`. The episode
    in a slot is the one ITVX says went out then (within ten minutes; an hour earlier for a +1 channel), else the one
    with the guide's series and episode numbers, else only the programme's page.
  - **5:** its listing (`corona.channel5.com`) gives the programme's name in addresses and each episode's. Link:
    `https://www.channel5.com/show/<name>[/<season-N>/<episode's name>]`. The episode is found by the guide's numbers,
    else by the episode's name in the two latest series. (An episode's address is a name, not a number, so it cannot be
    built from the numbers alone.)
  - One question at a time with a gap (`LIST_GAP_MS`, 400); a search is kept three days, a programme's episodes six
    hours; asked only for a programme that is on an ITV or 5 channel, or that TMDB lists on the service. `/health`
    `listings` counts the questions and the failures. Nothing is played or downloaded from either service.
- **0.50.1, seen on the real system.** itv.com's programme pages do not answer this app (every request timed out, nine seconds each), so they are not asked unless `ITVX_PAGES=1`: an ITV series goes to its programme page by ITVX's id, a one-off to the programme itself, not to the exact episode of a series. 5: a guide title with the episode after a colon ("World's Strongest Man: 2026: The Final") is matched to the show and the episode's name; with no number and no name, an episode is taken by when 5 added it, only if exactly one fits the showing's time.

### 0.47.0: the app's search, and a film's showing is the film's page (1 Jan 2027)

For build 8 of the app. Nothing older changes.

- `GET /api/discover/search?q=`: one answer ready to draw, in three parts. `tv`: what the guide has (the same list and
  order as `/api/search`: on now, then coming, then shown), each with its showing and words for when and where.
  `titles`: any film or series, on TV or not. `people`. The last two are one question to TMDB, kept for a day.
- `GET /api/discover/prog`: a programme matched to a **film** is now the film's own page with the showing on it (the
  film's name, facts, description and picture; when and where it is on above and below; no button to a second page).
  An episode's showing is unchanged: its own words, and a Series page button.
- "On later" on a title's page says "On today 18:11", not "On Today 18:11".
- Tested on the stand-in: t52, 8 of 8; t49, t50 and t51 unchanged.

### 0.46.0: programme and cast pages for the app, three main buttons (1 Jan 2027)

For build 7 of the app (`tools/home-tv-base`), which says so with `v=7`. Builds 5 and 6 are given what they had.

- `GET /api/discover/title?...&v=7`: `buttons` is now three at most, **Live** (when it is on now), **Play** (the
  add-on in the app's player; with no add-on address, Nuvio; with neither, the first service) and **Sources**.
  New beside it: `icons` (Trailer, Watchlist, Watched), `others` (Nuvio and the services' links, for the Sources
  list), `also` (the services as a name and a logo), `later` (when it is on TV, in words), `aio` (the add-on can be
  asked) and `pk`, `pt` (what Play and the marks are about).
- `GET /api/discover/prog?ch=&s=&v=7`: one programme of the guide as a page ready to draw, in the same shape. Matched
  to a film or series it carries that title's ratings, cast, icons and ways to watch; the words at the top, the picture
  and the times are the showing's own. Live is the showing's channel. Play and Sources are for the episode the guide
  names. A broadcaster's channel adds its catch-up app. `showings` lists when else it is on.
- `GET /api/discover/person?id=`: a cast member as a page ready to draw: a line about them, chips with counts, and
  each title with its poster and the part they played. The web page's `/api/person` is unchanged (both use
  `personData`).
- Tested on the stand-in: t51, 18 of 18; t49 and t50 unchanged. One check of t48 fails with or without this change:
  it opens the web page of whichever title is first in a row, and at some times of day that is one the stand-in has
  no details for.

### 0.45.0: Sources, series Play, watched reports, service chips (1 Jan 2027)

For build 5 of the app (`tools/home-tv-base`). Build 4 keeps working: it is given what it already understands, and
build 5 says which it is with `v=5` on the title request.

- `GET /api/discover/sources?kind=&tmdb=[&s=&e=]` (header `X-Home-TV: play`): a film's or an episode's sources in the
  add-on's own order, each with a short name and its words in plain letters (the add-on's own layout uses symbols a TV
  font may lack). No address is in the list.
- `GET /api/discover/play` takes `s` and `e` for an episode and `id` for a source picked from the list (an unknown name
  falls back to the top source). Its answer adds the key the app keeps the stop position under
  (`hometv:tv:<number>:<s>:<e>`). A series with no episode named is given the episode the viewer is on.
- **Series go through Series Fix first** (`SERIES_FIX_URL`; unset, it is looked for beside Dispatcharr on port 7020;
  `off` switches it off). Series Fix answers only for shows it has a fix for; anything else goes to AIOStreams as before.
- **One question to the add-on at a time**, with a pause after each (`AIO_GAP_MS`, 1200), and the same question inside
  ten minutes asks nobody: the public instance refuses bursts, and a refusal there stops Nuvio on the TVs too.
- `POST /api/discover/watched` (header `X-Home-TV: play`, body `{kind, tmdb, s, e}`): the app played a film or an
  episode to its end. It is marked watched on the MDBList account (**agreed by Mark, 1 Jan 2027 00:48**): a film as the
  Watched button does, an episode with the show, its series and episode numbers and the time. One already marked is
  not sent again. The answer names the episode that follows. Home TV's own copy moves on at once and the account is
  read again 20 seconds later, so what shows is what MDBList holds. `/health` `played_report` is the last one and
  whether MDBList's answer counted it.
- A title's page for build 5: a series has **Play S3 E5** (the episode the viewer is on) first, then **Sources**, then
  Open in Nuvio; a film has Play (or Resume), Sources, Open in Nuvio.
- `/api/discover`: New on your services carries its chips (All, then each service), and each card says which service
  it is and whether it is in the mixed view, so the app can switch between them without asking again.

Tested on the stand-in (t50, 25 of 25; t47 18, t48 17, t49 19 unchanged). **Not tested against the real MDBList**: the
episode body is the shape the account's own watched list comes back in, and the first real report will show in
`played_report` whether it was counted.

## Files

| File | What |
|---|---|
| `server.js` | The server. Node 22, no packages. Needs `ffmpeg` on the path |
| `public/index.html`, `app.css`, `app.js` | The pages. No build step |

## Settings (environment)

| Name | Default |
|---|---|
| `DISPATCHARR_URL` | `http://192.168.1.29:9191` |
| `PORT` | `8412` |
| `REFRESH_MINUTES` | `30` |
| `MAX_SESSIONS` | `3` (channels playing at once through this app) |
| `WORK_DIR` | `/tmp/home-tv` (HLS segments, deleted when playback stops) |
| `DISPATCHARR_USER`, `DISPATCHARR_PASS` | empty | Administrator sign-in for Dispatcharr. With both set, the TVs come first |
| `AWAY_SECONDS` | 60 | How long a stream paused out of sight is kept |
| `TMDB_KEY` | empty. A TMDB v3 key or v4 token, typed into the app's settings, never into code |
| `STREAM_KEY` | empty. A Streaming Availability API key, typed into the app's settings, never into code |
| `STREAM_DAILY` | `90` (most requests a day to that API) |
| `MDBLIST_READONLY` | empty. `1`: never change anything on the MDBList account |
| `MDBLIST_RATINGS_DAILY` | `600` (most rating reads a day from MDBList; each title is kept three days) |
| `LINKS_FILE` | `/data/links.json` (our own store of links) |

## Checks

- `/health` returns version, channel and programme counts, how far ahead the
  guide runs, and how many channels are playing through the app.

## TrueNAS custom app (same pattern as series-fix and tv-health)

Code is fetched from GitHub at each start, with a last-good copy kept on the pool,
so an update is a commit plus a redeploy.

```yaml
services:
  home-tv:
    image: node:22-alpine
    restart: unless-stopped
    ports:
      - "8412:8412"
    environment:
      DISPATCHARR_URL: http://192.168.1.29:9191
      PORT: "8412"
      SRC: https://raw.githubusercontent.com/mhale76/nuvio-art/main/tools/home-tv
    volumes:
      - /mnt/mainpool/apps/home-tv:/data
    command:
      - sh
      - -c
      - >
        mkdir -p /app/public /data/last-good/public /data/apk;
        ln -sfn /data/apk /etc/apk/cache;
        (date; apk add --no-network ffmpeg || { apk update; apk add ffmpeg; } || apk add --no-cache ffmpeg;
        date; apk cache clean; echo finished) > /data/start-ffmpeg.log 2>&1 &
        ok=1;
        for f in server.js public/index.html public/app.css public/app.js; do
        wget -q -T 20 -O /app/$$f $$SRC/$$f || ok=0; done;
        if [ $$ok = 1 ]; then cp -r /app/. /data/last-good/;
        else cp -r /data/last-good/. /app/; fi;
        exec node /app/server.js
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:8412/health"]
      interval: 60s
      timeout: 10s
      retries: 3
```

Known weakness: `ffmpeg` is installed at each start, which needs the internet. If
the NAS boots with no internet the app starts but cannot play until restarted.

While testing from a branch, point `SRC` at that branch instead of `main`.
