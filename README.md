# IPTV

Ein IPTV-Player für Windows, Android-Handys, Google TV und Fire TV. Du meldest dich mit Server-URL, Benutzername und Passwort deines Anbieters an (Xtream-Format) und bekommst Live-TV mit Programm, Filme und Serien. Wie lange dein Zugang noch läuft, steht auf der Startseite.

Die App bringt **keine Sender und keine Zugänge** mit. Sie zeigt nur, was dein eigener Anbieter liefert.

*English: an open-source IPTV player (Xtream Codes API) for Windows, Android, Google TV and Fire TV. German interface, no ads, no tracking, talks only to your own provider.*

![Startseite am Fernseher](docs/tv-start.png)

| Live-TV | Filme | Handy |
| --- | --- | --- |
| ![Live-TV](docs/tv-live.png) | ![Filme](docs/tv-filme.png) | <img src="docs/handy-live.png" width="220" alt="Live-TV am Handy"> |

Die Bilder zeigen den mitgelieferten Testserver mit erfundenen Sendern und Filmen.

## Installieren

Die fertigen Dateien liegen unter [Releases](../../releases).

### Windows 10 und 11

`IPTV-Setup-….exe` starten. Adminrechte sind nicht nötig. Der Installer ist nicht signiert, deshalb zeigt Windows beim ersten Mal „Der Computer wurde durch Windows geschützt“. Weiter geht es über „Weitere Informationen“ und „Trotzdem ausführen“.

### Google TV und Android TV

1. Einstellungen, System, Info: siebenmal auf „Android TV OS-Build“ drücken, bis die Entwickleroptionen frei sind.
2. Die App „Downloader“ aus dem Play Store installieren und ihr unter Einstellungen, Apps, Sicherheit und Einschränkungen, „Unbekannte Quellen“ das Installieren erlauben.
3. In Downloader die Adresse der `IPTV-….apk` eingeben, laden, installieren.

### Fire TV

1. Einstellungen, Mein Fire TV, Info: siebenmal auf den Gerätenamen drücken, bis die Entwickleroptionen frei sind.
2. „Downloader“ aus dem Amazon Appstore installieren und ihm in den Entwickleroptionen unter „Unbekannte Apps installieren“ die Erlaubnis geben.
3. In Downloader die Adresse der `IPTV-….apk` eingeben, laden, installieren.

Das geht nur auf Sticks mit **Fire OS**. Neuere Modelle mit **Vega OS** können keine Android-Apps ausführen. Welches System läuft, steht unter Einstellungen, Mein Fire TV, Info.

### Android-Handy und Tablet

Die APK laden, öffnen und das Installieren aus dieser Quelle erlauben. Nötig ist Android 7 oder neuer.

## Bedienung

| Fernbedienung | Wirkung |
| --- | --- |
| Steuerkreuz, OK | Auswählen. Bei Sendern startet OK die Vorschau, noch einmal OK macht das Bild groß |
| Hoch, runter bei großem Bild | Sender wechseln |
| Links, rechts bei Filmen | 10 Sekunden zurück, vor |
| OK bei großem Bild | Knöpfe für Pause, Tonspur und Untertitel |
| Zurück | Eine Ebene zurück |

| Tastatur unter Windows | Wirkung |
| --- | --- |
| Pfeil hoch, runter | Sender wechseln, bei Filmen Lautstärke |
| Pfeil links, rechts | 10 Sekunden zurück, vor |
| Leertaste, M | Pause, Ton aus |
| F oder Doppelklick | Vollbild |
| Strg+K | Suche |

## Was die App mit deinen Daten macht

- Keine Werbung, keine Statistik, kein eigener Server. Unter Android verlangt die App als einzige Berechtigung den Internetzugriff.
- Verbindungen gehen nur an deinen Anbieter und zu Bildern, die er verlinkt. Alles andere wird blockiert. Wohin die App Kontakt hatte, steht in den Einstellungen. Den Videostream kann der Anbieter auf weitere eigene Server umleiten.
- Der Zugang liegt verschlüsselt auf dem Gerät: unter Windows mit DPAPI, unter Android mit einem Schlüssel aus dem Android-Keystore.
- Viele Anbieter bieten nur `http` an. Dann gehen Benutzername und Passwort unverschlüsselt durchs Netz, das kann keine App ändern. Die Einstellungen zeigen, was bei dir gilt.

## Selbst bauen

Windows, mit Node.js ab 22.12:

```
npm install
npx install-electron
npm run setup       lädt mpv vom mpv-Projekt und prüft die SHA-256
npm test
npm start           ohne Paket starten
npm run installer   Installer nach dist\installer bauen
```

Android, mit JDK 17 und Android SDK 36:

```
cd android
gradlew :app:assembleDebug
```

Für eine eigene Release-APK legst du einen Schlüssel an und trägst ihn in `android/keystore.properties` ein (`file`, `alias`, `password`), danach `gradlew :app:assembleRelease`.

Ausprobieren ohne Zugang: `node test/mock-server.js`, dann mit `http://127.0.0.1:8099`, `demo`, `geheim` anmelden, im Android-Emulator mit `http://10.0.2.2:8099`. Zum Abspielen als zweites Argument einen Ordner mit `live.ts` und `movie.mkv` angeben (`node test/mock-server.js 8099 C:\ordner`).

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `src/ui/` | Oberfläche, auf allen Geräten dieselbe |
| `src/shared/xtream.mjs` | Anmeldung, Listen, Programm, Stream-Adressen |
| `src/main/` | Windows: Fenster, mpv, Netzwerksperre, Speicher |
| `src/web/` | Android: Ablauf, Fernbedienung, Handy-Layout |
| `android/` | Android: Fenster, libVLC, Netzwerksperre, Verschlüsselung |

## Lizenz

[GPL-3.0-or-later](LICENSE). Fremde Bestandteile stehen in [THIRD-PARTY.md](THIRD-PARTY.md).
