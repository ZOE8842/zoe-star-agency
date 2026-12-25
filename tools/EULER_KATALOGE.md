# Euler-Zusatzpakete in ZOE · Agent 04 · PAKETE-1639 · 23.12.2026

**Stand:** Nur Entwurf, **nicht verdrahtet**: Kein Aufrufer ruft `suche_agenturen` oder `raum_geschenke` auf. Schalter `KATALOGE_AKTIV = False`. Kein Echtabruf, keine neue Probe, kein Merge, kein Deploy.
Echtbetrieb erst nach Nesips direktem Ja.

## Dateien (neu, keine bestehende Datei geändert)

| Datei | Inhalt |
| --- | --- |
| `tools/euler_catalogs.py` | Adapter `room_gifts`, `agencies`, `gift_listed` (Vorlage Codex, geprüft) und `RaumKatalog` (nur ein Lauf und eine Sitzung) |
| `tools/euler_rest.py` | abgesicherter Client `EulerRest` (Anfrage nur privat über `_get`) sowie `suche_agenturen` und `raum_geschenke` |
| `tools/test_euler_catalogs.py`, `tools/test_euler_rest.py` | Tests ohne Netz |

Die Dateien von 02 (v37: Spool, Aufrufer, Adapter `zoe_euler.py`) sind nicht angefasst.

## Schutz je Anfrage (`EulerRest._get`)

Es gibt kein öffentliches `get`. Auch ein direkter Aufruf von `_get` prüft die Schranken selbst (Codex-Review zu 27c0325, P1). Ohne belegten Erfolgscode der Route gibt es keinen Abruf. Für agencies gelten genau `query` (3 bis 128 Zeichen, druckbar, ohne Rand-Leerzeichen) und `page=1`. room_gifts ist nur für den Raum erlaubt, den `raum_geschenke` nach der Zulassungsprüfung für diesen einen Aufruf freigibt.

1. Schalter AUS: keine Anfrage. Er gilt nur als Modulkonstante, ein Aufruf kann ihn nicht übersteuern, und nur ein echtes `True` schaltet ein.
2. Freigabeliste: Nur `/webcast/rooms/<id>/gifts` und `/webcast/agencies/catalog/search` sind erlaubt. Der Host `api.eulerstream.com` ist fest. `http.client` folgt keiner Weiterleitung, ein 3xx gilt als `http_error`.
3. Liegt `KATALOG_HALT.txt` oder `GESPERRT.txt` im Euler-Kontrollordner, oder hat der Prozess schon einen Halt gemerkt, gibt es keine Anfrage. Eine exklusive Sperrdatei `katalog.lock` (O_EXCL) sorgt dafür, dass nur ein Prozess gleichzeitig Kontingent bucht und anfragt. Liegt sie schon, auch verwaist nach einem Absturz, gibt es keine Anfrage, bis ein Mensch sie entfernt.
4. Deduplizierung: Gleiche Route und Parameter (Werte als Text normalisiert) liefern das gemerkte Ergebnis, es geht keine zweite Anfrage raus. Ein Client gehört genau zu einem Lauf und einer Sitzung (`lauf_id`, `sitzung_id`). `raum_geschenke` lehnt einen Client aus einer anderen Sitzung ab (`sitzung_wechsel`).
5. Lokales Tageskontingent je Route (`katalog_kontingent.json`, UTC-Tag, atomar): agencies 50, room_gifts 100. Ist die Datei unlesbar, wird gesperrt.
6. Ein Versuch, Timeout 10 s je Socket-Operation, Gesamtfrist 20 s **ab Verbindungsaufbau**, durchgesetzt durch einen Zeitgeber, der den Socket nach 20 s hart schließt (shutdown, dann close). Er wird auf jedem Weg wieder beendet. So umgehen auch tröpfelnde Header, Bodies oder Chunk-Daten die Frist nicht. Der Client hält eigene Referenzen auf den rohen und den TLS-Socket. Deshalb wirkt der Zeitgeber auch, wenn `http.client` bei „Connection: close“ `conn.sock` auf `None` setzt (Codex-Review 5619bc3). Den Verbindungsaufbau macht der Client selbst unter der Frist: Die Namensauflösung läuft in einem Hilfsthread, auf den nur bis zum Fristende gewartet wird. Jede Zieladresse bekommt nur die Restzeit. TLS läuft getrennt mit `do_handshake_on_connect=False`, sodass der Zeitgeber auch den Handshake abbricht. Endet die Antwort erst nach Fristablauf, gilt das ebenfalls als Zeitüberschreitung. Höchstens 1 MB Antwort. Bei 401, 403 oder 429 wird der Body gar nicht gelesen.
7. Bei 401, 403 oder 429 merkt sich der Prozess zuerst den Halt, auch wenn das Schreiben der Datei scheitert. Danach wird `KATALOG_HALT.txt` geschrieben (nur Route, Status, Zeit). Danach gibt es keine Anfrage mehr, bis ein Mensch die Datei entfernt. Der Merker im Prozess gilt bis zum Neustart des Prozesses, auch wenn die Datei schon entfernt ist (strenger als die Datei). Scheitert das Schreiben der Datei (gleich aus welchem Grund), bleibt `katalog.lock` liegen und stoppt damit auch alle anderen Prozesse (siehe Punkt 9). Es gibt keine Wiederholung.
8. Netzfehler (auch beim Verbindungsaufbau) kommen nur als `netz_<Typ>`, ohne Pfad, Parameter oder Schlüssel und ohne verkettete Ausnahme. Fehler des Schlüssel-Providers ergeben `gesperrt_schluessel_fehlt`, Fehler beim Schließen gehen nicht nach außen.
9. Scheitert das Schreiben der Haltdatei, bleibt `katalog.lock` liegen. Damit fragt auch kein anderer Prozess mehr an. Unter der Sperre werden Prozessmerker und Haltdatei erneut geprüft.
10. Nicht threadsicher: ein Client je Lauf, Sitzung und Thread.
11. **Unklarer Ausgang = Halt:** Ist die Anfrage vollständig abgeschickt und endet sie danach mit einem Fehler (Header-Timeout, Verbindungsabbruch, zu große Header oder Body, Fristablauf), gilt das wie ein Sperrstatus: `KATALOG_HALT.txt` mit `http=unklar` und dauerhafter Halt. Als gesendet gilt die Anfrage ab dem Beginn des Sendens, ein Abbruch mitten im Senden führt also ebenfalls zum Halt. Kein Dauerhalt gibt es nur, wenn schon der Verbindungsaufbau (inkl. TLS) scheitert oder die Frist dabei abläuft. Dann wird gar nicht gesendet.
12. Auch ein direkter Aufruf von `_anfrage` prüft unmittelbar vor dem Netz Schalter, Halt, gehaltene Sperre, Route, Schranken und Haltdatei.
13. **Halt direkt vor dem Versand (HALT-1747):** Nach dem Verbindungsaufbau prüft der Client erneut Haltdatei, `GESPERRT.txt`, Prozessmerker und Schalter, danach die Frist. Bei Halt wird nichts gesendet, das Ergebnis ist `gesperrt_halt`. Es entsteht keine neue Haltdatei, eine vorhandene bleibt unverändert, und die Kontingentbuchung bleibt bestehen.
14. **Nur TLS:** Im Produktionscode gibt es keine Klartext-Ausnahme (`_tls_pruefen`: nur `HTTPSConnection`). Die Tests mit einem lokalen Klartext-Server speisen die Ausnahme nur in der Testdatei ein und erlauben dort ausschließlich Loopback-Adressen. Die TLS-Prüfung nutzt `ssl.create_default_context()` (Zertifikat und Hostname). Nach dem Einhängen des TLS-Sockets werden Frist und Resttimeout erneut geprüft, erst dann läuft der Handshake.
15. **Halt-Reihenfolge:** Zuerst bleibt die Sperrdatei vorgemerkt und der Prozessmerker wird gesetzt, dann wird die Haltdatei geschrieben. Erst wenn sie belegt ist, wird `katalog.lock` freigegeben. Ein Abbruch beim Schreiben, auch durch `KeyboardInterrupt`, lässt die Sperre also liegen.
16. Alle Sperr- und Fehlermeldungen entstehen außerhalb von except-Blöcken, ohne `__context__` und `__cause__`. Antwort, Verbindung und eigene Sockets werden auf jedem Weg geschlossen.
17. **Eindeutiges JSON (JSON-1803):** Antwort und Kontingentdatei werden mit einem `object_pairs_hook` gelesen, der doppelte Schlüssel ablehnt, auf jeder Ebene. Eine mehrdeutige Antwort gilt als `invalid`, eine mehrdeutige Kontingentdatei sperrt (`kontingent_unlesbar`). Die Meldung trägt keinen Inhalt.
18. **Halt vor dem Senden vorgemerkt (Codex 2fb3957):** Unmittelbar vor dem Senden setzt der Client den Prozessmerker `unklar` und behält die Sperrdatei vor. Erst bei eindeutigem Ausgang (vollständige Antwort gelesen) nimmt er beides zurück. Bei 401/403/429 schreibt er die Haltdatei. Ein Abbruch an beliebiger Stelle nach dem Senden bleibt dadurch fail-closed.
19. **Äußere Hülle:** `_anfrage` umschließt die ganze Anfrage einschließlich des Schlüssellesens. Jede Ausnahme wird nur eingeordnet und erst außerhalb aller except- und finally-Blöcke neu geworfen: gleiche Art (`KatalogGesperrt`, `RuntimeError("netz_…")`, `KeyboardInterrupt`, `SystemExit` mit Code nur als int oder None), ohne Originalmeldung, ohne Kette, ohne Frames der inneren Anfrage. Der Schlüssel liegt nur in einem Halter, der in jedem Fall geleert wird. Antwort, Verbindung und eigene Sockets werden einzeln geschlossen. Ein Abbruch beim Schließen wird erst danach weitergegeben.
20. **Halt nur bei eindeutigem Ausgang zurücknehmen (Codex d587e82):** Es gibt eine einzige Stelle, die die Vormerkung `unklar` zurücknimmt. Das geschieht nur, wenn der Body **nachweislich vollständig** ist und ein **eindeutiges JSON-Objekt** ergibt. Vollständig heißt: Content-Length genau erfüllt (`http.client`: `length == 0`) oder chunked ohne Fehler bis zum Ende gelesen. Ein Verbindungsende ohne Längenangabe ist kein Beleg. Abgeschnittene, leere, unlesbare oder mehrdeutige Bodies und JSON, das kein Objekt ist, gelten **bei jedem HTTP-Status** als `unklar`: Halt mit Haltdatei, Meldung `netz_unklare_antwort`. Ein vollständiges, eindeutiges Objekt bei 4xx/5xx (außer 401/403/429) ist ein eindeutiger Ausgang. Dann wird der Halt zurückgenommen, und der Adapter meldet `http_error`.
21. **Meldungen nur aus festen Mustern:** `KatalogGesperrt` übernimmt beim Erzeugen nur Codes aus `SPERR_CODES`, sonst `unbekannt`. Interne Netzfehler (`_NetzFehler`) tragen nur `netz_<Bezeichner>`. Andere Ausnahmen werden nur mit ihrem Typnamen weitergegeben (`intern_<Typ>`). So liegt nirgends eine Originalmeldung in einer lokalen Variable.

**Protokoll** (`client.protokoll`) je Route nur: Zeit, HTTP-Status, Art (abgerufen/dedupliziert/netzfehler), Zustand, Nutzanzahl und Verbrauch heute. Keine Rohdaten, keine Suchbegriffe, keine Namen, keine Schlüssel.

**Reihenfolge:** Erst wird der Schlüssel geprüft, dann das Kontingent gebucht, dann angefragt. Ein fehlender Schlüssel verbraucht nichts.

**Restpunkte (P3, bewusst offen):** Die Gesamtfrist setzt der Zeitgeber hart durch, eine Anfrage dauert also höchstens etwa 20 s, auch bei byteweise tröpfelnden Antworten (getestet gegen einen lokalen Server). Bleibt die Namensauflösung hängen, läuft ihr Hilfsthread als Daemon im Hintergrund weiter, bis das Betriebssystem aufgibt. Es wurde dann nichts gesendet. Fehlt die Kontingentdatei, beginnt die Zählung bei 0, wer sie löscht, setzt das Tagesbudget zurück. Für den Echtbetrieb sollte sie im geschützten Kontrollordner liegen.

## Erfolgscode je Route (HTTP 200 allein ist kein Erfolg)

| Route | Erfolgscode | Fundstelle |
| --- | --- | --- |
| agencies | 200 | lokaler Statusbeleg 23.12. 06:31:56: HTTP 200, code 200, 2 Treffer (BEFUND_EULER_WS 6.6/6.11). Die Doku nennt `code` nur als „number“. |
| room_gifts | **None (kein Abruf)** | Probe 23.12. ~15:16: HTTP 200, `code` durch den Ausgabefehler verloren (BEFUND 6.11). Die Doku (md/RetrieveRoomGifts) nennt `code` nur als „number“. Freischalten erst mit einem Beleg. |

## Fachliche Grenzen

- **room_gifts (Premium):** nur für einen Raum, den der Aufrufer schon zugelassen hat und der aktiv ist (`zugelassen_aktiv(room) is True`). Das Ergebnis gilt nur im selben Lauf und in derselben Sitzung (`RaumKatalog`), bei einem Wechsel wird es verworfen. Es ist reine Kataloginformation: Daraus werden keine Ereignisse abgeleitet und keine echten Ereignisse gefiltert, kein Hochrechnen. `gift_listed` gibt ohne erfolgreichen Katalog `None` zurück (keine Aussage).
- **agencies (Catalog):** gezielte Suche, nur Seite 1 mit höchstens 25 Treffern. Ein einzelner Name ohne sichtbares Zeichen (sichtbar = mindestens ein Zeichen der Kategorie L, N, P oder S; kombinierende Zeichen wie U+034F oder U+FE0F allein zählen nicht) oder mit nicht druckbarem Zeichen (Cc, Cf, Zs außer Leerzeichen, Zl, Zp) verwirft nur diesen Eintrag (gezählt, nur als Anzahl lokal im Protokoll, ohne Namen und Kennungen), die übrigen gelten weiter. Sind alle Einträge verworfen, ist die Antwort `invalid` (Haupt-PC: `fehler`/`invalid`), nie `empty`; Namen werden nie umgeschrieben. Strukturfehler (Form, Typen, Ziffern-ID, Länge über 256) machen weiter die ganze Antwort `invalid`. `has_more` ist Pflicht (bool), fehlt es, gilt die Antwort als `invalid`. Es wird mitgeliefert und muss angezeigt werden. Ausgabe nur `agency_id` und Name, keine Kontakte, URLs oder Anker-IDs. Ein Treffer ist **keine** Creator-Mitgliedschaft und ändert keine Freigabe oder Agenturprüfung. Maßgeblich bleibt Backstage.

## Weg bis zur App (Beschreibung, nichts angelegt)

**Wo der Abruf läuft:** nur am Haupt-PC im vorhandenen Euler-Dienstkontext (`EULERSTREAM_API_KEY` aus der Dienstumgebung bzw. `secrets.env`), wie Aufrufer und Adapter von 02. Der Schlüssel verlässt den Dienstrechner nicht.

**room_gifts:** Nach Verdrahtung bliebe das Ergebnis **im Speicher des Laufs** (`RaumKatalog`) und geht nicht in die App. Dafür braucht es keine Migration und keinen Schlüssel auf Vercel. Soll die App später „Geschenk im Raumkatalog: ja/nein“ zeigen, wäre das ein eigener offener Punkt.

**agencies (Admin-Ansicht):** Hier gibt es zwei mögliche Wege, beide **offen**, nichts davon ist angelegt:
1. *Abruf in der App (Vercel):* Eine Admin-Route ruft Euler serverseitig ab. **Offen:** `EULERSTREAM_API_KEY` müsste als Server-Variable auf Vercel liegen (Schlüssel außerhalb des Dienstrechners), und Kontingent sowie Haltdatei bräuchten dort einen eigenen Speicher (Datenbank statt lokaler Datei).
2. *Abruf am Haupt-PC, Ergebnis über den vorhandenen authentifizierten Sync (Empfehlung 04):* Der Admin stellt eine Suchanfrage in eine Warteschlange, der Haupt-PC fragt ab und schickt nur `(agency_id, name)`, `has_more`, Zustand und Zeit über den bestehenden Sync-Bearer zurück. Die App zeigt das nur in der geschützten Admin-Ansicht. **Offen:** Dafür braucht es eine Tabelle oder Spalte für Anfrage und Ergebnis, also eine **Migration** (nicht angelegt), dazu einen Sync-Endpunkt und die Absicherung über die Admin-Rolle.

Ohne einen dieser Schritte kommt **nichts** aus den Zusatzpaketen in ZOE an.

## Tests

    cd tools
    python -B test_euler_catalogs.py
    python -B test_euler_rest.py
