"use client";
// ZOE Akademie · eine Zeile je Streamer (Wunsch Nesip 22.12.2026). Nur Anzeige: Suche und Sortierung
// laufen im Browser, es gibt keinen Knopf, der etwas sendet. Daten kommen fertig vom Server.

import { useMemo, useState } from "react";
import { filterRows, sortRows, type Sort, type TabRow, type Zustand } from "@/lib/akademie/tabelle";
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
      <p className={styles.anzahl} aria-live="polite">{sichtbar.length} von {rows.length} Streamern</p>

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
                    <span className={styles.handle}>@{r.handle}</span>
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
    </section>
  );
}
