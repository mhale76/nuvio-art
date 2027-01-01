package app.tiviate.hometv

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Search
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
import androidx.compose.ui.text.input.KeyboardType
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
import app.tiviate.ui.components.TvTextField
import app.tiviate.ui.components.roomForFocus
import app.tiviate.ui.player.focusSoon
import app.tiviate.ui.theme.Tokens
import kotlinx.coroutines.delay
import org.json.JSONObject

/** A programme of the guide found by a search: its name, when and where it is on, its picture, and the showing itself. */
internal class SProg(val title: String, val sub: String, val img: String, val ch: String, val s: Long, val on: Boolean)

/** A person found by a search. */
internal class SPerson(val id: Long, val name: String, val photo: String, val sub: String)

/** What a search found (/api/discover/search): in the guide, among all films and series, and people. [q]: the words it is for. */
internal class SFound(val q: String, val tv: List<SProg>, val titles: List<PTitle>, val people: List<SPerson>)

internal fun parseSearch(text: String): SFound {
    val j = JSONObject(text)
    val tv = ArrayList<SProg>()
    j.optJSONArray("tv")?.let { a ->
        for (i in 0 until a.length()) {
            val x = a.optJSONObject(i) ?: continue
            tv.add(SProg(x.optString("title"), x.optString("sub"), x.optString("img"), x.optString("ch"), x.optLong("s"), x.optBoolean("on")))
        }
    }
    val titles = ArrayList<PTitle>()
    j.optJSONArray("titles")?.let { a ->
        for (i in 0 until a.length()) {
            val x = a.optJSONObject(i) ?: continue
            titles.add(PTitle(x.optString("kind"), x.optLong("tmdb"), x.optString("title"), x.optString("poster"), x.optString("sub"), "", x.optBoolean("seen")))
        }
    }
    val people = ArrayList<SPerson>()
    j.optJSONArray("people")?.let { a ->
        for (i in 0 until a.length()) {
            val x = a.optJSONObject(i) ?: continue
            people.add(SPerson(x.optLong("id"), x.optString("name"), x.optString("photo"), x.optString("sub")))
        }
    }
    return SFound(j.optString("q"), tv, titles, people)
}

/**
 * Home TV's search, drawn by the app: one box, and under it what the guide has (on now first), any film or series
 * whether it is on TV or not, and people. OK on a result opens the app's own page for it. What was typed and found is
 * kept, so coming back from a result shows the same list.
 */
@Composable
internal fun DiscoverSearchScreen() {
    val graph = LocalGraph.current
    val nav = LocalNavigator.current
    val context = LocalContext.current
    val base = remember { HomeTvView.base(context) }
    var query by remember { mutableStateOf(HomeTv.searchQuery) }
    var found by remember { mutableStateOf(HomeTv.searchFound) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val field = remember { FocusRequester() }
    val results = remember { FocusRequester() }

    LaunchedEffect(query) {
        HomeTv.searchQuery = query
        val q = query.trim()
        if (q.length < 2) {
            found = null
            HomeTv.searchFound = null
            return@LaunchedEffect
        }
        if (HomeTv.searchFound?.q == q) return@LaunchedEffect
        delay(600)                                            // typing: ask once the words have stopped changing
        busy = true
        val text = homeGet(graph, "$base/api/discover/search?q=" + java.net.URLEncoder.encode(q, "UTF-8"))
        busy = false
        val got: SFound? = if (text == null) null else runCatching { parseSearch(text) }.getOrNull()
        failed = got == null
        if (got != null) {
            found = got
            HomeTv.searchFound = got
        }
    }
    // Opened afresh: the box. Come back to from a result: the results.
    LaunchedEffect(Unit) { focusSoon(if (HomeTv.searchFound == null) field else results) }

    val f = found
    Box(Modifier.fillMaxSize().background(Tokens.Background)) {
        Column(Modifier.fillMaxSize().padding(horizontal = 40.dp).padding(top = 28.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Box(Modifier.fillMaxWidth(0.62f)) {
                TvTextField(
                    "", query, { query = it }, modifier = Modifier.focusRequester(field), hint = "Film, series, programme or person",
                    keyboardType = KeyboardType.Text, clearable = true, pill = true, leadingIcon = Icons.Rounded.Search, busy = busy,
                )
            }
            val words = when {
                f == null && failed -> "Home TV did not answer"
                f == null -> "OK on the box to type. Two letters or more."
                f.tv.isEmpty() && f.titles.isEmpty() && f.people.isEmpty() -> "Nothing found"
                else -> ""
            }
            if (words.isNotEmpty()) Text(words, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize))
            if (f != null) {
                // The first card of the first part that has any takes the focus when the screen is come back to.
                val firstPart = if (f.tv.isNotEmpty()) "tv" else if (f.titles.isNotEmpty()) "titles" else "people"
                LazyColumn(Modifier.weight(1f).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(16.dp), contentPadding = PaddingValues(top = 4.dp, bottom = 28.dp)) {
                    if (f.tv.isNotEmpty()) item(key = "tv") {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("On TV", style = TextStyle(color = Tokens.Text, fontSize = 17.sp, fontWeight = FontWeight.Bold))
                            LazyRow(Modifier.roomForFocus(), contentPadding = FocusRoom, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                itemsIndexed(f.tv) { i, p ->
                                    SearchProg(p, if (i == 0 && firstPart == "tv") Modifier.focusRequester(results) else Modifier) { nav.push(Screen.DiscoverTitle("prog:" + p.ch, p.s)) }
                                }
                            }
                        }
                    }
                    if (f.titles.isNotEmpty()) item(key = "titles") {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Films and series", style = TextStyle(color = Tokens.Text, fontSize = 17.sp, fontWeight = FontWeight.Bold))
                            LazyRow(Modifier.roomForFocus(), contentPadding = FocusRoom, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                itemsIndexed(f.titles) { i, x ->
                                    PersonCard(x, (if (i == 0 && firstPart == "titles") Modifier.focusRequester(results) else Modifier).width(104.dp)) { nav.push(Screen.DiscoverTitle(x.kind, x.tmdb)) }
                                }
                            }
                        }
                    }
                    if (f.people.isNotEmpty()) item(key = "people") {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("People", style = TextStyle(color = Tokens.Text, fontSize = 17.sp, fontWeight = FontWeight.Bold))
                            LazyRow(Modifier.roomForFocus(), contentPadding = FocusRoom, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                itemsIndexed(f.people) { i, x ->
                                    SearchPerson(x, if (i == 0 && firstPart == "people") Modifier.focusRequester(results) else Modifier) { nav.push(Screen.DiscoverTitle("person", x.id)) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** A programme found in the guide: its picture, a tag when it is on now, its name, and when and where. */
@Composable
private fun SearchProg(p: SProg, modifier: Modifier, onClick: () -> Unit) {
    FocusSurface(onClick = onClick, modifier = modifier.width(208.dp), shape = RoundedCornerShape(14.dp)) {
        Column {
            Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).background(Tokens.Raised), contentAlignment = Alignment.Center) {
                Text(p.title.take(1), style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.TitleSize))
                if (p.img.isNotEmpty()) RemoteImage(p.img, Modifier.fillMaxSize())
                if (p.on) {
                    Text(
                        "On now",
                        Modifier.align(Alignment.TopStart).padding(6.dp).background(Tokens.Background.copy(alpha = 0.85f), Tokens.PillShape).padding(horizontal = 8.dp, vertical = 2.dp),
                        maxLines = 1,
                        style = TextStyle(color = Tokens.Live, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.SemiBold),
                    )
                }
            }
            Column(Modifier.padding(horizontal = 10.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(p.title, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.Medium))
                Text(p.sub, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
            }
        }
    }
}

/** A person found by a search: their picture in a circle, their name, and what they are known for. */
@Composable
private fun SearchPerson(x: SPerson, modifier: Modifier, onClick: () -> Unit) {
    FocusSurface(onClick = onClick, modifier = modifier.width(112.dp), shape = RoundedCornerShape(14.dp), scale = 1.05f) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 10.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Box(Modifier.size(76.dp).clip(CircleShape).background(Tokens.Raised), contentAlignment = Alignment.Center) {
                Text(x.name.take(1), style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.TitleSize))
                if (x.photo.isNotEmpty()) TopImage(x.photo, Modifier.fillMaxSize())
            }
            Text(x.name, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.Medium))
            if (x.sub.isNotEmpty()) Text(x.sub, maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.CaptionSize))
        }
    }
}
