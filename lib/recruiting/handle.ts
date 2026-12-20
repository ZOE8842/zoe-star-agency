// Recruiting · Handle- und ID-Pruefung (reine Logik, ohne Imports).
//
// Handle = nur Anzeige und Link, nie Identitaet. Identitaet = sec_uid.

// TikTok-Handle: Kleinbuchstaben, Ziffern, Punkt, Unterstrich, 2–24 Zeichen,
// nicht mit Punkt beginnend oder endend. Alles andere bekommt keinen Link.
const HANDLE_RE = /^[a-z0-9._]{2,24}$/;

export function normalizeHandle(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, "").toLowerCase().replace(/^@+/, "");
}

export function isValidHandle(raw: string | null | undefined): boolean {
  const h = normalizeHandle(raw);
  return HANDLE_RE.test(h) && !h.startsWith(".") && !h.endsWith(".");
}

// Profil-Link nur fuer gueltige Handles, Handle URL-sicher (nach der Pruefung
// enthaelt er ohnehin nur [a-z0-9._]).
export function tiktokProfileUrl(raw: string | null | undefined): string | null {
  if (!isValidHandle(raw)) return null;
  return `https://www.tiktok.com/@${normalizeHandle(raw)}`;
}

export function tiktokLiveLink(raw: string | null | undefined): string | null {
  const base = tiktokProfileUrl(raw);
  return base ? `${base}/live` : null;
}

// Schluessel einer Creator-Akte bzw. eines Raums (gleiche Regel wie
// live_rooms.creator_id in 0068).
const CREATOR_KEY_RE = /^[A-Za-z0-9_.-]{1,128}$/;
export function isCreatorKey(v: unknown): v is string {
  return typeof v === "string" && CREATOR_KEY_RE.test(v);
}

// Watchlist: nur echte sec_uid. 20–128 Zeichen aus [A-Za-z0-9_-] und mindestens
// ein Grossbuchstabe. Ein Handle (immer klein, darf Punkte enthalten) faellt
// damit sicher durch. Gleiche Regel wie recruit_watchlist.supporter_id (0069).
const SEC_UID_RE = /^[A-Za-z0-9_-]{20,128}$/;
export function isSecUid(raw: unknown): raw is string {
  return typeof raw === "string" && SEC_UID_RE.test(raw) && /[A-Z]/.test(raw);
}

export function cleanSecUid(raw: string | null | undefined): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, "") : "";
}

// Kurzform fuer die Anzeige, wenn kein Handle bekannt ist.
export function shortId(id: string): string {
  return id.length <= 14 ? id : `${id.slice(0, 6)}…${id.slice(-6)}`;
}

// Label der Watchlist: optional, 1–40 Zeichen, keine Steuerzeichen.
export function cleanLabel(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (t.length === 0) return null;
  // eslint-disable-next-line no-control-regex
  if (t.length > 40 || /[\u0000-\u001f\u007f]/.test(t)) return null;
  return t;
}
