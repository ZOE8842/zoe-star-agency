import type {DbSnapshot} from './db-snapshot'
export type LiveJob = {key:string, market:'DE', sec_uid:string, room_id:string, handle:string, observedAt:number, since:number}
export function planLiveStart(s:DbSnapshot, options:{now:number,allowed:boolean,budget:number,claimed:Set<string>,excluded:Set<string>}):LiveJob[]
export function confirmedForRoom(s:DbSnapshot,job:LiveJob,answer:unknown,options:{now:number,allowed:boolean,claimed:Set<string>,excluded:Set<string>}): DbSnapshot['checks'][number] | null
