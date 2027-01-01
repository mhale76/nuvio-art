package app.tiviate.hometv

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Icon
import androidx.tv.material3.Text
import app.tiviate.player.PlaybackState
import app.tiviate.ui.components.Clock
import app.tiviate.ui.components.FocusSurface
import app.tiviate.ui.components.ImageHosts
import app.tiviate.ui.components.imageCandidates
import app.tiviate.ui.player.BadgeRow
import app.tiviate.ui.player.optionIcon
import app.tiviate.ui.player.streamBadges
import app.tiviate.ui.theme.Tokens
import coil3.compose.AsyncImage

/**
 * A picture that fills its place and keeps its top edge: a wide backdrop shown in a shallower space loses its bottom,
 * not the heads at its top (the app's own RemoteImage crops from the middle).
 */
@Composable
internal fun TopImage(url: String?, modifier: Modifier = Modifier) {
    val candidates = remember(url) { ImageHosts.shared.order(imageCandidates(url)) }
    var index by remember(candidates) { mutableIntStateOf(0) }
    val current = candidates.getOrNull(index) ?: return
    AsyncImage(
        model = current, contentDescription = null, contentScale = ContentScale.Crop, alignment = Alignment.TopCenter, modifier = modifier,
        onError = { ImageHosts.shared.failed(current); index++ },
        onSuccess = { ImageHosts.shared.worked(current) },
    )
}

/** A round button with an icon only (Trailer, Watchlist, Watched on a title's page). [on]: lit, when what it stands for is set. */
@Composable
internal fun RoundIcon(icon: ImageVector, on: Boolean, modifier: Modifier = Modifier, onFocus: () -> Unit = {}, onClick: () -> Unit) {
    FocusSurface(
        onClick = onClick,
        modifier = modifier.size(38.dp).onFocusChanged { if (it.hasFocus) onFocus() },
        shape = CircleShape, container = if (on) Tokens.Selected else Tokens.Raised, scale = 1.1f,
    ) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = null, tint = if (on) Tokens.Cyan else Tokens.Text, modifier = Modifier.size(20.dp))
        }
    }
}

/**
 * The film player's info line, as the TV player has: the title, the stream's quality, frame rate, bitrate and sound as
 * tags, what is under the title (an episode's number and name), and the clock.
 */
@Composable
fun FilmInfo(title: String, playback: PlaybackState) {
    val parts = title.split(" \u00b7 ")
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(parts.first(), maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.Text, fontSize = 22.sp, fontWeight = FontWeight.Bold))
            if (parts.size > 1) {
                Text(parts.drop(1).joinToString(" \u00b7 "), maxLines = 1, overflow = TextOverflow.Ellipsis, style = TextStyle(color = Tokens.TextSecondary, fontSize = Tokens.BodySize))
            }
            BadgeRow(streamBadges(playback))
        }
        Clock(TextStyle(color = Tokens.Text, fontSize = Tokens.HeadingSize, fontWeight = FontWeight.Medium))
    }
}

/** One tile of the film player's strip, drawn as the TV player's option cards are: an icon, what it is, and its value. */
@Composable
fun FilmTile(tag: String, title: String, value: String?, modifier: Modifier = Modifier, onClick: () -> Unit) {
    FocusSurface(
        onClick = onClick,
        modifier = modifier.width(96.dp).height(76.dp),
        shape = Tokens.SmallShape, container = Tokens.Raised.copy(alpha = 0.85f),
    ) {
        Column(
            Modifier.fillMaxSize().padding(horizontal = 8.dp, vertical = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
        ) {
            Icon(optionIcon(tag), contentDescription = null, tint = Tokens.Text, modifier = Modifier.size(22.dp))
            Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center, style = TextStyle(color = Tokens.Text, fontSize = Tokens.CaptionSize, fontWeight = FontWeight.SemiBold))
            if (value != null) Text(value, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center, style = TextStyle(color = Tokens.TextSecondary, fontSize = 11.sp))
        }
    }
}

/**
 * A list of rows that keeps still. The app's usual rule moves a list so the focused thing keeps a margin round it; in a
 * list of rows that put a chip and a poster of one row at two different heights, and fought a row that the screen had
 * put in place itself, so the rows jumped at every press (Mark, 1 Jan 2027, builds 8 and 9). Inside [StillList] the
 * up-and-down list never moves by itself: the screen puts the focused row at the top with [RowToTop]. Each row wraps
 * its own content in [UsualScroll], so moving sideways along a row works as everywhere else in the app.
 */
@OptIn(ExperimentalFoundationApi::class)
private val StillScroll = object : BringIntoViewSpec {
    override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float = 0f
}

// The app's usual rule, kept for the rows inside a still list. (Private, and the two functions below do not name the
// rule's type, so the screens that call them need no opt-in of their own.)
@OptIn(ExperimentalFoundationApi::class)
private val LocalUsualScroll = compositionLocalOf<BringIntoViewSpec?> { null }

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun StillList(content: @Composable () -> Unit) {
    val usual = LocalBringIntoViewSpec.current
    CompositionLocalProvider(LocalUsualScroll provides usual, LocalBringIntoViewSpec provides StillScroll) { content() }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun UsualScroll(content: @Composable () -> Unit) {
    val usual = LocalUsualScroll.current
    if (usual == null) content() else CompositionLocalProvider(LocalBringIntoViewSpec provides usual) { content() }
}

/** Puts row [index] at the top of its list (under the list's own top padding) whenever the focus moves to another row. */
@Composable
internal fun RowToTop(listState: LazyListState, index: Int) {
    LaunchedEffect(index) { if (index >= 0) listState.animateScrollToItem(index) }
}
