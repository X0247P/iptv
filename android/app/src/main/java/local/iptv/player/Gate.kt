package local.iptv.player

import android.content.Context
import android.net.Uri
import android.net.http.HttpResponseCache
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Jede Anfrage der Oberfläche läuft hier durch. Die Webansicht selbst baut keine Verbindung nach
 * außen auf. Erreichbar sind nur der eigene IPTV-Server und die Bilder, die er verlinkt.
 */
class Gate(context: Context) {
    @Volatile var userAgent = "IPTV"
    private val assets = context.assets
    private val pool = Executors.newCachedThreadPool()
    @Volatile private var allowed: String? = null
    private val hosts = ConcurrentHashMap<String, Contact>()
    private val open = ConcurrentHashMap<Int, HttpURLConnection>()

    private class Contact(val purposes: MutableMap<String, Int> = ConcurrentHashMap(), @Volatile var last: Long = 0)
    private class Refused(val reason: String) : IOException(reason)

    private val pictures = File(context.cacheDir, "bilder")

    init { keepPictures() }

    /** Nur Bilder werden zwischengespeichert. Adressen mit Zugangsdaten landen nie auf dem Speicher. */
    private fun keepPictures() {
        if (HttpResponseCache.getInstalled() == null) runCatching { HttpResponseCache.install(pictures, 80L * 1024 * 1024) }
    }

    /** Es gilt immer nur ein Server, der zuletzt gesetzte. */
    fun allow(host: String) { allowed = host }

    fun reset() {
        allowed = null
        hosts.clear()
        runCatching { HttpResponseCache.getInstalled()?.delete() }
        keepPictures()
    }

    /* ---------- Verbindungsliste für die Einstellungen ---------- */

    fun record(host: String, purpose: String) {
        val contact = hosts.getOrPut(host) { Contact() }
        synchronized(contact) { contact.purposes[purpose] = (contact.purposes[purpose] ?: 0) + 1 }
        contact.last = System.currentTimeMillis()
    }

    fun contacts(): String = JSONArray().apply {
        hosts.entries.sortedByDescending { it.value.last }.forEach { (host, c) ->
            put(JSONObject().put("host", host).put("purposes", JSONObject(c.purposes.toMap())).put("last", c.last))
        }
    }.toString()

    /* ---------- Anfragen an den IPTV-Server ---------- */

    /**
     * Fragt den Server und meldet Status oder Problem. Den Inhalt holt die Oberfläche danach unter
     * /api?id=… ab. So wartet die Webansicht nie auf den Server: Sie arbeitet ihre Anfragen nacheinander
     * ab, und eine langsame Antwort hielte sonst alle anderen auf.
     */
    fun request(id: Int, address: String, probe: Boolean, answer: (JSONObject) -> Unit) = pool.execute {
        val result = JSONObject().put("id", id)
        try {
            val connection = connect(URL(address), if (probe) "Wiedergabe" else "Zugang und Listen", follow = !probe, wait = if (probe) 15_000 else 180_000)
            result.put("status", connection.responseCode)
            if (probe) connection.disconnect() else open[id] = connection
        } catch (e: Refused) {
            result.put("problem", e.reason)
        } catch (_: SocketTimeoutException) {
            result.put("problem", "timeout")
        } catch (_: IOException) {
            result.put("problem", "network")
        } catch (_: RuntimeException) {
            result.put("problem", "network") // unbrauchbare Adresse
        }
        answer(result)
    }

    fun cancel(id: Int) {
        open.remove(id)?.let { pool.execute(it::disconnect) }
    }

    private fun connect(start: URL, purpose: String, follow: Boolean = true, wait: Int, image: Boolean = false): HttpURLConnection {
        var url = start
        repeat(6) { hop ->
            if (url.protocol != "http" && url.protocol != "https") throw Refused("blocked")
            val host = hostOf(url)
            if (!image && host != allowed) throw Refused(if (hop == 0) "blocked" else "redirect ${url.protocol}://$host")
            record(host, purpose)
            val connection = (url.openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                useCaches = image
                connectTimeout = if (image) 8_000 else 15_000
                readTimeout = wait
                setRequestProperty("User-Agent", userAgent)
            }
            val target = if (follow && connection.responseCode in 300..399) connection.getHeaderField("Location") else null
            if (target == null) return connection
            connection.disconnect()
            url = URL(url, target)
        }
        throw Refused("network")
    }

    /* ---------- Antworten für die Webansicht ---------- */

    fun answer(request: WebResourceRequest): WebResourceResponse {
        val uri = request.url
        if (uri.host != HOST) {
            record(uri.host ?: "unbekannt", "Blockiert")
            return missing()
        }
        return when (uri.path) {
            "/api" -> body(uri.getQueryParameter("id")?.toIntOrNull() ?: -1)
            "/bild" -> uri.getQueryParameter("u")?.let(::picture) ?: missing()
            else -> file(uri.path.orEmpty().trimStart('/'))
        }
    }

    private fun body(id: Int): WebResourceResponse {
        val connection = open.remove(id) ?: return missing()
        return try {
            val status = connection.responseCode
            val action = Uri.parse(connection.url.toString()).getQueryParameter("action")
            val stream = when {
                status >= 400 -> connection.errorStream ?: empty()
                action in LISTS -> Slim.of(connection.inputStream)
                else -> connection.inputStream
            }
            WebResourceResponse("application/json", "utf-8", 200, "OK", FRESH, stream)
        } catch (_: IOException) {
            missing()
        }
    }

    private fun picture(address: String): WebResourceResponse {
        val type = if (address.substringBefore('?').endsWith(".svg", true)) "image/svg+xml" else "image/*"
        return WebResourceResponse(type, null, 200, "OK", mapOf("Cache-Control" to "max-age=86400"), Picture(address))
    }

    /** Verbindet erst beim Lesen, damit wartende Bilder die Oberfläche nicht aufhalten. */
    private inner class Picture(private val address: String) : InputStream() {
        private val source by lazy {
            val connection = connect(URL(address), "Bilder", wait = 15_000, image = true)
            if (connection.responseCode != 200) throw IOException("Status ${connection.responseCode}")
            connection.inputStream
        }
        private var used = false

        override fun read(): Int = ByteArray(1).let { if (read(it, 0, 1) < 1) -1 else it[0].toInt() and 0xff }
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int = try {
            used = true
            source.read(buffer, offset, length)
        } catch (e: RuntimeException) {
            throw IOException(e)
        }
        override fun close() { if (used) runCatching { source.close() } }
    }

    private fun file(name: String): WebResourceResponse = try {
        val type = when (name.substringAfterLast('.')) {
            "html" -> "text/html"
            "js", "mjs" -> "text/javascript"
            "css" -> "text/css"
            "woff2" -> "font/woff2"
            else -> "application/octet-stream"
        }
        WebResourceResponse(type, "utf-8", 200, "OK", FRESH, assets.open(name))
    } catch (_: IOException) {
        missing()
    }

    private fun missing() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", FRESH, empty())

    private fun empty(): InputStream = ByteArray(0).inputStream()

    companion object {
        /** Von Google für genau diesen Zweck reserviert, zeigt auf keinen echten Server. */
        const val HOST = "appassets.androidplatform.net"

        private val LISTS = setOf("get_live_streams", "get_vod_streams", "get_series")
        private val FRESH = mapOf("Cache-Control" to "no-store")

        fun hostOf(url: URL): String = if (url.port == -1 || url.port == url.defaultPort) url.host else "${url.host}:${url.port}"
    }
}
