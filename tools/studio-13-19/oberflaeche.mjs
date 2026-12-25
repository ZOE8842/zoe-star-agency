// Oberfläche 13/15/17/18/19 · lokale Vorschau (Aura 13–19, 25.12.2026)
// Eine selbständige HTML-Seite aus den vorhandenen Ergebnissen: Cloe (Web gegen Samsung), Studio (Testexport), Geräte (mit
// Kennzeichnung veraltet), Forschung (mit Aussagegrenze), LIVE Studio (Datenquelle und Ausfall).
// Kein Skript, keine externen Adressen, nur Anzeige. Dient der Web-App-Integration (00) als Vorlage für Inhalte und Texte.

import { iphoneAnsicht } from "./cloe.mjs";
import { overlayDaten, quelleMitGrund, SPIELE } from "./live-studio.mjs";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const badge = (art, text) => `<span class="b ${esc(art)}">${esc(text)}</span>`;

function cloeAbschnitt(hb, jetzt) {
  const s = iphoneAnsicht(hb, jetzt);
  const v = s.verbindung;
  const art = v.zustand === "verbunden" ? "ok" : v.zustand === "verzoegert" ? "warn" : "aus";
  const web = s.web.map((a) => `<tr><td>${esc(a.name)}</td><td>${a.erlaubt ? badge("ok", "möglich") : badge("aus", "gesperrt")}</td><td>${esc(a.grund ?? "")}</td></tr>`).join("");
  const nativ = s.nativ.map((a) => `<tr><td>${esc(a.name)}</td><td>${badge("neutral", "nur am Samsung")}</td><td>${esc(a.hinweis ?? "")}</td></tr>`).join("");
  const warn = (v.warnungen ?? []).map((w) => `<p class="hinweis">${esc(w)}</p>`).join("");
  return `<section><h2>Cloe</h2><p>Verbindung: ${badge(art, v.zustand)} <small>${esc(v.grund)}</small></p>${warn}
  <p class="hinweis">Das iPhone stellt nur Anfragen. „Ausgeführt“ meldet allein das Gerät. Keine Fernsteuerung.</p>
  <table><tr><th>Im Web</th><th>Zustand</th><th>Grund</th></tr>${web}${nativ}</table></section>`;
}

function studioAbschnitt(export_) {
  const zeile = (name, r) => r ? `<tr><td>${esc(name)}</td><td>${r.status === "ok" ? badge("ok", "ok") : badge("aus", "Abbruch")}</td><td>${esc(r.grund ?? `Ton ${r.pegelDb} dB, ${Math.round((r.bytes ?? 0) / 1024)} KB`)}</td></tr>` : "";
  return `<section><h2>Studio</h2><p class="hinweis">Originalmotive bleiben unverändert (Prüfsumme). Ohne Ton und über der Speichergrenze (20 MB) wird nicht exportiert.</p>
  <table><tr><th>Testexport</th><th>Ergebnis</th><th>Detail</th></tr>${zeile("Mit Ton", export_?.mitTon)}${zeile("Ohne Ton", export_?.ohneTon)}</table></section>`;
}

function geraeteAbschnitt(u) {
  const ds = u.datenstand;
  const banner = ds ? `<p class="${ds.veraltet ? "alarm" : "hinweis"}">${esc(ds.text)}</p>` : "";
  const zeilen = (liste, leer) => (liste.length ? liste.map((z) => {
    const art = z.erreichbar === "online" ? "ok" : z.erreichbar === "veraltet" || z.erreichbar === "unbekannt" ? "warn" : z.erreichbar === "offline" ? "aus" : "neutral";
    return `<tr><td>${esc(z.name)}</td><td>${esc(z.modell)}</td><td>${badge(art, z.erreichbar)}</td><td>${esc(z.speicher)}</td><td>${esc((z.fehler ?? []).join("; "))}</td></tr>`;
  }).join("") : `<tr><td colspan="5">${esc(leer)}</td></tr>`);
  const kopf = "<tr><th>Gerät</th><th>Modell</th><th>Erreichbar</th><th>Speicher</th><th>Fehler</th></tr>";
  return `<section><h2>Geräte</h2>${banner}
  <h3>Eigene Flotte (${u.eigen.length})</h3><table>${kopf}${zeilen(u.eigen, "keine")}</table>
  <h3>Steve-Flotte (${u.steve.length}), nur Aufnahme</h3><table>${kopf}${zeilen(u.steve, "keine")}</table>
  <h3>Gesperrt oder abgebaut (${u.gesperrt.length}), nie für Automatik</h3><table>${kopf}${zeilen(u.gesperrt, "keine")}</table></section>`;
}

function forschungAbschnitt(f, testgeraete) {
  const a = f.aussage ?? { zulaessig: false, grund: "Aussagegrenze unbekannt" };
  const tg = (testgeraete ?? []).map((t) => `<li>${esc(t.name)}: ${t.kandidat ? badge("warn", "mögliches Testgerät, Freigabe fehlt") : badge("neutral", "nicht verfügbar")}</li>`).join("");
  return `<section><h2>Forschung</h2><p class="${a.zulaessig ? "hinweis" : "alarm"}">${esc(a.grund)}</p>
  <p>Messreihe ${esc(f.quelle.von)} bis ${esc(f.quelle.bis)}, ${esc(f.summe.geraeteGemessen)} Geräte, ${esc(f.summe.geraeteMitVerbindung)} mit Verbindung, ${esc(f.summe.geraeteOffline)} offline.</p>
  <p><small>Prüfsumme ${esc(f.quelle.sha256.slice(0, 12))}…, reproduzierbar.</small></p><ul>${tg}</ul></section>`;
}

function liveAbschnitt(snap, grund, jetzt) {
  const q = quelleMitGrund(snap, grund, jetzt);
  const art = q.zustand === "aktuell" ? "ok" : q.zustand === "veraltet" ? "warn" : "aus";
  const spiele = SPIELE.map((sp) => overlayDaten(sp, snap, jetzt)).map((o) => `<div class="spiel"><b>${esc(o.titel)}</b><div class="bal"><i style="width:${o.prozent ?? 0}%"></i></div><small>${esc(o.beschriftung)}</small>${o.hinweis ? `<p class="hinweis">${esc(o.hinweis)}</p>` : ""}</div>`).join("");
  return `<section><h2>LIVE Studio</h2><p>Datenquelle: ${badge(art, q.zustand)} <small>${esc(q.grund)}</small></p><p class="hinweis">Isolierte Vorschau, keine Verbindung zu einem Stream.</p>${spiele}</section>`;
}

// daten = { heartbeat, studioExport, geraete (Ausgabe von uebersicht), forschung (Ausgabe von auswerten), testgeraete, snap, euler_grund }
export function baueOberflaeche(daten, jetzt = new Date()) {
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ZOE Studio · Geräte · Forschung (lokale Vorschau)</title>
<style>
body{font-family:system-ui,sans-serif;background:#111;color:#fff;margin:0;padding:12px;font-size:15px}
h1{font-size:20px}h2{font-size:17px;border-bottom:1px solid #333;padding-bottom:4px}h3{font-size:14px;margin:10px 0 4px;color:#ccc}
section{background:#1c1c24;border-radius:12px;padding:12px;margin:12px 0;max-width:900px}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:4px 6px;border-bottom:1px solid #2c2c38;vertical-align:top}
.b{display:inline-block;border-radius:999px;padding:1px 8px;font-size:12px}.ok{background:#14532d}.warn{background:#713f12}.aus{background:#7f1d1d}.neutral{background:#374151}
.hinweis{color:#FDE68A;font-size:13px}.alarm{background:#7f1d1d;border-radius:8px;padding:6px 10px;font-size:14px}
.spiel{margin:8px 0}.bal{height:10px;background:#3a3a46;border-radius:5px;overflow:hidden;margin:4px 0}.bal i{display:block;height:100%;background:linear-gradient(90deg,#7C3AED,#EC4899)}
</style></head><body>
<h1>Studio · Geräte · Forschung</h1><p class="hinweis">Lokale Vorschau (nur Anzeige). Stand der Daten steht je Bereich.</p>
${cloeAbschnitt(daten.heartbeat, jetzt)}
${studioAbschnitt(daten.studioExport)}
${geraeteAbschnitt(daten.geraete)}
${forschungAbschnitt(daten.forschung, daten.testgeraete)}
${liveAbschnitt(daten.snap, daten.euler_grund, jetzt)}
</body></html>`;
}
