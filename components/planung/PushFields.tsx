"use client";

import { startWindow, type SlotRow } from "@/lib/planung/core";
import { guide } from "./guide";
import styles from "./PushFields.module.css";

export type PushAnswer = { times: SlotRow; skip: boolean };
export function emptyWeek(): SlotRow { return ["", "", "", "", ""]; }
export type Language = keyof typeof guide;
export const dateLabel = (iso: string) => iso.split("-").reverse().join(".");

// Gemeinsames Eingabefeld für die Vorschau und den persönlichen DE-Wochenlink.
// Der Aufrufer verantwortet Identität, Frist, Versionsprüfung und Speicherung.
export function PushFields({ language, dates, value, change, disabled = false }: {
  language: Language;
  dates: string[];
  value: PushAnswer;
  change: (next: PushAnswer) => void;
  disabled?: boolean;
}) {
  const g = guide[language];
  const first = value.times.find(Boolean);
  function setTime(i: number, time: string) {
    const times: SlotRow = [...value.times];
    times[i] = time;
    change({ times, skip: false });
  }
  return <section className={styles.sheet} lang={language.toLowerCase()}>
    <h2>{g.name}</h2><p>{g.rule}</p>
    <small>{g.zone}</small>
    <fieldset disabled={disabled || value.skip}>
      {dates.map((date, i) => <div key={date} className={styles.row}>
        <label htmlFor={"push-" + date}>{g.days[i+2]} {dateLabel(date).slice(0,6)}</label>
        <input id={"push-" + date} type="time" step={60} value={value.times[i]}
          onChange={e => setTime(i, e.target.value)} />
        <button type="button" disabled={!value.times[i]} aria-label={g.clear + " " + g.days[i+2]}
          onClick={() => setTime(i, "")}>×</button>
        {value.times[i] && <output htmlFor={"push-" + date}>
          {g.live} · {startWindow(i, value.times[i], g.days)}
        </output>}
      </div>)}
      <button className={styles.fill} type="button" disabled={!first || value.times.every(Boolean)}
        onClick={() => { if (first) change({ times: value.times.map(t => t || first) as SlotRow, skip: false }); }}>
        {g.fill}
      </button>
    </fieldset>
    {/* Integration 1.4 (Codex-P2 aus 1.3): "kein Push" behaelt die Zeiten; gespeichert
        wird bei skip trotzdem nichts (PushLink sendet dann no_push mit leeren Slots). */}
    <label className={styles.skip}>
      <input type="checkbox" checked={value.skip} disabled={disabled}
        onChange={e => change({ skip: e.target.checked, times: value.times })} />
      {g.skip}
    </label>
  </section>;
}
