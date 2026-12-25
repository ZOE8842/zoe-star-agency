// Dashboard-Aggregator · sammelt parallel alle Daten fuer Today-Queue,
// Warnings und Recommendations. Keine neue Migration noetig — alles
// aus bestehenden Tabellen.

import type { SupabaseClient } from "@supabase/supabase-js";

import { nextMonday, weekKey } from "@/lib/services/week";
import { dashboardEvents } from "./events";
import { unreadMessages } from "@/lib/inbox/counts";

export type QueueItem = {
  id: string;
  eyebrow: string;
  headline: string;
  hint?: string;
  href: string;
  urgency: "now" | "soon" | "info";
};

export type Warning = {
  id: string;
  headline: string;
  body: string;
  href: string;
  severity: "high" | "medium";
};

export type Recommendation = {
  id: string;
  eyebrow: string;
  headline: string;
  body: string;
  href: string;
};

export type DashboardData = {
  pushStatus: string | null | undefined;
  events: Awaited<ReturnType<typeof dashboardEvents>>;
  unreadCount: number | null;
  queue: QueueItem[];
  warnings: Warning[];
  recommendations: Recommendation[];
};

type ProfileLike = {
  role?: string;
  creator_category?: string | null;
  language?: string | null;
  id: string;
  bio: string | null;
  display_name: string | null;
  avatar_url: string | null;
  allow_website_showcase: boolean | null;
  allow_partner_cooperations: boolean | null;
  allow_partner_cooperations_confirmed: boolean | null;
  showcase_interest_decided_at?: string | null;
  cooperation_interest_decided_at?: string | null;
  last_active_at?: string | null;
};

function plural(n: number, one: string, more: string): string {
  return n === 1 ? one : more;
}

export async function loadDashboardData(
  supabase: SupabaseClient,
  profile: ProfileLike,
): Promise<DashboardData> {
  const now = new Date();
  const nowIso = now.toISOString();
  const sinceCutoff = profile.last_active_at
    ?? new Date(now.getTime() - 14 * 24 * 3600 * 1000).toISOString();
  const nextMon = weekKey(nextMonday(now));

  const [
    unreadCount,
    ackPendingRes,
    contentDoneRes,
    pushNextRes,
    matchOpenRes,
    phoneOpenRes,
    showcaseRes,
    events,
    activeChallengeRes,
    lastLessonReadRes,
  ] = await Promise.all([
    unreadMessages(supabase, profile.id),
    // Gelesen und bestätigt sind getrennte Zustände. Nur die eigene
    // Bestätigung entfernt einen Eintrag. Ein Link reicht für die Karte.
    supabase.from("messages")
      .select("id, message_reads()", { count: "exact" })
      .or(`recipient_id.eq.${profile.id},recipient_group.eq.all_creators`)
      .or(`sender_id.neq.${profile.id},sender_id.is.null`)
      .eq("requires_ack", true)
      .eq("message_reads.reader_id", profile.id)
      .not("message_reads.acknowledged_at", "is", null)
      .is("message_reads", null)
      .order("sent_at", { ascending: false }).order("id", { ascending: false })
      .limit(1),
    // 3) Content-Reviews fertig seit last_active
    supabase
      .from("content_reviews")
      .select("id, kind, reviewed_at, status", { count: "exact" })
      .eq("profile_id", profile.id)
      .in("status", ["done", "reviewed"])
      .gte("reviewed_at", sinceCutoff)
      .order("reviewed_at", { ascending: false })
      .limit(1),
    // 4) Push-Anfrage fuer naechste Woche
    supabase
      .from("tiktok_push_requests")
      .select("id, status")
      .eq("profile_id", profile.id)
      .eq("week_start_monday", nextMon)
      .maybeSingle(),
    // 5) Match-Requests offen
    supabase
      .from("match_requests")
      .select("id, status", { count: "exact" })
      .eq("profile_id", profile.id)
      .in("status", ["requested", "in_review", "partner_found", "scheduled"])
      .order("created_at", { ascending: false })
      .limit(1),
    // 6) Phone-Call-Requests offen
    supabase
      .from("phone_call_requests")
      .select("id", { count: "exact", head: true })
      .eq("profile_id", profile.id)
      .in("status", ["open", "planned"]),
    // 7) Showcase + Bilder-Anzahl
    supabase
      .from("showcase_creators")
      .select("id, is_approved, is_featured, showcase_images")
      .eq("profile_id", profile.id)
      .maybeSingle(),
    dashboardEvents(supabase, profile, now),
    // 9) Aktive Academy-Challenge
    supabase
      .from("academy_challenges")
      .select("id, slug, title, ends_at")
      .eq("is_active", true)
      .or(`ends_at.gt.${nowIso},ends_at.is.null`)
      .order("starts_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // 10) Letzter Lesson-Read fuer Recommendation
    supabase
      .from("academy_lesson_reads")
      .select("created_at")
      .eq("profile_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const queue: QueueItem[] = [];
  const warnings: Warning[] = [];
  const recommendations: Recommendation[] = [];

  // QUEUE 1 — Ungelesene Nachrichten
  if (unreadCount !== null && unreadCount > 0) {
    queue.push({
      id: "inbox-unread",
      eyebrow: "Inbox",
      headline: `${unreadCount} ${plural(unreadCount, "Nachricht ungelesen", "Nachrichten ungelesen")}`,
      href: "/portal/inbox",
      urgency: "soon",
    });
  }

  // QUEUE 2 — Ack-pflichtige Messages noch ohne Ack
  const pending = ackPendingRes.error ? null : ackPendingRes.count;
  const firstId = ackPendingRes.data?.[0]?.id;
  if (pending !== null && pending > 0 && firstId) {
    queue.push({
      id: "inbox-ack",
      eyebrow: "Inbox",
      headline: `${pending} ${plural(pending, "Bestätigung", "Bestätigungen")} offen`,
      href: `/portal/inbox/${firstId}`,
      urgency: "now",
    });
  }
  if (unreadCount === null || pending === null || (pending > 0 && !firstId)) {
    queue.push({
      id: "inbox-incomplete",
      eyebrow: "Inbox",
      headline: "Postfachstatus nicht vollständig verfügbar",
      href: "/portal/inbox",
      urgency: "soon",
    });
  }

  // Vor den allgemeinen Hinweisen, damit der Termin im Sechserlimit bleibt.
  const nearEvent = events?.near;
  if (nearEvent) {
    queue.push({
      id: "event-near",
      eyebrow: "Event",
      headline: nearEvent.title,
      hint: new Date(nearEvent.start_at).toLocaleString("de-DE", {
        weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin",
      }),
      href: `/portal/events/${nearEvent.id}`,
      urgency: "soon",
    });
  }

  // QUEUE 3 — Content-Reviews fertig
  const contentDone = contentDoneRes.data ?? [];
  const contentCount = contentDoneRes.count;
  if (contentDone[0] && contentCount !== null && contentCount > 0) {
    const first = contentDone[0];
    queue.push({
      id: "content-done",
      eyebrow: "Content",
      headline: contentCount === 1
        ? "Dein Content-Review ist fertig"
        : `${contentCount} Reviews fertig`,
      hint: first.kind === "image" ? "Bild" : first.kind === "video_link" ? "Video" : first.kind,
      href: `/portal/services/content-helper/${first.id}`,
      urgency: "soon",
    });
  }

  // QUEUE 4 — Push-Anfrage fehlt fuer naechste Woche
  const pushStatus = pushNextRes.error ? undefined : pushNextRes.data?.status ?? null;
  if (pushStatus === null || pushStatus === "cancelled") {
    queue.push({
      id: "push-missing",
      eyebrow: "Push",
      headline: "Wunschzeit fuer naechste Woche setzen",
      href: "/portal/services/tiktok-push",
      urgency: "soon",
    });
  }

  // QUEUE 5 — Match-Requests in Bearbeitung
  const matchOpen = matchOpenRes.data ?? [];
  const matchCount = matchOpenRes.count;
  if (matchOpen[0] && matchCount !== null && matchCount > 0) {
    const m = matchOpen[0];
    const statusLabel = m.status === "partner_found" ? "Partner gefunden"
      : m.status === "scheduled" ? "Geplant"
      : m.status === "in_review" ? "In Pruefung"
      : "Angefragt";
    queue.push({
      id: "match-open",
      eyebrow: "Match",
      headline: matchCount === 1
        ? `Match · ${statusLabel}`
        : `${matchCount} Match-Anfragen offen`,
      href: "/portal/services/big-match",
      urgency: "info",
    });
  }

  // QUEUE 6 — Phone-Call offen
  const phoneCount = phoneOpenRes.count;
  if (phoneCount !== null && phoneCount > 0) {
    queue.push({
      id: "phone-open",
      eyebrow: "Telefon",
      headline: phoneCount === 1
        ? "Rueckruf-Anfrage offen"
        : `${phoneCount} Rueckruf-Anfragen offen`,
      href: "/portal/services/phone-request",
      urgency: "info",
    });
  }

  // QUEUE 7 — Showcase pending review
  const showcase = showcaseRes.data as null | {
    is_approved: boolean | null;
    is_featured: boolean | null;
    showcase_images: unknown;
  };
  const imageCount = Array.isArray(showcase?.showcase_images)
    ? (showcase!.showcase_images as Array<{ url?: string }>).filter((i) => i?.url).length
    : 0;
  if (showcase && !showcase.is_approved && imageCount >= 2) {
    queue.push({
      id: "showcase-review",
      eyebrow: "Showcase",
      headline: "Showcase wartet auf Freigabe",
      href: "/portal/profile/showcase",
      urgency: "info",
    });
  }

  // QUEUE 8 — Setup-Schritte (kompakt: nur wenn etwas fehlt)
  const profileGaps: string[] = [];
  if (!profile.display_name) profileGaps.push("Name");
  if (!profile.avatar_url) profileGaps.push("Profilbild");
  if (!profile.bio) profileGaps.push("Bio");
  if (profileGaps.length > 0 && profileGaps.length <= 2) {
    queue.push({
      id: "profile-setup",
      eyebrow: "Profil",
      headline: `${profileGaps.join(" + ")} fehlt`,
      href: "/portal/profile",
      urgency: "info",
    });
  }

  // WARNING 1 — Showcase aktiv aber unvollstaendig (< 2 Bilder)
  if (showcase && imageCount < 2 && (profile.allow_website_showcase || profile.allow_partner_cooperations)) {
    warnings.push({
      id: "showcase-incomplete",
      headline: "Showcase unvollstaendig",
      body: `Du hast Showcase oder Kooperationen aktiviert, aber nur ${imageCount} von 2 Bildern hochgeladen.`,
      href: "/portal/profile/showcase",
      severity: "high",
    });
  }

  // WARNING 2 — Coop aktiv aber Email-Bestaetigung nicht erfolgt
  if (
    profile.allow_partner_cooperations
    && !profile.allow_partner_cooperations_confirmed
    && profile.cooperation_interest_decided_at
  ) {
    const decided = new Date(profile.cooperation_interest_decided_at).getTime();
    const days = (now.getTime() - decided) / (24 * 3600 * 1000);
    if (days > 7) {
      warnings.push({
        id: "coop-unconfirmed",
        headline: "Email-Bestaetigung fuer Kooperationen offen",
        body: "Deine Coop-Freigabe wartet seit ueber 7 Tagen auf die Email-Bestaetigung.",
        href: "/portal/profile/showcase",
        severity: "medium",
      });
    }
  }

  // RECO 1 — Keine Academy-Lesson in letzten 14 Tagen
  const lastLessonAt = lastLessonReadRes.data?.created_at as string | undefined;
  const noRecentLesson =
    !lastLessonAt
    || (now.getTime() - new Date(lastLessonAt).getTime()) > 14 * 24 * 3600 * 1000;
  if (noRecentLesson) {
    recommendations.push({
      id: "academy-lesson",
      eyebrow: "Academy",
      headline: "Eine Lesson lesen",
      body: "Seit ueber 14 Tagen keine Lesson. Kurz reinschauen reicht.",
      href: "/portal/academy",
    });
  }

  // RECO 2 — Aktive Challenge ohne Submission
  if (activeChallengeRes.data) {
    const ch = activeChallengeRes.data;
    const { data: ownSubmission } = await supabase
      .from("academy_challenge_submissions")
      .select("id")
      .eq("challenge_id", ch.id)
      .eq("profile_id", profile.id)
      .maybeSingle();
    if (!ownSubmission) {
      recommendations.push({
        id: "academy-challenge",
        eyebrow: "Challenge",
        headline: ch.title,
        body: "Aktive Challenge laeuft — du bist noch nicht dabei.",
        href: `/portal/academy/quiz/${ch.slug ?? ""}`,
      });
    }
  }

  return {
    pushStatus,
    events,
    unreadCount,
    queue: queue.slice(0, 6),
    warnings,
    recommendations,
  };
}
