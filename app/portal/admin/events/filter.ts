export type EventParams = { status?: string | string[]; seite?: string | string[] };

export function eventFilter(params: EventParams) {
  const page = typeof params.seite === "string" && /^[1-9]\d{0,6}$/.test(params.seite) ? Number(params.seite) : 1;
  const open = params.status === "offen";
  const search = (n: number) => {
    const query = new URLSearchParams();
    if (open) query.set("status", "offen");
    if (n > 1) query.set("seite", String(n));
    return query.size ? "?" + query.toString() : "";
  };
  return { page, open, search };
}
