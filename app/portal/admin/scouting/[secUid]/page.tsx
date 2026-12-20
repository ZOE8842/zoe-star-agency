// /portal/admin/scouting/[secUid] · Creator-Profil fuer das Recruiting (19.12.2026)
//
// Identitaet = sec_uid (URL-Parameter). Der Handle ist nur Anzeige mit Stand.
// Zeigt immer Datenstand, Abdeckung ("mindestens … beobachtet seit …") und
// fehlende Werte als "–". Keine erfundenen Punktzahlen, keine Empfehlung ohne
// nachvollziehbare Begruendung (es gibt hier bewusst noch keine).
// Status/Notiz: Server Action mit Versionspruefung (recruit_set_profile).
// Keine Nachricht, keine Einladung.

import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { MobileBackWrapper } from "@/components/mobile/MobileBackWrapper";
import { hasLiveAccess } from "@/lib/live/access-once";
import { formatCount, formatDuration } from "@/lib/live/view";
import { loadCreatorProfile, type CreatorProfileView } from "@/lib/recruiting/data";
import { coverageText, type WindowStats } from "@/lib/recruiting/activity";
import { CHECK_LABEL, GROUP_LABEL, type HintGroup, type HintRow } from "@/lib/recruiting/hints";
import { isCreatorKey, shortId, tiktokLiveLink, tiktokProfileUrl } from "@/lib/recruiting/handle";
import { STATUS_LABEL, isRecruitStatus } from "@/lib/recruiting/status";
import { fmtAgo, fmtDate, fmtDateTime, fmtTime } from "@/lib/recruiting/format";
import { AutoRefresh } from "../client";
import ProfileForm from "./ProfileForm";

export const dynamic = "force-dynamic";

const card = "rounded-2xl border border-champagne/15 bg-white/[0.03] p-4";
const h2 = "text-sm font-semibold tracking-wide text-cream mb-2";

function Muted({ children }: { children: ReactNode }) {
  return <p className="text-sm text-cream/70">{children}</p>;
}

export default async function CreatorProfilePage({ params }: { params: Promise<{ secUid: string }> }) {
  // Admin-Pruefung zuerst, auch vor der Parameter-Pruefung
  const { supabase, profile } = await requireAdmin();
  const { secUid: raw } = await params;
  let secUid: string;
  try {
    secUid = decodeURIComponent(raw);
  } catch {
    notFound();
  }
  if (!isCreatorKey(secUid)) notFound();

  const allowed = await hasLiveAccess(supabase);
  const view = allowed ? await loadCreatorProfile(supabase, secUid, Date.now()) : null;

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
        <MobileBackWrapper fallbackHref="/portal/admin/scouting" label="Zurück zum Recruiting">
          {view ? (
            <Profile view={view} />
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

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-white/[0.04] px-3 py-2">
      <p className="text-[11px] text-cream/55">{label}</p>
      <p className="text-xl font-semibold tabular-nums text-cream">{value}</p>
      {sub && <p className="text-[11px] text-cream/45">{sub}</p>}
    </div>
  );
}

function windowBlock(w: WindowStats) {
  if (!w.connected) return <Muted>Noch nicht verbunden.</Muted>;
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Sitzungen" value={`≥ ${w.sessions}`} sub={w.startUnknown ? `${w.startUnknown} ohne Startzeit` : undefined} />
        <Stat label="Aktive Tage" value={`≥ ${w.activeDays}`} />
        <Stat
          label="LIVE-Likes"
          value={formatCount(w.likesSum)}
          sub={w.likesMissing ? `${w.likesMissing} Sitzung(en) ohne Wert` : undefined}
        />
      </div>
      <p className="mt-1.5 text-[11px] text-cream/50">
        {coverageText(w, fmtDate)}. Sichtungen (Messungen) {w.sightings ?? "–"}, zählen nicht als Sitzungen.
      </p>
    </>
  );
}

function Profile({ view }: { view: CreatorProfileView }) {
  const now = view.generatedAt;
  const live = view.live.state === "ok" ? view.live.data : null;
  const handle = live?.handle?.handle ?? (view.akte.state === "ok" ? view.akte.data.profile?.handleHint ?? null : null);
  const profileUrl = tiktokProfileUrl(handle);
  const liveUrl = live?.lastSession?.state === "live" ? tiktokLiveLink(handle) : null;
  const akte = view.akte.state === "ok" ? view.akte.data : null;

  return (
    <div className="text-cream">
      <AutoRefresh />
      <p className="eyebrow mb-1">Recruiting · Profil</p>
      <h1 className="heading-display text-cream text-2xl md:text-4xl break-all">{handle ? `@${handle}` : shortId(view.creatorId)}</h1>
      <p className="text-xs text-cream/55 mt-1 font-mono break-all">sec_uid {shortId(view.creatorId)}</p>
      <p className="text-xs text-cream/55 mt-1">
        Handle-Stand {live?.handle ? fmtDateTime(live.handle.at) : "–"} · Seite {fmtTime(now)} Uhr · Raumdaten{" "}
        {live?.dataAt ? fmtAgo(live.dataAt, now) : "–"} · Feed {live?.lastFeedSuccessAt ? fmtAgo(live.lastFeedSuccessAt, now) : "–"}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        {profileUrl ? (
          <a href={profileUrl} target="_blank" rel="noopener noreferrer" className="rounded-xl border border-champagne/40 px-3 py-2 text-sm text-champagne">
            TikTok-Profil öffnen ↗
          </a>
        ) : (
          <span className="rounded-xl border border-white/10 px-3 py-2 text-sm text-cream/50">Kein gültiger Handle bekannt</span>
        )}
        {liveUrl && (
          <a href={liveUrl} target="_blank" rel="noopener noreferrer" className="rounded-xl bg-champagne px-3 py-2 text-sm font-semibold text-ink">
            Jetzt LIVE öffnen ↗
          </a>
        )}
      </div>

      {live?.isTeam && (
        <p className="mt-3 rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-sm text-amber-200">
          Laut Raumdaten eigener Creator. Kein Recruiting-Fall.
        </p>
      )}

      {/* Kennzahlen */}
      <section className={`${card} mt-4`}>
        <h2 className={h2}>LIVE-Aktivität</h2>
        {view.live.state !== "ok" ? (
          <Muted>{view.live.state === "not_connected" ? "Noch nicht verbunden." : "Abruf fehlgeschlagen."}</Muted>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Stat
                label="Follower"
                value={formatCount(live!.followers.value)}
                sub={live!.followers.at ? `Stand ${fmtDateTime(live!.followers.at)}` : "kein Messwert"}
              />
              <Stat label="Liga" value="–" sub="keine Quelle verbunden" />
              <Stat
                label="Letzter LIVE"
                value={live!.lastSession ? fmtDateTime(live!.lastSession.start) : "–"}
                sub={
                  live!.lastSession
                    ? `${live!.lastSession.state === "live" ? "läuft" : live!.lastSession.state === "ended" ? "beendet" : "Ende nicht erfasst"}${
                        live!.lastSession.startKnown ? "" : " · erste Sichtung, Start unbekannt"
                      }`
                    : "nicht erfasst"
                }
              />
              <Stat
                label="Likes letzter LIVE"
                value={formatCount(live!.lastSession?.likes ?? null)}
                sub={live!.lastSession?.measuredAt ? `Stand ${fmtTime(live!.lastSession.measuredAt)}` : undefined}
              />
            </div>
            <h3 className="mt-4 mb-1.5 text-xs font-semibold text-cream/80">Letzte 7 Tage</h3>
            {windowBlock(live!.w7)}
            <h3 className="mt-4 mb-1.5 text-xs font-semibold text-cream/80">Letzte 30 Tage</h3>
            {windowBlock(live!.w30)}
            <p className="mt-3 text-[11px] text-cream/45">
              Erfassung insgesamt seit {fmtDate(live!.coverageStart)}. Der Feed sieht nur einen Teil aller LIVEs, daher „mindestens“.
              Keine Punktzahl, keine automatische Empfehlung.
            </p>
          </>
        )}
      </section>

      {/* Verfuegbarkeit */}
      {live && (
        <section className={`${card} mt-4`}>
          <h2 className={h2}>Einladbarkeit (Backstage)</h2>
          <ul className="space-y-1 text-sm">
            {(["DE", "FR"] as const).map((m) => {
              const c = live.checks[m];
              return (
                <li key={m} className="flex justify-between gap-3">
                  <span className="text-cream/70">{m}</span>
                  <span className="text-right">
                    {/* Pruefung einer frueheren Sitzung ist keine aktuelle Einladbarkeit */}
                    {c.state !== "missing" && !c.current ? (
                      <span className="text-cream/70">historisch, keine laufende Sitzung ({CHECK_LABEL[c.state]})</span>
                    ) : c.otherRoom ? (
                      <span className="text-amber-300">frühere Sitzung ({CHECK_LABEL[c.state]}), aktuell ungeprüft</span>
                    ) : (
                      CHECK_LABEL[c.state]
                    )}
                    {c.at !== null && <span className="text-cream/50"> · {fmtDateTime(c.at)}</span>}
                    {c.stale && c.at !== null && <span className="text-amber-300"> · veraltet</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          {live.alerts.length > 0 && (
            <p className="mt-2 text-xs text-cream/60">
              Alarme: {live.alerts.map((a) => `${a.market} ${fmtDateTime(a.createdAt)}`).join(" · ")}
            </p>
          )}
          {live.decision && (
            <p className="mt-1 text-xs text-cream/60">
              LIVE-Raster-Entscheidung: {live.decision.state === "green" ? "übernommen" : live.decision.state === "red" ? "aussortiert" : "zurückgenommen"} ·{" "}
              {fmtDateTime(live.decision.decidedAt)}
            </p>
          )}
          <p className="mt-2 text-[11px] text-cream/45">Nur „einladbar“, frisch und zur selben Sitzung zählt. Ein leeres Agenturfeld genügt nicht.</p>
        </section>
      )}

      {/* Verlauf */}
      <section className={`${card} mt-4`}>
        <h2 className={h2}>Verlauf abgeschlossener Sitzungen</h2>
        {!live ? (
          <Muted>{view.live.state === "not_connected" ? "Noch nicht verbunden." : "Abruf fehlgeschlagen."}</Muted>
        ) : live.sessions.filter((s) => s.state !== "live").length === 0 ? (
          <Muted>Keine abgeschlossene Sitzung erfasst.</Muted>
        ) : (
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="text-[11px] text-cream/50 text-left">
                <tr>
                  <th className="px-1 py-1 font-normal">Start</th>
                  <th className="px-1 py-1 font-normal">Dauer</th>
                  <th className="px-1 py-1 font-normal text-right">Diamanten</th>
                  <th className="px-1 py-1 font-normal text-right">Likes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {live.sessions
                  .filter((s) => s.state !== "live")
                  .slice(0, 60)
                  .map((s) => (
                    <tr key={s.roomId}>
                      <td className="px-1 py-1.5">
                        {fmtDateTime(s.start)}
                        {!s.startKnown && <span className="text-cream/45"> (Sichtung)</span>}
                        <span className="block text-[11px] text-cream/45">
                          {s.markets.join("+")} · {s.state === "ended" ? "beendet" : "Ende nicht erfasst"}
                        </span>
                      </td>
                      <td className="px-1 py-1.5">{s.minDurationMs === null ? "–" : `≥ ${formatDuration(s.minDurationMs)}`}</td>
                      <td className="px-1 py-1.5 text-right">
                        {formatCount(s.diamonds)}
                        {s.diamondsPartial && <span className="block text-[11px] text-cream/45">ab Verbindung</span>}
                      </td>
                      <td className="px-1 py-1.5 text-right">{formatCount(s.likes)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Hinweise */}
      <section className={`${card} mt-4`}>
        <h2 className={h2}>Hinweise markierter Supporter</h2>
        {view.hints.state !== "ok" ? (
          <Muted>{view.hints.state === "not_connected" ? "Noch nicht verbunden." : "Abruf fehlgeschlagen."}</Muted>
        ) : view.hints.data.length === 0 ? (
          <Muted>Keine Ereignisse markierter Supporter in erfassten Sitzungen (letzte 30 Tage).</Muted>
        ) : (
          <HintList hints={view.hints.data} />
        )}
        <p className="mt-2 text-[11px] text-cream/45">
          Ein Besuch ist kein Geschenk. Eine frühere Sichtung belegt keine aktuelle Anwesenheit. Ein Agenturhinweis sagt nichts über die
          Vertragsbindung.
        </p>
      </section>

      {/* Akte */}
      <section className={`${card} mt-4`}>
        <h2 className={h2}>Recruiting-Akte</h2>
        {view.akte.state !== "ok" ? (
          <Muted>{view.akte.state === "not_connected" ? "Noch nicht eingerichtet (Migration 0069 fehlt)." : "Abruf fehlgeschlagen."}</Muted>
        ) : (
          <>
            <p className="mb-3 text-xs text-cream/60">
              Aktuell: {akte!.profile ? STATUS_LABEL[akte!.profile.status] : "keine Akte"}
              {akte!.profile?.updatedAt ? ` · ${fmtDateTime(akte!.profile.updatedAt)}` : ""}
            </p>
            <ProfileForm
              creatorId={view.creatorId}
              status={akte!.profile?.status ?? null}
              note={akte!.profile?.note ?? null}
              version={akte!.profile?.version ?? 0}
            />
            {akte!.log.length > 0 && (
              <details className="mt-4">
                <summary className="cursor-pointer text-xs text-cream/70">Änderungen ({akte!.log.length})</summary>
                <ul className="mt-2 space-y-2 text-xs">
                  {akte!.log.map((l) => (
                    <li key={l.version} className="rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                      <p className="text-cream/80">
                        v{l.version} · {fmtDateTime(l.changedAt)} · {statusText(l.statusBefore)} → {statusText(l.statusAfter)}
                      </p>
                      {l.noteBefore !== l.noteAfter && (
                        <p className="text-cream/55 break-words">
                          Notiz: „{l.noteBefore ?? "–"}“ → „{l.noteAfter ?? "–"}“
                        </p>
                      )}
                      <p className="text-cream/40">von {l.changedBy ? shortId(l.changedBy) : "–"}</p>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </section>

      <Link href="/portal/admin/scouting" className="mt-5 inline-block text-sm text-champagne">
        ← Recruiting-Zentrale
      </Link>
    </div>
  );
}

function statusText(s: string | null): string {
  if (s === null) return "neu";
  return isRecruitStatus(s) ? STATUS_LABEL[s] : s;
}

const GROUP_ORDER: HintGroup[] = ["host", "guest", "unknown", "visit", "agency"];

function HintList({ hints }: { hints: HintRow[] }) {
  const counts = Object.fromEntries(GROUP_ORDER.map((g) => [g, hints.filter((h) => h.group === g).length])) as Record<HintGroup, number>;
  return (
    <>
      <p className="mb-2 text-xs text-cream/60">
        An Host {counts.host} · an Gast {counts.guest} · Empfänger unbekannt {counts.unknown} · Besuche {counts.visit} · Agenturhinweise{" "}
        {counts.agency}
      </p>
      <ul className="divide-y divide-white/[0.06]">
        {hints.slice(0, 100).map((h) => (
          <li key={`${h.market}:${h.eventId}`} className="py-2 text-sm">
            <p className="flex justify-between gap-3">
              <span className={h.group === "host" ? "text-champagne" : "text-cream/85"}>{GROUP_LABEL[h.group]}</span>
              <span className="shrink-0 text-xs text-cream/55 tabular-nums">{fmtDateTime(h.at)}</span>
            </p>
            <p className="text-xs text-cream/60">
              {h.supporter}
              {h.giftName ? ` · ${h.giftName}` : ""}
              {h.giftCount !== null ? ` × ${h.giftCount}` : ""} · {h.market}
              {h.open && " · Serie offen"}
              {h.imported && " · nicht live empfangen"}
              {h.beforeActivation === true && " · vor Aktivierung"}
              {h.beforeActivation === null && " · Aktivierung unbekannt"}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
