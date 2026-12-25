const { files, image, test, assert, localModule, fakeDb, path, root, loader } = require("./content-fixtures.cjs");
const open = loader(path.join(root, "app/portal/services/content-helper/open.ts"));
const { renderToStaticMarkup } = require("react-dom/server");
const link = "https://example.invalid/profile";
function fixture(count, mode = "") {
  const calls = [];
  const db = fakeDb(async (url, init) => {
    const q = new URL(url).searchParams;
    calls.push({ q, method: init.method, body: init.body && JSON.parse(init.body) });
    if (init.method === "HEAD") return new Response(null, {
      status: count === null ? 403 : 200, headers: { "Content-Range": "*/" + count },
    });
    if (init.method === "POST" && mode === "full") return Response.json({ code:"ZCR01", message:"private" }, { status:400 });
    if (init.method === "POST") return mode === "fail" ? Response.json({ message: "private" }, { status: 409 }) : Response.json({ id: "job" });
    if (mode === "load") return Response.json({ message: "private" }, { status: 403 });
    const first = Number(q.get("offset"));
    const rows = Array.from({ length: Math.min(42 - first, Number(q.get("limit"))) }, (_, i) =>
      ({ id: "j" + (first + i), status: "done", kind: "image", created_at: "2025-01-02" }));
    return Response.json(rows, { headers: { "Content-Range": "*/42" } });
  });
  db.auth.getUser = async () => ({ data: { user: { id: "me" } } });
  const deps = {
    "@/lib/services/content-access": { contentAccess: async () => true },
    "./open": open,
    "next/cache": { revalidatePath: () => {} },
    "@/lib/supabase/server": { createClient: async () => db },
    "@/lib/security/safe-fetch": { assertSafeUrl: url => ({ ok: url === link }) },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { __esModule: true, default: ({ prefetch, ...props }) => require("react").createElement("a", props) },
    "@/lib/supabase/auth-helpers": { getAuthedProfile: async () => ({ supabase: db, profile: { id: "me" } }) },
    "@/components/PortalNav": { PortalNav: () => null },
  };
  return {
    calls,
    submit: localModule("app/portal/services/content-helper/actions.ts", deps).submitContent,
    render: async seite => renderToStaticMarkup(await localModule("app/portal/services/content-helper/page.tsx", deps)
      .default({ searchParams: Promise.resolve({ seite }) })),
  };
}
test("Profil und Video erfüllen die Quellenvorgabe aus Migration 0056", async () => {
  for (const kind of ["profile","video_link"]) {
    const f = fixture(4);
    assert.ok((await f.submit({ kind, source_url: link })).ok);
    assert.equal(f.calls[1].body.video_url, link);
    assert.equal(f.calls[1].body.source_url, link);
    assert.equal(f.calls[0].q.get("profile_id"), "eq.me");
    assert.ok(f.calls[0].q.get("status").includes("in_review"));
  }
});
test("Bei falscher Zuordnung, fünf offenen Prüfungen oder unklarem Zählstand kein Eintrag", async () => {
  for (const count of [5,null]) {
    const f = fixture(count);
    assert.ok(!(await f.submit({ kind: "image", video_storage_path: image })).ok);
    assert.equal(f.calls.length, 1);
  }
  for (const input of [{ kind: "image", source_url: link }, { kind: "profile", video_storage_path: image },
    { kind: "video_file", video_storage_path: image }, { kind: "image", video_storage_path: image.replace("me/", "other/") }]) {
    const f = fixture(0);
    assert.equal((await f.submit(input)).ok, false);
    assert.equal(f.calls.length, 0);
  }
  const f = fixture(0, "fail");
  assert.doesNotMatch((await f.submit({ kind: "image", video_storage_path: image })).error, /private/);
});
test("Parallele Einreichung erhält dieselbe Absage wie bei bereits fünf offenen Anfragen", async () => {
  const input = { kind:"image", video_storage_path:image };
  const result = await fixture(4,"full").submit(input);
  assert.deepEqual(result,await fixture(5).submit(input));
  assert.match(result.error,/5 offene/);
});
test("Seite zwei, exakte Gesamtzahl und offene manuelle Prüfung", async () => {
  const html = await fixture(5).render("2");
  assert.match(html, /42 Anfragen insgesamt/);
  assert.match(html, /5 offen/);
  assert.match(html, /j41/);
  assert.match(html, /seite=1/);
  assert.doesNotMatch(html, /Neue Anfrage/);
  const failed = await fixture(null, "load").render("1");
  assert.match(failed, /nicht vollständig/);
  assert.doesNotMatch(failed, /Noch nichts|Neue Anfrage|private/);
});
