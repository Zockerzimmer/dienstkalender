# Dienstkalender: Installieren und einrichten

## 1. App auf das Handy bringen
1. Am Handy unter [Releases](https://github.com/Zockerzimmer/dienstkalender/releases/latest) die Datei `Dienstkalender.apk` herunterladen.
2. Die Datei am Handy antippen und „Aus dieser Quelle installieren“ erlauben. Eine Warnung von Play Protect ist möglich, weil die App nicht aus dem Play Store kommt.

## 2. Daten aus Shifter übernehmen
1. In Shifter eine neue Sicherung erstellen.
2. In der App: **Mehr → Aus Shifter übernehmen → Datei wählen**.
3. Die Vorschau prüfen (vor allem „Rhythmus unklar“), dann **Übernehmen**.

Nicht übernommen werden: das Foto, die Symbole, die Klingeltöne und die automatischen Aktionen (WLAN/stumm).

## 3. Wecker einrichten (wichtig auf dem POCO)
1. **Mehr → Wecker einrichten**: jeden Punkt mit ❌ öffnen und erlauben.
2. In den App-Einstellungen: **Autostart** ein, Akku „Keine Einschränkungen“, unter „Weitere Berechtigungen“ Sperrbildschirm und Pop-ups erlauben.
3. **Testwecker in 1 Minute**, Handy sperren und warten. Danach dasselbe einmal nach einem Neustart des Handys mit einem echten Wecker prüfen.
4. **Die Wecker in Shifter eingeschaltet lassen**, bis die neuen ein paar Wochen zuverlässig geklingelt haben.

Die App plant die Wecker 60 Tage im Voraus und erneuert das bei jedem Öffnen. Also mindestens alle paar Wochen öffnen.

## 4. Konto anlegen (Server ist eingerichtet)
Der Server läuft unter `https://dienstkalender.jesuheim.workers.dev` (Datenbank in der EU) und ist in der App schon eingetragen.

In der App unter **Mehr → Konto & Teilen** E-Mail und Passwort eingeben und ein Konto anlegen. Dafür braucht es einmalig das Einladungswort, das du vom Betreiber bekommst.

**Das Passwort gut aufheben.** Es kann nicht zurückgesetzt werden, weil nur damit die Daten entschlüsselt werden können.

**App weitergeben:** Unter **Mehr → App weitergeben** verschickst du Download-Link und Einladungswort in einer Nachricht (das Wort nur, wenn du angemeldet bist).

Kolleginnen installieren dieselbe App und fügen den erhaltenen Code unter **Mehr → Pläne von anderen** ein. Sie brauchen dafür kein Konto.

## 5. Dienstplan fotografieren (Testversion)
1. Plan möglichst gerade, scharf und gut beleuchtet fotografieren.
2. Monat wählen, dann die vier Ecken **der eigenen Zeile** antippen (Zelle 1. bis Zelle letzter Tag).
3. **Jede** Zeile in der Vorschau mit dem Ausdruck vergleichen, erst dann **Übernehmen**.

Zum Lesen nutzt die App ein eigenes Verfahren und zusätzlich Googles Texterkennung (ML Kit) direkt am Handy. Die Fotos verlassen das Handy nicht. Der Dienst zum Versenden von Nutzungsdaten an Google ist nicht eingebunden; garantieren lässt sich für die Google-Bausteine aber nichts.

Mit der Kamera aufgenommene Fotos landen in der Galerie und zeigen auch die Namen der Kolleginnen.
