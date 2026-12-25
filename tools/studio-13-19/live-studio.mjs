// Bereich 19 · LIVE Studio · Aura (13–19), 20.12.2026
// Isolierte Vorschau für Spiele und Overlays mit Datenverbindung, inklusive Ausfall.
// Isolation: nur Beispieldaten, keine Netzwerkaufrufe, kein Zugriff auf Streams,
// die erzeugte HTML-Datei enthält keine externen Adressen und kein Skript.
// Statuslogik wie im LIVE-Raster (live-rooms): "Stand unklar" ist nie "niemand live".

export const FRISCH_BIS_S = 120; // Messung bis 2 min alt = aktuell
export const AUSFALL_AB_S = 600; // älter als 10 min oder Fehler = Datenverbindung ausgefallen

// Zustand der Datenquelle. snap = { status: "live"|"ended"|"unknown"|"error", measured_at, viewers_now, diamonds_session, ... }
export function quelleStatus(snap, jetzt = new Date()) {
  if (!snap || !snap.measured_at) return { zustand: "ausfall", grund: "keine Messung vorhanden" };
  if (snap.status === "error") return { zustand: "ausfall", grund: "Quelle meldet Fehler" };
  const alter = (jetzt - new Date(snap.measured_at)) / 1000;
  if (!Number.isFinite(alter)) return { zustand: "ausfall", grund: "Messzeit ung\u00fcltig" };
  if (alter < 0) return { zustand: "ausfall", grund: "Messzeit in der Zukunft (Uhr falsch)" };
  if (snap.status === "live" && (snap.quelle === "simulator" || snap.quelle === "szenario")) {
    return { zustand: "ausfall", grund: "Testquelle meldet LIVE" };
  }
  if (alter > AUSFALL_AB_S) return { zustand: "ausfall", grund: `Messung ${Math.round(alter / 60)} min alt` };
  if (alter > FRISCH_BIS_S) return { zustand: "veraltet", grund: `Messung ${Math.round(alter)} s alt`, alterS: Math.round(alter) };
  if (snap.status === "unknown") return { zustand: "veraltet", grund: "Raumstatus unklar", alterS: Math.round(alter) };
  return { zustand: "aktuell", grund: "ok", alterS: Math.max(0, Math.round(alter)) };
}

// Gruende, mit denen der LIVE-Raster-Dienst (live_raster_sync.py, Signaturweg ueber EulerStream) Verbindungen verweigert.
// Quelle der Namen: euler_grund im Dienst. Nur der Grund wird angezeigt, nie Schluessel oder Adressen.
export const EULER_GRUENDE = Object.freeze({
  sign_key_missing: { zustand: "ausfall", text: "Signaturschluessel fehlt (Dienst darf keine Verbindung aufbauen)" },
  sign_quota_unreadable: { zustand: "ausfall", text: "Kontingentdatei nicht lesbar (aus Sicherheit keine neuen Verbindungen)" },
  sign_quota_exhausted: { zustand: "ausfall", text: "Tageskontingent der Signatur aufgebraucht" },
  sign_quota_unsaved: { zustand: "ausfall", text: "Kontingent konnte nicht gespeichert werden (keine neuen Verbindungen)" },
});

// Ablehnungen der Raumverbindung durch TikTok (Entscheidungen 22./23.12.): Es gilt Stoppregel und Sperre, keine Umgehung, kein zweiter Versuch.
export const SPERR_GRUENDE = Object.freeze({
  sign_or_block: { text: "Signatur oder Sperre: TikTok lehnt die Raumverbindung ab" },
  WebcastBlocked200Error: { text: "TikTok sperrt die Raumverbindung (Webcast blockiert)" },
  tiktok_rejected_200: { text: "TikTok hat die Verbindung abgelehnt (Handshake)" },
  DEVICE_BLOCKED: { text: "TikTok sperrt die Gerätekennung der Verbindung" },
  http_429: { text: "Zu viele Anfragen (429): Pause, kein zweiter Versuch" },
});

// Datenquelle plus Ausfallgrund des Signaturwegs zusammenfuehren. Unbekannter Grund = Ausfall mit neutralem Text, nie "ok".
export function quelleMitGrund(snap, grund, jetzt = new Date()) {
  const q = quelleStatus(snap, jetzt);
  if (!grund) return q;
  const sperre = Object.hasOwn(SPERR_GRUENDE, grund);
  const g = Object.hasOwn(EULER_GRUENDE, grund) ? EULER_GRUENDE[grund] : sperre ? SPERR_GRUENDE[grund] : { text: "Raumverbindung meldet einen unbekannten Grund" };
  // Sperren und Ablehnungen sind nie ein Grund fuer einen automatischen Ausweichweg: Hinweis steht immer dabei
  return { zustand: "ausfall", grund: sperre ? `${g.text}. Keine Umgehung, Entscheidung bei Nesip.` : g.text, ursache: Object.hasOwn(EULER_GRUENDE, grund) || sperre ? grund : "unbekannt", sperre };
}
// Beispiel-Spiele (eigene, rein anzeigend). Jedes liest nur Felder aus snap.
export const SPIELE = [
  { id: "ziel", name: "Münzen-Ziel", feld: "muenzen_session", ziel: 5000, einheit: "Münzen" },
  { id: "zuschauer", name: "Gäste-Marke", feld: "beitritte", ziel: 100, einheit: "Beitritte" },
];

// Snapshot aus Events im Format von ereignis.py (simulator.py). Nur Summen, nichts wird erfunden.
// geschenk: muenzen_einzeln * anzahl; beitritt: verschiedene user_id.
export function snapAusEvents(events, measuredAt) {
  let muenzen = 0;
  const gaeste = new Set();
  for (const e of events ?? []) {
    if (e?.typ === "geschenk") muenzen += (Number(e.muenzen_einzeln) || 0) * (Number(e.anzahl) || 1);
    else if (e?.typ === "beitritt" && e.user_id) gaeste.add(String(e.user_id));
  }
  return { status: "live", measured_at: measuredAt, muenzen_session: muenzen, beitritte: gaeste.size };
}

// Was das Overlay zeigt. Bei Ausfall/veraltet: kein erfundener Wert, klarer Hinweis.
export function overlayDaten(spiel, snap, jetzt = new Date()) {
  const q = quelleStatus(snap, jetzt);
  const wert = snap && Number.isFinite(snap[spiel.feld]) ? snap[spiel.feld] : null;
  const zeigeWert = q.zustand !== "ausfall" && wert !== null;
  return {
    spiel: spiel.id,
    titel: spiel.name,
    quelle: q,
    wert: zeigeWert ? wert : null,
    prozent: zeigeWert ? Math.min(100, Math.round((wert / spiel.ziel) * 100)) : null,
    beschriftung: zeigeWert ? `${wert} / ${spiel.ziel} ${spiel.einheit}` : "Daten nicht verfügbar",
    hinweis: q.zustand === "aktuell" ? null : q.zustand === "veraltet" ? `Stand unklar: ${q.grund}` : `Datenverbindung ausgefallen: ${q.grund}`,
  };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Eine selbständige HTML-Seite: drei Szenarien nebeneinander. Kein Skript, keine externen Adressen.
export function baueVorschauHtml(szenarien, jetzt = new Date()) {
  const karten = szenarien.map((s) => {
    const spiele = SPIELE.map((sp) => overlayDaten(sp, s.snap, jetzt)).map((o) => `
      <div class="spiel ${esc(o.quelle.zustand)}">
        <div class="titel">${esc(o.titel)}</div>
        <div class="balken"><div class="fuell" style="width:${o.prozent ?? 0}%"></div></div>
        <div class="text">${esc(o.beschriftung)}</div>
        ${o.hinweis ? `<div class="hinweis">${esc(o.hinweis)}</div>` : ""}
      </div>`).join("");
    const q = quelleStatus(s.snap, jetzt);
    return `<section class="karte"><h2>${esc(s.name)}</h2><p class="q ${esc(q.zustand)}">Datenquelle: ${esc(q.zustand)} (${esc(q.grund)})</p>${spiele}</section>`;
  }).join("");
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LIVE Studio Vorschau (isoliert, Beispieldaten)</title>
<style>
body{font-family:system-ui,sans-serif;background:#111;color:#fff;margin:0;padding:12px}
.banner{background:#7C3AED;padding:8px 12px;border-radius:8px;margin-bottom:12px;font-size:14px}
.raster{display:flex;flex-wrap:wrap;gap:12px}.karte{flex:1 1 260px;background:#1c1c24;border-radius:12px;padding:12px}
.spiel{margin:10px 0;padding:8px;border-radius:8px;background:#26262f}.spiel.veraltet{opacity:.7}.spiel.ausfall{opacity:.45}
.balken{height:10px;background:#3a3a46;border-radius:5px;overflow:hidden;margin:6px 0}.fuell{height:100%;background:linear-gradient(90deg,#7C3AED,#EC4899)}
.hinweis{color:#FDE68A;font-size:13px}.q.aktuell{color:#86efac}.q.veraltet{color:#FDE68A}.q.ausfall{color:#fca5a5}
</style></head><body>
<div class="banner">Isolierte Vorschau mit Beispieldaten. Keine Verbindung zu einem Stream, keine Netzwerkaufrufe.</div>
<div class="raster">${karten}</div>
</body></html>`;
}

// Standard-Szenarien (fiktive Zahlen), relativ zu "jetzt".
// events: optional, Beispiel-Events aus live-quelle/beispiel_events.json (Simulator). Ohne Events feste Zahlen.
export function beispielSzenarien(jetzt = new Date(), events = null) {
  const vor = (s) => new Date(jetzt.getTime() - s * 1000).toISOString();
  const basis = events ? snapAusEvents(events, null) : { status: "live", beitritte: 42, muenzen_session: 3100 };
  return [
    { name: "Aktuell", snap: { ...basis, measured_at: vor(20) } },
    { name: "Veraltet (4 min)", snap: { ...basis, measured_at: vor(240) } },
    { name: "Ausfall (Quelle meldet Fehler)", snap: { status: "error", measured_at: vor(30) } },
  ];
}
