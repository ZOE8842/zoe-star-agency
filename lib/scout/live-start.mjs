// Server-only. Input is a normalized Scout snapshot. Times are UTC epoch ms.
// Pure planning. No calls, no persistence, no fallback to handles as identity.
const id = x => typeof x === 'string' && x.length > 0 && x.length<=256 && !/\s/.test(x)
const time = t => Number.isSafeInteger(t) && t>0
const fresh = (t,now,ms) => time(t) && t<=now && now-t<ms
const handle = h => typeof h==='string' && /^[a-z0-9._]{1,64}$/i.test(h)
function latest(items, market) {
  const index = new Map()
  for (const x of items) {
    if (x?.market!==market || !id(x.sec_uid)) continue
    const old=index.get(x.sec_uid)
    if (!time(x.at) || old===null) {index.set(x.sec_uid,null); continue}
    if (!old || x.at>old.at) index.set(x.sec_uid,x)
    else if (old.at===x.at && (old.room_id!==x.room_id || old.live!==x.live ||
      old.start!==x.start || old.source!==x.source || old.free!==x.free)) {
      index.set(x.sec_uid,{at:x.at,conflict:true})
    }
  }
  return index
}
function decisionIndex(list) {
  const map=new Map()
  for (const d of list) {
    if (!id(d?.sec_uid) || map.has(d.sec_uid) || !['active','off','mine'].includes(d.state)) return null
    map.set(d.sec_uid,d.state)
  }
  return map
}
export function planLiveStart(s, options={}) {
  const {now,budget,allowed,claimed,excluded}=options
  if (allowed!==true || !time(now) || !Number.isSafeInteger(budget) || budget<1 ||
      !(claimed instanceof Set) || !(excluded instanceof Set) || s?.market!=='DE' ||
      s.complete!==true || s.feed?.ok!==true || !fresh(s.feed.at,now,360000) ||
      ![s.rooms,s.profiles,s.decisions,s.checks].every(Array.isArray)) return []
  const decisions=decisionIndex(s.decisions)
  if (!decisions) return []
  const rooms=latest(s.rooms,s.market), checks=latest(s.checks,s.market)
  const ids=new Set(),names=new Set(),ambiguous=new Set()
  for (const p of s.profiles) {
    if (!id(p?.sec_uid) || ids.has(p.sec_uid)) return []
    ids.add(p.sec_uid)
    if (!handle(p.handle)) continue
    const name=p.handle.toLowerCase()
    if (names.has(name)) ambiguous.add(name)
    names.add(name)
  }
  const jobs=[]
  for (const p of s.profiles) {
    const uid=p.sec_uid,room=rooms.get(uid),c=checks.get(uid)
    if (p.market!==s.market || p.active!==true || p.own!==false || !handle(p.handle) ||
        ambiguous.has(p.handle.toLowerCase()) || excluded.has(uid) ||
        (decisions.get(uid)??'active')!=='active') continue
    if (!room || room.live!==true || room.source!=='feed' || !id(room.room_id) ||
        !fresh(room.at,now,360000) || (room.start!=null && (!time(room.start)||room.start>room.at))) continue
    const key=JSON.stringify(['live-start',p.market,uid,room.room_id])
    if (claimed.has(key)) continue
    const since=room.start??room.at
    if (c===null || c?.conflict || c?.at>now) continue
    if (c && c.room_id===room.room_id && c.at>=since && fresh(c.at,now,300000) &&
        typeof c.free==='boolean') continue
    jobs.push({key,market:p.market,sec_uid:uid,room_id:room.room_id,handle:p.handle,
      observedAt:room.at,since})
  }
  return jobs.sort((a,b)=>a.observedAt-b.observedAt || a.key.localeCompare(b.key)).slice(0,budget)
}

// Re-read the current snapshot before accepting any response. The local room
// is a correlation key, not an assertion that TikTok checked that room.
export function confirmedForRoom(s,job,answer,options={}) {
  const {now,claimed}=options
  if (!job || !answer || !(claimed instanceof Set) || !claimed.has(job.key) ||
      !time(job.observedAt) || !time(job.since) || !time(now) ||
      answer.market!==job.market || answer.sec_uid!==job.sec_uid || answer.key!==job.key ||
      answer.at<Math.max(job.since,job.observedAt) || !fresh(answer.at,now,300000) ||
      typeof answer.free!=='boolean') return null
  const current=planLiveStart(s,{...options,budget:Number.MAX_SAFE_INTEGER,claimed:new Set()})
      .find(x=>x.key===job.key)
  if (!current || current.handle!==job.handle || current.sec_uid!==job.sec_uid ||
      current.room_id!==job.room_id || current.observedAt<job.observedAt) return null
  const room=latest(s.rooms,job.market).get(job.sec_uid)
  const check=latest(s.checks,job.market).get(job.sec_uid)
  if ((room.start!=null && room.start>answer.at) || (check && check.at>=answer.at)) return null
  return {market:job.market,sec_uid:job.sec_uid,room_id:job.room_id,at:answer.at,free:answer.free}
}
