// Einbau-Anpassung: Typen aus ./types statt ./ZoeOverlay (sonst unveraendert)
import type {ZoeAdapter,Response} from './types'
type Market='DE'|'FR'
type Key={sec_uid:string}
type Timed=Key & {at:number;market:Market}
type Status='active'|'mine'|'off'
type Metrics={eyes?:number;diamonds?:number;likes?:number;views?:number;minutes?:number}
type Health={ok:boolean;at:number}
type Room=Timed & Metrics & {
 source:'feed'|'backstage'; live:boolean; room_id?:string; start?:number
 watch?:{marked:boolean;handle:string;gift?:{final:boolean;recipient:string;room_id:string;diamonds:number;name:string}}
}
// ZOE-Patch S5: feed.skipped (uebersprungene Feed-Zeilen), feed.state (Quellenzustand),
// scope (ehrliche Beschriftung des Profil-Umfangs, z. B. "gesichtet in den letzten 6 h")
type FeedState='ok'|'outside_window'|'paused'|'failure'|'unknown'
// ZOE-Patch S6: Pruefung raumbezogen (Pruefdienst, wie bisher) oder je Creator
// (Masterliste + Statusdatei, ohne Raum, ohne 5-min-Grenze). Juengste Pruefung je Creator zaehlt.
export type CheckSource='master'|'talentsuche'|'pruefdienst'
type Check=Timed & {free:boolean|null;source?:CheckSource} &
 ({scope?:'room';room_id:string}|{scope:'creator';room_id?:undefined})
export type Snapshot={
 market:Market; complete:boolean; scope?:string
 feed:Health & {skipped?:number;state?:FeedState};team:Health & {summary?:Partial<Omit<Response['summary'],'asOf'>>};
 profiles:Array<Key & {market:Market;handle:string;active:boolean;own:boolean;avatar?:string;days?:number;sessions?:number;league?:string;history?:Array<{at:number;diamonds?:number;minutes?:number}>}>
 rooms:Room[]; checks:Check[]
 decisions:Array<Key & {version:number;state:Status}>
}
export type TTL={liveMs:number;checkMs:number;feedMs:number;teamMs:number;freeMs:number}
export const defaults:Readonly<TTL>
export function createScout(hooks:{
 requireAdmin:()=>Promise<{id:string;isAllowedAdmin:boolean}|null>
 load:(context:{actor:string;market:Market})=>Promise<Snapshot>
 commit?:(request:Key & {actor:string;room_id:string|null;requestedAt:number;market:Market;version:number;state:Status})=>Promise<{previous:Status;revision:number}>
 clock?:()=>number; ttl?:Partial<TTL>
}):Pick<ZoeAdapter,'query'|'decide'>
