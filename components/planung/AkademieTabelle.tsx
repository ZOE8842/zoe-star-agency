"use client";
// ZOE Akademie · eine Zeile je Streamer (Wunsch Nesip 22.12.2026). Suche, Sortierung, Auswahl und
// Vorbereitung laufen nur im Browser. Nesip 22.12.: "alles freigeben, aber nichts senden" -> der
// Senden-Knopf ist dauerhaft deaktiviert, es gibt keinen Aufruf an Server, Fold oder TikTok.

import { useMemo, useState } from "react";
import { filterRows, sortRows, vorbereiten, type Sort, type TabRow, type Zustand } from "@/lib/akademie/tabelle";
import styles from "./AkademieTabelle.module.css";

const ZUSTAND_TEXT: Record<Zustand, string> = {
  faellig: "heute fällig",
  spaeter: "später",
  offen: "offen",
  fertig: "alles erhalten",
  unklar: "zurückgestellt",
};
const tag = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.` : "");

export function AkademieTabelle({ rows, stand, starStand }: { rows: TabRow[]; stand: string; starStand?: string | null }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("zustand");
  const sichtbar = useMemo(() => sortRows(filterRows(rows, q), sort), [rows, q, sort]);
  const [auswahl, setAuswahl] = useState<Set<string>>(new Set());
  const [kopiert, setKopiert] = useState<"" | "ok" | "fehler">("");
  const vorbereitung = useMemo(() => vorbereiten(rows, auswahl), [rows, auswahl]);
  const umschalten = (key: string) => {
    setKopiert("");
    setAuswahl((alt) => { const n = new Set(alt); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  };
  const heuteFaellig = rows.filter((r) => r.auswaehlbar && r.zustand === "faellig").map((r) => r.key);
  const kopieren = async () => {
    try { await navigator.clipboard.writeText(vorbereitung.text); setKopiert("ok"); } catch { setKopiert("fehler"); }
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
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Streamer, Gruppe oder Lektion suchen" />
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
        <p className={styles.anzahl} aria-live="polite">{sichtbar.length} von {rows.length} Streamern · {auswahl.size} ausgewählt</p>
        <button type="button" className={styles.knopf} onClick={() => { setAuswahl(new Set(heuteFaellig)); setKopiert(""); }} disabled={heuteFaellig.length === 0}>
          Alle heute fälligen auswählen ({heuteFaellig.length})
        </button>
        <button type="button" className={styles.knopfLeise} onClick={() => { setAuswahl(new Set()); setKopiert(""); }} disabled={auswahl.size === 0}>
          Auswahl leeren
        </button>
      </div>

      {sichtbar.length === 0 ? (
        <p className={styles.leer}>Kein Streamer passt zu „{q}“. Suche nach einem anderen Namen oder einer Gruppe.</p>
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
            <div className={styles.vKnoepfe}>
              <button type="button" className={styles.knopf} onClick={kopieren} disabled={vorbereitung.items.length === 0}>Liste kopieren</button>
              <button type="button" className={styles.knopfGesperrt} disabled aria-describedby="senden-gesperrt">Senden</button>
            </div>
            <p id="senden-gesperrt" className={styles.gesperrt}>
              Senden ist gesperrt: Es geht nichts an Creator raus, auch nicht über den Z Fold, bis Nesip ausdrücklich „senden“ freigibt.
            </p>
            {kopiert === "ok" ? <p className={styles.leise}>Liste in die Zwischenablage kopiert.</p> : null}
            {kopiert === "fehler" ? <p className={styles.gesperrt}>Kopieren nicht möglich. Erlaube die Zwischenablage im Browser und versuche es noch einmal.</p> : null}
          </>
        )}
      </section>
    </section>
  );
}
