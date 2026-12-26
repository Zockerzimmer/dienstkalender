# Dienstkalender: Installieren und einrichten

## 0. Erste Schritte
Beim ersten Start führt ein kurzer Assistent durch Anmelden, Name, Dienste, Wecker und Widgets. **Wer schon ein Konto hat, tippt gleich im ersten Schritt auf Anmelden:** Dann ist alles wieder da und Name und Dienste entfallen (siehe „Neues oder zweites Handy“). Jeden Schritt kann man überspringen. Wiederholen: **Mehr → Selten gebraucht → Einrichtung wiederholen**.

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
1. **Mehr → Wecker einrichten**: jeden Punkt mit rotem Kreuz öffnen und erlauben.
2. In den App-Einstellungen: **Autostart** ein, Akku „Keine Einschränkungen“, unter „Weitere Berechtigungen“ Sperrbildschirm und Pop-ups erlauben.
3. **Testwecker in 1 Minute**, Handy sperren und warten. Danach dasselbe einmal nach einem Neustart des Handys mit einem echten Wecker prüfen.
4. **Die Wecker in Shifter eingeschaltet lassen**, bis die neuen ein paar Wochen zuverlässig geklingelt haben.

**Alle Wecker ausschalten** (z. B. im Urlaub): Mehr → Einstellungen → Wecker „aus“ oder „aus bis zu einem Datum“. Unter „Heute“ steht dann, dass sie aus sind. Leise Erinnerungen kommen weiterhin.

**Schichten sortieren:** Beim Auswählen sind sie alphabetisch. Welche nicht zur Wohngruppe gehören, stellst du unter Mehr → Schichtarten & Wecker ein; sie stehen dann in einem eigenen Block darunter.

Die App stellt die Wecker **90 Tage im Voraus**, soweit Schichten eingetragen sind, und erneuert das bei jedem Öffnen. Nach 6 Wochen ohne Öffnen kommt eine Erinnerung. Fehlt eine Erlaubnis, warnt die Startseite.

**Wenn es klingelt:** Der ganze Bildschirm zeigt Uhrzeit, Dienst in seiner Farbe, Dienstbeginn und Notiz, dazu die Knöpfe **Aus** und **Schlummern**.

**Weckton und Schlummern:** Mehr → Einstellungen. Schlummern dauert 10 Minuten, wenn du nichts änderst. Soll ein bestimmter Wecker **nur vibrieren**: Mehr → Schichtarten & Wecker → Schicht → beim Wecker „nur Vibration“. Das geht auch bei Aufgaben im Nachtdienst und bei Erinnerungen. Unter „Wecker einrichten“ gibt es dafür einen eigenen Test.

**Langsam lauter:** Der Weckton beginnt leise und ist nach 45 Sekunden voll da. Nach einer Minute kommt die Vibration dazu. Wer es lieber gleich laut hat: Mehr → Einstellungen → „Wecker werden langsam lauter“ ausschalten.

**Eigene Wecker ohne Dienst:** **+ Neu → Wecker** oder **Mehr → Eigene Wecker**. Es gibt drei Arten: an bestimmten Wochentagen, nur an freien Tagen oder einmal. „Nur an freien Tagen“ klingelt, sobald für den Monat ein Plan eingetragen ist, und bleibt nach einem Nachtdienst still. Diese Wecker sind 45 Tage im Voraus gestellt.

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

**Geänderte Tage im Link:** Wer den Link nochmal öffnet, sieht einen roten Punkt an jedem Tag, der sich seit dem letzten Öffnen geändert hat. Beim Antippen steht dort, was vorher eingetragen war. Neu eingetragene Monate werden oben genannt.

**Link wie eine App:** Unten auf der Seite steht, wie man den Plan auf den Startbildschirm legt (Android und iPhone). Ohne Internet zeigt er den letzten Stand. Dafür merkt sich der Browser den Plan auf diesem Gerät; auf fremden Geräten den Link deshalb besser nicht öffnen. Sperrst du einen Code, verschwindet der gemerkte Plan beim nächsten Öffnen mit Internet.

Kolleginnen installieren dieselbe App und tippen den Link an (oder fügen Link oder Code unter **Mehr → Pläne von anderen** ein). Sie brauchen dafür kein Konto. Der erhaltene Plan steht dann gleich auf der Startseite mit „Heute“ und „Morgen“.

**Nachricht bei Planänderung:** Wer einen Plan erhalten hat, wird in der App einmal gefragt, ob das Handy Änderungen melden soll. Bei Ja kommt eine leise Mitteilung mit den geänderten Tagen, meist innerhalb einiger Stunden. Ohne Antwort bleibt es aus. Ändern: den Plan öffnen, ganz unten **Bei Änderungen benachrichtigen**. Das gilt nur für dieses Handy.

**Einzelne Termine für die Familie:** Beim Termin oder Geburtstag die Sichtbarkeit „Familie“ wählen und beim Code „Einträge mit Familie“ ankreuzen. Soll auch der Text im Feld **Notiz** sichtbar sein, beim Code zusätzlich „Notizen zu diesen Einträgen“ ankreuzen; ohne das Häkchen bleibt er bei dir. ToDos und private Einträge sieht nie jemand anderes.

**Im Kalender teilen:** Oben im Kalender auf **Teilen** tippen. Dort gibt es den Link, das Bild für WhatsApp und den Ausdruck an einer Stelle.

### Neues oder zweites Handy
App installieren, im ersten Schritt der Einrichtung **Anmelden** und dasselbe Konto wählen. Schichten, Notizen, ToDos, Weckzeiten und Einstellungen kommen von selbst. Danach fragt die App, ob die Wecker auch auf diesem Handy klingeln sollen (später: **Mehr → Einstellungen**). Weckton, die Android-Erlaubnisse für Wecker und die WhatsApp-Empfänger gelten nur für das einzelne Handy und müssen dort einmal eingestellt werden.

Auf beiden Handys sollte dieselbe Version der App sein.

## 5. Dienstplan fotografieren (Testversion)
1. Plan möglichst gerade, scharf und gut beleuchtet fotografieren.
2. Einmal **deinen Namen** eintragen, so wie er im Plan steht (Nachname genügt, wenn er nur einmal vorkommt). Groß/Klein, Umlaute und Sonderzeichen sind egal. Ändern kannst du ihn auch unter **Mehr**.
3. Foto aufnehmen oder wählen. Die App liest den **Monat** vom Blatt (steht er nicht drauf, wählst du ihn) und sucht deine Zeile über den Namen.
4. Das Foto lässt sich mit zwei Fingern zoomen und verschieben, auch im **Vollbild**. Der Name ist orange, deine Zeile rot markiert. Die roten Punkte lassen sich ziehen. Findet die App nichts, tippe die vier Ecken **der eigenen Zeile** an.
5. Liegt das Foto falsch herum: **Links drehen** oder **Rechts drehen**.
6. Darunter steht **deine Zeile vergrößert** in Farbe, mit Tag und erkanntem Dienst. Unsichere Tage sind rot umrandet und stehen darunter noch einmal einzeln: **stimmt** antippen oder **Ändern**. In der Zeile geht es auch: Tippe auf einen Tag, um ihn zu ändern: unten erscheinen der Ausschnitt und alle Schichten. Mit ◀ ▶ geht es zum Nachbartag, mit **Nächster unsicherer Tag** zum nächsten roten.
7. Kennt die App ein Kürzel nicht, bietet sie an, es als neue Schichtart anzulegen oder nicht zu übernehmen. Ohne Auswahl bleibt der Tag im Kalender unverändert.
8. Stand für den Monat schon etwas im Kalender, zeigt die App über **Übernehmen** alle Tage, die sich ändern, mit **bisher** und **neu** nebeneinander. Tippe auf einen Tag, um ihn zu ändern.
9. Mit dem Ausdruck vergleichen, dann **Übernehmen**. Mit **Rückgängig** über dem Kalender nimmst du alles zurück.

So liest die App die Farben: Gelb ist nur der Hintergrund für Wochenende und Feiertag. Hellgrün ohne Text ist WFrei, hellrotes PN ist Bereitschaftsdienst. Die Zeile direkt darunter zählt nur, wenn in einem Feld etwas steht.

Zum Lesen nutzt die App ein eigenes Verfahren und zusätzlich Googles Texterkennung (ML Kit) direkt am Handy. Die Fotos verlassen das Handy nicht. Der Dienst zum Versenden von Nutzungsdaten an Google ist nicht eingebunden; garantieren lässt sich für die Google-Bausteine aber nichts.

Mit der Kamera aufgenommene Fotos landen in der Galerie und zeigen auch die Namen der Kolleginnen.

## 6. Widgets und Kurzbefehle
**Mehr → Widgets**, dann beim gewünschten **Hinzufügen**. Fragt das Handy nicht nach: Startbildschirm lange drücken → Widgets → Dienstkalender.
- **Nächste Tage:** Dienste, Termine und Geburtstage als Liste (nie ToDos).
- **Ganzer Monat:** der laufende Monat in den Farben der Dienste.

**Kurzbefehle:** Das App-Symbol lange drücken. Dann geht es direkt zu **Plan fotografieren**, **Neues ToDo** oder **Suchen**.

 Wer einen Plan per Code bekommen hat, kann dort auch diesen wählen; er wird nur beim Öffnen der App aktualisiert („Stand“ zeigt, wann).

**Achtung:** Beim eigenen Plan stehen auch private Termine im Widget, sichtbar für alle, die den Startbildschirm sehen.

## 7. Plan per WhatsApp senden
**Mehr → Plan per WhatsApp:** Monat wählen, Empfänger anlegen (Personen mit Handynummer öffnen den Chat direkt, Gruppen wählst du in WhatsApp aus) und **Senden** tippen. WhatsApp öffnet sich mit dem Bild des Plans, du tippst nur noch auf Senden. **Automatisch** senden erlaubt WhatsApp nicht. Ändert sich dein Plan nach dem Senden, meldet die App das auf der Startseite und mit einer Benachrichtigung, und du schickst den neuen Stand mit einem Tipp. Die Empfängerliste bleibt auf diesem Handy.

## 8. Drucken oder als PDF
Im Kalender **Teilen → Drucken oder als PDF**. Der Monat kommt auf ein A4-Blatt quer. Für eine PDF im Druckfenster oben **Als PDF speichern** wählen.

## 9. Tag ansehen, Dienst verschieben oder tauschen
**Tag antippen:** Ein Fenster zeigt Dienst, genaue Zeiten, Aufgaben, Wecker, Termine, Notizen und Erinnerungen. Mit ‹ › geht es zum nächsten Tag, mit **Bearbeiten** änderst du etwas. Ist an dem Tag noch nichts eingetragen, tippst du den **Dienst gleich im Fenster** an: Dort stehen deine häufigsten, die übrigen unter **Alle …**. Danach geht es gleich beim nächsten Tag weiter; **Frei, weiter** überspringt einen Tag. So ist eine Woche mit einem Tipp pro Tag eingetragen. Ist schon ein Dienst da, tauschst du ihn mit **Anderer Dienst** aus. Vertippt? In der Meldung auf **Rückgängig** tippen.

**Schnell etwas Neues:** Auf „Heute“ oben **+ Neu**, dann Dienst, Termin oder ToDo.

**Termin in einem Satz:** Im Titel „Zahnarzt 14.1. 10:30“ oder „morgen 8 Uhr Blutabnahme“ schreiben oder diktieren. Die App trägt Tag und Uhrzeit ein und zeigt sie vor dem Speichern. Für die Erinnerung genügt ein Tipp auf **1 Stunde vorher** oder **am Vortag** (18 Uhr). Notiz, Wiederholung, Sichtbarkeit und Wecker stehen unter **Mehr Optionen**. Wer deinen Plan per Link sieht, kann die Tage genauso antippen, sieht aber nur, was du freigegeben hast.

### Dienst verschieben oder tauschen
Im Kalender den Tag antippen, dann **Bearbeiten** und beim Dienst **Verschieben oder tauschen**. Aufgaben, Mehrzeit und Wecker gehen mit; Termine und Notizen bleiben an ihrem Tag. **Rückgängig** über dem Kalender macht es rückgängig.

Trägst du einen Termin ein, zeigt die App gleich, welcher Dienst an diesem Tag steht.

## 10. Auswertung und Stundenkonto
Unter **Auswertung** gibt es Woche, Monat, Jahr und Zeitraum. Beim **Stundenkonto** trägst du einmal die Sollstunden im Monat und den bisherigen Stand ein. Dann siehst du für jeden Monat Plus oder Minus und den laufenden Stand. Für einzelne Monate lassen sich eigene Sollstunden eintragen. Es zählt, was in der App steht, nicht die Abrechnung.

**Monatsabrechnung:** Unter **Auswertung → Monat** ganz unten **Monatsabrechnung drucken oder als PDF**. Auf einem A4-Blatt stehen alle Dienste mit Zeiten, Mehrzeit und Stunden, dazu Nachtdienste, Feiertage und das Stundenkonto. So kannst du die Abrechnung vergleichen.

## 11. Feiertage, freie Tage, Resturlaub und Suche
- **Feiertage:** Die 13 österreichischen Feiertage stehen von selbst im Kalender und zählen bei „Feiertage mit Dienst“.
- **Nächste freie Tage und nächster Dienst:** „Heute“ zeigt, wie viele Dienste es noch sind und wann du frei hast. Hast du frei, steht dort der nächste eingetragene Dienst. Das sieht auch, wer deinen Plan per Link öffnet. Der Tag, an dem in der Früh ein Nachtdienst endet, zählt nicht als frei.
- **Resturlaub:** Unter **Auswertung** die Urlaubstage des Jahres einmal eintragen und wählen, welche Tage zählen.
- **Suche:** Im Kalender auf **Suchen** tippen, dann einen Dienst, Urlaub, Geburtstage oder Termine antippen oder ein Wort eingeben. Oben steht der nächste Treffer mit „in 5 Tagen“, ein Tipp darauf öffnet den Tag. Sie findet Dienste (auch „Nachtdienst“), Termine, ToDos, Geburtstage, Feiertage und Notizen.

## 12. Notizen und Listen
Unter **ToDos → Notizen** ist Platz für alles ohne Datum, zum Beispiel eine Einkaufsliste. Jeder Eintrag kann eine **Liste zum Abhaken** haben; in den Notizen hakst du direkt ab. Notizen sieht nie jemand anderes.

## 13. Sicherung und Wiederherstellen
- **Mit Konto** ist alles online gesichert. Nach dem Anmelden auf einem neuen Handy ist es wieder da.
- **Automatisch am Handy:** Einmal in der Woche legt die App beim Öffnen von selbst eine Sicherung an. Die letzten fünf bleiben in der App, die letzten vier zusätzlich im Ordner **Downloads/Dienstkalender** (ab Android 10, abschaltbar). Diese Dateien bleiben auch, wenn die App gelöscht wird. Sie sind nicht verschlüsselt und enthalten alles.
- **Zurückholen:** **Mehr → Sicherung**, beim gewünschten Datum **Wiederherstellen**. Der jetzige Stand wird vorher selbst gesichert.
- **Nach einer Neuinstallation ohne Konto:** **Mehr → Sicherung → Aus Datei wiederherstellen** und im Ordner Downloads/Dienstkalender die neueste Datei wählen.

Mit Konto gilt eine wiederhergestellte Sicherung auch für deine anderen Handys. Gesperrte Codes leben dabei nicht wieder auf.

## Urlaub
Urlaub ist überall mit 🌴, dem Wort „Urlaub“ und Streifen dargestellt, unabhängig von der Farbe der Schichtart. Das gilt für alle Schichtarten in der Gruppe „Urlaub“.
