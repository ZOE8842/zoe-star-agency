// Update 7 · "Heute im Fokus" (Vorgabe Nesip 22.12.2026). Reine Funktionen ohne Laufzeit-Imports.
//
// Grundregeln:
//   * Nur Aufgaben, deren Ausloeser HEUTE zutrifft. Fehlt die Quelle (null), entfaellt die Aufgabe
//     (keine Fehlermeldung, keine 0).
//   * Jede Aufgabe: Zahl (falls belegt), Frist in Worten und ein Knopf zum Bereich. Nichts wird gesendet.
//   * Sortierung: Frist innerhalb der naechsten 24 Std. zuerst (frueheste oben), danach feste Dringlichkeit.
//   * "Erledigt" speichert die Oberflaeche je Nutzer, Markt, Berliner Tag und Aufgabe (localStorage).
//
// Quellen und Bedingungen (Datenbeschaffung in lib/zoe-ui/heute-load.ts):
//   bewerbungen   backstage_extras.review, item_key 4 ("Zur Überprüfung")  count > 0, Stand <= 24 Std.
//   nachrichten   backstage_extras.notices.unread                           > 0, Stand <= 24 Std.
//   scouting      ZoeResponse.counts.live (geprueft freie LIVEs)            > 0 (null = Quelle unklar)
//   achtung       backstage_extras.abnormal (Summe der drei Anzahlen)       > 0, Stand <= 24 Std.
//   supporter     bestätigte Hinweise der Glocke (lib/zoe-ui/supporter.ts) > 0
//   pushes        push_admin_week (0070), Slots des heutigen Tages          nur DE, nur Mi–So, > 0
//   akademie      lib/akademie (academyPreview + buildFoldOrder)            heute faellig > 0
//   events        events.start_at (offene Events)                           Start in <= 48 Std.
//   anreiz        backstage_extras.incentive, nur frischer Stand            Rest > 0 bei bekanntem Ziel
//   Wochentage (Berlin): Mo Geschenkegalerie + fehlende Push-Rückmeldungen + Liste für Yang;
//   Sa Push-Zeiten Mi–So anfragen; So Push-Rücklauf prüfen (Frist 24:00). Push-Aufgaben nur DE.
//   1. des Monats: Monatsabschluss Finanzen. Letzte 3 Tage des Monats: Anreiz-Endspurt.
//   Wochentags-/Monatsaufgaben duerfen ohne Zahl als Erinnerung erscheinen.

export interface FocusTask {
  key: string;
  title: string;
  value: number | null;
  /** Einheit/Text hinter der Zahl, z. B. "offen" */
  unit: string;
  /** Frist oder Bezug in Worten */
  due: string;
  dueAt: number | null;
  prio: number;
  /** Ziel des Knopfs: "go-<ansicht>", interne Aktion (leads, notices, abnormal, alerts, month)
   *  oder ein interner Pfad "/portal/…". null = reine Erinnerung. */
  action: string | null;
  actionLabel: string;
}

export interface FocusInput {
  now: number;
  market: "DE" | "FR";
  review: { count: number | null; at: number } | null;
  notices: { unread: number | null; at: number } | null;
  scoutLive: number | null;
  abnormal: { total: number | null; at: number } | null;
  /** Anzahl der aktuellen Hinweise. Ein Hinweis kann mehrere Geschenke enthalten. */
  supporter: number | null;
  /** Anzahl eingetragener Push-Zeiten heute (DE, Mi–So); null = Quelle fehlt */
  pushesToday: number | null;
  /** offene Push-Antworten der Runde; null = Quelle fehlt */
  pushOpen: { open: number; deadlineAt: number | null } | null;
  academy: number | null;
  /** naechste offene Events (Startzeit) */
  events: { title: string; startAt: number }[] | null;
  /** Bei begrenzter Liste die exakte Gesamtzahl oder null. Ohne Angabe ist die Liste vollständig. */
  eventCount?: number | null;
  incentive: { rest: number; label: string; unit: string }[] | null;
}

export interface BerlinDay { day: string; weekday: number; dom: number; daysInMonth: number }

/** Berliner Kalendertag (YYYY-MM-DD), Wochentag (0 = So) und Tag im Monat. */
export function berlinDay(now: number): BerlinDay {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" })
      .formatToParts(new Date(now)).map((x) => [x.type, x.value]),
  );
  const y = +p.year, m = +p.month, d = +p.day;
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { day: `${p.year}-${p.month}-${p.day}`, weekday, dom: d, daysInMonth: new Date(Date.UTC(y, m, 0)).getUTCDate() };
}

/** Frist 24:00 ist die folgende Berliner Mitternacht, auch an 23- und 25-Stunden-Tagen. */
export function berlinDayEnd(now: number): number {
  const [year, month, day] = berlinDay(now).day.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day + 1);
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  let t = target;
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(fmt.formatToParts(t).map(x => [x.type, x.value]));
    const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    if (wall === target) break;
    t += target - wall;
  }
  return t;
}

const hm = (t: number) => new Date(t).toLocaleString("de-DE", { timeZone: "Europe/Berlin", weekday: "short", hour: "2-digit", minute: "2-digit" });
const FRESH = 24 * 3600_000;
const pos = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

export function focusTasks(f: FocusInput): FocusTask[] {
  const t: FocusTask[] = [];
  const cal = berlinDay(f.now);
  const end = berlinDayEnd(f.now);
  const de = f.market === "DE";
  const add = (x: FocusTask) => t.push(x);

  if (pos(f.supporter)) add({ key: "supporter", title: "Supporter-Alarm", value: f.supporter, unit: f.supporter === 1 ? "Hinweis" : "Hinweise", due: "jetzt, solange LIVE", dueAt: null, prio: 10, action: "alerts", actionLabel: "Hinweise ansehen" });
  if (pos(f.scoutLive)) add({ key: "scouting", title: "Scouting entscheiden", value: f.scoutLive, unit: "freie LIVEs", due: "jetzt, solange LIVE", dueAt: null, prio: 15, action: "go-live", actionLabel: "Zum Scouting" });
  if (de && (cal.weekday >= 3 || cal.weekday === 0)) {
    // Die Planung springt samstags zur nächsten Runde, die Tageszahl bleibt bei der laufenden.
    if (pos(f.pushesToday)) add({
      key: "pushes", title: "Pushes heute", value: f.pushesToday, unit: "Zeiten", due: "heute", dueAt: end, prio: 20,
      action: "/portal/admin/planung", actionLabel: cal.weekday === 6 || cal.weekday === 0 ? "Zur Planung der nächsten Runde" : "Zur Planung",
    });
  }
  if (f.events) {
    const soon = f.events.filter((e) => e.startAt > f.now && e.startAt - f.now <= 48 * 3600_000).sort((a, b) => a.startAt - b.startAt);
    const total = f.eventCount === undefined ? soon.length : f.eventCount;
    if (soon.length) add({
      key: "events", title: "Events der nächsten 48 Std. · alle Märkte", value: total,
      unit: total === null ? "" : total === 1 ? "Event" : "Events",
      due: "Start " + hm(soon[0].startAt) + " (Berliner Zeit) · " + soon[0].title.slice(0, 60),
      dueAt: soon[0].startAt, prio: 30, action: "/portal/admin/events", actionLabel: "Zu den Events",
    });
  }
  if (f.review && pos(f.review.count) && f.now - f.review.at <= FRESH) add({ key: "bewerbungen", title: "Bewerbungen prüfen", value: f.review.count, unit: "zur Überprüfung", due: "heute", dueAt: null, prio: 40, action: "leads", actionLabel: "Alle ansehen" });
  if (f.abnormal && pos(f.abnormal.total) && f.now - f.abnormal.at <= FRESH) add({ key: "achtung", title: "Achtung Creator", value: f.abnormal.total, unit: "auffällig", due: "heute", dueAt: null, prio: 45, action: "abnormal", actionLabel: "Details" });
  if (f.notices && pos(f.notices.unread) && f.now - f.notices.at <= FRESH) add({ key: "nachrichten", title: "Neue Backstage-Nachrichten", value: f.notices.unread, unit: "ungelesen", due: "heute", dueAt: null, prio: 50, action: "notices", actionLabel: "Lesen" });
  if (pos(f.academy)) add({ key: "akademie", title: "Akademie fällig", value: f.academy, unit: "Schulungen", due: "heute", dueAt: null, prio: 55, action: "/portal/admin/akademie", actionLabel: "Zur Akademie" });

  // Wochentage (nur DE: Push gibt es nur in Deutschland)
  if (de && cal.weekday === 1) {
    add({ key: "geschenkegalerie", title: "Geschenkegalerie prüfen", value: null, unit: "", due: "Montag", dueAt: null, prio: 65, action: null, actionLabel: "" });
    if (f.pushOpen && pos(f.pushOpen.open)) add({ key: "push-fehlend", title: "Fehlende Push-Rückmeldungen", value: f.pushOpen.open, unit: "offen", due: "Montag", dueAt: null, prio: 25, action: "/portal/admin/planung", actionLabel: "Zur Planung" });
    add({ key: "yang", title: "Liste für Yang erstellen", value: null, unit: "", due: "Montag", dueAt: null, prio: 36, action: "/portal/admin/planung", actionLabel: "Zur Planung" });
  }
  if (de && cal.weekday === 6) add({ key: "push-anfragen", title: "Push-Zeiten Mi–So anfragen", value: null, unit: "", due: "Samstag", dueAt: null, prio: 35, action: "/portal/admin/planung", actionLabel: "Zur Planung" });
  if (de && cal.weekday === 0) add({ key: "push-ruecklauf", title: "Push-Rücklauf prüfen", value: f.pushOpen && pos(f.pushOpen.open) ? f.pushOpen.open : null, unit: f.pushOpen && pos(f.pushOpen.open) ? "offen" : "", due: "Frist heute 24:00", dueAt: end, prio: 25, action: "/portal/admin/planung", actionLabel: "Zur Planung" });
  // Monat
  if (cal.dom === 1) add({ key: "monatsabschluss", title: "Monatsabschluss Finanzen", value: null, unit: "", due: "1. des Monats", dueAt: null, prio: 38, action: "/portal/admin/finanzen", actionLabel: "Zu den Finanzen" });
  const lastDays = cal.daysInMonth - cal.dom < 3;
  const restRows = (f.incentive ?? []).filter((r) => pos(r.rest));
  if (lastDays) {
    add({ key: "endspurt", title: "Anreiz-Endspurt", value: restRows.length || null, unit: restRows.length ? "Anreize offen" : "", due: `noch ${cal.daysInMonth - cal.dom + 1} Tag(e) im Monat`, dueAt: null, prio: 32, action: "month", actionLabel: "Monat ansehen" });
  } else if (restRows.length) {
    add({ key: "anreiz", title: "Anreiz-Rest", value: restRows.length, unit: "Anreize mit Rest", due: restRows.map((r) => r.label).join(", "), dueAt: null, prio: 60, action: "anreize", actionLabel: "Anreize ansehen" });
  }

  const soonDue = (x: FocusTask) => x.dueAt !== null && x.dueAt - f.now <= 24 * 3600_000;
  return t.sort((a, b) => {
    const sa = soonDue(a), sb = soonDue(b);
    if (sa !== sb) return sa ? -1 : 1;
    if (sa && sb && a.dueAt !== b.dueAt) return a.dueAt! - b.dueAt!;
    return a.prio - b.prio;
  });
}

/** localStorage-Schluessel fuer "Erledigt": je Nutzer, Markt, Berliner Tag und Aufgabe. */
export function doneKey(viewer: string, market: string, day: string, task: string): string {
  return `zoe.fokus.done.v1:${viewer}:${market}:${day}:${task}`;
}
