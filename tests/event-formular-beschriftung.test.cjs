// B2-Events (AUFTEILUNG-2212): Felder und Gruppen in Eventformular und Eventansicht sind programmgerecht benannt,
// die Statusauswahl ist dem Event zugeordnet. Nur statisches Rendern, keine Daten, kein Netz.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const root = path.join(__dirname, "..");

function load(file, imports) {
  const fileName = path.join(root, file);
  const { outputText } = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
    fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const out = {};
  const modules = { react: React, "react/jsx-runtime": require("react/jsx-runtime"),
    "next/navigation": { useRouter: () => ({ refresh() {}, push() {} }) }, ...imports };
  new Function("exports", "require", outputText)(out, k => { assert.ok(k in modules, k); return modules[k]; });
  return out;
}

const { EventForm } = load("app/portal/admin/events/EventForm.tsx", {
  "./actions": { adminCreateEvent: async () => ({}), adminUpdateEvent: async () => ({}) },
  "@/lib/imageCompress": { compressImageIfNeeded: async f => f },
  "../../events/labels": require("jiti")(__filename)(path.join(root, "app/portal/events/labels.ts")),
});
const initial = {
  id: "e1", title: "Testevent", description: null, category: "live", source: "tiktok", start_at: "2026-12-30T18:00:00Z",
  end_at: null, max_participants: 5, prize_description: null, registration_url: null, rules: null, cover_image_url: null,
  status: "open", visibility_mode: "selected", allowed_profile_ids: [], requires_registration: true,
  target_categories: [], target_languages: [], bearbeitungsstand: 1,
};
const props = { initial, creators: [{ id: "c1", label: "Creator Eins" }], availableCategories: ["live", "battle"],
  availableLanguages: ["de", "fr"] };

const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? m[1] : null; };

function pruefeBenennung(html) {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
  const labelFor = new Set([...html.matchAll(/<label[^>]*\sfor="([^"]+)"/g)].map(m => m[1]));
  const felder = [...html.matchAll(/<(input|select|textarea)\b[^>]*>/g)].map(m => m[0]);
  assert.ok(felder.length > 0);
  const ohne = [];
  for (const tag of felder) {
    const id = attr(tag, "id");
    const benannt = (id && labelFor.has(id)) || attr(tag, "aria-label") || attr(tag, "aria-labelledby");
    // Datei-Auswahl steckt in ihrem <label> (Beschriftung umschließt das Feld)
    const umschlossen = /type="file"/.test(tag) && /<label[^>]*>[^<]*(Bild hochladen|Bild ersetzen)[\s\S]*?type="file"/.test(html);
    if (!benannt && !umschlossen) ohne.push(tag);
  }
  assert.deepEqual(ohne, [], "Felder ohne Namen");
  for (const id of labelFor) assert.ok(ids.has(id), "label for ohne Ziel: " + id);
  for (const m of html.matchAll(/role="group"([^>]*)>/g)) {
    const ref = attr(m[0], "aria-labelledby"), name = attr(m[0], "aria-label");
    assert.ok(name || (ref && ids.has(ref)), "Gruppe ohne Namen: " + m[0]);
  }
  return felder.length;
}

test("Eventformular: jedes Feld und jede Gruppe ist benannt", () => {
  const html = renderToStaticMarkup(React.createElement(EventForm, props));
  const n = pruefeBenennung(html);
  assert.ok(n >= 12, "alle Felder gerendert: " + n);
  // Titel war im Prüfprofil ohne Namen: jetzt über <label for>
  const titel = html.match(/<input[^>]*value="Testevent"[^>]*>/)[0];
  assert.match(html, new RegExp(`<label[^>]*for="${attr(titel, "id")}"[^>]*>Titel`));
  assert.match(html, /<label[^>]*for="[^"]+"[^>]*>Quelle</);
  // Umschaltknöpfe melden ihren Zustand
  for (const text of ["Anmeldung erforderlich", "Ausgewählte Creator", "Alle Creator", "battle", "fr"]) {
    assert.match(html, new RegExp(`<button[^>]*aria-pressed="(true|false)"[^>]*>${text}<`), text);
  }
});

test("Neues Event (ohne Vorgabe) ist ebenso benannt", () => {
  pruefeBenennung(renderToStaticMarkup(React.createElement(EventForm, {})));
});

test("Statusauswahl ist dem Event zugeordnet und zeigt den aktuellen Status", () => {
  const { StatusActions } = load("app/portal/admin/events/[id]/StatusActions.tsx",
    { "../actions": { adminSetEventStatus: async () => ({ ok: true }) } });
  const html = renderToStaticMarkup(React.createElement(StatusActions, { eventId: "e1", current: "open", title: "Testevent" }));
  assert.match(html, /role="group" aria-label="Status von „Testevent“"/);
  assert.match(html, /aria-pressed="true"[^>]*>Offen</);
  assert.equal((html.match(/aria-pressed="false"/g) || []).length, 3);
});

test("Teilnehmerliste: Bestätigungsknopf nennt die Person, bestätigte ohne Knopf", () => {
  const { SignupConfirmList } = load("app/portal/admin/events/[id]/SignupConfirmList.tsx",
    { "./signup-actions": { confirmEventSignup: async () => ({ ok: true }) } });
  const html = renderToStaticMarkup(React.createElement(SignupConfirmList, { eventId: "e1", rows: [
    { id: "s1", name: "Creator Eins", status: "signed", signedAt: null },
    { id: "s2", name: "Creator Zwei", status: "confirmed", signedAt: null },
  ] }));
  assert.match(html, /aria-label="Teilnahme von Creator Eins bestätigen"/);
  assert.doesNotMatch(html, /Teilnahme von Creator Zwei bestätigen/);
  assert.equal((html.match(/<button/g) || []).length, 1);
  assert.match(html, /aria-describedby="anmeldung-s1-status"/);
  assert.match(html, /id="anmeldung-s1-status"/);
});

// Admin-Detailseite mit der echten Teilnehmerkomponente und einer simulierten Datenbank.
async function teilnehmerSeite(anmeldungen, role = "admin", total = 201, fehlgeschlagen = false) {
  const leer = () => null;
  const modul = "app/portal/admin/events/";
  const supabase = { from(table) {
    return {
      select() { return this; }, eq() { return this; }, in() { return this; },
      order() { return this; }, count: total,
      maybeSingle: () => ({ data: initial }),
      range(von, bis) {
        assert.equal(table, "event_signups");
        assert.equal(role, "admin");
        if (fehlgeschlagen) return { error: {} };
        const data = Array.from({ length: total }, (_, i) => ({
          id: "s" + (i + 1), status: i < 200 ? "confirmed" : "signed",
          profiles: { display_name: "Profil " + (i + 1) },
        })).slice(von, bis + 1);
        return { data, count: total };
      },
    };
  }};
  const seite = load(modul + "[id]/page.tsx", {
    "../filter": load(modul + "filter.ts", {}),
    "../audience": { selectedProfiles: () => [], eventAudience: () => ({}) },
    "next/link": { __esModule: true, default: ({href, children}) => React.createElement("a", {href}, children) },
    "@/lib/supabase/auth-helpers": { requireManagerOrAdmin: async () => ({ supabase, profile: {role} }) },
    "@/components/PortalNav": { PortalNav: leer }, "../EventForm": { EventForm: leer },
    "./StatusActions": { StatusActions: leer }, "./DeleteEventButton": { DeleteEventButton: leer },
    "./EventChatActions": { EventChatActions: leer },
    "./SignupConfirmList": load(modul + "[id]/SignupConfirmList.tsx", { "./signup-actions": {} }),
  }).default;
  return renderToStaticMarkup(await seite({ params: { id: initial.id },
    searchParams: { status: "offen", seite: "4", anmeldungen } }));
}

test("Event mit 200 Bestätigungen: Anmeldung 201 ist erreichbar und einzeln bestätigbar", async () => {
  const erste = await teilnehmerSeite(undefined);
  assert.match(erste, /href="\/portal\/admin\/events\/e1\?status=offen&amp;seite=4&amp;anmeldungen=2#teilnehmer"/);
  assert.doesNotMatch(erste, /Profil 201/);
  const zweite = await teilnehmerSeite("2");
  assert.match(zweite, /aria-label="Teilnahme von Profil 201 bestätigen"/);
  assert.match(zweite, /href="\/portal\/admin\/events\/e1\?status=offen&amp;seite=4#teilnehmer"/);
  assert.doesNotMatch(zweite, /Profil 200|anmeldungen=3/);
});

test("Seitengrenze, ungültige Seite, Abmeldung, Ladefehler und Manager", async () => {
  assert.doesNotMatch(await teilnehmerSeite("1", "admin", 200), /anmeldungen=2/);
  assert.match(await teilnehmerSeite(["2", "3"]), /Profil 1</);
  for (const html of [await teilnehmerSeite("2", "admin", 200), await teilnehmerSeite("2", "admin", 201, true)]) {
    assert.match(html, /Zur ersten Seite/);
    assert.doesNotMatch(html, /Noch keine Anmeldungen/);
  }
  assert.doesNotMatch(await teilnehmerSeite("2", "manager"), /Profil 201|#teilnehmer/);
});
