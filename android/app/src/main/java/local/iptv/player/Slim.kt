package local.iptv.player

import android.util.JsonReader
import android.util.JsonToken
import android.util.JsonWriter
import java.io.InputStream
import java.io.PipedInputStream
import java.io.PipedOutputStream
import kotlin.concurrent.thread

/**
 * Kürzt Senderlisten beim Durchreichen auf die Felder, die die Oberfläche braucht. Anbieter
 * schicken zu jeder Serie Handlung, Besetzung und mehr mit, das sprengt den Speicher eines TV-Sticks.
 */
object Slim {
    private val KEEP = setOf(
        "num", "name", "title", "stream_id", "series_id", "stream_icon", "cover", "category_id", "category_ids",
        "epg_channel_id", "container_extension", "rating", "added", "last_modified",
    )

    fun of(source: InputStream): InputStream {
        val out = PipedOutputStream()
        val result = PipedInputStream(out, 256 * 1024)
        thread(name = "liste") {
            // Bricht die Verbindung mitten in der Liste ab, endet das JSON unvollständig und die
            // Oberfläche meldet den Fehler. Eine halbe Liste soll nicht als ganze durchgehen.
            runCatching {
                out.use {
                    source.use {
                        val reader = JsonReader(source.bufferedReader()).apply { isLenient = true }
                        val writer = JsonWriter(out.bufferedWriter())
                        copyList(reader, writer)
                        writer.flush()
                    }
                }
            }
        }
        return result
    }

    private fun copyList(reader: JsonReader, writer: JsonWriter) {
        writer.beginArray()
        when (reader.peek()) {
            JsonToken.BEGIN_ARRAY -> {
                reader.beginArray()
                while (reader.hasNext()) copyEntry(reader, writer)
                reader.endArray()
            }
            // Manche Server liefern statt einer Liste ein Objekt mit laufenden Nummern.
            JsonToken.BEGIN_OBJECT -> {
                reader.beginObject()
                while (reader.hasNext()) {
                    reader.nextName()
                    copyEntry(reader, writer)
                }
                reader.endObject()
            }
            else -> reader.skipValue()
        }
        writer.endArray()
    }

    private fun copyEntry(reader: JsonReader, writer: JsonWriter) {
        if (reader.peek() != JsonToken.BEGIN_OBJECT) return reader.skipValue()
        reader.beginObject()
        writer.beginObject()
        while (reader.hasNext()) {
            val name = reader.nextName()
            when {
                name !in KEEP || reader.peek() == JsonToken.NULL -> reader.skipValue()
                reader.peek() == JsonToken.BEGIN_ARRAY -> {
                    writer.name(name).beginArray()
                    reader.beginArray()
                    while (reader.hasNext()) scalar(reader)?.let(writer::value)
                    reader.endArray()
                    writer.endArray()
                }
                else -> scalar(reader)?.let { writer.name(name).value(it) }
            }
        }
        reader.endObject()
        writer.endObject()
    }

    private fun scalar(reader: JsonReader): String? = when (reader.peek()) {
        JsonToken.STRING, JsonToken.NUMBER -> reader.nextString()
        JsonToken.BOOLEAN -> reader.nextBoolean().toString()
        else -> { reader.skipValue(); null }
    }
}
