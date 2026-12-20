// Bereich 13 · Heartbeat-Ableiter · Aura (13–19), 20.12.2026
// Leitet aus gespeicherten Zeilen einen Heartbeat für cloe.mjs ab:
//  - logcat-Zeile mit Tag LiveUT (Format threadtime, ohne Jahr), z. B.
//    "12-20 10:00:05.123  1234  1250 I LiveUT: DE: Hallo"
//  - Protokollzeile (jsonl) mit Feld "zeit" = "YYYY-MM-DD HH:MM:SS" (Berliner Zeit)
// Reine Textverarbeitung: KEIN adb, KEIN logcat, KEIN run-as. Eingabe sind gespeicherte Zeilen.
// bedienungshilfe und zen_mode sind aus diesen Quellen nicht ableitbar: "unbekannt".
// Annahme (dokumentiert, nicht belegt): Gerätezeit = Berliner Zeit.

// Berliner Wanduhrzeit in ein Date umrechnen (Sommer-/Winterzeit über Intl).
// Bei der Umstellung im Herbst kommt 02:00–02:59 zweimal vor: mit bis (Date) gewinnt der jüngste
// Zeitpunkt, der nicht nach bis liegt; sonst der frühere.
export function berlinZuDate(j, mo, t, h, mi, s, bis = null) {
  const roh = Date.UTC(j, mo - 1, t, h, mi, s);
  const offset = (ms) => {
    const teile = new Intl.DateTimeFormat("en-US", {
      timeZone: "Europe/Berlin", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric",
    }).formatToParts(new Date(ms)).reduce((a, p) => ((a[p.type] = Number(p.value)), a), {});
    return Date.UTC(teile.year, teile.month - 1, teile.day, teile.hour, teile.minute, teile.second) - ms;
  };
  // Kandidaten: Berlin = UTC+1 oder UTC+2. Gültig ist, wer beim Zurückrechnen denselben Offset hat.
  const kandidaten = [3600000, 7200000]
    .map((off) => roh - off)
    .filter((ms) => offset(ms) === roh - ms)
    .sort((a, b) => a - b);
  if (!kandidaten.length) return new Date(roh - 3600000); // Lücke im Frühjahr (02:xx gibt es nicht): Winterzeit annehmen
  const passend = bis ? kandidaten.filter((ms) => ms <= bis.getTime()) : [];
  return new Date(passend.length ? passend.at(-1) : kandidaten[0]);
}

const LOGCAT = /^(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})\.\d{3}\s+\d+\s+\d+\s+[VDIWEF]\s+LiveUT\s*:/;

export function zeitAusLogcat(zeile, jahr, bis = null) {
  const m = LOGCAT.exec(zeile);
  if (!m) return null;
  const [mo, t, h, mi, s] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || t < 1 || t > 31 || h > 23 || mi > 59 || s > 59) return null;
  return berlinZuDate(jahr, mo, t, h, mi, s, bis);
}

export function zeitAusProtokoll(zeile, bis = null) {
  let o;
  try { o = JSON.parse(zeile); } catch { return null; }
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(String(o?.zeit ?? ""));
  if (!m) return null;
  const [j, mo, t, h, mi, s] = m.slice(1).map(Number);
  return berlinZuDate(j, mo, t, h, mi, s, bis);
}

// Jüngster gültiger Zeitstempel über beide Quellen. Zeiten in der Zukunft zählen nicht.
export function heartbeatAbleiten({ logcatZeilen = [], protokollZeilen = [] }, jetzt = new Date()) {
  const jahr = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", year: "numeric" }).format(jetzt));
  let bester = null;
  const pruefe = (d, quelle) => {
    if (!d || Number.isNaN(d.getTime()) || d - jetzt > 5000) return; // Zukunft: ignorieren
    if (!bester || d > bester.ts) bester = { ts: d, quelle };
  };
  const bis = new Date(jetzt.getTime() + 5000);
  for (const z of logcatZeilen) {
    let d = zeitAusLogcat(z, jahr, bis);
    if (d && d - jetzt > 5000) d = zeitAusLogcat(z, jahr - 1, bis); // Jahreswechsel (Dezember → Januar)
    pruefe(d, "logcat");
  }
  for (const z of protokollZeilen) pruefe(zeitAusProtokoll(z, bis), "protokoll");
  if (!bester) return null;
  return { ts: bester.ts.toISOString(), quelle: bester.quelle, bedienungshilfe: "unbekannt", zen_mode: "unbekannt" };
}
