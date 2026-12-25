import { berlinDate, berlinMidnight } from "@/lib/push/time";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { RowActions } from "./RowActions";
import { PageHead } from "@/components/admin/PageHead";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  queued: "Wartet",
  sending: "Senden…",
  sent: "Gesendet",
  failed: "Fehler",
  skipped: "Uebersprungen",
};

const STATUS_TONE: Record<string, string> = {
  queued: "border border-champagne/40 text-champagne",
  sending: "border border-champagne/60 text-champagne",
  sent: "bg-champagne text-ink",
  failed: "border border-red-400/40 text-red-300/85",
  skipped: "border border-cream/20 text-cream/55",
};

const TYPE_LABEL: Record<string, string> = {
  match_scheduled: "Match · Geplant",
  match_partner_found: "Match · Partner",
  match_rejected: "Match · Abgelehnt",
  analysis_ready: "Analyse · Fertig",
  showcase_approved: "Showcase · Approved",
  event_started: "Event · Started",
  academy_challenge: "Academy · Challenge",
  inactivity_reminder: "Inaktiv-Reminder",
  service_update: "Service-Update",
  live_warning: "LIVE-Warning",
  push_selected: "TikTok-Push",
};

type QueueParams = { status?: string | string[]; seite?: string | string[] };

export default async function AdminNotificationsQueuePage({ searchParams }: {
  searchParams: Promise<QueueParams>;
}) {
  const session = await requireAdmin();
  const params = await searchParams;
  if (params.status !== undefined || params.seite !== undefined) return queueHistory(session, params);
  const { supabase, profile } = session;

  const now = new Date();
  const todayStart = berlinMidnight(berlinDate(now));
  const since24h = new Date(now.getTime() - 24 * 3600_000).toISOString();

  const [list, created, queued, failed, sent] = await Promise.all([
    supabase
      .from("platform_notifications")
      .select("id, profile_id, type, priority, title, body, context_url, status, attempts, last_attempt_at, error_message, sent_at, cooldown_until, created_at")
      .gte("created_at", since24h)
      .order("priority", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("platform_notifications")
      .select("id", { head: true, count: "exact" })
      .gte("created_at", todayStart.toISOString()),
    supabase
      .from("platform_notifications")
      .select("id", { head: true, count: "exact" })
      .eq("status", "queued"),
    supabase
      .from("platform_notifications")
      .select("id", { head: true, count: "exact" })
      .eq("status", "failed"),
    supabase
      .from("platform_notifications")
      .select("id", { head: true, count: "exact" })
      .eq("status", "sent")
      .gte("sent_at", todayStart.toISOString()),
  ]);

  const rows = list.error ? null : list.data;
  const totalToday = created.error ? null : created.count;
  const queuedAll = queued.error ? null : queued.count;
  const failedAll = failed.error ? null : failed.count;
  const sentAll = sent.error ? null : sent.count;
  const ids = Array.from(new Set((rows ?? []).map((r) => r.profile_id)));
  const { data: profs } = ids.length
    ? await supabase.from("profiles").select("id, display_name, tiktok_username").in("id", ids)
    : { data: [] };
  const map = new Map((profs ?? []).map((p) => [p.id, p]));

  // Showcase-Status laden — nur fuer Creators, die in der Queue
  // showcase_approved-Eintraege haben. Wenn der Showcase bereits LIVE
  // (approved + featured) ist, ist die DM redundant.
  const showcaseProfileIds = Array.from(new Set(
    (rows ?? [])
      .filter((r) => r.type === "showcase_approved")
      .map((r) => r.profile_id),
  ));
  const showcaseLive = new Map<string, boolean>();
  if (showcaseProfileIds.length > 0) {
    const { data: showcases, error: showcaseError } = await supabase
      .from("showcase_creators")
      .select("profile_id, is_approved, is_featured")
      .in("profile_id", showcaseProfileIds);
    if (!showcaseError) {
      for (const s of showcases ?? []) {
        if (typeof s.is_approved === "boolean" && typeof s.is_featured === "boolean") {
          showcaseLive.set(s.profile_id, s.is_approved && s.is_featured);
        }
      }
    }
  }
  const showcaseUnavailable = showcaseProfileIds.some(id => !showcaseLive.has(id));

  return (
    <>
      <PortalNav
        userId={profile.id}
        displayName={profile.display_name}
        tiktokUsername={profile.tiktok_username}
        avatarUrl={profile.avatar_url}
        isAdmin
      />

      <main className="container-luxe py-12 md:py-16">
        <PageHead section="Plattform" className="mb-4" />
        <h1 className="font-display italic text-cream text-4xl md:text-5xl leading-[1.05] tracking-[-0.02em] mb-4">
          TikTok-Nachrichten: <span className="text-champagne">Warteschlange.</span>
        </h1>
        <p className="text-cream/60 text-base md:text-lg leading-relaxed mb-12 max-w-2xl">
          External-Push via @zoe.star.agency. Worker laeuft lokal auf
          dem Win-PC und verarbeitet die Queue in eingeloggter Browser-
          Session. Inbox + Activity-Feed bleiben primary.
        </p>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 mb-10 md:mb-14">
          <Count label="Heute gesamt" value={totalToday} />
          <Count label="Wartend" value={queuedAll} highlight={(queuedAll ?? 0) > 0} />
          <Count label="Heute gesendet" value={sentAll} />
          <Count label="Fehler" value={failedAll} highlight={(failedAll ?? 0) > 0 && "warn"} />
        </div>

        {showcaseUnavailable && <p role="status">Showcase-Status konnte nicht geprüft werden.</p>}
        {!rows ? <p role="status">Nachrichten konnten nicht geladen werden.</p> : rows.length === 0 && (
          <p className="text-cream/45 italic font-display text-lg">Keine Events in den letzten 24 h.</p>
        )}

        <ul className="space-y-3">
          {(rows ?? []).map((r) => {
            const creator = map.get(r.profile_id);
            const showcase = r.type !== "showcase_approved" ? undefined :
              !showcaseLive.has(r.profile_id) ? "unknown" : showcaseLive.get(r.profile_id) ? "live" : "inactive";
            return (
              <li key={r.id} className={`border p-4 md:p-5 ${r.status === "failed" ? "border-red-400/40 bg-red-400/5" : "border-champagne/15"}`}>
                <div className="flex items-baseline justify-between gap-3 mb-2 flex-wrap">
                  <p className="font-display italic text-cream text-lg md:text-xl">
                    {creator?.display_name || creator?.tiktok_username || "—"}{" "}
                    {creator?.tiktok_username && (
                      <span className="text-cream/45 text-sm">@{creator.tiktok_username}</span>
                    )}
                  </p>
                  <span className={`shrink-0 px-2.5 py-0.5 text-[10px] uppercase tracking-[0.25em] ${STATUS_TONE[r.status] ?? ""}`}>
                    {STATUS_LABEL[r.status] ?? r.status}
                  </span>
                </div>

                <p className="text-cream/55 text-[11px] uppercase tracking-[0.22em] mb-2">
                  {TYPE_LABEL[r.type] ?? r.type} · prio {r.priority}
                  {r.attempts > 0 && <> · {r.attempts} versuch{r.attempts === 1 ? "" : "e"}</>}
                  {showcase === "live" && (
                    <> · <span className="text-champagne">Showcase live</span></>
                  )}
                </p>

                {showcase === "live" && r.status === "queued" && !r.sent_at && (
                  <p className="text-champagne text-sm mb-2">
                    Die DM wartet trotz aktivem Showcase und kann noch versendet werden.
                    Das Öffnen dieser Liste stoppt den Versand nicht.
                  </p>
                )}
                <p className="text-cream text-sm leading-relaxed mb-2 break-words">{r.body}</p>

                {r.context_url && (
                  <p className="text-cream/35 text-[10px] uppercase tracking-[0.25em] mb-2 break-all">
                    {r.context_url}
                  </p>
                )}

                {r.error_message && (
                  <p className="text-red-300/85 text-xs italic mb-2 break-all">{r.error_message}</p>
                )}

                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-cream/35 text-[10px] uppercase tracking-[0.25em]">
                    {new Date(r.created_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" })}
                    {r.sent_at && <> · sent {new Date(r.sent_at).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin" })}</>}
                    {r.cooldown_until && <> · cooldown bis {new Date(r.cooldown_until).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin" })}</>}
                  </span>
                  {!r.sent_at && (
                    <RowActions id={r.id} status={r.status} showcase={showcase} profileId={r.profile_id} />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </main>
    </>
  );
}

function Count({ label, value, highlight }: { label: string; value: number | null; highlight?: boolean | "warn" }) {
  const tone = highlight === "warn"
    ? "border-red-400/40 bg-red-400/5"
    : highlight
    ? "border-champagne bg-champagne/5"
    : "border-champagne/15";
  const text = highlight === "warn"
    ? "text-red-300/85"
    : highlight
    ? "text-champagne"
    : "text-cream";
  return (
    <div className={`border p-5 md:p-6 ${tone}`}>
      <p className="text-cream/45 text-[10px] uppercase tracking-[0.25em] mb-3">{label}</p>
      <p className={`font-display italic font-black text-3xl md:text-4xl leading-none ${text}`}>{value ?? <span aria-label="Anzahl unbekannt">–</span>}</p>
    </div>
  );
}

async function queueHistory({ supabase, profile }: Awaited<ReturnType<typeof requireAdmin>>, params: QueueParams) {
  const status = params.status;
  if (status !== "queued" && status !== "failed") {
    return (
      <main className="container-luxe py-12">
        <p role="status">Dieser DM-Filter ist ungültig.</p>
        <a href="/portal/admin?ansicht=klassisch" className="text-champagne">Zur Adminübersicht</a>
      </main>
    );
  }
  const size = 25;
  const n = typeof params.seite === "string" && /^[1-9]\d*$/.test(params.seite) ? Number(params.seite) : 1;
  const page = Number.isSafeInteger(n * size) ? n : 1;
  const start = (page - 1) * size;
  const href = (target: number) => `/portal/admin/notifications-queue?status=${status}&seite=${target}`;
  const { data, error, count, status: httpStatus } = await supabase.from("platform_notifications")
    .select("id, profile_id, status, title, body, priority, created_at", { count: "exact" })
    .eq("status", status)
    .order("priority", { ascending: true })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .range(start, start + size - 1);
  const pastEnd = page > 1 && httpStatus === 416 && error?.code === "PGRST103";
  const invalid = !!error || !data || count === null || data.length !== Math.max(0, Math.min(size, count - start));
  const rows = invalid ? [] : data ?? [];
  const ids = [...new Set(rows.map(r => r.profile_id))];
  const profiles = ids.length
    ? await supabase.from("profiles").select("id, display_name, tiktok_username").in("id", ids)
    : { data: [], error: null };
  const names = new Map((profiles.data ?? []).map(p => [p.id, p]));
  const label = status === "queued" ? "Wartende DMs" : "Fehlgeschlagene DMs";
  return (
    <>
      <PortalNav userId={profile.id} displayName={profile.display_name}
        tiktokUsername={profile.tiktok_username} avatarUrl={profile.avatar_url} isAdmin />
      <main className="container-luxe py-12 text-cream">
        <a href="/portal/admin?ansicht=klassisch" className="text-champagne">← Zur Adminübersicht</a>
        <h1 className="my-4 font-display text-3xl">{label}{!invalid && ` (${count})`}</h1>
        <p className="text-cream/65">Alle Zeiträume · Nur Ansicht</p>
        <nav aria-label="DM-Status" className="my-5 flex flex-wrap gap-4 text-champagne">
          <a className="py-2 aria-[current=page]:underline" href="/portal/admin/notifications-queue?status=queued" aria-current={status === "queued" ? "page" : undefined}>Wartend</a>
          <a className="py-2 aria-[current=page]:underline" href="/portal/admin/notifications-queue?status=failed" aria-current={status === "failed" ? "page" : undefined}>Fehlgeschlagen</a>
        </nav>
        {profiles.error && <p role="status">Profildaten sind gerade nicht verfügbar.</p>}
        {pastEnd || (!invalid && !rows.length) ? (
          <p role="status">Keine Nachrichten auf dieser Seite.{" "}
            {page > 1 && <a className="text-champagne" href={href(1)}>Zur ersten Seite</a>}
          </p>
        ) : invalid ? <p role="status">Die Nachrichten konnten nicht vollständig geladen werden.</p>
          : <ul className="space-y-3">{rows.map(r => {
            const creator = names.get(r.profile_id);
            return (
              <li key={r.id} className="border border-champagne/20 p-4 break-words">
                <p className="font-bold">{creator?.display_name || creator?.tiktok_username || "Profil nicht verfügbar"}</p>
                <time dateTime={r.created_at} className="text-xs text-cream/65">
                  {new Date(r.created_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" })}
                </time>
                {r.title && <p className="mt-2 font-semibold">{r.title}</p>}
                <p className="mt-1">{r.body}</p>
              </li>
            );
          })}</ul>}
        <nav aria-label="DM-Seiten" className="mt-5 flex flex-wrap items-center justify-between gap-4">
          {page > 1 && <a className="py-3 text-champagne" href={href(page - 1)}>Zurück</a>}
          <span>Seite {page}</span>
          {!invalid && count !== null && start + size < count && <a className="py-3 text-champagne" href={href(page + 1)}>Weiter</a>}
        </nav>
      </main>
    </>
  );
}
