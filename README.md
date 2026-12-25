# AndoTUBE

Eine eigene Oberfläche für YouTube: Trends, Suche, Shorts, Kanäle, Playlists, Kommentare, Abos, Verlauf und Miniplayer.
Sie läuft als Cloudflare Worker und wird über GitHub Actions veröffentlicht.

## Werbung

Die Seite selbst zeigt keine Werbung. Die Videos laufen im offiziellen YouTube-Player, und **darin kann YouTube Werbung zeigen**.
AndoTUBE greift keine Videodateien am Player vorbei ab, denn das verbieten die YouTube-Nutzungsbedingungen.
Der offizielle Weg zu werbefreien Videos ist YouTube Premium. Der Player kann das Konto nur erkennen, wenn du im selben
Browser bei YouTube angemeldet bist und der Browser Drittanbieter-Cookies für YouTube zulässt.

## Einrichten

### 1. YouTube-API-Schlüssel holen (kostenlos)

1. [Google Cloud Console](https://console.cloud.google.com/) öffnen und ein Projekt anlegen.
2. Unter „APIs & Dienste → Bibliothek“ die **YouTube Data API v3** aktivieren.
3. Unter „APIs & Dienste → Anmeldedaten“ einen **API-Schlüssel** erstellen.
4. Den Schlüssel bei „API-Einschränkungen“ auf die YouTube Data API v3 beschränken. Keine Website-Einschränkung setzen, weil der Server die Anfragen stellt.

### 2. Zugangsdaten in GitHub hinterlegen

Im Repository unter **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Inhalt |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Cloudflare-Token, Vorlage „Edit Cloudflare Workers“ |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare-Account-ID |
| `YOUTUBE_API_KEY` | Schlüssel aus Schritt 1 |

Diese Werte gehören nie in eine Datei im Repository.

### 3. Veröffentlichen

Jeder Push auf `main` startet den Workflow **Deploy**. Von Hand geht es unter Actions → Deploy → Run workflow.
Die Adresse steht am Ende des Protokolls, zum Beispiel `https://andotube.<dein-name>.workers.dev`.
Hast du in Cloudflare noch nie einen Worker genutzt, öffne dort einmal „Workers & Pages“, damit deine `workers.dev`-Adresse angelegt wird.

## Grenzen

- **Tageskontingent:** Google gibt kostenlos nur eine begrenzte Zahl von API-Anfragen pro Tag frei. Suchen und der Shorts-Feed sind mit Abstand am teuersten, das reicht für ungefähr 100 neue Suchen am Tag. Der Worker speichert Antworten zwischen. Zuverlässig greift dieser Cache erst mit einer eigenen Domain, auf `workers.dev` hilft vor allem der Browser-Cache.
- **Kein Google-Login:** Abos, Verlauf, „Mag ich“ und „Später ansehen“ liegen nur im Browser. Kommentieren geht nicht. YouTube-Abos lassen sich per Google Takeout importieren.
- **Vorschläge:** Google bietet keine Schnittstelle für persönliche Empfehlungen oder ähnliche Videos mehr an. „Als Nächstes“ mischt deshalb Videos des Kanals mit beliebten Videos derselben Kategorie.
- **Shorts:** Die API kennzeichnet Shorts nicht. AndoTUBE erkennt sie an Länge, Hochformat und Hashtag.
- Manche Kanäle erlauben das Abspielen nur auf YouTube. Dann erscheint ein Link dorthin.

## Entwickeln

```bash
npm install
```

```bash
echo 'YOUTUBE_API_KEY=dein-schluessel' > .dev.vars
```

```bash
npm run dev
```

`npm test` prüft das Backend. Aufbau: `src/` ist der Worker mit der API, `public/` die Oberfläche ohne Build-Schritt.
