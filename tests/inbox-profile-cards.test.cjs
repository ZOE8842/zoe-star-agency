// Tests 12 Inbox (lib/inbox/profile-cards.ts). Nur FIKTIVE Daten, kein Netz, keine Konten.
// Aufruf: node --test tests/inbox-profile-cards.test.cjs

const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const code = stripTypeScriptTypes(readFileSync("lib/inbox/profile-cards.ts", "utf8")).replace(/^export /gm, "");
const I = new Function(code + "\nreturn { buildCases, normalizeHandle, isSecUid };")();

// Fiktive Konto-IDs (keine echten Profile)
const ID_A = "MS4wLjABAAAA_FiktivProfilA_0000000001";
const ID_B = "MS4wLjABAAAA_FiktivProfilB_0000000002";
const card = (account, cardId, extra = {}) => ({ account, cardId, sharedAt: "2026-12-20T01:00:00Z", secUid: ID_A, handle: "fiktiv_a", ...extra });

test("Kernnachweis: zwei Karten aus beiden Teilkonten, identische Konto-ID -> genau ein Vorgang fuer Scout und Nyra", () => {
  const r = I.buildCases([
    card("zoe_highlights", "zh:100", { sharedAt: "2026-12-20T01:00:00Z" }),
    card("dardan", "dd:500", { sharedAt: "2026-12-20T01:05:00Z", handle: "@Fiktiv_A" }),
  ], new Set());
  assert.equal(r.cases.length, 1);
  const c = r.cases[0];
  assert.equal(c.caseId, "c:" + ID_A);
  assert.deepEqual(c.accounts, ["dardan", "zoe_highlights"]);
  assert.equal(c.sources.length, 2);
  assert.deepEqual(c.consumers, ["scout", "nyra"]);
  assert.deepEqual(c.handlesSeen, ["fiktiv_a"]); // Schreibweise egal
  assert.deepEqual([c.firstAt, c.lastAt], ["2026-12-20T01:00:00.000Z", "2026-12-20T01:05:00.000Z"]);
  assert.equal(r.clarify.length, 0);
});

test("Handle ist nie Identitaet: neuer Handle bei gleicher ID bleibt ein Vorgang; gleicher Handle bei anderer ID zwei Vorgaenge", () => {
  const r = I.buildCases([
    card("zoe_highlights", "zh:1", { handle: "alt_name" }),
    card("dardan", "dd:1", { handle: "neu_name", sharedAt: "2026-12-20T02:00:00Z" }),
    card("dardan", "dd:2", { secUid: ID_B, handle: "neu_name", sharedAt: "2026-12-20T02:01:00Z" }),
  ], new Set());
  assert.equal(r.cases.length, 2);
  const a = r.cases.find((c) => c.secUid === ID_A);
  assert.equal(a.handle, "neu_name");
  assert.deepEqual(a.handlesSeen, ["alt_name", "neu_name"]);
});

test("Doppelte Zustellung derselben Karte zaehlt einmal; Widerspruch -> Klaerung", () => {
  const r = I.buildCases([
    card("dardan", "dd:9"),
    card("dardan", "dd:9"), // gleiche Karte nochmal
    card("zoe_highlights", "zh:9"),
    card("zoe_highlights", "zh:9", { secUid: ID_B }), // gleiche Karte, andere ID
  ], new Set());
  assert.equal(r.skipped.duplicate, 2);
  assert.equal(r.cases.length, 1);
  assert.equal(r.cases[0].sources.length, 1);
  assert.deepEqual(r.clarify.map((c) => c.reason), ["widerspruch"]);
});

test("Ohne gueltige ID: in Klaerung, nie per Handle einer Akte zugeordnet", () => {
  const r = I.buildCases([
    card("zoe_highlights", "zh:20", { secUid: null, handle: "fiktiv_a" }),
    card("dardan", "dd:20", { secUid: null, handle: "@fiktiv_a" }),
    card("dardan", "dd:21", { secUid: "kleinbuchstaben_ohne_gross_123", handle: "x_y" }),
    card("dardan", "dd:22", { secUid: ID_A, handle: "fiktiv_a" }), // gleicher Handle MIT ID
  ], new Set());
  assert.equal(r.cases.length, 1); // nur die Karte mit ID
  assert.equal(r.cases[0].sources.length, 1);
  const ohne = r.clarify.find((c) => c.reason === "ohne_id");
  assert.equal(ohne.key, "k:fiktiv_a");
  assert.equal(ohne.sources.length, 2); // Hinweis gebuendelt, keine Identitaetsbehauptung
  assert.ok(r.clarify.some((c) => c.reason === "id_ungueltig"));
});

test("Masterliste nur ueber die Konto-ID; fremde Konten und kaputte Karten verworfen", () => {
  const r = I.buildCases([
    card("zoe_highlights", "zh:30"),
    card("dardan", "dd:31", { secUid: ID_B, handle: "fiktiv_a" }),
    card("privat_konto", "p:1"),
    card("dardan", "", {}),
    card("dardan", "dd:32", { sharedAt: "kein datum" }),
  ], new Set([ID_A]));
  assert.deepEqual(r.cases.map((c) => [c.secUid, c.inMaster]).sort(), [[ID_A, true], [ID_B, false]]);
  assert.deepEqual(r.skipped, { invalid: 2, duplicate: 0, foreignAccount: 1 });
});

test("Keine Rohinhalte: Vorgang enthaelt nur Kartenfelder", () => {
  const r = I.buildCases([card("dardan", "dd:40", { text: "privater Chattext", sender: "Klarname" })], new Set());
  const json = JSON.stringify(r);
  assert.doesNotMatch(json, /privater Chattext|Klarname/);
});

// ── Codex-Befunde (P1/P2/P3) ───────────────────────────────────────────────
test("P1: Widerspruch zaehlt auch, wenn eine Variante eine kaputte Zeit hat", () => {
  for (const order of [0, 1]) {
    const v = [card("dardan", "dd:60"), card("dardan", "dd:60", { secUid: ID_B, sharedAt: "kaputt" })];
    const r = I.buildCases(order ? v.reverse() : v, new Set());
    assert.equal(r.cases.length, 0);
    assert.deepEqual(r.clarify.map((c) => c.reason), ["widerspruch"]);
  }
});

test("P2: Ergebnis unabhaengig von der Reihenfolge; verschiedene Handles derselben Karte -> Klaerung", () => {
  const v = [card("dardan", "dd:70", { sharedAt: "2026-12-20T03:00:00Z" }), card("dardan", "dd:70", { sharedAt: "2026-12-20T01:00:00Z" })];
  const a = I.buildCases(v, new Set()), b = I.buildCases([...v].reverse(), new Set());
  assert.deepEqual(a, b);
  assert.equal(a.cases[0].firstAt, "2026-12-20T01:00:00.000Z"); // frueheste gueltige Zeit
  const h = I.buildCases([card("dardan", "dd:71", { handle: "eins" }), card("dardan", "dd:71", { handle: "zwei" })], new Set());
  assert.equal(h.cases.length, 0);
  assert.equal(h.clarify[0].reason, "widerspruch");
});

test("P3: unmoegliche Kalenderdaten und erweiterte Jahre verworfen, Sortierung numerisch", () => {
  const r = I.buildCases([
    card("dardan", "dd:80", { sharedAt: "2026-02-30T01:00:00Z" }),
    card("dardan", "dd:81", { sharedAt: "+010000-01-01T00:00:00Z" }),
    card("dardan", "dd:82", { sharedAt: "2026-12-20T01:00:00" }), // ohne Zeitzone
    card("dardan", "dd:83", { sharedAt: "2026-12-20T02:00:00+01:00" }),
  ], new Set());
  assert.equal(r.skipped.invalid, 3);
  assert.equal(r.cases[0].firstAt, "2026-12-20T01:00:00.000Z");
});
