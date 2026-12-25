// Zeitmessung fuer zoeQueryData (Oberchat 23.12., Befund "Meine Creator erst nach Wartehinweis"):
// Die Oberflaeche zeigt nach 12 s "Die Antwort dauert länger", die Ursache der Dauer ist unbelegt. Diese Messung
// schreibt je Anfrage EINE Logzeile, die NUR feste Abschnittsnamen und Dauern enthaelt (Codex P2: auch kein
// view/market). Nie Handles, IDs oder Inhalte.

const ABSCHNITTE = new Set(["basis", "auffrischen", "tageswert", "aufbau", "zusatz", "seite", "karten", "monat"]);

export interface Zeitmesser {
  mark(name: string): void;
  zeile(): string;
}

// Dauer in ganzen ms; ohne gueltige Uhr "?" statt einer erfundenen Zahl
const ms = (d: number) => (Number.isFinite(d) ? String(Math.round(d)) : "?");

export function zeitmesser(jetzt: () => number = () => performance.now()): Zeitmesser {
  const start = jetzt();
  let zuletzt = start;
  const teile: string[] = [];
  return {
    mark(name: string) {
      const t = jetzt();
      // unbekannter Name: Zeit laeuft weiter (naechster Abschnitt traegt sie), aber kein Eintrag
      if (!ABSCHNITTE.has(name)) return;
      teile.push(`${name}=${ms(t - zuletzt)}ms`);
      zuletzt = t;
    },
    zeile() {
      const t = jetzt();
      // rest = Zeit seit der letzten Marke (Aufbereitung danach oder abgebrochener Abschnitt)
      return ["zoe-zeit", ...teile, `rest=${ms(t - zuletzt)}ms`, `gesamt=${ms(t - start)}ms`].join(" ");
    },
  };
}

// KALTSTART (Pruefer B P2, 25.12.): Merker je Server-Instanz. Die erste Abfrage nach dem Start einer Instanz
// traegt kalt=1, alle weiteren kalt=0. So laesst sich ein langsamer Erstaufruf vom Normalfall trennen, ohne Inhalte.
let ersterAufruf = true;

// Laeuft "lauf" mit Zeitmessung: Rueckgabe und Fehler unveraendert; genau eine Logzeile, auch bei Fehler oder
// frueher Rueckgabe. Ein Fehler der Logausgabe selbst wird geschluckt (Diagnose darf nie stoeren, Codex P2).
export async function mitZeitmessung<T>(
  lauf: (zeit: Zeitmesser) => Promise<T>,
  log: (zeile: string) => void = (zeile) => console.info(zeile),
  jetzt?: () => number,
): Promise<T> {
  const zeit = zeitmesser(jetzt);
  const kalt = ersterAufruf ? 1 : 0;   // vor dem Lauf lesen: gilt auch, wenn der erste Lauf scheitert
  ersterAufruf = false;
  try {
    return await lauf(zeit);
  } finally {
    try {
      log(`${zeit.zeile()} kalt=${kalt}`);
    } catch {
      // bewusst leer: die Antwort der Abfrage bleibt unberuehrt
    }
  }
}
