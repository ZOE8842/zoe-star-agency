// Isolierter Client-Wrapper. Kein Browserkonto, keine Datenbank, kein Netz.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const fileName = 'components/zoe-ui/ZoeOverlay.tsx'
const js = ts.transpileModule(fs.readFileSync(fileName, 'utf8'), {
  fileName, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText

test('Marktansage bleibt bei Seitenwechseln getrennt von Next und reicht die Auswahl einmal weiter', () => {
  const changes = []
  let effect, options
  const jsx = (type, props) => ({ type, props })
  const modules = {
    react: { useRef: () => ({current: null}), useEffect: fn => {effect = fn}, useState: () => ['ready', () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'next/script': { __esModule: true, default: 'script' }
  }
  const doc = { documentElement: { dataset: {} } }
  const win = { dispatchEvent() {}, ZoeUI: {mount(el, adapter, opts) { options = opts; return {destroy() {}} }} }
  const api = {}
  new Function('require','exports','window','document',js)(n=>modules[n],api,win,doc)
  const elements = api.ZoeOverlay({ adapter: {}, market: 'DE', onMarket: m => changes.push(m) }).props.children
  const status = elements.find(e=>e?.props?.role==='status').props
  assert.equal(status['aria-live'], 'polite')
  assert.equal(status['aria-atomic'], 'true')
  const region = status.ref.current = {textContent:'alt'}
  elements.find(e=>e?.props?.['data-zoe-overlay']!==undefined).props.ref.current = {}
  elements.find(e=>e?.type==='script').props.onLoad()
  const destroy = effect()
  assert.equal(region.textContent,'')
  options.onMarket('FR')
  assert.equal(region.textContent,'Frankreich ausgewählt')
  options.onMarket('DE')
  assert.equal(region.textContent,'Deutschland ausgewählt')
  assert.deepEqual(changes, ['FR','DE'])
  destroy()
})
