// /portal/admin/akademie · ZOE Akademie 1.4 (Agent 07, lokaler Einbau 20.12.2026).
//
// Zugriff: requireAdmin() (Sitzung, Rolle, Portalpause) UND portal_is_allowed_admin().
// Daten nur lesend aus dem Akademie-Datenstand (lib/akademie/snapshot.ts). Anzeige der
// Lektionen über die Codex-Komponente Akademie (components/planung/Akademie.tsx).
// Z-Fold: ausschließlich Simulation. Es gibt keinen Knopf und keinen Endpunkt, der
// etwas an ein Gerät oder an Creator schickt. Versand macht Nesip selbst.

import type { Metadata } from "next";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/access-once";
import { academyPreview } from "@/lib/planung/akademie";
import { Akademie } from "@/components/planung/Akademie";
import { loadAkademie } from "@/lib/akademie/snapshot";
import { buildFoldOrder, FOLD_MODE, type FoldOrder } from "@/lib/akademie/fold";
import { berlinDate } from "@/lib/push/time";
import styles from "@/components/planung/Akademie.module.css";
import { buildStatusRows, type GradRow } from "@/lib/akademie/status";
import { buildTabRows } from "@/lib/akademie/tabelle";
import { AkademieTabelle } from "@/components/planung/AkademieTabelle";
import type { SupabaseClient } from "@supabase/supabase-js";

// 1.7: Graduierung je Handle aus creator_backstage_meta (0059), nur lesen über die Admin-Sitzung (RLS)
async function loadGrad(sb: SupabaseClient, handles: string[]): Promise<GradRow[] | null> {
  const out: GradRow[] = [];
  try {
    for (let i = 0; i < handles.length; i += 200) {
      const { data, error } = await sb
        .from("creator_backstage_meta")
        .select("tiktok_handle_normalized, graduation_status_label, management_period_start, is_new_creator, synced_at, markt:raw_snapshot->>market, creator_id:raw_snapshot->>creator_id")
        .in("tiktok_handle_normalized", handles.slice(i, i + 200));
      if (error) return null;
      out.push(...((data ?? []) as GradRow[]));
    }
    return out;
  } catch {
    return null;
  }
}

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ZOE · Akademie", robots: { index: false, follow: false } };

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" }) : "–";
const day = (d: string) => d.slice(8, 10) + "." + d.slice(5, 7) + ".";

function FoldBlock({ order, label }: { order: FoldOrder; label: string }) {
  return (
    <article data-market={order.market}>
      <h3>{label}</h3>
      <p>
        <strong>{order.jobs.length} heute fällig</strong> · {order.later.length} später · {order.held} zurückgestellt
        {order.skipped ? ` · ${order.skipped} schon geplant` : ""}
      </p>
      {order.jobs.length > 0 && (
        <details>
          <summary>Auftrag ansehen (Simulation)</summary>
          <ul>
            {order.jobs.map((j) => (
              <li key={j.key}>@{j.handle} · {j.title}</li>
            ))}
          </ul>
        </details>
      )}
      {order.later.length > 0 && (
        <details>
          <summary>Später fällig</summary>
          <ul>
            {order.later.map((j) => (
              <li key={j.key}>{day(j.dueOn)} · @{j.handle} · {j.title}</li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}

export default async function AkademiePage() {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) {
    return <main style={{ padding: 24, fontFamily: "system-ui, sans-serif" }}>Kein Zugriff. Dieses Konto ist nicht als Admin freigegeben.</main>;
  }
  const state = await loadAkademie(Date.now(), supabase);
  if (state.kind !== "ok") {
    if (state.kind === "failed") console.info("[akademie]", state.message);
    return (
      <div data-zoe-surface="">
      <main className={styles.panel}>
        <h2>Akademie</h2>
        {/* B3 20.12.: klarer Hinweis statt leerer Seite */}
        <section role="status" aria-live="polite" style={{ border: "1px solid currentColor", borderRadius: 12, padding: 16, marginTop: 12 }}>
          <p><strong>{state.kind === "not_connected" ? "Schulungsliste nicht verbunden" : "Schulungsliste nicht lesbar"}</strong></p>
          <p>
            {state.kind === "not_connected"
              ? "Der Schulungsstand (Gruppen, Versandliste, Backstage-Abgleich) kommt vom Haupt-PC und ist in dieser Umgebung noch nicht angekommen."
              : state.message}
          </p>
          <p>Deshalb gibt es hier gerade keine Lektionen und keine Aufträge. Es wird nichts gesendet, der Z Fold bleibt gesperrt.</p>
          <small>Weg: Haupt-PC liefert den Datenstand an die Datenbank (Tabelle academy_snapshots, Entwurf 0074). Creator-Listen liegen nie in Vercel-Variablen.</small>
        </section>
      </main>
      </div>
    );
  }
  const { data, facts, meta } = state;
  const grad = await loadGrad(supabase, state.profiles.map((p) => p.handle.toLowerCase()));
  const statusRows = buildStatusRows(state.profiles, grad, state.starSource);
  const today = berlinDate(new Date());
  const orders = (["DE", "FR"] as const).flatMap((m) => {
    const pv = academyPreview(data, m);
    return pv.ok ? [{ m, order: buildFoldOrder(pv.batches, facts, m, today) }] : [];
  });

  // Tabelle (Nesip 22.12.): eine Zeile je Streamer. Fälligkeit nur bei frischem Gruppenabgleich.
  const alleJobs = meta.stale ? null : {
    today: orders.flatMap(({ order }) => order.jobs.map((x) => ({ id: x.id, lessonId: x.lessonId, dueOn: x.dueOn }))),
    later: orders.flatMap(({ order }) => order.later.map((x) => ({ id: x.id, lessonId: x.lessonId, dueOn: x.dueOn }))),
  };
  const tabRows = buildTabRows(state.profiles, data.lessons, statusRows, alleJobs);
  // Codex P2: Star-Stand je Markt (DE/FR können unterschiedliche Wochenvergleiche haben), gleiches Datum nur einmal
  const tagDe = (at?: string) => (at ? `${at.slice(8, 10)}.${at.slice(5, 7)}.` : null);
  const sDe = tagDe(state.starSource.DE?.at), sFr = tagDe(state.starSource.FR?.at);
  const starStand = sDe && sFr ? (sDe === sFr ? sDe : `DE ${sDe}, FR ${sFr}`) : sDe ? `DE ${sDe}` : sFr ? `FR ${sFr}` : null;
  const stand = `Quelle ${meta.source === "datenbank" ? `Datenbank, geliefert ${when(meta.receivedAt ?? null)}` : meta.source === "datei" ? "lokale Datei" : "–"} · Gruppen ${when(meta.rosterAt)}${meta.stale ? " (älter als 48 Std., Fälligkeit nicht berechnet)" : ""} · Versandliste ${when(meta.listAt)} · Star ${state.starSource.DE?.at ?? "–"} · LIVE PRO ohne Quelle je Person`;

  return (
    <main data-zoe-surface="">
      <AkademieTabelle rows={tabRows} stand={stand} starStand={starStand} />
      <details className={styles.panel}>
        <summary>Abgleich, Lektionen und Auftragsvorschau (Simulation)</summary>
        <Akademie snapshot={data} />
      <section className={styles.panel} aria-label="Z-Fold-Auftrag">
          <h2>Z-Fold-Auftrag</h2>
          <small>
            Modus {FOLD_MODE === "simulation" ? "Simulation" : "–"} · Z Folds gesperrt · kein Versand · Gruppen {when(meta.rosterAt)} · Versandliste {when(meta.listAt)}
            {" "}· Quelle {meta.source === "datenbank" ? `Datenbank (geliefert ${when(meta.receivedAt ?? null)})` : meta.source === "datei" ? "lokale Datei" : "–"}
          </small>
          <p>
            {meta.blocked} gesperrt · {meta.unresolved} Gruppenname ohne Zuordnung · {meta.unknownHistory} Verlauf unklar · {meta.renamed} umbenannt
            {meta.multiMarket ? ` · ${meta.multiMarket} in DE und FR` : ""}
          </p>
          {/* 1.7: Backstage-Berechtigung und Gruppenmitgliedschaft getrennt, je Handle (nicht nach Anzahl) */}
          {meta.backstage ? (
            <details>
              <summary>
                Backstage DE {meta.backstage.listed}{meta.backstage.complete ? "" : " (unvollständig)"} · Stand {meta.backstage.at ?? "–"} ·
                in DE-Gruppen {meta.backstage.inGroups} · Backstage ohne Gruppe {meta.backstage.backstageNotInGroups.length} ·
                DE-Gruppe ohne Backstage {meta.backstage.groupNotInBackstage.length}
                {meta.backstage.withoutHandle ? ` · ${meta.backstage.withoutHandle} ohne Benutzername` : ""}
                {meta.backstage.idChanged.length ? ` · ${meta.backstage.idChanged.length} mit geänderter ID (zurückgestellt)` : ""}
              </summary>
              <p>Backstage ohne Gruppe (keine Schulung, außer Ausnahme): {meta.backstage.backstageNotInGroups.map((h) => "@" + h).join(", ") || "–"}</p>
              <p>DE-Gruppe ohne Backstage-Eintrag: {meta.backstage.groupNotInBackstage.map((h) => "@" + h).join(", ") || "–"}</p>
              <p>Dauerhafte Ausnahmen: {meta.backstage.exceptions.map((h) => "@" + h).join(", ") || "–"}</p>
            </details>
          ) : (
            <p>Backstage-Abgleich: – (nicht im Datenstand)</p>
          )}
          {meta.stale ? (
            <p><strong>Gruppenabgleich älter als 48 Stunden oder unvollständig.</strong> Vor einem Auftrag die Gruppen neu lesen.</p>
          ) : (
            <div className={styles.grid}>
              {orders.map(({ m, order }) => (
                <FoldBlock key={m} order={order} label={m === "DE" ? "Deutschland" : "Frankreich"} />
              ))}
            </div>
          )}
        </section>

      </details>
    </main>
  );
}
