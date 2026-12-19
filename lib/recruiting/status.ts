// Recruiting-Akte · Status und Versionspruefung (reine Logik).
//
// Bewusst OHNE Imports: tests/recruiting.test.cjs laedt die Datei direkt
// (stripTypeScriptTypes, wie tests/live-selection.test.cjs).
// Gleiche Regeln wie public.recruit_set_profile (Migration 0069).
//
// Grundsatz: Nesip entscheidet. Jeder Wechsel zwischen den sechs Stati ist
// erlaubt, auch zurueck. Nichts wird automatisch gesetzt, kein Status
// loest eine Nachricht oder Einladung aus.

export const RECRUIT_STATUSES = ["interesting", "review", "contacted", "talk", "invited", "archived"] as const;
export type RecruitStatus = (typeof RECRUIT_STATUSES)[number];

export const STATUS_LABEL: Record<RecruitStatus, string> = {
  interesting: "Interessant",
  review: "Prüfen",
  contacted: "Kontaktiert",
  talk: "Gespräch",
  invited: "Eingeladen",
  archived: "Archiviert",
};

export const NOTE_MAX = 2000;

export function isRecruitStatus(v: unknown): v is RecruitStatus {
  return typeof v === "string" && (RECRUIT_STATUSES as readonly string[]).includes(v);
}

// Art des Wechsels, nur zur Anzeige ("Rueckschritt" bewusst sichtbar machen).
// Reihenfolge der Arbeitsschritte: interessant -> pruefen -> kontaktiert ->
// Gespraech -> eingeladen. Archiviert steht ausserhalb der Reihe.
export type TransitionKind = "new" | "forward" | "back" | "archive" | "reopen" | "note_only";

export function transitionKind(from: RecruitStatus | null, to: RecruitStatus): TransitionKind {
  if (from === null) return "new";
  if (from === to) return "note_only";
  if (to === "archived") return "archive";
  if (from === "archived") return "reopen";
  return RECRUIT_STATUSES.indexOf(to) > RECRUIT_STATUSES.indexOf(from) ? "forward" : "back";
}

export interface ProfileRow {
  status: RecruitStatus;
  note: string | null;
  version: number;
}

export type ProfileConflictCode = "bad_status" | "note_too_long" | "version_conflict" | "unchanged" | "bad_version";

export class ProfileConflict extends Error {
  code: ProfileConflictCode;
  constructor(code: ProfileConflictCode) {
    super(code);
    this.code = code;
  }
}

// Leere Notiz = keine Notiz (wie nullif(btrim(...)) in SQL).
export function cleanNote(note: string | null | undefined): string | null {
  if (typeof note !== "string") return null;
  const t = note.trim();
  return t.length === 0 ? null : t;
}

// expectedVersion = zuletzt gesehene Version (0 = noch keine Akte).
// Zwei Geraete mit derselben Version: das zweite scheitert an version_conflict.
export function nextProfile(
  current: ProfileRow | null,
  input: { status: unknown; note: string | null | undefined },
  expectedVersion: number,
): ProfileRow & { kind: TransitionKind } {
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) throw new ProfileConflict("bad_version");
  if (!isRecruitStatus(input.status)) throw new ProfileConflict("bad_status");
  const note = cleanNote(input.note);
  if (note !== null && note.length > NOTE_MAX) throw new ProfileConflict("note_too_long");
  const version = current ? current.version : 0;
  if (version !== expectedVersion) throw new ProfileConflict("version_conflict");
  if (current && current.status === input.status && current.note === note) throw new ProfileConflict("unchanged");
  return {
    status: input.status,
    note,
    version: version + 1,
    kind: transitionKind(current ? current.status : null, input.status),
  };
}

export const CONFLICT_TEXT: Record<string, string> = {
  bad_request: "Ungültige Eingabe.",
  bad_status: "Unbekannter Status.",
  bad_version: "Ungültige Version.",
  note_too_long: `Notiz zu lang (höchstens ${NOTE_MAX} Zeichen).`,
  version_conflict: "Die Akte wurde inzwischen geändert (anderes Gerät). Nicht gespeichert. Bitte den aktuellen Stand prüfen und übernehmen.",
  unchanged: "Keine Änderung.",
};
