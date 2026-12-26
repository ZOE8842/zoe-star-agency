// /portal/admin/planung · ZOE Planung 1.0 + Push 1.2, lokaler Einbau 19.12.2026.
//
// Zugriff: requireAdmin() (Sitzung, Rolle, Portalpause) UND portal_is_allowed_admin().
// Danach IMMER der volle Seitenrahmen (Antwort 23:30): Logo, Navigation, KW, Frist, Nachricht,
// Formularvorschau. Ohne verbundene Creator-Liste: Hinweis + "Erneut laden", keine Nullwerte,
// Speichern/Export/Links aus. Zustände: fehlt / veraltet / leer / vollständig.
//
// Quellen in dieser Reihenfolge:
//   1. Datenbank 0070 (Wochenempfänger + Antworten), nur lesen      -> echter Weg, Migration noch nicht eingespielt
//   2. Datenstand-Datei ZOE_PLANUNG_SNAPSHOT (nur lokal, außerhalb des Repos)
//   3. fiktive Testprofile (ZOE_PLANUNG_TESTPROFILE=1, nie in Produktion)
//   4. sonst: Zustand "fehlt"
// Nesips Entscheidungen 19.12.: FR keine Pushes, nur einzeln anschreiben, Versand nur durch Nesip.

import { cookies } from "next/headers";
import type { Metadata } from "next";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/access-once";
import { addDays, campaign, FR_ENABLED, pushWeek, textsDE, type PlanInput } from "@/lib/planung/core";
import { PlanungStart } from "@/components/planung/PlanungStart";
import { loadSnapshot, readSnapshotFile } from "@/lib/planung/snapshot";
import { testProfilesEnabled, testSnapshot } from "@/lib/planung/testprofiles";
import { loadWeekOverview, pushStoreConnected, rosterState, snapshotSyncIssue, type RosterState } from "@/lib/push/admin";
import { rosterRows } from "@/lib/push/roster";
import { GeraeteArchiv } from "./GeraeteArchiv";
import { PushRunde } from "./PushRunde";
import { berlinDate, pushDeadline, testWeek } from "@/lib/push/time";
import { pushDates, personalMessage } from "@/lib/push/dates";
import { PlanungClient } from "./PlanungClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ZOE · Planung", robots: { index: false, follow: false } };

const STATE_TEXT: Record<RosterState, string> = {
  fehlt: "Creator-Liste noch nicht verbunden",
  veraltet: "Creator-Liste veraltet oder unvollständig",
  leer: "Creator-Liste verbunden, für diese Woche ohne Empfänger",
  vollstaendig: "Creator-Liste vollständig",
};

export default async function PlanungPage() {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) {
    return (
      <main style={{ padding: 24, fontFamily: "system-ui, sans-serif" }}>
        Kein Zugriff. Dieses Konto ist nicht als Admin freigegeben.
      </main>
    );
  }
  // ZOE 1.6.3 (B3-Pruefung): Push gibt es nur fuer DE. Bei gewaehltem FR fuehrt auch kein
  // Umweg (z. B. Akademie -> Planung) in die DE-Runde: nur der Hinweis, keine DE-Daten.
  if ((await cookies()).get("zoe_admin_region")?.value === "FR") {
    return (
      <div data-zoe-surface="">
        <main style={{ maxWidth: 640, margin: "0 auto", padding: "24px 16px", fontFamily: "DM, system-ui, sans-serif" }}>
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Push-Planung nur für Deutschland</h1>
          <p style={{ margin: "0 0 16px" }}>
            Frankreich (ZOE★ Star France) hat keinen Push. Für die Push-Runde oben über die Flagge auf Deutschland wechseln.
          </p>
          <a href="/portal/admin/zoe/heute" style={{ display: "inline-flex", alignItems: "center", minHeight: 44, padding: "0 16px", borderRadius: 12, border: "1px solid currentColor", fontWeight: 600 }}>
            Zum Dashboard
          </a>
        </main>
      </div>
    );
  }
  const now = new Date();
  const today = berlinDate(now);
  const week = testWeek(now);

  let data: PlanInput = { today, asOf: "–", market: "DE", groups: [], people: [], lessons: [], plans: {} };
  let state: RosterState = "fehlt";
  let source = "keine Quelle";
  let detail = "";
  let otherWeek = false; // Datenstand gehört zu einer anderen Push-Woche

  const db = await loadWeekOverview(supabase, week);
  const snap = db ? await readSnapshotFile() : await loadSnapshot(supabase);
  if (db) {
    data = { ...data, asOf: (db.rosterSource === "backstage-teamliste" ? "Gruppenstand aus Backstage (ohne Fold) · " : db.rosterSource === "haupt-pc" ? "Gruppen-Lesung · " : "") + "Empfängerabgleich " + (db.rosterSyncedAt ? new Date(db.rosterSyncedAt).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" }) : "–"), people: db.people, plans: db.plans };
    state = db.state; source = "Datenbank";
  } else {
    if (snap.kind === "ok") {
      data = snap.data;
      const { rows, problems } = rosterRows(data);
      state = rosterState(snap.rosterAt, problems.length === 0, rows.filter(r => r.eligible).length, now.getTime());
      otherWeek = pushWeek(data.today) !== week;
      if (otherWeek) state = "veraltet";
      source = "Datenstand-Datei (lokal)";
    } else if (testProfilesEnabled()) {
      data = testSnapshot(today);
      state = "vollstaendig"; source = "Testprofile (fiktiv)";
    } else {
      detail = snap.message; // nur intern sichtbar im Protokoll, nicht als Variablenname anzeigen
      console.info("[planung] Creator-Liste nicht verbunden:", detail);
    }
  }

  const d = pushDates(week, "DE");
  // 7.1.13 (Befund 05): Frist abgelaufen und Abgleich war vollstaendig -> die Runde ist abgeschlossen,
  // nicht "veraltet". Nur der Text aendert sich; Speichern, Links und Export bleiben gesperrt.
  const closed = !!db && db.rosterComplete && state === "veraltet" && now >= pushDeadline(week);
  const title = closed ? "Runde abgeschlossen (Abgabefrist abgelaufen)" : STATE_TEXT[state];
  const status = {
    state,
    title,
    source,
    week,
    weekLabel: d.range,
    kw: isoWeek(week),
    deadline: `${d.deadlineTitle} (Montag, ${d.monShort} 00:00 Uhr Berliner Zeit)`,
    deadlinePassed: now >= pushDeadline(week),
    message: personalMessage(week, "DE", "{{link}}"),
  };
  const locked = state !== "vollstaendig";
  const options = {
    allowFR: FR_ENABLED,
    // Push nur DE (FR endet oben mit einem Hinweis)
    logo: "/brand/zoe-de-161.webp",
    locked,
    lockedText: locked ? title + " · Speichern, Export und Links sind deaktiviert" : "",
    savedText: "Geprüft · nur in dieser Ansicht übernommen, nicht gespeichert",
    note: ["Quelle: " + source, "FR ohne Push (nicht Elite)", "Stand " + data.asOf].join(" · "),
    texts: { DE: textsDE(week) },
  };
  const storeConnected = db ? true : await pushStoreConnected(supabase, week);
  const syncIssue = snap.kind === "ok" ? snapshotSyncIssue(snap.data.today, snap.rosterAt, week, now.getTime()) : null;
  const canSync = storeConnected && snap.kind === "ok" && !syncIssue;
  // Eine gespeicherte Runde funktioniert unabhängig von der Importdatei.
  // Keine Pfade oder internen Konfigurationsnamen an den Browser geben.
  const syncHint = !storeConnected ? "Der Push-Speicher ist nicht erreichbar."
    : snap.kind === "not_connected" ? "Für einen erneuten Import ist keine Wochenliste angebunden."
    : snap.kind === "failed" ? "Die Wochenliste konnte nicht gelesen oder eindeutig zugeordnet werden."
    : syncIssue;
  // 1.3: gemeinsame Formularvorschau (PushFields, DE/FR/TR, Berliner Frist, LIVE-Startfenster)
  const issue = state === "vollstaendig" ? "ready" : state === "leer" ? "empty" : closed ? "closed" : state === "veraltet" ? "stale" : "not_connected";
  return (
    <div data-zoe-surface="">
      <PlanungClient snapshot={data} options={options} status={status} />
      {/* 05/06: Wochenrunde (0070) mit Links und Yang-Export */}
      <PushRunde key={week} week={week} connected={storeConnected && state === "vollstaendig"} canSync={canSync} syncHint={syncHint} storageReady={storeConnected} listStatus={status.title} />
      {storeConnected && <GeraeteArchiv key={"archiv-" + week} latest={addDays(week, -14)} />}
      {storeConnected && syncIssue && <p role="status">Wochenliste nicht importierbar. {syncIssue}</p>}
      <details open={locked}>
        <summary style={{ padding: 14, cursor: "pointer", fontWeight: 700 }}>Platinum Push · Creator-Vorschau DE / FR / TR</summary>
        {otherWeek ? <PlanungStart week={campaign(now)} issue="outdated" /> : <PlanungStart week={campaign(now)} issue={issue} />}
      </details>
    </div>
  );
}

function isoWeek(date: string): number {
  const d = new Date(date + "T12:00:00Z");
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d.getTime() - first.getTime()) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
}
