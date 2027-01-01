package app.tiviate.hometv

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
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
import app.tiviate.ui.player.focusSoon
import app.tiviate.ui.theme.Tokens
import org.json.JSONObject

/** One title a cast member has been in: what it is, its poster, the part they played, and whether it has been watched. */
internal class PTitle(val kind: String, val tmdb: Long, val title: String, val poster: String, val sub: String, val year: String, val seen: Boolean)

/** A cast member's page, as Home TV serves it (/api/discover/person): chips are an id and its words ("Films 6"). */
internal class PPerson(val name: String, val photo: String, val line: String, val chips: List<Pair<String, String>>, val list: List<PTitle>)

internal fun parsePerson(text: String): PPerson {
    val j = JSONObject(text)
    val chips = ArrayList<Pair<String, String>>()
    j.optJSONArray("chips")?.let { a ->
        for (i in 0 until a.length()) {
            val c = a.optJSONObject(i) ?: continue
            chips.add(Pair(c.optString("id"), c.optString("name")))
        }
    }
    val list = ArrayList<PTitle>()
    j.optJSONArray("list")?.let { a ->
        for (i in 0 until a.length()) {
            val x = a.optJSONObject(i) ?: continue
            list.add(PTitle(x.optString("kind"), x.optLong("tmdb"), x.optString("title"), x.optString("poster"), x.optString("sub"), x.optString("year"), x.optBoolean("seen")))
        }
    }
    return PPerson(j.optString("name"), j.optString("photo"), j.optString("line"), chips, list)
}

/**
 * A cast member's own page, drawn by the app: who they are, chips that narrow the list (all, not seen, seen, films,
 * series), and what they have been in as posters, best known first. OK on a poster opens that title's page.
 */
@Composable
internal fun DiscoverPersonScreen(id: Long) {
    val graph = LocalGraph.current
    val nav = LocalNavigator.current
    val context = LocalContext.current
    val base = remember { HomeTvView.base(context) }
    var person by remember(id) { mutableStateOf(HomeTv.people[id]) }
    var failed by remember(id) { mutableStateOf(false) }
    var picked by remember(id) { mutableStateOf("all") }
    val first = remember(id) { FocusRequester() }

    LaunchedEffect(id) {
        val text = homeGet(graph, "$base/api/discover/person?id=$id")
        val got: PPerson? = if (text == null) null else runCatching { parsePerson(text) }.getOrNull()
        if (got != null) {
            if (HomeTv.people.size > 20) HomeTv.people.clear()
            HomeTv.people[id] = got
            person = got
        } else if (person == null) failed = true
    }
    val p = person
    LaunchedEffect(id, p != null) { if (p != null) focusSoon(first) }

    Box(Modifier.fillMaxSize().background(Tokens.Background)) {
        if (p == null) {
            Box(Modifier.fillMaxSize().padding(Tokens.SafeMargin), contentAlignment = Alignment.Center) {
                Text(if (failed) "Home TV could not find them. Press Back." else "Finding them", style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize))
            }
        } else {
            val shown = p.list.filter { x ->
                when (picked) {
                    "unseen" -> !x.seen
                    "seen" -> x.seen
                    "movie" -> x.kind == "movie"
                    "tv" -> x.kind == "tv"
                    else -> true
                }
            }
            Column(Modifier.fillMaxSize().padding(horizontal = 40.dp).padding(top = 30.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    Box(Modifier.size(72.dp).clip(CircleShape).background(Tokens.Raised), contentAlignment = Alignment.Center) {
                        Text(p.name.take(1), style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.TitleSize))
                        if (p.photo.isNotEmpty()) TopImage(p.photo, Modifier.fillMaxSize())
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(p.name, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = 28.sp, fontWeight = FontWeight.ExtraBold))
                        if (p.line.isNotEmpty()) Text(p.line, maxLines = 1, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize))
                    }
                }
                LazyRow(Modifier.roomForFocus(), contentPadding = FocusRoom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    itemsIndexed(p.chips) { i, chip ->
                        FocusSurface(
                            onClick = { picked = chip.first },
                            modifier = if (i == 0) Modifier.focusRequester(first) else Modifier,
                            container = if (chip.first == picked) Tokens.Selected else Tokens.Raised, shape = Tokens.PillShape, scale = 1.03f,
                        ) {
                            Text(chip.second, Modifier.padding(horizontal = 12.dp, vertical = 5.dp), maxLines = 1, style = TextStyle(color = if (chip.first == picked) Tokens.Cyan else Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.SemiBold))
                        }
                    }
                }
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(116.dp),
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                    contentPadding = PaddingValues(start = 8.dp, end = 8.dp, top = 8.dp, bottom = 28.dp),
                ) {
                    items(shown, key = { it.kind + it.tmdb }) { x ->
                        PersonCard(x) { nav.push(Screen.DiscoverTitle(x.kind, x.tmdb)) }
                    }
                }
            }
        }
    }
}

/** One title on a cast member's page or in a search's results: its poster, its name, the part they played, and a tick when it has been watched. */
@Composable
internal fun PersonCard(x: PTitle, modifier: Modifier = Modifier, onClick: () -> Unit) {
    FocusSurface(onClick = onClick, modifier = modifier, shape = RoundedCornerShape(14.dp), scale = 1.05f) {
        Column {
            Box(Modifier.fillMaxWidth().aspectRatio(2f / 3f).background(Tokens.Raised), contentAlignment = Alignment.Center) {
                Text(x.title.take(1), style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.TitleSize))
                if (x.poster.isNotEmpty()) RemoteImage(x.poster, Modifier.fillMaxSize())
                if (x.seen) {
                    Box(Modifier.align(Alignment.TopEnd).padding(6.dp).size(20.dp).background(Tokens.Live, CircleShape), contentAlignment = Alignment.Center) {
                        Text("\u2713", style = TextStyle(color = Tokens.Background, fontSize = 12.sp, fontWeight = FontWeight.Bold))
                    }
                }
            }
            Column(Modifier.padding(horizontal = 8.dp, vertical = 7.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(x.title, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.Medium))
                Text(x.sub.ifEmpty { x.year }, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
            }
        }
    }
}
