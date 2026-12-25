// A1-Folge: Nachbildung der Keyset-Abfragen (nachSchluessel in lib/live/paged.ts) fuer bestehende
// Test-Fakes, die bisher nur range/count kannten. ops = aufgezeichnete Aufrufe [methode, args].
// Ohne order oder mit range bleibt alles wie bisher. Fehlt der Schluessel "id", bekommt jede Zeile eine
// feste, gleich lange Test-ID nach ihrer Position (gleiche Sortierung wie in der Datenbank).
function keyset(rows, ops) {
  if (!Array.isArray(rows) || ops.some((o) => o[0] === 'range')) return rows
  const order = ops.find((o) => o[0] === 'order')?.[1]?.[0]
  if (!order) return rows
  const gt = ops.find((o) => o[0] === 'gt')
  const lim = ops.find((o) => o[0] === 'limit')?.[1]?.[0]
  let r = rows.map((x, i) => (x && typeof x === 'object' && x[order] == null && order === 'id' ? {...x, id: 't' + String(i).padStart(8, '0')} : x))
  const s = (v) => String(v)
  r = [...r].sort((a, b) => (s(a[order]) < s(b[order]) ? -1 : s(a[order]) > s(b[order]) ? 1 : 0))
  if (gt) r = r.filter((x) => s(x[gt[1][0]]) > s(gt[1][1]))
  if (typeof lim === 'number') r = r.slice(0, lim)
  return r
}
module.exports = {keyset}
