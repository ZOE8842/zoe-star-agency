# Scouting mit Euler · Betrieb ab 26.12.2026

ZOE 00 integriert die Änderungen für den Haupt-PC. Das Dashboard zeigt die Alarmfreigabe und den Status der Raumdaten getrennt.

- Der bestehende Scout ruft DE und FR alle fünf Minuten über Euler ab. Das Raster liest nur Euler-Sichtungen und läuft mit `--no-connect`.
- Auf dem Haupt-PC ist genau eine Aufgabe `ZOE-Euler-Dienst` registriert. Sie läuft alle fünf Minuten, jeweils 165 Sekunden nach dem geplanten Rasterstart. Die Aufgabe hat zehn Minuten Zeit, um auch bei langsamen Antworten alle Daten zu übertragen. `IgnoreNew` verhindert parallele Läufe. Die XML-Vorlage bleibt beim Import zunächst deaktiviert.
- Pro Markt wird höchstens ein geeigneter Raum bis zu 60 Sekunden lang erfasst. Neben Team und Masterliste stehen neue Feed-Räume und Backstage-Vorschläge mit bestätigtem Euler-Host zur Auswahl. Sie kommen bei freien Plätzen sofort und bei voller Belegung in jedem dritten Takt zum Zug. Die Erfassung ist eine Stichprobe.
- Ein regulär beendeter Raum ohne Beleg oder ein vorübergehender Transportfehler ohne Ablehnungscode beendet den aktuellen Lauf. Der nächste Takt kann andere Räume erfassen. Bereits versuchte Räume und die Kontingentbuchungen bleiben erhalten.
- Bei einer Störung die letzte Bestätigung von `room_euler` je Markt prüfen. Eine alte Statusmeldung des früheren Lesers sagt nichts über den aktuellen Zustand bei Euler aus. Keine automatische Rückkehr zum Direktleser.

Die folgenden Notizen dokumentieren den Entwurf vor der Inbetriebnahme. Sie sind keine aktuelle Installationsanweisung.

# Euler-Einstieg (BETRIEB-1936) · Entwurf · 23.12.2026 · Chat 02 · Runde 4 (Vorstände EINSTIEG_r0.md bis _r3.md)

Basis `prep/euler-anschluss @ 12f7f07`, exportiert nach `tools\` (unverändert). Kein Start, kein Raumtest, kein limits()-Abruf, keine Aufgabe registriert, keine Produktionsdatei geändert. Integration macht 00.

## Befund

- `tools\euler_aufrufer.py:1202-1210`: `main()` beendet `--aktiv` selbst mit Rückgabe 3.
- `lauf()` (Z. 634) hat keinen Aufrufer: weder im Repo (außer Tests), noch in 03_Skripte, noch im Raster.
- `zoe_euler.py __main__` ruft nur `limits()` auf. `zoe_start_de.py` hat mit Euler nichts zu tun.
- `zuteilung.json` hat außer Tests keinen Schreiber.

## Bauform

- **`neu\euler_dienst.py`**: der produktive Einstieg. Er verdrahtet `lauf()` mit echten, eng begrenzten Funktionen; Einzelheiten im Dateikopf.
  - **Standard AUS, doppelt:** Ohne `--aktiv` endet er ohne Dateizugriff. Ohne `%LOCALAPPDATA%\zoe_euler\EULER_DIENST_AN.txt` mit genau `an` endet er ohne Modul, ohne Ordner und ohne Netz.
  - **Vor `lauf()`:** Sync-Ziel nur https auf `/api/sync/live-rooms`, Bearer und `EULERSTREAM_API_KEY` aus der Umgebung, sonst Rückgabe 2. Außerdem muss `KONTINGENT.json` (von Hand) freien Platz haben, sonst Ende ohne Lauf.
  - **senden und health_senden:** POST mit Bearer, keine Weiterleitung, 30 s. `HTTPError` wird zu `euler_spool.SendeFehler(code)`, damit 401/403/429 die Stoppregel auslösen (urllib-`HTTPError` wäre sonst ein `OSError`, also „netz“).
  - **watchlist:** GET `<ziel>/watchlist`, Rohantwort mit `generated_at`.
  - **approved:** `FREIGABE_RAUM.txt` mit genau `an`, sonst lokale Sperre (kein Kontakt, kein Halt).
  - **versand_freigabe:** `FREIGABE_VERSAND.txt` mit genau `an`.
  - **kontingent:** bucht je Raumversuch einen Platz in `kontingent_buch.json`. Die Grenzen je Stunde und Tag stehen in `KONTINGENT.json`, die ein Mensch nach der Tarifprüfung anlegt.
  - **pause_fn:** streng wie der Prüfdienst.
  - **alarm_fn:** schreibt `alarme.jsonl` und auf stderr, wirft nie.
  - **max_raeume** 1, **frist_s** 60.
- **`neu\euler_zuteilung.py` und Raster-Haken** (`patch_raster.py` → `kopie\live_raster_sync.py`, Basis 1e40397c7705):
  - Der Haken läuft nach dem gespeicherten Sync, nur bei derselben Schalterdatei, nie mit Testoptionen.
  - Er schreibt die Verbindungskandidaten des Rasters (`select_candidates`) als `zuteilung.json` in den Euler-Kontrollordner, im Format von `euler_aufrufer.zuteilung_schreiben`.
  - Zugeteilt wird höchstens 1 Raum, nur Zeilen, die `zoe_euler.Room` annimmt.
  - **Auswahl (Runde 1):** Erst werden schon versuchte und für `Room` unzulässige Räume entfernt, dann wählt `select_candidates`. So verdrängt ein versuchter Raum keinen unversuchten. Das Funktionsattribut des Rasters bleibt unverändert.
  - **Leere Zuteilung:** wenn der Raster in diesem Lauf selbst verbunden hat (Altleser), damit es nie zwei Leser je Raum gibt, und wenn das Versuchsbuch unlesbar ist, damit keine alte Zuteilung gültig bleibt.
  - Kein Schreiben in einen Ordner mit Umleitung (Symlink oder Junction).
- **`started_at` ist nicht der Sitzungsbeginn:** Der Feed hat keinen Sitzungsbeginn (Felder channel, room_id, sec_uid, seen_at, username, zuschauer). Er kommt im Raster nur aus room_info des gesperrten Altlesers. Hier steht deshalb die früheste gelesene Feed-Sichtung der room_id, ersatzweise status_at. Das ist die Untergrenze für gezählte Ereignisse: Nie zählt ein fremdes Ereignis; wegfallen könnten nur nachgelieferte Ereignisse von vor der ersten Sichtung.
- **Schutz im Dienst (Runde 1):**
  - Ein 401/403/429 aus irgendeinem Aufruf sperrt alle weiteren Aufrufe des Prozesses. Das gilt auch für die Watchlist, die `probe` außerhalb der Stoppregel abfragt. Damit greifen Sendesperre und Halt.
  - Ist ein Raum der Zuteilung schon im Versuchsbuch, endet der Dienst vor `lauf()`, ohne Kontingentbuchung und ohne Halt.
  - Eine Kontingentbuchung in der Zukunft (Uhr zurückgestellt) sperrt fail-closed.
  - Eine leere 2xx-Antwort ist kein JSON. `http.client.HTTPException` gilt als „netz“.
  - Außerhalb des Scout-Fensters gilt Pause, wie im Raster.
  - Ein unlesbarer Zeitplan führt zu Alarm statt zu einer stillen Dauerpause.
  - Ein Alarm wird zuerst in die Datei geschrieben.
- **Schutz im Dienst (Runde 2):**
  - Jede Kontingentbuchung in der Zukunft sperrt, schon 1 ms reicht. Dazu kommt der Alarm `kontingent_uhr`.
  - Eine eigene Betriebssystem-Sperre `dienst.lock` umfasst Vorprüfung und `lauf()` für die ganze Prozessdauer. Ein zweiter Dienstprozess endet mit „doppelstart“.
  - Ein gemerktes 401/403/429 legt nach dem Lauf in jedem Fall die Sendesperre an und alarmiert, auch wenn `lauf()` danach keinen Versand mehr versucht hat.
  - Der Zuteilungsschreiber prüft auch alle Elternordner auf Symlink oder Junction.
  - Der Haken bildet die offenen Prüfungen aus `state["pending_checks"]`. Die Variable `pending` ist an dieser Stelle die Ereignisliste.
- **Schutz (Runde 3, zweiter Prüfer):**
  - **Ein Raum ist über alle Märkte genau einmal versucht.** Zuteilung und Vorprüfung vergleichen nur die room_id. Ein unter DE versuchter Raum wird unter FR nie erneut zugeteilt; das Versuchsbuch des Adapters selbst zählt `MARKT:room_id`.
  - **Nur frisch gesehene Räume:** letzte Sichtung (Feed oder status_at) höchstens 5 Min. vor dem Schreiben. Eine Zuteilung, die älter als 3 Min. ist, liest der Dienst nicht mehr. So endet eine schon vorbei gegangene Sitzung nicht im Dauerhalt (4404 ohne Raumbeleg).
  - **Alarme statt stiller Stopps:** Konfigurationsfehler, `KONTINGENT.json` ungültig bzw. Buch unlesbar, Uhr zurückgestellt. Derselbe Alarm wird direkt hintereinander nur einmal geschrieben. Ein fehlender Kontrollordner heißt „nicht_eingerichtet“.
  - Für die Uhrprüfung gilt ein einziger Zeitwert.
- **Keine stille Pause (Runde 4, Befund Codex: fehlende tzdata):**
  - Wirft die Pauseprüfung (ZoneInfo, Scout-Fenster, PAUSE-Datei), bleibt es bei Pause (fail-closed). Der Fehler wird aber vermerkt, und nach dem Lauf kommt der Alarm `pause_fehler`.
  - Ist `Europe/Berlin` nicht ladbar, endet der Dienst vor dem Lauf mit dem Alarm `zeitzone_fehlt`.
  - Eine reguläre Pause (PAUSE.txt aktiv) alarmiert nicht.
  - Runde 4b: Eine leere oder unlesbare PAUSE.txt pausiert weiter (strenger als der Raster, der sie als keine Pause wertet), wird aber als `pause_leer` bzw. `pause_unparsbar` vermerkt und alarmiert. Das gültige Format ist „HH:MM bis HH:MM“ oder „von HH:MM bis HH:MM“.
- **Kein `host_beleg`:** Jedes Geschenk bleibt `unknown` (HOST-1619, siehe unten).
- Die Vorlage `entwurf\ZOE-Euler-Dienst.xml` ist für die Ersteinrichtung deaktiviert. Der Zeitplan beginnt um 00:03:45 und wiederholt sich alle fünf Minuten. Laufzeitgrenze zehn Minuten, `IgnoreNew`, kein automatischer Neustart bei Fehlern.
- Die Aktion startet `pythonw.exe` aus demselben Python-Verzeichnis wie `python.exe` direkt. Damit erhält die Aufgabenplanung den Rückgabecode des Dienstes. Der frühere Aufruf über `conhost --headless` lieferte auf dem Haupt-PC selbst bei einem Fehlercode 3 den Wert 0. Die Datei für interne Alarme bleibt erhalten. Der Rückgabecode allein belegt keinen erfolgreichen Datenimport.
- Für bestehende Installationen nur die Aktion der vorhandenen Aufgabe aktualisieren und den Aktivierungszustand erhalten. Zuvor den Pfad und die Verfügbarkeit von `pythonw.exe` prüfen. Bei lokalen Prüfungen der Vorlage den Pfad der Aktion von dem für Konsolenprüfungen verwendeten `python.exe` unterscheiden. Keine zweite Aufgabe anlegen.
- **Unverändert wirksam bleiben:**
  - Adapter: eigene GESPERRT.txt, instanz.lock, Versuchsbuch (ein Versuch je Raum), Kontingentpflicht, Raumgrenze, 60 s.
  - Aufrufer: Halt-Orte, Vorbehalt, Sendesperre, Versandmarker, Prozess-Halt.
  - Kein Rückfall auf den Altleser. Dessen GESPERRT.txt wird nie gelesen oder geändert.

## Tests

`neu\test_euler_dienst.py`, 68 Tests im Stand 9b72bd7, heute 70 (siehe unten; die neuen Tests je Runde rot gegen die Vorrunde nachgewiesen), Netz gesperrt (socket.connect wirft), die Euler-Verbindung nachgebildet:
- **Schalter AUS:** ohne `--aktiv` kein Dateizugriff; ohne bzw. mit falscher Schalterdatei kein Modul, kein Ordner.
- **Konfiguration und Kontingent:** Fehlt Konfiguration oder Kontingent, gibt es keinen Lauf.
- **Verdrahtung:** URL-Regel, Fehlerabbildung, keine Weiterleitung, Watchlist roh, Kontingentbuchung, Freigaben exakt, Alarm wirft nie, PAUSE streng.
- **Zuteilung:** Sie ist lesbar für `zuteilung_lesen` und `Room`. Geprüft sind die Filter, das Versuchsbuch, fail-closed und höchstens 1 Raum.
- **Raster-Haken:** Er ist bei AUS stumm. Der Diff ist nur der Haken, CRLF bleibt, und es gibt keine in `_main` lokalen Namen.
- **Integration mit echtem Adapter und echtem `lauf()`:**
  - Besuch und Geschenk laufen getrennt bis zur Historie. Dafür bilde ich den App-Import nach: Raum muss bekannt sein, je `(market, event_id)` einmal, Historie wie `readMarkedEvents`. Das Geschenk ist `unknown`, `diamonds` ist None, ohne Likes, Health `room_euler` ok (nur Quellenstatus, siehe „Nachweis“).
  - Euler-Ablehnung führt zu Halt, ohne zweiten Versuch und ohne TikTokLive.
  - Ohne Raumfreigabe gibt es keinen Kontakt und keinen Dauerhalt.
  - Ohne Versandfreigabe geht nichts raus.
  - Ist das Kontingent voll, greift die Budgetgrenze des Adapters.
  - Die Altleser-Sperre bleibt unberührt.
  - Ist der Raum noch nicht in `live_rooms`, ist Health nie ok.
- **Aufgaben-Entwurf:** deaktiviert, sonst wie die Prüfdienst-Aufgabe.

`neu\test_euler_dienst_beleg.py` (EULERBELEG-1006 und EULERNULL-1035, 9 Tests, rot gegen 9b72bd7 bzw. f6e3fa6): Zähler je Art und Status, Health ok ohne Ereignis, Besuch und Geschenk vollständig mit Historie, Teilimport `fehlbetrag`, Wiederholung, Raum fehlt bei verlorener Erstantwort, events-wiederholt unbestätigt mit Hinweis, keine Rohdaten in der Ausgabe.

Dazu `neu\test_euler_dienst_versand.py` mit 17 Tests (VERTRAG-0100, STUFE0-P2/P2b, RAUMLISTE). Zusammen **96 Tests** (70 + 17 + 9), jeder läuft genau einmal.

**Test-Wächter (00-Befund 25.12., Pflicht für alle Testläufe):** `python -I -B euler_einstieg\waechter_lauf.py [--erlaube <ordner>] <testordner> <tests>`. Vor allen anderen Regeln gilt eine **feste Sperrliste**: Laufwerk G: in allen Tiefen, `C:\ZOE_RUNTIME` und `%LOCALAPPDATA%\zoe_*` sind nie erlaubt, auch nicht über `--erlaube`, `--lesend`, den Testordner oder `%TEMP%`; liegt einer dieser Ordner dort, endet der Lauf vor jedem Zugriff mit Rückgabe 2 (`ordner_gesperrt`). TEMP wird ohne Dateizugriff aus `tempfile.tempdir` bzw. TMPDIR, TEMP, TMP geprüft; danach setzt der Wächter die erste Angabe fest (nur `isdir`, sonst `temp_unklar`), sodass `gettempdir()` nie eine Probedatei anlegt und nie auf Ausweichordner oder den aktuellen Ordner ausweicht. UNC-, Volume- und GLOBALROOT-Formen gelten als gesperrt. Start-Ordner oder TEMP mit 8.3-Kurznamen (`~` mit Ziffer, etwa `PROGRA~1`) oder NTFS-Alias (weiteres `:`) werden nicht aufgelöst, sondern abgewiesen (`ordner_unklar`); eine Tilde ohne Ziffer ist ein gewöhnlicher Name. Nicht erkannt werden Junctions, Symlinks und SUBST-Laufwerke als Start-Ordner oder TEMP, die in die Sperrliste zeigen; spätere Zugriffe fängt realpath ab, der Wechsel in den Testordner läuft aber davor. `%LOCALAPPDATA%` gilt so, wie er beim Start des Wächters war; setzt ein Test ihn auf seinen Temp-Ordner, bleibt dieser frei. Danach lässt ein Audit-Hook mit Positivliste schreibende Dateizugriffe nur unter `%TEMP%`, im Testordner und in `--erlaube`-Ordnern zu; den Elternordner (Arbeitsordner), `--lesend`-Ordner, den Ordner des Wächters (`euler_einstieg`) und die Python-Installation nur lesend (nur Lesemodus r/b/t bzw. nur Leseflags; jedes andere Flag, etwa `O_TEMPORARY`, gilt als Schreiben). Ein Test-, `--erlaube`- oder `--lesend`-Ordner an oder direkt unter einer Laufwerkswurzel wird abgewiesen (Rückgabe 2). Gesperrt sind damit Laufwerk G: (Drive, `_schedule.py`, `PAUSE.txt`), `C:\ZOE_RUNTIME`, `%LOCALAPPDATA%\zoe_*`, Netz außer dem internen Loopback-Socketpaar, Unterprozesse und ctypes außer `kernel32` aus `%SystemRoot%\System32` (voller Systempfad, beim Start über `GetSystemDirectoryW` bestimmt, oder bloßer Name, wenn beim Start nachgewiesen ist, dass er genau dorthin auflöst). **Grenzen:** Der Wächter sieht nur Audit-Ereignisse. `os.stat`, `os.lstat`, `os.access`, `os.path.exists`/`isfile`/`isdir` und `Path.exists()` lösen keines aus und werden nicht erfasst; „0 Sperren“ belegt nur, dass kein erfasster Zugriff verboten war. `kernel32` ist, einmal geladen, für jeden Code offen (etwa CreateFileW, DeleteFileW, MoveFileExW, CreateProcessW, LoadLibraryW); solche Aufrufe prüft er nicht. Selbsttests `euler_einstieg\test_waechter.py` (26). Rotnachweis je Prüfpunkt per Mutation mit `C:\Projects\_pruef\waechter_p3_mutation.py` (außerhalb des Repos). Gemessen am 25.12.: neu/ 96 OK mit 0 Sperren, im Arbeitsordner und frisch; tools/ 1445 gelaufen, einzige Sperre ist der gewollte Kindprozess in `test_zoe_euler_0637.test_parallele_reservierung_nur_einmal` (nur Temp-Datei). Nur dieser eine Test läuft ohne Wächter: `cd tools && python -B -m unittest test_zoe_euler_0637.TestVersuchsBuch.test_parallele_reservierung_nur_einmal`. Seit 213a7eb lädt kein Test mehr etwas von G:. `sched_laden()` wertet `SCHEDULE_PFAD` erst beim Aufruf aus, alle Dienst-Tests biegen ihn auf Temp um, und `test_zoe_euler_angleich` nutzt nur die geprüfte Referenzkopie `tools/referenz/supporter_gifts.py`.

Aufruf (immer über den Wächter): im Arbeitsordner `python -I -B <repo>\euler_einstieg\waechter_lauf.py neu test_euler_dienst test_euler_dienst_versand test_euler_dienst_beleg`; im frischen Checkout aus dem Repo-Wurzelordner `python -I -B euler_einstieg\waechter_lauf.py --lesend . euler_einstieg\neu test_euler_dienst test_euler_dienst_versand test_euler_dienst_beleg`; `tools\` aus dem Repo-Wurzelordner `python -I -B euler_einstieg\waechter_lauf.py tools discover -p "test_*.py"`. Aus einem frischen Checkout laufen 48 Tests, 48 werden mit Grund übersprungen, weil Produktionskopien fehlen, darunter alle Integrationstests einschließlich der EULERNULL-Nachstellung; vollständig nur im Arbeitsordner (siehe `LIESMICH.md`, „Tests ausführen“). `tools\` ist seit baa3de5 um die RAUMLISTE-Prüfung und ihre Tests ergänzt.

## Nachweis (EULERBELEG-1006, Büro 24.12.)

Abnahme durch das Büro am Stand 9b72bd7 (health_bauen, import_ok, abgleich isoliert für DE und FR; Import-Route mit PGlite für vier Räume DE/FR eigen und fremd, jeweils HTTP 200, written.metrics 1, written.events 0, Ereignistabelle leer). Kein Fehler im Livebetrieb nachgewiesen. Daraus für die Auswertung:

- **`room_euler` ok bleibt Quellenstatus, ist aber kein Nachweis für Besuche oder Geschenke.** ok heißt: Quelle verbunden, Watchlist vollständig, ein Zuschauerwert je zugeteiltem Raum importiert. Das entsteht auch ganz ohne Ereignis (Test `test_health_ok_ohne_ereignis_ist_nur_quellenstatus`). Health-Regeln und Rückgabewerte bleiben unverändert.
- **`versand.abgleiche` getrennt nach Art und Status:** `euler_dienst.abschluss()` gibt zusätzlich `"abgleich": {"abgleiche": {art: {status: anzahl}}}` aus, nur Zähler größer 0, Arten `events` und `metrics`, Stati `vollstaendig`, `wiederholt`, `fehlbetrag`, `verworfen`, `unbelegt`; Unbekanntes als `unbekannt`. `null` ohne Versand in diesem Lauf, `{"abgleiche": null}`, wenn die Liste fehlt (unbekannt). Die Auswertung kann den Abschluss nie stören.
- **Nur `vollstaendig` bestätigt alle Zeilen des jeweiligen Teils.** Bei `fehlbetrag` (z. B. ein von zwei Ereignissen angenommen) ist unbekannt, welche Zeile fehlt; aus Summen wird keine Zeile zugeordnet. Das ganze Bündel geht wie bisher in die Quarantäne (`versand_quarantaene`, Rückgabe 3) und wird nicht erneut gesendet.
- **`wiederholt` ist kein neuer Beleg und kein Nachweis der Vollständigkeit:** 0 neue Zeilen, kein neuer Schreibzeitpunkt; die Zeilen können früher gespeichert sein. `wiederholt` entsteht nur, wenn ein Teil erneut gesendet wird, dessen Antwort verloren ging (Teil war „unterwegs“, `euler_spool.abgleich(..., wiederholung=True)`); sonst werden 0 neue Zeilen zu `fehlbetrag`. **Grenze (unverändertes Verhalten):** Ging die Antwort auf einen Teilimport verloren (z. B. 1 von 2 Ereignissen angenommen, dann 5xx), erscheint das erneute Senden als `wiederholt`. Der Teilimport ist dann nicht erkennbar, es gibt keinen Alarm, Rückgabe 0; das Bündel gilt als erledigt („wiederholt“).
- **Fehlender Raum und verlorene Erstantwort (EULERNULL-1035, Büro 24.12.):** Fehlt der Raum in `live_rooms`, antwortet die App auch auf einen einzelnen Besuch zweimal mit HTTP 200, `ok=true`, `written.events=0`, ohne gespeicherte Zeile. Ging die Erstantwort verloren (z. B. 500 nach dem Import), wertet der Spool die Folgeantwort als `wiederholt`; ein **vollständig verlorenes Ereignis sieht dann aus wie eine Wiederholung** (kein Versandbefund, Rückgabe 0, `import_ok` bleibt richtig falsch, Health also nicht ok; die erste Störung meldet `versand_unklar_server`). Nachgestellt im Test `test_raum_fehlt_erstantwort_verloren_sieht_aus_wie_wiederholung`. Kein Beleg für einen produktiven Verlust. Deshalb gilt `wiederholt` bei `events` **immer als unbestätigt**, auch bei nur einer Zeile: die Auswertung zählt das zusätzlich als `"unbestaetigt": {"events": n}`, und `abschluss()` gibt bei n > 0 den separaten Hinweis `"hinweis": "events_wiederholt_unbestaetigt"` aus (kein Alarm, Rückgabe und Health unverändert, kein automatischer Neuversand, keine ID-Änderung). Auch ein tatsächlich gespeichertes, nur wiederholt gesendetes Ereignis erscheint so; der Zähler kann gespeichert und verloren nicht unterscheiden. **Eine sichere Unterscheidung braucht einen Speicherbeleg je Ereignis (z. B. die App meldet je `event_id`, ob die Zeile existiert); ein reiner Zähler reicht nicht.** Das wäre eine App- und Vertragsänderung, nicht Teil dieses Entwurfs.
- **Alte Sendungen sind kein neuer Raumbeleg:** Abgleiche tragen keine Laufkennung; Teile älterer, wiederholt gesendeter Bündel zählen in den Abgleichzählern mit. Den Raumbeleg im Health bildet weiter nur `bestaetigt_meta` mit der Laufkennung dieses Laufs (`euler_aufrufer.health_bauen`, unverändert).
- **Nachweis je Ereignisart** (Besuch, Geschenk) nur über Zuordnung und Historie der App (wie `readMarkedEvents`: Raum bekannt, je `(market, event_id)` einmal, `supporter_marked`, ab `activated_at`), ohne Rohdaten im Bericht; nie aus Health oder Summen.

## Zweig prep/euler-stufe0 (Zusammenführung für Stufe 0, 25.12.2026)

- **Inhalt:** Merge-Commit 605a835 = Einstieg 3df6955 + **vollständiger** Adapter aus c380e36 (Merge-Basis 12f7f07, keine Überschneidung). Damit enthalten: Uhr-Toleranz b41f3bc (Watchlist bis 30 s „Zukunft“), roomInfo-Felddiagnose 7618013/96ec918 (ohne eigenen Schalter: läuft bei jeder Euler-Verbindung mit und hält lokal nur Feldpfad und Datentyp fest, nie Werte; der Dienst selbst ist AUS), SERIENID-1420 und SERIENTEST-1615 (Serienkennung nur `int` oder ASCII-Dezimal-`str`).
- **RUECKFRAGE-1703 (Büro):** Nie nur den Diff b41f3bc..c380e36 auf den Einstieg anwenden; dann fehlt die Uhr-Toleranz, und eine um 30 s vorausliegende Watchlist ergibt `euler_ungeprueft` ohne Versand. Dieser Zweig übernimmt deshalb den ganzen Adapter-Stand.
- **BESUCH-0850 (Schalter, AUS):** `tools/zoe_euler.py` `VISIT_CUTOVER_MS = None`. Setzt ein Mensch einen UTC-Millisekundenwert, bekommt ein Besuch nach einer Aktivierung NACH dem Stichtag die Kennung `v:{raum}:wl_{ref}:a{activated}`; am Stichtag und davor bleibt `v:{raum}:wl_{ref}`. Voraussetzung (MISCHBETRIEB-0904): derselbe Wert auf sämtlichen Sendern, der alte Leser als Besuchssender belegt ausgeschlossen, ausstehende Sendungen (auch Mac Studio) geprüft, keine Warteschlange gelöscht. Ohne diesen Beleg bleibt der Schalter AUS; dann verwirft der Adapter einen erneuten Eintritt nach Reaktivierung derselben Markierung weiter als `duplicate` (REAKTIVIERUNG-0720, Test `tools/test_euler_besuch_stichtag.py`).
- **Tests:** `tools/` 1445 gelaufen (1 übersprungen; alle 60 Testdateien, `discover -p "test_*.py"`, unter dem Wächter; einzige Sperre der gewollte Kindprozess-Test, der einzeln ohne Wächter OK ist), `neu/` 96 OK im Arbeitsordner `C:\Projects\_zoe_euler_stufe0` (Aufbau wie LIESMICH). Der Aufgaben-Test vergleicht mit dem lokalen Export; die Repo-XML trägt Platzhalter für Benutzer-SID und Python-Pfad, im Arbeitsordner liegt deshalb die lokale XML (bekannte Abweichung, nicht neu).

**Was Stufe 0 außerdem braucht (Stand 25.12., nichts davon in diesem Zweig erledigt):**
- **Zuteilung:** Der Dienst sendet nur für zugeteilte Räume. `zuteilung.json` schreibt allein der Raster-Haken (`raster_haken.diff`, `neu/euler_zuteilung.py`). Ohne Haken im produktiven `live_raster_sync.py` gibt es keine `zuteilung.json`. Seit STUFE0-P2 (00, 25.12.) endet `euler_dienst.main()` dann VOR `lauf()` mit `{"euler_dienst": "keine_zuteilung", "grund": "datei_fehlt"}`, ohne Raumverbindung und ohne Versand; offene Bündel im Spool werden nur lesend gemeldet (`versand_offen_wartet`, Rückgabe 3). Vorher lieferte `zuteilung_lesen` bei fehlender Datei `[]`, `lauf()` lief mit 0 Räumen als „gelaufen“ weiter und `sende_offene` hätte offene Bündel früherer Läufe ohne Health und Alarm versendet. `zuteilung_lesen` selbst ist unverändert. **Restfenster geschlossen (RAUMLISTE-0559, Bauleitung baa3de5):** `main()` liest die Zuteilung einmal vollständig vor (`vorab`) und übergibt sie als `erwartete_raeume` an `lauf()`. Unter der Laufsperre vergleicht `lauf()` die tatsächlich gelesene Liste damit und prüft dort ebenfalls die Altersgrenze von 3 Min.; bei Abweichung oder leerer Liste Ende mit `keine_zuteilung`/`zuteilung_geaendert` vor Raumzugriff, Watchlist, Kontingentbuchung und Versand (davor laufen nur lokale Prüfungen und die lokale Spool-Reparatur). Bewusst ohne Alarm; `abschluss()` gibt den festen Grund seither mit aus (`"grund"`), offene Bündel werden nur lesend gemeldet. **Leere Zuteilung (STUFE0-P2b, Entscheidung 00):** Schreibt der Haken eine gültige Zuteilung ohne Räume (`raeume: []`, z. B. wenn der Raster selbst verbunden hat oder das Versuchsbuch unlesbar ist), endet `main()` ebenfalls VOR `lauf()` mit `{"euler_dienst": "keine_raeume", "grund": "zuteilung_leer"}`; offene Bündel bleiben unverändert liegen und werden nur lesend gemeldet. Einen Versand offener Bündel ohne aktuellen Lauf gibt es damit nie still; ein Wiederholungsweg käme nur als eigener, freizugebender Schalter. Der Haken ist eine Änderung am Raster und braucht eine eigene Freigabe; einen anderen Zuteilungsweg gibt es nicht.
- **Versuchsbuch vom Einzeltest:** `%LOCALAPPDATA%\zoe_euler\versuche.json` besteht seit 23.12.2026 06:57:08 (63 Byte, ein Raumeintrag, `pruefung_noetig` false). Es stammt vom Euler-Einzeltest dieser Minute (KONZEPT „ein eigener DE-Raum, 46,4 s, verbunden“). Der eingetragene Raum gilt dauerhaft als versucht und wird nie wieder zugeteilt; eine neue LIVE-Sitzung hat eine neue Raum-ID. Vor der Ersteinrichtung als neue Datei sichern, nie löschen oder leeren. **Der Stufe-0-Testraum muss ein anderer Raum sein** (der eingetragene ist verbraucht). `VersuchsBuch.anlegen()` legt nur mit `O_EXCL` an und bricht bei vorhandener Datei ab; diesen Schritt bei bestehendem Buch auslassen.
- **Ersteinrichtung durch 00:** Dateien nach `03_Skripte\euler\`, Kontrollordner/Halt/Spool (`euler_aufrufer.einrichten`), Versuchsbuch, `KONTINGENT.json` Stufe 0, Freigabedateien, `EULERSTREAM_API_KEY` in der Umgebung des Laufs (Abschnitt Aktivierung).
- **Verbrauchsmessung (KONZEPT Abschnitt 8):** je eine rate_limits-Lesung von Hand unmittelbar vor und nach dem Lauf, nicht in den letzten 10 Min. vor einer vollen Stunde, keine anderen Euler-Aufrufe desselben Kontos im Fenster. Ein 401/403/429 in einer Lesung: sofort `sende_gesperrt.txt` und eigene GESPERRT.txt im Euler-Kontrollordner, kein weiterer Lauf.
- **Grenzen:** genau ein Lauf, `MAX_RAEUME` 1, 60 s, kein paralleler alter Leser (die Sperre des alten Lesers bleibt), `VISIT_CUTOVER_MS` None, Empfänger ohne Beleg `unknown` (HOST-1619; die roomInfo-Felddiagnose ist der einzige Weg ohne Zusatzabruf; sie läuft im Stufe-0-Lauf mit und belegt nur Pfade und Typen, keine Host-ID-Werte).

## Aktivierung (nicht ausführen, nur mit Nesips direktem Ja)

1. 00 legt `tools\{zoe_euler,euler_spool,euler_aufrufer}.py` und `neu\euler_dienst.py` nach `03_Skripte\euler\`, `neu\euler_zuteilung.py` neben den Raster und übernimmt den Haken in `live_raster_sync.py`.
2. Ersteinrichtung durch einen Menschen bzw. 00:
   - `euler_aufrufer.einrichten(%LOCALAPPDATA%\zoe_euler, %LOCALAPPDATA%\zoe_euler_halt, %LOCALAPPDATA%\zoe_euler\spool)`;
   - `zoe_euler.VersuchsBuch(...\zoe_euler\versuche.json).anlegen()` **nur, wenn noch kein Versuchsbuch vorhanden ist**; ein vorhandenes Buch zuerst als neue Datei sichern und unverändert lassen (nie löschen oder leeren, `anlegen()` bricht dort mit `O_EXCL` ab);
   - der Spool ist leer.
3. `KONTINGENT.json` anlegen, z. B. `{"v":1,"raeume_je_stunde":1,"raeume_je_tag":4}` (Stufe 0, `KONZEPT_DAUERVERBINDUNG.md` Abschnitt 8). `EULERSTREAM_API_KEY` in die Umgebung des jeweiligen Laufs setzen.
4. Voraussetzung: Nesip hat die Verbrauchsmessung aus KONZEPT Abschnitt 8 freigegeben (Methode und Lesungen). `EULER_DIENST_AN.txt`, `FREIGABE_RAUM.txt` und `FREIGABE_VERSAND.txt` mit `an` anlegen.
5. **Stufe 0: die Aufgabe NICHT registrieren.** Jeder Einzellauf startet von Hand mit `--aktiv`, mit freigegebener rate_limits-Lesung davor und danach (KONZEPT Abschnitt 8). Ein 401/403/429 bei einer Lesung von Hand: Der Mensch legt sofort die Sendesperre `sende_gesperrt.txt` und die eigene `GESPERRT.txt` im Euler-Kontrollordner an; kein weiterer Lauf.
6. `ZOE-Euler-Dienst` registrieren und aktivieren erst ab Stufe 1: nach der Code-Änderung „Verbrauchsmessung im Dienst“ (mit Tests, Codex, Prüfern) und nach Nesips Freigabe von Stufe 1.

## Rückweg (jeder Schritt allein schaltet ab)

1. `EULER_DIENST_AN.txt` löschen. Dann schreibt der Raster keine Zuteilung, und der Dienst endet ohne Lauf. Wahlweise oder zusätzlich: Handsperre `GESPERRT.txt` im Euler-Kontrollordner. Die Sperre des Altlesers bleibt unberührt.
2. Die Aufgabe `ZOE-Euler-Dienst` deaktivieren bzw. löschen.
3. Den Raster aus `basis\` zurücksetzen. Offene Bündel bleiben lokal liegen und sind harmlos. Nach 60 Min. fällt die App auf room_ws zurück.

## Offene Entscheidungen (Nesip/00)

- **Versuchsbuch:** ein Versuch je Raum, dauerhaft. Damit gibt es je LIVE-Sitzung höchstens EIN Lesen von 60 s. Für Besuche und Geschenke über die ganze Sitzung reicht das nicht; das ist eine Betriebsentscheidung.
- **Leere Watchlist** führt im Adapter zu einem Halt.
- **Kontingentgrenzen:** Tarif und Dauerbetrieb sind offen. `KONTINGENT.json` setzt ein Mensch. Abstimmung mit `euler_kontingent.json` des Rasters (TikTokLive-Signaturen): keine.
  - **Buchung vor dem Euler-Kontakt (bewusst, bleibt so; VERTRAG-0100):** Ein Versuch wird im Kontingentbuch gebucht, bevor der Adapter Euler kontaktiert. Bei einer Ablehnung, einem Fehler oder einem Lauf ohne Raumbeleg bleibt die Buchung verbraucht. Das ist die vorsichtige Richtung: Ein Fehler kann nie zu zusätzlichen Versuchen führen.
- **Versand nie still (VERTRAG-0100, Vertragstest 00 auf 0818f18):** `euler_dienst.abschluss()` wertet die Versandzähler aus und gibt einen festen Alarmgrund ohne Rohdaten aus, Rückgabe 3:
  - `versand_quarantaene`: 400/413/422, `*_rejected`, unbekannter Raum oder Zähler ungleich. Nur Meldung, kein neuer Halt; das Bündel liegt in der Quarantäne und wird nicht wiederholt, ein Mensch prüft.
  - `versand_unklar_server`: 5xx. Der Ausgang ist unklar, die App kann schon importiert haben. Nur Meldung, kein Halt; das Bündel bleibt offen und wird im nächsten Lauf idempotent wiederholt (die App zählt das Duplikat mit 0). Jeder Lauf mit offenem Bündel meldet erneut.
  - `versand_offen_netz`, `versand_offen_antwort`, `versand_offen_ablage` usw.: jeder Versandfehler, auch ohne offenes Bündel (z. B. Ablage beim Festlegen). Meldung je Lauf, kein neuer Halt.
  - `versand_gesperrt` (Sendersperre belegt), `versand_zurueckgestellt` (Zusammenführung zurückgestellt), `versand_quarantaene_bestand` (Quarantäne aus früheren Läufen oder Bestand unbekannt): Meldung je Lauf, kein neuer Halt.
  - Ohne Versand in diesem Lauf (keine Zuteilungsdatei, Zuteilung ohne Räume, verbrauchte Zuteilung, alte Zuteilung, Kontingent voll) prüft der Dienst den Spool nur lesend: `versand_offen_wartet` bzw. `versand_quarantaene_bestand`, Rückgabe 3. Er sendet dann nicht selbst; die Wiederholung kommt mit dem nächsten regulären Lauf. Während einer Pause gibt es keine Bestandsmeldung, Rückgabe 0: wenn `lauf()` selbst PAUSE meldet und ebenso bei den frühen Ausstiegen (Kontingent voll, Zuteilung alt oder verbraucht), die dafür dieselbe Pausenprüfung wie der Lauf nutzen (PAUSE.txt, außerhalb des Scout-Fensters, Zeitplan unlesbar oder Prüffehler gelten als Pause; ein Prüffehler meldet einmalig `pause_fehler` bzw. `zeitplan_unlesbar`). Nach dem Ende der Pause meldet der nächste Lauf ein wartendes Bündel wieder.
  - 401/403/429: unverändert Risiko-Riegel, Sendesperre und Halt.
  - Bestätigter Erfolg (Rückgabe 0) nur ohne jeden dieser Befunde.
- **Eigene lokale Grenzen, keine Tarifgrenzen:** `MAX_RAEUME` 1 je Lauf, `FRIST_S` 60 s je Versuch, höchstens 20 je Stunde und 500 je Tag in `KONTINGENT.json`.
  - Zusammen sind das höchstens 20 Versuche × 60 s = 20 Raumminuten je Stunde. **Das ist unsere eigene Grenze, keine Tarifgrenze.** Für 9 parallele DE-Räume über die ganze Stunde wären 540 nötig.
  - **Tarif (berichtigt 23.12.2026 abends, Chat 02):** Business 50K aktiv (Sichtnachweis Codex im angemeldeten Euler-Konto, 23.12.2026 05:33, AN_CLAUDE_DIREKT_AURA_ZOEPC_EULER_ABO_BESTAETIGT_2312_0533.md); Zusatzpakete Premium Webcast Routes und TikTok Dataset Catalog Routes gebucht. Kontingent laut rate_limits 23.12. 05:29: 50.000 je Tag, 10.000 je Stunde, 500 je Minute. Kontoabfrage 23.12. 05:31: max_websockets 250, max_daily_rooms leer (laut Doku unbegrenzt), expires_at 2027-01-24. Quelle der Werte: 04_Supporter\BEFUND_EULER_WS_2026-12-23.md, Abschnitt 6. Die frühere Angabe „nur Community-Plan“ (Kommentar im Raster, 22.12.) war falsch und galt vor der Buchung.
  - Unbelegt bleibt, wie eine WebSocket-Verbindung gegen die 50.000 je Tag zählt. Empfohlene Werte und Stufen: `KONZEPT_DAUERVERBINDUNG.md`, Abschnitt 8.
  - Länger laufende Verbindungen: siehe `KONZEPT_DAUERVERBINDUNG.md`, nur Konzept.
- **Schlüsselname:** Der Raster liest `EULERSTREAM_API_KEY` (bzw. secrets.env), `zoe_euler.__main__` liest `EULER_API_KEY`. Der Dienst nutzt nur die Umgebung mit `EULERSTREAM_API_KEY`.
- **Annahme:** Die Route nimmt Teile nur mit `{"metrics":[...]}` an, so wie `{"events":[...]}`. Das ist im Python-Test nicht nachweisbar, sondern nur im App-Vertragstest.
- **Watchlist-Aufruf nicht zwischenspeichern (Hinweis Prüfer, 23.12.):** `probe()` ruft `watchlist()` je Raumversuch einmal auf. Speichert der eingespeiste Aufruf seine Liste über den ganzen Lauf zwischen, kann sie für einen späteren Raum zu alt sein; dann folgt `empty_watchlist` und ein Halt. Der Aufruf muss je Raumversuch frisch abrufen.
- **Uhrzeit:** Der Adapter verlangt `jetzt >= generated_at` der Watchlist (eine Toleranz von 30 s für eine nachgehende Uhr gibt es nur im Entwurf `prep/euler-uhr-toleranz`). Geht die lokale Uhr hinter dem Server nach, gilt die Watchlist als leer, und es folgt ein Halt. Die Uhr des Haupt-PCs muss synchron sein.
  - **Befund 23.12. 21:27 (nur lesend):** Das Python der Aufgabe (3.12.10) hat tzdata 2026b, `ZoneInfo("Europe/Berlin")` lädt.
  - w32tm: time.windows.com, Stratum 5, letzte Synchronisierung 17:47:28, Stammabweichung 7,8 s, Abrufintervall 32.768 s (etwa 9 Std.). Die 7,8 s sind eine Fehlerschranke, keine gemessene Abweichung; die echte Abweichung ist unbekannt.
  - Damit ist ein Rückstand gegenüber dem Server möglich. Vor dem Einschalten sollte ein Mensch den Abgleich enger stellen oder prüfen; das ist eine Systemänderung, also nicht durch 02.
- **Bekannte Grenzen des Adapters bzw. Aufrufers (unverändert):**
  - Euler-Metriken tragen `source` „room_ws“.
  - `lauf()` gibt `grund` nicht an `health_row` weiter.
  - Räume, die nur Likes liefern, ergeben „kein_import“.
  - Ein Alarm geht nur lokal raus, nicht per Telegram.
- **Rotation (Entscheidung offen):** Ohne Altleser ist `connect` immer False. Die Raster-Rotation `runde` zwischen eigenen Creatorn und Masterliste steigt dann nie, und bei 1 Raum gewinnt dauerhaft dieselbe Gruppe. Das ist funktional und nicht sicherheitsrelevant. Ein eigener Zähler im Euler-Kontrollordner wäre möglich, das entscheidet Nesip/00.
- **Schalterdateien:** Eine Datei mit UTF-8-BOM, etwa aus Notepad, gilt als AUS. Nur `an` ohne BOM schaltet ein.
- **Rest-P3 (bewusst offen):** Verbindet der Raster wieder selbst (Altleser entsperrt), schreibt der Haken die leere Zuteilung erst nach Beobachtung und Senden. Bis zu 6 Min. kann eine vorige, noch unverbrauchte Zuteilung gelten. Das setzt einen entsperrten Altleser voraus, was der Euler-only-Entscheidung widerspricht. Vor einer Entsperrung `EULER_DIENST_AN.txt` löschen.
- **Bekannte Grenzen der Ablehnungssuche (out65, dokumentiert, bewusst nicht geändert):**
  - Der Vorlauf über benannte Felder (`_ablehnung_felder`) wertet höchstens 200.000 Elemente aus (`VORLAUF_BUDGET`). Die allgemeine Textsuche (`_ablehnung_tief`) wertet höchstens 20.000 Knoten aus. Wird eine Grenze überschritten, gilt das als unklar (`invalid_status`, nur der Versuch endet), nie als Ablehnung. Bei heartbeat/workerInfo läuft die Suche dann ohne Treffer weiter, und `_wartungsstatus` prüft die Felder wie bisher. Ein Ablehnungsmerkmal hinter der Grenze wird nicht gefunden.
  - `_ablehnung_in_kette` verfolgt höchstens 24 verkettete Ausnahmen (`__cause__`/`__context__`). Eine längere Kette gilt als unklar, nicht als Ablehnung.

## HOST-1619 (Hostquelle, nur lesend geklärt)

**Keine Quelle belegt.** Feed (alle 7 Tagesdateien) und `overview_latest.json` haben kein ID-Feld. Die drei Kandidaten:

- **K1: TikTok room_info** über TikTokLive im Altleser.
  - Felder: owner.id bzw. id_str, owner.sec_uid, create_time.
  - Die Werte liegen nur im Speicher, ohne Mitschnitt.
  - Nötig wären ein neuer TikTok-Abruf und ein Bruch der Euler-only-Regel.
- **K2: Euler-WebSocket roomInfo.**
  - Im SDK nur als `Record<string, any>` typisiert, die Felder sind nicht belegt.
  - Nötig wäre eine freigegebene Verbindung.
  - Die Felddiagnose `_zoe_roominfo` ist vorbereitet.
- **K3: Euler-REST retrieveRoomInfo.**
  - Im SDK 0.3.1 typisiert: `data.user.numeric_uid` als String, `data.room_info.id`.
  - Es gibt keinen Mitschnitt, und der Abruf läuft über den Handle. Ob das zulässig ist, entscheidet ein Mensch.
  - Nötig wäre ein neuer Abruf; Kosten und Kontingent sind unbekannt.

**Nächster zulässiger Schritt:** die roomInfo-Felddiagnose bei der nächsten regulär freigegebenen Euler-Verbindung, ergänzt um die Pfade `data.user.numeric_uid` und `data.room_info.id`. Bis dahin bleibt jedes Geschenk `unknown`.
