// Update 7 · Dashboard "Heute" (Vorgabe Nesip 22.12.2026). Reine Funktionen ohne Laufzeit-Imports,
// damit Tests die Datei ohne Build laden (node --test, stripTypeScriptTypes).
//
// Quellen (nur LESEN mit der Admin-Sitzung, RLS, siehe lib/zoe-ui/heute-load.ts):
//   * backstage_extras (0081): review, abnormal, notices, announces, incentive je Markt
//   * backstage_leads / backstage_lead_runs (0081 Teil 2): vollstaendige Lead-Liste
//   * live_day_values.metrics (0081 Teil 3): Tageskennzahlen (lib/zoe-ui/day-value.ts)
// Regeln: fehlende Zahl = null mit Grund (nie 0), keine KI, kein externer Dienst,
// alle Fremdtexte werden erst in der Oberflaeche ueber esc() ausgegeben.

/** Ab diesem Alter gilt ein backstage_extras-Stand als veraltet (Leser laeuft alle 10 Min.). */
export const EXTRAS_STALE_MS = 60 * 60_000;
/** Anreiz-Rest im Fokus nur mit frischem Stand (Vorgabe: "nur frische Daten"). */
export const INCENTIVE_FRESH_MS = 90 * 60_000;
/** Bewerbungen/Nachrichten/Achtung im Fokus nur, wenn der Stand hoechstens so alt ist. */
export const FOCUS_SOURCE_MAX_MS = 24 * 3600_000;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown, max = 1000): string | null => (typeof v === "string" && v.trim() ? v.slice(0, max) : null);
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const time = (v: unknown): number | null => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};

// ── Anreize ─────────────────────────────────────────────────────────────────
export interface IncentiveRow {
  key: "stufe" | "aktivitaet" | "inkrementell";
  label: string;
  unit: "usd" | "percent" | "diamonds";
  ist: number | null;
  ziel: number | null;
  /** max(0, ziel - ist); null, wenn Ziel oder Ist fehlt */
  rest: number | null;
  /** 0..100, bei 100 begrenzt; null bei unbekanntem oder ungueltigem Ziel (dann kein Balken) */
  pct: number | null;
  /** Grund fuer fehlende Werte oder Bezug des Ziels */
  note: string;
}

/** Ist/Ziel -> Rest und Fortschritt. Kein Fortschritt ohne gueltiges Ziel (> 0). */
export function progress(ist: number | null, ziel: number | null): { rest: number | null; pct: number | null } {
  if (ziel === null || !Number.isFinite(ziel) || ziel <= 0) return { rest: null, pct: null };
  if (ist === null || !Number.isFinite(ist) || ist < 0) return { rest: null, pct: null };
  const rest = Math.max(0, ziel - ist);
  const pct = Math.min(100, Math.round((ist / ziel) * 1000) / 10);
  return { rest, pct };
}

/**
 * Drei schmale Anreiz-Zeilen aus backstage_extras.payload.incentive.
 * ANNAHMEN (Einheiten vom Haupt-PC noch zu bestaetigen, siehe Bericht):
 *   * Stufe: Ist = bonus_usd, Ziel = naechste Stufe aus stage.list (kleinstes target_usd > Ist;
 *     alle erreicht -> hoechstes Ziel, Rest 0). target_usd wird als USD wie bonus_usd gelesen.
 *   * Aktivitaet: Ist = valid_live_rate (Anteil <= 1 -> Prozent). Die Quelle liefert KEIN Ziel,
 *     deshalb kein Fortschritt.
 *   * Inkrementell: Ist = total_diamonds, Ziel = last_month.total_diamonds (Vormonat uebertreffen).
 */
export function incentiveRows(incentive: unknown): IncentiveRow[] {
  const inc = obj(incentive);
  if (!inc) return [];
  const rows: IncentiveRow[] = [];

  const bonus = num(inc.bonus_usd);
  const stage = obj(inc.stage);
  const targets = (Array.isArray(stage?.list) ? stage!.list : [])
    .map((s) => num(obj(s)?.target_usd))
    .filter((t): t is number => t !== null && t > 0)
    .sort((a, b) => a - b);
  let ziel: number | null = null;
  if (targets.length && bonus !== null) ziel = targets.find((t) => t > bonus) ?? targets[targets.length - 1];
  const s = progress(bonus, ziel);
  rows.push({
    key: "stufe", label: "Stufe", unit: "usd", ist: bonus, ziel, ...s,
    note: bonus === null ? "Bonus fehlt in der Quelle" : ziel === null ? "keine Stufenziele in der Quelle" : "Ziel = nächste Stufe",
  });

  const rateRaw = num(inc.valid_live_rate);
  const rate = rateRaw === null || rateRaw < 0 ? null : Math.round((rateRaw <= 1 ? rateRaw * 100 : rateRaw) * 100) / 100;
  rows.push({
    key: "aktivitaet", label: "Aktivität", unit: "percent", ist: rate, ziel: null, rest: null, pct: null,
    note: rate === null ? "gültige LIVE-Rate fehlt" : "gültige LIVE-Rate · Ziel nicht in der Quelle",
  });

  const dia = num(inc.total_diamonds);
  const prev = num(obj(inc.last_month)?.total_diamonds);
  const d = progress(dia, prev);
  rows.push({
    key: "inkrementell", label: "Inkrementell", unit: "diamonds", ist: dia, ziel: prev, ...d,
    note: dia === null ? "Diamanten fehlen in der Quelle" : prev === null ? "Vormonat fehlt in der Quelle" : "Ziel = Vormonat übertreffen",
  });
  return rows;
}

/** Monatsabschnitt: letzte 3 Tage des Anreizzeitraums (period_end) bzw. des Berliner Monats. */
export function daysLeft(periodEnd: number | null, now: number): number | null {
  if (periodEnd === null || periodEnd < now) return null;
  return Math.ceil((periodEnd - now) / 86_400_000);
}

// ── Backstage-Benachrichtigungen (Glocke) ──────────────────────────────────
/**
 * Feste deutsche Texte je template_id (zuerst) oder type. KEINE KI, kein externer Dienst.
 * Stand 22.12.2026: Kennungen aus backstage_extras.notices (DE und FR, Lauf 06:26), die
 * Ueberschriften sind aus dem Backstage-Wortlaut abgeleitet, OHNE Namen und Zahlen.
 * Der vollstaendige Wortlaut (mit Namen/Zahlen) steht darunter als "Original".
 * type (0/1) ist zu grob fuer eine eigene Uebersetzung, deshalb nur template_id.
 * Unbekannte Kennungen erscheinen weiter im Original mit "nicht übersetzt".
 */
export const NOTICE_TEXTS: Record<string, string> = {
  "template:4": "Creator ist der Agentur beigetreten",
  "template:8": "Creator hat gegen die Community-Richtlinien verstoßen",
  "template:11": "Creator ist aus der Agentur ausgestiegen",
  "template:7564753875681722380": "Kampagne: Platz in der Rangliste ansehen",
  "template:7599510194799820812": "Kampagnenbericht: Diamanten",
  "template:7615187248434233355": "Weitere Vorteile freischaltbar (Business Essentials)",
  "template:7616258683126743052": "Kampagnenbericht: Diamanten",
  "template:7655251361268875271": "Neue Bewerbungen rechtzeitig bewerten",
  "template:7681492501022228498": "Creator hat gegen Plattformregeln verstoßen",
  "template:7681503460499456018": "Widerspruch eines Creators abgelehnt",
};

export interface NoticeView {
  id: string;
  /** deutscher Text oder Original */
  text: string;
  translated: boolean;
  /** Originaltext (nur wenn uebersetzt, zum Nachlesen) */
  original: string | null;
  linkText: string | null;
  at: number | null;
}

export function translateNotice(item: unknown, table: Record<string, string> = NOTICE_TEXTS): NoticeView | null {
  const n = obj(item);
  if (!n) return null;
  const id = str(n.id, 80);
  if (!id) return null;
  const tpl = str(n.template_id, 80);
  const type = str(n.type, 80);
  const original = str(n.text, 1000);
  const de = (tpl && Object.prototype.hasOwnProperty.call(table, "template:" + tpl) ? table["template:" + tpl] : null)
    ?? (type && Object.prototype.hasOwnProperty.call(table, "type:" + type) ? table["type:" + type] : null);
  return {
    id,
    text: de ?? original ?? "(ohne Text)",
    translated: de !== null,
    original: de !== null ? original : null,
    linkText: str(n.link_text, 200),
    at: time(n.created_at),
  };
}

// ── Extras gesamt ───────────────────────────────────────────────────────────
export interface Applicant { handle: string; appliedAt: number | null }

export interface ExtrasView {
  at: number;
  stale: boolean;
  /** "Zur Überprüfung" = review.items mit item_key 4; null = Eintrag fehlt */
  review: number | null;
  applicants: Applicant[];
  applicantsAt: number | null;
  notices: { total: number | null; unread: number | null; items: NoticeView[] } | null;
  /** Summe der Auffaelligkeiten; null = Abschnitt fehlt */
  abnormal: { total: number | null; expiring: number | null; decrease: number | null; audience: number | null } | null;
  incentive: { rows: IncentiveRow[]; at: number | null; periodEnd: number | null; fresh: boolean } | null;
}

const HANDLE_RE = /^[a-z0-9._]{1,64}$/;
export const cleanHandle = (h: unknown): string | null => {
  const s = typeof h === "string" ? h.trim().replace(/^@/, "").toLowerCase() : "";
  return HANDLE_RE.test(s) ? s : null;
};

export function readExtras(row: { scraped_at: unknown; payload: unknown } | null, now: number): ExtrasView | null {
  if (!row) return null;
  const at = time(row.scraped_at);
  const p = obj(row.payload);
  if (at === null || !p) return null;
  const review = obj(p.review);
  const items = Array.isArray(review?.items) ? review!.items : [];
  const four = items.map(obj).find((i) => i && Number(i.item_key) === 4);
  const count = four ? num(four.count) : null;
  const ap = obj(review?.applicants);
  const applicants: Applicant[] = (Array.isArray(ap?.items) ? ap!.items : [])
    .map((a) => ({ handle: cleanHandle(obj(a)?.handle), appliedAt: time(obj(a)?.applied_at) }))
    .filter((a): a is Applicant => a.handle !== null)
    .sort((a, b) => (b.appliedAt ?? -Infinity) - (a.appliedAt ?? -Infinity));

  const no = obj(p.notices);
  const notices = no
    ? {
        total: num(no.total),
        unread: num(no.unread),
        items: (Array.isArray(no.items) ? no.items : []).map((i) => translateNotice(i)).filter((x): x is NoticeView => x !== null),
      }
    : null;

  const ab = obj(p.abnormal);
  const abnormal = ab
    ? (() => {
        const parts = [num(ab.relationship_expiring), num(ab.irregular_decrease), num(ab.audience_and_revenue)];
        // Codex-P2: Gesamtzahl nur, wenn alle drei Werte belegt sind (sonst keine Scheinsumme bis hin zu 0)
        const complete = parts.every((x) => x !== null);
        return { total: complete ? (parts as number[]).reduce((a, b) => a + b, 0) : null, expiring: parts[0], decrease: parts[1], audience: parts[2] };
      })()
    : null;

  const inc = obj(p.incentive);
  const incAt = inc ? time(inc.update_time) ?? at : null;
  const incentive = inc
    ? { rows: incentiveRows(inc), at: incAt, periodEnd: time(inc.period_end), fresh: incAt !== null && now - incAt <= INCENTIVE_FRESH_MS && now - at <= INCENTIVE_FRESH_MS }
    : null;

  return {
    at, stale: now - at > EXTRAS_STALE_MS, review: count, applicants: applicants.slice(0, 50), applicantsAt: time(ap?.scraped_at),
    notices, abnormal, incentive,
  };
}

// ── Lead-Liste ("Alle ansehen") ─────────────────────────────────────────────
export interface LeadRow {
  handle: string;
  applied_at: string | null;
  invite_check_status: number | null;
  has_joined_agency: number | null;
  is_applied: number | null;
  first_seen_at: string;
  last_seen_at: string;
}

export interface LeadView {
  handle: string;
  appliedAt: number | null;
  firstSeen: number | null;
  lastSeen: number | null;
  /** last_seen_at aelter als der letzte vollstaendige Lauf -> nicht mehr in Backstage */
  gone: boolean;
  joined: boolean | null;
  applied: boolean | null;
  inviteStatus: number | null;
  profileUrl: string;
}

/** "Nicht mehr in Backstage", wenn last_seen_at vor dem letzten Komplettlauf liegt. Ohne Lauf: nie. */
export function isGone(lastSeen: string | null, fullAt: string | null): boolean {
  const l = time(lastSeen), f = time(fullAt);
  return l !== null && f !== null && l < f;
}

/** Externer Profil-Link nur fuer gueltige Handles (sonst leer). */
export function profileUrl(handle: string): string {
  const h = cleanHandle(handle);
  return h ? "https://www.tiktok.com/@" + h : "";
}

const flag = (v: number | null) => (v === null ? null : v === 1);

export function leadView(r: LeadRow, fullAt: string | null): LeadView | null {
  const h = cleanHandle(r.handle);
  if (!h) return null;
  return {
    handle: h, appliedAt: time(r.applied_at), firstSeen: time(r.first_seen_at), lastSeen: time(r.last_seen_at),
    gone: isGone(r.last_seen_at, fullAt), joined: flag(r.has_joined_agency), applied: flag(r.is_applied),
    inviteStatus: r.invite_check_status, profileUrl: profileUrl(h),
  };
}

export const LEAD_PAGE = 50;

/** Suche: nur Handle-Zeichen, sonst leer (kein freier Filtertext an die Datenbank). */
export function cleanSearch(q: unknown): string {
  return typeof q === "string" ? q.toLowerCase().replace(/^@/, "").replace(/[^a-z0-9._]/g, "").slice(0, 64) : "";
}
