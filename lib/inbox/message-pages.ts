export type MessageQuery = { seite?: string | string[]; q?: string | string[] };

export function messagePage(params: MessageQuery) {
  const page = typeof params.seite === "string" && /^[1-9]\d{0,6}$/.test(params.seite) ? Number(params.seite) : 1;
  const query = typeof params.q === "string" ? params.q.trim() : "";
  const search = (n: number) => {
    const s = new URLSearchParams();
    if (query) s.set("q", query);
    if (n > 1) s.set("seite", String(n));
    return s.size ? "?" + s.toString() : "";
  };
  return { page, query, search };
}
