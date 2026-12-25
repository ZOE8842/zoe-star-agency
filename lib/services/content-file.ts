import { assertSafeUrl } from "../security/safe-fetch";

// Entspricht den vom Upload-Endpunkt erzeugten Dateinamen.
export const contentFormats = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "video/x-m4v": "m4v",
} as const;

export const imageLimit = 5 * 1024 * 1024;
export const videoLimit = 200 * 1024 * 1024;

export function ownContentFile(owner: string, kind: string, path: unknown): path is string {
  if (!owner || typeof path !== "string" || (kind !== "image" && kind !== "video_file")) return false;
  const [folder, filename, ...tail] = path.split("/");
  if (folder !== owner || !filename || tail.length) return false;
  const match = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.([a-z0-9]+)$/i.exec(filename);
  if (!match || match[0] !== filename) return false;
  return Object.entries(contentFormats).some(([mime, ext]) =>
    match[1] === ext && mime.startsWith(kind === "image" ? "image/" : "video/"));
}

export function uploadProblem(kind: string, file: Pick<File, "type" | "size">): string | null {
  const image = kind === "image";
  if ((!image && kind !== "video_file") || !Object.hasOwn(contentFormats, file.type) ||
      !file.type.startsWith(image ? "image/" : "video/")) return "Dateityp passt nicht zur Auswahl.";
  if (!file.size) return "Die Datei ist leer.";
  if (file.size > (image ? imageLimit : videoLimit)) {
    return image ? "Bilder dürfen maximal 5 MB groß sein." : "Videos dürfen maximal 200 MB groß sein.";
  }
  return null;
}

// A6: Quelle einer Pruefung. Datei nur mit eigener Dateizuordnung, Link nur als sicherer https-Link.
// Ohne Quelle werden quellenabhaengige Aktionen begruendet deaktiviert; das Ergebnis bleibt erhalten.
export type ContentSource = { ok: true; path?: string; url?: string } | { ok: false; reason: string };
export const SOURCE_REMOVED = "Originaldatei nach der Bereinigung entfernt. Das Ergebnis bleibt erhalten.";
export const SOURCE_MISSING = "Originaldatei im Speicher nicht gefunden. Das Ergebnis bleibt erhalten.";

export function contentSource(job: {
  profile_id: string; kind: string; video_storage_path?: string | null; video_url?: string | null; source_url?: string | null;
}): ContentSource {
  if (job.kind === "image" || job.kind === "video_file") {
    if (ownContentFile(job.profile_id, job.kind, job.video_storage_path)) return { ok: true, path: job.video_storage_path };
    return { ok: false, reason: job.video_storage_path ? "Dateizuordnung ungültig, keine Aktion möglich." : SOURCE_REMOVED };
  }
  if (job.kind === "video_link" || job.kind === "profile") {
    const url = job.video_url || job.source_url;
    if (typeof url === "string" && !job.video_storage_path && assertSafeUrl(url).ok) return { ok: true, url };
    return { ok: false, reason: "Kein gültiger Link als Quelle vorhanden." };
  }
  return { ok: false, reason: "Keine Quelle vorhanden." };
}

// A6: Rueckweg zur Liste mit Seite und (nur Administration) Offen-Filter; nur gueltige Werte uebernehmen.
export function contentBackQuery(
  params: { seite?: string | string[]; filter?: string | string[] } | undefined, admin: boolean,
): string {
  const page = typeof params?.seite === "string" && /^[1-9]\d{0,6}$/.test(params.seite) ? Number(params.seite) : 1;
  const open = admin && params?.filter === "offen";
  const parts = [...(page > 1 ? ["seite=" + page] : []), ...(open ? ["filter=offen"] : [])];
  return parts.length ? "?" + parts.join("&") : "";
}
