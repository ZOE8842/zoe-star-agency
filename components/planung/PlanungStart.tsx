"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import type { campaign } from "@/lib/planung/core";
import { guide } from "./guide";
import { dateLabel, emptyWeek, PushFields, type Language, type PushAnswer } from "./PushFields";
import styles from "./PushFields.module.css";

const notes = {
  not_connected: "Die Wochenliste ist noch nicht verbunden.",
  failed: "Die Wochenliste konnte nicht geladen oder geprüft werden.",
  empty: "Für diese Woche sind keine DE-Empfänger freigegeben.",
  ready: "Formularvorschau für die deutsche Agentur.",
  outdated: "Die vorliegende Liste gehört zu einer anderen Woche.",
  stale: "Die Wochenliste ist veraltet oder unvollständig.",
  // 7.1.13: Frist abgelaufen, Abgleich war vollstaendig
  closed: "Runde abgeschlossen. Die Abgabefrist ist abgelaufen.",
};
type Props = { week: ReturnType<typeof campaign>; issue: keyof typeof notes };

export function PlanungStart({ week, issue }: Props) {
  const [language, setLanguage] = useState<Language>("DE");
  const [dark, setDark] = useState(false);
  const [answer, setAnswer] = useState<PushAnswer>({times: emptyWeek(), skip: false});
  // ZOE 1.6.3: folgt dem Schalter in der Leiste; Land fuer Logo bzw. FR-Hinweis
  // Codex P3: null bis das Land bekannt ist -> keine Marke in der Serverausgabe
  const [fr, setFr] = useState<boolean | null>(null);
  useEffect(() => {
    const sync = () => {
      try { setDark(localStorage.getItem("zoe.color.v1") === "black"); } catch {}
    };
    sync();
    // Nr. 37: gesperrtes Cookie wirft nicht mehr (sonst fehlte der zoe-color-Listener). Nicht lesbar heisst
    // "Land unbekannt" (null, keine Marke), nie eine geratene Wahl (MARKT-0806).
    try { setFr(/(?:^|; )zoe_admin_region=FR/.test(document.cookie)); } catch {}
    window.addEventListener("zoe-color", sync);
    return () => window.removeEventListener("zoe-color", sync);
  }, []);
  const g = guide[language];
  function toggle() {
    setDark(!dark);
    try { localStorage.setItem("zoe.color.v1", dark ? "white" : "black"); } catch {}
    window.dispatchEvent(new Event("zoe-color"));
  }
  return <section className={styles.root} data-theme={dark ? "dark" : "light"}>
    <div className={styles.container}>
      <div className={styles.toolbar}>
        {fr === null ? <span aria-hidden style={{ display: "inline-block", width: 52, height: 52 }} /> : fr ? <strong role="status">Push nur für Deutschland</strong> : <a href="/portal/admin/zoe/heute" aria-label="ZOE★ Star Agency · Dashboard"><Image src="/brand/zoe-de-161.webp" alt="ZOE★ Star Agency" width={52} height={52} unoptimized /></a>}
        <div><small>DE · Push-Planung</small>
          <h1>{dateLabel(week.start).slice(0,6)} – {dateLabel(week.dates[4])}</h1></div>
        <button type="button" onClick={toggle} aria-pressed={dark}>Dunkelmodus</button>
      </div>
      <aside className={styles.warning} role="status">
        <div><strong>{notes[issue]}</strong>
        <p>Nur Formularvorschau. Speichern, persönliche Links, Versand und Yang-Export sind gesperrt.</p></div>
        {issue !== "ready" && <button type="button" onClick={() => window.location.reload()}>Neu laden</button>}
      </aside>
      <div className={styles.grid}>
        <section className={styles.info}>
          <div className={styles.tools}><strong>Creator-Vorschau</strong>
            <select aria-label="Sprache der Vorschau" value={language}
              onChange={e=>setLanguage(e.target.value as Language)}>
              <option value="DE">Deutsch</option><option value="FR">Français</option><option value="TR">Türkçe</option>
            </select>
          </div>
          <div lang={language.toLowerCase()}>
            <h2>{g.title}</h2><p>{g.intro}</p>
            <p><strong>{g.start}</strong> {g.sample}</p>
            <div className={styles.deadline}><strong>{g.deadline}</strong>
              <p>{g.days[6]} {dateLabel(week.sunday)} → {g.days[0]} {dateLabel(week.deadline)} · 00:00 (Berlin)</p>
            </div>
            <details><summary>{g.prepare}</summary>{g.tips.map(t=><p key={t}>{t}</p>)}</details>
          </div>
          <p>{week.closed ? "Reguläre Frist abgelaufen" : "Reguläre Frist läuft"} · Stand beim Laden</p>
          <a href="/portal/admin/zoe/heute">Zurück zum Dashboard</a>
        </section>
        <PushFields dates={week.dates} language={language} value={answer} change={setAnswer} />
      </div>
    </div>
  </section>;
}
