// ZOE Scout 1.1 · Abbildung der 0068-Tabellen auf den Snapshot-Vertrag (lib/scout/scout.d.mts).
//
// Reine Funktion ohne Imports, ohne Netz, ohne Datenbank (testbar mit Node-Type-Stripping).
// Aufrufer: lib/scout/project-bindings.ts, NUR wenn alle Lesezugriffe fehlerfrei und
// vollstaendig waren. Sonst wird gar kein Snapshot gebaut (complete:true heisst hier
// "alle Quellen gelesen", nicht "alles LIVE").
//
// Quellen (Spaltennamen gegen supabase/migrations/0068_live_scouting.sql geprueft):
//   live_rooms              Masterlisten-Kandidaten (in_master), Team (is_team), Raumstatus
//   live_room_metrics       juengste Messwerte je Raum (ueberschreiben aeltere Werte im Raum)
//   live_team_backstage     eigene Creator laut Backstage-Uebersicht (eine Zeile je Markt = juengster Satz)
//   live_eligibility_checks Einladbarkeit; frei NUR bei result = 'eligible'
//   live_decisions          green → mine, red → off, withdrawn → active (gilt in allen Maerkten)
//   live_source_health      Feed-Gesundheit (service scout_feed, Markt oder ALL)
//
// Umfang (Codex-Gate P2, 19.12.): Masterlisten-Profile stammen nur aus Raumzeilen des
// Lesefensters (Aufrufer: 6 h) und werden ueber `scope` ehrlich beschriftet. Profile mit
// Entscheidung (mine/off) kommen immer aus live_decisions dazu, unabhaengig vom Fenster.
//
// Identitaet: ausschliesslich creator_id (= sec_uid). Handles nur Anzeige. Einzige
// Ausnahme: eigene Creator aus der Backstage-Liste haben dort keine sec_uid; sie
// bekommen die sec_uid einer Team-Raumzeile mit gleichem Handle im selben Markt oder
// sonst die NICHT stabile Anzeige-ID "bs:<Markt>:<handle>" (wie UI 1.0). Ein Handle
// eines eigenen Creators schliesst einen Masterlisten-Eintrag nur AUS (nie ein).

export type DbMarket = "DE" | "FR";

export interface DbRoomRow {
  market: DbMarket;
  room_id: string;
  handle: string;
  handle_seen_at: string | null;
  creator_id: string | null;
  started_at: string | null;
  status: "live" | "ended" | "unknown" | "error";
  status_at: string;
  in_master: boolean;
  is_team: boolean;
  viewers_now: number | null;
  viewers_total: number | null;
  likes_total: number | null;
  diamonds_session: number | null;
  measured_at: string | null;
  source: string;
}

export interface DbMetricRow {
  market: DbMarket;
  room_id: string;
  measured_at: string;
  source: string;
  viewers_now: number | null;
  viewers_total: number | null;
  likes_total: number | null;
  diamonds_session: number | null;
}

export interface DbCheckRow {
  market: DbMarket;
  creator_id: string;
  room_id: string | null;
  result: string;
  checked_at: string;
}

export interface DbDecisionRow {
  creator_id: string;
  state: string;
  version: number;
  // Anzeige zum Entscheidungszeitpunkt: haelt "Meine Auswahl" und "Deaktiviert" vollstaendig,
  // auch wenn der Creator nicht im Raumfenster gesichtet wurde (Codex-Gate P2, 19.12.)
  handle?: string | null;
  market?: DbMarket | null;
}

export interface DbOptions {
  now: number;
  liveMs: number; // Messwerte aelter als liveMs gelten als unbekannt (Codex-Gate P2, 19.12.)
  scope?: string; // ehrliche Beschriftung des Masterlisten-Umfangs
  /** Feed planmaessig still (ausserhalb Scout-Fenster oder Anlaufzeit), vom Aufrufer
   *  mit feedPlannedQuiet() aus lib/live/view.ts bestimmt. Die Anzeige meldet dann
   *  "Außerhalb Scout-Fenster" statt "Stand fehlt" (kein Ausfall). */
  feedQuiet?: boolean;
  /** Naechster Fensterbeginn (ms), nur zusammen mit feedQuiet. */
  feedNextAt?: number;
  /** Beginn des laufenden Fensters (ms) in der Anlaufzeit, nur zusammen mit feedQuiet. */
  feedSinceAt?: number;
}

export interface DbTeamRow {
  market: DbMarket;
  scraped_at: string;
  live_now: unknown;
}

export interface DbHealthRow {
  service: string;
  market: string;
  state: string;
  last_success_at: string | null;
}

// Team-Zuordnung ohne Zeitfenster (live_rooms.is_team), damit ein eigener Creator nicht
// nach Ablauf des Raumfensters wieder ins Scouting rutscht (Codex-Befund 19.12.)
export interface DbTeamIdRow {
  creator_id: string | null;
  handle: string;
  market: DbMarket;
}

export interface DbRows {
  teamIds?: DbTeamIdRow[];
  rooms: DbRoomRow[];
  metrics: DbMetricRow[];
  checks: DbCheckRow[];
  decisions: DbDecisionRow[];
  team: DbTeamRow[];
  health: DbHealthRow[];
}

// Snapshot-Form wie lib/scout/scout.d.mts (hier ausgeschrieben, damit die Datei ohne Imports bleibt)
type Health = { ok: boolean; at: number; state?: "outside_window"; next?: number; since?: number };
type SnapRoom = {
  sec_uid: string;
  market: DbMarket;
  at: number;
  source: "feed" | "backstage";
  live: boolean;
  room_id?: string;
  start?: number;
  eyes?: number;
  diamonds?: number;
  likes?: number;
  views?: number;
};
export type DbSnapshot = {
  market: DbMarket;
  complete: boolean;
  scope?: string;
  feed: Health;
  team: Health;
  profiles: { sec_uid: string; market: DbMarket; handle: string; active: boolean; own: boolean }[];
  rooms: SnapRoom[];
  // immer raumbezogen (Pruefdienst); Pruefungen je Creator gibt es nur im lokalen Werkzeug
  checks: { sec_uid: string; market: DbMarket; at: number; room_id: string; free: boolean | null; scope: "room"; source: "pruefdienst" }[];
  decisions: { sec_uid: string; version: number; state: "active" | "mine" | "off" }[];
};

const FEED_SOURCES = new Set(["scout_feed", "room_ws"]); // 'test' und 'backstage' nie als Feed
const HANDLE = /^[\w.]{1,64}$/;

const ms = (v: string | null | undefined): number | null => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isSafeInteger(t) && t > 0 ? t : null;
};
const count = (v: unknown): number | undefined => {
  const n = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v; // bigint kommt ggf. als String
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
};
export const normHandle = (raw: unknown): string | null => {
  if (typeof raw !== "string") return null;
  const h = raw.replace(/\s+/g, "").toLowerCase().replace(/^@+/, "");
  return HANDLE.test(h) ? h : null;
};
const DECISION: Record<string, "active" | "mine" | "off"> = { green: "mine", red: "off", withdrawn: "active" };

function liveNow(v: unknown): { handle: string; diamonds?: number }[] {
  if (!Array.isArray(v)) return [];
  const out: { handle: string; diamonds?: number }[] = [];
  for (const e of v as { handle?: unknown; username?: unknown; diamonds?: unknown }[]) {
    const handle = normHandle(e?.handle ?? e?.username);
    if (handle) out.push({ handle, diamonds: count(e?.diamonds) });
  }
  return out;
}

function health(rows: DbHealthRow[], market: DbMarket): Health {
  const own = rows.find((h) => h.service === "scout_feed" && h.market === market);
  const all = rows.find((h) => h.service === "scout_feed" && h.market === "ALL");
  const h = own ?? all;
  const at = ms(h?.last_success_at);
  return h && at !== null ? { ok: h.state === "ok", at } : { ok: false, at: 0 };
}

export function buildDbSnapshot(market: DbMarket, rows: DbRows, opts: DbOptions): DbSnapshot {
  if (!Number.isSafeInteger(opts?.now) || !Number.isSafeInteger(opts?.liveMs) || opts.liveMs <= 0) {
    throw new Error("Zeitgrenze fehlt");
  }
  // Eigene Creator (beide Maerkte): Vorrang vor der Masterliste in allen Maerkten
  const ownIds = new Set<string>();
  const ownHandles = new Set<string>();
  for (const r of rows.rooms) {
    if (!r.is_team || r.source === "test") continue;
    if (r.creator_id) ownIds.add(r.creator_id);
    const h = normHandle(r.handle);
    if (h) ownHandles.add(h);
  }
  for (const r of rows.teamIds ?? []) {
    if (r.creator_id) ownIds.add(r.creator_id);
    const h = normHandle(r.handle);
    if (h) ownHandles.add(h);
  }
  for (const t of rows.team) for (const e of liveNow(t.live_now)) ownHandles.add(e.handle);

  // Pro creator_id die juengste Anzeige (handle_seen_at, sonst status_at)
  const seen = (r: DbRoomRow) => ms(r.handle_seen_at) ?? ms(r.status_at) ?? 0;
  const latestHandle = new Map<string, DbRoomRow>();
  for (const r of rows.rooms) {
    // Testzeilen (source 'test') nie als Profil, nie als Raum
    if (r.market !== market || !r.creator_id || r.source === "test") continue;
    const prev = latestHandle.get(r.creator_id);
    if (!prev || seen(prev) < seen(r)) latestHandle.set(r.creator_id, r);
  }

  const profiles: DbSnapshot["profiles"] = [];
  const rooms: SnapRoom[] = [];
  const done = new Set<string>();

  // 1. Eigene Creator dieses Marktes laut Backstage
  const team = rows.team.find((t) => t.market === market);
  const teamAt = ms(team?.scraped_at);
  const teamIdByHandle = new Map<string, string>();
  for (const [id, r] of latestHandle) {
    const h = normHandle(r.handle);
    if (r.is_team && h && !teamIdByHandle.has(h)) teamIdByHandle.set(h, id);
  }
  for (const e of team ? liveNow(team.live_now) : []) {
    const id = teamIdByHandle.get(e.handle) ?? `bs:${market}:${e.handle}`; // bs: = nicht stabil
    if (done.has(id)) continue;
    done.add(id);
    profiles.push({ sec_uid: id, market, handle: e.handle, active: true, own: true });
    if (teamAt !== null) {
      rooms.push({ sec_uid: id, market, source: "backstage", live: true, at: teamAt, diamonds: e.diamonds });
    }
  }
  // Team-Raumzeilen ohne aktuellen Backstage-Eintrag: eigene Creator, aber nicht LIVE laut Backstage
  for (const [id, r] of latestHandle) {
    const h = normHandle(r.handle);
    if (!r.is_team || !h || done.has(id)) continue;
    done.add(id);
    profiles.push({ sec_uid: id, market, handle: h, active: true, own: true });
  }

  // 2. Masterlisten-Kandidaten (ohne eigene Creator aus beiden Maerkten)
  for (const [id, r] of latestHandle) {
    const h = normHandle(r.handle);
    if (r.is_team || !r.in_master || !h || done.has(id) || ownIds.has(id) || ownHandles.has(h)) continue;
    done.add(id);
    profiles.push({ sec_uid: id, market, handle: h, active: true, own: false });
  }

  // 2b. Entscheidungen dieses Marktes immer als Profil (auch ausserhalb des Raumfensters),
  //     damit "Meine Auswahl" und "Deaktiviert" vollstaendig sind. Eigene Creator nie.
  for (const d of rows.decisions) {
    if (d.market !== market || (d.state !== "green" && d.state !== "red")) continue;
    const h = normHandle(d.handle);
    if (!h || done.has(d.creator_id) || ownIds.has(d.creator_id) || ownHandles.has(h)) continue;
    done.add(d.creator_id);
    profiles.push({ sec_uid: d.creator_id, market, handle: h, active: true, own: false });
  }

  // 3. Feed-Raeume (nur Scout-Feed/Raumverbindung, nie test/backstage), juengste Messwerte je Raum
  const metric = new Map<string, DbMetricRow>();
  for (const m of rows.metrics) {
    if (m.market !== market || !FEED_SOURCES.has(m.source) || ms(m.measured_at) === null) continue;
    const prev = metric.get(m.room_id);
    if (!prev || (ms(prev.measured_at) ?? 0) < (ms(m.measured_at) ?? 0)) metric.set(m.room_id, m);
  }
  const ownProfileIds = new Set(profiles.filter((p) => p.own).map((p) => p.sec_uid));
  for (const r of rows.rooms) {
    if (r.market !== market || r.is_team || !r.creator_id || !FEED_SOURCES.has(r.source)) continue;
    // eigene Creator: LIVE nur aus Backstage, Feed-Raum darf den Backstage-Stand nicht ueberdecken
    if (ownIds.has(r.creator_id) || ownProfileIds.has(r.creator_id)) continue;
    const at = ms(r.status_at);
    if (at === null) continue;
    // Messwerte: juengster Satz dieses Raums (Raumzeile oder live_room_metrics, gleiche room_id).
    // Nur verwenden, wenn er hoechstens liveMs alt ist (und nicht in der Zukunft), sonst leer.
    const m = metric.get(r.room_id);
    const roomAt = ms(r.measured_at);
    const metricAt = m ? ms(m.measured_at) : null;
    const useMetric = metricAt !== null && (roomAt === null || metricAt > roomAt);
    const measuredAt = useMetric ? metricAt : roomAt;
    const fresh = measuredAt !== null && measuredAt <= opts.now + 60_000 && opts.now - measuredAt <= opts.liveMs;
    const pick = <K extends keyof DbMetricRow & keyof DbRoomRow>(k: K) =>
      fresh ? count(useMetric && m ? m[k] : r[k]) : undefined;
    const start = ms(r.started_at);
    rooms.push({
      sec_uid: r.creator_id,
      market,
      source: "feed",
      // ended, unknown und error gelten nicht als LIVE (letzter Stand gewinnt in scout.mjs)
      live: r.status === "live",
      at,
      room_id: r.room_id,
      ...(start !== null ? { start } : {}),
      eyes: pick("viewers_now"),
      // 7.1.9: room_ws-Diamanten sind hochgerechnet (Geschenke × Katalogpreis) -> kein Wert (unbekannt).
      // Massgeblich ist die Quelle des verwendeten Satzes (Messzeile oder Raumzeile).
      diamonds: (useMetric && m ? m.source : r.source) === "room_ws" ? undefined : pick("diamonds_session"),
      likes: pick("likes_total"),
      views: pick("viewers_total"),
    });
  }

  // 4. Einladbarkeit: frei nur bei 'eligible', gebunden nur bei 'not_eligible', sonst offen
  const checks: DbSnapshot["checks"] = [];
  for (const c of rows.checks) {
    const at = ms(c.checked_at);
    if (c.market !== market || at === null) continue;
    checks.push({
      sec_uid: c.creator_id,
      market,
      at,
      // ohne Raum-ID passt die Pruefung zu keinem Raum, entkraeftet als juengste Pruefung
      // aber eine aeltere Freigabe (Codex-Befund 19.12.)
      room_id: typeof c.room_id === "string" ? c.room_id : "",
      free: c.result === "eligible" ? true : c.result === "not_eligible" ? false : null,
      // auch Zeilen mit room_id null bleiben raumbezogen (kein Schema-Wechsel, Regel Nesip 19.12.)
      scope: "room",
      source: "pruefdienst",
    });
  }

  // 5. Entscheidungen (marktuebergreifend). Unbekannter Zustand = Abbruch, nie still ignorieren.
  const decisions: DbSnapshot["decisions"] = rows.decisions.map((d) => {
    const state = DECISION[d.state];
    if (!state || !Number.isSafeInteger(d.version)) throw new Error("Entscheidung nicht lesbar");
    return { sec_uid: d.creator_id, version: d.version, state };
  });

  return {
    market,
    complete: true,
    ...(opts.scope ? { scope: opts.scope } : {}),
    feed:
      opts.feedQuiet === true
        ? {
            ...health(rows.health, market),
            state: "outside_window",
            ...(Number.isSafeInteger(opts.feedSinceAt)
              ? { since: opts.feedSinceAt }
              : Number.isSafeInteger(opts.feedNextAt)
                ? { next: opts.feedNextAt }
                : {}),
          }
        : health(rows.health, market),
    team: teamAt !== null ? { ok: true, at: teamAt } : { ok: false, at: 0 },
    profiles,
    rooms,
    checks,
    decisions,
  };
}
