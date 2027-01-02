package app.tiviate.hometv

import androidx.activity.compose.BackHandler
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.Text
import app.tiviate.AppGraph
import app.tiviate.data.AppSettings
import app.tiviate.ui.LocalGraph
import app.tiviate.ui.LocalNavigator
import app.tiviate.ui.LocalScreenActive
import app.tiviate.ui.Screen
import app.tiviate.ui.components.FocusRoom
import app.tiviate.ui.components.FocusSurface
import app.tiviate.ui.components.ProgressLine
import app.tiviate.ui.components.RemoteImage
import app.tiviate.ui.components.roomForFocus
import app.tiviate.ui.guide.NavRail
import app.tiviate.ui.library.MetaLine
import app.tiviate.ui.player.Choice
import app.tiviate.ui.player.ChoiceDialog
import app.tiviate.ui.player.focusSoon
import app.tiviate.ui.theme.ThemeState
import app.tiviate.ui.theme.Tokens
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** One card of a Discover row, as Home TV serves it (/api/discover): what it shows, what the hero says, what OK does. */
internal class DCard(
    val key: String, val title: String, val sub: String, val tag: String, val ch: String, val bar: Int?,
    val img: String, val poster: String, val logo: String, val live: Boolean,
    val kicker: String, val where: String, val meta: List<String>, val desc: String, val back: String,
    val goType: String, val goId: String, val goName: String, val goHash: String, val goUrl: String,
    /** In a row with chips: which chip this card belongs to, and whether it is in the mixed "All" view. */
    val group: String, val mixed: Boolean,
)

/** One row of Discover: its name and its cards, wide (16:9) or posters, and its chips (id to name) when it has them. */
internal class DRow(val id: String, val title: String, val poster: Boolean, val items: List<DCard>, val chips: List<Pair<String, String>>)

/** A title that was taken out of a row ("Hide from this row"): the row's id and name, and the title as it was shown. */
internal class DHidden(val row: String, val name: String, val title: String)

/** The titles hidden from Discover's rows, as Home TV keeps them; none when it does not answer. */
internal suspend fun readHidden(graph: AppGraph, base: String): List<DHidden> {
    val text = homeGet(graph, "$base/api/discover/hidden")
    val out = ArrayList<DHidden>()
    if (text == null) return out
    val list = runCatching { JSONObject(text).optJSONArray("list") }.getOrNull()
    if (list != null) {
        for (i in 0 until list.length()) {
            val x = list.optJSONObject(i) ?: continue
            out.add(DHidden(x.optString("row"), x.optString("name"), x.optString("t")))
        }
    }
    return out
}

/** Home TV's answer as rows; an answer that cannot be read gives none. */
internal fun parseDiscover(text: String): List<DRow> {
    val rows = JSONObject(text).optJSONArray("rows") ?: return emptyList()
    val out = ArrayList<DRow>()
    for (i in 0 until rows.length()) {
        val r = rows.optJSONObject(i) ?: continue
        val items = r.optJSONArray("items") ?: continue
        val cards = ArrayList<DCard>()
        for (n in 0 until items.length()) {
            val x = items.optJSONObject(n) ?: continue
            val go = x.optJSONObject("go") ?: JSONObject()
            val meta = x.optJSONArray("meta")
            val facts = ArrayList<String>()
            if (meta != null) for (m in 0 until meta.length()) facts.add(meta.optString(m))
            cards.add(
                DCard(
                    key = x.optString("k"), title = x.optString("t"), sub = x.optString("sub"), tag = x.optString("tag"), ch = x.optString("ch"),
                    bar = if (x.isNull("bar")) null else x.optInt("bar"),
                    img = x.optString("img"), poster = x.optString("poster"), logo = x.optString("logo"), live = x.optBoolean("live"),
                    kicker = x.optString("kicker"), where = x.optString("where"), meta = facts, desc = x.optString("desc"), back = x.optString("back"),
                    goType = go.optString("type"), goId = go.optString("id"), goName = go.optString("name"), goHash = go.optString("hash"), goUrl = go.optString("url"),
                    group = x.optString("group"), mixed = x.optBoolean("mixed"),
                ),
            )
        }
        val chips = ArrayList<Pair<String, String>>()
        r.optJSONArray("chips")?.let { a ->
            for (n in 0 until a.length()) {
                val c = a.optJSONObject(n) ?: continue
                chips.add(Pair(c.optString("id"), c.optString("name")))
            }
        }
        if (cards.isNotEmpty()) out.add(DRow(r.optString("id"), r.optString("title"), r.optString("shape") == "poster", cards, chips))
    }
    return out
}

/**
 * Home TV's Discover, drawn by the app itself: a hero that shows whichever card has the focus, and Home TV's rows
 * under it. What is in the rows, and why, is worked out by the Home TV server (/api/discover); this screen only draws
 * them, with the app's own cards, colours and focus. OK on a channel that is on now plays it in the app's player;
 * OK on a film or a series opens its page ([DiscoverTitleScreen]); OK on a later programme opens Home TV's own page
 * for it, in the web Discover screen. OK held on a card opens a short menu for it (build 13): open it, hide its title
 * from that row for good (Home TV keeps the list on the NAS, so it holds on every TV), or see what is hidden and put
 * one back.
 */
@Composable
fun DiscoverHomeScreen() {
    val graph = LocalGraph.current
    val nav = LocalNavigator.current
    val context = LocalContext.current
    val base = remember { HomeTvView.base(context) }
    val scope = rememberCoroutineScope()
    var rows by remember { mutableStateOf(HomeTv.rows) }
    var failed by remember { mutableStateOf(false) }
    // The hero shows the card the focus was last on (coming back from a channel or a page), else the first card.
    var shown by remember {
        mutableStateOf(HomeTv.rows?.let { all -> all.firstOrNull { it.id == HomeTv.lastRow }?.items?.firstOrNull { it.key == HomeTv.lastCard } ?: all.firstOrNull()?.items?.firstOrNull() })
    }
    var menu by remember { mutableStateOf(false) }
    val rowsFocus = remember { FocusRequester() }      // the rows as a whole: gives the focus back to the card that had it
    val startFocus = remember { FocusRequester() }     // the card the focus starts on when the screen opens
    var opened by remember { mutableStateOf(false) }
    // OK held on a card: the row and the card the menu is for; whether the list of hidden titles is showing, and the list.
    var held by remember { mutableStateOf<Pair<DRow, DCard>?>(null) }
    var hiddenOpen by remember { mutableStateOf(false) }
    var hiddenList by remember { mutableStateOf<List<DHidden>?>(null) }
    // Raised when the focus has to go to a named card (the one next to a card that was just hidden).
    var epoch by remember { mutableStateOf(0) }
    val toStart = remember { booleanArrayOf(false) }
    LaunchedEffect(Unit) { HomeTvView.started(context) }
    // Back from the app's player by another way than a title's page: what was played is still reported. And when
    // something was reported a moment ago (here, or on the title's page just left, perhaps still on its way), the rows
    // are asked for once more, so Continue watching shows it (build 12: Back pressed twice quickly beat the report).
    var again by remember { mutableStateOf(0) }
    LaunchedEffect(Unit) {
        delay(400)
        val r = reportPlayed(graph, context, base)
        if (r != null || System.currentTimeMillis() - HomeTv.reportedAt < 20_000L) {
            delay(1_500)
            again++
        }
    }

    // The rows, asked for again every two minutes while this screen is up (sooner after a failure).
    // The channel that was on when this screen opened is named to Home TV, which answers with a "Now watching" card as
    // the first of Picks (build 13; Mark, 2 Jan 2027: "When I go to discover, it stops the current feed, and I have to go
    // back to Guide to find it"). The channel stays stopped while browsing; OK on the card goes back to it.
    LaunchedEffect(base, again) {
        // The app stops the channel a moment after this screen opens: wait for that before the first ask.
        if (HomeTv.rows != null) delay(350)
        while (true) {
            val watching: String = graph.player.stoppedChannel()?.name ?: ""
            val got: List<DRow>? = withContext(Dispatchers.IO) {
                runCatching {
                    val address = if (watching.isEmpty()) "$base/api/discover" else "$base/api/discover?watching=" + java.net.URLEncoder.encode(watching, "UTF-8")
                    val request = okhttp3.Request.Builder().url(address).build()
                    val text: String? = graph.http.newCall(request).execute().use { r -> if (r.isSuccessful) r.body?.string() else null }
                    if (text == null) null else parseDiscover(text)
                }.getOrNull()
            }
            if (got != null && got.isNotEmpty()) {
                rows = got
                // Remembered without the "Now watching" card: it is only true while that channel is the one stopped.
                HomeTv.rows = got.mapNotNull { r -> val keep = r.items.filter { !it.key.startsWith("now:") }; if (keep.isEmpty()) null else if (keep.size == r.items.size) r else DRow(r.id, r.title, r.poster, keep, r.chips) }
                failed = false
                if (shown == null) shown = got.first().items.first()
            } else if (rows == null) failed = true
            delay(if (got == null) 15_000L else 120_000L)
        }
    }
    val list = rows
    LaunchedEffect(menu, list != null, held != null, epoch) {
        if (menu || list == null || held != null) return@LaunchedEffect
        // First time: the card to start on. After the menu or a card's menu closes: whichever card had the focus.
        // After a card was hidden: the card next to it, which is now the one to start on.
        focusSoon(if (opened && !toStart[0]) rowsFocus else startFocus)
        opened = true
        toStart[0] = false
    }

    fun openPage(hash: String) {
        HomeTvView.obtain(context).openPage(hash)
        nav.push(Screen.DiscoverWeb)
    }
    fun open(c: DCard) {
        when (c.goType) {
            "channel" -> HomeTv.play(graph, context, c.goId, c.goName, nav)
            // A film's or series' page is the app's own; any other page of Home TV (a programme) is still Home TV's.
            "page" -> {
                val t = titleOf(c.goHash)
                if (t != null) nav.push(Screen.DiscoverTitle(t.first, t.second)) else openPage(c.goHash)
            }
            "app" -> HomeTvView.obtain(context).openLink(c.goUrl)
            // A link of Home TV's own that sends on to a service's app (catch-up): ask where it leads, then open that.
            "link" -> { scope.launch { followLink(graph, context, nav, c.goUrl, c.tag) } }
            else -> Unit
        }
    }
    fun openMenu() { menu = true }
    // Takes a title out of one row. It goes from the screen at once and the focus moves to the next card (the one
    // before, at the end of a row); Home TV is told, keeps it, and the rows are asked for again so the gap is filled.
    fun hide(row: DRow, c: DCard) {
        val all = rows
        val at = row.items.indexOfFirst { it.key == c.key }
        val left = row.items.filter { it.title != c.title }
        val next = row.items.drop(at + 1).firstOrNull { it.title != c.title } ?: row.items.take(at.coerceAtLeast(0)).lastOrNull { it.title != c.title }
        val now = all?.mapNotNull { r -> if (r.id != row.id) r else if (left.isEmpty()) null else DRow(r.id, r.title, r.poster, left, r.chips) }
        if (now != null && now.isNotEmpty()) {
            val to = next ?: now.first().items.first()
            HomeTv.lastRow = if (next != null) row.id else now.first().id
            HomeTv.lastCard = to.key
            rows = now
            HomeTv.rows = now
            shown = to
            toStart[0] = true
            epoch++
        }
        held = null
        scope.launch {
            val a = homePost(graph, "$base/api/discover/hide", "play", JSONObject().put("row", row.id).put("t", c.title).put("hide", true).toString())
            val kept = a != null && a.optBoolean("ok")
            HomeTvView.note(context, "hide", row.title + " | " + c.title + (if (kept) "" else " | not kept " + (a?.optString("error") ?: "no answer")), kept)
            again++
        }
    }
    fun putBack(x: DHidden) {
        hiddenList = hiddenList?.filter { !(it.row == x.row && it.title == x.title) }
        scope.launch {
            val a = homePost(graph, "$base/api/discover/hide", "play", JSONObject().put("row", x.row).put("t", x.title).put("hide", false).toString())
            val done = a != null && a.optBoolean("ok")
            HomeTvView.note(context, "hide", x.name + " | " + x.title + " | put back" + (if (done) "" else ", not kept " + (a?.optString("error") ?: "no answer")), done)
            again++
        }
    }

    // Back opens the side menu, as Left does at the start of a row; Back again there asks before leaving the app.
    BackHandler(enabled = LocalScreenActive.current && !menu) { openMenu() }

    Box(Modifier.fillMaxSize()) {
        // The focused card's picture, behind the top of the screen, fading into the background.
        Crossfade(shown?.back?.takeIf { it.isNotEmpty() }, animationSpec = if (ThemeState.animations) tween(450) else snap(), label = "discover_hero") { image ->
            if (image != null) {
                Box(Modifier.fillMaxWidth().fillMaxHeight(0.62f)) {
                    // Kept from its top edge: this space is shallower than the picture, and heads are at the top of it.
                    TopImage(image, Modifier.fillMaxSize())
                    Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to Tokens.Background, 0.38f to Tokens.Background.copy(alpha = 0.85f), 1f to Tokens.Background.copy(alpha = 0.15f))))
                    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.45f to Tokens.Background.copy(alpha = 0f), 1f to Tokens.Background)))
                }
            }
        }
        if (list == null) {
            Box(Modifier.fillMaxSize().padding(Tokens.SafeMargin), contentAlignment = Alignment.Center) {
                Text(
                    if (failed) "Home TV can't be reached at $base. Trying again. Back opens the menu." else "Finding what to show",
                    style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize),
                )
            }
        } else {
            DiscoverRows(
                list, shown, rowsFocus, startFocus, epoch, Modifier.fillMaxSize().padding(horizontal = Tokens.SafeMargin).padding(top = Tokens.SafeMargin),
                onFocus = { shown = it }, onOpen = { open(it) }, onHold = { r, c -> hiddenOpen = false; held = Pair(r, c) }, onLeft = { openMenu() },
            )
        }
        if (menu) DiscoverMenu(onClose = { menu = false })
        // A card's own menu (OK held on it). Back closes the list of hidden titles first, then the menu.
        val h = held
        if (h != null) {
            BackHandler { if (hiddenOpen) hiddenOpen = false else held = null }
            if (!hiddenOpen) {
                // The "Now watching" card is not a title of the row: it cannot be hidden.
                val first = Choice(if (h.second.goType == "channel") "Watch now" else "Open", false, null) { held = null; open(h.second) }
                val last = Choice("Hidden titles", false, "See what is hidden, and put one back") { hiddenList = null; hiddenOpen = true }
                ChoiceDialog(
                    h.second.title,
                    if (h.second.key.startsWith("now:")) listOf(first, last)
                    else listOf(first, Choice("Hide from " + h.first.title, false, "It will not be shown in this row again") { hide(h.first, h.second) }, last),
                    onDismiss = { held = null },
                )
            } else {
                LaunchedEffect(Unit) { hiddenList = readHidden(graph, base) }
                val hl = hiddenList
                val lines = if (hl == null) listOf(Choice("Reading the list", false, null) { hiddenOpen = false })
                else if (hl.isEmpty()) listOf(Choice("Nothing is hidden", false, "OK closes this") { hiddenOpen = false })
                else hl.map { x -> Choice(x.title, false, "Hidden from " + x.name + ". OK puts it back") { putBack(x) } }
                ChoiceDialog("Hidden titles", lines, onDismiss = { hiddenOpen = false })
            }
        }
    }
}

/** The hero and, under it, the rows: one row and the start of the next show at a time, as in the app's Movies & Series. */
@Composable
private fun DiscoverRows(
    rows: List<DRow>, shown: DCard?, rowsFocus: FocusRequester, startFocus: FocusRequester, epoch: Int, modifier: Modifier,
    onFocus: (DCard) -> Unit, onOpen: (DCard) -> Unit, onHold: (DRow, DCard) -> Unit, onLeft: () -> Unit,
) {
    // Where to start: the row and card the focus was last on, if they are still here; else the first card of all.
    // Worked out again when a card has been hidden ([epoch]): the card next to it is then the one to start on.
    val start = remember(epoch) {
        val row = rows.firstOrNull { r -> r.id == HomeTv.lastRow && r.items.any { it.key == HomeTv.lastCard } }
        if (row != null) row.id to HomeTv.lastCard else rows.first().id to rows.first().items.first().key
    }
    val listState = rememberLazyListState(initialFirstVisibleItemIndex = rows.indexOfFirst { it.id == start.first }.coerceAtLeast(0))
    val scope = rememberCoroutineScope()
    val focusManager = LocalFocusManager.current
    val upRetry = remember { booleanArrayOf(false) }
    var focusedRow by remember { mutableStateOf<Any?>(null) }
    fun Modifier.homeRow(key: Any) = onFocusChanged { if (it.hasFocus) focusedRow = key }
        .focusGroup()
    // The focused row sits at the top of the list, whichever part of it has the focus (its chips or a card).
    RowToTop(listState, rows.indexOfFirst { it.id == focusedRow })

    BoxWithConstraints(modifier) {
        val wide: Dp = 208.dp
        val poster: Dp = 100.dp
        // A row: its name, a card and its two lines of words, plus the focused card's growth and ring.
        // (248: the row with chips on its title line is a little taller than a plain one; at 236 the list moved to fit the
        // focused poster and cut the chips under the hero.)
        val rowHeight = 248.dp
        val heroHeight = (maxHeight - rowHeight - 12.dp).coerceIn(0.dp, 300.dp)
        Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (shown != null && heroHeight >= 110.dp) DiscoverHero(shown, Modifier.height(heroHeight), full = heroHeight >= 190.dp)
            Box(
                Modifier.weight(1f).fillMaxWidth()
                    // Left with nothing further left: no focus change happens at all, so the side menu opens.
                    .onPreviewKeyEvent { e ->
                        if (e.type != KeyEventType.KeyDown || e.key != Key.DirectionLeft) return@onPreviewKeyEvent false
                        if (!focusManager.moveFocus(FocusDirection.Left)) onLeft()
                        true
                    }
                    .focusProperties {
                        onExit = {
                            val at = listState.layoutInfo.visibleItemsInfo.firstOrNull { it.key == focusedRow }?.index
                            if (requestedFocusDirection == FocusDirection.Up && at != null && at > 0) {
                                cancelFocusChange()
                                // Bring the row above into view, then move Up again: it is now the nearest thing above.
                                if (!upRetry[0]) scope.launch {
                                    listState.scrollToItem(at - 1)
                                    kotlinx.coroutines.withTimeoutOrNull(1_000) {
                                        while ((listState.layoutInfo.visibleItemsInfo.firstOrNull { it.index == at - 1 }?.size ?: 0) <= 0) withFrameNanos { }
                                    }
                                    upRetry[0] = true
                                    focusManager.moveFocus(FocusDirection.Up)
                                    upRetry[0] = false
                                }
                            }
                        }
                    }
                    .focusGroup(),
            ) {
                StillList {
                    LazyColumn(
                        state = listState,
                        modifier = Modifier.fillMaxSize()
                            .focusRequester(rowsFocus)
                            .focusRestorer()
                            .focusGroup(),
                        verticalArrangement = Arrangement.spacedBy(16.dp), contentPadding = PaddingValues(top = 8.dp, bottom = 24.dp),
                    ) {
                        items(rows, key = { it.id }) { row ->
                            Box(Modifier.homeRow(row.id)) {
                                UsualScroll {
                                    DiscoverRow(row, wide, poster, if (row.id == start.first) start.second else null, startFocus, onOpen, { c -> onHold(row, c) }) { c ->
                                        HomeTv.lastRow = row.id
                                        HomeTv.lastCard = c.key
                                        onFocus(c)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** What the focused card is: why it is here, its name, its facts and a line or two about it. Nothing here takes the focus. */
@Composable
private fun DiscoverHero(c: DCard, modifier: Modifier, full: Boolean) {
    Column(modifier.fillMaxWidth(0.58f), verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.Bottom)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (c.live) Box(Modifier.size(8.dp).background(Tokens.Live, CircleShape))
            val kicker = listOf(c.kicker, c.where).filter { it.isNotEmpty() }.joinToString("  ·  ")
            if (kicker.isNotEmpty()) Text(kicker, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Cyan, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.Bold))
        }
        Text(
            c.title, maxLines = 2, overflow = TextOverflow.Ellipsis,
            style = TextStyle(color = Tokens.Text, fontSize = 34.sp, fontWeight = FontWeight.ExtraBold, lineHeight = 40.sp, letterSpacing = (-0.3).sp),
        )
        MetaLine(c.meta, null)
        if (c.bar != null) ProgressLine((c.bar / 100f).coerceIn(0f, 1f), Modifier.width(180.dp), height = 4.dp)
        if (full && c.desc.isNotBlank()) Text(c.desc, maxLines = 2, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize, lineHeight = 22.sp))
    }
}

/** A row of cards with its name. */
@Composable
private fun DiscoverRow(row: DRow, wide: Dp, poster: Dp, startKey: String?, startFocus: FocusRequester, onOpen: (DCard) -> Unit, onHold: (DCard) -> Unit, onFocus: (DCard) -> Unit) {
    // A row with chips (New on your services): "All" shows the mixed cards, a service's chip shows its own. The choice is kept.
    var picked by remember(row.id) { mutableStateOf(HomeTv.chips[row.id] ?: "all") }
    val sel = if (row.chips.any { it.first == picked }) picked else "all"
    val shown = if (row.chips.isEmpty()) row.items else row.items.filter { if (sel == "all") it.mixed else it.group == sel }
    // The card the screen opens on; if it is not among the cards showing, the first of them.
    val startOn = if (startKey == null) null else if (shown.any { it.key == startKey }) startKey else shown.firstOrNull()?.key
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        // The row's name; a row with chips has them on the same line, so the row is no taller than the others (build 6
        // had them on a line of their own: the row no longer fitted under the hero and the screen jumped about).
        if (row.chips.isEmpty()) {
            Text(row.title, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = 17.sp, fontWeight = FontWeight.Bold))
        } else {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(row.title, maxLines = 1, style = TextStyle(color = Tokens.Text, fontSize = 17.sp, fontWeight = FontWeight.Bold))
                LazyRow(Modifier.weight(1f), contentPadding = PaddingValues(horizontal = 6.dp, vertical = 2.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(row.chips, key = { it.first }) { chip ->
                        FocusSurface(
                            onClick = { picked = chip.first; HomeTv.chips[row.id] = chip.first },
                            container = if (chip.first == sel) Tokens.Selected else Tokens.Raised, shape = Tokens.PillShape, scale = 1.03f,
                        ) {
                            Text(chip.second, Modifier.padding(horizontal = 12.dp, vertical = 4.dp), maxLines = 1, style = TextStyle(color = if (chip.first == sel) Tokens.Cyan else Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.SemiBold))
                        }
                    }
                }
            }
        }
        // A new list of cards for each chip, starting at its first card (or, when the screen opens, at the card to start on).
        androidx.compose.runtime.key(sel) {
            val rowState = rememberLazyListState(initialFirstVisibleItemIndex = if (startOn == null) 0 else shown.indexOfFirst { it.key == startOn }.coerceAtLeast(0))
            LazyRow(Modifier.roomForFocus(), state = rowState, contentPadding = FocusRoom, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                items(shown, key = { it.key }) { c ->
                    // The card the screen opens on carries the requester that gives it the focus.
                    val start = if (c.key == startOn) Modifier.focusRequester(startFocus) else Modifier
                    if (row.poster) {
                        PosterTile(c, poster, start, { onFocus(c) }, { onHold(c) }) { onOpen(c) }
                    } else {
                        WideCard(c, wide, start, { onFocus(c) }, { onHold(c) }) { onOpen(c) }
                    }
                }
            }
        }
    }
}

/** A 16:9 card: the picture (or the channel's logo), a tag, how far through it is, and two lines of words. */
@Composable
private fun WideCard(c: DCard, width: Dp, modifier: Modifier, onFocus: () -> Unit, onHold: () -> Unit, onClick: () -> Unit) {
    FocusSurface(
        onClick = onClick, onLongClick = onHold,
        modifier = modifier.width(width).onFocusChanged { if (it.hasFocus) onFocus() },
        shape = RoundedCornerShape(14.dp),
    ) {
        Column {
            Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).background(Tokens.Raised), contentAlignment = Alignment.Center) {
                // The programme's picture; with none, the channel's logo on the plain tile; with neither, the channel's name.
                if (c.img.isNotEmpty()) RemoteImage(c.img, Modifier.fillMaxSize())
                else if (c.logo.isNotEmpty()) RemoteImage(c.logo, Modifier.size(width = 96.dp, height = 44.dp), contentScale = ContentScale.Fit)
                else Text(c.ch.ifEmpty { c.title.take(1) }, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize, fontWeight = FontWeight.SemiBold))
                if (c.tag.isNotEmpty()) {
                    Text(
                        c.tag,
                        Modifier.align(Alignment.TopStart).padding(6.dp).background(Tokens.Background.copy(alpha = 0.85f), Tokens.PillShape).padding(horizontal = 8.dp, vertical = 2.dp),
                        maxLines = 1,
                        style = TextStyle(color = if (c.live) Tokens.Live else Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.SemiBold),
                    )
                }
            }
            if (c.bar != null) ProgressLine((c.bar / 100f).coerceIn(0f, 1f))
            Column(Modifier.padding(horizontal = 10.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(c.title, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.Medium))
                Text(c.sub.ifEmpty { c.ch }, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
            }
        }
    }
}

/** A poster with its title under it, as the app's own poster card, with OK held as well (that card has no hold). */
@Composable
private fun PosterTile(c: DCard, width: Dp, modifier: Modifier, onFocus: () -> Unit, onHold: () -> Unit, onClick: () -> Unit) {
    FocusSurface(
        onClick = onClick, onLongClick = onHold,
        modifier = modifier.width(width).onFocusChanged { if (it.hasFocus) onFocus() },
        shape = RoundedCornerShape(14.dp), scale = 1.05f,
    ) {
        Column {
            Box(Modifier.fillMaxWidth().aspectRatio(2f / 3f).background(Tokens.Raised), contentAlignment = Alignment.Center) {
                Text(c.title.take(1), style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.TitleSize))
                if (c.poster.isNotEmpty()) RemoteImage(c.poster, Modifier.fillMaxSize())
            }
            Text(
                c.title, maxLines = 1, minLines = 1, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(horizontal = 9.dp, vertical = 8.dp), style = TextStyle(color = Tokens.Text, fontSize = 13.sp, fontWeight = FontWeight.Medium),
            )
        }
    }
}

/** The app's own side menu, over Discover: Discover has the focus when it opens; Right closes it; Back asks before leaving. */
@Composable
private fun DiscoverMenu(onClose: () -> Unit) {
    val graph = LocalGraph.current
    val nav = LocalNavigator.current
    val context = LocalContext.current
    val settings by graph.settings.screenSettings.collectAsStateWithLifecycle(AppSettings())
    val profiles by graph.profiles.observe().collectAsStateWithLifecycle(emptyList())
    val libraryCount by remember(settings.activePlaylistId) { graph.library.shownCount(settings.activePlaylistId) }.collectAsStateWithLifecycle(0)
    fun go(screen: Screen) { onClose(); nav.push(screen) }
    DisposableEffect(Unit) {
        HomeTv.closeMenu = onClose
        onDispose { HomeTv.closeMenu = null }
    }
    BackHandler { HomeTvView.askLeave(context) }
    Box(Modifier.fillMaxSize().background(Tokens.Scrim)) {
        Row(Modifier.fillMaxHeight()) {
            NavRail(
                // Search from Discover is Home TV's own: the guide, every film and series, and people. (The app's own
                // search, of its channels, is in the TV guide's menu.)
                onSearch = { go(Screen.DiscoverTitle("search", 0L)) },
                // The guide sits straight on the player, as at a normal start: picking a channel there goes fullscreen.
                onTv = { onClose(); nav.replaceAll(Screen.Player); nav.push(Screen.Guide) },
                onSettings = { go(Screen.Settings) },
                onLibrary = if (libraryCount > 0) ({ go(Screen.Library) }) else null,
                onRecordings = { go(Screen.Recordings) },
                onSports = if (settings.showSports) ({ go(Screen.Sports) }) else null,
                onRadar = if (settings.showRadar) ({ go(Screen.Radar) }) else null,
                onAssistant = if (settings.assistantShown) ({ go(Screen.Assistant) }) else null,
                profileName = if (settings.profiles) profiles.firstOrNull { it.id == settings.activeProfileId }?.name ?: "Profiles" else null,
                onProfile = { graph.askProfile.value = true },
                // The menu's own start is Discover (see NavRail); nothing else here takes the focus first.
                focusFirst = null,
                onRight = onClose,
                order = settings.menuEntries, hidden = settings.hiddenMenuEntries,
            )
        }
    }
}
