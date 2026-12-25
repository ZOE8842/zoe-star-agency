// Agentursuche · gemeinsame Zeichenregel fuer Admin-Ansicht und Sync-Endpunkte (25.12.2026).
// Massstab ist das SQL aus supabase/entwurf/0090 (NICHT eingespielt), das wir nicht aendern:
// * btrim(x) ohne zweites Argument kuerzt nur das ASCII-Leerzeichen U+0020 am Rand -> trimSql(), nie trim().
// * length() zaehlt Unicode-Codepoints -> zeichenAnzahl() nach trimSql().
// * x ~ '[[:cntrl:]]' trifft C0 (U+0000..U+001F), DEL (U+007F) und C1 (U+0080..U+009F); in PGlite nachgemessen.
//   Solche Zeichen fuehren an jeder Stelle zur Ablehnung, auch am Rand.
// * NBSP und andere Unicode-Leerzeichen sind normale Zeichen (werden nicht gekuerzt, zaehlen mit).
// Kein Import, damit Tests die Datei direkt laden koennen.

export const STEUER = /[\u0000-\u001f\u007f-\u009f]/;

// wie PostgreSQL btrim(x): nur U+0020 an beiden Raendern
export function trimSql(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && s.charCodeAt(a) === 0x20) a++;
  while (b > a && s.charCodeAt(b - 1) === 0x20) b--;
  return s.slice(a, b);
}

// Unicode-Codepoints wie length() in PostgreSQL
export function zeichenAnzahl(s: string): number {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

// Suchtext wie euler_agentursuche_anfragen: trimSql, 3..128 Codepoints, keine Steuerzeichen; sonst null
export function suchtextSql(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 4096 || STEUER.test(v)) return null;
  const q = trimSql(v);
  const n = zeichenAnzahl(q);
  return n >= 3 && n <= 128 ? q : null;
}

// gespeicherter Suchtext wie die Tabellenpruefung der Spalte query (bereits gekuerzt)
export const suchtextGespeichertOk = (v: unknown): v is string => typeof v === "string" && suchtextSql(v) === v;

// Sichtbar nur, wenn mindestens ein Buchstabe, eine Ziffer, ein Satzzeichen oder ein Symbol vorkommt
// (\p{L}, \p{N}, \p{P}, \p{S}). Leerzeichen, Steuer- und Formatzeichen (Cf) sowie rein kombinierende Zeichen
// (Mn/Mc/Me, z. B. U+034F, U+FE0F) zaehlen nie als sichtbar (Positivdefinition, Codex P2 zu 364ea32).
// BEWUSST STRENGER ALS 0090 (Ansage 00, 25.12.): 0090 nimmt z. B. einen Namen nur aus NBSP an; Admin und Sync
// lehnen ihn ab, damit nie ein leerer Treffer angezeigt wird.
const SICHTBAR = /[\p{L}\p{N}\p{P}\p{S}]/u;
export const hatSichtbaresZeichen = (s: string): boolean => SICHTBAR.test(s);

// Katalogname: wie euler__treffer_ok (btrim nicht leer, 1..256 Codepoints, keine Steuerzeichen)
// plus hatSichtbaresZeichen (bewusst strenger als 0090, siehe oben)
export function katalognameOk(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 512 || STEUER.test(v)) return false;
  const n = zeichenAnzahl(v);
  return n >= 1 && n <= 256 && trimSql(v) !== "" && hatSichtbaresZeichen(v);
}
