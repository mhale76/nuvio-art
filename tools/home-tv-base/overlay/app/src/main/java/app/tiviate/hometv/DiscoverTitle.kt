package app.tiviate.hometv

import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Bookmark
import androidx.compose.material.icons.rounded.BookmarkBorder
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Movie
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Text
import app.tiviate.AppGraph
import app.tiviate.data.VodPlay
import app.tiviate.ui.LocalGraph
import app.tiviate.ui.LocalNavigator
import app.tiviate.ui.Navigator
import app.tiviate.ui.Screen
import app.tiviate.ui.components.ActionButton
import app.tiviate.ui.components.FocusRoom
import app.tiviate.ui.components.FocusSurface
import app.tiviate.ui.components.RemoteImage
import app.tiviate.ui.components.roomForFocus
import app.tiviate.ui.library.MetaLine
import app.tiviate.ui.library.PosterCard
import app.tiviate.ui.player.Choice
import app.tiviate.ui.player.ChoiceDialog
import app.tiviate.ui.player.focusSoon
import app.tiviate.ui.theme.Tokens
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/** One button of a title's page, as Home TV serves it: its words and what OK does. */
internal class TButton(
    val id: String, val label: String, val type: String, val primary: Boolean,
    val url: String, val chId: String, val chName: String, val hash: String, val what: String, val on: Boolean,
    /** Play and Sources on a series: the episode they are for (0 and 0 on a film). */
    val s: Int, val e: Int,
    /** A button that opens a film's or series' own page ("title"): which one. */
    val kind: String = "", val tmdb: Long = 0,
)

/** Another app that has the title (Nuvio, a service's app), for the Sources list: its name and the link that opens it. */
internal class TOther(val label: String, val type: String, val url: String)

/** Another showing of a programme: when and where, and the showing itself (its channel and start). */
internal class TShow(val label: String, val sub: String, val ch: String, val s: Long)

internal class TPerson(val name: String, val role: String, val pic: String, val hash: String)

internal class TMore(val kind: String, val tmdb: Long, val title: String, val poster: String)

internal class TEpisode(val n: Int, val name: String, val desc: String, val still: String, val foot: String, val seen: Boolean, val cur: Boolean)

/** A film's or series' page, as Home TV serves it (/api/discover/title). */
internal class TTitle(
    val kind: String, val tmdb: Long, val title: String, val kicker: String, val meta: List<String>, val ratings: List<String>,
    val desc: String, val by: String, val next: String, val back: String, val poster: String,
    val buttons: List<TButton>, val seasons: List<Int>, val season: Int,
    val cast: List<TPerson>, val more: List<TMore>,
    /** The app's own player can play this (the add-on's address is set on the NAS). */
    val plays: Boolean,
    /** Round icons beside the buttons: Trailer, Watchlist, Watched. */
    val icons: List<TButton>,
    /** The other apps that have it, listed under the add-on's sources. */
    val others: List<TOther>,
    /** The services that have it, as a name and a logo: shown, not pressed. */
    val also: List<Pair<String, String>>,
    /** When it is on TV later, in words. */
    val later: String,
    /** The add-on can be asked for sources. */
    val aio: Boolean,
    /** What Play, Sources and the marks are about: on a programme's page, the film or series it was matched to. */
    val playKind: String, val playTmdb: Long,
    /** A programme's other showings. */
    val showings: List<TShow>,
)

/** What the app's player was given: a film, or one episode. [at]: when, to tell this play's record from an older one. */
internal class Played(val kind: String, val tmdb: Long, val s: Int, val e: Int, val itemKey: String, val pid: Long, val at: Long)

internal fun parseTitle(text: String): TTitle {
    val j = JSONObject(text)
    val meta = ArrayList<String>()
    j.optJSONArray("meta")?.let { a -> for (i in 0 until a.length()) meta.add(a.optString(i)) }
    val ratings = ArrayList<String>()
    j.optJSONArray("ratings")?.let { a ->
        for (i in 0 until a.length()) {
            val r = a.optJSONObject(i) ?: continue
            ratings.add(r.optString("label") + " " + r.optString("value"))
        }
    }
    fun button(b: JSONObject): TButton = TButton(
        id = b.optString("id"), label = b.optString("label"), type = b.optString("type"), primary = b.optBoolean("primary"),
        url = b.optString("url"), chId = b.optString("chId"), chName = b.optString("chName"), hash = b.optString("hash"),
        what = b.optString("what"), on = b.optBoolean("on"), s = b.optInt("s"), e = b.optInt("e"),
        kind = b.optString("kind"), tmdb = b.optLong("tmdb"),
    )
    val buttons = ArrayList<TButton>()
    j.optJSONArray("buttons")?.let { a ->
        for (i in 0 until a.length()) {
            val b = a.optJSONObject(i) ?: continue
            buttons.add(button(b))
        }
    }
    val icons = ArrayList<TButton>()
    j.optJSONArray("icons")?.let { a ->
        for (i in 0 until a.length()) {
            val b = a.optJSONObject(i) ?: continue
            icons.add(button(b))
        }
    }
    val others = ArrayList<TOther>()
    j.optJSONArray("others")?.let { a ->
        for (i in 0 until a.length()) {
            val o = a.optJSONObject(i) ?: continue
            others.add(TOther(o.optString("label"), o.optString("type"), o.optString("url")))
        }
    }
    val also = ArrayList<Pair<String, String>>()
    j.optJSONArray("also")?.let { a ->
        for (i in 0 until a.length()) {
            val o = a.optJSONObject(i) ?: continue
            also.add(Pair(o.optString("name"), o.optString("logo")))
        }
    }
    val showings = ArrayList<TShow>()
    j.optJSONArray("showings")?.let { a ->
        for (i in 0 until a.length()) {
            val o = a.optJSONObject(i) ?: continue
            showings.add(TShow(o.optString("label"), o.optString("sub"), o.optString("ch"), o.optLong("s")))
        }
    }
    val seasons = ArrayList<Int>()
    j.optJSONArray("seasons")?.let { a ->
        for (i in 0 until a.length()) {
            val s = a.optJSONObject(i) ?: continue
            seasons.add(s.optInt("n"))
        }
    }
    val cast = ArrayList<TPerson>()
    j.optJSONArray("cast")?.let { a ->
        for (i in 0 until a.length()) {
            val c = a.optJSONObject(i) ?: continue
            cast.add(TPerson(c.optString("name"), c.optString("role"), c.optString("pic"), c.optString("hash")))
        }
    }
    val more = ArrayList<TMore>()
    j.optJSONArray("more")?.let { a ->
        for (i in 0 until a.length()) {
            val m = a.optJSONObject(i) ?: continue
            more.add(TMore(m.optString("kind"), m.optLong("tmdb"), m.optString("title"), m.optString("poster")))
        }
    }
    return TTitle(
        kind = j.optString("kind"), tmdb = j.optLong("tmdb"), title = j.optString("title"), kicker = j.optString("kicker"), meta = meta, ratings = ratings,
        desc = j.optString("desc"), by = j.optString("by"), next = j.optString("next"), back = j.optString("back"), poster = j.optString("poster"),
        buttons = buttons, seasons = seasons, season = j.optInt("season"), cast = cast, more = more, plays = j.optBoolean("plays"),
        icons = icons, others = others, also = also, later = j.optString("later"), aio = j.optBoolean("aio"),
        playKind = j.optString("pk"), playTmdb = j.optLong("pt"), showings = showings,
    )
}

internal fun parseEpisodes(text: String): List<TEpisode> {
    val out = ArrayList<TEpisode>()
    val a = JSONObject(text).optJSONArray("episodes") ?: return out
    for (i in 0 until a.length()) {
        val e = a.optJSONObject(i) ?: continue
        out.add(TEpisode(e.optInt("n"), e.optString("name"), e.optString("desc"), e.optString("still"), e.optString("foot"), e.optBoolean("seen"), e.optBoolean("cur")))
    }
    return out
}

/**
 * Which of the app's own pages one of Home TV's page addresses is, as the two things [Screen.DiscoverTitle] carries:
 * a film or series ("movie" or "tv" and its number), a programme of the guide ("prog:" and its channel, with its start
 * as the number), or a cast member ("person" and their number). Null when the app has no page of its own for it.
 */
internal fun titleOf(hash: String): Pair<String, Long>? {
    val title = Regex("^#/title/(movie|tv)/(\\d+)$").find(hash)
    if (title != null) {
        val id = title.groupValues[2].toLongOrNull() ?: return null
        return title.groupValues[1] to id
    }
    val prog = Regex("^#/prog/([^/]+)/(\\d+)$").find(hash)
    if (prog != null) {
        val start = prog.groupValues[2].toLongOrNull() ?: return null
        return ("prog:" + java.net.URLDecoder.decode(prog.groupValues[1], "UTF-8")) to start
    }
    val person = Regex("^#/person/(\\d+)$").find(hash)
    if (person != null) {
        val id = person.groupValues[1].toLongOrNull() ?: return null
        return "person" to id
    }
    return null
}

/** Asks the Home TV server for something; null when it does not answer. [slow]: an answer that can take half a minute. */
internal suspend fun homeGet(graph: AppGraph, url: String, header: String? = null, slow: Boolean = false): String? = withContext(Dispatchers.IO) {
    runCatching {
        val b = okhttp3.Request.Builder().url(url)
        if (header != null) b.header("X-Home-TV", header)
        val client = if (slow) graph.http.newBuilder().readTimeout(45, java.util.concurrent.TimeUnit.SECONDS).build() else graph.http
        val text: String? = client.newCall(b.build()).execute().use { r -> if (r.isSuccessful) r.body?.string() else null }
        text
    }.getOrNull()
}

/** Sends a change to the Home TV server; its answer as JSON, or null when it failed (the reason is in "error" when it gave one). */
internal suspend fun homePost(graph: AppGraph, url: String, header: String, body: String): JSONObject? = withContext(Dispatchers.IO) {
    runCatching {
        val request = okhttp3.Request.Builder().url(url).header("X-Home-TV", header).post(body.toRequestBody("application/json".toMediaType())).build()
        val text: String? = graph.http.newCall(request).execute().use { r -> r.body?.string() }
        if (text == null) null else JSONObject(text)
    }.getOrNull()
}

/**
 * Follows a link of Home TV's own that sends on to a service's app (catch-up, "on Netflix"): asks where it leads, then
 * opens that with whichever app on the TV takes it. A link that leads back to one of Home TV's pages opens that page.
 */
internal suspend fun followLink(graph: AppGraph, context: Context, nav: Navigator, url: String, name: String, here: Pair<String, Long>? = null) {
    HomeTvView.tell(context, if (name.isNotEmpty()) "Opening $name" else "Opening")
    val to: String? = withContext(Dispatchers.IO) {
        runCatching {
            val client = graph.http.newBuilder().followRedirects(false).build()
            val where: String? = client.newCall(okhttp3.Request.Builder().url(url).build()).execute().use { r -> r.header("Location") }
            where
        }.getOrNull()
    }
    when {
        to == null -> HomeTvView.tell(context, "Home TV did not answer")
        to.startsWith("/#") || to.startsWith("#") -> {
            // Home TV found no link and sends back to its page for it: the app's own page, unless that is where this was pressed.
            val hash = to.substring(to.indexOf('#'))
            val page = titleOf(hash)
            if (page != null && page == here) HomeTvView.tell(context, "No link was found for this")
            else if (page != null) nav.push(Screen.DiscoverTitle(page.first, page.second))
            else {
                HomeTvView.obtain(context).openPage(hash)
                nav.push(Screen.DiscoverWeb)
            }
        }
        else -> HomeTvView.obtain(context).openLink(to)
    }
}

/**
 * After the app's player has closed. If what it was given was played to its end, Home TV is told, and marks it watched
 * on the MDBList account (agreed 1 Jan 2027). If it was stopped part-way, Home TV is told where (build 11): it keeps
 * the place, shows it in Continue watching, gives it to any TV that plays the same thing, and saves it on MDBList so
 * Nuvio has it too (Mark, 1 Jan 2027: "it should appear in the continue"). Gives what was played and Home TV's answer
 * (which, after the end, names the episode that follows), or null when there is nothing to report.
 */
internal suspend fun reportPlayed(graph: AppGraph, context: Context, base: String): Pair<Played, JSONObject>? {
    val p = HomeTv.played ?: return null
    HomeTv.played = null
    val row = graph.db.vod().progress(p.pid, p.itemKey) ?: return null
    // Only this play's own record counts: one left from an earlier time is older than the moment Play was pressed.
    if (row.updatedAt < p.at) return null
    HomeTv.reportedAt = System.currentTimeMillis()
    if (!row.finished) {
        if (row.positionMs <= 0L || row.durationMs <= 0L) return null
        val where = JSONObject().put("kind", p.kind).put("tmdb", p.tmdb).put("s", p.s).put("e", p.e).put("pos", row.positionMs).put("dur", row.durationMs).toString()
        val a = homePost(graph, "$base/api/discover/progress", "play", where) ?: return null
        val what = p.kind + " " + p.tmdb + (if (p.kind == "tv") " S" + p.s + " E" + p.e else "") + " at " + (row.positionMs / 60_000L) + " of " + (row.durationMs / 60_000L) + " min"
        HomeTvView.note(
            context, "position",
            what + (if (!a.optBoolean("kept")) " not kept" else if (a.optBoolean("sent")) " kept, on MDBList" else " kept, not on MDBList") + " " + a.optString("error"),
            !a.optBoolean("kept") || a.optBoolean("sent"),
        )
        HomeTv.titles.remove(p.kind + "|" + p.tmdb)
        return p to a
    }
    val body = JSONObject().put("kind", p.kind).put("tmdb", p.tmdb).put("s", p.s).put("e", p.e).toString()
    val j = homePost(graph, "$base/api/discover/watched", "play", body) ?: return null
    HomeTvView.note(context, "watched", p.kind + " " + p.tmdb + (if (p.kind == "tv") " S" + p.s + " E" + p.e else "") + (if (j.optBoolean("sent")) " sent" else " not sent") + " " + j.optString("error"), j.optBoolean("confirmed") || !j.optBoolean("sent"))
    HomeTv.titles.remove(p.kind + "|" + p.tmdb)
    return p to j
}

/** A film's or an episode's sources as Home TV lists them: a short name for each and its words. Null when Home TV does not answer. */
internal suspend fun homeSources(graph: AppGraph, base: String, kind: String, tmdb: Long, s: Int, e: Int): List<Pair<String, String>>? {
    val text = homeGet(graph, "$base/api/discover/sources?kind=$kind&tmdb=$tmdb" + (if (kind == "tv") "&s=$s&e=$e" else ""), header = "play", slow = true) ?: return null
    return runCatching {
        val out = ArrayList<Pair<String, String>>()
        val a = JSONObject(text).optJSONArray("list")
        if (a != null) for (i in 0 until a.length()) {
            val x = a.optJSONObject(i) ?: continue
            out.add(Pair(x.optString("id"), x.optString("text")))
        }
        val list: List<Pair<String, String>> = out
        list
    }.getOrNull()
}

/** The icon of a round button on a title's page. */
private fun iconFor(id: String, on: Boolean): ImageVector = when (id) {
    "trailer" -> Icons.Rounded.Movie
    "watchlist" -> if (on) Icons.Rounded.Bookmark else Icons.Rounded.BookmarkBorder
    "watched" -> if (on) Icons.Rounded.CheckCircle else Icons.Rounded.Check
    else -> Icons.Rounded.Info
}

/**
 * One of the app's own Discover pages, by what [titleOf] made of its address: a cast member's page, Home TV's search
 * ("search"), Browse ("browse") and one of its folders ("folder:" and its collection, with the folder as the number), or
 * the page of a film, a series or a programme of the guide. A film's or series' number below zero is an IMDb number.
 */
@Composable
fun DiscoverTitleScreen(kind: String, tmdb: Long) {
    when (kind) {
        "person" -> DiscoverPersonScreen(tmdb)
        "search" -> DiscoverSearchScreen()
        "browse" -> DiscoverBrowseScreen()
        else -> if (kind.startsWith("folder:")) DiscoverFolderScreen(kind.substring(7).toIntOrNull() ?: 0, tmdb.toInt()) else TitlePage(kind, tmdb)
    }
}

/**
 * A film's, a series' or a guide programme's own page, drawn by the app from what Home TV serves: the picture behind,
 * the title and its facts, three buttons at most (Live when it is on now, Play, and Sources: the add-on's sources and
 * the other apps that have it), round icons for Trailer, Watchlist and Watched, the services that have it as logos,
 * a series' episodes, a programme's other showings, the cast and More like this.
 */
@Composable
private fun TitlePage(kind: String, tmdb: Long) {
    val graph = LocalGraph.current
    val nav = LocalNavigator.current
    val context = LocalContext.current
    val base = remember { HomeTvView.base(context) }
    val scope = rememberCoroutineScope()
    val page = "$kind|$tmdb"
    var title by remember(page) { mutableStateOf(HomeTv.titles[page]) }
    var failed by remember(page) { mutableStateOf(false) }
    var season by remember(page) { mutableStateOf(HomeTv.titles[page]?.season ?: 0) }
    var episodes by remember(page) { mutableStateOf<List<TEpisode>?>(null) }
    // What a press has changed since the page was read: "watchlist" and "watched", on or off.
    var marks by remember(page) { mutableStateOf<Map<String, Boolean>>(emptyMap()) }
    var busy by remember(page) { mutableStateOf(false) }
    var askedUnwatch by remember(page) { mutableStateOf(false) }
    var reload by remember(page) { mutableStateOf(0) }                 // counts up when the page must be read again
    // The sources of the film, or of the episode Play is for: read a moment after the page opens, for the line under
    // the buttons and the Sources list. [sourcesOf]: the episode they belong to ("0:0" on a film).
    var sources by remember(page) { mutableStateOf<List<Pair<String, String>>?>(null) }
    var sourcesOf by remember(page) { mutableStateOf("") }
    var picking by remember(page) { mutableStateOf(false) }
    // The words beside the round icons: what the one with the focus does.
    var hint by remember(page) { mutableStateOf("") }
    var reading by remember(page) { mutableStateOf(false) }           // the whole description, in a dialog
    val isProg = kind.startsWith("prog:")
    // What Play, Sources and the marks are about: the page's own title, or on a programme's page the title it was matched to.
    fun pKind(): String = title?.playKind?.takeIf { it.isNotEmpty() } ?: kind
    fun pTmdb(): Long = title?.playTmdb?.takeIf { it > 0L } ?: tmdb
    // The episode that comes on by itself after one was played to its end, until it starts or Back stops it.
    var upNext by remember(page) { mutableStateOf<Pair<Int, Int>?>(null) }
    val first = remember(page) { FocusRequester() }
    val scroll = rememberScrollState()

    LaunchedEffect(page, reload) {
        val address = if (isProg) "$base/api/discover/prog?ch=" + java.net.URLEncoder.encode(kind.substring(5), "UTF-8") + "&s=$tmdb&v=7"
            else "$base/api/discover/title?kind=$kind&tmdb=$tmdb&v=7"
        val text = homeGet(graph, address)
        val got: TTitle? = if (text == null) null else runCatching { parseTitle(text) }.getOrNull()
        if (got != null) {
            if (HomeTv.titles.size > 30) HomeTv.titles.clear()
            HomeTv.titles[page] = got
            title = got
            if (season == 0 || reload > 0) season = got.season
        } else if (title == null) failed = true
    }
    LaunchedEffect(page, season, reload) {
        if (season <= 0) return@LaunchedEffect
        if (reload == 0) episodes = null
        // (the title's own number: a page opened from Browse came by its IMDb number)
        val text = homeGet(graph, "$base/api/discover/season?tmdb=" + pTmdb() + "&n=$season")
        val got: List<TEpisode>? = if (text == null) null else runCatching { parseEpisodes(text) }.getOrNull()
        episodes = got ?: emptyList()
    }
    val t = title
    LaunchedEffect(page, t != null) { if (t != null) focusSoon(first) }
    LaunchedEffect(page) { scroll.scrollTo(0) }      // another title opened from More like this starts at its top

    // One of Home TV's pages: the app's own page for it when it has one (a title, a programme, a cast member).
    fun openPage(hash: String) {
        val own = titleOf(hash)
        if (own != null) nav.push(Screen.DiscoverTitle(own.first, own.second))
        else {
            HomeTvView.obtain(context).openPage(hash)
            nav.push(Screen.DiscoverWeb)
        }
    }
    fun play(s: Int, e: Int, sourceId: String, auto: Boolean = false) {
        if (busy) return
        busy = true
        upNext = null
        if (!auto) HomeTv.autoPlays = 0
        val pk = pKind()
        val pt = pTmdb()
        scope.launch {
            HomeTvView.tell(context, if (sourceId.isEmpty()) "Finding the best source" else "Opening that source")
            val q = "kind=$pk&tmdb=$pt" + (if (pk == "tv") "&s=$s&e=$e" else "") + (if (sourceId.isNotEmpty()) "&id=$sourceId" else "")
            val text = homeGet(graph, "$base/api/discover/play?$q", header = "play", slow = true)
            busy = false
            val j: JSONObject? = if (text == null) null else runCatching { JSONObject(text) }.getOrNull()
            if (j == null) { HomeTvView.tell(context, "Home TV did not answer"); return@launch }
            val top = j.optJSONObject("top")
            val url = top?.optString("url") ?: ""
            if (url.isEmpty()) {
                HomeTvView.note(context, "playfilm", j.optString("title") + " | nothing to play: " + j.optString("error"), false)
                HomeTvView.tell(context, "Nothing to play: " + j.optString("error").ifEmpty { "no source found" })
                return@launch
            }
            val pid = graph.settings.settings.first().activePlaylistId
            if (pid == null) { HomeTvView.tell(context, "Add a playlist in the app first"); return@launch }
            // Where it was stopped: whichever is the later of this app's own record of it and what Home TV holds (the
            // place another TV stopped it, to the second; else how far MDBList says it was watched, as a share of its length).
            val itemKey = j.optString("key").ifEmpty { "hometv:$pk:$pt" }
            val saved = graph.db.vod().progress(pid, itemKey)
            val runtimeMs = j.optLong("runtime") * 60_000L
            val heldAt = j.optLong("at")
            val held: Long = if (j.optLong("pos") > 0L) j.optLong("pos") else (runtimeMs * j.optDouble("pct", 0.0) / 100.0).toLong()
            val startAt: Long = if (saved != null && (saved.updatedAt >= heldAt || held <= 0L)) {
                if (saved.finished) 0L else saved.positionMs
            } else {
                (held - 10_000L).coerceAtLeast(0L)
            }
            HomeTvView.note(context, "playfilm", j.optString("title") + " | " + j.optString("via") + " | " + (top?.optString("text") ?: ""), true)
            val poster = j.optString("poster")
            HomeTv.played = Played(pk, pt, j.optInt("s"), j.optInt("e"), itemKey, pid, System.currentTimeMillis())
            nav.push(Screen.VodPlayer(VodPlay(pid, itemKey, j.optString("title"), if (poster.isEmpty()) null else poster, url, startAtMs = startAt)))
        }
    }
    // The Sources list: what the add-on has for the film, or for the episode Play is for. Read now if it has not been.
    fun openSources(s: Int, e: Int) {
        if (sources != null && sourcesOf == "$s:$e") { picking = true; return }
        // Nothing to ask the add-on (its address is not set, or this is not something it has): the other apps alone.
        if (title?.aio != true) { sources = emptyList(); sourcesOf = "$s:$e"; picking = true; return }
        if (busy) return
        busy = true
        val pk = pKind()
        val pt = pTmdb()
        scope.launch {
            HomeTvView.tell(context, "Finding sources")
            val got = homeSources(graph, base, pk, pt, s, e)
            busy = false
            if (got == null) { HomeTvView.tell(context, "Home TV did not answer"); return@launch }
            sources = got
            sourcesOf = "$s:$e"
            picking = true
        }
    }
    fun mark(b: TButton) {
        if (busy) return
        val on = !(marks[b.what] ?: b.on)
        // Taking the watched mark off removes the film from the history, so it asks for a second press.
        if (b.what == "watched" && !on && !askedUnwatch) {
            askedUnwatch = true
            HomeTvView.tell(context, "Press again to mark as not watched")
            return
        }
        askedUnwatch = false
        busy = true
        scope.launch {
            val body = JSONObject().put("what", b.what).put("on", on).put("kind", pKind()).put("tmdb", pTmdb()).toString()
            val j = homePost(graph, "$base/api/me/mark", "mark", body)
            busy = false
            val error = if (j == null) "Home TV did not answer" else j.optString("error")
            if (j == null || error.isNotEmpty()) {
                HomeTvView.tell(context, "Not changed: $error")
                return@launch
            }
            val seen = j.opt("seen")
            val changed = HashMap<String, Boolean>(marks)
            changed["watchlist"] = j.optBoolean("listed")
            if (pKind() == "movie") changed["watched"] = seen != null && seen != JSONObject.NULL && seen != false
            marks = changed
            HomeTv.titles.remove(page)
            HomeTvView.tell(context, if (b.what == "watchlist") (if (on) "Added to your watchlist" else "Taken off your watchlist") else (if (on) "Marked as watched" else "Marked as not watched"))
        }
    }
    fun act(b: TButton) {
        when (b.type) {
            "play" -> play(b.s, b.e, "")
            "sources" -> openSources(b.s, b.e)
            "app" -> HomeTvView.obtain(context).openLink(b.url)
            "channel" -> HomeTv.play(graph, context, b.chId, b.chName, nav)
            "page" -> openPage(b.hash)
            "title" -> nav.push(Screen.DiscoverTitle(b.kind, b.tmdb))
            "link" -> { scope.launch { followLink(graph, context, nav, b.url, b.label.removePrefix("Play on "), kind to tmdb) } }
            "mark" -> mark(b)
            else -> Unit
        }
    }
    // One of the other apps in the Sources list.
    fun other(o: TOther) {
        if (o.type == "app") HomeTvView.obtain(context).openLink(o.url)
        else scope.launch { followLink(graph, context, nav, o.url, o.label.removePrefix("Catch up on "), kind to tmdb) }
    }
    fun label(b: TButton): String {
        if (b.type != "mark") return b.label
        val on = marks[b.what] ?: b.on
        return if (b.what == "watchlist") (if (on) "On watchlist" else "Watchlist") else (if (on) "Watched" else "Mark watched")
    }

    // Back from the player: what was played to its end is reported, the page is read again (ticks, the episode to play),
    // and on a series the next episode comes on by itself after a few seconds, three in a row at most.
    LaunchedEffect(page) {
        delay(400)
        val r = reportPlayed(graph, context, base) ?: return@LaunchedEffect
        reload++
        sources = null
        val next = r.second.optJSONObject("next")
        if (pKind() == "tv" && r.first.kind == "tv" && r.first.tmdb == pTmdb() && next != null && HomeTv.autoPlays < 3) upNext = next.optInt("s") to next.optInt("e")
    }
    LaunchedEffect(upNext) {
        val n = upNext ?: return@LaunchedEffect
        delay(8_000)
        if (upNext == n) {
            HomeTv.autoPlays++
            play(n.first, n.second, "", auto = true)
        }
    }
    BackHandler(enabled = upNext != null || picking || reading) { if (reading) reading = false else if (picking) picking = false else upNext = null }
    // The line under the buttons: the top source, read once the page has been open a moment (so passing through a
    // page asks the add-on nothing).
    val target = if (t?.plays == true) t.buttons.firstOrNull { it.id == "play" } else null
    LaunchedEffect(page, target?.s, target?.e, t?.plays) {
        if (target == null || sources != null) return@LaunchedEffect
        delay(2_500)
        val got = homeSources(graph, base, pKind(), pTmdb(), target.s, target.e) ?: return@LaunchedEffect
        sources = got
        sourcesOf = target.s.toString() + ":" + target.e
    }

    Box(Modifier.fillMaxSize().background(Tokens.Background)) {
        if (t == null) {
            Box(Modifier.fillMaxSize().padding(Tokens.SafeMargin), contentAlignment = Alignment.Center) {
                Text(if (failed) "Home TV could not find it. Press Back." else "Finding it", style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize))
            }
        } else {
            if (t.back.isNotEmpty()) {
                TopImage(t.back, Modifier.fillMaxSize())
                // Dark on the left (where the words are) and at the bottom (the rows), so both stay readable on any picture.
                Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to Tokens.Background.copy(alpha = 0.97f), 0.5f to Tokens.Background.copy(alpha = 0.82f), 1f to Tokens.Background.copy(alpha = 0.3f))))
                Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.3f to Tokens.Background.copy(alpha = 0f), 0.75f to Tokens.Background.copy(alpha = 0.92f), 1f to Tokens.Background)))
            }
            Column(
                Modifier.fillMaxSize().verticalScroll(scroll).padding(horizontal = 40.dp, vertical = 36.dp),
                verticalArrangement = Arrangement.spacedBy(26.dp),
            ) {
                Column(Modifier.fillMaxWidth(0.74f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (t.kicker.isNotEmpty()) Text(t.kicker, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Cyan, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.Bold))
                    Text(t.title, maxLines = 2, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = 34.sp, fontWeight = FontWeight.ExtraBold, lineHeight = 40.sp, letterSpacing = (-0.3).sp))
                    MetaLine(t.meta, null)
                    if (t.ratings.isNotEmpty()) MetaLine(t.ratings, null)
                    if (t.desc.isNotBlank()) Text(t.desc, maxLines = 3, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = Tokens.BodySize, lineHeight = 22.sp))
                    val under = listOf(t.by, t.next).filter { it.isNotEmpty() }.joinToString("  ·  ")
                    if (under.isNotEmpty()) Text(under, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
                    upNext?.let { n ->
                        Text("Next: S" + n.first + " E" + n.second + " starts in a few seconds. Press Back to stay here.", maxLines = 1, style = TextStyle(color = Tokens.Cyan, fontSize = Tokens.BodySize, fontWeight = FontWeight.SemiBold))
                    }
                    androidx.compose.foundation.layout.FlowRow(
                        Modifier.padding(top = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        // The main buttons: Live, Play, Sources (and on a programme's page, the film's or series' own page).
                        t.buttons.forEachIndexed { i, b ->
                            // On any button, the page shows from its top: the title and facts above come back into view.
                            val top = Modifier.onFocusChanged { if (it.hasFocus) { hint = ""; scope.launch { scroll.animateScrollTo(0) } } }
                            ActionButton(label(b), { act(b) }, modifier = if (i == 0) top.focusRequester(first) else top, primary = b.primary)
                        }
                        // Nothing to press at all (a later programme that is matched to nothing): Back, so the remote has somewhere to be.
                        if (t.buttons.isEmpty() && t.icons.isEmpty()) ActionButton("Back", { nav.back() }, modifier = Modifier.focusRequester(first), primary = true)
                        // Round icons: Trailer, Watchlist, Watched. What the focused one does is said beside them.
                        t.icons.forEachIndexed { i, b ->
                            val on = b.type == "mark" && (marks[b.what] ?: b.on)
                            RoundIcon(
                                iconFor(b.id, on), on,
                                modifier = if (t.buttons.isEmpty() && i == 0) Modifier.focusRequester(first) else Modifier,
                                onFocus = { hint = label(b); scope.launch { scroll.animateScrollTo(0) } },
                            ) { act(b) }
                        }
                        if (t.desc.length > 200) {
                            RoundIcon(Icons.Rounded.Info, false, onFocus = { hint = "Read it all"; scope.launch { scroll.animateScrollTo(0) } }) { reading = true }
                        }
                        if (hint.isNotEmpty()) {
                            Text(hint, Modifier.padding(top = 10.dp), maxLines = 1, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.SemiBold))
                        }
                    }
                    // The services that have it, as logos: for information (their links are in the Sources list). Then when it is on TV later.
                    if (t.also.isNotEmpty() || t.later.isNotEmpty()) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (t.also.isNotEmpty()) Text("Also on", maxLines = 1, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
                            t.also.forEach { a ->
                                if (a.second.isNotEmpty()) RemoteImage(a.second, Modifier.size(24.dp).clip(CircleShape))
                                else Text(a.first, maxLines = 1, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
                            }
                            if (t.later.isNotEmpty()) Text((if (t.also.isNotEmpty()) "\u00b7  " else "") + t.later, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
                        }
                    }
                    // The top source, in the add-on's own order, by its first few words; Sources lists the rest.
                    val topWords = if (target != null && sourcesOf == target.s.toString() + ":" + target.e) sources?.firstOrNull()?.second else null
                    if (topWords != null) {
                        Text("Top source: " + topWords.split(" \u00b7 ").take(6).joinToString(" \u00b7 "), maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
                    }
                }
                if (t.seasons.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        LazyRow(Modifier.roomForFocus(), contentPadding = FocusRoom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(t.seasons, key = { it }) { n ->
                                FocusSurface(onClick = { season = n }, container = if (n == season) Tokens.Selected else Tokens.Raised, shape = Tokens.PillShape, scale = 1.03f) {
                                    Text("Series $n", Modifier.padding(horizontal = 14.dp, vertical = 6.dp), maxLines = 1, style = TextStyle(color = if (n == season) Tokens.Cyan else Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.SemiBold))
                                }
                            }
                        }
                        val eps = episodes
                        if (eps == null || eps.isEmpty()) {
                            Box(Modifier.fillMaxWidth().height(190.dp), contentAlignment = Alignment.CenterStart) {
                                Text(if (eps == null) "Loading episodes" else "No episodes found", style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
                            }
                        } else {
                            key(season, eps.size) {
                                // The row opens on the episode the viewer is on.
                                val state = rememberLazyListState(initialFirstVisibleItemIndex = eps.indexOfFirst { it.cur }.coerceAtLeast(0))
                                LazyRow(Modifier.roomForFocus(), state = state, contentPadding = FocusRoom, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    // OK plays the episode here when the app can play it; else it does what Play does (the series in Nuvio).
                                    items(eps, key = { it.n }) { e -> EpisodeCard(e) { if (t.plays) play(season, e.n, "") else t.buttons.firstOrNull { it.id == "play" }?.let { act(it) } } }
                                }
                            }
                        }
                    }
                }
                if (t.showings.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Also showing", style = TextStyle(color = Tokens.Text, fontSize = 17.sp, fontWeight = FontWeight.Bold))
                        LazyRow(Modifier.roomForFocus(), contentPadding = FocusRoom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            // OK opens that showing's own page (where Live is, when it is on).
                            items(t.showings) { sh ->
                                FocusSurface(onClick = { nav.push(Screen.DiscoverTitle("prog:" + sh.ch, sh.s)) }, shape = Tokens.SmallShape, container = Tokens.Raised, scale = 1.03f) {
                                    Column(Modifier.padding(horizontal = 12.dp, vertical = 7.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Text(sh.label, maxLines = 1, style = TextStyle(color = Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.SemiBold))
                                        if (sh.sub.isNotEmpty()) Text(sh.sub, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
                                    }
                                }
                            }
                        }
                    }
                }
                if (t.cast.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Cast", style = TextStyle(color = Tokens.Text, fontSize = 17.sp, fontWeight = FontWeight.Bold))
                        LazyRow(Modifier.roomForFocus(), contentPadding = FocusRoom, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            items(t.cast) { c ->
                                FocusSurface(onClick = { if (c.hash.isNotEmpty()) openPage(c.hash) }, modifier = Modifier.width(112.dp), shape = RoundedCornerShape(14.dp), scale = 1.05f) {
                                    Column {
                                        Box(Modifier.fillMaxWidth().aspectRatio(2f / 3f).background(Tokens.Raised), contentAlignment = Alignment.Center) {
                                            Text(c.name.take(1), style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.TitleSize))
                                            if (c.pic.isNotEmpty()) RemoteImage(c.pic, Modifier.fillMaxSize())
                                        }
                                        Column(Modifier.padding(horizontal = 8.dp, vertical = 7.dp)) {
                                            Text(c.name, maxLines = 2, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.SemiBold))
                                            if (c.role.isNotEmpty()) Text(c.role, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                if (t.more.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("More like this", style = TextStyle(color = Tokens.Text, fontSize = 17.sp, fontWeight = FontWeight.Bold))
                        LazyRow(Modifier.roomForFocus(), contentPadding = FocusRoom, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            items(t.more) { m ->
                                PosterCard(m.title, m.poster.ifEmpty { null }, "discover_more", width = 100.dp) { nav.push(Screen.DiscoverTitle(m.kind, m.tmdb)) }
                            }
                        }
                    }
                }
            }
        }
        if (picking) {
            // Each source: its first words large, the rest under them; OK plays that one. Then the other apps that have it.
            val list = sources ?: emptyList()
            val own = list.map { src ->
                val parts = src.second.split(" \u00b7 ")
                Choice(parts.take(3).joinToString(" \u00b7 "), false, parts.drop(3).joinToString(" \u00b7 ").ifEmpty { null }) {
                    picking = false
                    play(target?.s ?: 0, target?.e ?: 0, src.first)
                }
            }
            val apps = (t?.others ?: emptyList()).map { o ->
                Choice(o.label, false, "Opens another app") {
                    picking = false
                    other(o)
                }
            }
            ChoiceDialog(
                "Sources",
                own + apps,
                empty = "Nothing to play was found",
                onDismiss = { picking = false },
            )
        }
        if (reading && t != null) {
            ChoiceDialog(
                t.title,
                listOf(Choice("Close", false, null) { reading = false }),
                message = t.desc,
                onDismiss = { reading = false },
            )
        }
    }
}

/** One episode: its picture, number, name, what happens, how long and when. OK opens the series in Nuvio, on the viewer's own place. */
@Composable
private fun EpisodeCard(e: TEpisode, onClick: () -> Unit) {
    FocusSurface(onClick = onClick, modifier = Modifier.width(232.dp), shape = RoundedCornerShape(14.dp), scale = 1.04f) {
        Column {
            Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).background(Tokens.Raised)) {
                if (e.still.isNotEmpty()) RemoteImage(e.still, Modifier.fillMaxSize())
                if (e.seen) {
                    Box(Modifier.align(Alignment.TopEnd).padding(6.dp).size(20.dp).background(Tokens.Live, CircleShape), contentAlignment = Alignment.Center) {
                        Text("✓", style = TextStyle(color = Tokens.Background, fontSize = 12.sp, fontWeight = FontWeight.Bold))
                    }
                }
            }
            Column(Modifier.padding(horizontal = 10.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    "Episode " + e.n + (if (e.cur) "  ·  you are here" else ""), maxLines = 1,
                    style = TextStyle(color = if (e.cur) Tokens.Cyan else Tokens.TextSecondary, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.SemiBold),
                )
                // An episode with no name of its own is listed as "Episode 1": not said twice (build 13, from Mark's photo of 1 Jan).
                if (!e.name.trim().equals("Episode " + e.n, ignoreCase = true)) Text(e.name, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.Medium))
                Text(e.desc, maxLines = if (e.name.trim().equals("Episode " + e.n, ignoreCase = true)) 3 else 2, minLines = if (e.name.trim().equals("Episode " + e.n, ignoreCase = true)) 3 else 2, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
                if (e.foot.isNotEmpty()) Text(e.foot, maxLines = 1, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
            }
        }
    }
}
