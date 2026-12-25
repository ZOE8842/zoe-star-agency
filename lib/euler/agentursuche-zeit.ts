// Agentursuche · gemeinsame strenge Zeitpruefung fuer Sync-Endpunkte und Admin-Ansicht (25.12.2026).
// * Kalendarisch geprueft (Rueckrechnung von Jahr, Monat, Tag): kein 30. Februar, keine 25 Uhr. Date.parse allein
//   normalisiert solche Werte stillschweigend und ist deshalb nie die Pruefung.
// * Vergleich exakt auf die Mikrosekunde wie timestamptz in PostgreSQL: auf UTC umrechnen, Bruchteil auf 6 Stellen
//   auffuellen (laengere Bruchteile werden abgeschnitten), Ergebnis als BigInt Mikrosekunden.
// Kein Import, damit Tests die Datei direkt laden koennen.

// ISO 8601 mit Datum und Uhrzeit; Sekunden, Bruchteil und Zone optional (Zone prueft zeitMikros / mitZone)
const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?(Z|[+-](\d{2}):(\d{2}))?$/;

type Teile = { j: number; mo: number; t: number; h: number; mi: number; se: number; frac: string; zone: string | null; oh: number; om: number };

function zerlege(s: unknown): Teile | null {
  if (typeof s !== "string" || s.length > 40) return null;
  const m = ISO.exec(s);
  if (!m) return null;
  const [j, mo, t, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  const se = m[6] === undefined ? 0 : Number(m[6]);
  // Jahr ab 1, Stunde 0..23, Minute/Sekunde 0..59, Offset bis 15:59
  if (j < 1 || mo < 1 || mo > 12 || t < 1 || h > 23 || mi > 59 || se > 59) return null;
  const oh = m[9] === undefined ? 0 : Number(m[9]);
  const om = m[10] === undefined ? 0 : Number(m[10]);
  if (oh > 15 || om > 59) return null;
  const d = new Date(Date.UTC(2000, mo - 1, t));
  d.setUTCFullYear(j);
  if (d.getUTCFullYear() !== j || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== t) return null;
  return { j, mo, t, h, mi, se, frac: (m[7] ?? "").slice(1), zone: m[8] ?? null, oh, om };
}

// Gueltige Zeit, Zone optional (Sync: messzeit ohne Zone wird spaeter leer gespeichert)
export const isoZeitGueltig = (s: unknown): s is string => zerlege(s) !== null;

// Gueltige Zeit mit Pflicht zur Zeitzone (Z oder +-HH:MM)
export const isoZeitMitZone = (s: unknown): s is string => zerlege(s)?.zone != null;

// Exakter Zeitpunkt in Mikrosekunden seit 1970 (UTC); null bei ungueltiger Zeit oder ohne Zone
export function zeitMikros(s: unknown): bigint | null {
  const p = zerlege(s);
  if (!p || p.zone === null) return null;
  const d = new Date(Date.UTC(2000, p.mo - 1, p.t, p.h, p.mi, p.se));
  d.setUTCFullYear(p.j);
  const vorzeichen = p.zone === "Z" ? 0 : p.zone.startsWith("-") ? -1 : 1;
  const offsetMs = vorzeichen * (p.oh * 60 + p.om) * 60_000;
  const mikros = BigInt(p.frac.padEnd(6, "0").slice(0, 6));
  return BigInt(d.getTime() - offsetMs) * 1000n + mikros;
}
