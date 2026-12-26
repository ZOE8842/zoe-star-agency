// /portal/admin/scouting · Recruiting-Zentrale (19.12.2026)
//
// iPhone zuerst (03-iPhone-Dashboard.md, 00-ERST-LESEN-ZOE.md §1/§4):
//   1. Bestaetigte Treffer (Alarme aus live_alerts) mit Zaehler zuerst.
//   2. Offene Pruefungen getrennt (gleiche Auswahl-Logik wie das LIVE-Raster).
//   3. Akten mit Status-Filter, Link zum Profil.
//   4. Supporter-Watchlist (nur sec_uid, deaktivieren statt loeschen).
// Fehlt eine Quelle: "Noch nicht verbunden" statt einer erfundenen Null.
// Zugriff: requireAdmin UND portal_is_allowed_admin (0066); RLS in 0068/0069.
// Keine Nachricht, keine Einladung, kein automatisches Anschreiben.

import type { ReactNode } from "react";
import Link from "next/link";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { ZOE_START } from "@/lib/zoe-ui/entry";
import { PortalNav } from "@/components/PortalNav";
import { MobileBackWrapper } from "@/components/mobile/MobileBackWrapper";
import { hasLiveAccess } from "@/lib/live/access-once";
import { feedWindowText } from "@/lib/live/view";
import { loadCentral, type CentralView, type OpenCheck, type Section } from "@/lib/recruiting/data";
import { CHECK_LABEL } from "@/lib/recruiting/hints";
import { shortId } from "@/lib/recruiting/handle";
import { isRecruitStatus, RECRUIT_STATUSES, STATUS_LABEL, type RecruitStatus } from "@/lib/recruiting/status";
import { fmtAgo, fmtDateTime, fmtTime } from "@/lib/recruiting/format";
import { AutoRefresh, SeenButton, WatchlistPanel, type WatchItem } from "./client";
import { WatchlistJump } from "./WatchlistJump";

export const dynamic = "force-dynamic";

const card = "rounded-2xl border border-champagne/15 bg-white/[0.03] p-4";
const h2 = "text-sm font-semibold tracking-wide text-cream mb-2";

function Muted({ children }: { children: ReactNode }) {
  return <p className="text-sm text-cream/70">{children}</p>;
}

function sectionText(s: Section<unknown>): string | null {
  if (s.state === "not_connected") return "Noch nicht verbunden.";
  if (s.state === "error") return "Abruf fehlgeschlagen. Das heißt nicht, dass es nichts gibt.";
  return null;
}

function feedConnected(v: CentralView): boolean {
  return v.live.connected && (v.live.feed.DE !== "not_connected" || v.live.feed.FR !== "not_connected");
}

export default async function RecruitingPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { supabase, profile } = await requireAdmin();
  const allowed = await hasLiveAccess(supabase);
  const sp = await searchParams;
  const status: RecruitStatus | null = isRecruitStatus(sp.status) ? sp.status : null;
  const now = Date.now();
  const view = allowed ? await loadCentral(supabase, now, status) : null;

  return (
    <>
      <PortalNav
        userId={profile.id}
        displayName={profile.display_name}
        email={profile.email}
        avatarUrl={profile.avatar_url}
        isAdmin={true}
        isManager={false}
      />
      <main className="container-luxe py-5 md:py-10 pb-[calc(6rem+env(safe-area-inset-bottom))]">
        <MobileBackWrapper fallbackHref="/portal/admin" label="Zurück zu Master">
          {view ? (
            <>
              <Central view={view} status={status} />
              <WatchlistJump />
            </>
          ) : (
            <div className={`${card} text-cream/80 text-sm`}>
              Kein Zugriff. Dieses Konto ist nicht als Admin für das Recruiting freigegeben (portal_settings.admin_ids).
            </div>
          )}
        </MobileBackWrapper>
      </main>
    </>
  );
}

function Central({ view, status }: { view: CentralView; status: RecruitStatus | null }) {
  const now = view.generatedAt;
  const connected = feedConnected(view);
  const alerts = view.alerts.state === "ok" ? view.alerts.data : [];
  const unseenListed = alerts.filter((a) => !a.seen).length;
  const profiles = view.profiles.state === "ok" ? view.profiles.data : null;
  const checks = view.openChecks.state === "ok" ? view.openChecks.data : null;
  const pending = (checks ?? []).filter((c) => c.kind === "pending");
  const unclear = (checks ?? []).filter((c) => c.kind === "unclear");
  const checksText =
    view.openChecks.state === "error" ? "Abruf fehlgeschlagen" : !connected || !checks ? "Noch nicht verbunden" : null;

  let hitValue: string;
  let hitNote: string;
  if (!connected || view.alerts.state !== "ok") {
    hitValue = "–";
    hitNote = view.alerts.state === "error" ? "Abruf fehlgeschlagen" : "Noch nicht verbunden";
  } else if (!view.live.alertsArmed) {
    hitValue = "–";
    hitNote = "Alarme noch nicht aktiviert";
  } else if (view.alertsUnseen === null) {
    hitValue = "–";
    hitNote = "Anzahl unbekannt";
  } else {
    // exakter Zaehler (count), unabhaengig von der begrenzten Liste
    hitValue = String(view.alertsUnseen);
    hitNote = "neu · letzte 24 Std.";
  }

  return (
    <div className="text-cream">
      <AutoRefresh />
      <div className="flex items-baseline justify-between gap-3 mb-4">
        <div>
          <p className="eyebrow mb-1">Admin</p>
          <h1 className="heading-display text-cream text-3xl md:text-4xl">Recruiting</h1>
        </div>
        <p className="text-right text-xs text-cream/60 tabular-nums">
          Stand {fmtTime(now)} Uhr
          <br />
          Feed {view.live.lastFeedSuccessAt === null ? "nie" : fmtAgo(view.live.lastFeedSuccessAt, now)}
        </p>
      </div>

      {/* Zaehler */}
      <div className="grid grid-cols-2 gap-3">
        <a href="#treffer" className={`${card} block`}>
          <p className="text-xs text-cream/60">Bestätigte Treffer</p>
          <p className="text-4xl font-semibold tabular-nums text-champagne leading-tight">{hitValue}</p>
          <p className="text-xs text-cream/60">{hitNote}</p>
        </a>
        <a href="#pruefungen" className={`${card} block`}>
          <p className="text-xs text-cream/60">Offene Prüfungen</p>
          <p className="text-4xl font-semibold tabular-nums leading-tight">{checksText ? "–" : pending.length}</p>
          <p className="text-xs text-cream/60">{checksText ?? `LIVE-Status unklar: ${unclear.length}`}</p>
        </a>
      </div>

      <div className="mt-3 flex flex-wrap gap-2 text-xs text-cream/60">
        <span>DE: {feedText(view.live.feed.DE, view.generatedAt)}</span>
        <span>·</span>
        <span>FR: {feedText(view.live.feed.FR, view.generatedAt)}</span>
      </div>

      <Link
        href="/portal/admin/scouting/live"
        className="mt-4 flex items-center justify-between rounded-2xl bg-champagne px-4 py-3 text-ink font-semibold"
      >
        LIVE-Raster öffnen <span aria-hidden>→</span>
      </Link>

      {/* Treffer */}
      <section id="treffer" className={`${card} mt-5`}>
        <h2 className={h2}>Treffer · letzte 24 Std.</h2>
        {sectionText(view.alerts) ? (
          <Muted>{sectionText(view.alerts)}</Muted>
        ) : !connected ? (
          <Muted>Noch nicht verbunden. Der Dienst auf dem Haupt-PC hat noch keine Raumdaten geliefert.</Muted>
        ) : alerts.length === 0 ? (
          <Muted>
            {view.live.alertsArmed
              ? "Kein bestätigter Treffer in den letzten 24 Stunden."
              : "Alarme sind noch nicht aktiviert. Es gibt daher keine Treffer."}
          </Muted>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {alerts.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                <Link href={`/portal/admin/scouting/${encodeURIComponent(a.creatorId)}`} className="min-w-0">
                  <p className={`truncate ${a.seen ? "text-cream/60" : "text-cream font-semibold"}`}>@{a.handle}</p>
                  <p className="text-xs text-cream/55">
                    {a.market} · Alarm {fmtDateTime(a.createdAt)} · geprüft {fmtTime(a.checkedAt)}
                  </p>
                </Link>
                {!a.seen && <SeenButton id={a.id} />}
              </li>
            ))}
          </ul>
        )}
        {view.alerts.state === "ok" && view.alertsUnseen !== null && view.alertsUnseen > unseenListed && (
          <p className="mt-2 text-xs text-amber-300">
            {view.alertsUnseen - unseenListed} weitere ungesehene Treffer nicht angezeigt. Die neuesten zuerst als gesehen markieren.
          </p>
        )}
      </section>

      {/* Offene Pruefungen */}
      <section id="pruefungen" className={`${card} mt-4`}>
        <h2 className={h2}>Offene Prüfungen</h2>
        {checksText ? (
          <Muted>{checksText}.</Muted>
        ) : pending.length + unclear.length === 0 ? (
          <Muted>Keine offenen Prüfungen bei frisch erfassten LIVEs der Masterliste.</Muted>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {[...pending, ...unclear].map((c) => (
              <OpenCheckRow key={`${c.market}:${c.roomId}:${c.kind}`} c={c} now={now} />
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-cream/50">
          Nur ein aktuelles „einladbar“ aus Backstage zählt. Unbekannt, Fehler, alt und gebunden bleiben getrennt.
        </p>
      </section>

      {/* Akten */}
      <section className={`${card} mt-4`}>
        <h2 className={h2}>Akten</h2>
        {!profiles ? (
          <Muted>{view.profiles.state === "not_connected" ? "Noch nicht eingerichtet (Migration 0069 fehlt)." : "Abruf fehlgeschlagen."}</Muted>
        ) : (
          <>
            <nav className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1" aria-label="Status-Filter">
              <FilterChip href="/portal/admin/scouting" active={status === null} label={`Alle ${profiles.total ?? "–"}`} />
              {RECRUIT_STATUSES.map((s) => (
                <FilterChip
                  key={s}
                  href={`/portal/admin/scouting?status=${s}`}
                  active={status === s}
                  label={`${STATUS_LABEL[s]} ${profiles.counts[s] ?? "–"}`}
                />
              ))}
            </nav>
            {profiles.list.length === 0 ? (
              <Muted>{status ? "Keine Akte mit diesem Status." : "Noch keine Akte angelegt."}</Muted>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {profiles.list.map((p) => (
                  <li key={p.creatorId}>
                    <Link href={`/portal/admin/scouting/${encodeURIComponent(p.creatorId)}`} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-cream">{p.handleHint ? `@${p.handleHint}` : shortId(p.creatorId)}</p>
                        <p className="truncate text-xs text-cream/55">{p.note ?? "keine Notiz"}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-xs text-champagne">{STATUS_LABEL[p.status]}</p>
                        <p className="text-[11px] text-cream/45">{fmtDateTime(p.updatedAt)}</p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      {/* Watchlist */}
      <section id="supporter-watchlist" className={`${card} mt-4 scroll-mt-[calc(9rem+env(safe-area-inset-top))]`}>
        <h2 className={h2}>Supporter-Watchlist</h2>
        <a href={ZOE_START} className="mb-2 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium text-cream underline underline-offset-4 focus-visible:outline">
          <span aria-hidden="true">←</span> Zum ZOE-Dashboard
        </a>
        <p className="text-xs text-cream/55 mb-3">
          Nur stabile ID (sec_uid), kein Handle. Deaktivieren statt löschen. Ein Geschenk eines aktiven Eintrags löst nur eine neue
          Einladbarkeitsprüfung aus, nie eine Nachricht.
        </p>
        {view.watchlist.state !== "ok" ? (
          <Muted>{view.watchlist.state === "not_connected" ? "Noch nicht eingerichtet (Migration 0069 fehlt)." : "Abruf fehlgeschlagen."}</Muted>
        ) : (
          <>
            <WatchlistPanel items={view.watchlist.data.list.map(toWatchItem)} />
            {view.watchlist.data.total === null ? (
              <Muted>Gesamtzahl unbekannt. Die Liste kann unvollständig sein.</Muted>
            ) : view.watchlist.data.total > view.watchlist.data.list.length && (
              <p className="mt-2 text-xs text-amber-300">
                {view.watchlist.data.total - view.watchlist.data.list.length} weitere Einträge nicht angezeigt (Anzeige-Grenze). Ein
                bereits aktiver Eintrag lässt sich über „Hinzufügen“ mit derselben sec_uid nicht doppelt anlegen.
              </p>
            )}
          </>
        )}
      </section>

      <p className="mt-5 text-xs text-cream/45">
        Keine automatische Nachricht, keine Einladung. Daten nur aus freigegebenen Quellen. Zeiten in Berliner Zeit.
      </p>
    </div>
  );
}

function toWatchItem(w: { id: number; supporterId: string; label: string | null; source: string; active: boolean; activatedAt: number | null; deactivatedAt: number | null; version: number }): WatchItem {
  return {
    id: w.id,
    idShort: shortId(w.supporterId),
    label: w.label,
    source: w.source,
    active: w.active,
    activatedAt: fmtDateTime(w.activatedAt),
    deactivatedAt: w.deactivatedAt === null ? null : fmtDateTime(w.deactivatedAt),
    version: w.version,
  };
}

function feedText(s: string, now: number): string {
  // feat/feed-fenster: naechster Fensterbeginn in Berliner Zeit
  if (s === "outside_window") return feedWindowText(now);
  return (
    {
      not_connected: "noch nicht verbunden",
      blocked: "Quelle gesperrt",
      unreachable: "Quelle nicht erreichbar",
      stale: "Datenstand veraltet",
      outside_window: "außerhalb Scout-Fenster",
      ok: "Feed aktiv",
    } as Record<string, string>
  )[s] ?? s;
}

function FilterChip({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={`shrink-0 rounded-full px-3 py-1.5 text-xs ${active ? "bg-champagne text-ink font-semibold" : "bg-white/[0.06] text-cream/75"}`}
    >
      {label}
    </Link>
  );
}

function OpenCheckRow({ c, now }: { c: OpenCheck; now: number }) {
  const why =
    c.kind === "unclear"
      ? "LIVE-Status unklar (Abfrage fehlgeschlagen oder unbekannt)"
      : c.check.state === "missing"
        ? "keine Prüfung"
        : c.check.otherRoom
          ? "Prüfung gehört zu einer anderen Sitzung"
          : c.check.stale
            ? `Prüfung veraltet (${fmtAgo(c.check.at, now)}, ${CHECK_LABEL[c.check.state]})`
            : CHECK_LABEL[c.check.state];
  return (
    <li>
      <Link href={`/portal/admin/scouting/${encodeURIComponent(c.creatorId)}`} className="block py-2.5">
        <p className="truncate text-cream">@{c.handle}</p>
        <p className="text-xs text-cream/55">
          {c.market} · {why}
        </p>
      </Link>
    </li>
  );
}
