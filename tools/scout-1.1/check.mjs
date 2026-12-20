import {probe} from './probe.mjs'
const [snapshot,...files]=process.argv.slice(2)
try{
 if(!snapshot||!files.length)throw Error()
 console.log(JSON.stringify(await probe(snapshot,files)))
}catch{console.error('Prüfung fehlgeschlagen. Snapshot, Feed-Format und Zeitstempel prüfen.');process.exitCode=1}
