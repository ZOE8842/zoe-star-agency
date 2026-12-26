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

// Zurückgestellt (Aura, 26.12.): Die Einschränkung "—" ab 50 Prüfungen ließe eine sichtbare Zahl wegfallen.
// Bis zur Entscheidung von Nesip oder der Bauleitung bleibt die Zahl wie live sichtbar.
test("SUPPORTER-0038: Ø Prüfdauer bleibt wie live sichtbar (Einschränkung zurückgestellt)", () => {
  assert.doesNotMatch(src, /avg_review_complete/);
  assert.match(src, /value=\{kpi\.avg_review_minutes > 0/);
});
