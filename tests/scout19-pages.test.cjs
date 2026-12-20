// Node 24, no credentials. Resolve the project's two TS import conventions.
const { registerHooks } = require("node:module");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const hooks = registerHooks({
  resolve(s, context, next) {
    if (context.parentURL?.endsWith(".ts")) {
      if (s.startsWith("@/")) s = pathToFileURL(resolve(__dirname, "..", s.slice(2) + ".ts")).href;
      else if (s.startsWith(".") && !s.endsWith(".ts")) s += ".ts";
    }
    return next(s, context);
  },
});
const { readPages } = require("../lib/live/paged.ts");
const { loadLiveData, buildBoard, selectInput } = require("../lib/live/data.ts");
const { select } = require("../lib/live/selection.ts");
hooks.deregister();

const now = Date.parse("2026-12-20T18:35:00Z");
const stamp = new Date(now).toISOString();
const earlier = new Date(now - 60_000).toISOString();

test("Serverseitig kleinere Seiten bis zum echten Ende, auch bei 50.000 IDs", async () => {
  const size = 50_000, calls = [];
  const out = await readPages(async (from, to) => {
    calls.push(from);
    const n = Math.min(537, to - from + 1, size - from);
    const data = Array.from({length:n}, (_, i) => ({ id: String(from + i) }));
    return { data, error: null, count:size };
  }, ["id"]);
  assert.equal(out.error, null);
  assert.equal(out.data.length, size);
  assert.equal(out.data.at(-1).id, "49999");
  assert.equal(calls.length, Math.ceil(size / 537));
});

test("Leerer und exakter Seitenabschluss benötigen keine weitere Anfrage", async () => {
  for (const n of [0, 1000, 2000]) {
    const rows = Array.from({length:n}, (_, i) => ({ id: String(i) }));
    let calls = 0;
    const out = await readPages(async (from, to) => {
      calls++;
      return { data:rows.slice(from, to + 1), error:null, count:n };
    }, ["id"]);
    assert.deepEqual(out.data,rows);
    assert.equal(calls, Math.max(1, n / 1000));
  }
});

test("Keine Teilantwort bei fehlender Gesamtzahl, Dopplung, Lücke, Drift oder Netzfehler", async () => {
  const page = { data:[{ id:"a" }], count:2, error:null };
  const b = { ...page, data:[{ id:"b" }] };
  for (const bad of [page, { ...b,count:null }, { ...b,count:3 }, { ...b,data:[] },
    { ...b, data:[{}] }, { ...b,data:[{id:"b"},{id:"c"}] }, null]) {
    const out = await readPages(async from => {
      if (from && !bad) throw new Error("transport");
      return from ? bad : page;
    }, ["id"]);
    assert.equal(out.data,null);
    assert.equal(out.error.code,"incomplete_read");
  }
  const gone = await readPages(async () => ({ data:null, count:null, error:{code:"42P01"} }),["id"]);
  assert.equal(gone.error.code,"42P01");
});

function room(creator_id,room_id,extra = {}) {
  return {creator_id, room_id, handle:creator_id, status:"live", market:"DE",
    first_seen_at:earlier, status_at:stamp, started_at:earlier, in_master:true, is_team:false,
    source:"scout_feed", ...extra};
}
function example() {
  const rooms = [
    room("aa","01"), room("bb","02"), room("cc","03"), room("dd","04"), room("ee","05"),
    room("aa","08",{market:"FR",is_team:true,source:"backstage"}),
    room("other","06",{market:"FR",is_team:true,source:"backstage"}),
    room("extra","07",{market:"FR",is_team:true,source:"backstage"}),
    room("dd","09",{market:"FR",is_team:true,source:"test"}),
  ];
  return {
    live_rooms:rooms,
    live_eligibility_checks:rooms.slice(0,5).map(({creator_id,room_id},id) => ({
      id, market:"DE",creator_id,room_id,checked_at:stamp,source:"agent",result:"eligible",
    })),
    live_decisions:[["aa","withdrawn"],["bb","green"],["cc","red"],["dd","withdrawn"]]
      .map(([creator_id,state])=>({creator_id,market:"DE",state,version:4})),
    live_room_events:["g1a","g2b","g3c","g4d"].map((event_id,i) => ({
      market:"DE",event_id,occurred_at:stamp,supporter_marked:i!==1,room_id:"04",
    })),
    live_source_health:[{service:"scout_feed",state:"ok",last_success_at:stamp,market:"DE",reported_at:stamp}],
  };
}

// A thenable query with all filters, projection, exact count, ordering and a hard response cap.
function db(tables,failTable,cap = 2){
  return {
    from(table) {
      let rows = [...(tables[table] || [])], columns, opts, bounds, order = [];
      return {
        select(s,o={}){columns=s.split(",");opts=o;return this},
        eq(k,v){rows=rows.filter(r=>r[k]===v);return this},
        neq(k,v){rows=rows.filter(r=>r[k]!==v);return this},
        gte(k,v){rows=rows.filter(r=>r[k]>=v);return this},
        in(k,v){rows=rows.filter(r=>v.includes(r[k]));return this},
        is(k,v){return this.eq(k,v)},
        order(k,{ascending=true}={}){order.push([k,ascending]);return this},
        range(a,b){bounds=[a,b];return this},
        limit(n){bounds=[0,n-1];return this},
        maybeSingle(){return Promise.resolve({error:null,data:null})},
        then(ok){
          const [a,b]=bounds || [0,cap-1];
          if(a && failTable===table)return ok({error:{code:"read_error"},data:null,count:null});
          rows.sort((x,y)=>{
            for(const [k,asc] of order)if(x[k]!==y[k]) return (x[k]<y[k]?-1:1)*(asc?1:-1);
            return 0;
          });
          const data=rows.slice(a,Math.min(a+cap,b+1)).map(r=>Object.fromEntries(columns.map(k=>[k,r[k]])));
          return ok({data,error:null,count:opts.count==="exact"?rows.length:null});
        }
      };
    }
  };
}

test("Späte Seiten enthalten sperrende Team-IDs, Entscheidungen, gültige Checks und markierte Ereignisse",async()=>{
  const data=await loadLiveData(db(example()),now);
  assert.equal(data.problem,null);
  assert.equal(data.rooms.length,5);
  assert.equal(data.events.length,3);
  assert.equal(data.checks.length,5);
  assert.equal(data.roster.get("aa"),"FR");
  assert(!data.roster.has("dd"));
  assert(data.blocked.has("cc"));
  assert(data.decided.has("bb"));
  const board=buildBoard(data,now);
  assert.deepEqual(board.scout.map(x=>x.creatorKey),["dd","ee"]);
  assert.equal(board.scout[0].expectedVersion,4);
  data.health[0].state="blocked";
  assert.deepEqual(buildBoard(data,now).scout,[]);
});
test("Fehler ab Seite zwei sperren das Raster statt gesperrte Personen erneut zu zeigen",async()=>{
  for(const name of ["live_rooms","live_eligibility_checks","live_decisions","live_room_events"]){
    const data=await loadLiveData(db(example(),name),now);
    assert.equal(data.problem,"read_failed",name);
    assert.deepEqual(data.rooms,[]);
  }
});
test("Alter Raum und anderer Markt vererben kein Mastermerkmal an den aktuellen Raum",async()=>{
  const t=example();
  for(const r of t.live_rooms.filter(r=>r.creator_id==="dd"||r.creator_id==="ee"))r.in_master=false;
  t.live_rooms.push(room("dd","11",{status_at:earlier}),room("ee","12",{market:"FR"}));
  const data=await loadLiveData(db(t),now);
  assert.equal(data.problem,null);
  assert.equal(selectInput(data,"FR",now).master.has("ee"),true);
  assert.deepEqual(select(selectInput(data,"DE",now)).scout,[]);
});

test("1.201 frische eindeutige Räume inklusive letzter Seite bei 1.000er Antwortgrenze", async () => {
  const size=1201;
  const rooms=Array.from({length:size}, (_,i) => room("creator_"+i,String(i+10000),{diamonds_session:i}));
  const data=await loadLiveData(db({
    live_rooms:rooms,
    live_source_health:example().live_source_health,
    live_eligibility_checks:rooms.map(({creator_id,room_id},id)=>({
      id,market:"DE",creator_id,room_id,checked_at:stamp,source:"agent",result:"eligible",
    })),
  },null,1000),now);
  const out=buildBoard(data,now).scout;
  assert.equal(out.length,size);
  assert.equal(out[0].creatorKey,"creator_1200");
  assert.equal(new Set(out.map(r=>r.creatorKey)).size,size);
});

test("Außerhalb des Scoutings kann der Leser die abgelaufenen Prüfungen auslassen", async () => {
  const t=example();
  t.live_eligibility_checks.push({id:12,market:"DE",creator_id:"old",room_id:"100",source:"agent",
    result:"eligible",checked_at:new Date(now-300001).toISOString()});
  const all=await loadLiveData(db(t),now);
  const active=await loadLiveData(db(t),now,{teamMarket:"DE",recruiting:false});
  assert.equal(all.checks.length,6);
  assert.equal(active.checks.length,5);
  assert.deepEqual(buildBoard(active,now).scout,buildBoard(all,now).scout);
});
