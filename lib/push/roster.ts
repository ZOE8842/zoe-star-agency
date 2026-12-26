// 05 · Wochenempfänger aus serverseitiger Quelle: aktuelle Gruppen + bestätigte Einzelpersonen (z. B. Luana).
// Ergebnis = Zeilen für push_admin_roster (Migration 0070). Nur DE, nur aktive, nicht gesperrte Profile,
// je Backstage-ID genau einmal. Namen sind nie Schlüssel.

import type { PlanInput } from "@/lib/planung/core";

export interface RosterRow {
  creator_id: string;
  handle: string;
  language: "DE" | "FR" | "TR" | "EN";
  origin: "gruppe" | "einzeln";
  eligible: boolean;
  blocked_reason: string | null;
}

// 0102 (26.12.2026): Backstage-ID oder „@handle“ (Gruppenmitglied ohne Backstage-ID); @-Schlüssel = Handle der Zeile
const ID_RE = /^([0-9]{5,25}|@[a-z0-9._]{1,24})$/;
const HANDLE_RE = /^[a-zA-Z0-9._]{1,24}$/;

export function rosterRows(data: Pick<PlanInput, "groups" | "people">): { rows: RosterRow[]; problems: string[] } {
  const groups = data.groups.filter((g) => g.market === "DE" && g.current === true);
  const inGroup = new Set(groups.flatMap((g) => g.ids));
  // Eine Sperre gilt auch auf einer zweiten Zeile ohne Einzelbestätigung.
  const restrictions = new Map<string, string>();
  for (const p of data.people) {
    if (p.market !== "DE") continue;
    if (p.blocked) restrictions.set(p.id, "gesperrt");
    else if (!p.active && !restrictions.has(p.id)) restrictions.set(p.id, "inaktiv");
  }
  const rows = new Map<string, RosterRow>();
  const problems: string[] = [];
  const handles = new Map<string, string>();
  for (const p of data.people) {
    if (p.market !== "DE") continue;
    if (!ID_RE.test(p.id) || !HANDLE_RE.test(p.handle) || (p.id.startsWith("@") && p.id !== "@" + p.handle.toLowerCase())) {
      problems.push("Profil ohne gültige ID oder Handle"); continue;
    }
    const h = p.handle.toLowerCase();
    if (handles.has(h) && handles.get(h) !== p.id) { problems.push("Gleicher Handle mit zwei IDs"); continue; }
    handles.set(h, p.id);
    const member = inGroup.has(p.id);
    if (!member && p.extra !== true) continue;           // weder Gruppe noch bestätigte Einzelperson
    const lang = p.language;
    const restriction = restrictions.get(p.id);
    const prev = rows.get(p.id);
    if (prev && prev.handle !== p.handle) { problems.push("Gleiche ID mit zwei Handles"); prev.eligible = false; prev.blocked_reason = "widersprüchlich"; continue; }
    // Codex P2: eine Sperre/Inaktivität bei irgendeiner Zeile dieser ID bleibt bestehen
    const eligible = !restriction && (prev ? prev.eligible : true);
    rows.set(p.id, {
      creator_id: p.id, handle: p.handle,
      language: lang === "FR" || lang === "TR" || lang === "EN" ? lang : "DE",
      origin: member || prev?.origin === "gruppe" ? "gruppe" : "einzeln",
      eligible,
      blocked_reason: eligible ? null : prev && !prev.eligible ? prev.blocked_reason : restriction ?? null,
    });
  }
  // Nur ein vollständiger Abgleich darf bisherige Empfänger entfernen.
  const missing = [...inGroup].filter(id => !rows.has(id)).length;
  if (missing) problems.push("Fehlende Profile in aktuellen DE-Gruppen: " + missing);
  return { rows: [...rows.values()], problems };
}
