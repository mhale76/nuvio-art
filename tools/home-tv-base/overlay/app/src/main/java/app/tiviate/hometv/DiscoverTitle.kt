package app.tiviate.hometv

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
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
import app.tiviate.ui.player.focusSoon
import app.tiviate.ui.theme.Tokens
import kotlinx.coroutines.Dispatchers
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
)

internal class TPerson(val name: String, val role: String, val pic: String, val hash: String)

internal class TMore(val kind: String, val tmdb: Long, val title: String, val poster: String)

internal class TEpisode(val n: Int, val name: String, val desc: String, val still: String, val foot: String, val seen: Boolean, val cur: Boolean)

/** A film's or series' page, as Home TV serves it (/api/discover/title). */
internal class TTitle(
    val kind: String, val tmdb: Long, val title: String, val kicker: String, val meta: List<String>, val ratings: List<String>,
    val desc: String, val by: String, val next: String, val back: String, val poster: String,
    val buttons: List<TButton>, val seasons: List<Int>, val season: Int,
    val cast: List<TPerson>, val more: List<TMore>,
)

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
    val buttons = ArrayList<TButton>()
    j.optJSONArray("buttons")?.let { a ->
        for (i in 0 until a.length()) {
            val b = a.optJSONObject(i) ?: continue
            buttons.add(
                TButton(
                    id = b.optString("id"), label = b.optString("label"), type = b.optString("type"), primary = b.optBoolean("primary"),
                    url = b.optString("url"), chId = b.optString("chId"), chName = b.optString("chName"), hash = b.optString("hash"),
                    what = b.optString("what"), on = b.optBoolean("on"),
                ),
            )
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
        buttons = buttons, seasons = seasons, season = j.optInt("season"), cast = cast, more = more,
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

/** A page's #/title/<movie|tv>/<number> part as the kind and the number, or null when it is some other page. */
internal fun titleOf(hash: String): Pair<String, Long>? {
    val m = Regex("^#/title/(movie|tv)/(\\d+)$").find(hash) ?: return null
    val id = m.groupValues[2].toLongOrNull() ?: return null
    return m.groupValues[1] to id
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
internal suspend fun followLink(graph: AppGraph, context: Context, nav: Navigator, url: String, name: String) {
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
            HomeTvView.obtain(context).openPage(to.substring(to.indexOf('#')))
            nav.push(Screen.DiscoverWeb)
        }
        else -> HomeTvView.obtain(context).openLink(to)
    }
}

/**
 * A film's or series' own page, drawn by the app from what Home TV serves: the picture behind, the title and its facts,
 * the buttons (Play from the AIOStreams add-on once its address is set on the NAS, Open in Nuvio, Watch live, the
 * services that have it, Trailer, Watchlist, Watched), a series' episodes, the cast and More like this.
 */
@Composable
fun DiscoverTitleScreen(kind: String, tmdb: Long) {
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
    val first = remember(page) { FocusRequester() }
    val scroll = rememberScrollState()

    LaunchedEffect(page) {
        val text = homeGet(graph, "$base/api/discover/title?kind=$kind&tmdb=$tmdb")
        val got: TTitle? = if (text == null) null else runCatching { parseTitle(text) }.getOrNull()
        if (got != null) {
            if (HomeTv.titles.size > 30) HomeTv.titles.clear()
            HomeTv.titles[page] = got
            title = got
            if (season == 0) season = got.season
        } else if (title == null) failed = true
    }
    LaunchedEffect(page, season) {
        if (season <= 0) return@LaunchedEffect
        episodes = null
        val text = homeGet(graph, "$base/api/discover/season?tmdb=$tmdb&n=$season")
        val got: List<TEpisode>? = if (text == null) null else runCatching { parseEpisodes(text) }.getOrNull()
        episodes = got ?: emptyList()
    }
    val t = title
    LaunchedEffect(page, t != null) { if (t != null) focusSoon(first) }
    LaunchedEffect(page) { scroll.scrollTo(0) }      // another title opened from More like this starts at its top

    fun openPage(hash: String) {
        HomeTvView.obtain(context).openPage(hash)
        nav.push(Screen.DiscoverWeb)
    }
    fun play() {
        if (busy) return
        busy = true
        scope.launch {
            HomeTvView.tell(context, "Finding the best source")
            val text = homeGet(graph, "$base/api/discover/play?kind=$kind&tmdb=$tmdb", header = "play", slow = true)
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
            // Where it was stopped: this app's own record of it first, else how far Home TV says it was watched.
            val itemKey = "hometv:$kind:$tmdb"
            val saved = graph.db.vod().progress(pid, itemKey)
            val runtimeMs = j.optLong("runtime") * 60_000L
            val startAt: Long = if (saved != null) {
                if (saved.finished) 0L else saved.positionMs
            } else {
                ((runtimeMs * j.optDouble("pct", 0.0) / 100.0).toLong() - 10_000L).coerceAtLeast(0L)
            }
            HomeTvView.note(context, "playfilm", j.optString("title") + " | " + (top?.optString("name") ?: "") + " | " + (top?.optString("text") ?: ""), true)
            val poster = j.optString("poster")
            nav.push(Screen.VodPlayer(VodPlay(pid, itemKey, j.optString("title"), if (poster.isEmpty()) null else poster, url, startAtMs = startAt)))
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
            val body = JSONObject().put("what", b.what).put("on", on).put("kind", kind).put("tmdb", tmdb).toString()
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
            if (kind == "movie") changed["watched"] = seen != null && seen != JSONObject.NULL && seen != false
            marks = changed
            HomeTv.titles.remove(page)
            HomeTvView.tell(context, if (b.what == "watchlist") (if (on) "Added to your watchlist" else "Taken off your watchlist") else (if (on) "Marked as watched" else "Marked as not watched"))
        }
    }
    fun act(b: TButton) {
        when (b.type) {
            "play" -> play()
            "app" -> HomeTvView.obtain(context).openLink(b.url)
            "channel" -> HomeTv.play(graph, context, b.chId, b.chName)
            "page" -> openPage(b.hash)
            "link" -> { scope.launch { followLink(graph, context, nav, b.url, b.label) } }
            "mark" -> mark(b)
            else -> Unit
        }
    }
    fun label(b: TButton): String {
        if (b.type != "mark") return b.label
        val on = marks[b.what] ?: b.on
        return if (b.what == "watchlist") (if (on) "On watchlist" else "Watchlist") else (if (on) "Watched" else "Mark watched")
    }

    Box(Modifier.fillMaxSize().background(Tokens.Background)) {
        if (t == null) {
            Box(Modifier.fillMaxSize().padding(Tokens.SafeMargin), contentAlignment = Alignment.Center) {
                Text(if (failed) "Home TV could not find it. Press Back." else "Finding it", style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize))
            }
        } else {
            if (t.back.isNotEmpty()) {
                RemoteImage(t.back, Modifier.fillMaxSize())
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
                    androidx.compose.foundation.layout.FlowRow(
                        Modifier.padding(top = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        t.buttons.forEachIndexed { i, b ->
                            // On any button, the page shows from its top: the title and facts above come back into view.
                            val top = Modifier.onFocusChanged { if (it.hasFocus) scope.launch { scroll.animateScrollTo(0) } }
                            ActionButton(label(b), { act(b) }, modifier = if (i == 0) top.focusRequester(first) else top, primary = b.primary)
                        }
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
                                    items(eps, key = { it.n }) { e -> EpisodeCard(e) { t.buttons.firstOrNull { it.id == "nuvio" }?.let { act(it) } } }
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
                Text(e.name, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.Medium))
                Text(e.desc, maxLines = 2, minLines = 2, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
                if (e.foot.isNotEmpty()) Text(e.foot, maxLines = 1, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
            }
        }
    }
}
