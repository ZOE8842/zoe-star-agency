// ZOE Akademie 1.7 · Status je Person und Markt: Star Creator, LIVE PRO, Graduierung (Agent 07, 20.12.2026).
// Reine Funktionen ohne Imports (Tests laden die Datei ohne Build). Jede Angabe trägt Quelle und Stand.
//
// Quellen:
//   Star Creator  : Wochenvergleich creator_vergleich_*.xlsx (Backstage-Tab "Star Creator"), im Akademie-Datenstand
//   LIVE PRO      : keine belegte Quelle je Person (nur Ranglisten-Bilder vom 17.11.; eigene Kriterien brauchen
//                   die Zuschauerzahl ACU, die nicht vorliegt) -> immer "–" mit Grund, nie geschätzt
//   Graduierung   : creator_backstage_meta (0059): Backstage-Text graduation_status_label, Betreuungsbeginn.
//                   Die drei Monate sind aus dem Betreuungsbeginn ABGELEITET und so gekennzeichnet.

export type Market = "DE" | "FR";

export interface StarInfo { reached: boolean | null; days: number | null; at: string }
export interface Profile { id: string; handle: string; market: Market; star: StarInfo | null }
export interface GradRow {
  tiktok_handle_normalized: string;
  graduation_status_label: string | null;
  management_period_start: string | null;
  is_new_creator: boolean | null;
  synced_at: string | null;
  // Codex P2 (Update 3): Quellmarkt und Backstage-ID aus raw_snapshot, nur zur Prüfung der Zuordnung
  markt?: string | null;
  creator_id?: string | null;
}

// Passt der Backstage-Eintrag zur Person? Handle allein reicht nicht:
//   * vorhandene Backstage-ID muss zur ID der Person passen (Person-ID = Backstage creator_id oder @Handle)
//   * vorhandener Quellmarkt muss zum Markt der Person passen
//   * ohne Marktangabe nur für DE-Profile (FR-Einträge tragen seit 20.12. ausdrücklich FR), gekennzeichnet
export function gradMatch(p: { id: string; market: Market }, g: GradRow): { ok: true; note: string } | { ok: false; why: string } {
  const id = g.creator_id ? String(g.creator_id) : "";
  if (id && /^[0-9]{5,25}$/.test(p.id) && id !== p.id) return { ok: false, why: "Backstage-ID passt nicht zur Person" };
  // Codex P2: Eintrag mit ID, Person nur mit @Handle -> Gleichheit nicht belegbar, ablehnen
  if (id && !/^[0-9]{5,25}$/.test(p.id)) return { ok: false, why: "Backstage-ID vorhanden, Person ohne ID: Zuordnung nicht belegbar" };
  const m = g.markt === "DE" || g.markt === "FR" ? g.markt : null;
  if (m && m !== p.market) return { ok: false, why: `Backstage-Eintrag gehört zu Markt ${m}` };
  if (!m && p.market !== "DE") return { ok: false, why: "Markt des Backstage-Eintrags unbekannt" };
  return { ok: true, note: id && id === p.id ? "per ID" : m ? `Markt ${m}` : "ohne Marktfeld, nur DE" };
}

export interface Cell { text: string; source: string; why?: string }

export interface StatusRow {
  handle: string;
  market: Market;
  star: Cell;
  livePro: Cell;
  graduation: Cell;
  months: { month: string; derived: true }[]; // leer, wenn kein Betreuungsbeginn vorliegt
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

// Monat des Betreuungsbeginns und die zwei Folgemonate (Graduierungszeitraum laut Backstage: 3 Monate)
export function graduationMonths(start: string | null): string[] {
  if (!start || !ISO_DAY.test(start.slice(0, 10))) return [];
  const y = Number(start.slice(0, 4)), m = Number(start.slice(5, 7)) - 1;
  if (!Number.isFinite(y) || m < 0 || m > 11) return [];
  return [0, 1, 2].map((k) => new Date(Date.UTC(y, m + k, 1)).toISOString().slice(0, 7));
}

const dDay = (s: string) => s.slice(8, 10) + "." + s.slice(5, 7) + "." + s.slice(0, 4);

export function starCell(star: StarInfo | null, sourceFile: string | null): Cell {
  // Codex P2: ohne benannte Quelldatei gilt kein Wert als belegt
  if (!sourceFile) return { text: "–", source: "keine", why: "Wochenvergleich für diesen Markt fehlt" };
  const source = `Wochenvergleich ${sourceFile}`;
  if (!star) return { text: "–", source, why: "nicht im Wochenvergleich" };
  if (star.reached === null) return { text: "–", source, why: "Wert nicht eindeutig" };
  const days = star.days === null ? "" : ` · ${star.days.toLocaleString("de-DE")} Star-Tage`;
  return { text: (star.reached ? "Star erreicht" : "nicht erreicht") + days + ` (Stand ${dDay(star.at)})`, source };
}

export const LIVE_PRO: Cell = { text: "–", source: "keine", why: "keine belegte Quelle je Person (ACU fehlt)" };

export function gradCell(row: GradRow | undefined, readable: boolean): Cell {
  const source = "Backstage (creator_backstage_meta)";
  if (!readable) return { text: "–", source, why: "Datenbank nicht lesbar" };
  if (!row) return { text: "–", source, why: "kein Backstage-Eintrag" };
  if (!row.graduation_status_label) return { text: "–", source, why: "kein Text in Backstage" };
  const at = row.synced_at && Number.isFinite(Date.parse(row.synced_at)) ? ` (Stand ${dDay(new Date(row.synced_at).toISOString())})` : "";
  return { text: row.graduation_status_label.slice(0, 80) + at, source };
}

export function buildStatusRows(
  profiles: Profile[],
  grad: GradRow[] | null,
  starSource: Partial<Record<Market, { file: string }>>,
): StatusRow[] {
  const byHandle = new Map<string, GradRow | null>();
  for (const g of grad ?? []) {
    const h = String(g.tiktok_handle_normalized ?? "").toLowerCase();
    if (h) byHandle.set(h, byHandle.has(h) ? null : g); // doppelt = nicht eindeutig
  }
  return profiles
    .map((p) => {
      const h = p.handle.toLowerCase();
      const raw = byHandle.get(h);
      // Codex P2: Zuordnung erst nach ID- und Marktprüfung, sonst kein Status und keine Monate
      const check = raw ? gradMatch(p, raw) : null;
      const g = raw && check && check.ok ? raw : raw === null ? null : undefined;
      const graduation = raw === null
        ? { text: "–", source: "Backstage (creator_backstage_meta)", why: "mehrere Einträge, nicht eindeutig" }
        : check && !check.ok
          ? { text: "–", source: "Backstage (creator_backstage_meta)", why: check.why }
          : { ...gradCell(g ?? undefined, grad !== null), ...(check && check.ok ? { source: `Backstage (creator_backstage_meta, ${check.note})` } : {}) };
      return {
        handle: p.handle, market: p.market,
        star: starCell(p.star, starSource[p.market]?.file ?? null),
        livePro: LIVE_PRO,
        graduation,
        months: g ? graduationMonths(g.management_period_start).map((month) => ({ month, derived: true as const })) : [],
      };
    })
    .sort((a, b) => a.market.localeCompare(b.market) || a.handle.localeCompare(b.handle));
}
