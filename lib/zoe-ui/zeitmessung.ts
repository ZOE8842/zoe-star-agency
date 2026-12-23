// Zeitmessung fuer zoeQueryData (Oberchat 23.12., Befund "Meine Creator erst nach Wartehinweis"):
// Die Oberflaeche zeigt nach 12 s "Die Antwort dauert länger", die Ursache der Dauer ist unbelegt. Diese Messung
// schreibt je Anfrage EINE Logzeile mit festen Abschnittsnamen und Dauern. Nie Handles, IDs oder Inhalte:
// Abschnittsnamen nur aus der festen Liste, view/market nur bei harmlosem Format, sonst "?".

const ABSCHNITTE = new Set(["basis", "auffrischen", "tageswert", "aufbau", "zusatz", "seite", "monat"]);

export interface Zeitmesser {
  mark(name: string): void;
  zeile(view: string, market: string): string;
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
      if (ABSCHNITTE.has(name)) teile.push(`${name}=${ms(t - zuletzt)}ms`);
      zuletzt = t;
    },
    zeile(view: string, market: string) {
      const v = /^[a-z]{2,12}$/.test(view) ? view : "?";
      const m = /^(DE|FR)$/.test(market) ? market : "?";
      return ["zoe-zeit", `view=${v}`, `market=${m}`, ...teile, `gesamt=${ms(jetzt() - start)}ms`].join(" ");
    },
  };
}
