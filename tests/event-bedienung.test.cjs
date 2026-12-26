// A14 / B11 / B12 (TEAMCHECK-2240), nur Eventteil: Bedienung der Client-Bausteine ohne Browser.
// Ein kleiner Hook-Nachbau (useState, useRef, useEffect, useTransition) rendert die Komponente erneut nach jeder
// Zustandsänderung; Klicks rufen die onClick-Handler direkt auf. Keine Daten, kein Netz, keine Anmeldung.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const root = path.join(__dirname, "..");
const labels = require("jiti")(__filename)(path.join(root, "app/portal/events/labels.ts"));

function harness(file, imports) {
  const fileName = path.join(root, file);
  const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
    fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const slots = []; let i = 0; let effekte = []; const offen = []; const fokus = [];
  const fakeReact = {
    useState(init) {
      const k = i++;
      if (!(k in slots)) slots[k] = typeof init === "function" ? init() : init;
      return [slots[k], v => { slots[k] = typeof v === "function" ? v(slots[k]) : v; }];
    },
    useRef(init) { const k = i++; if (!(k in slots)) slots[k] = { current: init }; return slots[k]; },
    useEffect(fn, deps) {
      const k = i++;
      const alt = slots[k];
      if (!alt || !deps || deps.some((d, n) => !Object.is(d, alt[n]))) { slots[k] = deps; effekte.push(fn); }
    },
    useTransition() { i++; return [false, fn => { offen.push(Promise.resolve().then(fn)); }]; },
    useId() { i++; return "f"; },
  };
  const out = {};
  const modules = { react: fakeReact, "react/jsx-runtime": require("react/jsx-runtime"), ...imports };
  new Function("exports", "require", outputText)(out, k => { assert.ok(k in modules, k); return modules[k]; });
  let props, tree;
  function render(name, p = props) {
    props = p; i = 0; effekte = [];
    tree = out[name](props);
    // Refs an Platzhalter-Knoten hängen, die Fokus protokollieren (wie der Browser nach dem Rendern)
    besuche(tree, el => {
      const ref = el.props.ref;
      if (ref && typeof ref === "object") ref.current = { focus: () => fokus.push(text(el) || el.props.id || el.type) };
    });
    effekte.forEach(f => f());
    return tree;
  }
  return { out, render, get tree() { return tree; }, fokus, async fertig(name) { await Promise.all(offen.splice(0)); render(name); } };
}

function besuche(n, fn) {
  if (Array.isArray(n)) return n.forEach(x => besuche(x, fn));
  if (!n || typeof n !== "object" || !n.props) return;
  if (typeof n.type === "string") fn(n);
  else if (typeof n.type === "function") return besuche(n.type(n.props), fn);   // Hilfsbausteine wie Field
  besuche(n.props.children, fn);
}
function text(n) {
  if (n == null || typeof n === "boolean") return "";
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(text).join("");
  if (typeof n.type === "function") return text(n.type(n.props));
  return n.props ? text(n.props.children) : "";
}
function knoepfe(tree) { const k = []; besuche(tree, el => { if (el.type === "button") k.push(el); }); return k; }
function alle(tree, typ) { const k = []; besuche(tree, el => { if (el.type === typ) k.push(el); }); return k; }
const knopf = (tree, t) => knoepfe(tree).find(b => text(b).includes(t));

test("B11: Löschen nur über getrennte Rückfrage, Doppeltipp löscht nicht, Fokus auf Abbrechen", async () => {
  const aufrufe = [];
  const routen = [];
  const h = harness("app/portal/admin/events/[id]/DeleteEventButton.tsx", {
    "next/navigation": { useRouter: () => ({ push: r => routen.push(r), refresh() {} }) },
    "../actions": { adminDeleteEvent: async id => { aufrufe.push(id); return { ok: true }; } },
  });
  const P = { eventId: "e1", title: "Sommerfest", returnTo: "/portal/admin/events" };
  let t = h.render("DeleteEventButton", P);
  assert.equal(knoepfe(t).length, 1);
  assert.match(text(knoepfe(t)[0]), /Event löschen/);
  const echt = Date.now;
  let jetzt = 1_000_000;
  Date.now = () => jetzt;
  try {
    knoepfe(t)[0].props.onClick();                        // erster Tipp: nur Rückfrage
    t = h.render("DeleteEventButton");
    assert.deepEqual(aufrufe, []);
    // An der Stelle des ersten Knopfs steht jetzt „Abbrechen“ (erster Knopf), Löschen ist ein eigener Knopf
    assert.equal(text(knoepfe(t)[0]), "Abbrechen");
    assert.match(text(knopf(t, "Endgültig löschen")), /Endgültig löschen/);
    assert.equal(h.fokus.at(-1), "Abbrechen");
    assert.match(text(t), /„Sommerfest“ endgültig löschen\?/);
    const gruppe = alle(t, "div").find(d => d.props.role === "group");
    assert.ok(gruppe && gruppe.props["aria-labelledby"]);
    // Doppeltipp: zweiter Tipp sofort danach auf „Endgültig löschen“ zählt nicht; der Knopf ist sichtbar gesperrt
    assert.equal(knopf(t, "Endgültig löschen").props["aria-disabled"], true);
    jetzt += 120;
    knopf(t, "Endgültig löschen").props.onClick();
    await h.fertig("DeleteEventButton");
    assert.deepEqual(aufrufe, []);
    // Bewusster Klick nach der Sperrzeit löscht (Anzeige entsperrt über den Zeitgeber)
    jetzt += h.out.SPERRZEIT_MS;
    await new Promise(r => setTimeout(r, h.out.SPERRZEIT_MS + 50));
    h.render("DeleteEventButton");
    assert.equal(knopf(h.tree, "Endgültig löschen").props["aria-disabled"], false);
    knopf(h.tree, "Endgültig löschen").props.onClick();
    await h.fertig("DeleteEventButton");
    assert.deepEqual(aufrufe, ["e1"]);
    assert.deepEqual(routen, ["/portal/admin/events"]);
  } finally {
    Date.now = echt;
  }
});

test("B11: Abbrechen schließt die Rückfrage, Fehler wird angesagt und bekommt den Fokus", async () => {
  const h = harness("app/portal/admin/events/[id]/DeleteEventButton.tsx", {
    "next/navigation": { useRouter: () => ({ push() { throw Error("darf nicht navigieren"); }, refresh() {} }) },
    "../actions": { adminDeleteEvent: async () => ({ ok: false, error: "Event hat noch Anmeldungen." }) },
  });
  const P = { eventId: "e1", title: "T", returnTo: "/x" };
  let t = h.render("DeleteEventButton", P);
  knoepfe(t)[0].props.onClick();
  t = h.render("DeleteEventButton");
  knopf(t, "Abbrechen").props.onClick();
  t = h.render("DeleteEventButton");
  assert.equal(knoepfe(t).length, 1);
  assert.equal(h.fokus.at(-1), "Event löschen");          // Fokus zurück auf den Ausgangsknopf
  const echt = Date.now; let jetzt = 5_000_000; Date.now = () => jetzt;
  try {
    knoepfe(t)[0].props.onClick();
    h.render("DeleteEventButton");
    jetzt += 2000;
    await new Promise(r => setTimeout(r, h.out.SPERRZEIT_MS + 50));
    t = h.render("DeleteEventButton");
    knopf(t, "Endgültig löschen").props.onClick();
    await h.fertig("DeleteEventButton");
  } finally { Date.now = echt; }
  const alarm = alle(h.tree, "p").find(p => p.props.role === "alert");
  assert.equal(text(alarm), "Event hat noch Anmeldungen.");
  assert.equal(h.fokus.at(-1), "Event hat noch Anmeldungen.");
});

test("A14/B11: Anmeldeknopf fängt technische Ausnahmen ab, meldet Erfolg und Wiederholung, zeigt „Bestätigt“", async () => {
  let antwort = async () => { throw Error("offline"); };
  let refresh = 0;
  const h = harness("app/portal/events/[id]/SignupButtons.tsx", {
    "next/navigation": { useRouter: () => ({ refresh() { refresh++; } }) },
    "./actions": { signupForEvent: (...a) => antwort(...a), cancelEventSignup: (...a) => antwort(...a) },
  });
  let t = h.render("SignupButtons", { eventId: "e", signedUp: false, disabled: false });
  knopf(t, "Im Portal anmelden").props.onClick();
  await h.fertig("SignupButtons");
  let alarm = alle(h.tree, "p").find(p => p.props.role === "alert");
  assert.match(text(alarm), /Keine Bestätigung erhalten/);
  assert.equal(h.fokus.at(-1), text(alarm));
  // Statusbereich ist immer vorhanden (zuverlässige Ansage), bei Fehler aber leer
  const status = () => alle(h.tree, "p").filter(p => p.props.role === "status");
  assert.equal(status().length, 1);
  assert.equal(text(status()[0]), "");
  assert.equal(refresh, 1);
  antwort = async () => ({ ok: true, bereits: true });
  knopf(h.tree, "Im Portal anmelden").props.onClick();
  await h.fertig("SignupButtons");
  assert.equal(text(status()[0]), "Du warst bereits angemeldet.");
  assert.equal(h.fokus.at(-1), "Du warst bereits angemeldet.");   // Fokus nicht ins Leere nach dem Neuladen
  assert.ok(!alle(h.tree, "p").some(p => p.props.role === "alert"));
  antwort = async () => ({ ok: true, bereits: true });
  h.render("SignupButtons", { eventId: "e", signedUp: true, disabled: false });
  knopf(h.tree, "Anmeldung stornieren").props.onClick();
  await h.fertig("SignupButtons");
  assert.equal(text(status()[0]), "Es besteht keine aktive Anmeldung.");
  t = h.render("SignupButtons", { eventId: "e", signedUp: true, confirmed: true, disabled: false });
  assert.match(text(t), /Bestätigt/);
  assert.doesNotMatch(text(t), /Angemeldet/);
  t = h.render("SignupButtons", { eventId: "e", signedUp: true, disabled: false });
  assert.match(text(t), /Angemeldet/);
});

test("B11: Eventformular sagt Pflichtfehler an und setzt den Fokus auf das Feld", async () => {
  const gespeichert = [];
  const h = harness("app/portal/admin/events/EventForm.tsx", {
    "next/navigation": { useRouter: () => ({ refresh() {}, push() {} }) },
    "./actions": { adminCreateEvent: async p => { gespeichert.push(p); return { ok: false, error: "Server sagt nein." }; },
      adminUpdateEvent: async () => ({ ok: true }) },
    "@/lib/imageCompress": { compressImageIfNeeded: async f => f },
    "../../events/labels": labels,
  });
  const gefunden = [];
  global.document = { getElementById: id => ({ focus: () => gefunden.push(id) }) };
  try {
    let t = h.render("EventForm", {});
    const form = alle(t, "form")[0];
    form.props.onSubmit({ preventDefault() {} });
    await h.fertig("EventForm");
    t = h.tree;
    const titel = alle(t, "input").find(x => x.props.id === "f-titel");
    assert.equal(titel.props["aria-invalid"], true);
    assert.equal(titel.props["aria-describedby"], "f-fehler");
    // Feldfehler: Meldung über aria-describedby am fokussierten Feld, ohne zusätzlichen Alarm (keine Doppelansage)
    const meldung = alle(t, "div").find(d => d.props.id === "f-fehler");
    assert.equal(meldung.props.role, undefined);
    assert.match(text(meldung), /Titel fehlt/);
    assert.deepEqual(gefunden, ["f-titel"]);
    assert.deepEqual(gespeichert, []);
    // Einstelliger Titel: gleiche Regel wie der Server, mit Feldbezug
    titel.props.onChange({ target: { value: "A" } });
    h.render("EventForm");
    alle(h.tree, "form")[0].props.onSubmit({ preventDefault() {} });
    await h.fertig("EventForm");
    assert.match(text(alle(h.tree, "div").find(d => d.props.id === "f-fehler")), /Titel zu kurz/);
    assert.deepEqual(gefunden, ["f-titel", "f-titel"]);
    gefunden.length = 0; gefunden.push("f-titel");
    // Mit Titel, ohne Start: Fehler wandert zum Startfeld
    titel.props.onChange({ target: { value: "Neu" } });
    t = h.render("EventForm");
    alle(t, "form")[0].props.onSubmit({ preventDefault() {} });
    await h.fertig("EventForm");
    assert.deepEqual(gefunden, ["f-titel", "f-start"]);
    assert.equal(alle(h.tree, "input").find(x => x.props.id === "f-start").props["aria-invalid"], true);
    assert.equal(alle(h.tree, "input").find(x => x.props.id === "f-titel").props["aria-invalid"], undefined);
    // Ende vor dem Start: Fehler am Endfeld
    alle(h.tree, "input").find(x => x.props.id === "f-start").props.onChange({ target: { value: "2030-05-01T18:00" } });
    h.render("EventForm");
    alle(h.tree, "input").find(x => x.props.id === "f-ende").props.onChange({ target: { value: "2030-05-01T17:00" } });
    h.render("EventForm");
    alle(h.tree, "form")[0].props.onSubmit({ preventDefault() {} });
    await h.fertig("EventForm");
    assert.equal(gefunden.at(-1), "f-ende");
    assert.match(text(alle(h.tree, "div").find(d => d.props.id === "f-fehler")), /nach dem Start/);
    assert.equal(gespeichert.length, 0);
    // Serverfehler ohne Feldbezug: Alarm und Fokus auf die Meldung
    alle(h.tree, "input").find(x => x.props.id === "f-ende").props.onChange({ target: { value: "" } });
    h.render("EventForm");
    alle(h.tree, "form")[0].props.onSubmit({ preventDefault() {} });
    await h.fertig("EventForm");
    await h.fertig("EventForm");
    assert.equal(gespeichert.length, 1);
    const alarm = alle(h.tree, "div").find(d => d.props.role === "alert");
    assert.equal(alarm.props.id, "f-fehler");
    assert.match(text(alarm), /Server sagt nein/);
    assert.equal(h.fokus.at(-1), "Server sagt nein.");
  } finally {
    delete global.document;
  }
});

test("B11: Chat-Aktionen sagen Ergebnis und Fehler an", async () => {
  let r = { ok: false, error: "Abgleich nicht bestätigt." };
  const h = harness("app/portal/admin/events/[id]/EventChatActions.tsx", {
    "next/navigation": { useRouter: () => ({ refresh() {} }) },
    "next/link": { __esModule: true, default: "a" },
    "../chat-actions": { createEventChat: async () => r, syncEventChatMembers: async () => r },
  });
  let t = h.render("EventChatActions", { eventId: "e", chatConversationId: "c" });
  knopf(t, "Fehlende Mitglieder ergänzen").props.onClick();
  await h.fertig("EventChatActions");
  const alarm = alle(h.tree, "p").find(p => p.props.role === "alert");
  assert.equal(text(alarm), "Abgleich nicht bestätigt.");
  assert.equal(h.fokus.at(-1), "Abgleich nicht bestätigt.");
  r = { ok: true, added: 2 };
  knopf(h.tree, "Fehlende Mitglieder ergänzen").props.onClick();
  await h.fertig("EventChatActions");
  assert.match(text(alle(h.tree, "p").find(p => p.props.role === "status")), /Neue Mitglieder: 2/);
  assert.match(text(h.tree), /Chat öffnen/);
});

test("Aura P3: Bestätigungsfehler in der Teilnehmerliste wird als Alarm angesagt", async () => {
  const h = harness("app/portal/admin/events/[id]/SignupConfirmList.tsx", {
    "next/navigation": { useRouter: () => ({ refresh() {} }) },
    "./signup-actions": { confirmEventSignup: async () => ({ ok: false, error: "Diese Anmeldung ist nicht mehr offen." }) },
  });
  const t = h.render("SignupConfirmList", { eventId: "e", rows: [{ id: "s1", name: "Eins", status: "signed", signedAt: null }] });
  knopf(t, "Teilnahme bestätigen").props.onClick();
  await h.fertig("SignupConfirmList");
  const p = alle(h.tree, "p").find(x => x.props.role === "alert");
  assert.equal(text(p), "Diese Anmeldung ist nicht mehr offen.");
});

test("B12/A14: Bezeichnungen sind deutsch und einheitlich, keine Rohwerte und keine Ersatzumlaute", () => {
  assert.equal(labels.bezeichnung(labels.TEILNAHME, "no_show"), "Nicht erschienen");
  assert.equal(labels.bezeichnung(labels.TEILNAHME, "confirmed"), "Bestätigt");
  assert.equal(labels.bezeichnung(labels.KATEGORIE, "announcement"), "Ankündigung");
  assert.equal(labels.bezeichnung(labels.QUELLE, "agency"), "Agentur");
  assert.equal(labels.bezeichnung(labels.EVENTSTATUS, "unbekannt"), "unbekannt");
  const { EventForm } = (() => {
    const fileName = path.join(root, "app/portal/admin/events/EventForm.tsx");
    const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
      fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    const out = {};
    const modules = { react: React, "react/jsx-runtime": require("react/jsx-runtime"),
      "next/navigation": { useRouter: () => ({ refresh() {}, push() {} }) },
      "./actions": { adminCreateEvent: async () => ({}), adminUpdateEvent: async () => ({}) },
      "@/lib/imageCompress": { compressImageIfNeeded: async f => f }, "../../events/labels": labels };
    new Function("exports", "require", outputText)(out, k => modules[k]);
    return out;
  })();
  const html = renderToStaticMarkup(React.createElement(EventForm, { initial: {
    id: "e", title: "T", description: null, category: "live", source: "tiktok", start_at: "2030-01-01T10:00:00Z", end_at: null,
    max_participants: null, prize_description: null, registration_url: null, rules: null, cover_image_url: null, status: "open",
  } }));
  for (const alt of ["Max Participants", "Prize", "Registration-URL", "Toggle", "Aenderungen", "Ankuendigung", "Laedt",
    "einfuegen", "gezaehlt", "fuer ", ">draft<", ">open<", ">agency<", ">announcement<", "text-[10px]", "text-[9px]"]) {
    assert.ok(!html.includes(alt), "Formular enthält noch: " + alt);
  }
  for (const neu of [">Entwurf<", ">Offen<", ">Agentur<", ">Ankündigung<", "Maximale Teilnehmerzahl", "Anmeldelink bei TikTok"]) {
    assert.ok(html.includes(neu), "Formular fehlt: " + neu);
  }
  // Quelltexte des Eventteils ohne Ersatzumlaute in sichtbaren Texten
  for (const f of ["app/portal/events/page.tsx", "app/portal/events/[id]/page.tsx", "app/portal/events/[id]/SignupButtons.tsx",
    "app/portal/admin/events/page.tsx", "app/portal/admin/events/[id]/page.tsx", "app/portal/admin/events/[id]/DeleteEventButton.tsx",
    "app/portal/admin/events/[id]/EventChatActions.tsx"]) {
    const src = fs.readFileSync(path.join(root, f), "utf8").split("\n").filter(z => !/^\s*(\/\/|\*|\{\/\*)/.test(z)).join("\n");
    for (const alt of ["oeffnen", "verfuegbar", "laeuft", "ueber TikTok", "noetig", "Ankuendigung", "waehrend",
      "oeffentlich", "Loeschen", "loeschen?", "Plaetze", "moeglich", "mitgeloescht", "text-[9px]"]) {
      assert.ok(!src.includes(alt), `${f} enthält noch: ${alt}`);
    }
  }
});
