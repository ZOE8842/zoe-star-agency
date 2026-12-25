// Barrierefreiheit B2 (Aura/05, 25.12.2026): Screenreader-Name für Steuerelemente in Listenzeilen.
// Mehrere gleich aussehende Status-Auswahlen auf einer Seite brauchen je einen eigenen Namen,
// sonst hört man nur „Status, Status, Status“ und weiß nicht, zu welchem Eintrag die Auswahl gehört.

export function entryName(displayName: string | null | undefined, username: string | null | undefined): string {
  // Anzeigename bevorzugt, sonst @Handle, sonst neutral
  const name = (displayName ?? "").trim();
  const user = (username ?? "").trim();
  if (name && user && name !== user) return `${name} (@${user})`;
  if (name) return name;
  if (user) return `@${user}`;
  return "unbenannter Eintrag";
}

// Bezeichnet genau einen Eintrag: Person, Eingang (Datum + Uhrzeit, Berlin) und Position auf der Seite.
// Die Position (Nr.) macht den Namen auch dann eindeutig, wenn dieselbe Person zweimal in derselben Minute angefragt hat.
export function entryRef(
  displayName: string | null | undefined,
  username: string | null | undefined,
  createdAt?: string | null,
  nr?: number,
): string {
  let text = entryName(displayName, username);
  if (createdAt) {
    const d = new Date(createdAt);
    if (!Number.isNaN(d.getTime())) {
      // feste Zeitzone, damit Server und Browser denselben Text erzeugen (keine Hydration-Abweichung)
      const tag = d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
      const zeit = d.toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
      text += `, Anfrage vom ${tag}, ${zeit}`;
    }
  }
  if (nr !== undefined) text += `, Nr. ${nr}`;
  return text;
}

export function entryLabel(
  field: string,
  displayName: string | null | undefined,
  username: string | null | undefined,
  createdAt?: string | null,
  nr?: number,
): string {
  return `${field} für ${entryRef(displayName, username, createdAt, nr)}`;
}
