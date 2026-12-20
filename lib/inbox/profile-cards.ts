// 12 Inbox · Geteilte Profilkarten aus den eigenen Teilkonten zu Vorgaengen normalisieren
// (20.12.2026, Aura, Agent 04). Reine Funktionen OHNE Imports, testbar ohne Build
// (tests/inbox-profile-cards.test.cjs).
//
// Ausgangslage: In die Postfaecher der Teilkonten (ZOE Highlights, Dardan) teilen Leute
// TikTok-Profilkarten ("Schau dir @x an"). Dasselbe Profil kommt oft ueber BEIDE Konten.
// Ziel: genau EIN Vorgang je Creator, den Scout (03/21) und Nyra (11) gemeinsam nutzen.
//
// Regeln (gleich wie lib/recruiting/handle.ts):
//   * Identitaet = stabile Konto-ID (sec_uid). Der Handle ist nur Anzeige, nie Schluessel.
//   * Karten mit derselben sec_uid -> ein Vorgang, egal ueber welches Teilkonto, wie oft,
//     mit welchem Handle oder in welcher Schreibweise.
//   * Karten ohne gueltige sec_uid -> "in Klaerung", nie per Handle zusammengelegt und nie
//     einer Akte zugeordnet. Mehrere solche Karten mit gleichem Handle bleiben ein
//     gemeinsamer Klaerungsfall (nur Hinweis), ohne Identitaetsbehauptung.
//   * Widerspruch (dieselbe Karten-ID mit verschiedenen sec_uids) -> Karte in Klaerung.
//   * Abgleich mit der Masterliste nur ueber die sec_uid.
//   * Keine Rohnachrichten: nur Kartenfelder, kein Chattext, kein Absender-Klarname.
//   * Nichts wird versendet; der Vorgang ist nur eine Arbeitsliste.

export type InboxAccount = "zoe_highlights" | "dardan";
export const INBOX_ACCOUNTS: readonly InboxAccount[] = ["zoe_highlights", "dardan"];

// Eine geteilte Profilkarte, wie sie ein autorisierter Leser aus dem Postfach liefert
export interface ProfileCard {
  account: string; // Teilkonto, in dessen Postfach die Karte kam
  cardId: string; // stabile Nachrichten- bzw. Karten-ID des Teilkontos
  sharedAt: string; // ISO-Zeit
  secUid?: string | null; // Konto-ID des geteilten Profils
  handle?: string | null; // nur Anzeige
  market?: "DE" | "FR" | null; // falls aus dem Konto ableitbar, sonst null
}

export interface CaseSource {
  account: InboxAccount;
  cardId: string;
  sharedAt: string;
}

export interface InboxCase {
  caseId: string; // "c:<sec_uid>" - derselbe Schluessel fuer Scout und Nyra
  secUid: string;
  handle: string | null; // zuletzt gesehener gueltiger Handle (Anzeige)
  handlesSeen: string[]; // alle gueltigen Schreibweisen, sortiert
  sources: CaseSource[]; // jede Karte genau einmal, aelteste zuerst
  accounts: InboxAccount[]; // beteiligte Teilkonten
  firstAt: string;
  lastAt: string;
  inMaster: boolean; // nur per sec_uid
  consumers: ("scout" | "nyra")[]; // beide nutzen DENSELBEN Vorgang
}

export interface ClarifyCase {
  key: string; // "k:<handle>" oder "k:card:<account>:<cardId>"
  reason: "ohne_id" | "id_ungueltig" | "widerspruch";
  handle: string | null;
  sources: CaseSource[];
}

export interface InboxResult {
  cases: InboxCase[];
  clarify: ClarifyCase[];
  skipped: { invalid: number; duplicate: number; foreignAccount: number };
}

const SEC_UID_RE = /^[A-Za-z0-9_-]{20,128}$/; // wie recruit_watchlist.supporter_id (0069)
const HANDLE_RE = /^[a-z0-9._]{2,24}$/;
const CARD_ID_RE = /^[A-Za-z0-9:_.-]{1,128}$/;

export function normalizeHandle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const h = raw.replace(/\s+/g, "").toLowerCase().replace(/^@+/, "");
  return HANDLE_RE.test(h) && !h.startsWith(".") && !h.endsWith(".") ? h : null;
}

export function isSecUid(v: unknown): v is string {
  return typeof v === "string" && SEC_UID_RE.test(v) && /[A-Z]/.test(v);
}

function isAccount(v: unknown): v is InboxAccount {
  return v === "zoe_highlights" || v === "dardan";
}

// Codex P3: streng ISO 8601 mit 4-stelligem Jahr, echtes Kalenderdatum, Zeitzone Pflicht.
// "2026-02-30" oder erweiterte Jahre ("+010000") werden verworfen.
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
function validTime(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const m = ISO_RE.exec(v);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? "0"].map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) return null;
  if (h > 23 || mi > 59 || s > 59) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

export function buildCases(cards: ProfileCard[], master: Set<string>): InboxResult {
  const skipped = { invalid: 0, duplicate: 0, foreignAccount: 0 };
  // 1) Alle Varianten je Karte (Konto + Karten-ID) sammeln, BEVOR die Zeit geprueft wird
  //    (Codex P1): ein Widerspruch in der Konto-ID zaehlt auch, wenn eine Variante kaputt ist.
  const variants = new Map<string, ProfileCard[]>();
  for (const c of cards) {
    if (!isAccount(c.account)) {
      skipped.foreignAccount++;
      continue;
    }
    if (typeof c.cardId !== "string" || !CARD_ID_RE.test(c.cardId)) {
      skipped.invalid++;
      continue;
    }
    const k = c.account + ":" + c.cardId;
    const list = variants.get(k) ?? [];
    list.push(c);
    variants.set(k, list);
  }
  // 2) Je Karte deterministisch zusammenfuehren (Codex P2, unabhaengig von der Reihenfolge):
  //    verschiedene Konto-IDs oder verschiedene gueltige Handles -> Widerspruch;
  //    Zeit = frueheste gueltige Zeit; ohne gueltige Zeit -> verworfen.
  const seen = new Map<string, ProfileCard & { at: number }>();
  const conflict = new Set<string>();
  for (const [k, list] of variants) {
    skipped.duplicate += list.length - 1;
    const ids = new Set(list.map((c) => c.secUid ?? null));
    const handles = new Set(list.map((c) => normalizeHandle(c.handle)).filter((h): h is string => !!h));
    const times = list.map((c) => validTime(c.sharedAt)).filter((t): t is number => t !== null);
    if (ids.size > 1 || handles.size > 1) conflict.add(k);
    if (!times.length && !conflict.has(k)) {
      skipped.invalid++;
      continue;
    }
    // Widerspruch ohne gueltige Zeit bleibt sichtbar (Klaerung), Zeit dann unbekannt (NaN)
    const at = times.length ? Math.min(...times) : Number.NaN;
    seen.set(k, { ...list[0], handle: handles.size === 1 ? [...handles][0] : null, at });
  }

  // 3) gruppieren: nach sec_uid, sonst Klaerung; Reihenfolge numerisch nach Zeit (Codex P3)
  const byId = new Map<string, InboxCase>();
  const clarify = new Map<string, ClarifyCase>();
  const num = (t: number) => (Number.isFinite(t) ? t : Number.POSITIVE_INFINITY);
  const ordered = [...seen.entries()].sort((a, b) => num(a[1].at) - num(b[1].at) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const iso = (t: number) => (Number.isFinite(t) ? new Date(t).toISOString() : "unbekannt");
  for (const [k, c] of ordered) {
    const src: CaseSource = { account: c.account as InboxAccount, cardId: c.cardId, sharedAt: iso(c.at) };
    const handle = normalizeHandle(c.handle);
    if (conflict.has(k) || !isSecUid(c.secUid)) {
      const reason: ClarifyCase["reason"] = conflict.has(k) ? "widerspruch" : c.secUid ? "id_ungueltig" : "ohne_id";
      // ohne ID nur nach Handle buendeln (Hinweis), bei Widerspruch/ohne Handle je Karte
      const key = reason === "ohne_id" && handle ? "k:" + handle : "k:card:" + k;
      const cl = clarify.get(key) ?? { key, reason, handle, sources: [] };
      cl.sources.push(src);
      clarify.set(key, cl);
      continue;
    }
    const id = c.secUid;
    const cs = byId.get(id) ?? {
      caseId: "c:" + id,
      secUid: id,
      handle: null,
      handlesSeen: [],
      sources: [],
      accounts: [],
      firstAt: iso(c.at),
      lastAt: iso(c.at),
      inMaster: master.has(id),
      consumers: ["scout", "nyra"],
    };
    cs.sources.push(src);
    if (!cs.accounts.includes(src.account)) cs.accounts.push(src.account);
    if (handle) {
      cs.handle = handle; // neuester gueltiger Handle (Karten sind zeitlich sortiert)
      if (!cs.handlesSeen.includes(handle)) cs.handlesSeen.push(handle);
    }
    cs.lastAt = iso(c.at);
    byId.set(id, cs);
  }
  const cases = [...byId.values()].map((c) => ({
    ...c,
    accounts: [...c.accounts].sort(),
    handlesSeen: [...c.handlesSeen].sort(),
  }));
  cases.sort((a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt) || (a.caseId < b.caseId ? -1 : 1));
  return { cases, clarify: [...clarify.values()], skipped };
}
