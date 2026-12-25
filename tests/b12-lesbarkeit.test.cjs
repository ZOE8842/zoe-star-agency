// B12 (TEAMCHECK-2226, mit 02 abgestimmt): eng gefasste 44-px-Klasse für eigenständige Links,
// Service-Karten ohne gleichförmiges Abzeichen.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = p => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");

test("B12: tap-link gilt nur auf schmalen Geräten und nur über die Klasse (außerhalb von @layer, nicht entfernt)", () => {
  const css = read("styles/globals.css");
  assert.match(css, /@media \(max-width: 740px\) \{\n  a\.tap-link, \.tap-link \{\n    min-height: 44px;\n    display: inline-flex;\n    align-items: center;/);
  // Fließtext-Ausnahme bleibt, keine globale Regel für alle Links
  assert.match(css, /p a, li a, span a \{\n    min-height: 0;/);
  assert.doesNotMatch(css, /^\s*a \{\s*min-height: 44px/m);
});

test("B12: Service-Karten zeigen ein Abzeichen nur bei Abweichung", () => {
  const src = read("app/portal/services/page.tsx");
  assert.doesNotMatch(src, /badge: "aktiv"/, "kein gleichförmiges Abzeichen mehr");
  assert.match(src, /badge\?: "neu" \| "pausiert";/);
  assert.match(src, /\{s\.badge && \(/);
  assert.doesNotMatch(src, /text-\[9px\]|text-\[11px\]/, "keine 9/11-px-Texte mehr");
});
