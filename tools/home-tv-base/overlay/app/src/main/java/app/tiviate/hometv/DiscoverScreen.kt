package app.tiviate.hometv

import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import app.tiviate.AppGraph
import app.tiviate.ui.LocalGraph
import app.tiviate.ui.LocalNavigator
import app.tiviate.ui.Navigator
import app.tiviate.ui.LocalScreenActive
import app.tiviate.ui.Screen
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** What the app's own screens need to know about Home TV's Discover screens, and what the two of them share. */
object HomeTv {
    /** Discover is the app's home on a TV: Back on the bare TV guide goes there, not out of the app. */
    @JvmField var home: Boolean = true

    /** The channel on now was started from Discover: Back from the picture returns there, once. */
    @JvmField var fromDiscover: Boolean = false

    /** The rows last shown, so Discover is drawn at once when it is come back to. */
    internal var rows: List<DRow>? = null

    /** Where the focus was on Discover (a row and a card), to come back to. */
    internal var lastRow: String = ""
    internal var lastCard: String = ""

    /** Title pages already read, so one opens at once when it is come back to (from the player, say). */
    internal val titles: HashMap<String, TTitle> = HashMap()

    /** The chip picked on a row that has chips (New on your services), by the row's id. */
    internal val chips: HashMap<String, String> = HashMap()

    /** What the app's player was last given, until it has been looked at again: played to its end, it is reported to Home TV. */
    internal var played: Played? = null

    /** Episodes that came on by themselves one after another; after three, the next waits for a press. */
    internal var autoPlays: Int = 0

    /** Set while Discover's own side menu is open: closes it. */
    internal var closeMenu: (() -> Unit)? = null

    /** The side menu's Discover entry: on Discover it only closes the menu. */
    fun goDiscover(nav: Navigator) {
        val close = closeMenu
        if (close != null) close() else nav.push(Screen.Discover)
    }

    /** The side menu's "Discover (web)" entry: Home TV's own page, at its home. */
    fun goWeb(context: Context, nav: Navigator) {
        HomeTvView.obtain(context).openHome()
        nav.push(Screen.DiscoverWeb)
    }

    /**
     * Plays a live channel named by Home TV in the app's own player. Home TV names the channel as it knows it; this
     * app numbers channels its own way, so the name decides, then Home TV's id, then the start of the name.
     */
    fun play(graph: AppGraph, context: Context, id: String?, name: String?) {
        graph.appScope.launch {
            val pid = graph.settings.settings.first().activePlaylistId
            val all: List<app.tiviate.data.db.ChannelEntity> = if (pid == null) emptyList() else graph.db.channels().allInPlaylist(pid).filter { !it.hidden }
            val want = HomeTvView.plain(name)
            val found = all.firstOrNull { want.isNotEmpty() && HomeTvView.plain(it.name) == want }
                ?: all.firstOrNull { !id.isNullOrEmpty() && it.stableKey == id }
                ?: all.firstOrNull { want.length >= 4 && HomeTvView.plain(it.name).startsWith(want) }
            val shown = name ?: ""
            if (found == null) {
                HomeTvView.note(context, "play", "$shown (not in this app's list)", false)
                HomeTvView.tell(context, "\"$shown\" is not in this app's channel list")
                return@launch
            }
            HomeTvView.note(context, "play", shown + " -> " + found.number + " " + found.name, true)
            fromDiscover = true
            graph.openChannel.value = found.playlistId to found.stableKey
        }
    }
}

/**
 * Home TV's own page ([HomeTvView]) shown as one of the app's screens: "Discover (web)" in the side menu, and where
 * the app's own Discover ([DiscoverHomeScreen]) opens a film's, a series' or a programme's page. A live card on the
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
            override fun playChannel(id: String?, name: String?, number: Int) = HomeTv.play(graph, context, id, name)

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

            // Back at the page's top, or on the page the app's own Discover opened it at: the screen before this one.
            override fun leave() {
                if (!nav.back()) nav.replaceAll(Screen.Discover)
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
