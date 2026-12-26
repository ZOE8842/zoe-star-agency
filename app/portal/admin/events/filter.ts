export type EventParams = { ansicht?: string | string[]; status?: string | string[]; seite?: string | string[] };

export function eventFilter(params: EventParams) {
  const page = typeof params.seite === "string" && /^[1-9]\d{0,6}$/.test(params.seite) ? Number(params.seite) : 1;
  const zoe = params.ansicht === "zoe";
  const open = params.status === "offen";
  const search = (n: number) => {
    const query = new URLSearchParams();
    if (zoe) query.set("ansicht", "zoe");
    if (open) query.set("status", "offen");
    if (n > 1) query.set("seite", String(n));
    return query.size ? "?" + query.toString() : "";
  };
  return { page, open, search, zoe };
}
