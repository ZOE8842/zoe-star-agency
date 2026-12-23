// /portal/admin/events-stand · 16 Events: TikTok-Events (LIVE Fest) und eigene Challenges GETRENNT (lokal, 20.12.2026).
//
// Zugriff: requireAdmin() + portal_is_allowed_admin(). Nur lesen.
// Quellen (nur lokal am Haupt-PC, Pfade per Umgebung, nie Daten in Vercel):
//   ZOE_EVENTS_LIVEFEST  -> Live Fest 2026\04_Assets\livefest_stand_latest.json (Agenturrangliste, Meilenstein)
//   ZOE_EVENTS_KAMPAGNEN -> %LOCALAPPDATA%\aura_backstage_market\campaigns\zoeapp\api_all.json (Kampagnenliste)
//   ZOE_EVENTS_AUSGETRETEN -> lokale Ausschlussliste {quelle, datum, user_ids} (nie im Repo, nie in Vercel)
//   ZOE_EVENTS_TIKTOK_STAND -> lokaler Crew-Stand vom Leser (TikTok-Kampagnenseite ohne Login, höchstens stündlich)
//   ZOE_EVENTS_TIKTOK_REGELN -> lokale Regeldatei(en) offizieller TikTok-Kampagnen (z. B. Nie ohne mein Team, Paket 1.8.1)
// Gemeinsame Liste (1.8.1): eigene Events aus Portal-Tabelle events UND aus Backstage (TemplateID 0), keine Namenszuordnung.
// Ranglisten nur aus einer aktuellen Quelle; der Podium-Testfall ist nie Quelle.
// Fristen nur aus der Quelle; fehlt sie: "Frist unbekannt". Keine Veröffentlichung, keine Ausschüttung.

import type { Metadata } from "next";
import { readFile } from "node:fs/promises";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/data";
import { catalog, crewPosition, quellenAus, type CrewStand, type EventZeile, type Filter, type KatalogZeile, type PortalEvent } from "@/lib/events/katalog";
import { ausgetretenAus, kampagnenAus, liveFestAus, teilnehmerAus, type Kampagne, type Teilnahme } from "@/lib/events/model";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ZOE · Events", robots: { index: false, follow: false } };

async function lese(pfad: string | undefined): Promise<unknown | null> {
  if (!pfad) return null;
  try {
    return JSON.parse(await readFile(pfad, "utf8"));
  } catch {
    return null;
  }
}

const zeit = (ms: number | null) =>
  ms === null ? "Frist unbekannt"
    : new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" }).format(new Date(ms)) + " Uhr";
const zahl = (n: number | null) => (n === null ? "–" : n.toLocaleString("de-DE"));
const STATUS: Record<Kampagne["status"], string> = { geplant: "geplant", laeuft: "läuft", beendet: "beendet", unbekannt: "Zeitraum unbekannt" };
const REGEL: Record<string, string> = { live_minuten: "LIVE-Minuten", gueltige_tage: "gültige LIVE-Tage", diamanten: "Diamanten", unbekannt: "Kennzahl" };

function Liste({ titel, hinweis, items, teilnahme }: { titel: string; hinweis: string; items: Kampagne[]; teilnahme: Map<string, Teilnahme> }) {
  return (
    <section style={box}>
      <h2 style={h2}>{titel}</h2>
      <p style={sub}>{hinweis}</p>
      {items.length === 0 ? <p>Keine Kampagnen im Datenstand.</p> : items.map((k) => (
        <div key={k.id} style={row}>
          <strong>{k.name}</strong>
          <div style={sub}>{STATUS[k.status]} · {zeit(k.startMs)} bis {zeit(k.endeMs)}{k.teilnehmer !== null ? ` · ${k.teilnehmer} Teilnehmer` : ""}</div>
          {k.regeln.length > 0 && <div>Ziel: {k.regeln.map((r) => `${zahl(r.ziel)} ${REGEL[r.art]}${r.art === "unbekannt" ? ` (${r.metrik})` : ""}`).join(" + ")}</div>}
          {k.wertung.length > 0 && <div>Wertung: {k.wertung.map((w) => `${REGEL[w.art]}${w.art === "unbekannt" ? ` ${w.metrik}` : ""} × ${zahl(w.faktor)}`).join(" · ")}</div>}
          {k.vorlage && <div style={sub}>TikTok-Vorlage: {k.vorlage}</div>}
          {teilnahme.get(k.id) && <div style={sub}>Rangliste: {teilnahme.get(k.id)!.gewertet} gewertet (Status unklar){teilnahme.get(k.id)!.ausgeschlossen > 0 ? ` · ${teilnahme.get(k.id)!.ausgeschlossen} ausgetreten, nicht gewertet` : ""}</div>}
        </div>
      ))}
    </section>
  );
}

export default async function EventsStandPage({ searchParams }: { searchParams: Promise<{ quelle?: string }> }) {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) {
    return <main style={{ padding: 24, fontFamily: "system-ui, sans-serif" }}>Kein Zugriff.</main>;
  }
  const jetzt = Date.now();
  const lfRoh = await lese(process.env.ZOE_EVENTS_LIVEFEST);
  const kRoh = await lese(process.env.ZOE_EVENTS_KAMPAGNEN);
  const lf = lfRoh && typeof lfRoh === "object" ? liveFestAus(lfRoh as Record<string, unknown>, jetzt) : null;
  const k = kRoh ? kampagnenAus(kRoh, jetzt) : null;
  const aus = ausgetretenAus(await lese(process.env.ZOE_EVENTS_AUSGETRETEN));
  const tn = kRoh ? teilnehmerAus(kRoh, aus) : null;

  // Gemeinsame Liste TikTok + ZOE
  const qp = (await searchParams).quelle;
  const filter: Filter = qp === "tiktok" || qp === "zoe" ? qp : "all";
  const { data: portalRoh } = await supabase.from("events").select("id, title, source, registration_url");
  const regelnRoh = await lese(process.env.ZOE_EVENTS_TIKTOK_REGELN);
  const regeln = (Array.isArray(regelnRoh) ? regelnRoh : regelnRoh ? [regelnRoh] : []) as EventZeile[];
  const q = quellenAus((portalRoh ?? []) as PortalEvent[], k ? [...k.tiktok, ...k.eigen] : [], regeln);
  const crewStand = (await lese(process.env.ZOE_EVENTS_TIKTOK_STAND)) as CrewStand | null;
  let liste: KatalogZeile[] = [], fehler: string | null = null;
  try { liste = catalog(q.tiktok, q.zoe, filter); } catch (e) { fehler = e instanceof Error ? e.message : "Quelle prüfen"; }

  return (
    <main style={{ fontFamily: "DM, system-ui, sans-serif", padding: 14, maxWidth: 1100, margin: "0 auto", color: "#151619" }}>
      <h1 style={{ fontSize: 26, margin: "8px 0" }}>Events</h1>
      <p style={sub}>Nur lesen · keine Veröffentlichung · keine Ausschüttung</p>

      <section style={box}>
        <h2 style={h2}>Alle Events</h2>
        <p style={sub}>
          {(["all", "tiktok", "zoe"] as const).map((f) => (
            <a key={f} href={f === "all" ? "?" : `?quelle=${f}`} style={{ marginRight: 12, fontWeight: filter === f ? 700 : 400 }}>
              {f === "all" ? "Alle" : f === "tiktok" ? "TikTok" : "ZOE"}
            </a>))}
        </p>
        {fehler ? <p>Quelle widersprüchlich: {fehler}</p> : liste.length === 0 ? <p>Keine Events im Datenstand.</p> : liste.map((r) => (
          <div key={r.key} style={row}>
            <strong>{r.title}</strong> <span style={sub}>· Veranstalter {r.origin === "tiktok" ? "TikTok" : "ZOE"} · Quelle {String(r.quelle ?? "–")}</span>
            {r.origin === "tiktok" && typeof r.url === "string" && <div><a href={r.url} target="_blank" rel="noopener noreferrer">Originalkampagne öffnen</a></div>}
            {typeof r.periodDisplay === "string" && <div>Laufzeit: {r.periodDisplay}</div>}
            {typeof r.registrationDisplay === "string" && <div>Registrierung bis: {r.registrationDisplay} (Uhrzeit nicht belegt)</div>}
            {Array.isArray(r.residence) && <div style={sub}>Wohnsitz: {(r.residence as string[]).join(", ")}{r.inviteOnly ? " · nur auf Einladung" : ""} · keine automatische Teilnahme</div>}
            {Array.isArray(r.crewPoolDiamonds) && <div>Crew-Pool: {(r.crewPoolDiamonds as number[]).map((d, i) => `${i + 1}. ${zahl(d)}`).join(" · ")} Diamanten{typeof r.crewSplit === "string" ? ` (${r.crewSplit})` : ""}</div>}
            {Array.isArray(r.creatorDiamonds) && <div>Creator-Preise: {(r.creatorDiamonds as number[]).map((d, i) => `${i + 1}. ${zahl(d)}`).join(" · ")} Diamanten</div>}
            {Array.isArray(r.doubleGifts) && <div>Bonusgeschenke (doppelte Wertung): {(r.doubleGifts as string[]).join(", ")}</div>}
            {typeof r.teamMission === "string" && <div style={sub}>{r.teamMission}</div>}
            {Array.isArray(r.rankings) && (() => {
              const pos = crewPosition(r, crewStand, "ZOE Star");
              // Codex P2: nur vollständige Quellzeit mit Zeitzone (kein reines Datum)
              const qMs = pos?.sourceTimestamp && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(pos.sourceTimestamp) ? Date.parse(pos.sourceTimestamp) : NaN;
              const alt = Number.isFinite(qMs) && jetzt - qMs > 2 * 3600000;
              return (<>
                {pos && Number.isFinite(qMs) ? (
                  <div style={alt ? { color: "#b42318" } : undefined}>
                    Crew-Platz {pos.rank} · {zahl(pos.points)} Punkte · Abstand zum Platz davor {pos.behind === null ? "–" : zahl(pos.behind)} · Vorsprung auf den Platz dahinter {pos.lead === null ? "–" : zahl(pos.lead)}
                    <span style={sub}> · Quellzeit {zeit(qMs)}{alt ? " · VERALTET, nicht verwenden" : ""}{pos.approximate ? " · gerundet" : ""}</span>
                  </div>
                ) : <div style={sub}>Crew-Rangliste: keine gültige aktuelle Quelle, kein Rang und kein Abstand angezeigt</div>}
                <div style={sub}>Einzelrangliste: keine Quelle (lädt auf der Kampagnenseite erst nach Anwahl, wird nicht abgefragt)</div>
              </>);
            })()}
          </div>
        ))}
        {q.nichtZugeordnet > 0 && <p style={sub}>{q.nichtZugeordnet} TikTok-Eintrag im Portal ohne belegte Kampagnen-ID, nicht zugeordnet</p>}
      </section>

      {/* Entscheidung Nesip E2 (22.12.2026): LIVE-FEST-Rangliste aus. Wieder an nur mit ZOE_EVENTS_LIVEFEST_RANGLISTE=an. */}
      {process.env.ZOE_EVENTS_LIVEFEST_RANGLISTE !== "an" ? (
        <section style={box}><h2 style={h2}>TikTok · LIVE Fest</h2><p style={sub}>Rangliste ausgeschaltet (Entscheidung Nesip 22.12.).</p></section>
      ) : (
      <section style={{ ...box, borderLeft: "4px solid #875608" }}>
        <h2 style={h2}>TikTok · LIVE Fest (Agenturrangliste)</h2>
        {!lf ? <p>Datenstand nicht verbunden.</p> : (
          <>
            <p style={sub}>Stand {zeit(lf.standMs)}</p>
            {lf.widersprueche.length > 0 && (
              <div style={{ ...box, borderLeft: "4px solid #b42318", margin: "6px 0" }}>
                <strong>Quelle widersprüchlich, Werte nicht verwenden bis geprüft</strong>
                {lf.widersprueche.map((w) => <div key={w} style={sub}>{w}</div>)}
              </div>
            )}
            {lf.eigen && <p style={{ fontSize: 20, fontWeight: 700 }}>Platz {lf.eigen.platz}{lf.eigen.platzGestern !== null ? ` (gestern ${lf.eigen.platzGestern})` : ""} · {zahl(lf.eigen.punkte)} Punkte</p>}
            <p>Abstand nach vorne: {zahl(lf.abstandVorne)} · Vorsprung nach hinten: {lf.abstandHinten === null ? "nicht sichtbar" : zahl(lf.abstandHinten)}</p>
            {lf.meilenstein && (
              <p>Meilenstein {lf.meilenstein.spur}: Ziel {zahl(lf.meilenstein.ziel)}, noch {zahl(lf.meilenstein.rest)} · Frist {zeit(lf.meilenstein.fristMs)}
                {lf.meilenstein.proStundeNoetig !== null ? ` · nötig ${zahl(lf.meilenstein.proStundeNoetig)} je Stunde` : ""}</p>
            )}
            <table style={{ borderCollapse: "collapse", fontSize: 14 }}><tbody>
              {lf.sichtbar.map((z) => (
                <tr key={z.platz} style={lf.eigen?.platz === z.platz ? { fontWeight: 700 } : undefined}>
                  <td style={td}>{z.platz}</td><td style={td}>{z.name}</td><td style={{ ...td, textAlign: "right" }}>{zahl(z.punkte)}</td>
                </tr>))}
            </tbody></table>
          </>
        )}
      </section>
      )}

      {!k ? <section style={box}><h2 style={h2}>Kampagnen</h2><p>Datenstand nicht verbunden.</p></section> : (
        <>
          <p style={sub}>Ausgetretene: {aus ? `Quelle ${aus.quelle}, Stand ${aus.datum.split("-").reverse().join(".")}` : "keine Quelle verbunden, alle zählen mit"} · Abgleich nur über die User-ID, alle übrigen mit Status unklar{tn && tn.ohneKampagne > 0 ? ` · ${tn.ohneKampagne} Ranglistenzeilen ohne Kampagnenbezug nicht zugeordnet` : ""}</p>
          <Liste titel="TikTok-Kampagnen (Vorlagen, z. B. LIVE Fest)" hinweis="Regeln und Fristen von TikTok" items={k.tiktok} teilnahme={tn!.jeKampagne} />
          <Liste titel="Eigene Challenges (z. B. Short Challenge, Winterfinale)" hinweis="Von ZOE Star angelegt, eigene Preise" items={k.eigen} teilnahme={tn!.jeKampagne} />
        </>
      )}
    </main>
  );
}

const box: React.CSSProperties = { background: "#fff", border: "1px solid #e4e6ed", borderRadius: 16, padding: 14, margin: "12px 0" };
const h2: React.CSSProperties = { fontSize: 18, margin: "0 0 6px" };
const sub: React.CSSProperties = { color: "#565b68", fontSize: 13, margin: "2px 0" };
const row: React.CSSProperties = { borderTop: "1px solid #e4e6ed", padding: "8px 0" };
const td: React.CSSProperties = { padding: "3px 10px", borderBottom: "1px solid #f0f1f5" };
