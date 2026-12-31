package app.tiviate.hometv

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import app.tiviate.ui.LocalGraph
import app.tiviate.ui.LocalNavigator
import app.tiviate.ui.LocalScreenActive
import app.tiviate.ui.Screen
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** What the app's own screens need to know about Home TV's Discover screen. */
object HomeTv {
    /** Discover is the app's home on a TV: Back on the bare TV guide goes there, not out of the app. */
    @JvmField var home: Boolean = true

    /** The channel on now was started from Discover: Back from the picture returns there, once. */
    @JvmField var fromDiscover: Boolean = false
}

/**
 * Home TV's Discover screen: Home TV's own page ([HomeTvView]) shown as one of the app's screens. A live card on the
 * page plays in the app's own player; its menu opens the app's guide, Sports and Radar.
 */
@Composable
fun DiscoverScreen() {
    val graph = LocalGraph.current
    val nav = LocalNavigator.current
    val context = LocalContext.current
    val view = remember(context) { HomeTvView.obtain(context) }
    val host = remember(graph, nav, view) {
        object : HomeTvView.Host {
            // The page names the channel as Home TV knows it; this app numbers channels its own way, so the name decides.
            override fun playChannel(id: String?, name: String?, number: Int) {
                graph.appScope.launch {
                    val pid = graph.settings.settings.first().activePlaylistId
                    val all: List<app.tiviate.data.db.ChannelEntity> = if (pid == null) emptyList() else graph.db.channels().allInPlaylist(pid).filter { !it.hidden }
                    val want = HomeTvView.plain(name)
                    val found = all.firstOrNull { want.isNotEmpty() && HomeTvView.plain(it.name) == want }
                        ?: all.firstOrNull { !id.isNullOrEmpty() && it.stableKey == id }
                        ?: all.firstOrNull { want.length >= 4 && HomeTvView.plain(it.name).startsWith(want) }
                    val shown = name ?: ""
                    if (found == null) {
                        view.note("play", "$shown (not in this app's list)", false)
                        view.tell("\"$shown\" is not in this app's channel list")
                        return@launch
                    }
                    view.note("play", shown + " -> " + found.number + " " + found.name, true)
                    HomeTv.fromDiscover = true
                    graph.openChannel.value = found.playlistId to found.stableKey
                }
            }

            override fun openScreen(which: String?) {
                when (which) {
                    "player" -> { HomeTv.fromDiscover = true; nav.replaceAll(Screen.Player) }
                    // The guide sits straight on the player, as at a normal start: picking a channel there goes fullscreen.
                    "guide" -> { nav.replaceAll(Screen.Player); nav.push(Screen.Guide) }
                    "sports" -> nav.push(Screen.Sports)
                    "radar" -> nav.push(Screen.Radar)
                    "search" -> nav.push(Screen.Search)
                    "recordings" -> nav.push(Screen.Recordings)
                    "settings" -> nav.push(Screen.Settings)
                    else -> Unit
                }
                view.note("screen", which ?: "", true)
            }

            // The app's Appearance settings, for the page to follow.
            override fun look(): String {
                val s = graph.settings.latest
                val accent = String.format("%06X", s.accent.argb and 0xFFFFFFL)
                return "{\"accent\":\"#" + accent + "\",\"background\":\"" + s.backgroundTheme.name + "\",\"fontScale\":" + s.fontSize.scale +
                    ",\"panelTransparency\":" + s.panelTransparency + ",\"animations\":" + s.animations + "}"
            }
        }
    }
    DisposableEffect(view, host) {
        view.setHost(host)
        onDispose {
            view.setHost(null)
            view.leaving()
        }
    }
    BackHandler(enabled = LocalScreenActive.current) { view.back() }
    AndroidView(factory = { view.detached() }, modifier = Modifier.fillMaxSize(), update = { it.shown() })
}
