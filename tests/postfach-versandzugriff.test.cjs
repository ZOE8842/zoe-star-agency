const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const ts = require("typescript");
function compile(file) {
  const source = require("node:fs").readFileSync(require.resolve("../app/portal/inbox/compose/" + file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  return new Function("exports", "require", "process", outputText);
}
const load = compile("actions.ts"), page = compile("page.tsx"), recipient = compile("default-recipient.ts");
const me = randomUUID(), creator = randomUUID(), manager = randomUUID();
const [admin, secondAdmin] = [randomUUID(), randomUUID()].sort();
const direct = { recipientId: manager };
const broadcast = { recipientGroup: "all_creators" };

function fixture(changes = {}, fault = "", inbox = []) {
  const profile = { id: me, role: "creator", status: "active", onboarding_completed: true, manager_id: manager, ...changes };
  const writes = [], notices = [], cache = [];
  const profiles = [
    { id: creator, role: "creator", email: "person@example.org" }, { id: manager, role: "manager", display_name: "Betreuung", email: "team@example.org" },
    { id: "00000000-0000-0000-0000-000000000001", role: "admin", joined_at: 2 },
    { id: secondAdmin, role: "admin", display_name: "Zweiter", joined_at: 1 },
    { id: admin, role: "admin", display_name: "Erster", joined_at: 1, email: "chef@example.org" },
    { id: randomUUID(), role: "admin", joined_at: 0, status: "inactive" },
  ].map(p => ({ status: fault === "inactive" && p.id === manager ? "inactive" : "active", ...p }));
  if (fault === "inactive") profiles.find(p => p.id === creator).status = "inactive";
  function query(rows) {
    const orderKeys = [];
    return {
      select() { return this; },
      eq(key, value) { rows = rows.filter(row => row[key] === value); return this; },
      is(key, value) { return this.eq(key, value); },
      in(key, values) { rows = rows.filter(row => values.includes(row[key])); return this; },
      order(key, { ascending }) {
        assert.equal(ascending, true);
        orderKeys.push(key);
        rows.sort((a, b) => {
          for (const k of orderKeys) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1;
          return 0;
        });
        return this;
      },
      limit(size) { rows = rows.slice(0, size); return this; },
      or(expr) {
        assert.equal(expr, "recipient_id.eq." + me + ",recipient_group.eq.all_creators");
        rows = rows.filter(row => row.recipient_id === me || row.recipient_group === "all_creators");
        return this;
      },
      async maybeSingle() {
        if (fault === "offline") throw Error("offline");
        return { data: rows[0], error: fault === "read" ? { message: "private" } : null };
      },
      then(resolve) { resolve({ data: rows }); },
    };
  }
  const requests = [], options = [];
  const session = { from(table) {
    if (table !== "profiles") { assert.equal(table, "messages"); return query(inbox); }
    const filters = {}, sort = [];
    let countMode, after = "";
    return {
      select(_, config) { countMode = config?.count; return this; },
      eq(key, value) { filters[key] = value; return this; },
      in(key, values) { filters[key] = values; return this; },
      async maybeSingle() {
        assert.deepEqual(filters, { email: filters.email, role: ["creator", "manager", "admin"], status: "active" });
        if (fault === "ambiguous") return { error: { message: "private" }, data: null };
        // Inzwischen nicht mehr vorhandenes Profil (aktive Teamkonten sind seit BETRIEB-0040 erlaubte Ziele)
        if (fault === "stale") return { data: { id: "00000000-0000-4000-8000-0000000000ff" } };
        return query(profiles).eq("email", filters.email).in("role", filters.role).eq("status", filters.status).maybeSingle();
      },
      order(key, { ascending }) { sort.push([key, ascending]); return this; },
      gt(field, value) { assert.equal(field, "id"); after = value; return this; },
      async limit(size) {
        requests.push({ after, size, filters, sort, countMode });
        if (fault === "offline") throw Error("offline");
        const total = fault === "empty" ? 0 : fault === "onePage" ? 500 : 1001;
        const rows = Array.from({ length: total }, (_, i) =>
          ({ id: "p" + String(i).padStart(4, "0"), display_name: "Alex", tiktok_username: "name" + i }));
        if (requests.length > 1) {
          // Ein Eintrag fällt vor der Grenze weg. Der Ersatz liegt entweder am
          // Ende oder ebenfalls im bereits gelesenen Bereich. Die Zahl bleibt gleich.
          if (fault === "shift" || fault === "swap") {
            rows.shift();
            rows.push({ id: fault === "shift" ? "p2000" : "p0000a", display_name: "Bea", tiktok_username: "new" });
          }
          if (fault === "rename") rows[0].display_name = "Zoe";
          if (fault === "handle") rows[0].tiktok_username = "updated";
        }
        if (fault === "alphabet") rows.at(-1).display_name = "Ada";
        const remaining = rows.filter(r => r.id > after).sort((a, b) => a.id < b.id ? -1 : 1);
        const data = remaining.slice(0, size);
        if (after && fault === "short") data.pop();
        if (after && fault === "duplicate") data[0].id = after;
        return { count: remaining.length, data, error: fault === "read" && after ? { message: "private" } : null };
      },
    };
  } };
  // Anmeldeadressen (Auth). Standard: wie im Profil und bestaetigt; "redirect": das Profil traegt eine fremde Adresse
  const logins = new Map(profiles.map(p => [p.id, { id: p.id, email: p.email, email_confirmed_at: "2026-01-01" }]));
  if (fault === "redirect") {
    profiles.find(p => p.id === manager).email = "eigen@example.org";
    profiles.find(p => p.id === creator).email = "team@example.org"; // Creator traegt die Teamadresse ein
  }
  if (fault === "unconfirmed") logins.get(manager).email_confirmed_at = null;
  if (fault === "authfail") logins.clear();
  const privileged = {
    auth: { admin: { async getUserById(id) {
      const u = logins.get(id);
      return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: "private" } };
    } } },
    from(table) {
      if (table === "profiles") return query(profiles);
      assert.equal(table, "messages");
      return {
        insert(row) { writes.push(row); return this; },
        select() { return this; },
        async single() { return { data: { id: "saved" } }; },
      };
    },
  };
  const forms = [], helper = {}, view = {};
  const modules = {
    "server-only": {},
    "@/lib/inbox/rows": require("jiti")(__filename)("../lib/inbox/rows.ts"),
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { __esModule: true, default: "a" },
    "@/components/PortalNav": { PortalNav: () => null },
    "./ComposeForm": { ComposeForm: props => { forms.push(props.recipientId); options.push(props); return null; } },
    "./default-recipient": helper,
    "@/lib/supabase/auth-helpers": { getAuthedProfile: async () => {
      if (fault === "pause") throw Error("redirect");
      return { user: { id: me }, profile, supabase: session };
    } },
    "@supabase/supabase-js": { createClient: () => privileged },
    "@/lib/inbox/attachment-path": {},
    "@/lib/notifications/center": { createNotification: async n => notices.push(n) },
    "next/cache": { revalidatePath: path => cache.push(path) },
  };
  const api = {};
  for (const [fn, out] of [[recipient, helper], [page, view], [load, api]]) {
    fn(out, name => { assert.ok(name in modules, name); return modules[name]; }, { env: {} });
  }
  async function render() {
    return require("react-dom/server").renderToStaticMarkup(await view.default());
  }
  return { requests, options, writes, notices, cache, forms, render, notice: api.sendAdminNotice,
    send: options => api.sendMessage({ subject: "", body: "Test", ...options }) };
}
const notice = { target: "single", email: "person@example.org", subject: "Betreff", body: "Test",
  requiresAck: true, category: "event", confirmed: false };
const circular = { ...notice, target: "all_creators", email: "", confirmed: true };
test("Adminformular respektiert Portalpause, Sitzung und aktive Adminrolle", async () => {
  const paused = fixture({ role: "admin" }, "pause");
  await assert.rejects(paused.notice(circular), /redirect/);
  assert.equal(paused.writes.length, 0);
  for (const profile of [{}, { role: "manager" }, { role: "admin", status: "inactive" }, { role: "admin", id: creator }]) {
    const f = fixture(profile);
    for (const input of [notice, circular]) assert.ok((await f.notice(input)).error);
    assert.deepEqual([f.writes, f.notices, f.cache], [[], [], []]);
  }
});
test("Adminformular lehnt widersprüchliche Ziele und ungültige Felder ab", async () => {
  const f = fixture({ role: "admin" });
  for (const input of [null, { ...circular, confirmed: false }, { ...circular, email: notice.email },
    ...[{ target: "other" }, { email: "" }, { email: "unknown@example.org" },
      { subject: " " }, { subject: "x".repeat(201) }, { body: " " }, { body: "y".repeat(5001) },
      { category: "admin" }, { requiresAck: 1 }, { confirmed: true }].map(p => ({ ...notice, ...p }))]) {
    assert.ok((await f.notice(input)).error);
  }
  assert.deepEqual([f.writes, f.notices, f.cache], [[], [], []]);
});
test("Fehlender, unklarer oder inzwischen geänderter Empfänger bleibt ohne Versand", async () => {
  for (const fault of ["ambiguous", "offline", "inactive", "stale", "read"]) {
    const f = fixture({ role: "admin" }, fault);
    const result = await f.notice(notice);
    assert.ok(result.error && !result.error.includes("private"));
    assert.deepEqual([f.writes, f.notices, f.cache], [[], [], []]);
  }
});
test("Absender und Ziel stammen vom Server, Lesebestätigung und Kategorie bleiben erhalten, kein zusätzlicher Push", async () => {
  for (const input of [notice, circular]) {
    const f = fixture({ role: "admin" });
    const result = await f.notice({ ...input, sender_id: manager, recipientId: manager, recipientGroup: "all_creators" });
    assert.ok(result.success);
    assert.equal(f.writes.length, 1);
    const row = f.writes[0];
    assert.equal(row.sender_id, me);
    assert.equal(row.category, "event");
    assert.equal(row.requires_ack, true);
    assert.equal(row.recipient_id, input === notice ? creator : undefined);
    assert.equal(row.recipient_group, input === notice ? undefined : "all_creators");
    assert.ok(f.cache.includes("/portal/admin/messages"));
    assert.deepEqual(f.notices, []);
  }
});
async function denied(f, options = direct) {
  const result = await f.send(options);
  assert.ok(result.error);
  assert.equal(result.success, undefined);
  assert.deepEqual([f.writes, f.notices, f.cache], [[], [], []]);
}
test("Portalpause beendet den Versand vor jeder Nebenwirkung", async () => {
  const f = fixture({}, "pause");
  await assert.rejects(f.send(direct), /redirect/);
  assert.deepEqual([f.writes, f.notices, f.cache], [[], [], []]);
});
test("Nur eigenes, aktives Profil mit erlaubter Rolle und abgeschlossenem Creator-Onboarding", async () => {
  for (const change of [{ id: creator }, { status: "pending" }, { status: "inactive" }, { status: null },
    { role: "other" }, { onboarding_completed: false }, { onboarding_completed: null }]) {
    await denied(fixture(change));
  }
  await denied(fixture({ role: "manager", status: "inactive" }), broadcast);
});
test("Keine uneindeutige Auswahl, Selbstnachricht oder Rundnachricht von Creatorn", async () => {
  await denied(fixture(), broadcast);
  for (const options of [{}, { recipientId: me }, { recipientId: ["id"] }, { recipientId: " " },
    { recipientGroup: "unknown" }, { ...direct, ...broadcast }]) await denied(fixture({ role: "admin" }), options);
});
test("Aktiver Creator erreicht seine zugewiesene Betreuung genau einmal", async () => {
  const f = fixture();
  assert.equal((await f.send(direct)).success, true);
  assert.deepEqual(f.writes.map(row => [row.sender_id, row.recipient_id]), [[me, manager]]);
  assert.deepEqual(f.notices.map(n => n.user_id), [manager]);
});

test("Admin und Manager erreichen aktive Creator, Rundnachrichten bleiben möglich", async () => {
  for (const role of ["manager", "admin"]) {
    const staff = { role, onboarding_completed: false };
    const f = fixture(staff);
    assert.ok((await f.send({ recipientId: creator })).success);
    assert.equal(f.writes[0].recipient_id, creator);
    const all = fixture(staff);
    assert.ok((await all.send(broadcast)).success);
    assert.equal(all.writes[0].recipient_group, "all_creators");
    await denied(fixture(staff, "inactive"), { recipientId: creator });
    await denied(fixture(staff), direct);
  }
});
test("Keine freie Empfängerwahl, kein Schreiben nach unsicherer Abfrage", async () => {
  for (const fault of ["read", "inactive", "offline"]) await denied(fixture({}, fault));
  for (const recipientId of [creator, admin, randomUUID()]) await denied(fixture(), { recipientId });
  const unassigned = { manager_id: null };
  assert.ok((await fixture(unassigned).send({ recipientId: admin })).success);
  await denied(fixture(unassigned), { recipientId: secondAdmin });
  await denied(fixture(unassigned), direct);
});
test("Nur tatsächlich empfangene Direkt- oder Rundnachrichten erlauben weitere Team-Antworten", async () => {
  const message = { sender_id: admin, conversation_id: null, id: "received" };
  const target = { recipientId: admin };
  for (const entry of [{ recipient_id: me }, { recipient_group: "all_creators" }]) {
    const f = fixture({}, "", [{ ...message, ...entry }]);
    assert.ok((await f.send(target)).success);
    assert.deepEqual(f.notices.map(n => n.user_id), [admin]);
  }
  for (const entry of [{ recipient_id: creator }, { recipient_id: me, conversation_id: "group" },
    { recipient_id: me, sender_id: manager }]) {
    await denied(fixture({}, "", [{ ...message, ...entry }]), target);
  }
});

test("Das Formular zeigt nur die zugewiesene aktive Betreuung oder ohne Zuordnung den stabil ersten aktiven Admin", async () => {
  for (const [id, label, expected] of [[manager, "Betreuung", manager], [secondAdmin, "Zweiter", secondAdmin], [null, "Erster", admin]]) {
    const f = fixture({ manager_id: id });
    assert.match(await f.render(), new RegExp(label));
    assert.deepEqual(f.forms, [expected]);
    assert.ok((await f.send({ recipientId: expected })).success);
  }
});
test("Ungeeignete Zuordnung oder Lesefehler führen weder zu einem Ersatzempfänger noch zum Formular", async () => {
  for (const [id, fault] of [[creator], [randomUUID()], [manager, "inactive"], [manager, "read"], [manager, "offline"], [null, "read"]]) {
    const f = fixture({ manager_id: id }, fault);
    const html = await f.render();
    assert.match(html, /role="alert"/);
    assert.match(html, /Zuordnung prüfen|erneut/);
    assert.doesNotMatch(html, /private|Erster|Zweiter|ZOE Star Agency/);
    assert.deepEqual(f.forms, []);
    assert.deepEqual(f.writes, []);
  }
});

test("Einzelnachricht lädt aktive Creator per ID-Cursor und gleicht alle Seiten erneut ab", async () => {
  for (const role of ["admin", "manager"]) {
    const f = fixture({ role });
    await f.render();
    const cursors = ["", "p0499", "p0999"];
    assert.deepEqual(f.requests, [...cursors, ...cursors].map(after => ({
      after, size: 500, countMode: "exact", filters: { role: "creator", status: "active" },
      sort: [["id", true]],
    })));
    assert.equal(f.options[0].recipientOptions.length, 1001);
    assert.deepEqual(f.options[0].recipientOptions.at(-1), { id: "p1000", label: "Alex", hint: "@name1000" });
  }
});
test("Keine Teilliste bei Abruffehler, echte leere Liste bleibt unterscheidbar", async () => {
  for (const fault of ["empty", "read", "offline", "short", "duplicate"]) {
    const f = fixture({ role: "manager" }, fault);
    const html = await f.render();
    assert.match(html, fault === "empty" ? /keine aktiven Creator/ : /nicht vollständig geladen/);
    assert.doesNotMatch(html, /private|offline/);
    assert.deepEqual(f.options[0].recipientOptions, fault === "empty" ? [] : undefined);
    assert.equal(f.options[0].allowBroadcast, true);
    assert.equal(f.options[0].recipientId, "");
  }
});

test("Gleiche Anzahl bei Verschiebung oder Austausch hinter dem Cursor reicht nicht für eine Freigabe", async () => {
  for (const fault of ["shift", "swap", "rename", "handle"]) {
    const f = fixture({ role: "admin" }, fault);
    const html = await f.render();
    assert.match(html, /nicht vollständig geladen/, fault);
    assert.equal(f.options[0].recipientOptions, undefined, fault);
    assert.equal(f.options[0].recipientId, "");
    assert.equal(f.requests.length, fault === "shift" ? 2 : 6);
    assert.deepEqual(f.writes, []);
  }
});
test("Eine Seite genügt bei genau 500 Einträgen, alphabetische Auswahl erfolgt nach dem Abgleich", async () => {
  const small = fixture({ role: "manager" }, "onePage");
  await small.render();
  assert.equal(small.requests.length, 1);
  assert.equal(small.options[0].recipientOptions.length, 500);
  const f = fixture({ role: "admin" }, "alphabet");
  await f.render();
  assert.equal(f.options[0].recipientOptions[0].id, "p1000");
});
test("BETRIEB-0040: Adminformular erreicht aktive Admins und Manager wie live, nur aktive Konten", async () => {
  const f = fixture({ role: "admin" });
  assert.ok((await f.notice({ ...notice, email: "team@example.org" })).success);
  assert.deepEqual(f.writes.map(r => [r.sender_id, r.recipient_id]), [[me, manager]]);
  // inaktive Teamkonten und Manager als Absender bleiben ausgeschlossen
  await assert.ok((await fixture({ role: "admin" }, "inactive").notice({ ...notice, email: "team@example.org" })).error);
  assert.ok((await fixture({ role: "manager" }).notice({ ...notice, email: "team@example.org" })).error);
  // aktiver Admin als Ziel ebenso erreichbar
  const zweiter = fixture({ role: "admin" });
  assert.ok((await zweiter.notice({ ...notice, email: "chef@example.org" })).success);
  assert.deepEqual(zweiter.writes.map(r => r.recipient_id), [admin]);
});
test("Folgenachricht nach Betreuungswechsel: eigener bestehender Verlauf genügt, fremder nicht", async () => {
  const neu = { manager_id: randomUUID() };
  const eigen = { id: "sent", sender_id: me, recipient_id: manager, conversation_id: null };
  assert.ok((await fixture(neu, "", [eigen]).send(direct)).success);
  await denied(fixture(neu, "", []), direct);
  await denied(fixture(neu, "", [{ ...eigen, conversation_id: "group" }]), direct);
  await denied(fixture(neu, "", [{ ...eigen, recipient_id: admin }]), direct);
  // fremder Absender im Verlauf zählt nicht
  await denied(fixture(neu, "", [{ ...eigen, sender_id: creator }]), direct);
  // inzwischen inaktives Ziel trotz eigenem Verlauf
  await denied(fixture(neu, "inactive", [eigen]), direct);
});

test("Admin-Einzelnachricht: geaenderte Profiladresse leitet nicht um, nur bestaetigte Anmeldeadresse zaehlt", async () => {
  const ok = fixture({ role: "admin" });
  assert.ok((await ok.notice({ ...notice, email: "team@example.org" })).success);
  assert.equal(ok.writes[0].recipient_id, manager);
  for (const fault of ["redirect", "unconfirmed", "authfail"]) {
    const f = fixture({ role: "admin" }, fault);
    const r = await f.notice({ ...notice, email: "team@example.org" });
    assert.ok(r.error, fault);
    assert.equal(f.writes.length, 0, fault);
  }
});
