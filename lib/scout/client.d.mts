// Einbau-Anpassung: Typen aus ./types statt ./ZoeOverlay (sonst unveraendert)
import type {ZoeAdapter} from './types'
export function makeClient(query:ZoeAdapter['query'],decide?:ZoeAdapter['decide'],interval?:number):ZoeAdapter
