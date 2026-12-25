// Zwei gleichzeitige Speicherungen derselben Event-Auswahl, isoliert im Speicher.
// Ziel: Nie mehr Empfänger freigeben, als der zuletzt gespeicherte Inhalt vorsieht.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../app/portal/admin/events/save-event.ts"), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [a, b, c] = [1, 2, 3].map(id);

// Hilfe: steuerbare Wartepunkte, um die Reihenfolge der Schritte festzulegen.
function gate() { let open; const p = new Promise(r => { open = r; }); return { p, open }; }

function world(hooks, start = [a]) {
  const members = new Set(start);
  let row = { id: "e", status: "open", visibility_mode: "selected", requires_registration: true, title: "alt" };
  async function selectedProfiles() {
    const snapshot = [...members].sort().map(profile_id => ({ profile_id }));
    await hooks.onRead?.();
    return snapshot;
  }
  const db = { from(table) {
    let op = "read", payload, ids, notIn;
    const q = {
      select() { return q; }, eq() { return q; }, is() { return q; },
      in(k, v) { ids = v; return q; },
      // not("profile_id","in","(x,y)"): alle außer diesen Profilen.
      not(k, o, v) { const keep = new Set(v.slice(1, -1).split(",").filter(Boolean)); notIn = keep; return q; },
      update(v) { op = "update"; payload = v; return q; },
      insert(v) { op = "insert"; payload = v; return q; },
      delete() { op = "delete"; return q; },
      single() { return q; }, maybeSingle() { return q; },
      then(ok, bad) {
        return (async () => {
          if (table === "profiles") { await hooks.beforeProfiles?.(ids); return { count: ids.length, error: null }; }
          if (table === "events") {
            if (op === "update") {
              await hooks.beforeUpdate?.(payload.title);
              row = { ...row, ...payload };
              await hooks.afterUpdate?.(payload.title);
            }
            if (op === "read" && hooks.readError?.(row)) return { data: null, error: { message: "Lesefehler" } };
            return { data: { ...row }, error: null };
          }
          if (op === "insert") {
            await hooks.beforeInsert?.(payload.map(r => r.profile_id));
            // Eindeutiger Schlüssel je Event und Profil: ganzer Insert scheitert.
            if (payload.some(r => members.has(r.profile_id))) {
              return { count: null, error: { code: "23505", message: "duplicate key" } };
            }
            payload.forEach(r => members.add(r.profile_id));
            return { count: payload.length, error: null };
          }
          if (op === "delete" && !ids) {
            // Ohne in(): alle Freigaben außer notIn entziehen.
            let count = 0;
            [...members].forEach(x => { if (!notIn?.has(x)) { members.delete(x); count++; } });
            return { count, error: null };
          }
          if (op === "delete") {
            let count = 0;
            ids.forEach(x => { if (members.delete(x)) count++; });
            return { count, error: null };
          }
          return { data: null, error: null };
        })().then(ok, bad);
      },
    };
    return q;
  } };
  const out = {};
  new Function("exports", "require", js)(out, () => ({ selectedProfiles }));
  return { out, db, members, row: () => row };
}

const previous = { status: "open", visibility_mode: "selected", allowed_profile_ids: [a] };
const payload = title => ({ status: "open", visibility_mode: "selected", requires_registration: true, title });

test("Später gespeicherter Inhalt für A+C gibt B nicht frei (Befund Codex)", async () => {
  const firstDone = gate();
  const w = world({ beforeUpdate: async t => { if (t === "fuer A+C") await firstDone.p; } });
  const p1 = w.out.saveEventEdit(w.db, "e", previous, [a, b], payload("fuer A+B")).then(r => { firstDone.open(); return r; });
  const p2 = w.out.saveEventEdit(w.db, "e", previous, [a, c], payload("fuer A+C"));
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(w.row().title, "fuer A+C");
  assert.ok(!w.members.has(b), "B darf den Inhalt für A+C nicht sehen");
  assert.equal(r1, null);
  assert.notEqual(r2, null, "Zweite Speicherung meldet Neu laden");
});

test("Inhalt zuletzt von A+B, aber C zuletzt eingefügt: C wird zurückgenommen", async () => {
  const s2Updated = gate(), s1Done = gate();
  const w = world({
    beforeUpdate: async t => { if (t === "fuer A+B") await s2Updated.p; },
    afterUpdate: async t => { if (t === "fuer A+C") s2Updated.open(); },
    beforeInsert: async ids => { if (ids.includes(c)) await s1Done.p; },
  });
  const p2 = w.out.saveEventEdit(w.db, "e", previous, [a, c], payload("fuer A+C"));
  const p1 = w.out.saveEventEdit(w.db, "e", previous, [a, b], payload("fuer A+B")).then(r => { s1Done.open(); return r; });
  const [r2, r1] = await Promise.all([p2, p1]);
  assert.equal(w.row().title, "fuer A+B");
  assert.ok(!w.members.has(c), "C darf den Inhalt für A+B nicht sehen");
  assert.equal(r1, null);
  assert.notEqual(r2, null);
});

test("Einzelne Speicherung ohne Wettlauf bleibt erfolgreich", async () => {
  const w = world({});
  const r = await w.out.saveEventEdit(w.db, "e", previous, [a, b], {
    ...payload("einzeln"), start_at: "2027-01-02T18:00", target_categories: ["b", "a"],
  });
  assert.equal(r, null);
  assert.deepEqual([...w.members].sort(), [a, b]);
});

test("Gescheiterter Insert (23505) entzieht fremde Zusatzfreigaben für den eigenen Inhalt", async () => {
  // Ausgang: Auswahl leer. A und B lesen beide leer, A speichert 1,2 vollständig,
  // B schreibt Titel B und will 2,3 hinzufügen; der Insert scheitert an 2.
  const [p1, p2, p3] = [a, b, c];
  const bothRead = gate(), aDone = gate();
  let reads = 0;
  const w = world({
    onRead: async () => { if (++reads <= 2) { if (reads === 2) bothRead.open(); await bothRead.p; } },
    beforeUpdate: async t => { if (t === "Titel B") await aDone.p; },
  }, []);
  const empty = { status: "open", visibility_mode: "selected", allowed_profile_ids: [] };
  const rA = w.out.saveEventEdit(w.db, "e", empty, [p1, p2], payload("Titel A")).then(r => { aDone.open(); return r; });
  const rB = w.out.saveEventEdit(w.db, "e", empty, [p2, p3], payload("Titel B"));
  const [resA, resB] = await Promise.all([rA, rB]);
  assert.equal(resA, null);
  assert.notEqual(resB, null, "B meldet Neu laden");
  assert.equal(w.row().title, "Titel B");
  assert.ok(!w.members.has(p1), "1 darf Titel B nicht lesen");
  assert.ok([...w.members].every(x => x === p2 || x === p3));
});

// Gemeinsamer Ablauf aus Codex-Nachprüfung: beide lesen {A}, S1 speichert A+B
// vollständig, erst danach schreibt S2 Inhalt für A+C.
async function s1ThenS2(extra = {}) {
  const s1Done = gate();
  const seen = [];
  const w = world({
    beforeProfiles: async ids => { if (ids.includes(c)) await s1Done.p; },
    afterUpdate: async t => { if (t === "fuer A+C") seen.push([...w.members]); },
    ...extra,
  });
  const p1 = w.out.saveEventEdit(w.db, "e", previous, [a, b], payload("fuer A+B")).then(r => { s1Done.open(); return r; });
  const p2 = w.out.saveEventEdit(w.db, "e", previous, [a, c], payload("fuer A+C"));
  const [r1, r2] = await Promise.all([p1, p2]);
  return { w, r1, r2, seen };
}

test("Kein Sichtbarkeitsfenster: B ist beim Schreiben des Inhalts A+C schon entzogen", async () => {
  const { w, r1, r2, seen } = await s1ThenS2();
  assert.equal(r1, null);
  assert.equal(w.row().title, "fuer A+C");
  assert.equal(seen.length, 1);
  assert.ok(!seen[0].includes(b), "B war im Moment des Inhalts-Updates noch freigegeben");
  assert.ok(!w.members.has(b));
  assert.equal(r2, null);
});

test("Lesefehler beim Rücklesen des Inhalts lässt keine fremde Freigabe stehen", async () => {
  let failed = false;
  const s2Inserted = { done: false };
  const { w, r2 } = await s1ThenS2({
    beforeInsert: async ids => { if (ids.includes(c)) s2Inserted.done = true; },
    readError: r => { if (s2Inserted.done && !failed && r.title === "fuer A+C") { failed = true; return true; } return false; },
  });
  assert.ok(failed, "Lesefehler wurde ausgelöst");
  assert.notEqual(r2, null);
  assert.equal(w.row().title, "fuer A+C");
  assert.ok(!w.members.has(b), "B darf Inhalt A+C nicht sehen");
});

test("Gleicher Inhalt, andere Auswahl: überholte Freigabe B bleibt nicht bestehen", async () => {
  const s1Updated = gate(), s2Done = gate();
  let updates = 0;
  const w = world({
    beforeProfiles: async ids => { if (ids.includes(c)) await s1Updated.p; },
    afterUpdate: async () => { if (++updates === 1) { s1Updated.open(); await s2Done.p; } },
  });
  const p1 = w.out.saveEventEdit(w.db, "e", previous, [a, b], payload("X"));
  const p2 = w.out.saveEventEdit(w.db, "e", previous, [a, c], payload("X")).then(r => { s2Done.open(); return r; });
  const [r1] = await Promise.all([p1, p2]);
  assert.notEqual(r1, null, "S1 meldet Neu laden");
  assert.ok(!w.members.has(b), "B aus der überholten Speicherung bleibt nicht freigegeben");
  assert.ok(w.members.has(a));
});
