# Dienstkalender: Installieren und einrichten

## 0. Erste Schritte
Beim ersten Start führt ein kurzer Assistent durch Name, Dienste, Wecker, Konto und Widget. Jeden Schritt kann man überspringen. Wiederholen: **Mehr → Selten gebraucht → Einrichtung wiederholen**.

## 1. App auf das Handy bringen
1. Am Handy unter [Releases](https://github.com/Zockerzimmer/dienstkalender/releases/latest) die Datei `Dienstkalender.apk` herunterladen.
2. Die Datei am Handy antippen und „Aus dieser Quelle installieren“ erlauben. Eine Warnung von Play Protect ist möglich, weil die App nicht aus dem Play Store kommt.

**Ohne Shifter anfangen:** In der Einrichtung **Mit Standard-Diensten beginnen** antippen. Dann sind alle Schichtarten mit Kürzel, Zeiten und Farben da, ohne Wecker. Später geht es unter **Mehr → Schichtarten & Wecker** ganz unten; Vorhandenes bleibt unverändert. Bei Urlaub und Zeitausgleich trägst du die Stunden selbst ein, sie hängen vom Stundenausmaß ab.

## 2. Daten aus Shifter übernehmen
1. In Shifter eine neue Sicherung erstellen.
2. In der App: **Mehr → Selten gebraucht → Aus Shifter übernehmen → Datei wählen**.
3. Die Vorschau prüfen (vor allem „Rhythmus unklar“), dann **Übernehmen**.

Nicht übernommen werden: das Foto, die Symbole, die Klingeltöne und die automatischen Aktionen (WLAN/stumm).

## 3. Wecker einrichten (wichtig auf dem POCO)
1. **Mehr → Wecker einrichten**: jeden Punkt mit ❌ öffnen und erlauben.
2. In den App-Einstellungen: **Autostart** ein, Akku „Keine Einschränkungen“, unter „Weitere Berechtigungen“ Sperrbildschirm und Pop-ups erlauben.
3. **Testwecker in 1 Minute**, Handy sperren und warten. Danach dasselbe einmal nach einem Neustart des Handys mit einem echten Wecker prüfen.
4. **Die Wecker in Shifter eingeschaltet lassen**, bis die neuen ein paar Wochen zuverlässig geklingelt haben.

**Alle Wecker ausschalten** (z. B. im Urlaub): Mehr → Einstellungen → Wecker „aus“ oder „aus bis zu einem Datum“. Unter „Heute“ steht dann, dass sie aus sind. Leise Erinnerungen kommen weiterhin.

**Schichten sortieren:** Beim Auswählen sind sie alphabetisch. Welche nicht zur Wohngruppe gehören, stellst du unter Mehr → Schichtarten & Wecker ein; sie stehen dann in einem eigenen Block darunter.

Die App stellt die Wecker **90 Tage im Voraus**, soweit Schichten eingetragen sind, und erneuert das bei jedem Öffnen. Nach 6 Wochen ohne Öffnen kommt eine Erinnerung. Fehlt eine Erlaubnis, warnt die Startseite.

**Weckton und Schlummern:** Mehr → Einstellungen. Schlummern dauert 10 Minuten, wenn du nichts änderst. Soll ein bestimmter Wecker **nur vibrieren**: Mehr → Schichtarten & Wecker → Schicht → beim Wecker „nur Vibration“. Das geht auch bei Aufgaben im Nachtdienst und bei Erinnerungen. Unter „Wecker einrichten“ gibt es dafür einen eigenen Test.

**Einmal auslassen:** Auf „Heute“ beim nächsten Wecker **Diesmal auslassen**. Mit **Doch wecken** nimmst du das zurück.

**Vorschau am Vorabend:** Um 19 Uhr kommt eine leise Mitteilung, was morgen ansteht und wann der Wecker klingelt. Uhrzeit ändern oder ausschalten: Mehr → Einstellungen.

**Neue Version:** Die Startseite und **Mehr → Einstellungen** zeigen, wenn es eine gibt. **Aktualisieren** antippen und die Installation bestätigen. Beim ersten Mal fragt Android, ob die App Apps installieren darf.

## 4. Konto anlegen (Server ist eingerichtet)
Der Server läuft unter `https://dienstkalender.jesuheim.workers.dev` (Datenbank in der EU) und ist in der App schon eingetragen.

In der App unter **Mehr → Konto & Teilen** anmelden, entweder mit **Google** (kein Passwort nötig, sobald der Betreiber es eingerichtet hat) oder mit E-Mail und Passwort. Ein neues Konto braucht einmalig das Einladungswort, das du vom Betreiber bekommst.

**Unterschied:** Bei E-Mail und Passwort kann nur du die Daten lesen (Ende-zu-Ende verschlüsselt). Bei Google liegt der Schlüssel auf dem Server; dafür gibt es nichts zu vergessen und keinen Wiederherstellungscode.

**Wiederherstellungscode aufschreiben.** Gleich nach „Konto anlegen“ zeigt die App einmal einen Code. Auf Papier notieren und gut aufheben. Wer das Passwort vergisst, kommt nur damit wieder an die Daten: **Konto & Teilen → Passwort vergessen?** (vor dem Anmelden). Ohne Passwort und ohne Code sind die Online-Daten verloren. Bestehende Konten erstellen den Code unter **Mehr → Konto & Teilen**. Wird ein neuer Code erzeugt, gilt der alte nicht mehr.

**App weitergeben:** Unter **Mehr → Selten gebraucht → App weitergeben** verschickst du Download-Link und Einladungswort in einer Nachricht (das Wort nur, wenn du angemeldet bist).

**Plan teilen:** Unter **Konto & Teilen** bei einem Code **Link senden**. Wer den Link öffnet, sieht den Plan sofort im Browser, ohne App und ohne Konto. Mit installierter App öffnet sich der Plan in der App und der Code wird gemerkt. Mehrere Codes gehen in einen Link („Link mit mehreren Codes“).

Kolleginnen installieren dieselbe App und tippen den Link an (oder fügen Link oder Code unter **Mehr → Pläne von anderen** ein). Sie brauchen dafür kein Konto. Der erhaltene Plan steht dann gleich auf der Startseite mit „Heute“ und „Morgen“.

**Einzelne Termine für die Familie:** Beim Termin oder Geburtstag die Sichtbarkeit „Familie“ wählen und beim Code „Einträge mit Familie“ ankreuzen. ToDos und private Einträge sieht nie jemand anderes.

## 5. Dienstplan fotografieren (Testversion)
1. Plan möglichst gerade, scharf und gut beleuchtet fotografieren.
2. Einmal **deinen Namen** eintragen, so wie er im Plan steht (Nachname genügt, wenn er nur einmal vorkommt). Groß/Klein, Umlaute und Sonderzeichen sind egal. Ändern kannst du ihn auch unter **Mehr**.
3. Foto aufnehmen oder wählen. Die App liest den **Monat** vom Blatt (steht er nicht drauf, wählst du ihn) und sucht deine Zeile über den Namen.
4. Das Foto lässt sich mit zwei Fingern zoomen und verschieben, auch im **Vollbild**. Der Name ist orange, deine Zeile rot markiert. Die roten Punkte lassen sich ziehen. Findet die App nichts, tippe die vier Ecken **der eigenen Zeile** an.
5. Liegt das Foto falsch herum: **Links drehen** oder **Rechts drehen**.
6. Darunter steht **deine Zeile vergrößert** in Farbe, mit Tag und erkanntem Dienst. Unsichere Tage sind rot umrandet und stehen darunter noch einmal einzeln: **stimmt** antippen oder **Ändern**. In der Zeile geht es auch: Tippe auf einen Tag, um ihn zu ändern: unten erscheinen der Ausschnitt und alle Schichten. Mit ◀ ▶ geht es zum Nachbartag, mit **Nächster unsicherer Tag** zum nächsten roten.
7. Kennt die App ein Kürzel nicht, bietet sie an, es als neue Schichtart anzulegen oder nicht zu übernehmen. Ohne Auswahl bleibt der Tag im Kalender unverändert.
8. Mit dem Ausdruck vergleichen, dann **Übernehmen**. Mit **Rückgängig** über dem Kalender nimmst du alles zurück.

So liest die App die Farben: Gelb ist nur der Hintergrund für Wochenende und Feiertag. Hellgrün ohne Text ist WFrei, hellrotes PN ist Bereitschaftsdienst. Die Zeile direkt darunter zählt nur, wenn in einem Feld etwas steht.

Zum Lesen nutzt die App ein eigenes Verfahren und zusätzlich Googles Texterkennung (ML Kit) direkt am Handy. Die Fotos verlassen das Handy nicht. Der Dienst zum Versenden von Nutzungsdaten an Google ist nicht eingebunden; garantieren lässt sich für die Google-Bausteine aber nichts.

Mit der Kamera aufgenommene Fotos landen in der Galerie und zeigen auch die Namen der Kolleginnen.

## 6. Widget für den Startbildschirm
**Mehr → Widget auf dem Startbildschirm → Widget hinzufügen.** Fragt das Handy nicht nach: Startbildschirm lange drücken → Widgets → Dienstkalender. Das Widget zeigt die nächsten Tage mit Diensten, Terminen und Geburtstagen (nie ToDos). Wer einen Plan per Code bekommen hat, kann dort auch diesen wählen; er wird nur beim Öffnen der App aktualisiert („Stand“ zeigt, wann).

**Achtung:** Beim eigenen Plan stehen auch private Termine im Widget, sichtbar für alle, die den Startbildschirm sehen.

## 7. Plan per WhatsApp senden
**Mehr → Plan per WhatsApp:** Monat wählen, Empfänger anlegen (Personen mit Handynummer öffnen den Chat direkt, Gruppen wählst du in WhatsApp aus) und **Senden** tippen. WhatsApp öffnet sich mit dem Bild des Plans, du tippst nur noch auf Senden. **Automatisch** senden erlaubt WhatsApp nicht. Ändert sich dein Plan nach dem Senden, meldet die App das auf der Startseite und mit einer Benachrichtigung, und du schickst den neuen Stand mit einem Tipp. Die Empfängerliste bleibt auf diesem Handy.

## 8. Statistik nach Wochen
Unter **Auswertung** gibt es neben Monat, Jahr und Zeitraum jetzt auch **Woche** (mit Tabelle je Tag, Kalenderwochen im Monat).

## 9. Feiertage, freie Tage, Resturlaub und Suche
- **Feiertage:** Die 13 österreichischen Feiertage stehen von selbst im Kalender und zählen bei „Feiertage mit Dienst“.
- **Nächste freie Tage:** „Heute“ zeigt, wie viele Dienste es noch sind und wann du frei hast. Der Tag, an dem in der Früh ein Nachtdienst endet, zählt nicht als frei.
- **Resturlaub:** Unter **Auswertung** die Urlaubstage des Jahres einmal eintragen und wählen, welche Tage zählen.
- **Suche:** Im Kalender auf **Suchen** tippen. Sie findet Dienste (auch „Nachtdienst“), Termine, ToDos, Geburtstage, Feiertage und Notizen.

## 10. Notizen und Listen
Unter **ToDos → Notizen** ist Platz für alles ohne Datum, zum Beispiel eine Einkaufsliste. Jeder Eintrag kann eine **Liste zum Abhaken** haben; in den Notizen hakst du direkt ab. Notizen sieht nie jemand anderes.

## Urlaub
Urlaub ist überall mit 🌴, dem Wort „Urlaub“ und Streifen dargestellt, unabhängig von der Farbe der Schichtart. Das gilt für alle Schichtarten in der Gruppe „Urlaub“.
