import { allRows } from "@/lib/inbox/rows";
import { messagePage, type MessageQuery } from "@/lib/inbox/message-pages";
import { inboxReturn } from "@/lib/inbox/admin-return";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAuthedProfile } from "@/lib/supabase/auth-helpers";
import { PortalNav } from "@/components/PortalNav";
import { AttachmentList } from "@/components/AttachmentList";
import { ReactionBar } from "@/components/inbox/ReactionBar";
import { loadProfileLabels, formatPartnerLabel } from "@/lib/inbox/profile-labels";
import { AcknowledgeButton } from "./AcknowledgeButton";
import { ReplyForm } from "./ReplyForm";
import { markDisplayedRead } from "@/lib/inbox/mark-displayed";

const CATEGORY_LABEL: Record<string, string> = {
  broadcast: "Broadcast",
  direct: "Direkt",
  event: "Event",
  reminder: "Reminder",
  system: "System",
};

function formatLongDate(iso: string) {
  return new Date(iso).toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Berlin",
  });
}

function stripRePrefix(s: string): string {
  return s.replace(/^(re:\s*)+/i, "").trim();
}

export default async function MessageDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<MessageQuery & { abschnitt?: string | string[]; sent?: string; adminFilter?: string | string[] }>;
}) {
  const { id } = await params;
  const sp = searchParams ? await searchParams : {};
  const justSent = sp.sent === "1";
  const { supabase, profile } = await getAuthedProfile();

  const base = inboxReturn(profile.role, sp.adminFilter);
  const { page, search } = messagePage(sp);
  const returnHref = base === "/portal/inbox" ? base + search(page) : base;

  // Versuch mit attachments-Spalte; Fallback ohne (falls Migration noch fehlt)
  let { data: msg, error: detailError } = await supabase
    .from("messages")
    .select("id, subject, body, category, sent_at, requires_ack, sender_id, recipient_id, recipient_group, attachments")
    .eq("id", id)
    .maybeSingle();
  const attachmentsUnavailable = !msg;
  if (!msg) {
    const fallback = await supabase
      .from("messages")
      .select("id, subject, body, category, sent_at, requires_ack, sender_id, recipient_id, recipient_group")
      .eq("id", id)
      .maybeSingle();
    detailError = fallback.error;
    msg = fallback.data ? { ...fallback.data, attachments: [] } : null;
  }

  if (detailError) return (
    <main className="container-luxe py-12">
      <p role="alert">Nachricht konnte nicht geladen werden. Bitte erneut versuchen.</p>
      <Link href={returnHref}>Zur Nachrichtenliste</Link>
    </main>
  );
  if (!msg) notFound();

  // Auch der Absender landet nach erfolgreichem Versand auf dieser Seite.
  const ownDirect = msg.sender_id === profile.id && msg.recipient_id != null;
  if (!ownDirect && msg.recipient_id !== profile.id && msg.recipient_group !== "all_creators") notFound();

  const addressed = msg.sender_id !== profile.id &&
    (msg.recipient_id === profile.id || msg.recipient_group === "all_creators");
  const { data: readInfo, error: readError } = await supabase
    .from("message_reads")
    .select("read_at, acknowledged_at")
    .eq("message_id", msg.id)
    .eq("reader_id", profile.id)
    .maybeSingle();

  // Korrespondenz-Kette: alle Messages mit gleichem subject-Stamm + zwischen denselben 2 Personen
  const baseSubject = stripRePrefix(msg.subject || "");
  type ChainItem = {
    id: string;
    subject: string | null;
    body: string;
    sent_at: string;
    sender_id: string | null;
    recipient_id: string | null;
    category: string;
    attachments?: string[] | null;
  };
  let correspondence: ChainItem[] = [];
  const size = 50;
  let section = 1;
  let sections = 1;
  let chainCount = 1;
  let historyFailed = false;
  function historyLink(n: number) {
    const params = new URLSearchParams(search(page));
    if (typeof sp.adminFilter === "string" && base !== "/portal/inbox") params.set("adminFilter", sp.adminFilter);
    if (n > 0) params.set("abschnitt", String(n));
    return "/portal/inbox/" + encodeURIComponent(id) + (params.size ? "?" + params.toString() : "");
  }
  let canReply = false;
  let replyTargetId: string | null = null;

  if (msg.sender_id && msg.recipient_id && baseSubject) {
    const a = msg.sender_id;
    const b = msg.recipient_id;
    const partners = `and(sender_id.eq.${a},recipient_id.eq.${b}),and(sender_id.eq.${b},recipient_id.eq.${a})`;
    // Erst die Betreffe über alle Seiten abgleichen, dann nur die benötigten Texte laden.
    const headers = await allRows((first, last) => supabase.from("messages")
      .select("id, subject", { count: "exact" }).or(partners)
      .order("sent_at", { ascending: true }).order("id").range(first, last), m => m.id);
    const matches = (headers ?? []).filter(m => stripRePrefix(m.subject || "") === baseSubject);
    const selected = matches.findIndex(m => m.id === msg.id);
    if (selected < 0) {
      historyFailed = true;
    } else {
      chainCount = matches.length;
      sections = Math.ceil(chainCount / size);
      const n = typeof sp.abschnitt === "string" && /^[1-9]\d{0,6}$/.test(sp.abschnitt) ? Number(sp.abschnitt) : 0;
      section = n && n <= sections ? n : Math.floor(selected / size) + 1;
      const ids = matches.slice((section - 1) * size, section * size).map(m => m.id);
      const messages = supabase.from("messages");
      const query = attachmentsUnavailable
        ? messages.select("id, subject, body, sent_at, sender_id, recipient_id, category")
        : messages.select("id, subject, body, sent_at, sender_id, recipient_id, category, attachments");
      const chain = await query.or(partners).in("id", ids).order("sent_at").order("id");
      if (chain.error || !chain.data || chain.data.length !== ids.length ||
          chain.data.some((m, i) => m.id !== ids[i] || stripRePrefix(m.subject || "") !== baseSubject)) {
        historyFailed = true;
      } else {
        correspondence = chain.data;
      }
    }
    canReply = true;
    replyTargetId = msg.sender_id === profile.id ? msg.recipient_id : msg.sender_id;
  } else if (msg.sender_id && msg.recipient_group === "all_creators" && msg.sender_id !== profile.id) {
    // Broadcast-Reply: Creator antwortet direkt an den Broadcast-Sender (Admin/Manager).
    // Keine Korrespondenz-Kette — Reply startet einen neuen direct-Thread.
    canReply = true;
    replyTargetId = msg.sender_id;
  }

  // Sender-Profile fuer alle Korrespondenz-Items + Gespraechspartner.
  // Wichtig: profiles-RLS erlaubt Creator nicht andere Profile zu lesen.
  // Wir nutzen Service-Role-Lookup (loadProfileLabels) — gibt nur
  // display_name + tiktok_username + role zurueck (keine PII).
  const senderIds = [
    ...correspondence.map((c) => c.sender_id),
    msg.sender_id,
    msg.recipient_id,
  ].filter((id): id is string => !!id);
  const profileMap = await loadProfileLabels(senderIds);

  // Legacy-Alias fuer alten Code-Pfad (sender-name fuer Bubbles)
  const senderMap = new Map<string, string>();
  profileMap.forEach((p, id) => {
    if (p.role === "admin" || p.role === "manager") senderMap.set(id, "ZOE Management");
    else senderMap.set(id, p.display_name || "Creator");
  });

  // Gespraechspartner-Label fuer Header — mit Handle "Creator · @user"
  const partnerId =
    msg.sender_id === profile.id ? msg.recipient_id : msg.sender_id;
  const headerLabel: string = msg.recipient_group === "all_creators"
    ? "ZOE Broadcast"
    : formatPartnerLabel(partnerId ? profileMap.get(partnerId) : undefined, { withHandle: true });

  // Lese-/Bestaetigungs-Status fuer Gegenseite (zeigt dem Sender ob gelesen wurde)
  let readByPartnerAt: string | null = null;
  if (msg.sender_id === profile.id && msg.recipient_id) {
    const { data: partnerRead } = await supabase
      .from("message_reads")
      .select("read_at")
      .eq("message_id", msg.id)
      .eq("reader_id", msg.recipient_id)
      .maybeSingle();
    readByPartnerAt = partnerRead?.read_at ?? null;
  }

  // Wenn keine Kette: nur die aktuelle Nachricht zeigen
  const items: ChainItem[] = correspondence.length > 0 ? correspondence : [{
    id: msg.id,
    subject: msg.subject,
    body: msg.body,
    sent_at: msg.sent_at,
    sender_id: msg.sender_id,
    recipient_id: msg.recipient_id,
    category: msg.category,
    attachments: msg.attachments,
  }];
  const selectedVisible = items.some(item => item.id === msg.id);
  const replySubject = `Re: ${baseSubject}`;

  const displayed = items.filter(item =>
    item.recipient_id === profile.id || (item.id === msg.id && msg.recipient_group === "all_creators")
  ).map(item => item.id);
  const readSaved = await markDisplayedRead(displayed);

  // Reactions fuer aktuelle Message
  const { data: reactionsRaw, error: reactionError, count: reactionCount } = await supabase
    .from("message_reactions")
    .select("emoji, profile_id", { count: "exact" })
    .eq("message_id", msg.id);
  const reactionAggregate = new Map<string, { count: number; reacted_by_me: boolean }>();
  for (const r of reactionsRaw ?? []) {
    const cur = reactionAggregate.get(r.emoji) ?? { count: 0, reacted_by_me: false };
    cur.count++;
    if (r.profile_id === profile.id) cur.reacted_by_me = true;
    reactionAggregate.set(r.emoji, cur);
  }
  const initialReactions = Array.from(reactionAggregate.entries()).map(
    ([emoji, agg]) => ({ emoji, ...agg }),
  );

  return (
    <>
      <PortalNav
        displayName={profile.display_name}
        email={profile.email}
        avatarUrl={profile.avatar_url}
        isAdmin={profile.role === "admin"}
        isManager={profile.role === "manager"}
      />

      <main className="container-luxe py-10 md:py-16 max-w-[640px] mx-auto">
        <Link
          href={returnHref}
          className="inline-flex items-center gap-2 text-cream/40 hover:text-champagne text-[10px] uppercase tracking-[0.3em] mb-12 transition-colors"
        >
          <span aria-hidden="true">←</span> {base === "/portal/inbox" ? "Inbox" : "Admin-Nachrichten"}
        </Link>

        {(!readSaved || readError) && <p role="status">Lesestand nicht vollständig bestätigt. Bitte neu laden.</p>}
        {justSent && msg.sender_id === profile.id && (
          <div className="border border-champagne/40 bg-champagne/5 px-4 py-3 mb-10 flex items-center justify-between gap-3">
            <p className="text-champagne text-sm">Nachricht gesendet.</p>
            <span className="text-champagne text-[10px] uppercase tracking-[0.25em]">OK</span>
          </div>
        )}

        {/* Gespraechs-Header — Partner + Status */}
        <div className="mb-12 pb-6 border-b border-cream/[0.06]">
          <p className="text-cream/45 text-[10px] uppercase tracking-[0.3em] mb-2">
            Gespraech mit
          </p>
          <p className="font-display italic text-champagne text-2xl md:text-3xl leading-tight mb-3">
            {headerLabel}
          </p>
          <div className="flex items-center gap-3 flex-wrap text-[10px] uppercase tracking-[0.25em]">
            {!selectedVisible ? null : msg.sender_id === profile.id ? (
              readByPartnerAt ? (
                <span className="text-champagne">Gelesen · {formatLongDate(readByPartnerAt)}</span>
              ) : (
                <span className="text-cream/55">Gesendet</span>
              )
            ) : readError || !readSaved ? (
              <span>Lesestand unklar</span>
            ) : readInfo?.acknowledged_at ? (
              <span className="text-champagne">Bestaetigt</span>
            ) : msg.requires_ack && addressed && !readError ? (
              <span className="text-champagne">Bestaetigung offen</span>
            ) : readInfo?.read_at || displayed.includes(msg.id) ? (
              <span className="text-cream/45">Gelesen</span>
            ) : (
              <span className="text-cream/55">Neu</span>
            )}
            {!historyFailed && chainCount > 1 && (
              <span className="text-cream/35">{chainCount} Nachrichten</span>
            )}
          </div>
        </div>

        {/* Subject als kleiner Kontext-Header — nur wenn nicht autogeneriert aus Body */}
        {baseSubject && !baseSubject.endsWith("...") && (
          <p className="text-cream/45 text-[11px] uppercase tracking-[0.3em] mb-6">
            Betreff · {baseSubject}
          </p>
        )}

        {attachmentsUnavailable && <p role="status">Anlagen konnten nicht geladen werden. Bitte bei Bedarf neu laden.</p>}
        {historyFailed ? <p role="status">Der Verlauf konnte nicht vollständig geladen werden. Nur die gewählte Nachricht ist sichtbar.</p>
          : sections > 1 && (
            <nav aria-label="Gesprächsverlauf" className="flex flex-wrap gap-4 mb-6 text-champagne">
              {section > 1 && <Link prefetch={false} href={historyLink(section - 1)}>Ältere Nachrichten</Link>}
              <span>Abschnitt {section} von {sections}</span>
              {section < sections && <Link prefetch={false} href={historyLink(section + 1)}>Neuere Nachrichten</Link>}
              {!selectedVisible && <Link prefetch={false} href={historyLink(0)}>Zur gewählten Nachricht</Link>}
            </nav>
          )}
        {/* Chat-Timeline mit Bubbles */}
        <article className="space-y-4 mb-12">
          {items.map((item) => {
            const isFromMe = item.sender_id === profile.id;
            const paths = Array.isArray(item.attachments)
              ? [...new Set(item.attachments.filter(path => typeof path === "string" && path.length > 0))]
              : [];
            const senderName = item.sender_id ? senderMap.get(item.sender_id) : null;
            return (
              <div
                key={item.id}
                className={`flex ${isFromMe ? "justify-end" : "justify-start"}`}
              >
                <div className={`max-w-[85%] md:max-w-[75%] ${isFromMe ? "items-end" : "items-start"} flex flex-col`}>
                  {!isFromMe && senderName && (
                    <p className="text-cream/45 text-[10px] uppercase tracking-[0.25em] mb-1.5 px-1">
                      {senderName}
                    </p>
                  )}
                  <div className={`px-4 py-3 md:px-5 md:py-4 leading-relaxed whitespace-pre-wrap text-sm md:text-base ${
                    isFromMe
                      ? "bg-champagne text-ink"
                      : "bg-cream/[0.05] text-cream/90 border border-cream/[0.08]"
                  }`}>
                    {item.body}
                  </div>
                  <p className={`text-cream/35 text-[10px] uppercase tracking-[0.25em] mt-1.5 px-1 ${isFromMe ? "text-right" : ""}`}>
                    {new Date(item.sent_at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" })}
                    {" · "}
                    {formatLongDate(item.sent_at)}
                  </p>

                  {paths.length > 0 && (
                    <div className="mt-2 w-full">
                      <AttachmentList paths={paths} />
                    </div>
                  )}
                  {item.id === msg.id && (
                    <div className={`mt-2 max-w-full ${isFromMe ? "self-end" : "self-start"}`}>
                      {reactionError || !reactionsRaw || reactionCount !== reactionsRaw.length
                        ? <p role="status" className="text-sm">Reaktionen konnten nicht geladen werden.</p>
                        : <ReactionBar messageId={msg.id} initialReactions={initialReactions} />}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </article>

        {/* Acknowledge falls noetig */}
        {selectedVisible && msg.requires_ack && addressed && !readError && (
          <div className="mt-32 pt-12 border-t border-cream/[0.05]">
            {readInfo?.acknowledged_at ? (
              <p className="text-cream/35 text-[11px] uppercase tracking-[0.3em]">
                Bestätigt · {formatLongDate(readInfo.acknowledged_at)}
              </p>
            ) : (
              <div>
                <p className="eyebrow mb-5">Bestätigung erforderlich</p>
                <p className="text-cream/55 text-sm leading-relaxed mb-6 max-w-md">
                  Bitte bestätige, dass du diese Nachricht gelesen und verstanden
                  hast.
                </p>
                <AcknowledgeButton key={msg.id} messageId={msg.id} />
              </div>
            )}
          </div>
        )}

        {/* Reply — als ruhige Verlaengerung */}
        {canReply && replyTargetId && (
          <div className="mt-32 md:mt-40 pt-16 md:pt-20 border-t border-cream/[0.04]">
            <p className="eyebrow mb-8">Antworten</p>
            <ReplyForm
              recipientId={replyTargetId}
              defaultSubject={replySubject}
            />
          </div>
        )}

        {/* Footer */}
        <div className="mt-32 pt-10 border-t border-cream/[0.04] flex items-center justify-between text-[10px] uppercase tracking-[0.3em]">
          <p className="text-cream/25">
            {selectedVisible && readInfo?.read_at
              ? `Gelesen · ${formatLongDate(readInfo.read_at)}`
              : ""}
          </p>
          <Link
            href={returnHref}
            className="text-cream/45 hover:text-champagne transition-colors"
          >
            Zurück
          </Link>
        </div>
      </main>
    </>
  );
}
