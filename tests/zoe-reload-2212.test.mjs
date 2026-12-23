// 2212 · Aktualisieren-Knopf neben Hell/Dunkel und Flaggen (zoe.js und scout-1.1.js)
// Aufruf aus dem Projektstamm: node --test tests/zoe-reload-2212.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

for (const f of ['vendor/zoe-ui/src/ui.js', 'vendor/scout-1.1/src/ui.js']) {
  test(f + ': Knopf direkt hinter Hell/Dunkel, sofortiger Abruf ohne Parallelabruf', () => {
    const s = read(f)
    assert.match(s, /\$\{marketSwitch\(market\)[^`]*?\$\{appearanceButton\(\)\}\$\{icon\('reload','RefreshCw','Jetzt aktualisieren'/)
    assert.ok(s.includes("if(a==='reload'){if(!busy)refresh(true);return}"))
    assert.match(s, /const now=\+\+token;\n busy=true;markBusy\(true\);/)
    assert.ok(s.includes('}catch(e){if(token!==now)return;busy=false;markBusy(false);'))
  })
}
test('gebaute Bundles enthalten den Knopf', () => {
  for (const f of ['public/zoe-ui/zoe.js', 'public/zoe-ui/scout-1.1.js']) assert.ok(read(f).includes("'Jetzt aktualisieren'"), f)
})
