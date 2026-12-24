// P1-1 (Karten-Korrektur, 24.12.2026): Messwerte je Feld.
// live_rooms traegt EIN measured_at fuer alle Messfelder, und live_ingest uebernimmt per coalesce
// alte Werte. Ein aelterer viewers_now erscheint dort mit neuer Messzeit (Produktionsbefund FR).
// Deshalb liest die Anzeige je Feld den juengsten vorhandenen Wert (nicht null) DERSELBEN Sitzung aus
// live_room_metrics, mit der measured_at genau dieser Zeile. Nur Lesestrecke, eine Abfrage je Seite.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ZoeMarket, ZoeProfile, ZoeStand } from "./model";

export interface MetricRow {
  market: string;
  room_id: string;
  source: string;
  measured_at: string;
  viewers_now: number | null;
  viewers_total: number | null;
  diamonds_session: number | null;
}
export interface FieldPick { value: number; at: number; older: boolean }
export type FieldKey = "eyes" | "views" | "diamonds";
export type FieldPicks = Record<FieldKey, FieldPick | null>;

const COLUMN: Record<FieldKey, "viewers_now" | "viewers_total" | "diamonds_session"> = {
  eyes: "viewers_now", views: "viewers_total", diamonds: "diamonds_session",
};
// Obergrenze je Abfrage. Darueber gilt die Abfrage als unvollstaendig (Teilfehler, Werte wie heute),
// weil sonst aeltere Feldwerte fehlen und faelschlich "–" erschiene. 00: unter der PostgREST-Grenze von
// 1000 Zeilen bleiben (Supabase max_rows), sonst kaeme ein stilles Abschneiden ohne Teilfehler.
export const FIELD_METRICS_LIMIT = 999;
// Fenster ab Sitzungsbeginn, hoechstens 24 h zurueck (Folgeauftrag: 6 h schnitt lange Sitzungen ab)
export const FIELD_METRICS_WINDOW_MS = 24 * 3600_000;
// Zeitlimit der Abfrage; Ueberschreitung = Teilfehler "Messwerte je Feld", Werte wie bisher
export const FIELD_METRICS_TIMEOUT_MS = 4000;

const num = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
};

// Raum und Sitzungsbeginn eines Profils, nur fuer frisch LIVE gemeldete Profile.
// Scouts: takeRoom (Raum der Karte), eigene: backstageRoomId (genau der genutzte Raum).
function roomOf(p: ZoeProfile): { room: string; start: number } | null {
  if (p.live !== true) return null;
  const room = p.own ? p.backstageRoomId : p.takeRoom;
  if (typeof room !== "string" || !/^[0-9]{1,32}$/.test(room)) return null;
  if (typeof p.session !== "number" || !Number.isFinite(p.session) || p.session <= 0) return null;
  return { room, start: p.session };
}

// Reine Auswahl je Feld: gleiche Sitzung = gleicher Markt und Raum, measured_at zwischen
// Sitzungsbeginn und jetzt. Testzeilen zaehlen nie; room_ws-Diamanten nicht (wie candRooms).
// older = es gibt eine juengere Messzeile dieses Raums als die des gewaehlten Werts.
export function pickFields(rows: MetricRow[], ref: { market: string; room: string; start: number; now: number }): FieldPicks {
  const out: FieldPicks = { eyes: null, views: null, diamonds: null };
  let latest = -Infinity;
  for (const r of rows) {
    if (!r || r.market !== ref.market || r.room_id !== ref.room || r.source === "test") continue;
    const at = Date.parse(r.measured_at);
    if (!Number.isFinite(at) || at < ref.start || at > ref.now) continue;
    if (at > latest) latest = at;
    for (const k of Object.keys(COLUMN) as FieldKey[]) {
      if (k === "diamonds" && r.source === "room_ws") continue;
      const v = num(r[COLUMN[k]]);
      if (v === null) continue;
      const cur = out[k];
      if (!cur || at > cur.at) out[k] = { value: v, at, older: false };
    }
  }
  for (const k of Object.keys(COLUMN) as FieldKey[]) {
    const cur = out[k];
    if (cur) cur.older = cur.at < latest;
  }
  return out;
}

// Beginn des gelesenen Fensters: aeltester Sitzungsbeginn der Seite, hoechstens 24 h zurueck.
// null = kein Raum auf der Seite.
export function fieldWindowStart(items: ZoeProfile[], now: number): number | null {
  const refs = items.map(roomOf).filter((r): r is { room: string; start: number } => r !== null);
  if (!refs.length) return null;
  return Math.max(Math.min(...refs.map((r) => r.start)), now - FIELD_METRICS_WINDOW_MS);
}

// Eine gebuendelte Abfrage fuer alle Raeume der ausgelieferten Seite. Fehler oder zu viele
// Zeilen werfen; der Aufrufer (Promise.allSettled) meldet dann einen Teilfehler.
export async function loadFieldMetrics(sb: SupabaseClient, market: ZoeMarket, items: ZoeProfile[], now: number): Promise<MetricRow[]> {
  const refs = items.map(roomOf).filter((r): r is { room: string; start: number } => r !== null);
  if (!refs.length) return [];
  const ids = [...new Set(refs.map((r) => r.room))];
  const since = fieldWindowStart(items, now) as number;
  const res = await sb
    .from("live_room_metrics")
    .select("market,room_id,source,measured_at,viewers_now,viewers_total,diamonds_session")
    .eq("market", market)
    .in("room_id", ids)
    .gte("measured_at", new Date(since).toISOString())
    .lte("measured_at", new Date(now).toISOString())
    .order("measured_at", { ascending: false })
    // Verschiedene Quellen koennen dieselbe Messzeit haben. Gleichstand stabil per Primaerschluessel.
    .order("id", { ascending: false })
    .limit(FIELD_METRICS_LIMIT + 1)
    .abortSignal(AbortSignal.timeout(FIELD_METRICS_TIMEOUT_MS));
  if (res.error || !Array.isArray(res.data)) throw new Error("field_metrics_failed");
  if (res.data.length > FIELD_METRICS_LIMIT) throw new Error("field_metrics_truncated");
  return res.data as MetricRow[];
}

const CALC_NOTE = "berechnet (Geschenke × Katalogpreis), kein Backstage-Wert";
// wie model.ts (Meine Creator 1.4): Raumverbindung erst nach Sitzungsbeginn
const CALC_NOTE_PARTIAL = "berechnet (Geschenke × Katalogpreis), erst ab Beobachtungsbeginn, kein Backstage-Wert";
const NO_VALUE = "kein Messwert in dieser Sitzung";

// Interne Hilfe (teamAlt) nie ausliefern; auch im Fehlerfall aufrufen.
export function dropTeamAlt(items: ZoeProfile[]): void {
  for (const p of items) { delete p.teamAlt; delete p.observedLate; }
}

// Ersetzt je Feld nur Raumwerte (Scouts immer, eigene Creator nur mit Herkunft "Raum" oder ohne Wert).
// Team-Werte bleiben unveraendert; ein Team-Wert, der neuer ist als der Feldwert, gewinnt (teamAlt).
// Ohne Messwert: null ("–") nur, wenn das Fenster (since) die ganze Sitzung abdeckt; sonst bleibt
// der bisherige Wert (fail-safe).
export function applyFieldMetrics(items: ZoeProfile[], rows: MetricRow[], now: number, since = -Infinity): void {
  for (const p of items) {
    const alt = p.teamAlt;
    const late = p.observedLate === true;
    delete p.teamAlt;
    delete p.observedLate;
    const ref = roomOf(p);
    if (!ref) continue;
    const covered = ref.start >= since;
    const picks = pickFields(rows, { market: p.market, room: ref.room, start: ref.start, now });
    const stand = { ...(p.stand ?? {}) };
    for (const k of Object.keys(COLUMN) as FieldKey[]) {
      const st = stand[k];
      // Team-Wert: unveraendert. Codex P2 (Folge-Update): Herkunft "team" ohne Wert ist nur der Stand der
      // Backstage-Schaetzung (views null, viewsEst) und blockiert keinen echten Feldwert.
      const teamEst = !!st && st.src !== "room" && p[k] == null;
      if (st && st.src !== "room" && !teamEst) continue;
      if (!st && p[k] != null) continue;              // Wert ohne belegte Raumherkunft: nicht anfassen
      const pick = picks[k];
      const t = k === "diamonds" ? undefined : alt?.[k];
      if (t && (!pick || pick.at < t.at)) {
        // Team-Wert neuer als der Feldwert (oder kein Feldwert): Team-Wert mit Team-Zeit
        p[k] = t.value;
        stand[k] = { at: t.at, src: "team" } satisfies ZoeStand;
        if (p.own && p.notes) { p.notes = { ...p.notes }; delete p.notes[k]; }
      } else if (pick) {
        p[k] = pick.value;
        stand[k] = { at: pick.at, src: "room", older: pick.older } satisfies ZoeStand;
        if (k === "diamonds") {
          p.diamondsCalc = true;
          // Folge-Update 2324: ergaenzter Wert ist Teilwert, wenn die Beobachtung spaeter begann
          if (late) p.diamondsPartial = true;
        }
        if (p.own) {
          p.notes = { ...(p.notes ?? {}) };
          if (k === "diamonds") p.notes.diamonds = p.notes.diamonds && /berechnet/.test(p.notes.diamonds) ? p.notes.diamonds : late ? CALC_NOTE_PARTIAL : CALC_NOTE;
          else delete p.notes[k];
        }
      } else if (st && !teamEst && covered) {
        // Raumwert ohne Beleg in der ganz gelesenen Sitzung: nicht zeigen
        p[k] = null;
        delete stand[k];
        if (k === "diamonds") { delete p.diamondsCalc; delete p.diamondsPartial; }
        if (p.own) p.notes = { ...(p.notes ?? {}), [k]: NO_VALUE };
      }
    }
    p.stand = stand;
  }
}
