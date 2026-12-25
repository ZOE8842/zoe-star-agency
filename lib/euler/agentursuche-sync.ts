// Agentursuche (Weg b, TAKT-1732) · Logik der Sync-Endpunkte fuer den Haupt-PC · ENTWURF.
// Vertrag: tools/EULER_AGENTURSUCHE_VERTRAG.md (Agent 04), Datenbank: supabase/entwurf/0090 (NICHT eingespielt).
// Die Routen unter app/api/sync/agentursuche/* rufen nur diese Funktionen; diese rufen nur die 0090-RPCs
// euler_agentursuche_offen / _uebernahme / _ergebnis / _zugang_melden (service_role). Kein Tabellenzugriff.
// Datenschutz: Suchtexte, Tokens und Treffer werden nie protokolliert (kein console, kein Sentry) und
// Fehlermeldungen der Datenbank nie nach aussen gegeben.
// Die Datenbank prueft alles noch einmal (euler__grund_ok, euler__treffer_ok); die Route lehnt vorher ab,
// damit nichts Unzulaessiges die Datenbank erreicht.
import { z } from "zod";
import { katalognameOk, suchtextGespeichertOk } from "./agentursuche-zeichen";

// SCOUTDATUM-0552: hoechstens drei Auftraege je Abruf, serverseitig, egal welches Limit kommt
export const OFFEN_MAX = 3;
export const MAX_BODY_BYTES = 40_000; // 25 Treffer x 256 Zeichen (auch mehrbytig) passen sicher hinein

// Zulaessige Gruende je Status (Vertrag Abschnitt 3, DIREKTPRUEFUNG-0545), identisch mit euler__grund_ok.
// "uebernahme_frist" setzt nur der Server und fehlt hier bewusst; "abgelaufen", "offen", "in_arbeit" meldet
// der Haupt-PC nie.
export const GRUENDE = {
  ok: [null],
  leer: [null],
  abgelehnt: ["zugang_abgelehnt"],
  limitiert: ["kontingent_euler"],
  unklar: ["ausgang_unklar"],
  gesperrt: ["aus", "halt", "belegt", "sperre_unmoeglich", "kontingent_erschoepft", "kontingent_unlesbar",
    "kontingent_unschreibbar", "kontrollordner_fehlt", "ohne_sperre", "raum_nicht_zugelassen",
    "route_nicht_freigegeben", "schalter_aus", "schluessel_fehlt", "tls_pflicht", "unverified_code", "unbekannt"],
  fehler: ["invalid", "api_error", "http_error", "conflict"],
  ungueltig: ["parameter_ungueltig"],
} as const satisfies Record<string, readonly (string | null)[]>;
export type MeldeStatus = keyof typeof GRUENDE;
const STATUS = Object.keys(GRUENDE) as [MeldeStatus, ...MeldeStatus[]];

// Antwortform fuer den Aufrufer: HTTP-Status plus Koerper (die Route macht daraus die NextResponse)
export type Antwort = { status: number; body: Record<string, unknown> };
// Minimal-Schnittstelle des Supabase-Service-Clients (nur rpc), damit Tests eine Attrappe einsetzen koennen
export type RpcClient = {
  rpc: (name: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

const KONFLIKT: Antwort = { status: 409, body: { code: 409 } };
const FEHLT: Antwort = { status: 503, body: { ok: false, reason: "store_unavailable" } };
const INTERN: Antwort = { status: 500, body: { ok: false, reason: "failed" } };

// 0090 noch nicht eingespielt (Funktion fehlt) -> 503 wie die anderen Sync-Routen; sonst 500 ohne Details
function dbFehler(err: { code?: string; message?: string }): Antwort {
  const fehlt = err.code === "42883" || err.code === "42P01" || err.code === "PGRST202" || err.code === "PGRST205" ||
    /does not exist|could not find/i.test(err.message ?? "");
  return fehlt ? FEHLT : INTERN;
}

// Koerper lesen (Codex-P2): Content-Length ueber dem Limit -> sofort 413, ohne zu lesen; sonst Strom lesen und
// Bytes zaehlen, bei mehr als MAX_BODY_BYTES abbrechen (413), ohne den Rest zu puffern. Kein JSON -> 400.
// Lesefehler werfen weiter und landen in der Fehlerbehandlung der Route (500 ohne Details).
const ZU_GROSS: Antwort = { status: 413, body: { ok: false, reason: "too_large" } };
export type KoerperQuelle = { headers: { get(name: string): string | null }; body: ReadableStream<Uint8Array> | null };

export async function leseKoerper(req: KoerperQuelle): Promise<{ ok: true; raw: unknown } | { ok: false; antwort: Antwort }> {
  const cl = req.headers.get("content-length");
  if (cl !== null && /^\d+$/.test(cl.trim()) && Number(cl.trim()) > MAX_BODY_BYTES) return { ok: false, antwort: ZU_GROSS };
  const teile: Uint8Array[] = [];
  let n = 0;
  if (req.body) {
    const reader = req.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => undefined); // Rest nicht mehr lesen
        return { ok: false, antwort: ZU_GROSS };
      }
      teile.push(value);
    }
  }
  try {
    return { ok: true, raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(teile))) };
  } catch {
    return { ok: false, antwort: { status: 400, body: { ok: false, reason: "bad_json" } } };
  }
}

// ---------------------------------------------------------------------------------------------------------
// GET offen
// Codex-P2: UUIDs am Eingang kanonisch klein (PostgreSQL liefert sie klein zurueck)
const UUID = z.string().uuid().transform((s) => s.toLowerCase());
// Suchtext: gemeinsame Regel lib/euler/agentursuche-zeichen.ts (Massstab 0090)
const OffenItem = z.object({
  id: UUID,
  // wie die Tabellenpruefung von 0090: bereits gekuerzt (nur U+0020, btrim), 3..128 Codepoints, keine Steuerzeichen
  query: z.string().refine(suchtextGespeichertOk, "query"),
  gueltig_bis: z.string().min(1).max(40),
}).strip();

// Limit aus der Anfrage: nur ganze Zahlen werden beachtet, immer auf 0..3 begrenzt; sonst 3
export function offenLimit(param: string | null): number {
  if (param === null || !/^-?\d{1,6}$/.test(param)) return OFFEN_MAX;
  return Math.min(Math.max(Number(param), 0), OFFEN_MAX);
}

export async function holeOffen(sb: RpcClient, limitParam: string | null): Promise<Antwort> {
  const r = await sb.rpc("euler_agentursuche_offen", { p_limit: offenLimit(limitParam) });
  if (r.error) return dbFehler(r.error);
  const d = r.data as { items?: unknown } | null;
  if (!d || !Array.isArray(d.items)) return INTERN;
  // zusaetzlich hier auf 3 begrenzen und nur die drei Vertragsfelder herausgeben.
  // Codex-P2: Ein unerwarteter Eintrag wird uebersprungen und nur gezaehlt (ohne Inhalt, ohne Protokoll),
  // statt den ganzen Abruf mit 500 scheitern zu lassen. Begruendung: Der Eintrag bleibt "offen" und wird vom
  // Server nach 15 min "abgelaufen", ohne Euler-Abruf; die gueltigen Auftraege laufen weiter. Ein 500 wuerde
  // dagegen alle Auftraege bis zum Ablauf blockieren.
  const items = [];
  let uebersprungen = 0;
  for (const it of d.items.slice(0, OFFEN_MAX)) {
    const p = OffenItem.safeParse(it);
    if (p.success) items.push(p.data);
    else uebersprungen++;
  }
  return { status: 200, body: { items, count: items.length, uebersprungen } };
}

// ---------------------------------------------------------------------------------------------------------
// POST uebernahme {id}
const UebernahmeBody = z.object({ id: UUID }).strict();
const UebernahmeRpc = z.object({ code: z.literal(200), id: UUID, token: UUID });
// Codex-P2: Liefert die Datenbank 200, aber eine abweichende id oder kein gueltiges Token, antwortet die Route 409
// (nicht bestaetigt). Der Haupt-PC fragt dann nicht bei Euler ab. Die Zeile steht serverseitig auf in_arbeit mit
// einem nie ausgelieferten Token und zaehlt bis zur Uebernahmefrist (3 min) zu den hoechstens 3 in Arbeit; danach
// setzt der Server laut Vertrag unklar/uebernahme_frist. Ein Ergebnis ist ohne Token nicht meldbar, die Zeile
// bleibt unklar (kein neuer Abruf, Neuanfrage nur per Admin-Klick). Sie bleibt nicht dauerhaft haengen.

export async function uebernehmen(sb: RpcClient, raw: unknown): Promise<Antwort> {
  const p = UebernahmeBody.safeParse(raw);
  if (!p.success) return KONFLIKT; // Haupt-PC ueberspringt den Auftrag, nichts wird uebernommen
  const r = await sb.rpc("euler_agentursuche_uebernahme", { p_id: p.data.id });
  if (r.error) return dbFehler(r.error);
  const d = r.data as { code?: unknown } | null;
  if (d && d.code === 409) return KONFLIKT; // auch "limit" (3 in Arbeit): Grund bleibt intern
  if (!d || d.code !== 200) return INTERN; // unbekannte Antwortform
  const ok = UebernahmeRpc.safeParse(d);
  if (!ok.success || ok.data.id !== p.data.id) return KONFLIKT;
  return { status: 200, body: { code: 200, id: ok.data.id, token: ok.data.token } };
}

// ---------------------------------------------------------------------------------------------------------
// POST ergebnis {id, token, status, grund?, treffer?, has_more?, messzeit?}
const Treffer = z.object({
  agency_id: z.string().regex(/^[1-9][0-9]{0,19}$/), // nur Ziffern, wie euler__treffer_ok
  // gemeinsame Regel mit der Admin-Ansicht: btrim-Kuerzung nur U+0020, 1..256 Codepoints, keine Steuerzeichen,
  // dazu hatSichtbaresZeichen -> bewusst strenger als 0090 (Name nur aus NBSP/ZWJ/BOM ergibt 409)
  name: z.string().refine(katalognameOk, "name"),
}).strict(); // genau zwei Felder, alles andere (contact, URLs, tiktok_user_id ...) -> 409

// messzeit = Uhrzeit des Haupt-PC direkt nach der Euler-Antwort (keine Euler-Zeit). ISO 8601 mit Datum und Uhrzeit.
const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?(Z|[+-](\d{2}):(\d{2}))?$/;

// Codex-P2: kalendarisch pruefen (Rueckrechnung von Jahr, Monat, Tag), damit z. B. der 31. Februar nicht erst in
// PostgreSQL scheitert (22008 -> 500). Jahr ab 1, Stunde 0..23, Minute/Sekunde 0..59, Offset bis 15:59.
export function messzeitGueltig(s: string): boolean {
  const m = ISO.exec(s);
  if (!m) return false;
  const [j, mo, t, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  const se = m[6] === undefined ? 0 : Number(m[6]);
  if (j < 1 || mo < 1 || mo > 12 || t < 1 || h > 23 || mi > 59 || se > 59) return false;
  if (m[9] !== undefined && (Number(m[9]) > 15 || Number(m[10]) > 59)) return false;
  const d = new Date(Date.UTC(2000, mo - 1, t));
  d.setUTCFullYear(j);
  return d.getUTCFullYear() === j && d.getUTCMonth() === mo - 1 && d.getUTCDate() === t;
}
const MIT_ZONE = /(Z|[+-]\d{2}:\d{2})$/;

const ErgebnisBody = z.object({
  id: UUID,
  token: UUID,
  status: z.enum(STATUS),
  grund: z.string().regex(/^[a-z0-9_]{1,40}$/).nullable().optional(),
  // doppelte agency_id -> 409, wie euler__treffer_ok (Stand 04 @ 6ff08a0)
  treffer: z.array(Treffer).max(25)
    .refine((t) => new Set(t.map((x) => x.agency_id)).size === t.length, "agency_id doppelt")
    .nullable().optional(),
  has_more: z.boolean().nullable().optional(),
  messzeit: z.string().max(40).refine(messzeitGueltig, "messzeit").nullable().optional(),
}).strict(); // kein erledigt_at, keine Rohdaten, keine Zusatzfelder

export type Ergebnis = z.infer<typeof ErgebnisBody>;

// Fachpruefung wie in 0090 (Gruende je Status, Treffer nur bei ok, has_more nur bei ok/leer)
export function ergebnisFehler(e: Ergebnis): string | null {
  const grund = e.grund ?? null;
  if (!(GRUENDE[e.status] as readonly (string | null)[]).includes(grund)) return "grund";
  const treffer = e.treffer ?? [];
  if (e.status === "ok") {
    if (treffer.length < 1) return "treffer";
    if (typeof e.has_more !== "boolean") return "has_more";
  } else {
    if (treffer.length > 0) return "treffer";
    if (e.status === "leer" ? typeof e.has_more !== "boolean" : e.has_more != null) return "has_more";
  }
  return null;
}

// Messzeit ohne Zeitzone gilt als ungueltig und wird leer gespeichert (Vertrag Abschnitt 2: "sonst leer").
// Ob sie vor der Anfrage oder nach dem Eingang liegt, prueft die Datenbank (dann ebenfalls leer).
export function messzeitFuerDb(m: string | null | undefined): string | null {
  return m != null && MIT_ZONE.test(m) ? m : null;
}

export async function melden(sb: RpcClient, raw: unknown): Promise<Antwort> {
  const p = ErgebnisBody.safeParse(raw);
  // Unzulaessige Meldungen -> 409 (Vertrag); der Haupt-PC nimmt sie dann aus dem Spool und wiederholt nicht
  if (!p.success || ergebnisFehler(p.data)) return KONFLIKT;
  const e = p.data;
  const r = await sb.rpc("euler_agentursuche_ergebnis", {
    p_id: e.id,
    p_token: e.token,
    p_status: e.status,
    p_grund: e.grund ?? null,
    p_treffer: e.status === "ok" ? e.treffer : [],
    p_has_more: e.status === "ok" || e.status === "leer" ? e.has_more : null,
    p_messzeit: messzeitFuerDb(e.messzeit),
  });
  if (r.error) return dbFehler(r.error);
  const code = (r.data as { code?: unknown } | null)?.code;
  if (code === 200) return { status: 200, body: { code: 200 } };
  if (code === 409) return KONFLIKT;
  return INTERN;
}

// ---------------------------------------------------------------------------------------------------------
// POST zustand {zugang, grund?, zeit} (Vertrag Abschnitt 5, Stand 04 @ 6ff08a0)
// Zugangszustand des Haupt-PC, damit die Ansicht einen Halt des Euler-Zugangs zeigt. Ein aelterer Zustand
// ueberschreibt keinen neueren (prueft die Datenbank; Antwort trotzdem 200).
export const ZUGAENGE = ["bereit", "halt", "kontingent_erschoepft"] as const;
export const ZUKUNFT_MAX_MS = 5 * 60_000; // Uhrabweichung des Haupt-PC

const ZustandBody = z.object({
  zugang: z.enum(ZUGAENGE),
  grund: z.string().regex(/^[a-z0-9_]{1,40}$/).nullable().optional(),
  // zeit = Uhrzeit des Haupt-PC; Pflicht mit Zeitzone und kalendarisch gueltig
  zeit: z.string().max(40).refine((t) => messzeitGueltig(t) && MIT_ZONE.test(t), "zeit"),
}).strict();

export async function zustandMelden(sb: RpcClient, raw: unknown, jetzt: number = Date.now()): Promise<Antwort> {
  const p = ZustandBody.safeParse(raw);
  if (!p.success) return KONFLIKT;
  const d = p.data;
  // grund nur bei halt oder kontingent_erschoepft
  if (d.zugang === "bereit" && d.grund != null) return KONFLIKT;
  // hoechstens 5 Minuten in der Zukunft (die Datenbank prueft dasselbe noch einmal)
  if (Date.parse(d.zeit) > jetzt + ZUKUNFT_MAX_MS) return KONFLIKT;
  const r = await sb.rpc("euler_agentursuche_zugang_melden", { p_zugang: d.zugang, p_grund: d.grund ?? null, p_zeit: d.zeit });
  if (r.error) return dbFehler(r.error);
  const code = (r.data as { code?: unknown } | null)?.code;
  if (code === 200) return { status: 200, body: { code: 200 } };
  if (code === 409) return KONFLIKT;
  return INTERN;
}
