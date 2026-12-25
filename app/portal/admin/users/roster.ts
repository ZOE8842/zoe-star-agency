export type RosterParams = { status?: string | string[]; seite?: string | string[] };

export function rosterParams({ status, seite }: RosterParams) {
  const page = typeof seite === "string" && /^[1-9]\d{0,6}$/.test(seite) ? Number(seite) : 1;
  return { active: status === "aktiv", page };
}

export function rosterSearch(active: boolean, page: number) {
  const query = new URLSearchParams();
  if (active) query.set("status", "aktiv");
  if (page > 1) query.set("seite", String(page));
  return query.size ? "?" + query.toString() : "";
}
