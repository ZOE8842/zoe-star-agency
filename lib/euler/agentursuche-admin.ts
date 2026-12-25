// Agentursuche (Weg b) · Admin-Ansicht · reine Logik ohne Next und ohne Datenbank (ENTWURF 25.12.2026).
//
// Vertrag: tools/EULER_AGENTURSUCHE_VERTRAG.md (Stand a5cdb5e), RPCs aus
// supabase/entwurf/0090_euler_agentursuche_ENTWURF.sql (NICHT eingespielt).
//
// Grundsaetze:
// * Aus der RPC-Antwort werden nur die festen Ausgabefelder uebernommen (Whitelist). Alles andere
//   (Token, query_norm, Suchtext, Verlaufsdaten) faellt hier weg, auch wenn der Server es liefern wuerde.
// * Treffer nur mit agency_id (Ziffern) und Bezeichnung (Text). Ausgabe immer als Text, nie als HTML.
// * Keine Ersatzwerte: fehlt eine Zeit oder ein Zustand, steht das so in der Ansicht.
// * Datenbankfehler werden nie roh angezeigt, nur als fester Zustand.

import { katalognameOk, suchtextSql } from "./agentursuche-zeichen";
import { isoZeitMitZone } from "./agentursuche-zeit";

export const BEREICHE = ["DE", "FR"] as const;
export type Bereich = (typeof BEREICHE)[number];

export const STATUS = ["offen", "in_arbeit", "ok", "leer", "abgelehnt", "limitiert", "unklar",
  "gesperrt", "fehler", "ungueltig", "abgelaufen"] as const;
export type Status = (typeof STATUS)[number];

export type Treffer = { agency_id: string; name: string };
export type Auftrag = {
  id: string;
  status: Status;
  grund: string | null;
  treffer: Treffer[];
  has_more: boolean | null;
  messzeit: string | null;
  angefragt_at: string | null;
  bereich: Bereich;
};
export type Zugang = { zugang: "bereit" | "halt" | "kontingent_erschoepft"; grund: string | null; zeit: string | null; eingang_at: string | null };

// Zustand der Seite nach einer RPC-Antwort
export type Ergebnis =
  | { art: "ok"; auftrag: Auftrag; warnung: boolean; zugang: Zugang | null; trefferVerworfen: boolean }
  | { art: "abgelehnt"; meldung: Meldung }
  | { art: "nicht_eingerichtet" }
  | { art: "fehler" };

// ---------------------------------------------------------------------------------------------------
// Pflichttexte (Vertrag Abschnitt 6 und 7, Auftrag 00)
export const TEXT = {
  warnung: "Löschlauf überfällig, die 30-Tage-Löschung ist nicht mehr gesichert.",
  keinNachweis: "Treffer sind kein Nachweis einer Agenturzugehörigkeit.",
  katalog: "Katalogtreffer (Euler), kein Beleg für eine Mitgliedschaft. Maßgeblich bleibt Backstage. Daraus folgt keine Freigabe und keine Aktivierung.",
  hasMore: "Weitere Treffer vorhanden, Suche verfeinern.",
  leer: "Kein Katalogtreffer. Das belegt nicht, dass keine Agentur besteht.",
  halt: "Euler-Zugang gestoppt (Halt). Keine Abfragen, bis ein Mensch den Halt am Haupt-PC prüft.",
  kontingent: "Euler-Kontingent erschöpft. Keine Abfragen, bis der Haupt-PC wieder bereit meldet.",
  bereit: "Euler-Zugang bereit",
  keinZugang: "Kein Zugangsstand gemeldet",
  zugangNichtAbrufbar: "Zugangsstand nicht abrufbar",
  nichtEingerichtet: "Agentursuche ist noch nicht eingerichtet",
  fehler: "Ansicht derzeit nicht abrufbar. Bitte später neu laden.",
  wiederverwendet: "Ergebnis einer gleichen Suche der letzten 24 Stunden wiederverwendet (keine neue Abfrage).",
} as const;

// Feste Meldungen (auch als ?meldung=<code> in der Adresse, nur diese Codes werden angezeigt)
export const MELDUNG = {
  parameter_ungueltig: "Suchtext ungültig: 3 bis 128 Zeichen, ohne Steuerzeichen, Markt DE oder FR.",
  forbidden: "Für diesen Markt nicht berechtigt.",
  not_found: "Auftrag nicht gefunden (Aufträge werden spätestens nach 30 Tagen gelöscht).",
  zu_viele_offene: "Höchstens 5 offene Anfragen je Admin. Bitte warten, bis der Haupt-PC sie bearbeitet hat.",
  nicht_eingerichtet: TEXT.nichtEingerichtet,
  kein_zugriff: "Kein Zugriff. Dieses Konto ist nicht als Admin freigegeben.",
  fehler: TEXT.fehler,
} as const;
export type Meldung = keyof typeof MELDUNG;
export const istMeldung = (v: unknown): v is Meldung => typeof v === "string" && Object.prototype.hasOwnProperty.call(MELDUNG, v);

export const STATUS_TEXT: Record<Status, string> = {
  offen: "Wartet auf den Haupt-PC (Abholung im nächsten Lauf, etwa alle 5 Minuten)",
  in_arbeit: "Wartet auf den Haupt-PC (übernommen, Abfrage läuft)",
  ok: "Katalogtreffer vorhanden",
  leer: "Kein Katalogtreffer",
  abgelehnt: "Abgelehnt: Euler hat den Zugang verweigert",
  limitiert: "Begrenzt: Euler-Kontingent ausgeschöpft",
  unklar: "Ausgang unklar, es folgt kein neuer Abruf",
  gesperrt: "Vor der Abfrage gesperrt",
  fehler: "Antwort fachlich unbrauchbar",
  ungueltig: "Suchtext vom Haupt-PC abgewiesen",
  abgelaufen: "Abgelaufen, nie übernommen (15 Minuten)",
};

// ---------------------------------------------------------------------------------------------------
// Pruefungen
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GRUND = /^[a-z0-9_]{1,40}$/;
const ZIFFERN = /^[1-9][0-9]{0,19}$/;

export const istUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
export const istBereich = (v: unknown): v is Bereich => typeof v === "string" && (BEREICHE as readonly string[]).includes(v);

// Suchtext wie 0090 (gemeinsame Regel lib/euler/agentursuche-zeichen.ts): nur U+0020 am Rand kuerzen wie btrim,
// 3 bis 128 Codepoints, Steuerzeichen an jeder Stelle abgelehnt, NBSP u. a. zaehlen als Zeichen
export function pruefeSuchtext(v: unknown): string | null {
  return suchtextSql(v);
}

// 0090 fehlt (Funktion oder Tabelle unbekannt) -> "noch nicht eingerichtet"
export function fehltFunktion(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "PGRST202" || err.code === "42883" || err.code === "42P01" || err.code === "PGRST205" ||
    /does not exist|could not find the function/i.test(err.message ?? "");
}

// streng: Kalender, Uhrzeit, Pflicht zur Zeitzone (gemeinsam mit dem Sync, lib/euler/agentursuche-zeit.ts).
// Ungueltig -> null, kein Ersatzwert (Date.parse wuerde z. B. den 30. Februar still normalisieren).
const zeitOk = (v: unknown): v is string => isoZeitMitZone(v);
// Katalogname: gemeinsame Regel mit dem Sync (katalognameOk), inkl. hatSichtbaresZeichen -> bewusst strenger als 0090
const nameOk = katalognameOk;

// Treffer: nur agency_id (Ziffern) + name (1..256 Zeichen), hoechstens 25, ohne doppelte agency_id
function deuteTreffer(v: unknown): { liste: Treffer[]; verworfen: boolean } {
  if (!Array.isArray(v)) return { liste: [], verworfen: v != null };
  const liste: Treffer[] = [];
  const gesehen = new Set<string>();
  let verworfen = false;
  for (const t of v.slice(0, 25)) {
    const o = t && typeof t === "object" ? (t as Record<string, unknown>) : null;
    if (o && typeof o.agency_id === "string" && ZIFFERN.test(o.agency_id) && nameOk(o.name) && !gesehen.has(o.agency_id)) {
      gesehen.add(o.agency_id);
      liste.push({ agency_id: o.agency_id, name: o.name });
    } else verworfen = true;
  }
  if (v.length > 25) verworfen = true;
  return { liste, verworfen };
}

export function deuteZugang(v: unknown): Zugang | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (o.zugang !== "bereit" && o.zugang !== "halt" && o.zugang !== "kontingent_erschoepft") return null;
  return {
    zugang: o.zugang,
    grund: typeof o.grund === "string" && GRUND.test(o.grund) ? o.grund : null,
    zeit: zeitOk(o.zeit) ? o.zeit : null,
    eingang_at: zeitOk(o.eingang_at) ? o.eingang_at : null,
  };
}

function deuteAuftrag(v: unknown): { auftrag: Auftrag; verworfen: boolean } | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!istUuid(o.id) || !(STATUS as readonly string[]).includes(o.status as string) || !istBereich(o.bereich)) return null;
  const status = o.status as Status;
  // Treffer nur bei ok (Vertrag: sonst einheitlich leere Liste)
  const t = status === "ok" ? deuteTreffer(o.treffer) : { liste: [], verworfen: false };
  return {
    auftrag: {
      id: o.id,
      status,
      grund: typeof o.grund === "string" && GRUND.test(o.grund) ? o.grund : null,
      treffer: t.liste,
      has_more: status === "ok" || status === "leer" ? (typeof o.has_more === "boolean" ? o.has_more : null) : null,
      messzeit: zeitOk(o.messzeit) ? o.messzeit : null,
      angefragt_at: zeitOk(o.angefragt_at) ? o.angefragt_at : null,
      bereich: o.bereich,
    },
    verworfen: t.verworfen,
  };
}

// Antwort von euler_agentursuche_anfragen / euler_agentursuche_ansicht deuten
export function deuteAntwort(data: unknown): Ergebnis {
  if (!data || typeof data !== "object") return { art: "fehler" };
  const o = data as Record<string, unknown>;
  if (o.ok !== true) {
    const r = o.reason;
    if (r === "forbidden" || r === "not_found" || r === "zu_viele_offene" || r === "parameter_ungueltig") return { art: "abgelehnt", meldung: r };
    return { art: "fehler" };
  }
  const a = deuteAuftrag(o.auftrag);
  if (!a) return { art: "fehler" };
  return { art: "ok", auftrag: a.auftrag, warnung: o.warnung === "loeschlauf_ueberfaellig", zugang: deuteZugang(o.zugang), trefferVerworfen: a.verworfen };
}

// Antwort von euler_agentursuche_loeschlauf_ueberfaellig (Startseite ohne Auftrag)
export function deuteLoeschlauf(data: unknown): { art: "ok"; warnung: boolean } | { art: "abgelehnt"; meldung: Meldung } | { art: "fehler" } {
  if (!data || typeof data !== "object") return { art: "fehler" };
  const o = data as Record<string, unknown>;
  if (o.ok === true) return { art: "ok", warnung: o.ueberfaellig === true };
  return o.reason === "forbidden" ? { art: "abgelehnt", meldung: "forbidden" } : { art: "fehler" };
}

// Antwort von euler_agentursuche_zugang_ansicht() (Name vorlaeufig, Abgleich 00/04): {zugang, grund, zeit,
// eingang_at} oder null; eine Huelle {ok: true, zugang: {...}} wird ebenfalls angenommen.
// Unlesbar -> "nicht abrufbar" (kein Ersatzwert, kein "bereit").
export function deuteZugangAnsicht(data: unknown): { art: "ok"; zugang: Zugang | null } | { art: "fehler" } {
  if (data === null || data === undefined) return { art: "ok", zugang: null };
  if (typeof data !== "object") return { art: "fehler" };
  const o = data as Record<string, unknown>;
  if ("ok" in o) {
    if (o.ok !== true) return { art: "fehler" };
    if (o.zugang === null || o.zugang === undefined) return { art: "ok", zugang: null };
    const z = deuteZugang(o.zugang);
    return z ? { art: "ok", zugang: z } : { art: "fehler" };
  }
  const z = deuteZugang(o);
  return z ? { art: "ok", zugang: z } : { art: "fehler" };
}

// Zeit in Berliner Zeit, sekundengenau; ohne gueltige Zeit null (kein Ersatzwert)
export function berlinZeit(iso: string | null): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).format(new Date(t));
}
