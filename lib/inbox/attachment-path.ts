// Das Upload-Ende vergibt genau ein Verzeichnis pro Nutzer und einen flachen Dateinamen.
export function attachmentOwner(path: unknown): string | null {
  if (typeof path !== "string") return null;
  const parts = path.split("/");
  if (parts.length !== 2) return null;
  const [owner, file] = parts;
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(owner)) return null;
  if (!file || file === "." || file === ".." || /[^A-Za-z0-9._-]/.test(file)) return null;
  return owner;
}
