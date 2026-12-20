const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const core=fs.readFileSync(path.join(__dirname,'../vendor/zoe-ui/src/inbox-core.js'),'utf8');
const make=new Function(core+';return zoeInboxEngine;')();
const row={market:'DE',source:'highlights',handle:'anna_test',sec_uid:'uid_test012'};
test('Karten von beiden Teilkonten, gleicher Name mit neuer Schreibweise',()=>{
 const e=make('DE');e.importRows([row,{...row,source:'dardan',handle:'@Anna_test',text:'private'}]);
 assert.equal(e.summary().duplicates,1);assert.deepEqual(e.review(),[]);
 e.importRows([row],'master');
 assert.deepEqual(e.review(),[{market:'DE',sec_uid:row.sec_uid,handle:row.handle,sources:['dardan','highlights'],action:'review_only'}])
});
test('Link ohne ID bleibt separat, Parameter werden verworfen',()=>{
 const e=make('DE');e.add('https://www.tiktok.com/@Anna_Test?_t=secret','dardan');e.importRows([row],'master');
 assert.equal(e.summary().items[0].status,'missing');assert.equal(e.review().length,0);
 assert.ok(!JSON.stringify(e.summary()).includes('secret'))
});
test('Falscher Markt verwirft ganzen Stapel',()=>{
 const e=make('DE');assert.throws(()=>e.importRows([row,{...row,market:'FR'}]));assert.equal(e.summary().received,0)
});
test('Keine Namensverknüpfung zwischen IDs',()=>{
 const e=make('DE');e.importRows([row,{...row,sec_uid:'uid_test002'}]);e.importRows([row],'master');
 assert.equal(e.summary().items.length,2);assert.equal(e.review().length,0)
});
test('Umbenennung mit gleicher ID und bestätigtem Namen',()=>{
 const e=make('DE');e.importRows([row,{...row,handle:'neu'}]);assert.equal(e.summary().items[0].status,'rename');
 e.importRows([{...row,handle:'neu'}],'master');assert.equal(e.review()[0].handle,'neu');
 assert.deepEqual(e.summary().items[0].aliases,['anna_test'])
});
test('Widersprüchliche Masterliste ersetzt gültige Liste nicht',()=>{
 const e=make('DE');e.importRows([row]);e.importRows([row],'master');
 assert.throws(()=>e.importRows([row,{...row,handle:'andere'}],'master'));assert.equal(e.summary().matched,1)
});
test('Ungültige ID, Profil, Quelle und Website gesperrt',()=>{
 const e=make('DE');for(const r of [{sec_uid:123456},{source:'chat'},{handle:'<script>'},{handle:'https://invalid.com/@x'},{handle:'https://tiktok.com/@abc/video/123'}])assert.throws(()=>e.importRows([{...row,...r}]));
 assert.equal(e.summary().received,0)
});
test('Aktualisierter Bestand entfernt veraltete Treffer',()=>{
 const e=make('DE');e.importRows([row]);e.importRows([row],'master');e.importRows([{...row,sec_uid:'another1',handle:'other'}],'master');
 assert.equal(e.summary().items[0].status,'new');assert.equal(e.review().length,0);e.clear();assert.equal(e.summary().master,null)
});
test('50.000 Master-IDs und ein Treffer am Ende',()=>{
 const e=make('FR'),m=Array.from({length:50000},(_,i)=>({market:'FR',sec_uid:'uid_test'+i,handle:'a_'+i}));
 e.importRows(m,'master');e.importRows([{...m.at(-1),source:'dardan'}]);assert.equal(e.review()[0].handle,'a_49999')
});
