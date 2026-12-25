# Schnittstellenvertrag Agentursuche (Weg b) · Agent 04 → 00 · Entwurf 23.12.2026

Entscheidung TAKT-1732: Die Agentursuche läuft über eine Warteschlange, die der Haupt-PC über den bestehenden Sync abarbeitet. Der Euler-Schlüssel bleibt am Haupt-PC. Dieser Vertrag legt nur Felder, Zustände, Fristen und Fehlerfälle fest. **Migration, Rückweg, Sync-Endpunkte und Admin-Ansicht entwirft 00.** Nichts davon ist angelegt, der Schalter steht auf AUS.

## 1 · Ablauf

1. **Admin stellt eine Anfrage** (Web-App, serverseitige Prüfung der Adminrolle). Der Server legt eine Zeile mit `status = offen` an.
2. **Der Haupt-PC holt offene Anfragen** im nächsten Lauf über den bestehenden Sync-Bearer ab.
3. **Der Haupt-PC übernimmt atomar** (`offen → in_arbeit`, mit Übernahme-Token), und zwar **jeweils erst direkt vor der einzelnen Abfrage**, nicht alle Anfragen am Laufanfang. Nur wer übernommen hat, darf ein Ergebnis melden.
4. **Der Haupt-PC fragt genau einmal ab**, mit `euler_rest.suche_agenturen` (Kontingent 50 pro Tag am Haupt-PC maßgeblich, Halt, Sperre, Schalter).
5. **Der Haupt-PC meldet das Ergebnis** mit Token. Der Server übernimmt es nur einmal (idempotent).
6. **Die Admin-Ansicht zeigt** die Treffer bzw. den Endzustand, mit dem Hinweis „Katalogtreffer, kein Mitgliedschaftsbeleg“.

Es gibt **keine automatischen Mehrfachabrufe**. Der Server setzt `in_arbeit` nie zurück auf `offen`, und der Haupt-PC wiederholt nicht.

## 2 · Felder (Vorschlag, Typen für 00)

| Feld | Typ | Regel |
| --- | --- | --- |
| `id` | uuid | vom Server |
| `query` | text | 3 bis 128 Zeichen, druckbar, ohne Rand-Leerzeichen (gleiche Regel wie `euler_rest._schranken`) |
| `query_norm` | text | `lower(query)`, für Deduplizierung |
| `angefragt_von` | uuid | Admin-Nutzer, serverseitig gesetzt |
| `bereich` | text | berechtigter Bereich der Anfrage (z. B. Markt), Grundlage für Dedup und Wiederverwendung |
| `angefragt_at` | timestamptz | Server |
| `gueltig_bis` | timestamptz | `angefragt_at + 15 min` |
| `status` | text (Enum, siehe 3) | Server bzw. Ergebnis des Haupt-PC |
| `uebernahme_token` | text | zufällig, vom Server bei der Übernahme erzeugt, nur für den Haupt-PC sichtbar |
| `uebernommen_at` | timestamptz | Server |
| `grund` | text | kurzer Code (`^[a-z0-9_]{1,40}$`), z. B. `halt`, `kontingent_erschoepft`, `schalter_aus` |
| `treffer` | jsonb | bei `ok`: Liste `[{"agency_id": "<Ziffern>", "name": "<Text>"}]`, 1 bis 25. **Bei jedem anderen Status einheitlich leere Liste `[]`** (nie `null`) |
| `has_more` | boolean | nur bei `ok`/`leer`, Pflicht |
| `messzeit` | timestamptz | **Messzeit = Uhrzeit des Haupt-PC direkt nach Eingang der Euler-Antwort**, vom Haupt-PC gemeldet. Das ist **keine Zeitangabe von Euler** und kein Zeitstempel aus der Antwort. Gespeichert nur, wenn gültig: mit Zeitzone, nicht vor `angefragt_at`, nicht nach `eingang_at`. Sonst leer, und das Ergebnis ist nicht wiederverwendbar. In der Ansicht sichtbar. |
| `eingang_at` | timestamptz | **Eingang** beim Server (Zeit des Ergebnis-POST), getrennt von der Messzeit |

**Nie gespeichert:** Kontakte, URLs, Anker-IDs (`tiktok_user_id`), Bilder, Rohantworten, Schlüssel, HTTP-Kopfzeilen, private Personen- oder Creator-Namen. **Treffer nur mit genau zwei Feldern:** Agentur-ID (Ziffern) und öffentliche Agenturbezeichnung. Der Server lehnt alles andere ab (409). **Keine Suchtexte in Protokollen.** Der Suchtext steht nur in der Auftragszeile, nie in Logs oder Ereignisprotokollen.

## 3 · Zustände

| Status | Endzustand | Bedeutung | Quelle (Zustand aus `suche_agenturen`) |
| --- | --- | --- | --- |
| `offen` | nein | wartet auf den Haupt-PC | Server |
| `in_arbeit` | nein | vom Haupt-PC übernommen | Server |
| `ok` | ja | Treffer vorhanden | `ok` |
| `leer` | ja | kein Treffer (**kein Freibeleg**) | `empty` |
| `abgelehnt` | ja | Euler 401/403, Halt gesetzt | `denied` |
| `limitiert` | ja | Euler 429, Halt gesetzt | `limited` |
| `unklar` | ja | Anfrage abgeschickt, Ausgang unbekannt (Timeout, Abbruch, Frist). **Kein neuer Abruf.** | `client_error` |
| `gesperrt` | ja | vor dem Netz abgewiesen, `grund` sagt warum (`halt`, `kontingent_erschoepft`, `schalter_aus`, `belegt`, `unverified_code` …) | `aus`, `gesperrt_*`, `unverified_code` |
| `fehler` | ja | fachlich unbrauchbare Antwort | `invalid`, `api_error`, `http_error`, `conflict` |
| `ungueltig` | ja | Suchtext verstößt gegen die Regeln | `invalid_query` bzw. Serverprüfung |
| `abgelaufen` | ja | `gueltig_bis` überschritten, nie übernommen | Server |

**Zulässige Gründe je Status (DIREKTPRUEFUNG-0545):**

| Status | `grund` (vom Haupt-PC) |
| --- | --- |
| `ok`, `leer` | leer (`null`) |
| `abgelehnt` | `zugang_abgelehnt` (Euler 401/403) |
| `limitiert` | `kontingent_euler` (Euler 429) |
| `unklar` | `ausgang_unklar`. **`uebernahme_frist` setzt nur der Server**, der Haupt-PC darf ihn nicht melden (409) |
| `gesperrt` | Sperrcode aus `euler_rest.SPERR_CODES` bzw. `aus` (z. B. `halt`, `kontingent_erschoepft`, `schalter_aus`) |
| `fehler` | `invalid`, `api_error`, `http_error`, `conflict` |
| `ungueltig` | `parameter_ungueltig` |
| `abgelaufen` | nur Server, leer |

Ein anderer Grund wird abgelehnt (409).

Ein **ungültiger Suchtext** wird schon beim Admin-Aufruf ohne Auftrag abgelehnt (`reason = parameter_ungueltig`), es wird nichts gespeichert. Der Status `ungueltig` bleibt nur für eine Meldung des Haupt-PC (`invalid_query`).

Erlaubte Übergänge: `offen → in_arbeit | abgelaufen`, `in_arbeit → <ein Endzustand>` und **einmalig `unklar → <Endzustand>`**, wenn ein verspätetes Ergebnis mit dem gültigen Übernahme-Token eintrifft, nachdem der Server die Übernahme nach 3 min auf `unklar` gesetzt hat. Dann ist der Abruf schon verbraucht, und das Ergebnis soll nicht verloren gehen. Danach ist die Zeile endgültig. Alles andere lehnt der Server ab.

**Zuordnung `client_error` → `unklar`:** Sie ist bewusst vorsichtig. `client_error` entsteht auch, wenn schon das Senden scheiterte. Weil der Haupt-PC das nach außen nicht sicher unterscheiden kann, gilt der vorsichtigere Endzustand.

## 4 · Fristen

- `gueltig_bis = angefragt_at + 15 min`. Danach übernimmt der Haupt-PC nicht mehr, der Server setzt `abgelaufen`.
- Eine Übernahme gilt 3 min. Kommt in dieser Zeit kein Ergebnis, setzt der Server **`unklar` mit `grund = uebernahme_frist`** (nicht `offen`), weil die Anfrage schon abgeschickt sein kann. Am Grund ist erkennbar, dass der Server die Frist gesetzt hat und nicht der Haupt-PC.
- Abgeholt wird im regulären Lauf des Haupt-PC (heute alle 5 min), höchstens **3 Anfragen je Lauf**, älteste zuerst.
- **Aufbewahrung (UI-0514, DIREKTPRUEFUNG-0545):** Gelöscht wird **spätestens 30 Tage nach `angefragt_at`**, also bei einem Alter ab genau 30 Tagen, die ganze Zeile samt Treffern. Das geschieht **automatisch auf zwei Wegen**:
  1. **Zeitgesteuerter Serverlauf (Pflicht, greift ohne jede Nutzung):** alle 6 h (`LOESCH_TAKT`). Er löscht ab einem Alter von **29 Tagen 11 Stunden** (`LOESCH_SCHWELLE` = 30 Tage − 2 Takte − 1 h Puffer). So bleibt die Grenze von 30 Tagen auch dann eingehalten, wenn ein Lauf ausfällt und der nächste erst einen Takt später kommt. **Überwachung:** Liegt der letzte erfolgreiche Lauf mehr als zwei Takte (12 h) zurück, zeigen Admin-Ansicht bzw. Health eine Warnung, denn dann ist der Vorlauf aufgebraucht. Nur als Entwurf, ein produktiver Zeitplan ist nicht angelegt.
  2. **Zusätzlich bei jeder Operation:** Einträge ab genau 30 Tagen werden entfernt.
  Grenztests im Referenzmodell: Bei jeder Operation bleibt ein Eintrag mit 30 Tagen minus 1 s, einer mit genau 30 Tagen wird gelöscht. Beim Löschlauf bleibt ein Eintrag knapp unter der Schwelle, ab der Schwelle wird er gelöscht. Für jede Phase des Taktes, mit genau einem ausgefallenen Lauf und ohne jede andere Operation, ist der Eintrag spätestens nach 30 Tagen weg.
- **Quelle der Bezeichnung:** Übernommen wird nur das Feld `name` aus dem Euler-Agenturkatalog (öffentliche Agenturbezeichnung). Nicht übernommen werden `display_name`, `contact`, `website_url`, `recruitment_url`, `discord_url`, `tiktok_user_id`, Bilder oder private Namen.

## 5 · Sync-Endpunkte (gebaut von 00, Entwurf `prep/agentursuche-sync`, Bearer wie live-refresh: `LIVE_SYNC_BEARER` mit bestehendem Rückfall)

| Aufruf | Antwort | Regeln |
| --- | --- | --- |
| `GET /api/sync/agentursuche/offen?limit=n` | `{items:[{id, query, gueltig_bis}], count, uebersprungen?}` | nur `offen` und gültig, **höchstens 3, serverseitig erzwungen, auch wenn ein anderes Limit übergeben wird** (SCOUTDATUM-0552); `count == len(items)`. Optional `uebersprungen` = Anzahl unerwarteter Einträge, die der Server ausgelassen hat (nur Zahl, ohne Inhalt, reine Diagnose); der Haupt-PC wertet das Feld nicht aus. Zusätzlich sind höchstens 3 Aufträge gleichzeitig `in_arbeit` |
| `POST /api/sync/agentursuche/uebernahme {id}` | 200 `{code: 200, id, token}` bzw. 409 `{code: 409}` | atomar: nur `offen` und gültig → `in_arbeit`. Der Haupt-PC hält an, wenn `id` abweicht oder `token` fehlt |
| `POST /api/sync/agentursuche/ergebnis {id, token, status, grund?, treffer?, has_more?, messzeit?}` | 200 `{code: 200}` bzw. 409 `{code: 409}` | streng ohne Zusatzfelder. Nur bei `in_arbeit`, oder einmalig bei `unklar` durch Fristablauf der Übernahme, jeweils mit passendem Token. **Idempotent:** gleicher Token und gleicher Inhalt ergibt 200, abweichender Inhalt 409. Ein ungültiger Körper ergibt 409 (keine Endloswiederholung), Nicht-JSON 400, über 40 KB 413. Der Haupt-PC sendet UTF-8 (ohne ASCII-Escapes, volle gültige Liste ca. 27 KB) und kürzt im Ausnahmefall die Trefferliste von hinten bis unter 40.000 Byte, dann `has_more = true`. **413 gilt beim Haupt-PC nicht als endgültiger Konflikt**: Das Ergebnis bleibt im Spool und wird nie verworfen. `messzeit` immer mit Zeitzone (ISO 8601 mit Offset) |
| `POST /api/sync/agentursuche/zustand {zugang, grund?, zeit}` | 200 `{code: 200}` bzw. 409 `{code: 409}` | **Nötig**, damit die Ansicht einen Halt des Euler-Zugangs erkennbar zeigt. `zugang ∈ {bereit, halt, kontingent_erschoepft}`. `grund` (`^[a-z0-9_]{1,40}$`) nur bei `halt`/`kontingent_erschoepft`. `zeit` ist die Uhrzeit des Haupt-PC mit Zeitzone (ISO 8601 mit Offset, ohne Zone 409; höchstens 5 min in der Zukunft). Liefert die Uhr keine Zone, nimmt der Haupt-PC die UTC-Zeit. Ein älterer Zustand überschreibt keinen neueren. RPC `euler_agentursuche_zugang_melden(text, text, timestamptz)`, nur service_role. Die Admin-Antworten tragen `zugang: {zugang, grund, zeit, eingang_at}` bzw. `null` neben `auftrag` und `warnung`. Ohne Auftrag liest die Ansicht den Stand über die Admin-RPC `euler_agentursuche_zugang_ansicht()` → `{zugang, grund, zeit, eingang_at}` bzw. `null` (nie gemeldet); ohne Admin-Recht Fehler 42501 (nur Admins, Portalpause wie die anderen, kein Bereich nötig). Am Laufende nur den letzten neuen Zugangsbefund mit seiner Beobachtungszeit melden. Nur eine erfolgreiche Suche (auch ohne Treffer) belegt bereit. Leerlauf, reine Nachmeldungen und unbrauchbare Anfragen erhalten den bisherigen Stand. Bei Schalter AUS keine Meldung. |

Der Server prüft die Ergebnisfelder gegen Abschnitt 2 und verwirft alles andere: keine Zusatzfelder, `treffer` höchstens 25, `agency_id` nur Ziffern und **ohne Doppelte** (doppelte `agency_id` → 409, im SQL und in der Route gleich), `name` 1 bis 256 druckbare Zeichen.

**HTTP-Adapter am Haupt-PC:** `tools/euler_agentursuche_sync.py` (`SyncServer`, Schalter `SYNC_AKTIV = False`).
- **Zugang:** Bearer nur aus der Umgebung (`LIVE_SYNC_BEARER`, sonst `BACKSTAGE_SYNC_BEARER`), nie gespeichert oder ausgegeben. Ziel ist der Ursprung aus `LIVE_SYNC_URL`, nur https.
- **Grenzen:** keine Weiterleitung, Zeitlimit 15 s, höchstens 256 KB Antwort.
- **Antworten:** 200 ergibt das JSON-Objekt. 409, 400 und 413 ergeben `{code: 409}`. Alles andere wirft `SyncFehler("sync_<grund>")` ohne Inhalt.

**Zuordnung `gesperrt_parameter_ungueltig`:** Ein Parameterfehler aus `euler_rest` ist kein Sperrgrund. Der Haupt-PC meldet ihn als `ungueltig`/`parameter_ungueltig`. Jeder Code aus `euler_rest.SPERR_CODES` ergibt so einen vom Server zulässigen Grund (Test `Konsistenz00`).

## 6 · Admin-Anfrage und Deduplizierung

- **Rolle und Markt prüft der Server (DIREKTPRUEFUNG-0545):** Anfragen und sehen darf nur, wer serverseitig die Rolle Admin hat **und** für den `bereich` (Markt) berechtigt ist. Die Berechtigung kommt aus der Sitzung, nie aus dem Request.
- **Admin-Antwort:** Der Auftrag hat genau die Felder `id, status, grund, treffer, has_more, messzeit, angefragt_at, bereich, hinweis`. Daneben, nicht im Auftrag, steht `warnung` (`loeschlauf_ueberfaellig` oder `null`). Die Ansicht muss sie sichtbar anzeigen: „Löschlauf überfällig, die 30-Tage-Löschung ist nicht mehr gesichert.“ **Kein Übernahme-Token, keine internen Auftragsobjekte**, kein `query_norm`, keine Übernahme- oder Verlaufsdaten.
- **Deduplizierung:** Gleicher `query_norm` im selben berechtigten Bereich mit Status `offen` oder `in_arbeit` gibt die bestehende Zeile zurück, es entsteht keine neue.
- **Wiederverwendung (UI-0514, DIREKTPRUEFUNG-0545):** **nur** `ok` und `leer` **mit gültiger Messzeit**, Alter ab Messzeit **unter 24 h**, bei gleicher normalisierter Suche **im selben berechtigten Bereich** (Feld `bereich`, z. B. Markt). Die Messzeit wird sichtbar angezeigt. Andere Endzustände (`unklar`, `fehler`, `abgelehnt`, `limitiert`, `gesperrt` …) werden nie wiederverwendet.
- Höchstens 5 offene Anfragen je Admin.
- Nach `unklar`, `abgelehnt` oder `limitiert` bietet die Ansicht **keinen** „Erneut versuchen“-Knopf an, solange der Haupt-PC `zugang = halt` meldet.
- **Neuanfrage (abgestimmt Oberchat/00, 23.12.):** Eine Neuanfrage entsteht nur durch einen **neuen Admin-Klick**. Sie ist ein neuer Auftrag mit neuer `id`, bekommt bei der Übernahme einen neuen Token und läuft durch die normale Budgetbuchung am Haupt-PC. Der alte Auftrag zur selben Suche muss vorher in einem Endzustand sein. Solange er `offen` oder `in_arbeit` ist, liefert ein neuer Klick den alten Auftrag zurück. Es gibt **keinen automatischen zweiten Versuch**. Der Server setzt nie zurück auf `offen` und legt nie selbst einen Auftrag an.
- **Verspätetes Ergebnis:** Es gilt nur für den Auftrag, zu dem der Token gehört. Ein Ergebnis mit dem alten Token ändert einen neuen Auftrag nie (409).

## 7 · Anzeige (Pflichttexte)

- Treffer: „Katalogtreffer (Euler), kein Beleg für eine Mitgliedschaft. Maßgeblich bleibt Backstage.“ (Feld `hinweis` wörtlich, ergänzt um „Daraus folgt keine Freigabe und keine Aktivierung.“) Namen **als Text** ausgeben (kein HTML, keine Verlinkung), dazu die Messzeit `messzeit`.
- Aus Treffern folgt **keine** Freigabe, Agenturprüfung oder externe Aktivierung.
- Ist `has_more` wahr: „Weitere Treffer vorhanden, Suche verfeinern.“
- Bei `leer`: „Kein Katalogtreffer. Das belegt nicht, dass keine Agentur besteht.“
- Bei Zugang `halt`: „Euler-Zugang gestoppt (Halt). Keine Abfragen, bis ein Mensch den Halt am Haupt-PC prüft.“

## 7a · Referenzmodell und Vertragstests

`tools/euler_agentursuche_vertrag.py` (Klasse `Warteschlange`, inkl. UI-0514: `bereinigen`, Wiederverwendung, Trefferprüfung) bildet die Zustände, Übergänge, Fristen, Deduplizierung und Token-Regeln dieses Vertrags als reine Zustandslogik ab, ohne Netz und ohne Datenbank. `tools/test_euler_agentursuche_vertrag.py` enthält die Vertragstests, darunter: Übernahmefrist ergibt `unklar`/`uebernahme_frist`, nie zurück auf `offen`, ein verspätetes Ergebnis wird einmalig mit gültigem Token übernommen, eine Neuanfrage nur nach Endzustand und mit neuem Token, das alte Token ändert den neuen Auftrag nicht, kein automatischer zweiter Versuch. Server und Migration (00) müssen sich so verhalten.

**Migration:** Für den Server ist eine Migration nötig (Tabelle mit den Feldern aus Abschnitt 2 inklusive `bereich`, `messzeit`, `eingang_at`). Die Nummer vergibt 00. Angelegt oder eingespielt ist nichts.

**Stand der Freigabe (DIREKTPRUEFUNG-0545):** Die Bauleitung hat dem Konzept als **Entwicklungsgrundlage** zugestimmt. Das ist eine **Arbeitsberechtigung** für Entwurf und lokale Tests, **keine technische Freigabe**: keine Aktivierung, keine neue Rechtevergabe, keine zusätzlichen externen Abfragen.

## 8 · Lokaler Entwurf (Zustimmung Bauleitung SCOUTDATUM-0552, Grundlage für die lokale Umsetzung)

**Serverseite:** `supabase/entwurf/0090_euler_agentursuche_ENTWURF.sql` mit Rückweg `supabase/entwurf/0090_rueckweg_ENTWURF.sql`. Die Nummer 0090 hat 00 reserviert. Die Dateien liegen bewusst nicht in `supabase/migrations/`, damit `supabase db push` sie nicht einspielt. **Nicht eingespielt.** Lokale DB-Tests: `node --test tests/euler-agentursuche-0090-db.test.mjs` (PGlite).

- **Admin (authenticated):** `euler_agentursuche_anfragen(query, bereich)`, `euler_agentursuche_ansicht(id)`, `euler_agentursuche_loeschlauf_ueberfaellig()`. Die Antwort läuft immer über die festen Ausgabefelder, auch direkt nach dem Anlegen.
- **Haupt-PC (service_role):** `euler_agentursuche_offen(p_limit)` liefert höchstens 3 Aufträge, auch wenn ein anderes Limit übergeben wird. Dazu `euler_agentursuche_uebernahme(id)` (höchstens 3 gleichzeitig `in_arbeit`), `euler_agentursuche_ergebnis(...)` und `euler_agentursuche_loeschlauf()`.
- **Bereinigung ohne Zugriff:** Der Löschlauf ist als Funktion angelegt, der Zeitplan (pg_cron alle 6 h) steht nur als Kommentar im Entwurf.
- **Marktberechtigung:** Sie kommt aus der Tabelle `euler_agentursuche_berechtigung` (Admin und Bereich). Sie zu befüllen wäre eine Rechtevergabe und ist **nicht** Teil des Entwurfs.

**Haupt-PC-Modul:** `tools/euler_agentursuche_haupt_pc.py` mit dem Schalter `AGENTURSUCHE_AKTIV = False`, zusätzlich gilt `KATALOGE_AKTIV`. Tests: `tools/test_euler_agentursuche_haupt_pc.py`.

- **Ablauf je Lauf:** Zuerst werden offene Meldungen aus dem Spool erneut **gemeldet**, nie erneut abgefragt. Dann kommen höchstens 3 Aufträge an die Reihe, je Auftrag Übernahme, genau eine Suche, Spool und Meldung. Nach einem Halt-Zustand (`abgelehnt`, `limitiert`, `unklar`, `gesperrt`) folgen in diesem Lauf keine weiteren Aufträge.
- **Zuordnung:** Die Zustände aus `suche_agenturen` werden auf Status und Grund laut Tabelle in Abschnitt 3 abgebildet. Unbekannte Zustände gelten als `unklar`/`ausgang_unklar`.
- **Messzeit:** Sie wird nur bei `ok`/`leer` gesetzt, mit der Zeit direkt nach der Antwort.
- **Spool:** Er ist eine lokale Datei, atomar geschrieben. Ist er unlesbar, ist der Lauf blockiert. Er enthält keine Suchtexte, enthält aber den Übernahme-Token für die Wiederholung der Meldung.
- **Server-Zugang:** Er wird hereingereicht (`offen`, `uebernahme`, `ergebnis`). Die konkreten Sync-Endpunkte entwirft 00.

### Ursprüngliche Beschreibung

Ein kleines Modul ruft im bestehenden Lauf auf: offen holen, dann **je Anfrage nacheinander** übernehmen und sofort einmal `suche_agenturen` mit einem Client je Lauf, Ergebnis mit Token melden und den Zugangszustand melden. Schlägt das Melden fehl, wiederholt das Modul nur das **Melden** mit demselben Token und Inhalt, nie die Abfrage bei Euler. Der Schalter bleibt AUS, bis Nesip direkt Ja sagt.
