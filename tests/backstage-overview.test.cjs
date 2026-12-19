// Tests der Backstage-Uebersicht (Parser + Anzeige-Hilfen) ohne Netz und DB.
// Aufruf aus dem Projektstamm: node --test tests/backstage-overview.test.cjs
// (Node 24, nutzt stripTypeScriptTypes aus node:module)
//
// Alle Handles und Werte hier sind erfunden. Die Zahlen der Abnahmefaelle
// stammen aus 00-ERST-LESEN §1 (18.12.) und dem FR-Kontrollfall im
// Quellencheck, nicht aus Rohdaten.

const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const src = stripTypeScriptTypes(readFileSync("lib/backstage/overview-parse.ts", "utf8")).replace(/^export /gm, "");
const names = [
  "parseCardNumber", "parseCount", "parsePercent", "parseLiveDiamonds", "localToUtcIso",
  "parseOverviewDocument", "describeRatio", "percentagePointDiff", "pickPreviousHour",
  "computeDelta", "freshness", "formatAge", "topLive", "liveHeadline", "formatDiamonds",
  "formatPp", "formatSignedInt", "isValidTimeZone", "localTimeCandidates", "resolveMeasuredAt",
];
const P = new Function(src + "\nreturn {" + names.join(",") + "};")();

const NB = " ";
const TZ = "Europe/Berlin";

// Erfundenes overview-Dokument im Format der Quelle
function doc({
  at = "2026-12-18T22:55:12.000000",
  dayStart = "2026-12-18T01:00:00",
  diamonds = ["11,83K", "105,1K", `11,25${NB}%`],
  active = ["5", "7", `71,42${NB}%`],
  validActive = ["3", "4", `75${NB}%`],
  newCreators = ["0", "0", "-"],
  goLive = [`50${NB}%`, `70${NB}%`, `71,42${NB}%`],
  validGoLive = [`30${NB}%`, `40${NB}%`, `75${NB}%`],
  liveCount = 2,
  liveTotal = 10,
  liveNow = [{ username: "demo.lina", diamonds: "3,671" }, { username: "demo.leo", diamonds: "168" }],
  metrics,
} = {}) {
  const m = (v) => ({ current: v[0], yesterday: v[1], ratio: v[2] });
  return {
    scraped_at: at,
    day_anchor: { now: at, logical_today_start: dayStart, logical_yesterday_start: "2026-12-17T01:00:00" },
    url: "https://example.test/overview",
    metrics: metrics ?? {
      diamonds: m(diamonds),
      active_creators: m(active),
      new_creators: m(newCreators),
      valid_go_live_rate: m(validGoLive),
      go_live_rate: m(goLive),
      valid_active_creators: m(validActive),
    },
    live_count: liveCount,
    live_total: liveTotal,
    live_now: liveNow,
    raw_text_excerpt: "erfunden",
  };
}

function lite(rec) {
  return {
    scraped_at: rec.scraped_at,
    logical_today_start: rec.logical_today_start,
    diamonds: rec.metrics.diamonds.current,
    go_live_rate: rec.metrics.go_live_rate.current,
    valid_go_live_rate: rec.metrics.valid_go_live_rate.current,
  };
}

// --- Einzelfelder ---------------------------------------------------------

test("Tageskarte: Dezimalkomma mit K/M, ganze Zahlen, echte Null", () => {
  assert.deepEqual(P.parseCardNumber("643,03K"), { value: 643030, raw: "643,03K", status: "ok", step: 10 });
  assert.equal(P.parseCardNumber("7,55K").value, 7550);
  assert.equal(P.parseCardNumber("11,83K").value, 11830);
  assert.equal(P.parseCardNumber("215K").value, 215000);
  assert.equal(P.parseCardNumber("215K").step, 1000);
  assert.equal(P.parseCardNumber("1,2M").value, 1200000);
  assert.equal(P.parseCardNumber("850").value, 850);
  assert.equal(P.parseCardNumber("850").step, 1);
  const zero = P.parseCardNumber("0");
  assert.deepEqual([zero.status, zero.value], ["ok", 0]);
});

test("Tageskarte: fehlend und unlesbar bleiben getrennt von Null", () => {
  assert.equal(P.parseCardNumber(null).status, "missing");
  assert.equal(P.parseCardNumber("").status, "missing");
  assert.equal(P.parseCardNumber("-").status, "missing");
  assert.equal(P.parseCardNumber("12,5").status, "unparsed"); // Komma ohne K/M
  assert.equal(P.parseCardNumber("3,671").status, "unparsed"); // Listenformat gehoert nicht auf die Karte
  assert.equal(P.parseCardNumber("abc").value, null);
});

test("Jetzt-LIVE-Liste: Komma ist Tausender, Punkt ist Dezimal (keine globale Kommaregel)", () => {
  assert.equal(P.parseLiveDiamonds("3,671").value, 3671);
  assert.equal(P.parseLiveDiamonds("168").value, 168);
  assert.equal(P.parseLiveDiamonds("0").value, 0);
  assert.equal(P.parseLiveDiamonds("17.3k").value, 17300);
  assert.equal(P.parseLiveDiamonds("17.3k").step, 100);
  assert.equal(P.parseLiveDiamonds("1,095.6k").value, 1095600);
  assert.equal(P.parseLiveDiamonds("1,151k").value, 1151000);
  assert.equal(P.parseLiveDiamonds("22.04.2026").status, "unparsed");
  assert.equal(P.parseLiveDiamonds("3,67").status, "unparsed");
  assert.equal(P.parseLiveDiamonds(null).status, "missing");
});

test("Prozent: geschuetztes Leerzeichen, ohne Leerzeichen, Strich = kein Vergleich", () => {
  assert.equal(P.parsePercent(`11,25${NB}%`).value, 11.25);
  assert.equal(P.parsePercent(`30${NB}%`).value, 30);
  assert.equal(P.parsePercent("9%").value, 9);
  assert.equal(P.parsePercent("-").status, "no_comparison");
  assert.equal(P.parsePercent("11.25 %").status, "unparsed");
});

test("Zeit: lokale Quelle -> UTC, Tagesgrenze 01:00, Sommerzeit", () => {
  assert.equal(P.localToUtcIso("2026-12-18T01:00:00", TZ), "2026-12-18T00:00:00.000Z");
  assert.equal(P.localToUtcIso("2026-12-19T13:59:01.139525", TZ), "2026-12-19T12:59:01.139Z");
  assert.equal(P.localToUtcIso("2026-07-01T12:00:00", TZ), "2026-07-01T10:00:00.000Z");
  assert.equal(P.localToUtcIso("2026-07-01T12:00:00+02:00", TZ), "2026-07-01T10:00:00.000Z");
  assert.equal(P.localToUtcIso("19.12.2026 13:59", TZ), null);
  assert.equal(P.localToUtcIso("2026-12-18T01:00:00", "Mars/Olympus"), null);
  assert.equal(P.isValidTimeZone("Europe/Paris"), true);
});

test("Zeitumstellung Herbst: doppelte 02:55 wird nicht geraten", () => {
  // 25.10.2026: 03:00 MESZ -> 02:00 MEZ, 02:55 gibt es zweimal
  const c = P.localTimeCandidates("2026-10-25T02:55:00", TZ);
  assert.deepEqual(c.candidates, ["2026-10-25T00:55:00.000Z", "2026-10-25T01:55:00.000Z"]);
  const noHint = P.resolveMeasuredAt("2026-10-25T02:55:00", TZ);
  assert.equal(noHint.iso, null);
  assert.match(noHint.issue, /mehrdeutig/);
  // Mit UTC vom Push-Skript ergeben die beiden Messungen zwei Zeitpunkte
  const first = P.resolveMeasuredAt("2026-10-25T02:55:00", TZ, "2026-10-25T00:55:00.000123Z");
  const second = P.resolveMeasuredAt("2026-10-25T02:55:00", TZ, "2026-10-25T01:55:00Z");
  assert.equal(first.iso, "2026-10-25T00:55:00.000Z");
  assert.equal(second.iso, "2026-10-25T01:55:00.000Z");
  // UTC, das zu keiner Deutung passt, wird abgelehnt
  assert.equal(P.resolveMeasuredAt("2026-10-25T02:55:00", TZ, "2026-10-25T05:00:00Z").iso, null);
  assert.equal(P.resolveMeasuredAt("2026-10-25T02:55:00", TZ, "2026-10-25T01:55:00").iso, null); // ohne Offset
  // Dokument ohne UTC-Hinweis: kein Messzeitpunkt -> Sync verwirft den Stand
  const rec = P.parseOverviewDocument(doc({ at: "2026-10-25T02:55:00.0", dayStart: "2026-10-25T02:00:00" }), "DE", TZ);
  assert.equal(rec.scraped_at, null);
  const rec2 = P.parseOverviewDocument(doc({ at: "2026-10-25T02:55:00.0", dayStart: "2026-10-25T02:00:00" }), "DE", TZ, "2026-10-25T01:55:00Z");
  assert.equal(rec2.scraped_at, "2026-10-25T01:55:00.000Z");
  // Tagesgrenze 02:00 in der doppelten Stunde: frueherer Zeitpunkt (00:00 UTC), mit Hinweis
  assert.equal(rec2.logical_today_start, "2026-10-25T00:00:00.000Z");
  assert.ok(rec2.issues.some((i) => i.includes("Zeitumstellung")));
});

test("Zeitumstellung Fruehjahr: nicht existierende 02:30 wird abgelehnt", () => {
  // 29.03.2026: 02:00 MEZ -> 03:00 MESZ
  assert.deepEqual(P.localTimeCandidates("2026-03-29T02:30:00", TZ).candidates, []);
  assert.equal(P.resolveMeasuredAt("2026-03-29T02:30:00", TZ).iso, null);
  assert.equal(P.localTimeCandidates("2026-03-29T03:30:00", TZ).candidates[0], "2026-03-29T01:30:00.000Z");
});

test("Nackte Zahl statt Text bei Karte/Prozent/Anzahl wird nicht geraten", () => {
  assert.equal(P.parsePercent(11.25).status, "unparsed");
  assert.equal(P.parseCardNumber(1.234).status, "unparsed");
  assert.equal(P.parseCount(43).status, "unparsed");
  assert.equal(P.parseLiveDiamonds(3671).value, 3671); // LIVE-Liste: ganze Zahl erlaubt
});

// --- Abnahmefaelle --------------------------------------------------------

test("FR-Kontrollfall 18.12.: 7,55K / 11,83K, ratio 11,25 % ist kein Plus", () => {
  const r1955 = P.parseOverviewDocument(doc({ at: "2026-12-18T19:55:30.0", diamonds: ["7,55K", "105,1K", `7,18${NB}%`], liveCount: 0, liveNow: [] }), "FR", TZ);
  const r2255 = P.parseOverviewDocument(doc(), "FR", TZ);
  assert.equal(r1955.metrics.diamonds.current.value, 7550);
  assert.equal(r2255.metrics.diamonds.current.value, 11830);
  assert.equal(P.formatDiamonds(r2255.metrics.diamonds.current), "rund 11.830");

  const ratio = P.describeRatio(r2255.metrics.diamonds.ratio);
  assert.equal(ratio.ratioPct, 11.25);
  assert.equal(ratio.changePct, -88.75);
  assert.match(ratio.text, /^11,25 % des Vortags · rund 88,75 % weniger$/);
  assert.doesNotMatch(ratio.text, /\+/);

  // Tagesgrenze aus der Quelle (01:00 Berlin = 00:00 UTC)
  assert.equal(r2255.logical_today_start, "2026-12-18T00:00:00.000Z");
  // 0 von 10 LIVE um 19:55 ist bestaetigt leer
  assert.equal(r1955.live_status, "confirmed_empty");
  assert.equal(r1955.live_total, 10);
  // live_now "3,671" = 3.671 ganze Diamanten, "168" = 168
  assert.deepEqual(r2255.live_now.map((e) => e.diamonds), [3671, 168]);
});

test("FR-Kontrollfall: 21:55 -> 22:55 rund +4.240 Diamanten und +10 Prozentpunkte Go-LIVE", () => {
  const prev = P.parseOverviewDocument(doc({ at: "2026-12-18T21:55:10.0", diamonds: ["7,59K", "105,1K", `7,22${NB}%`], goLive: [`40${NB}%`, `70${NB}%`, `57,14${NB}%`], liveCount: 1, liveNow: [{ username: "demo.leo", diamonds: "40" }] }), "FR", TZ);
  const cur = P.parseOverviewDocument(doc(), "FR", TZ);
  const pick = P.pickPreviousHour(lite(cur), [lite(prev)]);
  const d = P.computeDelta(lite(cur), pick);
  assert.equal(d.ok, true);
  assert.equal(d.diamonds, 4240);
  assert.equal(d.approx, true); // beide Werte gerundet (K-Anzeige)
  assert.equal(d.goLivePp, 10);
  assert.equal(P.formatPp(d.goLivePp), "+10 Pp.");
  assert.equal(d.minutes, 60);
});

test("DE 18.12.: 275.000 -> 561.000 sind 286.000 in drei Stunden, nicht die letzte Stunde", () => {
  const de = (at, diamonds, liveCount) =>
    P.parseOverviewDocument(doc({
      at, diamonds: [diamonds, "640K", `50${NB}%`],
      active: ["43", "45", `95,55${NB}%`], validActive: ["38", "43", `88,37${NB}%`],
      liveCount, liveTotal: 81,
      liveNow: Array.from({ length: liveCount }, (_, i) => ({ username: `demo.de${i}`, diamonds: String(1000 - i) })),
    }), "DE", TZ);
  const r1959 = de("2026-12-18T19:59:00.0", "275K", 11);
  const r2159 = de("2026-12-18T21:59:00.0", "439K", 15);
  const r2259 = de("2026-12-18T22:59:00.0", "561K", 17);

  assert.equal(r1959.metrics.diamonds.current.value, 275000);
  assert.equal(r2259.metrics.diamonds.current.value, 561000);
  assert.equal(r2259.metrics.diamonds.current.value - r1959.metrics.diamonds.current.value, 286000);

  // Drei Stunden Abstand ist kein Stundenvergleich
  assert.equal(P.pickPreviousHour(lite(r2259), [lite(r1959)]), null);
  assert.equal(P.computeDelta(lite(r2259), null).reason, "kein Vergleichsstand");
  // Mit dem Stand eine Stunde vorher: +122.000 (Beispielwert)
  const d = P.computeDelta(lite(r2259), P.pickPreviousHour(lite(r2259), [lite(r1959), lite(r2159)]));
  assert.equal(d.diamonds, 122000);
  assert.equal(P.formatSignedInt(d.diamonds), "+122.000");

  // 11 von 81 bzw. 17 von 81 LIVE
  assert.deepEqual([r1959.live_count, r1959.live_total, r1959.live_status], [11, 81, "listed"]);
  assert.deepEqual([r2259.live_count, r2259.live_total], [17, 81]);
  // 43 aktiv, 38 gueltig aktiv, 17 jetzt LIVE sind drei verschiedene Felder
  assert.equal(r2259.metrics.active_creators.current.value, 43);
  assert.equal(r2259.metrics.valid_active_creators.current.value, 38);
  assert.equal(r2259.live_count, 17);
  assert.equal(r2259.metrics_status, "ok");
});

test("Tageswechsel: Vergleich ueber die Tagesgrenze beginnt neu", () => {
  const a = P.parseOverviewDocument(doc({ at: "2026-12-19T00:55:00.0", dayStart: "2026-12-18T01:00:00" }), "FR", TZ);
  const b = P.parseOverviewDocument(doc({ at: "2026-12-19T01:55:00.0", dayStart: "2026-12-19T01:00:00", diamonds: ["120", "112,3K", `0,1${NB}%`] }), "FR", TZ);
  const d = P.computeDelta(lite(b), P.pickPreviousHour(lite(b), [lite(a)]));
  assert.equal(d.ok, false);
  assert.equal(d.reason, "Tageswechsel, Vergleich beginnt neu");
  assert.equal(d.diamonds, null);
});

// --- Zustaende ------------------------------------------------------------

test("Niemand LIVE nur bei bestaetigter leerer Liste", () => {
  const empty = P.parseOverviewDocument(doc({ liveCount: 0, liveNow: [] }), "FR", TZ);
  assert.equal(empty.live_status, "confirmed_empty");
  assert.equal(P.liveHeadline("confirmed_empty", 0, 10, false, "22:55"), "Niemand LIVE (0 von 10)");

  const noCount = P.parseOverviewDocument(doc({ liveCount: null, liveNow: [] }), "FR", TZ);
  assert.equal(noCount.live_status, "unknown");

  const noMetrics = P.parseOverviewDocument(doc({ metrics: {}, liveCount: 0, liveNow: [] }), "FR", TZ);
  assert.equal(noMetrics.metrics_status, "missing");
  assert.equal(noMetrics.live_status, "unknown");
  assert.equal(P.liveHeadline("unknown", null, null, false, "22:55"), "LIVE-Stand nicht bestätigt");

  const contradict = P.parseOverviewDocument(doc({ liveCount: 0, liveNow: [{ username: "demo.x", diamonds: "5" }] }), "FR", TZ);
  assert.equal(contradict.live_status, "unknown");
});

test("Unvollstaendige LIVE-Liste wird erkannt", () => {
  const r = P.parseOverviewDocument(doc({ liveCount: 12, liveTotal: 51, liveNow: [{ username: "demo.a", diamonds: "1" }] }), "DE", TZ);
  assert.equal(r.live_status, "listed");
  assert.equal(r.live_list_complete, false);
  assert.ok(r.issues.some((i) => i.includes("unvollstaendig")));
});

test("Fehlende Kennzahl, kein Vergleich und echte Null bleiben unterscheidbar", () => {
  const r = P.parseOverviewDocument(doc({ newCreators: ["0", "0", "-"], validActive: [null, null, null] }), "DE", TZ);
  assert.deepEqual([r.metrics.new_creators.current.status, r.metrics.new_creators.current.value], ["ok", 0]);
  assert.equal(r.metrics.new_creators.ratio.status, "no_comparison");
  assert.equal(P.describeRatio(r.metrics.new_creators.ratio).kind, "none");
  assert.equal(r.metrics.valid_active_creators.current.status, "missing");
  assert.equal(r.metrics_status, "partial");
});

test("Veraltet: Alter wird gezeigt, Stand ueber 90 Minuten gilt als alt", () => {
  const now = Date.parse("2026-12-19T15:00:00.000Z");
  const fresh = P.freshness("2026-12-19T14:30:00.000Z", now);
  assert.deepEqual([fresh.ageMinutes, fresh.stale, fresh.text], [30, false, "vor 30 Min."]);
  const old = P.freshness("2026-12-19T11:55:00.000Z", now);
  assert.deepEqual([old.stale, old.text], [true, "vor 3 Std. 5 Min."]);
  assert.equal(P.freshness(null, now).stale, true);
  assert.equal(P.liveHeadline("listed", 2, 10, true, "11:55"), "Zuletzt LIVE um 11:55: 2 von 10");
  assert.equal(P.liveHeadline("listed", 2, 10, false, "14:30"), "Jetzt LIVE: 2 von 10");
});

test("Top 3 nach Diamanten, unlesbare Werte ans Ende", () => {
  const r = P.parseOverviewDocument(doc({
    liveCount: 5,
    liveNow: [
      { username: "demo.a", diamonds: "168" },
      { username: "demo.b", diamonds: "22.04.2026" },
      { username: "demo.c", diamonds: "3,671" },
      { username: "demo.d", diamonds: "17.3k" },
      { username: "demo.e", diamonds: "0" },
    ],
  }), "DE", TZ);
  assert.deepEqual(P.topLive(r.live_now, 3).map((e) => e.username), ["demo.d", "demo.c", "demo.a"]);
  assert.equal(P.topLive(r.live_now, 5)[4].username, "demo.b");
  assert.ok(r.issues.some((i) => i.includes("nicht lesbar")));
});

test("Kaputtes Dokument wirft nicht", () => {
  const r = P.parseOverviewDocument(null, "DE", TZ);
  assert.equal(r.scraped_at, null);
  assert.equal(r.metrics_status, "missing");
  assert.equal(r.live_status, "unknown");
});
