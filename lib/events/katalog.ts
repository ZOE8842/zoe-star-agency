// 16 · Events, gemeinsame Liste TikTok + ZOE (Paket 1.8.1, ChatGPT; übernommen 20.12.2026 von Aura).
// catalog() und crewPosition() sind die Paketfunktionen, Logik unverändert, nur Typen ergänzt.
// Regeln: Schlüssel = Herkunft + ID, keine Zuordnung über den Namen, Veranstalter (origin) und technische
// Quelle (quelle) sind getrennte Angaben, keine Vermischung von ZOE- und TikTok-Punkten, keine Teilnahme,
// keine Prämie, keine FR-Zuordnung aus der Link-Sprache.

export type Origin = "tiktok" | "zoe";
export type Filter = "all" | Origin;
export interface EventZeile {
  origin?: Origin; activityId?: string; id?: string; title: string; url?: string | null;
  quelle?: string; [k: string]: unknown;
}
export interface KatalogZeile extends EventZeile { origin: Origin; key: string }

// Merge both event sources for an already authorized regional selection.
// No network, persistence, payout, or inference of registration rights.
export function catalog(tiktok: EventZeile[], own: EventZeile[], filter: Filter = "all"): KatalogZeile[] {
  if (!["all", "tiktok", "zoe"].includes(filter)) throw Error("Filter prüfen");
  const out = new Map<string, KatalogZeile>();
  for (const [origin, rows] of [["tiktok", tiktok], ["zoe", own]] as [Origin, EventZeile[]][]) {
    for (const row of rows) {
      const id = origin === "tiktok" ? row.activityId : row.id;
      if (typeof id !== "string" || !id.trim() || typeof row.title !== "string" || !row.title.trim() ||
         (row.origin && row.origin !== origin)) throw Error("Quelle, Titel oder ID prüfen");
      const key = origin + ":" + id;
      if (origin === "tiktok") {
        if (!/^\d+$/.test(id)) throw Error("Kampagnen-ID prüfen");
        if (row.url != null) {
          const u = new URL(row.url);
          if (u.origin !== "https://www.tiktok.com" || u.username || u.password ||
             u.searchParams.getAll("activityId").length !== 1 || u.searchParams.get("activityId") !== id) throw Error("Kampagnenlink prüfen");
        }
      }
      if (out.has(key)) {
        if (out.get(key)!.title !== row.title) throw Error("Titelkonflikt für " + key);
        continue;
      }
      out.set(key, { ...row, origin, key });
    }
  }
  return [...out.values()].filter((r) => filter === "all" || r.origin === filter);
}

export interface CrewStand {
  activityId?: string; ranking?: string; rounded?: boolean; sourceTimestamp?: string | null; observedDate?: string | null;
  rows?: { rank: number; name: string; points: number }[];
}
export function crewPosition(event: KatalogZeile | EventZeile | null | undefined, snapshot: CrewStand | null | undefined, name: string) {
  if (event?.origin !== "tiktok" || typeof event.activityId !== "string" || snapshot?.activityId !== event.activityId ||
     snapshot.ranking !== "crew" || !Array.isArray(snapshot.rows) || typeof snapshot.rounded !== "boolean") return null;
  const byRank = new Map<number, { rank: number; name: string; points: number }>(), names = new Set<string>();
  for (const r of snapshot.rows) {
    if (!r || !Number.isSafeInteger(r.rank) || r.rank < 1 || byRank.has(r.rank) || typeof r.name !== "string" || !r.name.trim() ||
       names.has(r.name) || !Number.isSafeInteger(r.points) || r.points < 0) return null;
    byRank.set(r.rank, r); names.add(r.name);
  }
  const me = snapshot.rows.find((r) => r.name === name);
  if (!me) return null;
  const prev = byRank.get(me.rank - 1), next = byRank.get(me.rank + 1);
  if ((prev && prev.points < me.points) || (next && next.points > me.points)) return null;
  return { rank: me.rank, points: me.points, behind: prev ? prev.points - me.points : null,
    lead: next ? me.points - next.points : null, approximate: snapshot.rounded,
    sourceTimestamp: snapshot.sourceTimestamp ?? null, observedDate: snapshot.observedDate ?? null };
}

// ---------- Adapter (Aura): Bestandsquellen -> Eingaben für catalog() ----------

export interface PortalEvent { id: string; title: string; source: string | null; registration_url: string | null }
export interface BackstageKampagne { id: string; name: string; herkunft: "tiktok" | "eigen" }

// Kampagnen-ID nur aus einem TikTok-Link mit genau einer activityId (Beleg), nie aus dem Titel.
export function activityIdAusLink(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const ids = u.searchParams.getAll("activityId");
    return u.origin === "https://www.tiktok.com" && ids.length === 1 && /^\d{5,25}$/.test(ids[0]) ? ids[0] : null;
  } catch { return null; }
}

export function quellenAus(portal: PortalEvent[], backstage: BackstageKampagne[], tiktokRegeln: EventZeile[]):
  { tiktok: EventZeile[]; zoe: EventZeile[]; nichtZugeordnet: number } {
  const tiktok: EventZeile[] = [], zoe: EventZeile[] = [];
  let nichtZugeordnet = 0;
  // 1. Regeldateien zuerst (vollständigste Angaben), dann Backstage-Vorlagen, dann Portal-Einträge mit Link
  for (const r of tiktokRegeln) tiktok.push({ ...r, origin: "tiktok", quelle: "Regeldatei" });
  for (const k of backstage) {
    if (k.herkunft === "tiktok") tiktok.push({ activityId: k.id, title: k.name, quelle: "Backstage" });
    else zoe.push({ id: "bs-" + k.id, title: k.name, quelle: "Backstage (von ZOE angelegt)" });
  }
  for (const e of portal) {
    if (e.source === "tiktok") {
      const aid = activityIdAusLink(e.registration_url);
      if (aid) tiktok.push({ activityId: aid, title: e.title, url: e.registration_url, quelle: "Portal" });
      else nichtZugeordnet++; // TikTok-Eintrag ohne belegte Kampagnen-ID: nicht zuordnen
    } else zoe.push({ id: "pt-" + e.id, title: e.title, quelle: "Portal" });
  }
  // Gleiche TikTok-Kampagne aus mehreren Quellen: der erste Eintrag bleibt, Titel weichen in den Quellen ab
  // (Regeldatei deutsch, Backstage technisch) -> nur Einträge mit neuer ID weitergeben, statt Titelkonflikt.
  // Codex P2: fehlt dem ersten Eintrag der Link, den belegten Link einer späteren Quelle derselben ID übernehmen.
  const gesehen = new Map<string, EventZeile>();
  const tiktokEindeutig: EventZeile[] = [];
  for (const r of tiktok) {
    if (!r.activityId) continue;
    const erster = gesehen.get(r.activityId);
    if (!erster) { const kopie = { ...r }; gesehen.set(r.activityId, kopie); tiktokEindeutig.push(kopie); continue; }
    if (!erster.url && activityIdAusLink(r.url ?? null) === r.activityId) erster.url = r.url;
  }
  return { tiktok: tiktokEindeutig, zoe, nichtZugeordnet };
}
