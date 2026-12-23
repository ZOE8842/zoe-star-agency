// 16 · Events: TikTok-Events (LIVE Fest, TikTok-Vorlagen) und eigene Challenges GETRENNT (Aura, 20.12.2026).
//
// Reine Funktionen, keine Abhängigkeiten (auch in Tests nutzbar).
// Regeln:
//   * Herkunft je Kampagne aus Backstage: AppliedActivityTemplate.TemplateID != "0" = TikTok-Vorlage
//     (z. B. "[LIVE FEST] Global Template B"), TemplateID "0" = eigene Kampagne der Agentur.
//   * Jede Kampagne zählt genau einmal (Schlüssel ActivityID), auch wenn sie in mehreren Antworten steht.
//   * Fristen NUR aus der Quelle (EndTime bzw. frist_unix). Fehlt sie: null = "Frist unbekannt",
//     nie eine abgeleitete oder künstliche Frist.
//   * Ranglisten: Abstand nach vorne/hinten nur aus sichtbaren, belegten Nachbarn; sonst null.

export type Herkunft = "tiktok" | "eigen";

export interface Regel {
  art: "live_minuten" | "gueltige_tage" | "diamanten" | "unbekannt";
  metrik: number;
  ziel: number | null;
}

export interface Wertung { art: Regel["art"]; metrik: number; faktor: number | null }

export interface Kampagne {
  id: string;
  name: string;
  herkunft: Herkunft;
  vorlage: string | null;
  startMs: number | null;
  endeMs: number | null;
  zeitzone: string | null;
  teilnehmer: number | null;
  status: "geplant" | "laeuft" | "beendet" | "unbekannt";
  regeln: Regel[];          // Ziele (z. B. 8 gültige Tage + 1200 LIVE-Minuten)
  wertung: Wertung[];       // Punkte je Einheit (z. B. Diamant x1, LIVE-Minute x10)
  pkRunden: number;
}

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const sekMs = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n > 0 ? n * 1000 : null;
};

// Metrikschlüssel, belegt an echten Kampagnen (Stand 20.12.2026). ZWEI getrennte Nummernkreise:
//   Ziele (TaskDetailList.MetricKey): 5 = LIVE-Minuten (Ziel 1200 = 20 Std.), 20 = gültige LIVE-Tage (Ziel 8)
//     -> belegt an der Short Challenge Dezember
//   Wertung (CalculationCriteriaList.metric_key): 1 = Diamanten (Faktor 1), 5 = LIVE-Minuten (Faktor 10)
//     -> belegt am Winterfinale ("1 Diamant = 1 Punkt, 1 LIVE-Minute = 10 Punkte")
// Alle anderen Schlüssel bleiben "unbekannt" mit Nummer, nie geraten (z. B. Wertung 2, 14, 20 bei LIVE Fest).
const ZIEL_METRIK: Record<number, Regel["art"]> = { 5: "live_minuten", 20: "gueltige_tage" };
const WERT_METRIK: Record<number, Regel["art"]> = { 1: "diamanten", 5: "live_minuten" };

function regelnAus(komponenten: unknown): { regeln: Regel[]; wertung: Wertung[]; pkRunden: number } {
  const regeln: Regel[] = [];
  const wertung: Wertung[] = [];
  const wGesehen = new Set<number>();
  let pkRunden = 0;
  const gesehen = new Set<string>();
  const besuche = (x: unknown) => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) { x.forEach(besuche); return; }
    const o = x as Record<string, unknown>;
    const rounds = (o.PkConfig as { BracketConfig?: { RoundTimeList?: unknown[] } } | undefined)?.BracketConfig?.RoundTimeList;
    if (Array.isArray(rounds)) pkRunden = Math.max(pkRunden, rounds.length);
    if (Array.isArray(o.CalculationCriteriaList)) {
      for (const c of o.CalculationCriteriaList as Record<string, unknown>[]) {
        const m = num(c?.metric_key);
        if (m === null || wGesehen.has(m)) continue;
        wGesehen.add(m);
        wertung.push({ art: WERT_METRIK[m] ?? "unbekannt", metrik: m, faktor: num(c.factor) });
      }
    }
    if (Array.isArray(o.TaskDetailList)) {
      for (const t of o.TaskDetailList as Record<string, unknown>[]) {
        const m = num(t.MetricKey);
        if (m === null) continue;
        const key = `${m}|${t.Target}`;
        if (gesehen.has(key)) continue;
        gesehen.add(key);
        regeln.push({ art: ZIEL_METRIK[m] ?? "unbekannt", metrik: m, ziel: num(t.Target) });
      }
    }
    for (const v of Object.values(o)) if (v && typeof v === "object") besuche(v);
  };
  besuche(komponenten);
  return { regeln, wertung, pkRunden };
}

export function kampagneAus(a: Record<string, unknown>, jetztMs: number): Kampagne | null {
  const id = typeof a.ActivityID === "string" && /^[0-9]{5,25}$/.test(a.ActivityID) ? a.ActivityID : null;
  if (!id) return null;
  const tpl = (a.AppliedActivityTemplate ?? {}) as { TemplateID?: unknown; Name?: unknown };
  const tplId = typeof tpl.TemplateID === "string" ? tpl.TemplateID : null;
  const herkunft: Herkunft = tplId && tplId !== "0" ? "tiktok" : "eigen";
  const startMs = sekMs(a.StartTime), endeMs = sekMs(a.EndTime);
  const status = startMs === null || endeMs === null ? "unbekannt"
    : jetztMs < startMs ? "geplant" : jetztMs <= endeMs ? "laeuft" : "beendet";
  const { regeln, wertung, pkRunden } = regelnAus(a.ActivityComponentList);
  return {
    id, name: String(a.Name ?? "").trim() || "(ohne Namen)", herkunft,
    vorlage: herkunft === "tiktok" && typeof tpl.Name === "string" ? tpl.Name : null,
    startMs, endeMs, zeitzone: typeof a.TimeZone === "string" ? a.TimeZone : null,
    teilnehmer: num(a.MemberCount), status, regeln, wertung, pkRunden,
  };
}

// Rohantworten (api_all.json: [{tag, url, json}]) -> Kampagnen, je ActivityID einmal, getrennt nach Herkunft
export function kampagnenAus(antworten: unknown, jetztMs: number): { tiktok: Kampagne[]; eigen: Kampagne[]; doppelt: number } {
  const map = new Map<string, Kampagne>();
  let doppelt = 0;
  for (const x of Array.isArray(antworten) ? antworten : []) {
    const liste = (x as { json?: { ActivityList?: unknown[] } })?.json?.ActivityList;
    for (const a of Array.isArray(liste) ? liste : []) {
      const k = kampagneAus(a as Record<string, unknown>, jetztMs);
      if (!k) continue;
      if (map.has(k.id)) { doppelt++; continue; }
      map.set(k.id, k);
    }
  }
  const alle = [...map.values()].sort((p, q) => (q.startMs ?? 0) - (p.startMs ?? 0));
  return { tiktok: alle.filter((k) => k.herkunft === "tiktok"), eigen: alle.filter((k) => k.herkunft === "eigen"), doppelt };
}

// ---------- LIVE Fest (TikTok): Agenturrangliste und Meilenstein ----------

// Zeitstempel der Quelle: mit Offset direkt, ohne Offset als Berliner Ortszeit (so schreibt livefest_stand.py),
// unabhängig von der Zeitzone des Servers (Codex P2).
const BERLIN = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit",
  day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
export function berlinZeit(iso: string): number {
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(iso)) return Date.parse(iso);
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(iso);
  if (!m) return NaN;
  const ziel = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  const wand = (t: number) => {
    const p = Object.fromEntries(BERLIN.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  };
  let t = ziel;
  for (let i = 0; i < 3; i++) t += ziel - wand(t);
  return t;
}

export interface RangZeile { platz: number; name: string; punkte: number }
export interface LiveFestStand {
  standMs: number | null;
  eigen: { platz: number; punkte: number; platzGestern: number | null } | null;
  abstandVorne: number | null;      // Punkte bis zum Platz davor (belegt aus der Quelle)
  abstandHinten: number | null;     // Vorsprung vor dem Platz dahinter (nur wenn sichtbar)
  meilenstein: { spur: string; ziel: number; rest: number; fristMs: number | null; bonus: number | null;
    proStundeNoetig: number | null } | null;
  sichtbar: RangZeile[];
  // Widersprüche der Quelle (Paket 1.8): Werte bleiben nebeneinander stehen, nichts wird verrechnet oder geglättet
  widersprueche: string[];
}

export function liveFestAus(d: Record<string, unknown>, jetztMs: number): LiveFestStand {
  const eigen = d.eigen as Record<string, unknown> | undefined;
  const ep = eigen ? num(eigen.platz) : null, epunkte = eigen ? num(eigen.punkte) : null;
  const sichtbar: RangZeile[] = [];
  const gemeldetVorne = new Map<number, number>(); // Platz -> von der Quelle gemeldeter Abstand nach vorne
  for (const k of ["top", "umgebung"]) {
    for (const z of Array.isArray(d[k]) ? (d[k] as Record<string, unknown>[]) : []) {
      const platz = num(z.platz), punkte = num(z.punkte);
      if (platz !== null && punkte !== null && !sichtbar.some((s) => s.platz === platz)) {
        sichtbar.push({ platz, name: String(z.name ?? ""), punkte });
      }
      const g = num(z.abstand_vorne);
      if (platz !== null && g !== null && !gemeldetVorne.has(platz)) gemeldetVorne.set(platz, g);
    }
  }
  sichtbar.sort((a, b) => a.platz - b.platz);
  const hinter = ep !== null ? sichtbar.find((s) => s.platz === ep + 1) : undefined;
  const vorne = ep !== null ? sichtbar.find((s) => s.platz === ep - 1) : undefined; // Codex P2: nur sichtbarer Nachbar
  const m = Array.isArray(d.meilensteine) ? (d.meilensteine as Record<string, unknown>[])[0] : undefined;
  const dia = num(d.meilenstein_diamanten);
  let meilenstein: LiveFestStand["meilenstein"] = null;
  if (m && num(m.ziel) !== null) {
    const ziel = num(m.ziel)!;
    const rest = dia === null ? ziel : Math.max(0, ziel - dia);
    const fristMs = sekMs(m.frist_unix);
    const stunden = fristMs !== null ? (fristMs - jetztMs) / 3600000 : null;
    meilenstein = {
      spur: String(m.spur ?? ""), ziel, rest, fristMs, bonus: num(m.bonus),
      // nur mit belegter Frist; nach Fristende oder erreicht: kein Tempo
      proStundeNoetig: stunden !== null && stunden > 0 && rest > 0 ? Math.ceil(rest / stunden) : null,
    };
  }
  const stand = typeof d.stand === "string" ? berlinZeit(d.stand) : NaN;

  // Widerspruchsprüfung wie Paket 1.8 (Fall 18.12.: 1.242.863 Gesamtpunkte, aber 1.243.338 Diamantenpunkte = 475 Abweichung).
  // Gesamtpunkte = Diamantenpunkte + Meilensteinpunkte (>= 0); Diamanten über der Gesamtpunktzahl sind daher ein Quellfehler.
  const widersprueche: string[] = [];
  let vorneAbstand = vorne && epunkte !== null ? vorne.punkte - epunkte : null;
  let hintenAbstand = hinter && epunkte !== null ? epunkte - hinter.punkte : null;
  if (dia !== null && epunkte !== null && dia > epunkte) {
    widersprueche.push(`Diamantenstand ${dia} liegt ${dia - epunkte} Punkte über der Gesamtpunktzahl ${epunkte}. Quellstand prüfen.`);
  }
  if (vorneAbstand !== null && vorneAbstand < 0) {
    widersprueche.push("Platz davor hat weniger Punkte als der eigene Platz."); vorneAbstand = null;
  }
  if (hintenAbstand !== null && hintenAbstand < 0) {
    widersprueche.push("Platz dahinter hat mehr Punkte als der eigene Platz."); hintenAbstand = null;
  }
  const gemeldet = eigen ? num(eigen.abstand_vorne) : null;
  if (gemeldet !== null && vorneAbstand !== null && gemeldet !== vorneAbstand) {
    widersprueche.push(`Gemeldeter Abstand nach vorne ${gemeldet} weicht vom Nachbarn ab (${vorneAbstand}).`); vorneAbstand = null;
  }
  // Codex P2: auch der Platz dahinter meldet seinen Abstand nach vorne (= unser Vorsprung)
  const gemeldetHinten = ep !== null ? gemeldetVorne.get(ep + 1) ?? null : null;
  if (gemeldetHinten !== null && hintenAbstand !== null && gemeldetHinten !== hintenAbstand) {
    widersprueche.push(`Gemeldeter Abstand des Platzes dahinter ${gemeldetHinten} weicht ab (${hintenAbstand}).`); hintenAbstand = null;
  }
  return {
    standMs: Number.isFinite(stand) ? stand : null,
    eigen: ep !== null && epunkte !== null ? { platz: ep, punkte: epunkte, platzGestern: num(eigen!.platz_gestern) } : null,
    abstandVorne: vorneAbstand,
    abstandHinten: hintenAbstand,
    meilenstein, sichtbar, widersprueche,
  };
}

// ---------- Teilnehmer je Kampagne, Ausgetretene ausgeschlossen (Entscheidung ZOE 16.12., Oberchat 20.12.) ----------
// Quelle der Ausgetretenen: lokale Datei (Pfad per Umgebung), nie im Repo. Abgleich NUR über die User-ID (HostID).
// Wer nicht auf der Liste steht, zählt mit und hat "Status unklar" (es gibt keine Quelle für "aktiv").
// Ranglistenzeilen ohne ActivityID werden keiner Kampagne zugeordnet (nichts geraten).

export interface AusgetretenQuelle { ids: Set<string>; quelle: string; datum: string }

export function ausgetretenAus(roh: unknown): AusgetretenQuelle | null {
  if (!roh || typeof roh !== "object") return null;
  const o = roh as Record<string, unknown>;
  const ids = Array.isArray(o.user_ids) ? o.user_ids.filter((x): x is string => typeof x === "string" && /^[0-9]{5,25}$/.test(x)) : [];
  const quelle = typeof o.quelle === "string" ? o.quelle.trim() : "";
  const datum = typeof o.datum === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.datum) ? o.datum : "";
  if (!quelle || !datum || ids.length === 0) return null; // ohne Quelle und Datum keine Wirkung
  return { ids: new Set(ids), quelle, datum };
}

export interface Teilnahme { gewertet: number; ausgeschlossen: number }

export function teilnehmerAus(antworten: unknown, aus: AusgetretenQuelle | null):
  { jeKampagne: Map<string, Teilnahme>; ohneKampagne: number } {
  const gesehen = new Set<string>();
  const jeKampagne = new Map<string, Teilnahme>();
  let ohneKampagne = 0;
  for (const x of Array.isArray(antworten) ? antworten : []) {
    const liste = (x as { json?: { HostList?: unknown[] } })?.json?.HostList;
    for (const h of Array.isArray(liste) ? (liste as Record<string, unknown>[]) : []) {
      const host = typeof h?.HostID === "string" && /^[0-9]{5,25}$/.test(h.HostID) ? h.HostID : null;
      if (!host) continue;
      const akt = typeof h.ActivityID === "string" && /^[0-9]{5,25}$/.test(h.ActivityID) ? h.ActivityID : null;
      if (!akt) { ohneKampagne++; continue; }
      const key = `${akt}|${host}`;
      if (gesehen.has(key)) continue; // dieselbe Person zählt je Kampagne einmal
      gesehen.add(key);
      const t = jeKampagne.get(akt) ?? { gewertet: 0, ausgeschlossen: 0 };
      if (aus?.ids.has(host)) t.ausgeschlossen++; else t.gewertet++;
      jeKampagne.set(akt, t);
    }
  }
  return { jeKampagne, ohneKampagne };
}
