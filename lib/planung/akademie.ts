import { roster, type PlanInput, type Market } from "./core";

type TrainingData = Pick<PlanInput, "people" | "groups" | "lessons">;
type Recipient = { id: string; handle: string };
type Batch = { lessonId: string; title: string; recipients: Recipient[] };
type Preview =
  | { ok: false; reason: string }
  | { ok: true; market: Market; due: number; held: number; done: number; batches: Batch[] };

// Der Gruppenabgleich und die Versandhistorie stammen aus demselben geprüften
// Stand. Pro ID höchstens eine Lektion in der Reihenfolge des Lehrplans.
export function academyPreview(data: TrainingData, market: Market): Preview {
  const { lessons } = data;
  if (!lessons.length) return { ok: false, reason: "Noch kein Schulungsplan hinterlegt." };
  const ids = new Set(lessons.map(l => l.id));
  if (ids.size !== lessons.length || lessons.some(l => !l.id.trim() || l.id !== l.id.trim() || !l.title.trim())) {
    return { ok: false, reason: "Schulungsplan unvollständig oder doppelte Lektion." };
  }

  let eligible: ReturnType<typeof roster>;
  try {
    eligible = roster(data, market);
  } catch {
    return { ok: false, reason: "Die Zuordnung der Profile ist unklar." };
  }
  if (!eligible.length) return { ok: false, reason: "Keine bestätigten Gruppenmitglieder oder Einzeleinträge." };

  // Zwei Quellen für denselben Account dürfen seine Historie nicht überschreiben.
  const foreignIds = new Set(data.people.filter(p => p.market !== market && p.active).map(p => p.id));
  const history = new Map<string, Set<string> | null>();
  const handles = new Map<string, string>();
  for (const p of data.people) {
    if (p.market !== market) continue;
    const prev = history.get(p.id);
    const current = Array.isArray(p.sent) ? new Set(p.sent) : null;
    if (!current || prev === null || [...current].some(id => !id.trim() || id.trim() !== id) ||
        (prev && (handles.get(p.id) !== p.handle || prev.size !== current.size || [...current].some(id => !prev.has(id))))) {
      history.set(p.id, null);
    } else {
      history.set(p.id, current);
    }
    handles.set(p.id, p.handle);
  }

  const batches: Batch[] = lessons.map(l => ({ lessonId: l.id, title: l.title, recipients: [] }));
  let due = 0, held = 0, done = 0;
  for (const { id, handle } of eligible) {
    const sent = history.get(id);
    if (!sent || foreignIds.has(id)) { held++; continue; }
    const next = batches.find(b => !sent.has(b.lessonId));
    if (!next) { done++; continue; }
    next.recipients.push({ id, handle });
    due++;
  }
  return { ok: true, market, due, held, done, batches: batches.filter(b => b.recipients.length > 0) };
}
