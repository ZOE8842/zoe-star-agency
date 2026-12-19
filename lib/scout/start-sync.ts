// Server-only. No external actions, no writes. Worker enforces idempotency.
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildDbSnapshot, type DbRows } from "./db-snapshot";
import { planLiveStart, type LiveJob } from "./live-start.mjs";

export type StartReply = { state: "ok" | "stopped" | "unavailable", jobs: LiveJob[] };

export function proposedStarts(rows: DbRows, now: number): StartReply {
  const snapshot = buildDbSnapshot("DE", rows, { now, liveMs: 360000 });
  const healthy = rows.health.filter(h => h.service === "scout_feed" && ["DE","ALL"].includes(h.market));
  if (!snapshot.feed.ok || snapshot.feed.at > now || now-snapshot.feed.at >= 360000 ||
      healthy.some(h => h.state !== "ok") || !snapshot.team.ok ||
      snapshot.team.at > now || now-snapshot.team.at >= 4500000) {
    return {state:"stopped", jobs:[]};
  }
  const excluded = new Set<string>();
  const byRoom = new Map<string,string>();
  const handles = new Map<string,string>();
  for (const r of rows.rooms) {
    if (r.market !== "DE" || !r.creator_id) continue;
    const uid = r.creator_id;
    const prev = byRoom.get(r.room_id);
    const name = r.handle.toLowerCase();
    if (prev && prev !== uid) { excluded.add(uid); excluded.add(prev); }
    byRoom.set(r.room_id,uid);
    if (!r.in_master || r.is_team || (handles.has(uid) && handles.get(uid)!==name) ||
        !/^[a-z0-9._]{1,64}$/.test(name) || !/^[0-9]{1,32}$/.test(r.room_id) ||
        !/^[A-Za-z0-9_.-]{1,128}$/.test(uid)) excluded.add(uid);
    handles.set(uid,name);
  }
  const jobs = planLiveStart(snapshot, {now, allowed:true, budget:1000, claimed:new Set<string>(), excluded});
  return {state:"ok",jobs};
}

// Short, exact-count reads. Any missing or truncated result stops the queue.
export async function collectStarts(sb: SupabaseClient): Promise<StartReply> {
  const since = new Date(Date.now()-360000).toISOString();
  const exact = {count:"exact"} as const;
  const [rooms,teamIds,checks,decisions,team,health] = await Promise.all([
    sb.from("live_rooms").select("market,room_id,handle,handle_seen_at,creator_id,started_at,status,status_at,in_master,is_team,source",exact)
      .eq("market","DE").in("source",["scout_feed","room_ws"]).gte("status_at",since).limit(1000),
    sb.from("live_rooms").select("market,creator_id,handle",exact).eq("is_team",true).neq("source","test").limit(1000),
    sb.from("live_eligibility_checks").select("market,creator_id,room_id,result,checked_at",exact).eq("market","DE").gte("checked_at",since).limit(1000),
    sb.from("live_decisions").select("creator_id,state,version,handle,market",exact).limit(5000),
    sb.from("live_team_backstage").select("market,scraped_at,live_now",exact),
    sb.from("live_source_health").select("service,market,state,last_success_at",exact).eq("service","scout_feed")
  ]);
  if ([rooms,teamIds,checks,decisions,team,health].some(r=>r.error || !Array.isArray(r.data) || r.count!==r.data.length))
    return {state:"unavailable",jobs:[]};
  return proposedStarts({rooms:rooms.data,teamIds:teamIds.data,checks:checks.data,decisions:decisions.data,
    team:team.data,health:health.data,metrics:[]} as unknown as DbRows,Date.now());
}
