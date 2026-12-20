// Scout 1.9 (03): Abschlusspruefung nur mit eigenem Schluessel ZOE_SCOUT_INTENT_KEY.
// Fehlt er oder ist er zu kurz, gibt es kein Ticket und keine Annahme (fail-closed),
// auch wenn LIVE_SYNC_BEARER gesetzt ist. Keine echten Schluessel, nur Zufallswerte.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {randomBytes} = require('node:crypto');
const {issueTake, readTake} = require('../lib/zoe-ui/scout-session.ts');

const scope = ['00000000-0000-4000-8000-0000000000a1', 'DE', 'secX', '0', 'a'.repeat(64)];
const now = Date.parse('2026-12-20T14:00:00Z');

function mitUmgebung(werte, fn) {
  const alt = {k: process.env.ZOE_SCOUT_INTENT_KEY, b: process.env.LIVE_SYNC_BEARER};
  for (const [k, v] of Object.entries(werte)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  try { return fn(); } finally {
    alt.k === undefined ? delete process.env.ZOE_SCOUT_INTENT_KEY : (process.env.ZOE_SCOUT_INTENT_KEY = alt.k);
    alt.b === undefined ? delete process.env.LIVE_SYNC_BEARER : (process.env.LIVE_SYNC_BEARER = alt.b);
  }
}

test('ohne eigenen Schluessel kein Ticket, auch mit LIVE_SYNC_BEARER', () => {
  mitUmgebung({ZOE_SCOUT_INTENT_KEY: undefined, LIVE_SYNC_BEARER: randomBytes(32).toString('hex')}, () => {
    assert.equal(issueTake(scope, now), null);
  });
});

test('zu kurzer Schluessel gilt als fehlend', () => {
  mitUmgebung({ZOE_SCOUT_INTENT_KEY: 'kurz'}, () => assert.equal(issueTake(scope, now), null));
});

test('Ticket mit Schluessel gueltig, nach Wegfall des Schluessels nicht mehr', () => {
  const key = randomBytes(32).toString('hex');
  const t = mitUmgebung({ZOE_SCOUT_INTENT_KEY: key}, () => issueTake(scope, now));
  assert.match(t, /^[0-9]{13}\.[a-f0-9]{64}$/);
  mitUmgebung({ZOE_SCOUT_INTENT_KEY: key}, () => assert.equal(readTake(scope, t, now + 1000), now));
  mitUmgebung({ZOE_SCOUT_INTENT_KEY: undefined, LIVE_SYNC_BEARER: key}, () => assert.equal(readTake(scope, t, now + 1000), null));
  // nach 60 s abgelaufen, anderer Umfang ungueltig
  mitUmgebung({ZOE_SCOUT_INTENT_KEY: key}, () => {
    assert.equal(readTake(scope, t, now + 60_001), null);
    assert.equal(readTake([...scope.slice(0, 3), '1', scope[4]], t, now + 1000), null);
  });
});
