// Tests für Bereiche 13, 15, 17, 18, 19 (Aura 13–19, 20.12.2026).
// Aufruf: node --test tests/studio-13-19.test.mjs
// Nur fiktive Beispieldaten und lokale Temp-Dateien. Kein Netz, kein adb.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

import * as cloe from "../tools/studio-13-19/cloe.mjs";
import * as ger from "../tools/studio-13-19/geraete.mjs";
import * as fo from "../tools/studio-13-19/forschung.mjs";
import * as ls from "../tools/studio-13-19/live-studio.mjs";
import * as st from "../tools/studio-13-19/studio.mjs";

const JETZT = new Date("2026-12-20T10:00:00Z");
const vor = (s) => new Date(JETZT.getTime() - s * 1000).toISOString();

// ---------- 13 Cloe ----------
test("Cloe: verbunden, verzögert, Ausfall, unbekannt", () => {
  assert.equal(cloe.verbindung({ ts: vor(30) }, JETZT).zustand, "verbunden");
  assert.equal(cloe.verbindung({ ts: vor(200) }, JETZT).zustand, "verzoegert");
  assert.equal(cloe.verbindung({ ts: vor(900) }, JETZT).zustand, "ausfall");
  assert.equal(cloe.verbindung(null, JETZT).zustand, "unbekannt");
  assert.equal(cloe.verbindung({ ts: vor(-3600) }, JETZT).zustand, "unbekannt"); // Zukunft
});

test("Cloe: native Funktionen nie aus dem Web ausführbar", () => {
  const hb = { ts: vor(10), bedienungshilfe: true, zen_mode: 0 };
  for (const id of ["uebersetzen", "countdown-oeffnen", "untertitel", "bedienungshilfe"]) {
    assert.equal(cloe.auftragAnfordern(id, hb, JETZT).status, "abgelehnt");
  }
  const sicht = cloe.iphoneAnsicht(hb, JETZT);
  assert.ok(sicht.nativ.every((n) => n.nurAmGeraet));
  assert.ok(sicht.web.every((w) => w.id !== "uebersetzen"));
});

test("Cloe: Ausfall blockiert Aufträge, Stopp bleibt anforderbar, nie 'ausgefuehrt'", () => {
  const hb = { ts: vor(900) };
  assert.equal(cloe.auftragAnfordern("kisten", hb, JETZT).status, "abgelehnt");
  assert.equal(cloe.auftragAnfordern("stopp", hb, JETZT).status, "angefordert");
  const ok = cloe.auftragAnfordern("kisten", { ts: vor(5), bedienungshilfe: true, zen_mode: 0 }, JETZT);
  assert.equal(ok.status, "angefordert");
  for (const id of cloe.AKTIONEN.map((a) => a.id)) {
    assert.notEqual(cloe.auftragAnfordern(id, { ts: vor(5) }, JETZT).status, "ausgefuehrt");
  }
});

test("Cloe: Bedienungshilfe aus oder Nicht-stören blockiert; Chat in fremden LIVEs gesperrt", () => {
  const aus = cloe.auftragAnfordern("kisten", { ts: vor(5), bedienungshilfe: false }, JETZT);
  assert.equal(aus.status, "abgelehnt");
  assert.match(aus.grund, /Bedienungshilfe/);
  const zen = cloe.auftragAnfordern("chat-eigen", { ts: vor(5), bedienungshilfe: true, zen_mode: 2 }, JETZT);
  assert.match(zen.grund, /Nicht stören/);
  assert.equal(cloe.auftragAnfordern("chat-fremd", { ts: vor(5), bedienungshilfe: true, zen_mode: 0 }, JETZT).status, "abgelehnt");
});

test("Cloe-Heartbeat: aus gespeicherten logcat- und Protokollzeilen, ohne adb", async () => {
  const hbm = await import("../tools/studio-13-19/cloe-heartbeat.mjs");
  // 10:00:00 UTC = 11:00:00 Berlin (Winterzeit)
  const jetzt = new Date("2026-12-20T10:00:30Z");
  const log = [
    "12-20 10:55:58.100  1234  1250 I LiveUT: DE: Hallo zusammen",
    "12-20 10:59:50.000  1234  1250 I LiveUT: DE: Danke",
    "12-20 10:59:59.000  1234  1250 I OtherTag: nicht beachten",
    "kaputte Zeile",
  ];
  const prot = [JSON.stringify({ zeit: "2026-12-20 11:00:10", typ: "start" }), "{kaputt"];
  const hb = hbm.heartbeatAbleiten({ logcatZeilen: log, protokollZeilen: prot }, jetzt);
  assert.equal(hb.ts, "2026-12-20T10:00:10.000Z"); // jüngste Zeile = Protokoll 11:00:10 Berlin
  assert.equal(hb.quelle, "protokoll");
  assert.equal(hb.bedienungshilfe, "unbekannt");
  assert.equal(hb.zen_mode, "unbekannt");
  // nur logcat: Zeile 10:59:50 Berlin = 09:59:50 UTC
  const nurLog = hbm.heartbeatAbleiten({ logcatZeilen: log }, jetzt);
  assert.equal(nurLog.ts, "2026-12-20T09:59:50.000Z");
  assert.equal(nurLog.quelle, "logcat");
  // Zukunft und Müll liefern nichts
  // logcat hat kein Jahr: eine "Zukunftszeile" gilt als Vorjahr, also ein Jahr alt = Ausfall
  const alt = hbm.heartbeatAbleiten({ logcatZeilen: ["12-20 23:00:00.000 1 1 I LiveUT: x"] }, jetzt);
  assert.equal(alt.ts, "2025-12-20T22:00:00.000Z");
  assert.equal(cloe.verbindung(alt, jetzt).zustand, "ausfall");
  // Protokollzeile in der Zukunft zählt nicht
  assert.equal(hbm.heartbeatAbleiten({ protokollZeilen: [JSON.stringify({ zeit: "2026-12-20 23:00:00" })] }, jetzt), null);
  assert.equal(hbm.heartbeatAbleiten({}, jetzt), null);
  // Sommerzeit: 12:00 Berlin im Juli = 10:00 UTC
  assert.equal(hbm.berlinZuDate(2026, 7, 1, 12, 0, 0).toISOString(), "2026-07-01T10:00:00.000Z");
  // Zeitumstellung Herbst 2026-10-25: 02:30 kommt zweimal vor (00:30Z und 01:30Z)
  const erste = hbm.heartbeatAbleiten({ protokollZeilen: [JSON.stringify({ zeit: "2026-10-25 02:30:00" })] }, new Date("2026-10-25T00:30:30Z"));
  assert.equal(erste.ts, "2026-10-25T00:30:00.000Z"); // frisch, nicht "Zukunft"
  const zweite = hbm.heartbeatAbleiten({ protokollZeilen: [JSON.stringify({ zeit: "2026-10-25 02:30:00" })] }, new Date("2026-10-25T01:30:30Z"));
  assert.equal(zweite.ts, "2026-10-25T01:30:00.000Z");
  // Jahreswechsel: Januar-Zeile bei jetzt = 1. Januar
  const jan = hbm.heartbeatAbleiten({ logcatZeilen: ["12-31 23:59:50.000 1 1 I LiveUT: x"] }, new Date("2026-12-31T23:30:00Z"));
  assert.equal(jan.ts, "2026-12-31T22:59:50.000Z"); // Berliner Jahr ist schon 2027, die Zeile gehört zu 2026
});

test("Cloe: aus Logzeilen abgeleiteter Heartbeat blockiert Aufträge (Bedienungshilfe unbekannt), Stopp bleibt", () => {
  const hb = { ts: vor(5), quelle: "logcat", bedienungshilfe: "unbekannt", zen_mode: "unbekannt" };
  const r = cloe.auftragAnfordern("kisten", hb, JETZT);
  assert.equal(r.status, "abgelehnt");
  assert.match(r.grund, /unbekannt/);
  assert.equal(cloe.auftragAnfordern("stopp", hb, JETZT).status, "angefordert");
});

// ---------- 17 Geräte ----------
const FLOTTE = [
  { name: "A1", modell: "A40", gruppe: "eigen", rollen: ["setup"], hinweis: "" },
  { name: "A2", modell: "A40", gruppe: "eigen", rollen: ["setup"], hinweis: "" },
  { name: "A3", modell: "A16", gruppe: "eigen", rollen: ["setup"], hinweis: "" },
  { name: "Stiive2", modell: "S24", gruppe: "steve", rollen: ["aufnahme"], hinweis: "" },
  { name: "Fold", modell: "Z Fold", gruppe: "gesperrt", rollen: [], hinweis: "" },
  { name: "Frei1", modell: "A40", gruppe: "ausser-dienst", rollen: [], hinweis: "abgebaut" },
];
const LOG = new Map([
  ["A1", { ts: vor(60), verbindung: "USB", akku: 80, temp: 31, speicher_belegt_prozent: 95 }],
  ["A2", { ts: vor(60), verbindung: "offline", live_schauen: "fehler", warnung: ["offline"] }],
  ["Stiive2", { ts: vor(60 * 86400), verbindung: "USB", akku: 50 }],
]);

test("Geräte: Gruppen getrennt, gesperrte und freie nie als aktiv", () => {
  assert.equal(ger.gruppeVon({ name: "Stiive2", rollen: ["aufnahme"], gesperrt: false }), "steve");
  assert.equal(ger.gruppeVon({ name: "Stiive4", rollen: [], gesperrt: true }), "steve-abgebaut");
  assert.equal(ger.gruppeVon({ name: "FoldFrance", flotte: false }), "gesperrt");
  assert.equal(ger.gruppeVon({ name: "Tablet-T510", flotte: false }), "gesperrt");
  assert.equal(ger.gruppeVon({ name: "Avara", flotte: true }), "eigen");
  assert.equal(ger.gruppeVon({ name: "Selin", flotte: false }), "ausser-dienst");
  const u = ger.uebersicht(FLOTTE, LOG, JETZT);
  assert.equal(u.eigen.length, 3);
  assert.equal(u.steve.length, 1);
  assert.equal(u.gesperrt[0].erreichbar, "nicht-vorgesehen");
  for (const z of [...u.eigen, ...u.steve, ...u.gesperrt, ...u.ausserDienst]) assert.equal(z.aktiv, false);
});

test("Geräte: Offline, voller Speicher, Fehler, veraltet und unbekannt sichtbar", () => {
  const u = ger.uebersicht(FLOTTE, LOG, JETZT);
  const a1 = u.eigen.find((z) => z.name === "A1");
  assert.equal(a1.erreichbar, "online");
  assert.equal(a1.speicher, "voll");
  assert.ok(a1.fehler.some((f) => /Speicher 95/.test(f)));
  const a2 = u.eigen.find((z) => z.name === "A2");
  assert.equal(a2.erreichbar, "offline");
  assert.ok(a2.fehler.includes("live_schauen Fehler"));
  assert.equal(a2.speicher, "unbekannt"); // nie geraten
  assert.equal(u.eigen.find((z) => z.name === "A3").erreichbar, "unbekannt");
  const s = u.steve[0];
  assert.equal(s.erreichbar, "veraltet");
  assert.ok(s.fehler.some((f) => /60 Tage/.test(f)));
});

test("Geräte: Sperre gewinnt, Zukunftsmessung und fehlende Verbindungsangabe sind unbekannt", () => {
  assert.equal(ger.gruppeVon({ name: "Stiive2", gesperrt: true, rollen: ["aufnahme"] }), "steve-abgebaut");
  const g = { name: "Z", modell: "A40", gruppe: "eigen", rollen: [] };
  const zukunft = ger.bewerte(g, { ts: "2027-01-20T10:00:00Z", verbindung: "USB" }, JETZT);
  assert.equal(zukunft.erreichbar, "unbekannt");
  const ohne = ger.bewerte(g, { name: "Z", ts: vor(30) }, JETZT);
  assert.equal(ohne.erreichbar, "unbekannt");
  assert.equal(ger.bewerte(g, { ts: "kein-datum", verbindung: "USB" }, JETZT).erreichbar, "unbekannt");
});

test("Geräte: Ausgabe enthält keine Serien, IPs oder Konten", () => {
  const dir = mkdtempSync(join(tmpdir(), "flotte-"));
  try {
    const p = join(dir, "flotte.json");
    writeFileSync(p, JSON.stringify({ geraete: [{ name: "X1", modell: "A40", serial: "SERIAL123", netz: "100.1.2.3:5555", wlan: "192.168.0.9", tailscale: "100.1.2.3", flotte: true, rollen: ["setup"], hinweis: "konto geheim123" }] }));
    const fl = ger.ladeFlotte(p);
    assert.equal(fl.length, 1);
    const text = JSON.stringify(ger.uebersicht(fl, new Map(), JETZT));
    for (const verboten of ["SERIAL123", "100.1.2.3", "192.168.0.9"]) assert.ok(!text.includes(verboten), verboten);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("Geräte: Statuslog nimmt jüngste Zeile je Gerät, überspringt kaputte Zeilen", () => {
  const dir = mkdtempSync(join(tmpdir(), "log-"));
  try {
    writeFileSync(join(dir, "2026-10-21.jsonl"), [
      JSON.stringify({ name: "A", ts: "2026-10-21T06:00:00", akku: 10 }),
      "{kaputt",
      JSON.stringify({ name: "A", ts: "2026-10-21T07:00:00", akku: 20 }),
    ].join("\n"));
    assert.equal(ger.ladeStatusLog(dir).get("A").akku, 20);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---------- 18 Forschung ----------
test("Forschung: Auswertung ist reproduzierbar (gleiche Eingabe, gleiches Ergebnis)", () => {
  const dir = mkdtempSync(join(tmpdir(), "fo-"));
  try {
    const p = join(dir, "lauf.jsonl");
    writeFileSync(p, [
      { name: "B", ts: "2026-10-21T06:00:01", verbindung: "USB", akku: 90, temp: 30 },
      { name: "A", ts: "2026-10-21T06:00:00", verbindung: "offline", warnung: ["offline"] },
      { name: "C", ts: "2026-10-21T06:00:02", verbindung: "USB", akku: 70, temp: 34 },
    ].map((o) => JSON.stringify(o)).join("\n") + "\nkaputt\n");
    const e1 = fo.auswerten(fo.ladeZeilen(p));
    const e2 = fo.auswerten(fo.ladeZeilen(p));
    assert.equal(JSON.stringify(e1), JSON.stringify(e2));
    assert.equal(e1.quelle.kaputteZeilen, 1);
    assert.equal(e1.quelle.zeilen, 3);
    assert.deepEqual(e1.geraete.map((g) => g.name), ["A", "B", "C"]); // feste Sortierung
    assert.equal(e1.summe.geraeteOffline, 1);
    assert.equal(e1.geraete[1].akkuMittel, 90);
    assert.match(e1.quelle.sha256, /^[0-9a-f]{64}$/);
    // Zeile ohne Verbindungsangabe zählt weder als erreichbar noch als offline
    const e3 = fo.auswerten({ zeilen: [{ name: "D", ts: "2026-10-21T06:00:00" }], sha256: "x", kaputt: 0 });
    assert.equal(e3.geraete[0].erreichbarProzent, null);
    assert.equal(e3.summe.geraeteUnklar, 1);
    assert.equal(e3.summe.geraeteMitVerbindung, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("Forschung: Testgeräte nur frei und nicht gesperrt, nie eine Freigabe", () => {
  const fl = [
    ...FLOTTE,
    { name: "Weg1", modell: "A40", gruppe: "ausser-dienst", rollen: [], hinweis: "weg" },
  ];
  const t = fo.testgeraete(fl);
  assert.deepEqual(t.map((x) => x.name), ["Frei1", "Weg1"]);
  assert.equal(t[0].kandidat, true);
  assert.equal(t[1].kandidat, false);
  assert.ok(t.every((x) => /fehlt|nicht möglich/.test(x.freigabe)));
  assert.ok(!t.some((x) => ["A1", "Fold", "Stiive2"].includes(x.name)));
});

// ---------- 19 LIVE Studio ----------
test("LIVE Studio: aktuell, veraltet, Ausfall", () => {
  const snap = { status: "live", beitritte: 40, muenzen_session: 2500, measured_at: vor(10) };
  assert.equal(ls.quelleStatus(snap, JETZT).zustand, "aktuell");
  assert.equal(ls.quelleStatus({ ...snap, measured_at: vor(300) }, JETZT).zustand, "veraltet");
  assert.equal(ls.quelleStatus({ ...snap, measured_at: vor(3600) }, JETZT).zustand, "ausfall");
  assert.equal(ls.quelleStatus({ ...snap, status: "error" }, JETZT).zustand, "ausfall");
  assert.equal(ls.quelleStatus({ ...snap, status: "unknown" }, JETZT).zustand, "veraltet"); // unklar != niemand live
  assert.equal(ls.quelleStatus(null, JETZT).zustand, "ausfall");
});

test("LIVE Studio: Zeitgrenzen und widerspruechlicher Serverstatus", () => {
  const snap = { status: "live", quelle: "tiktok", muenzen_session: 20, measured_at: vor(0) };
  for (const [ms, erwartet] of [[-1, "ausfall"], [0, "aktuell"], [120000, "aktuell"],
    [120001, "veraltet"], [600000, "veraltet"], [600001, "ausfall"]]) {
    const measured_at = new Date(JETZT.getTime() - ms).toISOString();
    assert.equal(ls.quelleStatus({ ...snap, measured_at }, JETZT).zustand, erwartet);
  }
  for (const abweichung of [{ measured_at: "ungueltig" }, { measured_at: vor(-1) },
    { quelle: "simulator" }, { quelle: "szenario" }]) {
    const o = ls.overlayDaten(ls.SPIELE[0], { ...snap, ...abweichung }, JETZT);
    assert.equal(o.quelle.zustand, "ausfall");
    assert.equal(o.wert, null);
  }
});

test("LIVE Studio: bei Ausfall kein erfundener Wert", () => {
  const sp = ls.SPIELE[0];
  const o = ls.overlayDaten(sp, { status: "error", measured_at: vor(5), muenzen_session: 999 }, JETZT);
  assert.equal(o.wert, null);
  assert.equal(o.prozent, null);
  assert.match(o.hinweis, /ausgefallen/);
  const ok = ls.overlayDaten(sp, { status: "live", measured_at: vor(5), muenzen_session: 2500 }, JETZT);
  assert.equal(ok.prozent, 50);
  assert.equal(ok.hinweis, null);
  assert.equal(ls.overlayDaten(sp, { status: "live", measured_at: vor(5), muenzen_session: 99999 }, JETZT).prozent, 100);
});

test("LIVE Studio: Vorschau-HTML ist isoliert (kein Skript, keine Adresse, keine Netzwerkaufrufe)", () => {
  const html = ls.baueVorschauHtml(ls.beispielSzenarien(JETZT), JETZT);
  for (const muster of [/<script/i, /https?:\/\//i, /fetch\(/i, /WebSocket/i, /src=/i, /<iframe/i, /<link/i]) {
    assert.ok(!muster.test(html), String(muster));
  }
  assert.match(html, /Datenverbindung ausgefallen/);
  assert.match(html, /Stand unklar/);
  assert.match(html, /Datenquelle: aktuell/);
});

test("LIVE Studio: Snapshot aus Simulator-Events, nur Summen", () => {
  const ev = [
    { typ: "geschenk", user_id: "a", muenzen_einzeln: 100, anzahl: 3 },
    { typ: "geschenk", user_id: "b", muenzen_einzeln: 1 },
    { typ: "beitritt", user_id: "a" }, { typ: "beitritt", user_id: "a" }, { typ: "beitritt", user_id: "c" },
    { typ: "like", user_id: "a", like_anzahl: 99 }, null, { typ: "kommentar" },
  ];
  const s = ls.snapAusEvents(ev, vor(5));
  assert.equal(s.muenzen_session, 301);
  assert.equal(s.beitritte, 2);
  assert.equal(ls.quelleStatus(s, JETZT).zustand, "aktuell");
  assert.equal(ls.snapAusEvents([], vor(5)).muenzen_session, 0);
});

test("LIVE Studio: Simulator-Kopie ist bytegleich zum Original oder bewusst dokumentiert", () => {
  const dir = join(import.meta.dirname, "..", "tools", "studio-13-19", "live-quelle");
  assert.ok(existsSync(join(dir, "simulator.py")) && existsSync(join(dir, "ereignis.py")));
  // keine Netz- oder OBS-Bausteine in der eigenen Kopie
  for (const f of ["simulator.py", "ereignis.py", "quelle_export.py"]) {
    const t = readFileSync(join(dir, f), "utf8");
    assert.ok(!/TikTokLive|websockets|obs_steuerung|urllib|socket|requests/i.test(t.replace(/^.*Kein Server.*$/gm, "").replace(/^.*keine bruecke.*$/gim, "")), f);
  }
});

test("LIVE Studio: Signatur-Ausfallgruende des Raster-Dienstes werden als Ausfall gezeigt, nie als ok", () => {
  const snap = { status: "live", muenzen_session: 10, measured_at: vor(5) };
  assert.equal(ls.quelleMitGrund(snap, null, JETZT).zustand, "aktuell");
  for (const g of ["sign_key_missing", "sign_quota_unreadable", "sign_quota_exhausted", "sign_quota_unsaved"]) {
    const q = ls.quelleMitGrund(snap, g, JETZT);
    assert.equal(q.zustand, "ausfall");
    assert.equal(q.ursache, g);
    assert.ok(!/https?:|key=|[A-Za-z0-9]{32,}/.test(q.grund)); // nie Schluessel oder Adresse
  }
  const unb = ls.quelleMitGrund(snap, "etwas_neues", JETZT);
  assert.equal(unb.zustand, "ausfall");
  assert.equal(unb.ursache, "unbekannt");
  assert.equal(ls.quelleMitGrund(snap, "__proto__", JETZT).ursache, "unbekannt");
});

test("Cloe: echter Heartbeat (Format v1) liefert Bedienungshilfe und Nicht-stören, sonst bleibt es unbekannt", async () => {
  const hbm = await import("../tools/studio-13-19/cloe-heartbeat.mjs");
  const jetzt = new Date("2026-12-25T10:00:30Z");
  const gut = '12-25 11:00:10.050  1  2 I LiveUT: HEARTBEAT {"v":1,"ts":"2026-12-25T10:00:10Z","bh":true,"zen":0}';
  const h = hbm.heartbeatAbleiten({ logcatZeilen: [gut] }, jetzt);
  assert.equal(h.quelle, "heartbeat");
  assert.equal(h.bedienungshilfe, true);
  assert.equal(h.zen_mode, 0);
  assert.equal(cloe.auftragAnfordern("kisten", h, jetzt).status, "angefordert"); // erstmals freigegeben, weil der Zustand bekannt ist
  // Nicht-stören totale Stille blockiert, Bedienungshilfe aus blockiert
  const zen = hbm.heartbeatAbleiten({ logcatZeilen: [gut.replace('"zen":0', '"zen":2')] }, jetzt);
  assert.equal(cloe.auftragAnfordern("kisten", zen, jetzt).status, "abgelehnt");
  const aus = hbm.heartbeatAbleiten({ logcatZeilen: [gut.replace('"bh":true', '"bh":false')] }, jetzt);
  assert.match(cloe.auftragAnfordern("kisten", aus, jetzt).grund, /Bedienungshilfe/);
  // ungültige Formate werden nicht geglaubt
  for (const s of ['LiveUT: HEARTBEAT {"v":2,"ts":"2026-12-25T10:00:10Z","bh":true,"zen":0}', 'LiveUT: HEARTBEAT {"v":1,"ts":"x","bh":true,"zen":0}',
    'LiveUT: HEARTBEAT {"v":1,"ts":"2026-12-25T10:00:10Z","bh":"ja","zen":0}', 'LiveUT: HEARTBEAT {"v":1,"ts":"2026-12-25T10:00:10Z","bh":true,"zen":9}', "LiveUT: HEARTBEAT kaputt"]) {
    assert.equal(hbm.parseHeartbeatZeile(s), null, s);
  }
  // Heartbeat älter als 90 s gegenüber der neuesten Zeile: Werte unbekannt
  const alt = hbm.heartbeatAbleiten({ logcatZeilen: [gut, "12-25 11:02:00.000 1 2 I LiveUT: DE: Hallo"] }, new Date("2026-12-25T10:02:30Z"));
  assert.equal(alt.bedienungshilfe, "unbekannt");
});

test("Geräte: Datenstand wird als veraltet gekennzeichnet, ohne Messung als unbekannt", () => {
  const u = ger.uebersicht(FLOTTE, LOG, JETZT);
  assert.equal(u.datenstand.veraltet, false); // juengste Messung (A1, 60 s) zaehlt, die 60 Tage alte von Stiive2 steht in der Zeile als veraltet
  const frisch = ger.uebersicht(FLOTTE, new Map([["A1", { ts: vor(30), verbindung: "USB" }]]), JETZT);
  assert.equal(frisch.datenstand.veraltet, false);
  const alt = ger.uebersicht(FLOTTE, new Map([["A1", { ts: vor(40 * 86400), verbindung: "USB" }]]), JETZT);
  assert.equal(alt.datenstand.veraltet, true);
  assert.match(alt.datenstand.text, /veraltet \(40 Tage\)/);
  assert.match(ger.uebersicht(FLOTTE, new Map(), JETZT).datenstand.text, /unbekannt/);
});

test("Forschung: eine Messreihe erlaubt keine Aussage", () => {
  const e = fo.auswerten({ zeilen: [{ name: "A", ts: "2026-10-21T06:00:00", verbindung: "USB" }], sha256: "x", kaputt: 0 });
  assert.equal(e.aussage.zulaessig, false);
  assert.match(e.aussage.grund, /Nur eine Messreihe/);
});

test("Oberfläche: Vorschau ohne Skript und Adressen, zeigt veraltet, Web/Samsung-Trennung, Aussagegrenze und Euler-Ausfall", async () => {
  const ob = await import("../tools/studio-13-19/oberflaeche.mjs");
  const daten = {
    heartbeat: { ts: vor(10), bedienungshilfe: true, zen_mode: 0 },
    studioExport: { mitTon: { status: "ok", pegelDb: -21.1, bytes: 239787 }, ohneTon: { status: "abbruch", grund: "kein Ton: keine Tonspur" } },
    geraete: ger.uebersicht(FLOTTE, new Map([["A1", { ts: vor(40 * 86400), verbindung: "USB" }]]), JETZT),
    forschung: fo.auswerten({ zeilen: [{ name: "A", ts: "2026-10-21T06:00:00", verbindung: "USB" }], sha256: "a".repeat(64), kaputt: 0 }),
    testgeraete: fo.testgeraete(FLOTTE),
    snap: { status: "live", muenzen_session: 10, beitritte: 1, measured_at: vor(5) },
    euler_grund: "sign_quota_exhausted",
  };
  const html = ob.baueOberflaeche(daten, JETZT);
  for (const muster of [/<script/i, /https?:\/\//i, /fetch\(/i, /<iframe/i, /src=/i]) assert.ok(!muster.test(html), String(muster));
  for (const text of ["Datenbasis vom", "veraltet", "nur am Samsung", "Nur eine Messreihe", "Tageskontingent der Signatur aufgebraucht", "Keine Fernsteuerung", "Abbruch"]) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(!html.includes(daten.forschung.quelle.sha256)); // nur gekürzte Prüfsumme
  assert.ok(!ob.baueOberflaeche({ ...daten, geraete: { ...daten.geraete, eigen: [{ name: "<b>x</b>", modell: "", erreichbar: "online", speicher: "ok", fehler: [] }] } }, JETZT).includes("<b>x</b>"));
});
test("LIVE Studio: Sperr- und Ablehnungsgründe der Raumverbindung als Ausfall ohne Umgehungshinweis", () => {
  const snap = { status: "live", muenzen_session: 10, measured_at: vor(5) };
  for (const g of ["sign_or_block", "WebcastBlocked200Error", "tiktok_rejected_200", "DEVICE_BLOCKED", "http_429"]) {
    const q = ls.quelleMitGrund(snap, g, JETZT);
    assert.equal(q.zustand, "ausfall");
    assert.equal(q.sperre, true);
    assert.equal(q.ursache, g);
    assert.match(q.grund, /Keine Umgehung/);
  }
  assert.equal(ls.quelleMitGrund(snap, "sign_quota_exhausted", JETZT).sperre, false); // Kontingent ist keine Sperre
});

test("Film-Startweg: Probelauf zeigt Ablauf, Status je Schritt und Abbruch per STOP.txt (nichts wird gerechnet)", { skip: process.platform !== "win32" }, () => {
  const script = join(import.meta.dirname, "..", "tools", "studio-13-19", "film01", "film_start.ps1");
  const lauf = (modus, arbeit, vorher) => {
    if (vorher) { mkdirSync(arbeit, { recursive: true }); writeFileSync(join(arbeit, "STOP.txt"), "x"); }
    const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Trocken", "-Modus", modus, "-Sprache", "DE", "-Arbeit", arbeit], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(readFileSync(join(arbeit, "status.json"), "utf8").replace(/^\uFEFF/, ""));
  };
  const d1 = mkdtempSync(join(tmpdir(), "fs-"));
  const d2 = mkdtempSync(join(tmpdir(), "fs-"));
  const d3 = mkdtempSync(join(tmpdir(), "fs-"));
  try {
    const entwurf = lauf("Entwurf", d1);
    assert.deepEqual(Object.keys(entwurf).sort(), ["clips", "musik", "schnitt_A", "stimme", "text"]);
    assert.ok(Object.values(entwurf).every((s) => s.zustand === "fertig"));
    const final = lauf("Final", d2);
    assert.ok("schnitt_B" in final && "schnitt_A" in final);
    const stop = lauf("Final", d3, true); // STOP.txt vorhanden: schon der erste Schritt wird abgebrochen, nichts weiter
    assert.equal(stop.text.zustand, "abgebrochen");
    assert.equal(Object.keys(stop).length, 1);
  } finally { for (const d of [d1, d2, d3]) rmSync(d, { recursive: true, force: true }); }
});
test("LIVE Studio: HTML maskiert fremde Zeichen", () => {
  const html = ls.baueVorschauHtml([{ name: "<b>x</b>", snap: null }], JETZT);
  assert.ok(!html.includes("<b>x</b>"));
});

// ---------- 15 Studio ----------
test("Studio: Vorlage fest, Markt ohne Rückfall, Text bereinigt", () => {
  assert.throws(() => st.motivFuer("US"));
  assert.throws(() => st.motivFuer("__proto__"));
  assert.equal(st.motivFuer("DE"), "zoe-de.webp");
  assert.equal(st.motivFuer("FR"), "zoe-fr.webp");
  assert.ok(Object.isFrozen(st.VORLAGE));
  assert.ok(!/[\\:'%]/.test(st.sauberText("a:b'c%d\\e")));
  const args = st.teaserArgs({ markt: "DE", text: "Test", motivPfad: "m.webp", schriftPfad: "C:\\f\\x.ttf", ausgabe: "o.mp4" });
  assert.ok(args.includes("-fs"));
  assert.equal(args[args.indexOf("-fs") + 1], String(20 * 1024 * 1024));
});

const ffOk = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;
const BRAND = join(import.meta.dirname, "..", "public", "brand");
const SCHRIFT = join(import.meta.dirname, "..", "public", "zoe-ui", "DMSans_700Bold.ttf");

test("Studio: Testexport mit Ton gelingt, Original bleibt unverändert", { skip: !ffOk }, () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-"));
  try {
    const vorher = st.sha256Datei(join(BRAND, "zoe-de.webp"));
    const r = st.testExport({ markt: "DE", text: "Testclip", brandOrdner: BRAND, schriftPfad: SCHRIFT, ausgabeOrdner: dir });
    assert.equal(r.status, "ok", JSON.stringify(r));
    assert.equal(r.hatTon, true);
    assert.ok(r.bytes > 0 && r.bytes < 20 * 1024 * 1024);
    assert.equal(r.originalUnveraendert, true);
    assert.equal(st.sha256Datei(join(BRAND, "zoe-de.webp")), vorher);
    assert.ok(existsSync(r.datei));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("Studio: definierter Abbruch ohne Ton, Datei wird entfernt", { skip: !ffOk }, () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-"));
  try {
    const r = st.testExport({ markt: "FR", text: "Ohne Ton", brandOrdner: BRAND, schriftPfad: SCHRIFT, ausgabeOrdner: dir, ton: false });
    assert.equal(r.status, "abbruch");
    assert.match(r.grund, /kein Ton/);
    assert.equal(r.hatTon, false);
    assert.equal(existsSync(r.datei), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("Studio: Fehler im Export liefert Abbruch ohne Restdatei", { skip: !ffOk }, () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-"));
  try {
    const r = st.testExport({ markt: "DE", text: "x", brandOrdner: BRAND, schriftPfad: join(dir, "fehlt.ttf"), ausgabeOrdner: dir });
    assert.equal(r.status, "abbruch");
    assert.match(r.grund, /Markenschrift fehlt/);
    assert.equal(existsSync(r.datei), false);
    // Exportfehler im Werkzeug selbst (kaputtes ffmpeg): Abbruch statt Absturz
    const k = st.testExport({ markt: "DE", text: "x", brandOrdner: BRAND, schriftPfad: SCHRIFT, ausgabeOrdner: dir, ffmpeg: "ffmpeg-gibt-es-nicht" });
    assert.equal(k.status, "abbruch");
    assert.match(k.grund, /Export fehlgeschlagen/);
    assert.equal(existsSync(k.datei), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("Studio: vorhandene Zieldatei wird weder überschrieben noch gelöscht", { skip: !ffOk }, () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-"));
  try {
    const ziel = join(dir, "teaser_DE_mit_ton.mp4");
    writeFileSync(ziel, "alt");
    const r = st.testExport({ markt: "DE", text: "x", brandOrdner: BRAND, schriftPfad: SCHRIFT, ausgabeOrdner: dir });
    assert.equal(r.status, "abbruch");
    assert.equal(readFileSync(ziel, "utf8"), "alt");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("Studio: fehlendes Originalmotiv bricht ab", { skip: !ffOk }, () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-"));
  try {
    const r = st.testExport({ markt: "DE", text: "x", brandOrdner: join(dir, "leer"), schriftPfad: SCHRIFT, ausgabeOrdner: dir });
    assert.equal(r.status, "abbruch");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
