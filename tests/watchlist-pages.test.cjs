const {test}=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs')
const src=fs.readFileSync('app/api/sync/live-rooms/watchlist/route.ts','utf8')
const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
async function get(n,mode='ok'){
  let rows=Array.from({length:n},(_,i)=>({id:i+1,supporter_id:'ID'+i,activated_at:'2026-01-01T00:00:00Z'}))
  let calls=0, swapped=false
  const sb={from(name){
    assert.equal(name,'recruit_watchlist')
    return {
      select(cols,opts){assert.equal(cols,'id,supporter_id,activated_at');this.exact=opts?.count==='exact';return this},
      order(k,opt){assert.equal(k,'id');assert.equal(opt.ascending,true);return this},
      eq(k,v){assert.deepEqual([k,v],['active',true]);return this},
      limit(max){return this.range(0,max-1)},
      range(lo,hi){
        calls++
        if(calls>40)throw Error('loop') // 7.1.13: zwei vollstaendige Lesungen
        const count=this.exact && mode!=='unknown'?n+Number(lo>0&&mode==='changed'):null
        if(mode==='missing')return {data:null,count:null,error:{code:'42P01'}}
        if(lo && mode==='gap')return {data:[],count,error:null}
        if(lo && mode==='overlap')lo--
        // 7.1.13 (Codex-P2): nach Seite 1 wird ID 1 deaktiviert und ID n+1 aktiviert, Gesamtzahl gleich
        if(lo && mode==='swap' && !swapped){swapped=true;rows=[...rows.slice(1),{id:n+1,supporter_id:'ID'+n,activated_at:'2026-01-01T00:00:00Z'}]}
        return {data:rows.slice(lo,Math.min(lo+399,hi+1)),count,error:null}
      }
    }
  }}
  const deps={'next/server':{NextResponse:{json:(body,opts)=>({status:opts?.status||200,body})}},
    '@sentry/nextjs':{captureException(){}},'@supabase/supabase-js':{createClient:()=>sb},
    '@/lib/security/sync-auth':{checkLiveSyncAuth:()=>mode==='denied'?{status:401}:null},
    '@/lib/live/data':{isMissingRelation:e=>e.code==='42P01'}}
  const mod={}
  new Function('exports','require','process',js)(mod,k=>deps[k],{env:{}})
  return {...await mod.GET({}),calls}
}
for(const n of [0,14,1001,5000])test('watchlist returns all '+n+' rows under server page cap',async()=>{
  const {status,body}=await get(n)
  assert.equal(status,200)
  assert.equal(body.count,n)
  assert.equal(body.items.length,n)
  if(n)assert.equal(body.items.at(-1).id,n)
})
for(const mode of ['unknown','changed','gap','overlap','swap'])test('no partial watchlist on '+mode,async()=>{
  const r=await get(1001,mode)
  assert.equal(r.status,500)
  assert.equal(r.body.items,undefined)
})
test('over limit rejected on first page',async()=>{
  const r=await get(5001)
  assert.equal(r.status,507)
  assert.equal(r.calls,1)
})
test('migration missing and authorization retained',async()=>{
  assert.equal((await get(0,'missing')).status,503)
  assert.deepEqual(await get(0,'denied'),{status:401,calls:0})
})
