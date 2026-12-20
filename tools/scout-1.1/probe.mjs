// Einbau-Anpassung: scout.mjs aus lib/scout (sonst unveraendert). Nur lokales Pruefwerkzeug, nicht Teil der Web-App.
// Local, aggregate-only diagnostic. No external requests or writes.
import {readFile} from 'node:fs/promises'
import {readSightings} from './feed.mjs'
import {createScout} from '../../lib/scout/scout.mjs'
export async function probe(snapshotPath,files,clock=Date.now){
 const snapshot=JSON.parse(await readFile(snapshotPath,'utf8'))
 const rooms=await readSightings(files)
 snapshot.rooms=[...snapshot.rooms.filter(r=>r.source==='backstage'),...rooms]
 const local=createScout({requireAdmin:async()=>({id:'local-file-check',isAllowedAdmin:true}),load:async()=>snapshot,clock})
 const r=await local.query({market:snapshot.market,view:'live'})
 return {market:snapshot.market,sourceOK:r.sourceOK,asOf:r.summary.asOf,counts:r.counts}
}
