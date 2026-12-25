const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const { rosterState, loadWeekOverview } = load(path.join(root, "lib/push/admin.ts"));
const now = Date.parse("2026-12-25T10:00:00Z");
const h48 = 48 * 3600000;
for (const [label, stamp, complete, count, expected] of [
  ["Zeit fehlt", null, true, 1, "fehlt"],
  ["Zeit ungültig", "ungültig", true, 1, "fehlt"],
  ["eine Millisekunde in der Zukunft", new Date(now + 1).toISOString(), true, 1, "fehlt"],
  ["leere Zukunftsliste", new Date(now + 1).toISOString(), true, 0, "fehlt"],
  ["genau jetzt", "2026-12-25T11:00:00+01:00", true, 1, "vollstaendig"],
  ["leer", new Date(now).toISOString(), true, 0, "leer"],
  ["unvollständig", new Date(now).toISOString(), false, 1, "veraltet"],
  ["genau 48 Stunden", new Date(now - h48).toISOString(), true, 1, "vollstaendig"],
  ["über 48 Stunden", new Date(now - h48 - 1).toISOString(), true, 1, "veraltet"],
]) test("Planung · " + label, () => {
  assert.equal(rosterState(stamp, complete, count, now), expected);
});
test("Ungültige Zeit wird in der Wochenübersicht nicht als Datum ausgegeben", async () => {
  const sb = {rpc: async () => ({data: {ok: true, campaign_id: "test", campaign: {
    roster_synced_at: "infinity", roster_complete: true
  }, rows: []}})};
  const week = await loadWeekOverview(sb, "2026-12-23");
  assert.equal(week.state, "fehlt");
  assert.equal(week.rosterSyncedAt, null);
});
