// SUPPORTER-0038 (Bauleitung): vorgelegte Beschriftungen der Adminübersicht auf Deutsch,
// Ø Prüfdauer nur bei belegtem Mittelwert (alle Prüfungen der Woche gelesen).
const test = require("node:test");
const assert = require("node:assert/strict");
const src = require("node:fs").readFileSync("app/portal/admin/page.tsx", "utf8");

test("SUPPORTER-0038: deutsche Beschriftungen der Adminübersicht", () => {
  for (const s of ['label="Kontoanalyse"', 'label="Nachrichten-Warteschlange"', 'label="Postfach wartet"',
    'Hintergrunddienste · 48h', 'title={isAdmin ? "Benutzer" : "Team"}', 'title="Einladungen"', 'title="TikTok-Nachrichten"',
    'title="Kontoanalyse"', 'title="LIVE-Leistung"', 'title="Datenquellen"', 'title="Akademie-Challenges"', 'label="Ø Prüfdauer (Woche)"'])
    assert.ok(src.includes(s), s);
  for (const s of ['"Avg Review"', '"Users"', 'title="Invites"', '"Account Analyse"', '"LIVE Performance"', '"Analyse Health"', '"Academy Challenges"', '"Inbox wartet"', '"DM-Queue"'])
    assert.ok(!src.includes(s), s);
});

// Nesip 26.12. ("richtig berechnet"): Ø Prüfdauer aus allen Prüfungen der Woche, seitenweise, keine 50er-Teilmenge.
test("SUPPORTER-0038: Ø Prüfdauer über alle Prüfungen der Woche", () => {
  assert.doesNotMatch(src, /avg_review_complete/);
  assert.doesNotMatch(src, /reviewed_at", "is", null\)\s*\.limit\(50\)/);
  assert.match(src, /readReviewSpeeds\(\),/);
  // Keyset statt Offset (Codex out33), Ende erst bei leerer Seite
  assert.doesNotMatch(src, /\.range\(page \* 1000/);
  assert.match(src, /if \(last !== null\) q = q\.gt\("id", last\);/);
  assert.match(src, /if \(r\.data\.length === 0\) return \{ data: rows, error: null \};/);
  assert.match(src, /value=\{kpi\.avg_review_minutes > 0/);
});
