"use client";
// ZOE Akademie · eine Zeile je Streamer (Wunsch Nesip 22.12.2026). Suche, Sortierung, Auswahl und
// Vorbereitung laufen im Browser. Senden (Nesip 22.12. "Den Senden-Knopf einbauen"): erst ein
// Bestätigungsdialog mit Empfängern, Anzahl und Inhalt, dann legt die Serveraktion Aufträge an.
// Der Haupt-PC führt sie am Akademie-Fold aus. Ohne 0082 oder mit altem Gruppenstand bleibt Senden aus.

import { useMemo, useRef, useState, useTransition } from "react";
import { filterRows, sortRows, vorbereiten, type Sort, type TabRow, type Zustand } from "@/lib/akademie/tabelle";
import { bestaetigungsText, MAX_SENDEN, paketUebersicht, planInhalt, sendenPlan } from "@/lib/akademie/senden";
import type { Auftrag, Versand } from "@/lib/akademie/laden";
import { auftragFreigebenAction, auftragStornierenAction, schulungSendenAction, type SendenErgebnis } from "@/app/portal/admin/akademie/actions";
import styles from "./AkademieTabelle.module.css";

const ZUSTAND_TEXT: Record<Zustand, string> = {
  faellig: "heute fällig",
  spaeter: "später",
  offen: "offen",
  fertig: "alles erhalten",
  unklar: "zurückgestellt",
};
const tag = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.` : "");
const AUFTRAG_TEXT: Record<Auftrag["status"], string> = {
  wartet: "wartet auf den Haupt-PC", laeuft: "wird gesendet", gesendet: "gesendet",
  unklar: "unklar, bleibt gesperrt",
  fehler: "Fehler", abgebrochen: "abgebrochen", uebersprungen: "übersprungen",
};
// 25.12. (FEHLERABSCHLUSS): gleiche Regel wie academy_send_cancel in 0083 -> Knopf erst, wenn die Lease seit 5 Minuten
// abgelaufen ist (vorher lehnte die DB ab, der Knopf war aber schon nach 30 Minuten sichtbar)
const kannUnklarSchliessen = (a: Auftrag) => !!a.lease_until && Date.now() - Date.parse(a.lease_until) > 5 * 60_000;
const zeit = (iso: string) => new Date(iso).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });

export function AkademieTabelle({ rows, stand, starStand, versand, sendenMoeglich, initialMarket }: {
  initialMarket?: TabRow["market"];
  rows: TabRow[]; stand: string; starStand?: string | null; versand: Versand; sendenMoeglich: boolean;
}) {
  const [q, setQ] = useState("");
  const [markt, setMarkt] = useState<TabRow["market"] | "alle">(initialMarket ?? "alle");
  const [sort, setSort] = useState<Sort>("zustand");
  const marktZeilen = useMemo(() => markt === "alle" ? rows : rows.filter(r => r.market === markt), [rows, markt]);
  const sichtbar = useMemo(() => sortRows(filterRows(marktZeilen, q), sort), [marktZeilen, q, sort]);
  const [auswahl, setAuswahl] = useState<Set<string>>(new Set());
  const [kopiert, setKopiert] = useState<"" | "ok" | "fehler">("");
  const vorbereitung = useMemo(() => vorbereiten(sichtbar, auswahl), [sichtbar, auswahl]);
  const suche = (text: string) => {
    setQ(text);
    setKopiert("");
    setAuswahl(alt => new Set(filterRows(marktZeilen, text).filter(r => alt.has(r.key)).map(r => r.key)));
  };
  const umschalten = (key: string) => {
    setKopiert("");
    setAuswahl((alt) => { const n = new Set(alt); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  };
  const heuteFaellig = sichtbar.filter((r) => r.auswaehlbar && r.zustand === "faellig").map((r) => r.key);
  const kopieren = async () => {
    try { await navigator.clipboard.writeText(vorbereitung.text); setKopiert("ok"); } catch { setKopiert("fehler"); }
  };
  // Senden: Plan ohne schon beauftragte, Dialog, Serveraktion
  const belegt = useMemo(() => new Set(versand.verbunden ? versand.belegt : []), [versand]);
  const plan = useMemo(() => sendenPlan(vorbereitung, belegt), [vorbereitung, belegt]);
  const dialog = useRef<HTMLDialogElement>(null);
  const [geprueft, setGeprueft] = useState(false);
  const [laeuft, startTransition] = useTransition();
  const [ergebnis, setErgebnis] = useState<SendenErgebnis | null>(null);
  const [storno, setStorno] = useState<string>("");
  const sendenGrund = !versand.verbunden ? "Sendeweg nicht verbunden (0082 nicht eingespielt)."
    : !sendenMoeglich ? "Kein gültiger Gruppenabgleich aus den letzten 48 Stunden. Erst die Gruppen neu lesen."
    : plan.zuViele ? `Höchstens ${MAX_SENDEN} Streamer auf einmal.`
    : plan.items.length === 0 ? "Keiner der ausgewählten Streamer kann gerade eine Schulung bekommen." : "";
  const oeffnen = () => { setGeprueft(false); setErgebnis(null); dialog.current?.showModal(); };
  const bestaetigen = () => {
    const keys = plan.items.map((i) => i.key), text = bestaetigungsText(plan.items.length), inhalt = planInhalt(plan.items);
    startTransition(async () => {
      const r = await schulungSendenAction(keys, text, inhalt);
      setErgebnis(r);
      dialog.current?.close();
      if (r.ok) setAuswahl(new Set());
    });
  };
  const stornieren = (id: number) => startTransition(async () => {
    const r = await auftragStornierenAction(id);
    setStorno(r.ok ? "Auftrag geschlossen." : r.message ?? "Nicht möglich.");
  });
  const freigeben = (id: number) => {
    if (!window.confirm("Hast du am Fold geprüft, dass bei diesem Streamer von dieser Lektion nichts angekommen ist? Erst dann kann sie neu gesendet werden.")) return;
    startTransition(async () => {
      const r = await auftragFreigebenAction(id);
      setStorno(r.ok ? "Freigegeben. Die Lektion kann neu gesendet werden." : r.message ?? "Nicht möglich.");
    });
  };

  return (
    <section className={styles.wrap} aria-label="Schulungsstand je Streamer">
      <div className={styles.kopf}>
        <h2 className={styles.titel}>Schulungsstand</h2>
        <p className={styles.stand}>{stand}</p>
      </div>
      <div className={styles.werkzeug}>
        <label className={styles.suche}>
          <span className={styles.sr}>Suchen</span>
          <input type="search" value={q} onChange={(e) => suche(e.target.value)} placeholder="Streamer, Gruppe oder Lektion suchen" />
        </label>
        <label className={styles.sort}>
          <span>Markt</span>
          <select value={markt} onChange={(e) => {
            const value = e.target.value;
            setMarkt(value === "DE" || value === "FR" ? value : "alle");
            setAuswahl(new Set());
            setKopiert("");
          }}>
            <option value="alle">Alle Märkte</option>
            <option value="DE">Deutschland</option>
            <option value="FR">Frankreich</option>
          </select>
        </label>
        <label className={styles.sort}>
          <span>Sortieren</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="zustand">fällig zuerst</option>
            <option value="handle">Name</option>
            <option value="fortschritt">meiste Lektionen</option>
            <option value="markt">Markt</option>
          </select>
        </label>
      </div>
      <div className={styles.auswahlLeiste}>
        <p className={styles.anzahl} aria-live="polite">{sichtbar.length} von {marktZeilen.length} {marktZeilen.length === 1 ? "Streamer" : "Streamern"} · {auswahl.size} ausgewählt</p>
        <button type="button" className={styles.knopf} onClick={() => { setAuswahl(new Set(heuteFaellig)); setKopiert(""); }} disabled={heuteFaellig.length === 0}>
          Alle heute fälligen Schulungen in der Ansicht auswählen ({heuteFaellig.length})
        </button>
        <button type="button" className={styles.knopfLeise} onClick={() => { setAuswahl(new Set()); setKopiert(""); }} disabled={auswahl.size === 0}>
          Auswahl leeren
        </button>
      </div>

      {sichtbar.length === 0 ? (
        <p className={styles.leer}>
          {marktZeilen.length === 0
            ? markt === "alle" ? "Derzeit sind keine Streamer vorhanden." : "Für diesen Markt sind keine Streamer vorhanden."
            : `Kein Streamer passt zu „${q.trim()}“. Suche nach einem anderen Namen oder einer Gruppe.`}
        </p>
      ) : (
        <div className={styles.scroll} tabIndex={0} role="region" aria-label="Tabelle, seitlich scrollbar">
          <table className={styles.tabelle}>
            <thead>
              <tr>
                <th scope="col" className={styles.fix}>Streamer</th>
                <th scope="col">Gruppe</th>
                <th scope="col">Lektionen</th>
                <th scope="col">Nächste</th>
                <th scope="col">Star Creator{starStand ? ` (${starStand})` : ""}</th>
                <th scope="col">LIVE PRO</th>
                <th scope="col">Graduierung</th>
                <th scope="col">Hinweis</th>
              </tr>
            </thead>
            <tbody>
              {sichtbar.map((r) => (
                <tr key={r.key}>
                  <th scope="row" className={styles.fix}>
                    <label className={styles.wahl}>
                      <input type="checkbox" checked={auswahl.has(r.key)} disabled={!r.auswaehlbar} onChange={() => umschalten(r.key)}
                        aria-label={r.auswaehlbar ? `@${r.handle} für die Schulung vorbereiten` : `@${r.handle} nicht auswählbar (${ZUSTAND_TEXT[r.zustand]})`} />
                      <span className={styles.handle}>@{r.handle}</span>
                    </label>
                    <span className={styles.markt} data-markt={r.market}>{r.market}</span>
                  </th>
                  <td>{r.gruppe}</td>
                  <td>
                    {r.done === null ? (
                      <span className={styles.leise}>–</span>
                    ) : (
                      <span className={styles.fortschritt} title={r.doneIds.join(", ") || "noch keine"}>
                        <b>{r.done}/{r.total}</b>
                        <span className={styles.balken} aria-hidden="true"><span style={{ width: `${Math.round((r.done / Math.max(1, r.total)) * 100)}%` }} /></span>
                      </span>
                    )}
                  </td>
                  <td>
                    <span className={styles.zustand} data-zustand={r.zustand}>
                      {r.next ? <b>{r.next}</b> : null} {ZUSTAND_TEXT[r.zustand]}{r.faelligAm ? ` ${tag(r.faelligAm)}` : ""}
                    </span>
                    {r.nextTitle ? <span className={styles.unter}>{r.nextTitle.replace(/^[A-Z0-9]+ · /, "")}</span> : null}
                  </td>
                  <td data-ok={r.starOk === null ? undefined : String(r.starOk)} className={styles.star}>{r.star}</td>
                  <td className={styles.leise}>{r.livePro}</td>
                  <td>
                    {r.graduierung}
                    {r.monate !== "–" ? <span className={styles.unter}>{r.monate} (abgeleitet)</span> : null}
                    {r.gradQuelle ? <span className={styles.unter}>{r.gradQuelle}</span> : null}
                  </td>
                  <td className={styles.hinweis}>{r.hinweis || <span className={styles.leise}>–</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Vorbereitung je Creator. Nichts wird gesendet: Senden ist bis zu Nesips Freigabe gesperrt. */}
      <section className={styles.vorbereitung} aria-label="Schulung vorbereiten" aria-live="polite">
        <h3 className={styles.vTitel}>Schulung vorbereiten</h3>
        {vorbereitung.items.length === 0 && vorbereitung.uebersprungen.length === 0 ? (
          <p className={styles.leise}>Wähle in der Tabelle Streamer aus. Hier erscheint dann je Creator die nächste Lektion mit Sprache und Paket.</p>
        ) : (
          <>
            <ul className={styles.vListe}>
              {vorbereitung.items.map((i) => (
                <li key={i.key}>
                  <b>@{i.handle}</b>
                  <span>{i.lektion} · {i.titel.replace(/^[A-Z0-9]+ · /, "")}</span>
                  <span className={styles.leise}>Paket {i.paket} · {i.format}{i.faelligAm ? ` · fällig ${tag(i.faelligAm)}` : ""}</span>
                </li>
              ))}
            </ul>
            {vorbereitung.uebersprungen.length ? (
              <p className={styles.leise}>Nicht vorbereitet: {vorbereitung.uebersprungen.map((u) => `@${u.handle} (${u.grund})`).join(", ")}</p>
            ) : null}
            {plan.schonBeauftragt.length ? (
              <p className={styles.leise}>Schon beauftragt oder gesendet (wird nicht noch einmal geschickt): {plan.schonBeauftragt.map((h) => "@" + h).join(", ")}</p>
            ) : null}
            <div className={styles.vKnoepfe}>
              <button type="button" className={styles.knopf} onClick={kopieren} disabled={vorbereitung.items.length === 0}>Liste kopieren</button>
              <button type="button" className={styles.knopfSenden} onClick={oeffnen} disabled={!!sendenGrund || laeuft} aria-describedby="senden-hinweis">
                Senden ({plan.items.length})
              </button>
            </div>
            <p id="senden-hinweis" className={sendenGrund ? styles.gesperrt : styles.leise}>
              {sendenGrund || "Vor dem Senden zeigt ein Dialog Empfänger, Anzahl und Inhalt. Gesendet wird erst nach deiner Bestätigung."}
            </p>
            {kopiert === "ok" ? <p className={styles.leise}>Liste in die Zwischenablage kopiert.</p> : null}
            {kopiert === "fehler" ? <p className={styles.gesperrt}>Kopieren nicht möglich. Erlaube die Zwischenablage im Browser und versuche es noch einmal.</p> : null}
          </>
        )}
        {ergebnis ? (
          <p role="status" className={ergebnis.ok ? styles.ok : styles.gesperrt}>
            {ergebnis.ok
              ? `${ergebnis.angelegt} Schulung${ergebnis.angelegt === 1 ? "" : "en"} an den Haupt-PC übergeben${ergebnis.doppelt ? `, ${ergebnis.doppelt} schon vorhanden` : ""}. Der Stand erscheint unten bei „Aufträge“.`
              : ergebnis.message}
          </p>
        ) : null}
      </section>

      {/* Bestätigungsdialog: Empfänger, Anzahl, Inhalt. Erst "Jetzt senden" legt Aufträge an. */}
      <dialog ref={dialog} className={styles.dialog} aria-labelledby="senden-titel">
        <h3 id="senden-titel" className={styles.vTitel}>{plan.items.length} Schulung{plan.items.length === 1 ? "" : "en"} senden?</h3>
        <p>Der Akademie-Fold schickt jedem Streamer seine nächste Lektion als Album aus der Galerie, eine Person nach der anderen.</p>
        <h4 className={styles.dTitel}>Inhalt</h4>
        <ul className={styles.vListe}>
          {paketUebersicht(plan.items).map((p) => (
            <li key={p.paket}><b>Album {p.paket}</b><span>{p.titel.replace(/^[A-Z0-9]+ · /, "")} · an {p.anzahl}</span></li>
          ))}
        </ul>
        <h4 className={styles.dTitel}>Empfänger ({plan.items.length})</h4>
        <ul className={styles.dEmpfaenger}>
          {plan.items.map((i) => <li key={i.key}>@{i.handle} · {i.market} · {i.paket} · {i.format}</li>)}
        </ul>
        <label className={styles.wahl}>
          <input type="checkbox" checked={geprueft} onChange={(e) => setGeprueft(e.target.checked)} />
          <span>Ich habe Empfänger und Inhalt geprüft.</span>
        </label>
        <div className={styles.vKnoepfe}>
          <button type="button" className={styles.knopfSenden} onClick={bestaetigen} disabled={!geprueft || laeuft || plan.items.length === 0}>
            {laeuft ? "Wird übergeben …" : `Jetzt ${plan.items.length} senden`}
          </button>
          <button type="button" className={styles.knopfLeise} onClick={() => dialog.current?.close()} disabled={laeuft}>Abbrechen</button>
        </div>
      </dialog>

      {versand.verbunden && versand.auftraege.length ? (
        <section className={styles.vorbereitung} aria-label="Aufträge">
          <h3 className={styles.vTitel}>Aufträge (letzte 30 Tage)</h3>
          <ul className={styles.vListe}>
            {versand.auftraege.map((a) => (
              <li key={a.id}>
                <b>@{a.handle} · {a.paket}</b>
                <span data-auftrag={a.status} className={styles.auftrag}>{AUFTRAG_TEXT[a.status]}{a.note ? ` · ${a.note}` : ""}</span>
                <span className={styles.leise}>bestellt {zeit(a.created_at)} · Stand {zeit(a.status_at)}</span>
                {a.status === "wartet" || (a.status === "laeuft" && kannUnklarSchliessen(a)) ? (
                  <button type="button" className={styles.knopfLeise} onClick={() => stornieren(a.id)} disabled={laeuft}>
                    {a.status === "wartet" ? "Stornieren" : "Als unklar schließen"}
                  </button>
                ) : null}
                {a.status === "unklar" ? (
                  <button type="button" className={styles.knopfLeise} onClick={() => freigeben(a.id)} disabled={laeuft}>
                    Nichts angekommen, freigeben
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          {storno ? <p role="status" className={styles.leise}>{storno}</p> : null}
        </section>
      ) : null}
    </section>
  );
}
