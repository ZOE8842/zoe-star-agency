export type GroupQuery = { seite?: string | string[] };

export function groupPage({ seite }: GroupQuery) {
  const page = typeof seite === "string" && /^[1-9]\d{0,6}$/.test(seite) ? Number(seite) : 1;
  const query = page > 1 ? `?seite=${page}` : "";
  const href = (n: number) => "/portal/admin/inbox/groups" + (n > 1 ? `?seite=${n}` : "");
  return { page, query, href };
}
