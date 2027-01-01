package app.tiviate.hometv

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Text
import app.tiviate.ui.LocalGraph
import app.tiviate.ui.LocalNavigator
import app.tiviate.ui.Screen
import app.tiviate.ui.components.FocusRoom
import app.tiviate.ui.components.FocusSurface
import app.tiviate.ui.components.RemoteImage
import app.tiviate.ui.components.roomForFocus
import app.tiviate.ui.library.MetaLine
import app.tiviate.ui.player.focusSoon
import app.tiviate.ui.theme.Tokens
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

/** A folder of Browse (BBC, Netflix, Comedy): its place in its collection, its name and pictures, and how many rows it has. */
internal class BFolder(val f: Int, val title: String, val cover: String, val logo: String, val hero: String, val rows: Int)

/** A collection of Browse (Channels, Streaming, Genres): its place, its name, and its folders. */
internal class BCollection(val c: Int, val title: String, val folders: List<BFolder>)

/** Browse as Home TV serves it (/api/discover/browse). [ready]: the add-on's address is set on the NAS. [have]: a layout is there. */
internal class BHome(val ready: Boolean, val have: Boolean, val collections: List<BCollection>)

/** One title in a folder's row: what it is, the number it opens by, and what the hero says about it. */
internal class BItem(val kind: String, val num: Long, val title: String, val poster: String, val back: String, val meta: List<String>, val desc: String, val seen: Boolean)

/** A folder's own page (/api/discover/folder): its name, its collection's, its pictures, and its rows by name. */
internal class BFolderPage(val title: String, val collection: String, val hero: String, val logo: String, val ready: Boolean, val rows: List<String>)

internal fun parseBrowse(text: String): BHome {
    val j = JSONObject(text)
    val cols = ArrayList<BCollection>()
    j.optJSONArray("collections")?.let { a ->
        for (i in 0 until a.length()) {
            val c = a.optJSONObject(i) ?: continue
            val folders = ArrayList<BFolder>()
            c.optJSONArray("folders")?.let { fa ->
                for (k in 0 until fa.length()) {
                    val f = fa.optJSONObject(k) ?: continue
                    folders.add(BFolder(f.optInt("f"), f.optString("title"), f.optString("cover"), f.optString("logo"), f.optString("hero"), f.optInt("rows")))
                }
            }
            if (folders.isNotEmpty()) cols.add(BCollection(c.optInt("c"), c.optString("title"), folders))
        }
    }
    return BHome(j.optBoolean("ready"), j.optBoolean("have"), cols)
}

internal fun parseFolder(text: String): BFolderPage {
    val j = JSONObject(text)
    val rows = ArrayList<String>()
    j.optJSONArray("rows")?.let { a ->
        for (i in 0 until a.length()) {
            val r = a.optJSONObject(i) ?: continue
            rows.add(r.optString("title"))
        }
    }
    return BFolderPage(j.optString("title"), j.optString("collection"), j.optString("hero"), j.optString("logo"), j.optBoolean("ready"), rows)
}

internal fun parseRow(text: String): List<BItem> {
    val out = ArrayList<BItem>()
    val a = JSONObject(text).optJSONArray("items") ?: return out
    for (i in 0 until a.length()) {
        val x = a.optJSONObject(i) ?: continue
        val meta = ArrayList<String>()
        x.optJSONArray("meta")?.let { m -> for (k in 0 until m.length()) meta.add(m.optString(k)) }
        out.add(BItem(x.optString("kind"), x.optLong("num"), x.optString("title"), x.optString("poster"), x.optString("back"), meta, x.optString("desc"), x.optBoolean("seen")))
    }
    return out
}

/** The picture behind the top of a Browse screen, fading into the background on the left and at the bottom. */
@Composable
private fun BrowseBackdrop(image: String) {
    if (image.isEmpty()) return
    Box(Modifier.fillMaxWidth().fillMaxHeight(0.6f)) {
        TopImage(image, Modifier.fillMaxSize())
        Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to Tokens.Background, 0.38f to Tokens.Background.copy(alpha = 0.85f), 1f to Tokens.Background.copy(alpha = 0.15f))))
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.45f to Tokens.Background.copy(alpha = 0f), 1f to Tokens.Background)))
    }
}

/**
 * Browse: the viewer's own collections and folders (as built for Nuvio in Xperience), a row of folder tiles for each
 * collection. The picture and name at the top are the focused folder's. OK opens the folder.
 */
@Composable
internal fun DiscoverBrowseScreen() {
    val graph = LocalGraph.current
    val nav = LocalNavigator.current
    val context = LocalContext.current
    val base = remember { HomeTvView.base(context) }
    val scope = rememberCoroutineScope()
    var home by remember { mutableStateOf(HomeTv.browse) }
    var failed by remember { mutableStateOf(false) }
    var shown by remember { mutableStateOf<BFolder?>(null) }
    var shownIn by remember { mutableStateOf("") }
    val first = remember { FocusRequester() }

    LaunchedEffect(Unit) {
        val text = homeGet(graph, "$base/api/discover/browse")
        val got: BHome? = if (text == null) null else runCatching { parseBrowse(text) }.getOrNull()
        if (got != null) {
            HomeTv.browse = got
            home = got
        } else if (home == null) failed = true
    }
    val h = home
    // Where to start: the folder last opened, if it is still there; else the first folder of all.
    val start = remember(h) {
        val at = HomeTv.browseAt
        val found = h?.collections?.firstOrNull { c -> c.folders.any { f -> c.c.toString() + "|" + f.f == at } }
        if (found != null) at else h?.collections?.firstOrNull()?.let { c -> c.c.toString() + "|" + c.folders.first().f } ?: ""
    }
    LaunchedEffect(h != null && h.collections.isNotEmpty()) { if (h != null && h.collections.isNotEmpty()) focusSoon(first) }

    Box(Modifier.fillMaxSize().background(Tokens.Background)) {
        BrowseBackdrop(shown?.hero ?: "")
        if (h == null || h.collections.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(Tokens.SafeMargin), contentAlignment = Alignment.Center) {
                Text(
                    if (h == null && failed) "Home TV did not answer. Press Back." else if (h == null) "Finding your collections" else "Browse has no collections yet. They are copied from Nuvio on the NAS side.",
                    style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize),
                )
            }
        } else {
            val listState = rememberLazyListState(initialFirstVisibleItemIndex = h.collections.indexOfFirst { c -> start.startsWith(c.c.toString() + "|") }.coerceAtLeast(0))
            // The collection with the focus sits at the top of the list, its name showing; moving along it moves nothing.
            var rowAt by remember { mutableStateOf(-1) }
            RowToTop(listState, rowAt)
            Column(Modifier.fillMaxSize().padding(horizontal = Tokens.SafeMargin).padding(top = Tokens.SafeMargin), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Column(Modifier.fillMaxWidth(0.58f).height(170.dp), verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.Bottom)) {
                    Text("Browse  \u00b7  " + shownIn, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Cyan, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.Bold))
                    val f = shown
                    if (f != null && f.logo.isNotEmpty()) RemoteImage(f.logo, Modifier.height(56.dp).width(220.dp), contentScale = ContentScale.Fit)
                    else Text(f?.title ?: "", maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = 34.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = (-0.3).sp))
                    if (f != null) Text(f.title + "  \u00b7  " + f.rows + (if (f.rows == 1) " row" else " rows"), maxLines = 1, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize))
                    if (!h.ready) Text("The rows inside need the Xperience link set on the NAS.", maxLines = 1, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
                }
                StillList { usual -> LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = listState, verticalArrangement = Arrangement.spacedBy(14.dp), contentPadding = PaddingValues(top = 6.dp, bottom = 28.dp)) {
                    itemsIndexed(h.collections, key = { _, c -> c.c }) { ci, c ->
                        UsualScroll(usual) { Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(c.title, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = 17.sp, fontWeight = FontWeight.Bold))
                            val rowState = rememberLazyListState(initialFirstVisibleItemIndex = c.folders.indexOfFirst { f -> c.c.toString() + "|" + f.f == start }.coerceAtLeast(0))
                            LazyRow(Modifier.roomForFocus(), state = rowState, contentPadding = FocusRoom, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                itemsIndexed(c.folders, key = { _, f -> f.f }) { _, f ->
                                    val key = c.c.toString() + "|" + f.f
                                    FocusSurface(
                                        onClick = {
                                            HomeTv.browseAt = key
                                            nav.push(Screen.DiscoverTitle("folder:" + c.c, f.f.toLong()))
                                        },
                                        modifier = (if (key == start) Modifier.focusRequester(first) else Modifier).width(192.dp).onFocusChanged {
                                            if (it.hasFocus) {
                                                shown = f
                                                shownIn = c.title
                                                rowAt = ci
                                            }
                                        },
                                        shape = RoundedCornerShape(14.dp), scale = 1.05f,
                                    ) {
                                        Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).background(Tokens.Raised), contentAlignment = Alignment.Center) {
                                            Text(f.title, maxLines = 2, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize, fontWeight = FontWeight.SemiBold))
                                            if (f.cover.isNotEmpty()) RemoteImage(f.cover, Modifier.fillMaxSize())
                                        }
                                    }
                                }
                            }
                        } }
                    }
                } }
            }
        }
    }
}

/**
 * One folder of Browse: its rows, each a catalogue of the Xperience add-on read by Home TV, as posters. The picture and
 * words at the top are the focused title's. Rows arrive one after another. OK opens the app's own page for the title.
 */
@Composable
internal fun DiscoverFolderScreen(c: Int, f: Int) {
    val graph = LocalGraph.current
    val nav = LocalNavigator.current
    val context = LocalContext.current
    val base = remember { HomeTvView.base(context) }
    val scope = rememberCoroutineScope()
    val here = "$c|$f"
    var page by remember(here) { mutableStateOf(HomeTv.folders[here]) }
    var failed by remember(here) { mutableStateOf(false) }
    // The rows read so far, by their place: a row not here yet is still being read; an empty one had nothing.
    var rows by remember(here) { mutableStateOf<Map<Int, List<BItem>>>(HomeTv.folderRows[here] ?: emptyMap()) }
    var shown by remember(here) { mutableStateOf<BItem?>(null) }
    var focused by remember(here) { mutableStateOf(false) }
    val first = remember(here) { FocusRequester() }
    val listState = rememberLazyListState()
    // The row with the focus sits at the top of the list, its name showing; moving along it moves nothing.
    var rowAt by remember(here) { mutableStateOf(-1) }
    RowToTop(listState, rowAt)

    LaunchedEffect(here) {
        var p = page
        if (p == null) {
            val text = homeGet(graph, "$base/api/discover/folder?c=$c&f=$f", slow = true)
            p = if (text == null) null else runCatching { parseFolder(text) }.getOrNull()
            if (p == null) { failed = true; return@LaunchedEffect }
            if (HomeTv.folders.size > 40) { HomeTv.folders.clear(); HomeTv.folderRows.clear() }
            HomeTv.folders[here] = p
            page = p
        }
        for (r in p.rows.indices) {
            if (rows.containsKey(r)) continue
            val text = homeGet(graph, "$base/api/discover/row?c=$c&f=$f&r=$r", slow = true)
            val got: List<BItem> = if (text == null) emptyList() else runCatching { parseRow(text) }.getOrNull() ?: emptyList()
            val next = HashMap(rows)
            next[r] = got
            rows = next
            // Only what was really read is kept for coming back (a row that failed is asked for again next time).
            if (text != null) HomeTv.folderRows[here] = next.filter { it.value.isNotEmpty() }
        }
    }
    val p = page
    // Where to start: the title last opened in this folder, if it is among the rows read; else the first title there is.
    val at = HomeTv.folderAt[here] ?: ""
    val firstRow = rows.keys.sorted().firstOrNull { rows[it]?.isNotEmpty() == true }
    val startRow = rows.keys.firstOrNull { r -> rows[r]?.any { x -> r.toString() + "|" + x.kind + x.num == at } == true } ?: firstRow
    val startKey = if (startRow == null) "" else if (rows[startRow]?.any { x -> startRow.toString() + "|" + x.kind + x.num == at } == true) at else startRow.toString() + "|" + (rows[startRow]?.firstOrNull()?.let { it.kind + it.num } ?: "")
    LaunchedEffect(here, startRow != null) {
        if (startRow != null && !focused) {
            listState.scrollToItem(startRow)
            focusSoon(first)
        }
    }

    Box(Modifier.fillMaxSize().background(Tokens.Background)) {
        BrowseBackdrop(shown?.back?.takeIf { it.isNotEmpty() } ?: p?.hero ?: "")
        if (p == null) {
            Box(Modifier.fillMaxSize().padding(Tokens.SafeMargin), contentAlignment = Alignment.Center) {
                Text(if (failed) "Home TV could not open this folder. Press Back." else "Opening the folder", style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize))
            }
        } else {
            Column(Modifier.fillMaxSize().padding(horizontal = Tokens.SafeMargin).padding(top = Tokens.SafeMargin), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Column(Modifier.fillMaxWidth(0.58f).height(190.dp), verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.Bottom)) {
                    Text(p.collection + "  \u00b7  " + p.title, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Cyan, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.Bold))
                    val x = shown
                    Text(x?.title ?: p.title, maxLines = 2, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = 32.sp, fontWeight = FontWeight.ExtraBold, lineHeight = 38.sp, letterSpacing = (-0.3).sp))
                    if (x != null) MetaLine(x.meta, null)
                    if (x != null && x.desc.isNotBlank()) Text(x.desc, maxLines = 2, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize, lineHeight = 22.sp))
                    if (!p.ready) Text("The rows need the Xperience link set on the NAS.", maxLines = 1, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize))
                }
                StillList { usual -> LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = listState, verticalArrangement = Arrangement.spacedBy(14.dp), contentPadding = PaddingValues(top = 6.dp, bottom = 28.dp)) {
                    itemsIndexed(p.rows) { r, name ->
                        val list = rows[r]
                        UsualScroll(usual) { Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(name, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = 17.sp, fontWeight = FontWeight.Bold))
                            if (list == null || list.isEmpty()) {
                                Text(if (list == null) "Reading" else "Nothing here just now", style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
                            } else {
                                val rowState = rememberLazyListState(initialFirstVisibleItemIndex = list.indexOfFirst { x -> r.toString() + "|" + x.kind + x.num == startKey }.coerceAtLeast(0))
                                LazyRow(Modifier.roomForFocus(), state = rowState, contentPadding = FocusRoom, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    itemsIndexed(list, key = { i, x -> i.toString() + x.kind + x.num }) { _, x ->
                                        val key = r.toString() + "|" + x.kind + x.num
                                        FocusSurface(
                                            onClick = {
                                                HomeTv.folderAt[here] = key
                                                nav.push(Screen.DiscoverTitle(x.kind, x.num))
                                            },
                                            modifier = (if (key == startKey) Modifier.focusRequester(first) else Modifier).width(100.dp).onFocusChanged {
                                                if (it.hasFocus) {
                                                    shown = x
                                                    focused = true
                                                    rowAt = r
                                                }
                                            },
                                            shape = RoundedCornerShape(14.dp), scale = 1.05f,
                                        ) {
                                            Column {
                                                Box(Modifier.fillMaxWidth().aspectRatio(2f / 3f).background(Tokens.Raised), contentAlignment = Alignment.Center) {
                                                    Text(x.title.take(1), style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.TitleSize))
                                                    if (x.poster.isNotEmpty()) RemoteImage(x.poster, Modifier.fillMaxSize())
                                                    if (x.seen) {
                                                        Text(
                                                            "\u2713",
                                                            Modifier.align(Alignment.TopEnd).padding(6.dp).background(Tokens.Live, RoundedCornerShape(10.dp)).padding(horizontal = 5.dp, vertical = 1.dp),
                                                            style = TextStyle(color = Tokens.Background, fontSize = 12.sp, fontWeight = FontWeight.Bold),
                                                        )
                                                    }
                                                }
                                                Text(x.title, Modifier.padding(horizontal = 8.dp, vertical = 7.dp), maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.Medium))
                                            }
                                        }
                                    }
                                }
                            }
                        } }
                    }
                } }
            }
        }
    }
}
