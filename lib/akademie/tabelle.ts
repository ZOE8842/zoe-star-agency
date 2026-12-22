// ZOE Akademie · Tabelle "eine Zeile je Streamer" (Agent 07, Wunsch Nesip 22.12.2026).
// Reine Funktionen ohne Imports (Tests laden die Datei ohne Build). Nichts wird gesendet.
//
// Nächste Lektion: erste Lektion der Reihenfolge, die im bestätigten Verlauf fehlt (gleiche Regel wie
// academyPreview). Unklarer Verlauf: keine Lektion, Hinweis statt Zahl. Fälligkeit (heute/später)
// kommt aus der Z-Fold-Simulation (buildFoldOrder), nur wenn der Gruppenabgleich frisch ist.

export type Market = "DE" | "FR";
export type Zustand = "faellig" | "spaeter" | "offen" | "fertig" | "unklar";

export interface TabProfile {
  id: string;
  handle: string;
  market: Market;
  groups: string[];
  extra: boolean;
  sent: string[] | null;
  reason: string | null;
  lang?: string | null;
  format?: string | null;
}
export interface TabStatus { handle: string; market: Market; star: { text: string; why?: string }; livePro: { text: string; why?: string }; graduation: { text: string; why?: string; source: string }; months: { month: string }[] }
export interface TabJob { id: string; lessonId: string; dueOn: string }

export interface TabRow {
  key: string;
  handle: string;
  market: Market;
  gruppe: string;
  done: number | null; // null = Verlauf unklar
  total: number;
  doneIds: string[];
  next: string | null; // Kürzel der nächsten Lektion
  nextTitle: string | null;
  zustand: Zustand;
  faelligAm: string | null; // JJJJ-MM-TT
  star: string;
  starOk: boolean | null;
  livePro: string;
  graduierung: string;
  gradQuelle: string | null; // Herkunft der Zuordnung (z. B. "ohne Marktfeld, nur DE"), nur bei Treffer
  monate: string;
  hinweis: string;
  lang: string | null;
  format: string | null;
  auswaehlbar: boolean; // nächste Lektion bekannt und Verlauf bestätigt
}

// Kompakte Zellen (Sichtprüfung 22.12.): Stand steht einmal in der Kopfzeile, nicht in jeder Zeile
export function kurzStar(text: string, why?: string): string {
  if (why) return `– (${why})`;
  const tage = /·\s*([\d.,]+)\s*Star-Tage/.exec(text)?.[1];
  const ja = /^Star erreicht/.test(text), nein = /^nicht erreicht/.test(text);
  if (!ja && !nein) return text;
  return (ja ? "ja" : "nein") + (tage ? ` · ${tage} Tage` : "");
}
export function kurzQuelle(source: string | undefined): string | null {
  if (!source) return null;
  if (/per ID/.test(source)) return "per ID";
  const m = /Markt (DE|FR)/.exec(source);
  if (m) return `Markt ${m[1]}`;
  if (/ohne Marktfeld/.test(source)) return "ohne Marktfeld (nur DE)";
  return null;
}

const monat = (m: string) => {
  const names = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
  const i = Number(m.slice(5, 7)) - 1;
  return i >= 0 && i < 12 ? `${names[i]} ${m.slice(2, 4)}` : m;
};

export function buildTabRows(
  profiles: TabProfile[],
  lessons: { id: string; title: string }[],
  status: TabStatus[],
  jobs: { today: TabJob[]; later: TabJob[] } | null, // null = Gruppenabgleich veraltet, keine Fälligkeit
): TabRow[] {
  const st = new Map(status.map((s) => [s.market + ":" + s.handle.toLowerCase(), s]));
  const heute = new Map((jobs?.today ?? []).map((j) => [j.id, j]));
  const spaeter = new Map((jobs?.later ?? []).map((j) => [j.id, j]));
  return profiles.map((p) => {
    const s = st.get(p.market + ":" + p.handle.toLowerCase());
    const sent = p.sent;
    const doneIds = sent ? lessons.filter((l) => sent.includes(l.id)).map((l) => l.id) : [];
    const next = sent ? lessons.find((l) => !sent.includes(l.id)) ?? null : null;
    let zustand: Zustand, faelligAm: string | null = null;
    // Codex P2: ohne Lehrplan nie "alles erhalten" behaupten
    if (!sent || lessons.length === 0) zustand = "unklar";
    else if (!next) zustand = "fertig";
    else if (heute.get(p.id)?.lessonId === next.id) { zustand = "faellig"; faelligAm = heute.get(p.id)!.dueOn; }
    else if (spaeter.get(p.id)?.lessonId === next.id) { zustand = "spaeter"; faelligAm = spaeter.get(p.id)!.dueOn; }
    else zustand = "offen"; // nächste Lektion bekannt, Fälligkeit nicht belegt (z. B. Gruppenabgleich alt)
    const hinweise: string[] = [];
    if (lessons.length === 0) hinweise.push("kein Lehrplan im Datenstand");
    if (!sent) hinweise.push(p.reason ? `Verlauf unklar: ${p.reason}` : "Verlauf unklar");
    else if (p.reason) hinweise.push(p.reason);
    if (p.extra) hinweise.push("Ausnahme ohne Gruppe");
    return {
      key: p.market + ":" + p.id,
      handle: p.handle,
      market: p.market,
      gruppe: p.groups.length ? p.groups.join(", ") : p.extra ? "keine (Ausnahme)" : "–",
      done: sent && lessons.length ? doneIds.length : null,
      total: lessons.length,
      doneIds,
      next: next?.id ?? null,
      nextTitle: next?.title ?? null,
      zustand,
      faelligAm,
      star: s ? kurzStar(s.star.text, s.star.why) : "–",
      starOk: s && !s.star.why ? !/nicht erreicht/.test(s.star.text) : null,
      livePro: s ? s.livePro.text : "–",
      graduierung: s ? (s.graduation.why ? `– (${s.graduation.why})` : s.graduation.text) : "–",
      gradQuelle: s && (!s.graduation.why || s.months.length) ? kurzQuelle(s.graduation.source) : null,
      monate: s && s.months.length ? `${monat(s.months[0].month)} – ${monat(s.months[s.months.length - 1].month)}` : "–",
      hinweis: hinweise.join(" · "),
      lang: p.lang ?? null,
      format: p.format ?? null,
      // Codex 00 P2: nur wer im Fold-Plan steht (heute oder später fällig). Der Plan kommt aus academyPreview und
      // enthält nur aktive, nicht gesperrte Personen aus aktuellen Gruppen (bzw. bestätigte Ausnahmen).
      auswaehlbar: !!next && !!sent && lessons.length > 0 && (zustand === "faellig" || zustand === "spaeter"),
    };
  });
}

// Sortierung (stabil): Zustand fällig zuerst, dann Name; oder nach Name / Fortschritt / Markt
export type Sort = "zustand" | "handle" | "fortschritt" | "markt";
const RANG: Record<Zustand, number> = { faellig: 0, spaeter: 1, offen: 2, unklar: 3, fertig: 4 };
export function sortRows(rows: TabRow[], by: Sort): TabRow[] {
  const h = (a: TabRow, b: TabRow) => a.handle.localeCompare(b.handle, "de");
  const cmp: Record<Sort, (a: TabRow, b: TabRow) => number> = {
    zustand: (a, b) => RANG[a.zustand] - RANG[b.zustand] || h(a, b),
    handle: h,
    fortschritt: (a, b) => (b.done ?? -1) - (a.done ?? -1) || h(a, b),
    markt: (a, b) => a.market.localeCompare(b.market) || h(a, b),
  };
  return [...rows].sort(cmp[by]);
}

// Suche über Handle, Gruppe, nächste Lektion und Hinweis (ohne Groß/Klein, @ optional)
export function filterRows(rows: TabRow[], q: string): TabRow[] {
  const t = q.trim().toLowerCase().replace(/^@/, "");
  if (!t) return rows;
  return rows.filter((r) => [r.handle, r.gruppe, r.next ?? "", r.hinweis, r.market].some((x) => x.toLowerCase().includes(t)));
}

// ---- Vorbereitung je Creator (Nesip 22.12.: "alles freigeben, aber nichts senden") ----
// Baut nur eine Liste. Es gibt hier keinen Versandweg; Senden bleibt gesperrt bis Nesips "senden".
export interface Vorbereitet {
  key: string;
  handle: string;
  market: Market;
  lektion: string;
  titel: string;
  sprache: string;
  format: string;
  paket: string; // Album-Name wie am Fold: "<Sprache> <Lektion>"
  zustand: Zustand;
  faelligAm: string | null;
}
export interface Vorbereitung { items: Vorbereitet[]; uebersprungen: { handle: string; grund: string }[]; text: string }

export function vorbereiten(rows: TabRow[], keys: ReadonlySet<string>): Vorbereitung {
  const items: Vorbereitet[] = [], uebersprungen: { handle: string; grund: string }[] = [];
  for (const r of rows) {
    if (!keys.has(r.key)) continue;
    if (!r.auswaehlbar || !r.next) {
      uebersprungen.push({ handle: r.handle, grund: r.zustand === "fertig" ? "hat alle Lektionen"
        : r.zustand === "offen" ? "nicht im Fold-Plan (inaktiv, ohne aktuelle Gruppe oder gesperrt)" : "Verlauf unklar oder kein Lehrplan" });
      continue;
    }
    if (!r.lang) {
      uebersprungen.push({ handle: r.handle, grund: "Schulungssprache unbekannt" });
      continue;
    }
    items.push({
      key: r.key, handle: r.handle, market: r.market, lektion: r.next, titel: r.nextTitle ?? r.next,
      sprache: r.lang, format: r.format ?? "–", paket: `${r.lang} ${r.next}`, zustand: r.zustand, faelligAm: r.faelligAm,
    });
  }
  items.sort((a, b) => a.lektion.localeCompare(b.lektion) || a.handle.localeCompare(b.handle, "de"));
  const zeilen = items.map((i) => `@${i.handle} · ${i.paket} · ${i.format}${i.faelligAm ? ` · fällig ${i.faelligAm.slice(8, 10)}.${i.faelligAm.slice(5, 7)}.` : ""}`);
  const text = [`Schulung vorbereitet (nicht gesendet): ${items.length} Creator`, ...zeilen,
    ...(uebersprungen.length ? ["", "Nicht vorbereitet:", ...uebersprungen.map((u) => `@${u.handle} · ${u.grund}`)] : [])].join("\n");
  return { items, uebersprungen, text };
}
