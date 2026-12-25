// ZOE-Dashboard, nicht die einzelne Eventkarte des klassischen Heute.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const { loadHeute } = load(path.join(root, "lib/zoe-ui/heute-load.ts"));
const now = Date.parse("2026-12-22T11:00:00Z");
const event = (hour, title, status = "open") => ({
  title, status, start_at: new Date(now + hour * 3600000).toISOString(),
});
async function task(rows, missingCount = false) {
  const sb = { from(table) {
    if (table !== "events") throw Error("Andere Quellen inaktiv");
    let data = rows.slice(), exact = false;
    return {
      select(_, opts) { exact = opts?.count === "exact"; return this; },
      eq(k, v) { data = data.filter(x => x[k] === v); return this; },
      gte(k, v) { data = data.filter(x => x[k] >= v); return this; },
      gt(k, v) { data = data.filter(x => x[k] > v); return this; },
      lte(k, v) { data = data.filter(x => x[k] <= v); return this; },
      order(k) { data.sort((a, b) => a[k].localeCompare(b[k])); return this; },
      limit(n) { return { data: data.slice(0, n), count: exact && !missingCount ? data.length : null, error: null }; },
    };
  } };
  const result = await loadHeute(sb, "FR", now, "synthetic", { scoutLive: null, supporter: null });
  return result.focus.find(t => t.key === "events");
}
test("Fokus zählt alle offenen Events in den nächsten 48 Stunden und zeigt das früheste", async () => {
  const rows = Array.from({ length: 14 }, (_, i) => event(14 - i, "Termin " + (14 - i)));
  rows.push(event(0, "Jetzt"), event(0.5, "Entwurf", "draft"), event(48, "Grenze"), event(49, "Später"));
  const result = await task(rows);
  assert.equal(result.value, 15);
  assert.match(result.title, /alle Märkte/i);
  assert.match(result.due, /Berliner Zeit/);
  assert.equal(result.dueAt, now + 3600000);
  assert.match(result.due, /Termin 1$/);
  assert.equal(result.unit, "Events");
});
test("Fokus zeigt den nächsten Termin auch ohne verlässliche Gesamtzahl", async () => {
  const result = await task([event(2, "Früher"), event(4, "Später")], true);
  assert.equal(result.value, null);
  assert.match(result.due, /Früher/);
});
test("Fokus schließt den Startzeitpunkt selbst aus und die 48-Stunden-Grenze ein", async () => {
  assert.equal(await task([event(0, "Jetzt"), event(49, "Später")]), undefined);
  assert.equal((await task([event(48, "Grenze")])).unit, "Event");
});
