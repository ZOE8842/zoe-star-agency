// Bereich 13 · Cloe · Aura (13–19), 20.12.2026
// Trennt, was das Web (iPhone) darf, von dem, was nur die native Samsung-App kann.
// Quelle: Live-Untertitel/07_Spezifikation_Cloe-App.md (Abschnitte 2–10).
// Keine vorgetäuschte Fernsteuerung: das Web stellt nur Anfragen ("angefordert").
// "ausgefuehrt" gibt es nur, wenn das Gerät es selbst gemeldet hat.

export const SCHWELLE_VERBUNDEN_S = 90; // Heartbeat bis 90 s = verbunden
export const SCHWELLE_AUSFALL_S = 300; // älter als 5 min = Ausfall

// plattform: "web" = auf dem iPhone im Browser möglich, "samsung" = nur in der App auf dem Gerät.
export const AKTIONEN = [
  { id: "status", name: "Status je Konto ansehen", plattform: "web", art: "lesen", braucht: "nichts" },
  { id: "protokoll", name: "Tagesprotokoll lesen", plattform: "web", art: "lesen", braucht: "nichts" },
  { id: "stopp", name: "Stopp alle anfordern", plattform: "web", art: "anfordern", braucht: "nichts",
    hinweis: "Immer anforderbar. Gilt erst als erledigt, wenn das Gerät es meldet." },
  { id: "kisten", name: "Schatzkisten (Random oder @Name) anfordern", plattform: "web", art: "anfordern", braucht: "verbunden" },
  { id: "chat-eigen", name: "Chat im eigenen LIVE anfordern", plattform: "web", art: "anfordern", braucht: "verbunden" },
  { id: "chat-fremd", name: "Chat in fremden LIVEs", plattform: "web", art: "gesperrt", braucht: "verbunden",
    hinweis: "Gesperrt bis zur Entscheidung (Spezifikation Abschnitt 10: Spam, Abwerben, KI-Kennzeichnung)." },
  { id: "uebersetzen", name: "Übersetzen & Einfügen", plattform: "samsung", art: "nativ", braucht: "gerät",
    hinweis: "Tippt und fügt am Handy ein (Bedienungshilfe). Nicht aus dem Web ausführbar." },
  { id: "countdown-oeffnen", name: "Kiste öffnen per Texterkennung", plattform: "samsung", art: "nativ", braucht: "gerät" },
  { id: "untertitel", name: "Untertitel-Leiste über TikTok", plattform: "samsung", art: "nativ", braucht: "gerät" },
  { id: "bedienungshilfe", name: "Bedienungshilfe einschalten", plattform: "samsung", art: "nativ", braucht: "gerät",
    hinweis: "Nur am Gerät in den Android-Einstellungen." },
];

// Verbindungsstatus aus dem letzten Heartbeat. hb = { ts, bedienungshilfe, zen_mode } oder null.
export function verbindung(hb, jetzt = new Date()) {
  if (!hb || !hb.ts) return { zustand: "unbekannt", grund: "noch nie gemeldet" };
  const alter = (jetzt - new Date(hb.ts)) / 1000;
  if (!(alter >= -5)) return { zustand: "unbekannt", grund: "Zeitstempel ungültig oder in der Zukunft" };
  if (alter > SCHWELLE_AUSFALL_S) {
    return { zustand: "ausfall", grund: `letzte Meldung vor ${Math.round(alter / 60)} min`, alterS: Math.round(alter) };
  }
  if (alter > SCHWELLE_VERBUNDEN_S) {
    return { zustand: "verzoegert", grund: `letzte Meldung vor ${Math.round(alter)} s`, alterS: Math.round(alter) };
  }
  const warnungen = [];
  if (hb.bedienungshilfe === false) warnungen.push("Bedienungshilfe aus");
  // Aus Logzeilen abgeleitete Heartbeats kennen beides nicht: nicht raten, Aufträge bleiben blockiert
  if (hb.bedienungshilfe === "unbekannt") warnungen.push("Bedienungshilfe unbekannt");
  if (hb.zen_mode === "unbekannt") warnungen.push("Nicht-stören-Stand unbekannt");
  if (hb.zen_mode === 2) warnungen.push("Nicht stören (totale Stille): TikTok-Ton fehlt");
  return { zustand: "verbunden", grund: "ok", alterS: Math.max(0, Math.round(alter)), warnungen };
}

// Sicht für das iPhone: je Aktion erlaubt / blockiert mit Grund.
export function iphoneAnsicht(hb, jetzt = new Date()) {
  const v = verbindung(hb, jetzt);
  const web = AKTIONEN.filter((a) => a.plattform === "web").map((a) => {
    let erlaubt = a.art !== "gesperrt";
    let grund = a.art === "gesperrt" ? a.hinweis : null;
    if (erlaubt && a.braucht === "verbunden") {
      if (v.zustand !== "verbunden") {
        erlaubt = false;
        grund = `Gerät ${v.zustand}: ${v.grund}`;
      } else if (v.warnungen?.length) {
        erlaubt = false;
        grund = v.warnungen.join("; ");
      }
    }
    return { id: a.id, name: a.name, art: a.art, erlaubt, grund };
  });
  const nativ = AKTIONEN.filter((a) => a.plattform === "samsung").map((a) => ({
    id: a.id, name: a.name, nurAmGeraet: true, hinweis: a.hinweis ?? null,
  }));
  return { verbindung: v, web, nativ };
}

// Auftrag anfordern: ehrlicher Status. Das Web setzt nie "ausgefuehrt".
export function auftragAnfordern(aktionId, hb, jetzt = new Date()) {
  const a = AKTIONEN.find((x) => x.id === aktionId);
  if (!a) return { status: "abgelehnt", grund: "unbekannte Aktion" };
  if (a.plattform !== "web") return { status: "abgelehnt", grund: "nur nativ auf dem Samsung-Gerät" };
  const sicht = iphoneAnsicht(hb, jetzt).web.find((x) => x.id === aktionId);
  if (!sicht.erlaubt) return { status: "abgelehnt", grund: sicht.grund };
  return { status: "angefordert", grund: "wartet auf Bestätigung durch das Gerät" };
}
