// Bereich 17 · Geräteflotte (nur lesen) · Aura (13–19), 20.12.2026
// Liest flotte.json (Geräteliste) und das Statuslog (flotte_status/*.jsonl).
// Keine adb-Aufrufe, keine Aktivierung, keine Schreibzugriffe.
// Serien, IPs und Konten werden bewusst NICHT in die Ausgabe übernommen.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const VERALTET_NACH_STUNDEN = 24; // Messwert älter = "veraltet"
export const SPEICHER_VOLL_PROZENT = 90; // belegt ab hier = "voll"

// Gruppe bestimmen: eigene Flotte / Steve-Flotte (Stiive-Handys) / gesperrt.
// Gesperrte Geräte werden nie als nutzbar gezeigt.
export function gruppeVon(g) {
  const gesperrt = Boolean(g.gesperrt) || /^(Fold|FoldFrance|Tablet)/.test(g.name);
  // Sperre zuerst prüfen: eine ausdrückliche Sperre gewinnt immer
  if (/^Stiive/i.test(g.name)) return !gesperrt && (g.rollen ?? []).length ? "steve" : "steve-abgebaut";
  if (gesperrt) return "gesperrt";
  return g.flotte ? "eigen" : "ausser-dienst";
}

export function ladeFlotte(pfad) {
  const d = JSON.parse(readFileSync(pfad, "utf8"));
  return d.geraete.map((g) => ({
    name: g.name,
    modell: g.modell,
    gruppe: gruppeVon(g),
    rollen: g.rollen ?? [],
    hinweis: (g.hinweis ?? "").slice(0, 120),
  }));
}

// Letzte Statuszeile je Gerät aus einem Logordner (jüngste Zeile je Name).
export function ladeStatusLog(ordner) {
  const dateien = readdirSync(ordner).filter((f) => f.endsWith(".jsonl")).sort();
  const je = new Map();
  for (const f of dateien) {
    for (const z of readFileSync(join(ordner, f), "utf8").split(/\r?\n/)) {
      if (!z.trim()) continue;
      let o;
      try { o = JSON.parse(z); } catch { continue; } // kaputte Zeile überspringen
      if (!o.name || !o.ts) continue;
      const alt = je.get(o.name);
      if (!alt || o.ts > alt.ts) je.set(o.name, o);
    }
  }
  return je;
}

// Ein Gerät bewerten. Fehlende Werte bleiben "unbekannt", nie geraten.
export function bewerte(geraet, messung, jetzt) {
  const r = { name: geraet.name, modell: geraet.modell, gruppe: geraet.gruppe, rollen: geraet.rollen };
  if (["gesperrt", "steve-abgebaut", "ausser-dienst"].includes(geraet.gruppe)) {
    return { ...r, erreichbar: "nicht-vorgesehen", fehler: [], speicher: "nicht-vorgesehen", aktiv: false };
  }
  if (!messung) {
    return { ...r, erreichbar: "unbekannt", fehler: ["keine Messung"], speicher: "unbekannt", aktiv: false };
  }
  const fehler = [];
  const alterH = (jetzt - new Date(messung.ts)) / 36e5;
  // Zukunft (Uhr falsch) oder ungültige Zeit ist nicht vertrauenswürdig: unbekannt
  if (!Number.isFinite(alterH) || alterH < -0.1) {
    return { ...r, erreichbar: "unbekannt", fehler: ["Messzeit ungültig oder in der Zukunft"], speicher: "unbekannt", aktiv: false };
  }
  const veraltet = alterH > VERALTET_NACH_STUNDEN;
  const offline = messung.verbindung === "offline";
  // Ohne erkennbare Verbindungsangabe nie "online" behaupten
  if (typeof messung.verbindung !== "string" || !messung.verbindung) {
    return { ...r, erreichbar: "unbekannt", messzeit: messung.ts, fehler: ["Verbindungsangabe fehlt"], speicher: "unbekannt", aktiv: false };
  }
  if (offline) fehler.push("offline");
  if (messung.live_schauen === "fehler") fehler.push("live_schauen Fehler");
  for (const w of messung.warnung ?? []) if (w !== "offline") fehler.push(String(w));
  if (veraltet) fehler.push(`Messung veraltet (${Math.floor(alterH / 24)} Tage)`);
  // Speicher: das Log misst ihn bisher nicht. Nur anzeigen, wenn ein Wert vorliegt.
  let speicher = "unbekannt";
  if (typeof messung.speicher_belegt_prozent === "number") {
    speicher = messung.speicher_belegt_prozent >= SPEICHER_VOLL_PROZENT ? "voll" : "ok";
    if (speicher === "voll") fehler.push(`Speicher ${messung.speicher_belegt_prozent} % belegt`);
  }
  return {
    ...r,
    erreichbar: veraltet ? "veraltet" : offline ? "offline" : "online",
    messzeit: messung.ts,
    akku: messung.akku ?? null,
    temp: messung.temp ?? null,
    speicher,
    fehler,
    aktiv: false, // diese Übersicht aktiviert nie etwas
  };
}

// Datenstand der ganzen Anzeige: aeltester und juengster Messzeitpunkt der betrieblichen Geraete, Kennzeichnung "veraltet".
export function datenstand(zeilen, jetzt) {
  const zeiten = zeilen.filter((z) => z.messzeit).map((z) => new Date(z.messzeit)).filter((d) => !Number.isNaN(d.getTime()));
  if (!zeiten.length) return { veraltet: true, text: "Keine Messung vorhanden: Datenbasis unbekannt", juengste: null, tage: null };
  const juengste = new Date(Math.max(...zeiten.map((d) => d.getTime())));
  const tage = Math.floor((jetzt - juengste) / 864e5);
  const veraltet = !((jetzt - juengste) / 36e5 <= VERALTET_NACH_STUNDEN);
  const datum = juengste.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
  return { veraltet, juengste: juengste.toISOString(), tage, text: veraltet ? `Datenbasis vom ${datum} ist veraltet (${tage} Tage). Kein aktueller Gerätestatus.` : `Datenstand ${datum}` };
}

export function uebersicht(flotte, log, jetzt = new Date()) {
  const zeilen = flotte.map((g) => bewerte(g, log.get(g.name), jetzt));
  const teil = (gr) => zeilen.filter((z) => z.gruppe === gr);
  return {
    datenstand: datenstand(zeilen.filter((z) => ["eigen", "steve"].includes(z.gruppe)), jetzt),
    eigen: teil("eigen"),
    steve: teil("steve"),
    gesperrt: zeilen.filter((z) => z.gruppe === "gesperrt" || z.gruppe === "steve-abgebaut"),
    ausserDienst: teil("ausser-dienst"),
  };
}
