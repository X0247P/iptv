package local.iptv.player

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.interfaces.IMedia
import org.videolan.libvlc.util.VLCVideoLayout
import java.io.File
import java.util.concurrent.Executors

/**
 * Spielt genau einen Stream über libVLC. Laden und Stoppen kann bei Netzwerkströmen dauern
 * und läuft deshalb auf einem eigenen Faden, Meldungen kommen auf dem Hauptfaden an.
 */
class Engine(private val context: Context, private val view: VLCVideoLayout, private val emit: (String, JSONObject) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private var vlc: LibVLC? = null
    private var player: MediaPlayer? = null

    private var wanted = 0          // zuletzt angeforderter Ladevorgang
    private var ticket = 0          // Ladevorgang, zu dem eintreffende Meldungen gehören
    private var lastSecond = -1L
    private var subtitleChosen = false
    var playing = false
        private set

    class Request(val url: String, val start: Double, val ticket: Int, val live: Boolean, val hardware: Boolean, val language: String, val userAgent: String)

    private fun ready(): MediaPlayer {
        player?.let { return it }
        val lib = LibVLC(context, arrayListOf("--network-caching=1500", "--no-stats", "--no-video-title-show"))
        vlc = lib
        return MediaPlayer(lib).also {
            it.setEventListener(::onEvent)
            player = it
        }
    }

    /**
     * VLC legt beim allerersten Bild ein Schriftverzeichnis für Untertitel an, das dauert auf einem
     * TV-Stick viele Sekunden. Ein winziger mitgelieferter Clip erledigt das unsichtbar hinter der
     * Oberfläche, bevor jemand den ersten Sender öffnet.
     */
    fun warmUp() {
        val fonts = File(context.getDir("vlc", Context.MODE_PRIVATE), ".cache/fontconfig")
        if (fonts.list()?.any { ".cache-" in it } == true) return
        val p = ready()
        p.attachViews(view, null, true, false)
        worker.execute {
            val media = Media(vlc ?: return@execute, context.assets.openFd("warm.mp4"))
            p.media = media
            media.release()
            p.play()
        }
    }

    fun load(request: Request) {
        val p = ready()
        wanted = request.ticket
        if (!p.vlcVout.areViewsAttached()) p.attachViews(view, null, true, false)
        worker.execute {
            p.stop()
            // Nach stop() sind alle Meldungen des alten Streams eingereiht. Erst dahinter gilt die neue Nummer.
            main.post {
                if (wanted != request.ticket) return@post
                ticket = request.ticket
                lastSecond = -1
                subtitleChosen = false
                worker.execute { open(p, request) }
            }
        }
    }

    private fun open(p: MediaPlayer, request: Request) {
        val lib = vlc ?: return
        val media = Media(lib, Uri.parse(request.url))
        media.setHWDecoderEnabled(request.hardware, false)
        media.addOption(":http-user-agent=${request.userAgent}")
        media.addOption(":http-reconnect")
        if (request.start > 0) media.addOption(":start-time=${request.start.toLong()}")
        LANGUAGES[request.language]?.let { media.addOption(":audio-language=$it") }
        p.media = media
        media.release()
        p.play()
    }

    private fun onEvent(event: MediaPlayer.Event) {
        when (event.type) {
            MediaPlayer.Event.Playing -> {
                playing = true
                send("paused", false)
                reportTracks()
            }
            MediaPlayer.Event.Paused -> {
                playing = false
                send("paused", true)
            }
            MediaPlayer.Event.TimeChanged -> {
                val second = event.timeChanged / 1000
                if (second != lastSecond) {
                    lastSecond = second
                    send("time", event.timeChanged / 1000.0)
                }
            }
            MediaPlayer.Event.LengthChanged -> send("duration", event.lengthChanged / 1000.0)
            MediaPlayer.Event.Buffering -> send("buffering", event.buffering < 100f)
            MediaPlayer.Event.Vout -> player?.currentVideoTrack?.let { send("height", it.height) }
            MediaPlayer.Event.ESAdded, MediaPlayer.Event.ESDeleted, MediaPlayer.Event.ESSelected -> {
                main.removeCallbacks(tracksLater)
                main.postDelayed(tracksLater, 250)
            }
            MediaPlayer.Event.EndReached -> { playing = false; send("ended", true) }
            MediaPlayer.Event.EncounteredError -> { playing = false; send("error", true) }
        }
    }

    private val tracksLater = Runnable { reportTracks() }

    private fun reportTracks() {
        val p = player ?: return
        // Untertitel bleiben aus, bis jemand sie einschaltet.
        if (!subtitleChosen && p.spuTrack != -1) p.spuTrack = -1
        val details = HashMap<Int, IMedia.Track>()
        p.media?.let { media ->
            for (i in 0 until media.trackCount) media.getTrack(i)?.let { details[it.id] = it }
            media.release()
        }
        val list = JSONArray()
        fun add(type: String, tracks: Array<MediaPlayer.TrackDescription>?, selected: Int) = tracks?.filter { it.id != -1 }?.forEach { t ->
            val info = details[t.id]
            list.put(
                JSONObject().put("id", t.id).put("type", type).put("selected", t.id == selected)
                    .put("lang", info?.language.orEmpty()).put("title", info?.description ?: if (info == null) t.name else "")
                    .put("codec", info?.codec.orEmpty()).put("channels", (info as? IMedia.AudioTrack)?.channels ?: 0)
            )
        }
        add("audio", p.audioTracks, p.audioTrack)
        add("sub", p.spuTracks, p.spuTrack)
        send("tracks", list)
        p.currentVideoTrack?.let { send("height", it.height) }
    }

    private fun send(event: String, value: Any) {
        if (ticket != 0) emit(event, JSONObject().put("ticket", ticket).put("value", value))
    }

    private fun onPlayer(action: (MediaPlayer) -> Unit) {
        val p = player ?: return
        worker.execute { action(p) }
    }

    fun pause(paused: Boolean) = onPlayer { if (paused) it.pause() else it.play() }
    fun seek(seconds: Double) = onPlayer { it.time = (seconds * 1000).toLong() }
    fun audio(id: Int) = onPlayer { it.audioTrack = id; main.post(tracksLater) }

    fun subtitle(id: Int) {
        subtitleChosen = true
        onPlayer { it.spuTrack = id; main.post(tracksLater) }
    }

    fun stop() {
        wanted = 0
        ticket = 0
        playing = false
        val p = player ?: return
        worker.execute {
            p.stop()
            main.post { if (wanted == 0 && p.vlcVout.areViewsAttached()) p.detachViews() }
        }
    }

    fun release() {
        val p = player ?: return
        player = null
        wanted = 0
        p.setEventListener(null)
        worker.execute {
            p.stop()
            main.post { p.detachViews(); p.release(); vlc?.release(); vlc = null }
        }
        worker.shutdown()
    }

    private companion object {
        val LANGUAGES = mapOf(
            "de" to "deu,ger,de", "en" to "eng,en", "tr" to "tur,tr", "fr" to "fra,fre,fr", "it" to "ita,it",
            "es" to "spa,es", "pl" to "pol,pl", "ar" to "ara,ar",
        )
    }
}
