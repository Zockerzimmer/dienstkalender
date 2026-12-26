# Dienstkalender

Schichtkalender für Android mit Weckern, ToDos, Auswertung und dem Teilen des Dienstplans per Code. Kostenlos und ohne Werbung.

**Herunterladen:** die Datei `Dienstkalender.apk` unter [Releases](../../releases/latest). Einrichtung: [ANLEITUNG.md](ANLEITUNG.md).

## Aufbau
- `web/`: die Oberfläche (reines JavaScript, keine Fremdbibliotheken)
- `android/`: Android-Hülle mit den Weckern; `build.ps1` baut die APK ohne Gradle (JDK 21 und Android-Build-Tools nötig) und lädt beim ersten Mal die in `mlkit.txt` gelisteten Bibliotheken für Googles Texterkennung (nur arm64; es gelten die ML-Kit-Bedingungen von Google)
- `server/`: Cloudflare Worker mit D1. Er speichert nur verschlüsselte Daten.
- `test/`: `node --test test/all.mjs`

Neu: Wochen-Statistik, Einrichtungs-Assistent, Foto-Betrachter mit Zoom und vergrößerter Zeile, Links mit Codes (Webansicht ohne Konto), Anmeldung mit Google (Server: `GOOGLE_CLIENT_ID` als Variable, `GOOGLE_KEY_SECRET` als Secret), Plan per WhatsApp, Dienstplan-Foto in Farbe mit Zusatzzeile, Drehen und Korrektur per Tipp, Wecker befristet ausschalten.
