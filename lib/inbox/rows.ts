// Gruppen können mehr Einträge enthalten als die Antwortgrenze des Dienstes.
export async function allRows<T>(
  read: (first: number, last: number) => PromiseLike<{data: T[] | null; count: number | null; error: unknown}>,
  key: (row: T) => string,
) {
  const rows = new Map<string,T>();
  let total: number | undefined;
  do {
    const first = rows.size;
    const { data, count, error } = await read(first, first + 499);
    if (error || !data || count == null || !Number.isSafeInteger(count) || count < 0 ||
        (total !== undefined && count !== total) || data.length !== Math.min(500, count - first)) return null;
    total = count;
    for (const row of data) {
      const id = key(row);
      if (!id || rows.has(id)) return null;
      rows.set(id, row);
    }
  } while (rows.size < total);
  return [...rows.values()];
}
