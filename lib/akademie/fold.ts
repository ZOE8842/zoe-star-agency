// ZOE Akademie 1.4 · Z-Fold-Auftrag NUR als Simulation (Agent 07, 20.12.2026).
//
// Die Z Folds sind gesperrt. Dieses Modul baut ausschließlich eine Auftragsvorschau:
// keine Netzwerkaufrufe, kein ADB, kein Schreiben, keine Nachricht. Es gibt bewusst
// keine Funktion, die einen Auftrag an ein Gerät übergibt.
//
// Eingang: die Batches aus academyPreview (lib/planung/akademie.ts, Codex 1.4), also je ID
// höchstens die nächste fehlende Lektion aus dem bestätigten Verlauf. Unklare Verläufe hat
// academyPreview bereits zurückgestellt. Hier kommt nur die Fälligkeit dazu (gleiche Regel
// wie versand_liste.faellig_am): T1 + Abstand der Lektion, frühestens am Tag nach dem
// letzten bestätigten Paket, höchstens ein Paket pro Person und Tag.

export const FOLD_MODE = "simulation" as const;

export interface FoldBatch {
  lessonId: string;
  title: string;
  recipients: { id: string; handle: string }[];
}

export interface FoldFacts {
  // je ID: Lektion -> Zeitpunkt der bestätigten Sendung (ISO, Berliner Ortszeit)
  sentAt: Record<string, Record<string, string>>;
  // Lektion -> Tage nach T1 (aus Pakete!C der Versandliste)
  lessonDays: Record<string, number>;
}

export interface FoldJob {
  key: string; // stabil je Markt, ID und Lektion -> Wiederholung erzeugt keinen zweiten Auftrag
  id: string;
  handle: string;
  lessonId: string;
  title: string;
  dueOn: string;
}

export interface FoldOrder {
  mode: typeof FOLD_MODE;
  dispatched: false;
  market: string;
  today: string;
  jobs: FoldJob[]; // heute fällig
  later: FoldJob[]; // später fällig, nur zur Übersicht
  held: number; // ohne belegbare Fälligkeit zurückgestellt
  skipped: number; // bereits geplant oder doppelt
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
// vollständiger Zeitstempel mit Versatz, z. B. 2026-12-18T05:56+01:00 (Codex P2: nie nur die ersten 10 Zeichen prüfen)
export const SENT_AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?[+-]\d{2}:\d{2}$/;

function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !ISO_DAY.test(v)) return false;
  const t = Date.parse(v + "T12:00Z");
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

function addDays(day: string, n: number): string {
  return new Date(Date.parse(day + "T12:00Z") + 86400000 * n).toISOString().slice(0, 10);
}

export function foldKey(market: string, id: string, lessonId: string): string {
  return JSON.stringify([market, id, lessonId]);
}

// Fälligkeitstag der Lektion oder null, wenn sie sich aus dem Verlauf nicht belegen lässt.
// Die Zeitpunkte stehen in Berliner Ortszeit, deshalb zählt der Kalendertag vor dem "T".
export function dueOn(sentAt: Record<string, string> | undefined, lessonId: string, lessonDays: Record<string, number>, today: string): string | null {
  if (!isDay(today)) return null;
  const days = Object.values(sentAt ?? {}).map((v) =>
    typeof v === "string" && SENT_AT_RE.test(v) && Number.isFinite(Date.parse(v)) ? v.slice(0, 10) : "");
  if (days.some((d) => !isDay(d))) return null; // unlesbarer Zeitpunkt -> nicht raten
  if (!days.length) return today; // noch nichts erhalten: erste Lektion sofort
  const t1 = sentAt?.T1?.slice(0, 10);
  const gap = lessonDays[lessonId];
  if (!t1 || !Number.isInteger(gap) || gap < 0) return null;
  const last = days.sort().at(-1)!;
  const byPlan = addDays(t1, gap), afterLast = addDays(last, 1);
  return byPlan > afterLast ? byPlan : afterLast;
}

// Auftragsvorschau für einen Markt. planned = Schlüssel, die schon in einer früheren
// Simulation standen (z. B. nach einem Neuladen): sie werden nicht noch einmal aufgenommen.
export function buildFoldOrder(
  batches: FoldBatch[],
  facts: FoldFacts,
  market: string,
  today: string,
  planned: ReadonlySet<string> = new Set(),
): FoldOrder {
  const order: FoldOrder = { mode: FOLD_MODE, dispatched: false, market, today, jobs: [], later: [], held: 0, skipped: 0 };
  if (!isDay(today)) {
    order.held = batches.reduce((n, b) => n + b.recipients.length, 0);
    return order;
  }
  const seenIds = new Set<string>();
  for (const b of batches) {
    for (const r of b.recipients) {
      const key = foldKey(market, r.id, b.lessonId);
      const sent = facts.sentAt[r.id];
      // schon gesendet, schon geplant oder ID doppelt: keine doppelte Schulung
      if (seenIds.has(r.id) || planned.has(key) || (sent && Object.prototype.hasOwnProperty.call(sent, b.lessonId))) {
        order.skipped++;
        continue;
      }
      seenIds.add(r.id);
      const due = dueOn(sent, b.lessonId, facts.lessonDays, today);
      if (!due) {
        order.held++;
        continue;
      }
      const job: FoldJob = { key, id: r.id, handle: r.handle, lessonId: b.lessonId, title: b.title, dueOn: due };
      (due <= today ? order.jobs : order.later).push(job);
    }
  }
  const byDue = (a: FoldJob, b: FoldJob) => (a.dueOn + a.handle).localeCompare(b.dueOn + b.handle);
  order.jobs.sort(byDue);
  order.later.sort(byDue);
  return order;
}
