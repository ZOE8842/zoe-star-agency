const { test, assert, localModule, image, fakeDb } = require("./content-fixtures.cjs");
const { renderToStaticMarkup } = require("react-dom/server");
async function render(role, mode = "") {
  const signs = [], calls = [];
  const file = image.replace(".jpg", ".mp4");
  const db = fakeDb(async url => {
    calls.push(new URL(url).searchParams);
    if (mode === "load") return Response.json({ message: "private" }, { status: 403 });
    return Response.json([{
      id: "00000000-0000-4000-8000-0000000000aa", profile_id: mode === "other" ? "other" : "me",
      kind: mode === "image" ? "image" : "video_file", created_at: "2026-01-02",
      status: mode === "failed" ? "failed" : "in_review", error_message: "private",
      video_storage_path: mode === "image" ? image : file,
    }]);
  });
  const session = { from: db.from.bind(db), storage: { from: bucket => ({
    createSignedUrl: async (key, age) => {
      signs.push({ bucket, key, age });
      if (mode === "offline") throw Error("offline");
      return { data: { signedUrl: "https://local.invalid/preview" } };
    },
  }) } };
  const page = localModule("app/portal/services/content-helper/[id]/page.tsx", {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { __esModule: true, default: ({ prefetch, ...props }) => require("react").createElement("a", props) },
    "next/navigation": { notFound: () => { throw Error("not-found"); } },
    "@/lib/supabase/auth-helpers": { getAuthedProfile: async () => ({ supabase: session, profile: { id: "me", role } }) },
    "@/components/PortalNav": { PortalNav: () => null },
    "@/components/content-helper/SummaryRenderer": { SummaryRenderer: () => null },
    "./AdminTriggerPanel": { AdminTriggerPanel: () => null },
  });
  const html = renderToStaticMarkup(await page.default({ params: Promise.resolve({ id: "00000000-0000-4000-8000-0000000000aa" }) }));
  return { html, signs, calls };
}
test("Administration sieht Video nur bei passender Dateizuordnung und ohne automatischen Abruf", async () => {
  const { html, signs } = await render("admin");
  assert.match(html, /<video/);
  assert.match(html, /preload="none"/);
  assert.match(html, /manueller Prüfung/);
  assert.match(html, /admin\/services\/content-helper/);
  assert.equal(signs.length, 1);
  assert.equal(signs[0].bucket, "creator-content");
  assert.equal((await render("admin", "other")).signs.length, 0);
  assert.match((await render("admin", "offline")).html, /Video nicht verfügbar/);
});
test("Creator behält Bildvorschau, aber keine Admin-Wiedergabe oder fremden Einträge", async () => {
  const { html, signs, calls } = await render("creator");
  assert.equal(signs.length, 0);
  assert.doesNotMatch(html, /<video|private/);
  assert.equal(calls[0].get("profile_id"), "eq.me");
  assert.match((await render("creator","image")).html, /Eingereichtes Bild/);
  await assert.rejects(render("creator","other"), /not-found/);
});
test("Ladefehler und fehlgeschlagene Prüfung zeigen keine internen Details", async () => {
  for (const mode of ["load","failed"]) {
    const { html } = await render("creator", mode);
    assert.match(html, /konnte nicht/);
    assert.doesNotMatch(html, /private/);
  }
});
test("Ungültige ID ergibt 404 ohne Datenbankabfrage", async () => {
  // Keine UUID: notFound() vor jeder Abfrage (sonst Formatfehler als "nicht geladen")
  const page = localModule("app/portal/services/content-helper/[id]/page.tsx", {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { __esModule: true, default: (props) => require("react").createElement("a", props) },
    "next/navigation": { notFound() { throw new Error("not-found"); } },
    "@/lib/supabase/auth-helpers": { getAuthedProfile: async () => ({ supabase: { from() { throw new Error("abgefragt"); } }, profile: { id: "me", role: "admin" } }) },
    "@/components/PortalNav": { PortalNav: () => null },
    "@/components/content-helper/SummaryRenderer": { SummaryRenderer: () => null },
    "./AdminTriggerPanel": { AdminTriggerPanel: () => null },
  });
  await assert.rejects(page.default({ params: Promise.resolve({ id: "job" }) }), /not-found/);
});
