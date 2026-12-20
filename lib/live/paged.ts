// Server-only helper. Every page must use the same RLS session, an exact
// PostgREST count and a total order (unique key as the final tie-breaker).
type ReadError = { code?: string; message?: string };
type Result = { data: unknown; error: ReadError | null; count: number | null };
type Rows = { data: unknown[] | null; error: ReadError | null };
const CHUNK = 1000;

// PostgREST can return fewer than CHUNK rows even in the middle of a result.
// Do not use page length as the end marker. A gap must never become "no holds".
export async function readPages(
  page: (from: number, to: number) => PromiseLike<Result>,
  keys: readonly string[],
): Promise<Rows> {
  const fail = (): Rows => ({ data: null, error: { code: "incomplete_read" } });
  const rows: unknown[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  try {
    do {
      const { data, error, count } = await page(rows.length, rows.length + CHUNK - 1);
      if (error) return { data: null, error };
      if (count === null || !Number.isSafeInteger(count) || count < 0 ||
          (total !== undefined && count !== total) || !Array.isArray(data) ||
          data.length > CHUNK || rows.length + data.length > count ||
          (count !== 0 && data.length === 0)) return fail();
      total = count;
      for (const row of data) {
        const parts = keys.map((k) => row?.[k]);
        if (!parts.length || parts.some((k) => typeof k !== "string" || !k)) return fail();
        const key = JSON.stringify(parts);
        if (seen.has(key)) return fail();
        seen.add(key);
        rows.push(row);
      }
    } while (rows.length < total);
    return { data: rows, error: null };
  } catch {
    return fail();
  }
}
