// Optional local reader for the Haupt-PC. Use only a trusted, fixed server path.
import {createReadStream} from 'node:fs'
import {createInterface} from 'node:readline'
function time(v){
 if(Number.isSafeInteger(v)&&v>1e12)return v
 if(typeof v==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v)))return Date.parse(v)
 throw Error('Zeitformat prüfen')
}
export async function readSightings(files,normalize=row=>row){
 const newest=new Map()
 for(const path of files){
  const input=createReadStream(path,{encoding:'utf8'})
  const lines=createInterface({input,crlfDelay:Infinity})
  try{
   for await (const line of lines){
    if(!line.trim())continue
    const raw=normalize(JSON.parse(line.replace(/^\uFEFF/,'')))
    if(raw==null)continue
    const {sec_uid,room_id,market}=raw
    if(!['DE','FR'].includes(market)||typeof sec_uid!=='string'||!sec_uid.trim()||typeof room_id!=='string'||!room_id.trim()||typeof raw.live!=='boolean')throw Error('Feed-Zuordnung prüfen')
    const at=time(raw.at)
    const row={sec_uid,room_id,market,at,source:'feed',live:raw.live,eyes:raw.eyes??null,
      start:raw.start==null?null:time(raw.start),diamonds:raw.diamonds??null,likes:raw.likes??null,views:raw.views??null}
    const k=JSON.stringify([market,sec_uid]),old=newest.get(k)
    if(!old||at>old.at)newest.set(k,row)
    else if(at===old.at&&(old.room_id!==room_id||!row.live))old.live=false
   }
  }finally{lines.close();input.destroy()}
 }
 return [...newest.values()]
}
