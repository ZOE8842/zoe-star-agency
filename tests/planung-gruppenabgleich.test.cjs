const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const load = require("jiti")(__filename, { alias: { "@": root } });
const { rosterRows } = load(path.join(root, "lib/push/roster.ts"));
const person = { market:"DE", id:"11111", handle:"beispiel", active:true, extra:true };
const group = { market:"DE", current:true, ids:["11111","22222"] };

test("Fehlendes DE-Gruppenprofil macht die Liste unvollständig, auch bei FR-Treffer", () => {
  for (const people of [[], [person], [person, {...person, market:"FR", id:"22222"}]]) {
    const { rows, problems } = rosterRows({ groups:[group,group], people });
    assert.equal(problems.length, 1);
    assert.equal(rows.length, people.length ? 1 : 0);
    assert.doesNotMatch(problems[0], /11111|22222/);
  }
});
test("Frühere Gruppen und FR lösen keine fehlenden Profile aus", () => {
  const groups = [{...group,current:false}, {...group,market:"FR"}];
  assert.deepEqual(rosterRows({groups,people:[]}), { rows:[], problems:[] });
});
test("Inaktive oder gesperrte Doppelzeile bleibt bei Einzelpersonen wirksam", () => {
  for (const flag of [{active:false},{blocked:true}]) {
    const other = { ...person, extra:false, ...flag };
    for (const people of [[person,other],[other,person]]) {
      const { rows } = rosterRows({ groups:[], people });
      assert.equal(rows.length, 1);
      assert.equal(rows[0].origin, "einzeln");
      assert.equal(rows[0].eligible, false);
      assert.ok(rows[0].blocked_reason);
    }
  }
});
test("Gesperrtes Gruppenprofil ist vorhanden, FR-Doppelzeile sperrt DE nicht", () => {
  const people = [person, {...person,id:"22222",handle:"zwei",blocked:true}, {...person,market:"FR",active:false}];
  const { rows, problems } = rosterRows({ groups:[group], people });
  assert.deepEqual(problems, []);
  assert.deepEqual(rows.map(x => x.eligible), [true,false]);
});
