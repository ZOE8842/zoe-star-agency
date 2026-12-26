// B12/A14: Eine Stelle für alle sichtbaren Bezeichnungen rund um Events.
// Die Datenbank speichert englische Kürzel (z. B. "no_show"); angezeigt wird immer der deutsche Text.
// Unbekannte Werte erscheinen unverändert, damit nichts still verschwindet.

export const KATEGORIE: Record<string, string> = {
  live: "LIVE",
  battle: "Battle",
  ranking: "Ranking",
  special: "Spezial",
  announcement: "Ankündigung",
};

export const QUELLE: Record<string, string> = {
  agency: "Agentur",
  tiktok: "TikTok",
};

export const EVENTSTATUS: Record<string, string> = {
  draft: "Entwurf",
  open: "Offen",
  closed: "Geschlossen",
  archived: "Beendet",
};

// Teilnahmestatus einer Anmeldung, in Liste und Detail gleich benannt (A14)
export const TEILNAHME: Record<string, string> = {
  signed: "Angemeldet",
  confirmed: "Bestätigt",
  rejected: "Abgelehnt",
  no_show: "Nicht erschienen",
};

export function bezeichnung(liste: Record<string, string>, wert: string | null | undefined): string {
  if (!wert) return "";
  return liste[wert] ?? wert;
}
