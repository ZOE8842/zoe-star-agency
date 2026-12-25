const { files, test, assert, localModule, image } = require("./content-fixtures.cjs");
test("Bildgrenze wie im Worker, getrennte Video- und Bildformate", () => {
  const part = (size, type = "image/png") => ({ size, type });
  assert.equal(files.uploadProblem("image", part(files.imageLimit)), null);
  assert.match(files.uploadProblem("image", part(files.imageLimit + 1)), /5 MB/);
  assert.ok(files.uploadProblem("image", part(0)));
  assert.ok(files.uploadProblem("video_file", part(10)));
  assert.equal(files.uploadProblem("video_file", part(files.videoLimit, "video/mp4")), null);
  assert.match(files.uploadProblem("video_file", part(files.videoLimit + 1, "video/mp4")), /200 MB/);
});
test("Upload bestätigt nur den tatsächlich erstellten eigenen Pfad", async () => {
  const file = new File(["test"], "sample.jpg", { type: "image/jpeg" });
  for (const mode of ["wrong","missing","invalid","ok"]) {
    const uploads = [];
    const storage = { from: () => ({ upload: async key => {
      uploads.push(key);
      return { data: mode === "missing" ? null : { path: key } };
    } }) };
    const route = localModule("app/api/content-helper/upload/route.ts", {
      "@/lib/services/content-access": { contentAccess: async () => true },
      "next/server": { NextResponse: Response },
      "@/lib/supabase/server": { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "me" } } }) } }) },
      "@supabase/supabase-js": { createClient: () => ({ storage }) },
      crypto: { randomUUID: () => image.split("/")[1].split(".")[0] },
    });
    const res = await route.POST({ formData: async () => {
      if (mode === "invalid") throw Error("offline");
      return { get: key => key === "file" ? file : (mode === "wrong" ? "video_file" : "image") };
    } });
    assert.equal(res.ok, mode === "ok");
    assert.equal(uploads.length, ["wrong","invalid"].includes(mode) ? 0 : 1);
    if (res.ok) assert.equal((await res.json()).storage_path, image);
  }
});
test("Fehlgeschlagener Dateitausch verwirft die alte Auswahl und gibt das Formular frei", async () => {
  const values = [], submits = [];
  let i, fail = false;
  const react = require("react");
  const fetchBefore = global.fetch;
  global.fetch = async () => {
    if (fail) throw Error("offline");
    return Response.json({ success: true, storage_path: image, mime: "image/jpeg", size: 4 });
  };
  try {
    const { SubmitForm } = localModule("app/portal/services/content-helper/new/SubmitForm.tsx", {
      react: { useState: initial => {
        const k = i++;
        if (!(k in values)) values[k] = initial;
        return [values[k], v => { values[k] = v; }];
      } },
      "react/jsx-runtime": require("react/jsx-runtime"),
      "next/navigation": { useRouter: () => ({}) },
      "../actions": { submitContent: async v => submits.push(v) },
    });
    const draw = () => { i = 0; return SubmitForm(); };
    function nodes(el) {
      if (!react.isValidElement(el)) return [];
      return [el, ...react.Children.toArray(el.props.children).flatMap(nodes)];
    }
    nodes(draw()).filter(e => e.type === "button")[2].props.onClick();
    const choose = () => nodes(draw()).find(e => e.props.type === "file").props.onChange({
      target: { files: [new File(["test"], "sample.jpg", { type: "image/jpeg" })] },
    });
    await choose();
    assert.equal(nodes(draw()).find(e => e.props.type === "submit").props.disabled, false);
    fail = true;
    await choose();
    assert.equal(nodes(draw()).find(e => e.type === "fieldset").props.disabled, false);
    assert.equal(nodes(draw()).find(e => e.props.type === "submit").props.disabled, true);
    await draw().props.onSubmit({ preventDefault() {} });
    assert.deepEqual(submits, []);
  } finally { global.fetch = fetchBefore; }
});
