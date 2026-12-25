const { test, assert, localModule, image, loader, root, path } = require("./content-fixtures.cjs");
const windowRules = loader(path.join(root, "lib/portal-window.ts"));
const access = localModule("lib/services/content-access.ts", { "../portal-window": windowRules });
const creator = { id: "me", role: "creator", status: "active", onboarding_completed: true };

function fixture(profile, { login=true, gate=true, failure=false }={}) {
  const calls = [];
  const db = {
    auth: { getUser: async () => ({ data: { user: login ? { id: "me" } : null } }) },
    rpc: async name => {
      calls.push(name);
      if (gate === "offline") throw Error("offline");
      return {data:gate};
    },
    from(table) {
      calls.push(table);
      if (table !== "profiles") throw Error("Kein Datenzugriff erwartet");
      return {
        select(){return this},
        eq(k,v){assert.equal(k,"id");assert.equal(v,"me");return this},
        async maybeSingle(){return { data:profile, error:failure ? { message:"intern" } : null }},
      };
    },
  };
  const deps = {
    "@/lib/services/content-access": access,
    "@/lib/supabase/server": { createClient:async()=>db },
    "next/server": { NextResponse:Response },
    "@supabase/supabase-js": { createClient(){calls.push("storage");throw Error("Kein Speicherzugriff erwartet")} },
    crypto:{}, "next/cache":{}, "@/lib/security/safe-fetch":{},
    "./open": {openReviews:async()=>{calls.push("count");return 5}},
  };
  return {
    calls, db,
    upload:()=>localModule("app/api/content-helper/upload/route.ts",deps).POST({
      async formData(){calls.push("body");return null},
    }),
    submit:()=>localModule("app/portal/services/content-helper/actions.ts",deps)
      .submitContent({kind:"image",video_storage_path:image}),
  };
}
async function during(value, body){
  const before=process.env.ZOE_ADMIN_ONLY;
  try { process.env.ZOE_ADMIN_ONLY=value; await body(); }
  finally {
    if(before===undefined)delete process.env.ZOE_ADMIN_ONLY;
    else process.env.ZOE_ADMIN_ONLY=before;
  }
}
test("Vor Anmeldung kein Zugriff, bei fehlender Freigabe weder Datei lesen noch Anfrage anlegen",async()=>{
  await during("false",async()=>{
    const missing=fixture(creator,{login:false});
    assert.equal((await missing.upload()).status,401);
    assert.equal((await missing.submit()).ok,false);
    assert.deepEqual(missing.calls,[]);
    for (const f of [
      fixture(null),fixture({...creator,status:"inactive"}),fixture({...creator,status:"pending"}),
      fixture({...creator,onboarding_completed:false}),fixture({...creator,id:"andere"}),
      fixture({...creator,role:"unbekannt"}),fixture(creator,{gate:false}),
      fixture(creator,{failure:true}),fixture(creator,{gate:"offline"}),
    ]){
      assert.equal((await f.upload()).status,403);
      assert.equal((await f.submit()).ok,false);
      assert.equal(f.calls.filter(v=>v==="portal_access_ok").length,2);
      assert.ok(f.calls.every(v=>["portal_access_ok","profiles"].includes(v)));
    }
  });
});
test("Bei aktiver Pause nur der freigegebene Admin, auch bei zuvor geöffnetem Formular",async()=>{
  await during("true",async()=>{
    for(const f of [fixture({...creator,role:"admin"},{gate:false}),fixture({...creator,role:"manager"}),fixture(creator)]){
      assert.equal((await f.upload()).status,403);
      assert.equal((await f.submit()).ok,false);
      assert.equal(f.calls[0],"portal_is_allowed_admin");
    }
    const f=fixture({...creator,role:"admin"});
    assert.equal(await access.contentAccess(f.db,"me"),true);
  });
});
test("Aktive Creator, Manager und Admins erreichen die reguläre Eingabeprüfung",async()=>{
  await during("false",async()=>{
    for (const role of ["creator","manager","admin"]){
      const f=fixture({...creator,role});
      assert.equal((await f.upload()).status,400);
      assert.match((await f.submit()).error,/5 offene/);
      assert.deepEqual(f.calls,["portal_access_ok","profiles","body","portal_access_ok","profiles","count"]);
    }
  });
});
