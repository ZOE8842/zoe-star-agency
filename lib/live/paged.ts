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

// A1-Nacharbeit (Codex, Befund Mittel): Offset-Seiten haben keinen gemeinsamen Datenstand. Faellt
// zwischen zwei Seiten ein Eintrag weg und kommt einer dazu, bleibt die Gesamtzahl gleich und ein
// Eintrag fehlt still; aendert sich die Gesamtzahl, bricht readPages ab ("Stand unvollstaendig").
//
// readKeyset liest nach einem UNVERAENDERLICHEN, eindeutigen Schluessel (z. B. id) in aufsteigender
// Reihenfolge: jede Seite holt die Zeilen mit Schluessel > letzter Schluessel. Garantie (belegt in
// tests/paged-keyset.test.mjs):
//   * jede Zeile, die waehrend des GANZEN Lesens die Bedingung erfuellt, kommt genau einmal vor
//     (auch wenn sich andere Spalten wie status_at aendern oder andere Zeilen wegfallen/dazukommen);
//   * wechselnde Gesamtzahl ist kein Fehler mehr; Lesefehler auf irgendeiner Seite -> kein Stand.
// Nicht abgedeckt (kein gemeinsamer Datenstand): eine Zeile, die WAEHREND des Lesens dazukommt oder
// wegfaellt, kann enthalten sein oder fehlen, und verschiedene Zeilen koennen aus leicht
// verschiedenen Momenten stammen (je Seite ein eigener Stand). Das entspricht einem Stand irgendwann
// zwischen Beginn und Ende des Lesens, nie einer Luecke bei durchgehend vorhandenen Zeilen.
// Ende nur bei einer LEEREN Seite (PostgREST kann kuerzer als angefragt liefern).
export async function readKeyset(
  page: (after: string | null, size: number) => PromiseLike<{ data: unknown; error: ReadError | null }>,
  key: string,
  opts: { max: number },
): Promise<Rows> {
  const fail = (): Rows => ({ data: null, error: { code: "incomplete_read" } });
  const rows: unknown[] = [];
  const seen = new Set<string>();
  let after: string | null = null;
  try {
    // Obergrenze der Seitenzahl (Pruefer P2-8): kurze PostgREST-Seiten mit mindestens 100 Zeilen plus
    // Reserve; noch kuerzere Seiten ueber viele Anfragen gelten als unvollstaendig (kein Stand)
    const seiten = Math.ceil((opts.max + 1) / 100) + 5;
    for (let n = 0; n < seiten; n++) {
      const { data, error } = await page(after, CHUNK);
      if (error) return { data: null, error };
      if (!Array.isArray(data) || data.length > CHUNK) return fail();
      if (data.length === 0) return { data: rows, error: null };
      for (const row of data) {
        const v = (row as Record<string, unknown> | null)?.[key];
        const k = typeof v === "string" && v ? v : typeof v === "number" && Number.isSafeInteger(v) ? String(v) : null;
        if (k === null || seen.has(k)) return fail();   // fehlender Schluessel oder Dublette: kein Stand
        seen.add(k);
        rows.push(row);
      }
      after = String((data.at(-1) as Record<string, unknown>)[key]);
      if (rows.length > opts.max) return { data: rows, error: null };   // Aufrufer meldet "unvollstaendig"
    }
    return fail();
  } catch {
    return fail();
  }
}

// A1-Nacharbeit (Abnahme 2240): gleich viele Ein- und Austritte waehrend des Lesens. readKeyset allein
// garantiert nur die durchgehend vorhandenen Zeilen. readKeysetStabil liest danach die SCHLUESSEL erneut
// (gleiche Bedingung, nur die Schluesselspalte) und vergleicht die Mengen. Bei Gleichheit gilt
// (Pruefer-Herleitung): jede Zeile, die waehrend der GANZEN zweiten Lesung vorhanden war, ist im
// Ergebnis, und jede Zeile im Ergebnis war irgendwann vorhanden. Ein- und Austritte waehrend der
// ersten Lesung (auch gleich viele) fallen als Abweichung auf -> erneut lesen, hoechstens `versuche`
// Mal, sonst kein Stand ("incomplete_read"). Was erst waehrend der zweiten Lesung dazukommt, kann
// fehlen (ohne gemeinsamen Datenstand unvermeidbar). Keine atomare Momentaufnahme: Werte
// veraenderlicher Spalten koennen aus verschiedenen Momenten stammen.
export async function readKeysetStabil(
  page: (after: string | null, size: number) => PromiseLike<{ data: unknown; error: ReadError | null }>,
  keys: (after: string | null, size: number) => PromiseLike<{ data: unknown; error: ReadError | null }>,
  key: string,
  opts: { max: number; versuche?: number },
): Promise<Rows> {
  const versuche = Math.max(1, Math.min(opts.versuche ?? 3, 5));
  for (let v = 0; v < versuche; v++) {
    const voll = await readKeyset(page, key, opts);
    if (voll.error || !voll.data) return voll;
    if (voll.data.length > opts.max) return voll;                    // Aufrufer meldet "unvollstaendig"
    const nur = await readKeyset(keys, key, opts);
    if (nur.error || !nur.data) return nur;
    const a = new Set(voll.data.map((r) => String((r as Record<string, unknown>)[key])));
    const b = nur.data.map((r) => String((r as Record<string, unknown>)[key]));
    if (a.size === b.length && b.every((k) => a.has(k))) return voll;
  }
  return { data: null, error: { code: "incomplete_read" } };
}

// A1-Folge (Bauleitung): gemeinsamer Baustein fuer Keyset-Abfragen mit supabase-js.
// Haengt "Schluessel > after" an (falls vorhanden) und sortiert aufsteigend nach dem Schluessel.
export function nachSchluessel<Q extends { gt(c: string, v: string): Q; order(c: string): Q; limit(n: number): Q }>(
  q: Q, key: string, after: string | null, size: number,
): Q {
  return (after === null ? q : q.gt(key, after)).order(key).limit(size);
}

/** Nach dem Lesen: mehr als max Zeilen gilt als unvollstaendig (Leistungsgrenze, kein stilles Kuerzen). */
export function hoechstens(r: Rows, max: number): Rows {
  return r.data && r.data.length > max ? { data: null, error: { code: "incomplete_read" } } : r;
}

/** Stabile Reihenfolge nach dem Lesen wiederherstellen (Keyset liefert nach dem Schluessel). */
// Pruefer P2-5: Vergleich nach JS-Zeichencodes, nicht nach Postgres-Kollation. Fuer die genutzten Spalten
// (ASCII-Kennungen, Markt, Zeitstempel im PostgREST-Format "...+00:00" mit/ohne Bruchteil) gleich;
// bei Gleichstand nicht-ASCII-Texte kann die Reihenfolge von der Datenbank abweichen.
export function sortiere<T>(rows: T[], keys: { col: keyof T & string; desc?: boolean }[]): T[] {
  const s = (v: unknown) => (v == null ? "" : String(v));
  return [...rows].sort((a, b) => {
    for (const { col, desc } of keys) {
      const x = s(a[col]), y = s(b[col]);
      if (x !== y) return (x < y ? -1 : 1) * (desc ? -1 : 1);
    }
    return 0;
  });
}
