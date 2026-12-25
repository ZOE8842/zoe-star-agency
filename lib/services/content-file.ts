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
