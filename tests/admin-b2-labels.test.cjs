// B2 Barrierefreiheit (Aura/05, 25.12.2026): jedes Formularfeld hat einen programmgerechten Namen,
// Status-Auswahlen sind ihrem Eintrag zugeordnet, Umschalter melden ihren Zustand (aria-pressed).
// Isoliert: Komponenten werden ohne Datenbank und ohne Browser serverseitig gerendert.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const root = path.join(__dirname, "..");
const jiti = require("jiti")(__filename);
const lib = (p) => jiti(path.join(root, p));

function load(file, imports) {
  const fileName = path.join(root, file);
  const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
    fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const result = {};
  const modules = {
    react: React, "react/jsx-runtime": require("react/jsx-runtime"),
    "next/navigation": { useRouter: () => ({ push() {}, refresh() {} }) },
    "@/lib/a11y/entry-label": lib("lib/a11y/entry-label.ts"),
    ...imports,
  };
  new Function("exports", "require", outputText)(result, (k) => {
    assert.ok(k in modules, k);
    return modules[k];
  });
  return result;
}

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&") : null;
};

// Liefert für jedes Eingabeelement seinen zugänglichen Namen (aria-label, aria-labelledby oder <label for>).
function controlNames(html) {
  const labels = new Map();
  for (const m of html.matchAll(/<label[^>]*\sfor="([^"]+)"[^>]*>([\s\S]*?)<\/label>/g)) labels.set(m[1], m[2].replace(/<[^>]+>/g, "").trim());
  const byId = new Map();
  for (const m of html.matchAll(/<([a-z]+)[^>]*\sid="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g)) byId.set(m[2], m[3].replace(/<[^>]+>/g, "").trim());
  const out = [];
  for (const m of html.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
    const tag = m[0];
    const id = attr(tag, "id");
    const by = attr(tag, "aria-labelledby");
    const name = attr(tag, "aria-label") ?? (by ? by.split(" ").map((x) => byId.get(x) ?? "").join(" ").trim() : null) ?? (id ? labels.get(id) ?? null : null);
    out.push({ tag: m[1], name, tabindex: attr(tag, "tabindex") });
  }
  return out;
}

function assertAllNamed(html, expected) {
  const names = controlNames(html);
  assert.ok(names.length > 0, "keine Felder gerendert");
  for (const c of names) {
    assert.ok(c.name && c.name.length > 1, `Feld ohne Namen: ${c.tag}`);
    assert.notEqual(c.tabindex, "-1", "Feld aus der Tastaturreihenfolge genommen");
  }
  for (const e of expected) assert.ok(names.some((c) => c.name === e), `fehlt: ${e} in ${names.map((c) => c.name).join(" | ")}`);
  return names;
}

test("entryLabel: Name, Handle und Datum in Berliner Zeit", () => {
  const { entryLabel, entryName, entryRef } = lib("lib/a11y/entry-label.ts");
  assert.equal(entryName("Anna", "anna_live"), "Anna (@anna_live)");
  assert.equal(entryName(null, "anna_live"), "@anna_live");
  assert.equal(entryName(" ", null), "unbenannter Eintrag");
  assert.equal(entryLabel("Status", "Anna", "anna", "2026-12-24T23:30:00Z"), "Status für Anna (@anna), Anfrage vom 25.12.2026, 00:30");
  assert.equal(entryLabel("Status", "Anna", null, "kaputt", 2), "Status für Anna, Nr. 2");
  assert.equal(entryRef("Anna", "anna", "2026-07-01T10:05:00Z", 1), "Anna (@anna), Anfrage vom 1.7.2026, 12:05, Nr. 1");
});

const services = [
  ["app/portal/admin/services/tiktok-push/AdminTable.tsx", "AdminPushTable", { "./actions": { adminUpdatePushStatus: async () => ({}) } },
    { week_start_monday: "2026-12-28", requested_slots: [] }],
  ["app/portal/admin/services/live-absences/AdminTable.tsx", "AdminAbsenceTable",
    { "./actions": { adminUpdateAbsenceStatus: async () => ({}) }, "@/lib/services/absence": lib("lib/services/absence.ts") },
    { reason: "other", period_start: "2026-12-28", period_end: "2026-12-29" }],
  ["app/portal/admin/services/phone-requests/AdminTable.tsx", "AdminPhoneTable",
    { "./actions": { adminUpdatePhoneStatus: async () => ({}) }, "@/lib/services/phone": lib("lib/services/phone.ts") },
    { channel: "whatsapp", contact_value: "x", earliest_at: "2026-12-28T10:00:00Z", latest_at: "2026-12-28T12:00:00Z" }],
];

for (const [file, name, imports, extra] of services) {
  test(`${name}: jede Status-Auswahl trägt den Namen ihres Eintrags`, () => {
    const Comp = load(file, imports)[name];
    const rows = [
      { id: "1", profile_id: "p1", display_name: "Anna", tiktok_username: "anna", status: "submitted", note: null, created_at: "2026-12-20T10:00:00Z", ...extra },
      { id: "2", profile_id: "p2", display_name: null, tiktok_username: "ben", status: "submitted", note: null, created_at: "2026-12-21T10:00:00Z", ...extra },
      // dieselbe Person zweimal in derselben Minute: Nr. hält die Namen auseinander
      { id: "3", profile_id: "p1", display_name: "Anna", tiktok_username: "anna", status: "submitted", note: null, created_at: "2026-12-20T10:00:00Z", ...extra },
    ];
    const html = renderToStaticMarkup(React.createElement(Comp, { rows }));
    const names = assertAllNamed(html, ["Status für Anna (@anna), Anfrage vom 20.12.2026, 11:00, Nr. 1", "Status für @ben, Anfrage vom 21.12.2026, 11:00, Nr. 2",
      "Status für Anna (@anna), Anfrage vom 20.12.2026, 11:00, Nr. 3"]);
    assert.equal(new Set(names.map((c) => c.name)).size, names.length, "Namen nicht eindeutig");
  });
}

test("Big Match: Felder je Match benannt, Seite übergibt den Creator", () => {
  const { AdminControls } = load("app/portal/admin/services/big-match/AdminRow.tsx", {
    "@/lib/services/berlin-slot": lib("lib/services/berlin-slot.ts"), "./actions": { updateBigMatch: async () => ({ ok: true }) },
  });
  const row = { id: "m1", updated_at: "x", status: "requested", admin_note: null, scheduled_for: null };
  const html = renderToStaticMarkup(React.createElement(AdminControls, { row, entry: "Anna (@anna)" }));
  assertAllNamed(html, ["Status für Anna (@anna)", "Termin · Berliner Zeit für Anna (@anna)", "Interne Notiz für Anna (@anna)"]);
  const page = fs.readFileSync(path.join(root, "app/portal/admin/services/big-match/page.tsx"), "utf8");
  assert.match(page, /enriched\.map\(\(r, i\) =>/);
  assert.match(page, /entry=\{entryRef\(r\.creator_name, r\.creator_tiktok, r\.created_at, i \+ 1\)\}/);
});

test("Einladungen: Labels verbunden, Modus mit aria-pressed, ↻ benannt", () => {
  const { InviteGenerator } = load("app/portal/admin/invites/InviteGenerator.tsx", { "@/lib/supabase/client": { createClient: () => ({}) } });
  const html = renderToStaticMarkup(React.createElement(InviteGenerator, { adminId: "a" }));
  assertAllNamed(html, ["Code", "Role", "Expires in (days, 0 = never)", "Empfaenger Email", "Name (optional)", "Persoenliche Notiz (optional, max 800)"]);
  assert.match(html, /role="group" aria-label="Einladungsart"/);
  assert.match(html, /aria-pressed="true"[^>]*>Code \+ Mail/);
  assert.match(html, /aria-pressed="false"[^>]*>Code only/);
  assert.match(html, /aria-label="Neuen Code erzeugen"/);
});

test("Downloads: alle Felder über <label for> benannt", () => {
  const { DownloadUploader } = load("app/portal/admin/downloads/DownloadUploader.tsx", { "@/lib/supabase/client": { createClient: () => ({}) } });
  const html = renderToStaticMarkup(React.createElement(DownloadUploader, { adminId: "a" }));
  assertAllNamed(html, ["Title", "Description (optional)", "Category", "Visibility", "File"]);
});

test("Gruppenformular: Titel/Suche benannt, Typ und Mitglieder melden Auswahl", () => {
  const { CreateGroupForm } = load("app/portal/admin/inbox/groups/new/CreateGroupForm.tsx", { "@/lib/inbox/conversations": { createGroupConversation: async () => ({ ok: true }) } });
  const members = [{ id: "u1", label: "Anna", hint: "@anna", role: "creator" }, { id: "u2", label: "Ben", role: "creator" }];
  const html = renderToStaticMarkup(React.createElement(CreateGroupForm, { members }));
  assertAllNamed(html, ["Titel"]);
  assert.ok(controlNames(html).some((c) => /^Mitglieder \(0 ausgewählt\)$/.test(c.name.replace(/<!-- -->/g, ""))), "Suche ohne Namen");
  const typ = html.match(/<label id="([^"]+)"[^>]*>Typ<\/label><div role="group" aria-labelledby="([^"]+)"/);
  assert.ok(typ && typ[1] === typ[2], "Typ-Gruppe nicht mit Überschrift verbunden");
  assert.match(html, /aria-pressed="true"[^>]*>Gruppe</);
  assert.match(html, /aria-pressed="false"[^>]*>Channel</);
  // Mitglieder: Zustand per aria-pressed, sichtbares „+/Drin“ für Screenreader ausgeblendet
  assert.equal((html.match(/<button type="button" aria-pressed="false"[^>]*><div class="min-w-0 flex-1">/g) ?? []).length, 2);
  assert.match(html, /<span aria-hidden="true"[^>]*>\+<\/span>/);
  const src = fs.readFileSync(path.join(root, "app/portal/admin/inbox/groups/new/CreateGroupForm.tsx"), "utf8");
  assert.match(src, /aria-pressed=\{on\}\s*\r?\n\s*onClick=\{\(\) => toggleMember\(m\.id\)\}/);
});

// Zustandswechsel ohne Browser: kleine Hook-Attrappe, die useState zwischen zwei Aufrufen behält.
// Die Komponente wird als Funktion aufgerufen, Klicks lösen onClick direkt aus, danach neu „rendern“.
function harness(file, name, imports, props) {
  const state = []; let i = 0;
  const fakeReact = {
    ...React,
    useState: (init) => { const k = i++; if (!(k in state)) state[k] = typeof init === "function" ? init() : init; return [state[k], (v) => { state[k] = typeof v === "function" ? v(state[k]) : v; }]; },
    useMemo: (fn) => fn(), useTransition: () => [false, (fn) => fn()], useId: () => "t",
  };
  const Comp = load(file, { react: fakeReact, ...imports })[name];
  const render = () => { i = 0; return Comp(props); };
  const buttons = (tree, out = []) => {
    if (Array.isArray(tree)) { tree.forEach((t) => buttons(t, out)); return out; }
    if (!tree || typeof tree !== "object" || !tree.props) return out;
    if (tree.type === "button") out.push(tree);
    buttons(tree.props.children, out);
    return out;
  };
  const text = (node) => renderToStaticMarkup(node).replace(/<[^>]+>/g, "");
  const click = (match) => { const b = buttons(render()).find((x) => match(text(x))); assert.ok(b, "Knopf fehlt"); b.props.onClick(); };
  const pressed = (match) => buttons(render()).filter((x) => match(text(x))).map((x) => x.props["aria-pressed"]);
  return { click, pressed };
}

test("Gruppenformular: Auswahl und Abwahl ändern aria-pressed, Typwechsel ebenso", () => {
  const members = [{ id: "u1", label: "Anna", hint: "@anna", role: "creator" }, { id: "u2", label: "Ben", role: "creator" }];
  const h = harness("app/portal/admin/inbox/groups/new/CreateGroupForm.tsx", "CreateGroupForm",
    { "@/lib/inbox/conversations": { createGroupConversation: async () => ({ ok: true }) } }, { members });
  const anna = (t) => t.startsWith("Anna"), ben = (t) => t.startsWith("Ben");
  assert.deepEqual(h.pressed(anna), [false]);
  h.click(anna);
  assert.deepEqual(h.pressed(anna), [true]);
  assert.deepEqual(h.pressed(ben), [false]);
  h.click(anna);
  assert.deepEqual(h.pressed(anna), [false]);
  assert.deepEqual([h.pressed((t) => t === "Gruppe"), h.pressed((t) => t === "Channel")], [[true], [false]]);
  h.click((t) => t === "Channel");
  assert.deepEqual([h.pressed((t) => t === "Gruppe"), h.pressed((t) => t === "Channel")], [[false], [true]]);
});

test("Einladungen: Moduswechsel ändert aria-pressed", () => {
  const h = harness("app/portal/admin/invites/InviteGenerator.tsx", "InviteGenerator",
    { "@/lib/supabase/client": { createClient: () => ({}) } }, { adminId: "a" });
  const send = (t) => t === "Code + Mail", only = (t) => t === "Code only";
  assert.deepEqual([h.pressed(send), h.pressed(only)], [[true], [false]]);
  h.click(only);
  assert.deepEqual([h.pressed(send), h.pressed(only)], [[false], [true]]);
});
