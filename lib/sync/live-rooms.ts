// LIVE-Raster-Sync · Team-Kennzeichnung + Ingest + Alarme.
// Wird von POST /api/sync/live-rooms aufgerufen (service_role).
//
// Ablauf
//   1. is_team serverseitig bestimmen (Portal-Creator + Backstage-Pool), der
//      Wert des Dienstes wird ignoriert.
//   2. public.live_ingest(p) schreibt alles in EINER Transaktion, idempotent,
//      aeltere Meldungen ueberschreiben neuere nicht (Migration 0068).
//   3. Alarme: nur wenn Nesip sie aktiviert hat (live_alert_settings.armed_at),
//      nur frisch als einladbar gepruefte Masterlisten-Creator, nur bestaetigte
//      Geschenke markierter Supporter direkt an den Host ab Aktivierung.
//      Eindeutiger Schluessel Markt+Creator+Raum+Start (Datenbank-Constraint).
//      Neuer Support ohne frische Pruefung → Pruef-Anforderung statt Alarm.
//   4. Antwort enthaelt offene Pruef-Anforderungen fuer den Dienst.
// Keine Nachrichten, keine Einladungen.

import { createClient as createSrClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeAudit } from "@/lib/audit/log";
import { buildEventsByRoom, loadLiveData, selectInput, toLiveEvents, isMissingRelation } from "@/lib/live/data";
import { BOARD_CHECK_TTL_MS, BOARD_ROOM_TTL_MS, CHECK_BLOCK, CHECK_HOUR_CAP, CHECK_TTL_MS, MARKETS, UNBEANTWORTET_MIT_PROTOKOLL_MS, anforderbar, istFreiKandidat, istNeu, planCheckRequests, select, signals, type CheckCandidate } from "@/lib/live/selection";
import { normalizeLiveHandle, sourceState } from "@/lib/live/view";

import { collectStarts, type StartReply } from "@/lib/scout/start-sync";

export interface LivePayload {
  rooms: Record<string, unknown>[];
  metrics: Record<string, unknown>[];
  events: Record<string, unknown>[];
  checks: Record<string, unknown>[];
  health: Record<string, unknown>[];
  team: {
    market: string;
    scraped_at: string;
    live_count?: number | null;
    live_total?: number | null;
    live_now: {
      handle: string; diamonds?: number | null; room_id?: string;
      started_at?: string; viewers_now?: number; viewers_total?: number;
      viewers_avg?: number; views_total?: number; likes_total?: number; duration_seconds?: number;
      viewers_total_est?: number; viewers_avg_est?: number;
    }[];
  }[];
  // 0078: belegte Profildaten aus der Masterliste (optional)
  profiles?: Record<string, unknown>[];
  // 0079: exakter Tageswert je Markt (optional, hoechstens DE und FR)
  day_value?: { market: string; diamonds: number; source_at: string; scraped_at: string; day_start: string; source?: string; metrics?: Record<string, unknown> }[];
  // 0081: Backstage-Extras je Markt (optional, hoechstens DE und FR)
  backstage_extra?: ({ market: string; scraped_at: string } & Record<string, unknown>)[];
  // 0081 Teil 2: vollstaendige Lead-Liste (optional, hoechstens DE und FR je Lieferung)
  leads?: { market: string; scraped_at: string; full?: boolean; items: Record<string, unknown>[] }[];
}

const TEAM_HANDLE_RE = /^[a-z0-9._]{1,64}$/;

// Backstage-Handles normalisieren, ungueltige verwerfen, Dubletten zusammenfassen.
function cleanTeam(team: LivePayload["team"]): { rows: LivePayload["team"]; dropped: number } {
  let dropped = 0;
  const rows = team.map((t) => {
    const seen = new Map<string, typeof t.live_now[number]>();
    const handles = new Map<string, number>();
    const rooms = new Map<string, number>();
    for (const e of t.live_now) {
      const h = normalizeLiveHandle(e.handle);
      handles.set(h, (handles.get(h) ?? 0) + 1);
      if (e.room_id) rooms.set(e.room_id, (rooms.get(e.room_id) ?? 0) + 1);
    }
    for (const e of t.live_now) {
      const h = normalizeLiveHandle(e.handle);
      if (!TEAM_HANDLE_RE.test(h)) {
        dropped++;
        continue;
      }
      // Meine Creator 1.4: Raum-ID unveraendert als Text weitergeben
      if (seen.has(h)) continue;
      const item: typeof t.live_now[number] = { handle: h, diamonds: e.diamonds ?? null };
      if (typeof e.room_id === "string" && /^[1-9][0-9]{0,19}$/.test(e.room_id)) {
        item.room_id = e.room_id;
        // Nur eindeutige Sitzungen in diesem Markt und Abruf. Keine Schaetzung aus der ersten Sichtung.
        if (handles.get(h) === 1 && rooms.get(e.room_id) === 1) {
          if (e.started_at && Date.parse(e.started_at) <= Date.parse(t.scraped_at)) item.started_at = e.started_at;
          if (typeof e.viewers_avg === "number" && Number.isFinite(e.viewers_avg) && e.viewers_avg >= 0)
            item.viewers_avg = e.viewers_avg;
          // Hotfix 7.1.9: Schaetzwerte unveraendert weitergeben (nie als Messwert)
          for (const key of ["viewers_total_est", "viewers_avg_est"] as const) {
            const v = e[key];
            if (typeof v === "number" && Number.isFinite(v) && v >= 0) item[key] = v;
          }
          for (const key of ["viewers_now", "viewers_total", "views_total", "likes_total", "duration_seconds"] as const) {
            const n = e[key];
            if (typeof n === "number" && Number.isSafeInteger(n) && n >= 0) item[key] = n;
          }
        }
      }
      seen.set(h, item);
    }
    return { ...t, live_now: [...seen.values()] };
  });
  return { rows, dropped };
}

export interface LiveSyncResult {
  ok: boolean;
  written: Record<string, number>;
  alerts_armed: boolean;
  alerts_created: number;
  checks_requested: number;
  live_start_de?: StartReply;
  pending_checks: { market: string; room_id: string; handle: string; sec_uid: string | null; requested_at: string }[];
}

export class LiveMigrationMissing extends Error {}

function srClient(): SupabaseClient {
  return createSrClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

// Eigene Creator: Portal-Profile mit Rolle creator und Handles aus dem
// Backstage-Pool der letzten zwei Monate (creator_monthly_metrics).
async function teamHandles(sb: SupabaseClient, handles: string[], now: number): Promise<Set<string>> {
  const team = new Set<string>();
  if (handles.length === 0) return team;
  const d = new Date(now);
  const from = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
  // Hotfix 20.12.2026: zusaetzlich die Handles aus der Backstage-Teamliste
  // ("Jetzt LIVE", live_team_backstage) der letzten 24 h. Mehr Team-Handles heisst
  // nur: weniger Scouting-Kandidaten (sicherer Fehler), nie ein eigener Creator im Scouting.
  const since = new Date(now - 24 * 60 * 60_000).toISOString();
  // Update 3: Creator-Bestand aus Backstage (creator_backstage_meta, DE+FR, taeglicher Abgleich)
  // als weitere Teamquelle. live_team_backstage schreibt der Jetzt-LIVE-Leser (geplante Aufgabe "JetztLive-Team",
  // alle 10 Min.; Stand 24.12.2026 laut Aufgabe und Laufprotokoll), nicht mehr der Raster.
  const [profiles, pool, teamLive, roster] = await Promise.all([
    sb.from("profiles").select("tiktok_handle_normalized").eq("role", "creator").in("tiktok_handle_normalized", handles),
    sb.from("creator_monthly_metrics").select("tiktok_handle_normalized").gte("month", from).in("tiktok_handle_normalized", handles),
    sb.from("live_team_backstage").select("live_now").gte("scraped_at", since).limit(1000),
    sb.from("creator_backstage_meta").select("tiktok_handle_normalized").in("tiktok_handle_normalized", handles),
  ]);
  if (profiles.error || pool.error || teamLive.error || roster.error) {
    // Ohne sichere Team-Zuordnung lieber abbrechen, als eigene Creator im
    // Scouting zu zeigen.
    throw new Error("team lookup failed");
  }
  for (const r of [...(profiles.data ?? []), ...(pool.data ?? []), ...(roster.data ?? [])] as { tiktok_handle_normalized: string | null }[]) {
    if (r.tiktok_handle_normalized) team.add(r.tiktok_handle_normalized);
  }
  for (const row of (teamLive.data ?? []) as { live_now: unknown }[]) {
    if (!Array.isArray(row.live_now)) continue;
    for (const e of row.live_now as { handle?: unknown }[]) {
      const h = typeof e?.handle === "string" ? normalizeLiveHandle(e.handle) : "";
      if (h) team.add(h);
    }
  }
  return team;
}

async function computeAlerts(sb: SupabaseClient, now: number): Promise<{ armed: boolean; created: number; requested: number; needs: Set<string> }> {
  const data = await loadLiveData(sb, now);
  const needs = new Set<string>(); // Hotfix 7.1.6: Raeume, die fuer einen Alarm eine Nachpruefung brauchen
  if (!data.connected || data.armedAt === null) return { armed: data.armedAt !== null, created: 0, requested: 0, needs };
  // Hotfix 7.1.10 (Pruefer B): wie buildBoard nur Raeume mit sec_uid als Host-Empfaenger
  const hostKeyByRoom = new Map(data.rooms.filter((r) => !!r.row.creator_id).map((r) => [`${r.market}:${r.room}`, r.id]));
  const events = toLiveEvents(data.events, hostKeyByRoom);
  const watch = new Set(events.map((e) => e.sender));
  const byRoom = buildEventsByRoom(events);
  let created = 0;
  const requested = 0; // Hotfix 7.1.6: Alarm-Pfad fordert keine Pruefungen mehr an
  for (const m of MARKETS) {
    const res = select(selectInput(data, m, now));
    // nur Raeume mit sec_uid: ohne stabile Identitaet keine Pruefung, kein Alarm
    // Hotfix 7.1.3: Alarm-Pruefanforderungen wie Auto-Auftraege nur fuer frische Sichtungen (6 Min.)
    const candidates = [...res.scout, ...res.pending].filter((s) => s.row.creator_id && s.at <= now && now - s.at <= BOARD_ROOM_TTL_MS);
    for (const s of candidates) {
      const roomEvents = byRoom.get(`${s.market}:${s.room}`);
      if (!roomEvents) continue;
      const checked = "checked" in s && typeof s.checked === "number" ? s.checked : undefined;
      const sig = signals({ id: s.id, market: s.market, room: s.room, start: s.start, checked }, roomEvents, watch, now, data.armedAt);
      if (sig.alertKey) {
        // C2: Bestätigtes Host-Geschenk und eine der drei Quellen am selben Raum.
        if (!istFreiKandidat(s, "zoe")) continue;
        // Trigger exakt wie signals(): nur Echtzeit-Geschenke an den Host ab Aktivierung
        // Alarm schreibt nur die Datenbank-Funktion unter der sec_uid-Sperre;
        // sie prueft alle Bedingungen erneut, Schluessel Markt+sec_uid+Raum.
        if (!sig.triggerEventId) continue;
        const { data: ok, error } = await sb.rpc("live_raise_alert", {
          p_market: s.market,
          p_creator_id: s.row.creator_id,
          p_room_id: s.room,
          p_event_id: sig.triggerEventId,
        });
        if (!error && ok === true) created++;
      } else if (sig.needsCheck && s.row.creator_id) {
        needs.add(`${s.market}|${s.row.creator_id}|${s.room}`);
      }
      // Hotfix 7.1.6 (Codex-P1/P2): Der Alarm-Pfad schreibt KEINE eigenen Pruefauftraege mehr.
      // Ein Raum, der fuer einen Alarm eine Pruefung braucht, ist ein frisch LIVE gesichteter Kandidat
      // und wird im selben Sync von autoRequestChecks angefordert - mit demselben Stunden- und
      // 10-Min.-Budget, verdeckten Versuchen, FR-Abstand und atomarem Update. So gibt es nur EINEN Weg.
    }
  }
  return { armed: true, created, requested, needs };
}

// FR (Update 3, Freigabe Nesip 20.12.2026: FR-Pruefer ueber fr_check): gleiche Regeln je Markt,
// Block 30, zusaetzlich hoechstens ein FR-Block je 10 Minuten (= hoechstens 6 Bloecke je Stunde).
// Abschalten ohne Deploy: ZOE_AUTO_CHECK_FR=0 (DE weiter ZOE_AUTO_CHECK_DE=0).
// Bekannte Grenze (Codex-P2, wie bei DE): Abstandspruefung, Zaehlen und Setzen sind getrennt.
// Es gibt nur einen Sync-Dienst; bei zwei gleichzeitigen Syncs kann einmalig ein Block mehr
// entstehen. Der Pruefer am Haupt-PC (fr_check) begrenzt zusaetzlich selbst.
// 0087 (C10, Freigabe Oberchat 23.12.2026): Blockfenster 9 statt 10 Min., gleich live_check_attempt().
// Bei Feed-POSTs im 5-Min.-Takt fiel der naechste Block sonst um Sekunden ins alte Fenster (15-Min.-Takt,
// ca. 120/h statt 180/h). Das Stundenbudget (CHECK_HOUR_CAP) begrenzt weiter auf 180 je Stunde.
export const FR_BLOCK_GAP_MS = 9 * 60_000;
// Hotfix 7.1.1 (Befund 02, 22.12.2026): Auch DE hoechstens ein Block je 10 Min. Vorher entstanden
// im 5-Min-Sync vier Bloecke in 20 Min. (Stundenbudget voll), danach 40 Min. nichts. Der
// Pruefdienst laeuft alle 10 Min., Auftraege galten nur 5 Min.: Er bekam oft 0 Auftraege und
// nur 30-60 von 120 je Stunde wurden geprueft.
export const BLOCK_GAP_MS = FR_BLOCK_GAP_MS;
// Offene Auftraege bleiben so lange in pending_checks, bis der Pruefdienst (alle 10 Min.)
// sie sicher einmal sieht; schon gepruefte (Ergebnis nach dem Auftrag) fallen vorher heraus.
export const PENDING_WINDOW_MS = 15 * 60_000;
// Abfrage der Ergebnisse in Stapeln (URL-Laenge) mit Obergrenze je Stapel
export const OPEN_CHECK_BATCH = 25;
export const OPEN_CHECK_ROWS = 1000;
// Hotfix 7.1.3: pending_checks je Markt hoechstens 50 (vorher 50 gesamt); Abruf bis 200 Zeilen
// (DE hoechstens ca. 60 je 15 Min., FR deutlich weniger)
export const OPEN_CHECK_PER_MARKET = 50;
export const OPEN_CHECK_FETCH = 200;
// ZOE 1.6 (PRIORITAET_START 2): Pruefauftraege fuer Masterlisten-Profile, die frisch
// LIVE sind, aber keine frische Pruefung haben. Einmal je Raum (nur solange
// check_requested_at leer ist, atomar per Filter im UPDATE), nur DE, Durchsatz des
// Pruefdienstes (planCheckRequests). Abschalten ohne Deploy: ZOE_AUTO_CHECK_DE=0.
// Bekannte Grenzen (Codex 20.12.): Zaehlen und Setzen sind getrennt; bei zwei
// gleichzeitigen Syncs kann das Stundenbudget einmalig um bis zu einen Block
// ueberschritten werden (es gibt nur einen Dienst im 5-min-Takt; der Pruefdienst
// begrenzt zusaetzlich selbst). Alarm-Pruefanforderungen (computeAlerts, nur bei
// scharfen Alarmen) laufen wie bisher getrennt, zaehlen aber ins Stundenbudget.
async function autoRequestChecks(sb: SupabaseClient, now: number, needs: Set<string> = new Set()): Promise<number> {
  const markets = (["DE", "FR"] as const).filter((m) => process.env[`ZOE_AUTO_CHECK_${m}`] !== "0");
  if (!markets.length) return 0;
  const data = await loadLiveData(sb, now);
  if (!data.connected || data.problem) return 0;
  let requested = 0;
  for (const m of markets) requested += await autoRequestChecksMarket(sb, data, m, now, needs);
  return requested;
}

async function autoRequestChecksMarket(
  sb: SupabaseClient,
  data: Awaited<ReturnType<typeof loadLiveData>>,
  market: "DE" | "FR",
  now: number,
  needs: Set<string> = new Set(),
): Promise<number> {
  // Paket 1.7 (Abgleich): keine Auftraege, solange die Quelle nicht "ok" ist
  // (ausserhalb Fenster, blockiert, veraltet) - keine automatische Wiederholung
  // Hotfix 7.1.10 (Pruefer B P1): ohne gesunden Scout-Feed keine Feed-Auftraege, aber Alarm-Nachpruefungen
  // (Raeume aus der Raumverbindung) haengen nicht am Feed
  const feedOk = sourceState(data.health, "scout_feed", market, now, BOARD_ROOM_TTL_MS) === "ok";
  if (!feedOk && !needs.size) return 0;
  // Hotfix 7.1.1: Dienst alle 10 Minuten, rollierend hoechstens 30 Auftraege je
  // Blockfenster (9 Min., 0087) (Codex-P2: einzelne Alarm-Anforderungen aus computeAlerts sperren so nicht alle
  // Auto-Bloecke, sie zaehlen nur mit). Ohne sicheren Lesewert keine neuen Auftraege.
  // FREIPRUEFUNG FR (27.12.2026, 03+21): FR jetzt wie DE rollierend. Vorher setzte FR nach einem Block
  // 9 Min. gar keine Auftraege; Raeume aus dem Feed dazwischen bekamen nie einen Auftrag (Beleg 27.12.:
  // FR-Bloecke nur 18-21, 73-83 neue FR-Raeume je Stunde ohne Pruefung). Grenzen unveraendert:
  // 30 je Blockfenster, CHECK_HOUR_CAP je Stunde, der Pruefdienst prueft weiter hoechstens einen Block je Lauf.
  const { count: recent, error: recentError } = await sb
    .from("live_rooms")
    .select("room_id", { count: "exact", head: true })
    .eq("market", market)
    .gte("check_requested_at", new Date(now - BLOCK_GAP_MS).toISOString());
  if (recentError || typeof recent !== "number") return 0;
  const blockLeft = Math.max(0, CHECK_BLOCK - recent);
  if (!blockLeft) return 0;
  const input = selectInput(data, market, now);
  const res = select(input);
  // Dieselbe raumgenaue Pruefung wie im Board, nur fuer die Reihenfolge.
  // Die untenstehende strenge Sichtungsfrist bleibt unveraendert.
  const confirmed = new Map(select({ ...input, checkTTL: BOARD_CHECK_TTL_MS }).scout
    .map(s => [s.id, s.room] as const));
  // Hotfix 7.1.6 (Codex-P1): Alarm-Raeume koennen noch in "scout" liegen (frisch frei geprueft), brauchen
  // aber nach einem Geschenk eine Nachpruefung; sie kommen mit Kennzeichen alarm in denselben Plan
  const alarmKey = (s: { market: string; room: string; row: { creator_id: string | null } }) => `${s.market}|${s.row.creator_id}|${s.room}`;
  const pool = [...res.pending, ...res.scout].filter((s) => needs.has(alarmKey(s)) || (feedOk && res.pending.includes(s)));
  // DE/FR-Prüfdienst hält 30 Minuten Abstand je Handle. Ein Auftrag lebt
  // nur 15 Minuten. Keine Plätze für Erneuerungen verwenden, die schon vor
  // der frühestmöglichen Abholung verfallen. Bei der nächsten Sichtung neu
  // bewerten. Erstanfragen, Alarme, Wiederholungen und manuelle Wünsche bleiben gleich.
  const dienstAbstand = 30 * 60_000;
  const zuFrueh = new Set((data.dienstZeiten ?? []).filter(c => c.market === market &&
    c.room && c.at <= now && now - c.at + PENDING_WINDOW_MS < dienstAbstand)
    .map(c => JSON.stringify([c.id, c.room])));
  const pending: CheckCandidate[] = pool
    // Codex-P2 (Update 3): Masterzugehoerigkeit am Raum im Zielmarkt pruefen. data.master ist
    // marktuebergreifend; eine DE-Masterkennung darf keinen FR-Raum ohne in_master freischalten.
    .filter((s) => s.row.creator_id && (s.row.in_master === true || istNeu(s)) && s.row.market === market)
    // Codex-P2 (Hotfix 7.1.3): neue Pruefauftraege nur fuer frische Sichtungen (6 Min.); die
    // 15-Min.-Frist der FR-Suche gilt nur fuer die Anzeige, nicht fuer neue Auftraege
    .filter((s) => s.at <= now && now - s.at <= BOARD_ROOM_TTL_MS)
    .map((s) => ({
      id: s.id, market: s.market, room: s.room, handle: s.row.handle, at: s.at,
      neu: s.row.in_master !== true,
      retainFree: s.row.in_master === true && confirmed.get(s.id) === s.room,
      requestedAt: s.row.check_requested_at ? Date.parse(s.row.check_requested_at) : null,
      requestedRaw: s.row.check_requested_at ?? null,
      // Hotfix 7.1.6: juengstes Ergebnis fuer diesen Creator in diesem Raum (beliebiges Ergebnis)
      checkedAt: letztesErgebnis(data, market, s.id, s.room),
      ...(needs.has(alarmKey(s)) ? { alarm: true } : {}),
    }))
    .filter(c => c.alarm || !zuFrueh.has(JSON.stringify([c.id, c.room])) || anforderbar(c, now) !== "zyklus");
  const hourAgo = new Date(now - 3600_000).toISOString();
  const { count, error: countError } = await sb
    .from("live_rooms")
    .select("room_id", { count: "exact", head: true })
    .eq("market", market)
    .gte("check_requested_at", hourAgo);
  if (countError || typeof count !== "number") return 0; // ohne sicheren Zaehler keine neuen Auftraege
  // Hotfix 7.1.6: Erneuerungen ueberschreiben Zeitstempel aus der letzten Stunde; die dadurch
  // verdeckten Versuche werden aufgeschlagen, damit alle Versuche im Stundenbudget bleiben
  // Hotfix 7.1.7: unbeantwortete Erneuerungen erst nach 60 Min. -> der alte Auftrag liegt ausserhalb
  // der Stunde, es wird kein Versuch verdeckt (Budget exakt)
  const versucheStunde0 = count + verdeckteVersuche(data, market, now);
  // Hotfix 7.1.8 (0085): mit Versuchsprotokoll exakter Zaehler und Schreiben ueber live_check_attempt
  // (Budget, Block, Einmaligkeit und atomares Setzen in der Datenbank). Fehlt 0085: Weg wie 7.1.7.
  const proto = await attemptCounts(sb, market, now);
  if (proto === "unlesbar") return 0; // Codex-P2: Rueckfall nur bei nachweislich fehlender Migration
  if (proto) {
    // Codex-P2 Uebergang: solange das Protokoll juenger als eine Stunde ist, fehlen fruehere Versuche;
    // dann zaehlen die Zeilen aus live_rooms ZUSAETZLICH (konservativ), und die Datenbank bekommt ein
    // entsprechend kleineres Stundenbudget. Danach zaehlt nur das Protokoll (exakt).
    // Codex-P2 R3: Auftraege ausserhalb des Protokolls (z. B. "Bestaetigen" ueber live_request_check)
    // zaehlen zusaetzlich; ein solcher Zeitstempel aus der letzten Stunde wird nie ueberschrieben.
    const { data: pr, error: prErr } = await sb
      .from("live_check_attempts")
      .select("room_id,creator_id,attempted_at")
      .eq("market", market)
      .gt("attempted_at", new Date(now - 3600_000).toISOString())
      .limit(OPEN_CHECK_ROWS);
    if (prErr || !Array.isArray(pr) || pr.length >= OPEN_CHECK_ROWS) return 0;
    const inProto = new Set((pr as { room_id: string; creator_id: string; attempted_at: string }[])
      .map((r) => `${r.room_id}|${r.creator_id}|${Date.parse(r.attempted_at)}`));
    const fremd = new Set<string>();
    for (const r of data.rooms) {
      const req = r.row.check_requested_at ? Date.parse(r.row.check_requested_at) : NaN;
      if (r.market !== market || !r.row.creator_id || !Number.isFinite(req) || req <= now - 3600_000 || req > now) continue;
      const key = `${r.room}|${r.row.creator_id}|${req}`;
      if (!inProto.has(key)) fremd.add(key);
    }
    const extra = proto.vollStunde ? 0 : versucheStunde0;
    const hour = proto.hour + extra + (proto.vollStunde ? fremd.size : 0);
    const capDb = Math.max(0, CHECK_HOUR_CAP - extra - (proto.vollStunde ? fremd.size : 0));
    const block = Math.max(0, Math.min(blockLeft, CHECK_BLOCK - proto.block));
    if (!block || !capDb) return 0;
    // Codex-P2 R2: bereits einmal wiederholte unbeantwortete Raeume vorab ausschliessen, damit sie keine
    // Plaetze im Plan belegen (die Datenbank wuerde sie mit retry_used ablehnen)
    const retryRooms = [...new Set(pending.filter((c) => anforderbar(c, now, UNBEANTWORTET_MIT_PROTOKOLL_MS) === "unbeantwortet").map((c) => c.room))];
    const used = new Set<string>();
    for (let i = 0; i < retryRooms.length; i += OPEN_CHECK_BATCH) {
      const { data: part, error } = await sb
        .from("live_check_attempts")
        .select("room_id,creator_id")
        .eq("market", market)
        .eq("kind", "unbeantwortet")
        .in("room_id", retryRooms.slice(i, i + OPEN_CHECK_BATCH))
        .limit(OPEN_CHECK_ROWS);
      if (error || !Array.isArray(part) || part.length >= OPEN_CHECK_ROWS) return 0; // ohne sicheren Lesewert keine Auftraege
      for (const r of part as { room_id: string; creator_id: string }[]) used.add(`${r.room_id}|${r.creator_id}`);
    }
    const planbar = pending.filter((c) => !(used.has(`${c.room}|${c.id}`) && anforderbar(c, now, UNBEANTWORTET_MIT_PROTOKOLL_MS) === "unbeantwortet") &&
      // Codex-P2 R4: fremde Auftraege der letzten Stunde vorab ausfiltern (belegen keine Planplaetze)
      !(c.requestedAt !== null && fremd.has(`${c.room}|${c.id}|${c.requestedAt}`)));
    // Nur bereits gültige Erstanfragen umsortieren. Keine alten Räume in den Plan
    // aufnehmen. Bei konkurrierenden Alarmen bleibt die bisherige Reihenfolge.
    if (feedOk && proto.vollStunde && pr.length === proto.hour && !planbar.some(c => c.alarm)) {
      const erledigt = new Set(pr.map(r => r.creator_id));
      for (const c of data.checks) if (c.market === market) erledigt.add(c.id);
      // Schon innerhalb der sechs Minuten vorziehen, wenn seit der ersten
      // Sichtung bereits ein anderer Auftrag im Markt vergeben wurde.
      const lastAttempt = Math.max(...pr.map(r => Date.parse(r.attempted_at)).filter(at => at < now));
      const wartet = new Map<string, number>();
      const aktuell = new Set<string>();
      // Die lokale Frischeprüfung gilt pro Handle und Markt, auch bei Raumwechsel.
      // Nur bei nachgewiesenem Dienstbefund im alten Raum und wenn selbst
      // am Ende der Auftragsfrist die 30 Minuten noch nicht erreicht sind.
      const frischImAnderenRaum = new Set<string>();
      if (zuFrueh.size) for (const r of data.rooms) {
        if (r.market !== market || r.row.market !== market || !r.row.handle || r.row.creator_id !== r.id ||
            !zuFrueh.has(JSON.stringify([r.id, r.room]))) continue;
        frischImAnderenRaum.add(JSON.stringify([r.id, r.row.handle]));
      }
      for (const s of input.rooms) {
        if (s.market !== market) continue;
        const r = s.row;
        if (r.check_requested_at) erledigt.add(s.id);
        // Auch der reguläre FR-Feed trägt fr_suche. Die längere Anzeigefrist
        // gilt hier nicht: planbar enthält nur Sichtungen unter sechs Minuten.
        if (r.market !== market || r.creator_id !== s.id || r.is_team !== false ||
            r.source !== "scout_feed" || (market !== "FR" && r.labels?.includes("fr_suche")) ||
            !(r.in_master === true || istNeu(s)) || r.check_requested_at !== null) continue;
        const first = Date.parse(r.first_seen_at);
        if (!Number.isFinite(first) || first > s.at || s.at > now || now - first > 6 * 3600_000) continue;
        aktuell.add(JSON.stringify([s.id, s.room]));
        if (first < lastAttempt || now - first > BOARD_ROOM_TTL_MS) {
          wartet.set(s.id, Math.min(first, wartet.get(s.id) ?? first));
        }
      }
      for (const c of planbar) {
        if (c.requestedAt === null && !erledigt.has(c.id) && aktuell.has(JSON.stringify([c.id, c.room]))) {
          c.waitingSince = wartet.get(c.id);
        }
        if (c.requestedAt === null && frischImAnderenRaum.has(JSON.stringify([c.id, c.handle]))) {
          const roomKey = JSON.stringify([c.id, c.room]);
          if (aktuell.has(roomKey) && !zuFrueh.has(roomKey)) c.previousRoomFresh = true;
        }
      }
    }
    let ok = 0;
    for (const c of planCheckRequests(planbar, hour, { market, block, now, unbeantwortetNach: UNBEANTWORTET_MIT_PROTOKOLL_MS })) {
      const kind = anforderbar(c, now, UNBEANTWORTET_MIT_PROTOKOLL_MS);
      if (!kind || (c.requestedAt !== null && !c.requestedRaw)) continue;
      // fremden Auftrag der letzten Stunde nie ueberschreiben (sonst fiele er aus dem Zaehler)
      if (c.requestedAt !== null && fremd.has(`${c.room}|${c.id}|${c.requestedAt}`)) continue;
      const { data: res, error } = await sb.rpc("live_check_attempt", {
        p_market: market, p_room_id: c.room, p_creator_id: c.id, p_old: c.requestedRaw, p_kind: kind,
        p_hour_cap: capDb, p_block: CHECK_BLOCK,
      });
      if (error) break; // ohne sichere Antwort keine weiteren Auftraege
      if (res === "ok") ok++;
      else if (res === "budget" || res === "block") break;
    }
    return ok;
  }
  const versucheStunde = versucheStunde0;
  let requested = 0;
  for (const c of planCheckRequests(pending, versucheStunde, { market, block: blockLeft, now })) {
    // Hotfix 7.1.6: atomar gegen den gelesenen Zeitstempel (leer bzw. exakt der alte Wert);
    // hat ein anderer Lauf ihn inzwischen gesetzt, trifft das Update keine Zeile
    const base = sb
      .from("live_rooms")
      .update({ check_requested_at: new Date(now).toISOString() })
      .eq("market", market)
      .eq("room_id", c.room)
      .eq("creator_id", c.id);
    if (c.requestedAt !== null && !c.requestedRaw) continue;
    const { data: upd, error } = await (c.requestedRaw ? base.eq("check_requested_at", c.requestedRaw) : base.is("check_requested_at", null))
      .select("room_id");
    if (!error && Array.isArray(upd) && upd.length === 1) requested++;
  }
  return requested;
}

/**
 * Hotfix 7.1.8: Versuche der letzten Stunde / 10 Min. aus dem Protokoll (0085).
 * null = Migration fehlt (Rueckfall auf 7.1.7), "unlesbar" = anderer Fehler (dann keine Auftraege).
 * vollStunde = das Protokoll reicht mindestens eine Stunde zurueck (sonst Uebergang).
 */
async function attemptCounts(sb: SupabaseClient, market: string, now: number): Promise<{ hour: number; block: number; vollStunde: boolean } | null | "unlesbar"> {
  const q = (ms: number) => sb
    .from("live_check_attempts")
    .select("id", { count: "exact", head: true })
    .eq("market", market)
    .gt("attempted_at", new Date(now - ms).toISOString());
  const alt = sb.from("live_check_attempts").select("id").lte("attempted_at", new Date(now - 3600_000).toISOString()).limit(1);
  const [h, b, o] = await Promise.all([q(3600_000), q(BLOCK_GAP_MS), alt]);
  const err = h.error ?? b.error ?? o.error;
  if (err) return isMissingRelation(err) || err.code === "PGRST205" || err.code === "42P01" ? null : "unlesbar";
  if (typeof h.count !== "number" || typeof b.count !== "number" || !Array.isArray(o.data)) return "unlesbar";
  return { hour: h.count, block: b.count, vollStunde: o.data.length > 0 };
}

// Hotfix 7.1.6: juengstes Ergebnis (eligible/not_eligible/unklar) fuer Creator+Raum aus den geladenen
// Pruefungen (2 h); Ergebnisse ohne Raum zaehlen vorsichtshalber fuer jeden Raum (wie openChecks).
function letztesErgebnis(data: Awaited<ReturnType<typeof loadLiveData>>, market: string, id: string, room: string): number | null {
  let t: number | null = null;
  for (const c of data.checks) {
    if (c.market !== market || c.id !== id || (c.room && c.room !== room)) continue;
    if (Number.isFinite(c.at) && (t === null || c.at > t)) t = c.at;
  }
  return t;
}

// Hotfix 7.1.6: Obergrenze der in der letzten Stunde ueberschriebenen (verdeckten) Auftraege.
// Jede Erneuerung setzt ein Ergebnis NACH dem alten Auftrag voraus; liegt der alte Auftrag in der
// letzten Stunde, liegt auch dieses Ergebnis dort und vor dem aktuellen Auftrag. Gezaehlt werden je
// Raum mit aktuellem Auftrag in der Stunde alle Ergebnisse dieses Creators (Raum gleich oder ohne
// Raum) in [jetzt - 1 h, aktueller Auftrag). Ueberzaehlen ist moeglich und gewollt (konservativ).
export function verdeckteVersuche(data: Awaited<ReturnType<typeof loadLiveData>>, market: string, now: number): number {
  const ab = now - 3600_000;
  const raeume = new Map<string, number>();
  for (const r of data.rooms) {
    const req = r.row.check_requested_at ? Date.parse(r.row.check_requested_at) : NaN;
    if (r.market !== market || !r.row.creator_id || !Number.isFinite(req) || req < ab || req > now) continue;
    const k = `${r.row.creator_id}\u0000${r.room}`;
    raeume.set(k, Math.max(raeume.get(k) ?? -Infinity, req));
  }
  let n = 0;
  for (const c of data.checks) {
    if (c.market !== market || !Number.isFinite(c.at) || c.at < ab) continue;
    for (const [k, req] of raeume) {
      const [id, room] = k.split("\u0000");
      if (id === c.id && (!c.room || c.room === room) && c.at < req) n++;
    }
  }
  return n;
}


type OpenCheck = { market: string; room_id: string; handle: string; creator_id: string | null; check_requested_at: string };

/**
 * Hotfix 7.1.1: offene Pruefauftraege der letzten 15 Min. (statt 5), ohne die, fuer die schon
 * ein Ergebnis NACH dem Auftrag vorliegt. Damit sieht der Pruefdienst (alle 10 Min.) jeden
 * Block, prueft aber keinen doppelt. Fehlt die Ergebnis-Abfrage, bleibt es beim alten
 * 5-Min.-Fenster (lieber ein Auftrag weniger als einer doppelt).
 */
export async function openChecks(sb: SupabaseClient, now: number): Promise<OpenCheck[]> {
  const { data } = await sb
    .from("live_rooms")
    .select("market,room_id,handle,creator_id,check_requested_at")
    .gte("check_requested_at", new Date(now - PENDING_WINDOW_MS).toISOString())
    .in("status", ["live", "unknown", "error"])
    .order("check_requested_at", { ascending: false })
    .limit(OPEN_CHECK_FETCH);
  const rows = (data ?? []) as OpenCheck[];
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((r) => r.creator_id).filter((x): x is string => !!x))];
  const oldest = rows.reduce((m, r) => Math.min(m, Date.parse(r.check_requested_at)), now);
  // Codex-P2: kleine Stapel (kurze URL), abgeschnittene Antwort gilt als Lesefehler
  const done: { market: string; creator_id: string; room_id: string | null; checked_at: string }[] = [];
  let readOk = true;
  for (let i = 0; i < ids.length && readOk; i += OPEN_CHECK_BATCH) {
    const { data: part, error } = await sb
      .from("live_eligibility_checks")
      .select("market,creator_id,room_id,checked_at")
      .in("creator_id", ids.slice(i, i + OPEN_CHECK_BATCH))
      .gte("checked_at", new Date(oldest).toISOString())
      .limit(OPEN_CHECK_ROWS);
    if (error || !Array.isArray(part) || part.length >= OPEN_CHECK_ROWS) readOk = false;
    else done.push(...(part as typeof done));
  }
  if (!readOk) {
    return perMarket(rows.filter((r) => now - Date.parse(r.check_requested_at) <= CHECK_TTL_MS), now);
  }
  const last = new Map<string, number>();
  for (const d of done) {
    // Hotfix 7.1.6 (Befund ChatGPT): ein Ergebnis fuer Raum A erledigt keinen Auftrag fuer Raum B.
    // Ergebnisse ohne Raum-ID sperren vorsichtshalber weiter (wie bisher).
    const k = JSON.stringify([d.market, d.creator_id, d.room_id || null]);
    const t = Date.parse(d.checked_at);
    if (Number.isFinite(t) && t > (last.get(k) ?? -Infinity)) last.set(k, t);
  }
  return perMarket(rows.filter((r) => {
    if (!r.creator_id) return true;
    const specific = last.get(JSON.stringify([r.market, r.creator_id, r.room_id]));
    const unscoped = last.get(JSON.stringify([r.market, r.creator_id, null]));
    return Math.max(specific ?? -Infinity, unscoped ?? -Infinity) < Date.parse(r.check_requested_at);
  }), now);
}

/**
 * Die Datenbank liefert neueste zuerst. Bei Überhang darf der Antwortschnitt
 * genau die Aufträge nicht verdrängen, die bis zum Folgelauf ablaufen.
 * Der Dienst priorisiert 5 bis unter 14 Minuten und nutzt je Handle den
 * neuesten Raum. Reihenfolge der Antwort und Grenzen bleiben erhalten.
 */
export function perMarket(rows: OpenCheck[], now: number): OpenCheck[] {
  const keep = new Set<OpenCheck>();
  for (const market of new Set(rows.map(r => r.market))) {
    const group = rows.filter(r => r.market === market);
    if (group.length <= OPEN_CHECK_PER_MARKET) {
      for (const r of group) keep.add(r);
      continue;
    }
    const seen = new Set<string>();
    const ranked = group.map(r => {
      const at = Date.parse(r.check_requested_at);
      const age = (now - at) / 60_000;
      const key = r.handle.trim().replace(/^@+/, "").toLowerCase();
      const rank = seen.has(key) ? 3 : age >= 5 && age < 14 ? 0 : age < 5 ? 1 : 2;
      seen.add(key);
      return { r, at, rank };
    });
    ranked.sort((a, b) => a.rank - b.rank || a.at - b.at);
    for (const { r } of ranked.slice(0, OPEN_CHECK_PER_MARKET)) keep.add(r);
  }
  return rows.filter(r => keep.has(r));
}

export async function syncLiveRooms(payload: LivePayload): Promise<LiveSyncResult> {
  const sb = srClient();
  const now = Date.now();

  const handles = [...new Set(payload.rooms.map((r) => String(r.handle)))];
  const team = await teamHandles(sb, handles, now);
  const team2 = cleanTeam(payload.team);
  // Wer laut Backstage gerade als eigener Creator LIVE ist, gehoert ebenfalls zum Team
  for (const t of team2.rows) for (const e of t.live_now) team.add(e.handle);
  const rooms = payload.rooms.map((r) => ({ ...r, is_team: team.has(String(r.handle)) }));

  const { data: written, error } = await sb.rpc("live_ingest", { p: { ...payload, rooms, team: team2.rows } });
  if (error) {
    if (isMissingRelation(error)) throw new LiveMigrationMissing("migration 0068 missing");
    throw new Error(`live_ingest failed: ${error.message}`);
  }

  // 0078: Profile getrennt schreiben; fehlt die Migration, bleibt der Sync unveraendert
  let profilesWritten: number | null = null;
  if (payload.profiles && payload.profiles.length > 0) {
    const { data: n, error: pErr } = await sb.rpc("scout_profiles_ingest", { p: payload.profiles });
    if (!pErr && typeof n === "number") profilesWritten = n;
    else if (pErr && !isMissingRelation(pErr) && pErr.code !== "PGRST202" && pErr.code !== "42883") {
      throw new Error(`scout_profiles_ingest failed: ${pErr.message}`);
    }
  }

  // 0079: Tageswert getrennt schreiben (Verlauf); fehlt die Migration, bleibt der Sync unveraendert
  if (payload.day_value && payload.day_value.length > 0) {
    // hoechstens ein Eintrag je Markt; sonst Tageswert verwerfen (Raeume sind schon geschrieben)
    const markets = new Set(payload.day_value.map((d) => d.market));
    if (markets.size === payload.day_value.length) {
      const { error: dErr } = await sb.rpc("live_day_value_ingest", { p: payload.day_value });
      if (dErr && !isMissingRelation(dErr) && dErr.code !== "PGRST202" && dErr.code !== "42883") {
        throw new Error(`live_day_value_ingest failed: ${dErr.message}`);
      }
    }
  }

  // 0081: Backstage-Extras getrennt schreiben; fehlt die Migration, bleibt der Sync unveraendert.
  // Doppelte Maerkte in einer Lieferung: Extras dieser Lieferung verwerfen.
  if (payload.backstage_extra && payload.backstage_extra.length > 0) {
    const markets = new Set(payload.backstage_extra.map((d) => d.market));
    if (markets.size === payload.backstage_extra.length) {
      const { error: xErr } = await sb.rpc("backstage_extra_ingest", { p: payload.backstage_extra });
      if (xErr && !isMissingRelation(xErr) && xErr.code !== "PGRST202" && xErr.code !== "42883") {
        throw new Error(`backstage_extra_ingest failed: ${xErr.message}`);
      }
    }
  }

  if (payload.leads && payload.leads.length > 0) {
    const markets = new Set(payload.leads.map((d) => d.market));
    if (markets.size === payload.leads.length) {
      const { error: lErr } = await sb.rpc("backstage_leads_ingest", { p: payload.leads });
      if (lErr && !isMissingRelation(lErr) && lErr.code !== "PGRST202" && lErr.code !== "42883") {
        throw new Error(`backstage_leads_ingest failed: ${lErr.message}`);
      }
    }
  }

  const alerts = await computeAlerts(sb, now);
  // Hotfix 7.1.6: Alarm-Nachpruefungen laufen ueber denselben Planer und dasselbe Budget
  const autoRequested = await autoRequestChecks(sb, now, alerts.needs);

  const pending = await openChecks(sb, now);

  const result: LiveSyncResult = {
    ok: true,
    written: { ...((written ?? {}) as Record<string, number>), ...(profilesWritten !== null ? { profiles: profilesWritten } : {}) },
    alerts_armed: alerts.armed,
    alerts_created: alerts.created,
    checks_requested: alerts.requested + autoRequested,
    // sec_uid fuer den Pruefdienst (Konzept 6.7): Ergebnis eindeutig der stabilen ID zuordnen
    pending_checks: ((pending ?? []) as { market: string; room_id: string; handle: string; creator_id: string | null; check_requested_at: string }[]).map(
      (p) => ({ market: p.market, room_id: p.room_id, handle: p.handle, sec_uid: p.creator_id, requested_at: p.check_requested_at }),
    ),
  };

  // Separate from manual requests. Never send IDs via the older fallback key.
  if (process.env.ZOE_START_DE === "1" && process.env.LIVE_SYNC_BEARER &&
      process.env.LIVE_SYNC_BEARER !== process.env.BACKSTAGE_SYNC_BEARER) {
    try { result.live_start_de = await collectStarts(sb); }
    catch { result.live_start_de = {state:"unavailable",jobs:[]}; }
  }

  await writeAudit({
    actorId: null,
    actorRole: "system",
    action: "live.sync.run",
    targetTable: "live_rooms",
    targetId: null,
    payload: {
      received: {
        rooms: payload.rooms.length,
        metrics: payload.metrics.length,
        events: payload.events.length,
        checks: payload.checks.length,
        health: payload.health.length,
        team: payload.team.length,
        team_entries_dropped: team2.dropped,
      },
      written: result.written,
      alerts_created: result.alerts_created,
      checks_requested: result.checks_requested,
    },
    ok: true,
  });

  return result;
}
