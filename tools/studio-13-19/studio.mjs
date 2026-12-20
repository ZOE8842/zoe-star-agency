// Bereich 15 · Studio · Aura (13–19), 20.12.2026
// Einheitliche Teaser mit Originalmotiven + lokaler Testclip mit Tonprüfung und Speichergrenze.
// Nur lokal: schreibt ausschließlich in ein eigenes Ausgabeverzeichnis, Originale bleiben unverändert
// (Prüfsumme vorher/nachher). Kein Upload, kein Dienst, keine Kosten.

import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

// Feste Teaser-Vorlage: Typografie und Maße sind fix, nur der Text-Slot ändert sich.
export const VORLAGE = Object.freeze({
  breite: 1080,
  hoehe: 1920,
  dauerS: 5,
  schrift: "DMSans_700Bold.ttf", // aus public/zoe-ui (Marken-Schrift)
  schriftGroesse: 72,
  hintergrund: "0x7C3AED", // Violett laut Marke
  motive: Object.freeze({ DE: "zoe-de.webp", FR: "zoe-fr.webp" }), // unveränderte Originalmotive (public/brand)
  maxMegabyte: 20, // Speichergrenze pro Testclip
  minPegelDb: -50, // leiser als das = "kein Ton"
});

export const sha256Datei = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");

// Marktwahl ohne Rückfall: nie ein fremdes Motiv zeigen.
export function motivFuer(markt) {
  if (!Object.prototype.hasOwnProperty.call(VORLAGE.motive, markt)) throw new Error("Markt DE oder FR erforderlich");
  return VORLAGE.motive[markt];
}

// Text für drawtext sicher machen (Filter-Sonderzeichen entfernen statt maskieren: einfacher und sicher).
export const sauberText = (t) => String(t).replace(/[\\:'%\r\n]/g, " ").slice(0, 60).trim();

// ffmpeg-Argumente, getrennt von der Ausführung, damit sie testbar sind.
// Teaser = Farbfläche + Originalmotiv + Text + Testton (Sinus) als Platzhalter für die Aufnahme.
export function teaserArgs({ markt, text, motivPfad, schriftPfad, ausgabe, ton = true }) {
  motivFuer(markt);
  const v = VORLAGE;
  const fs = (p) => p.replace(/\\/g, "/").replace(/:/g, "\\:");
  const filter =
    `[0:v][1:v]overlay=(W-w)/2:H*0.30:format=auto[a];` +
    `[a]drawtext=fontfile='${fs(schriftPfad)}':text='${sauberText(text)}':fontsize=${v.schriftGroesse}:` +
    `fontcolor=white:x=(w-text_w)/2:y=h*0.62[v]`;
  const args = [
    "-y", "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", `color=c=${v.hintergrund}:s=${v.breite}x${v.hoehe}:d=${v.dauerS}:r=30`,
    "-loop", "1", "-t", String(v.dauerS), "-i", motivPfad,
  ];
  if (ton) args.push("-f", "lavfi", "-i", `sine=frequency=440:duration=${v.dauerS}`);
  args.push("-filter_complex", filter, "-map", "[v]");
  if (ton) args.push("-map", "2:a", "-c:a", "aac", "-b:a", "96k");
  args.push("-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "28", "-t", String(v.dauerS),
    "-fs", String(v.maxMegabyte * 1024 * 1024), ausgabe);
  return args;
}

// Tonprüfung per ffprobe + volumedetect. Gibt { hatTon, pegelDb } zurück.
export function tonPruefen(datei, { ffmpeg = "ffmpeg", ffprobe = "ffprobe" } = {}) {
  const streams = execFileSync(ffprobe, ["-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_name", "-of", "csv=p=0", datei], { encoding: "utf8" }).trim();
  if (!streams) return { hatTon: false, pegelDb: null, grund: "keine Tonspur" };
  // ffmpeg schreibt das Ergebnis von volumedetect nach stderr
  const log = String(spawnSync(ffmpeg, ["-hide_banner", "-nostats", "-i", datei, "-vn", "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" }).stderr ?? "");
  const m = /mean_volume:\s*(-?[\d.]+) dB/.exec(log);
  if (!m) return { hatTon: false, pegelDb: null, grund: "Pegel nicht messbar" };
  const pegelDb = Number(m[1]);
  return pegelDb > VORLAGE.minPegelDb ? { hatTon: true, pegelDb } : { hatTon: false, pegelDb, grund: "Ton zu leise (stumm)" };
}

// Testexport: erzeugt den Clip, prüft Ton und Größe, löscht bei Abbruch die Datei.
// Rückgabe enthält immer "status": "ok" oder "abbruch" mit Grund (definierter Abbruch ohne Ton).
export function testExport({ markt, text, brandOrdner, schriftPfad, ausgabeOrdner, ton = true, ffmpeg = "ffmpeg", ffprobe = "ffprobe" }) {
  mkdirSync(ausgabeOrdner, { recursive: true });
  const motiv = join(brandOrdner, motivFuer(markt));
  if (!existsSync(motiv)) return { status: "abbruch", grund: "Originalmotiv fehlt" };
  // Feste Typografie: ohne die Markenschrift nicht exportieren (ffmpeg würde still eine andere nehmen)
  if (!existsSync(schriftPfad)) return { status: "abbruch", datei: join(ausgabeOrdner, "-"), grund: "Markenschrift fehlt" };
  const vorher = sha256Datei(motiv);
  const ausgabe = join(ausgabeOrdner, `teaser_${markt}_${ton ? "mit" : "ohne"}_ton.mp4`);
  // Nie eine vorhandene Datei überschreiben oder später löschen
  if (existsSync(ausgabe)) return { status: "abbruch", datei: ausgabe, grund: "Zieldatei existiert schon, nicht überschrieben", behalten: true };
  let pegel, bytes, nachher;
  try {
    execFileSync(ffmpeg, teaserArgs({ markt, text, motivPfad: motiv, schriftPfad, ausgabe, ton }), { stdio: "ignore" });
    nachher = sha256Datei(motiv);
    bytes = statSync(ausgabe).size;
    pegel = tonPruefen(ausgabe, { ffmpeg, ffprobe });
  } catch (e) {
    // Definierter Abbruch: halbfertige Ausgabe entfernen, Grund melden, Original bleibt unberührt
    rmSync(ausgabe, { force: true });
    return { status: "abbruch", datei: ausgabe, grund: `Export fehlgeschlagen: ${String(e.message).slice(0, 120)}` };
  }
  const basis = { datei: ausgabe, bytes, originalUnveraendert: vorher === nachher, ...pegel };
  if (vorher !== nachher) { rmSync(ausgabe, { force: true }); return { ...basis, status: "abbruch", grund: "Original wurde verändert" }; }
  if (bytes > VORLAGE.maxMegabyte * 1024 * 1024) { rmSync(ausgabe, { force: true }); return { ...basis, status: "abbruch", grund: "Speichergrenze überschritten" }; }
  if (!pegel.hatTon) { rmSync(ausgabe, { force: true }); return { ...basis, status: "abbruch", grund: `kein Ton: ${pegel.grund}` }; }
  return { ...basis, status: "ok" };
}
