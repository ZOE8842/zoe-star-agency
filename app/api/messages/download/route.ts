// Signed-URL fuer Attachment-Download
// GET ?path=<storage-path> -> { url } (1h gueltig)
// Sicherheit: User muss Empfaenger ODER Sender der Message sein,
// in der dieser Path als Attachment registriert ist.

import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { attachmentOwner } from "@/lib/inbox/attachment-path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Nicht eingeloggt." }, { status: 401 });
  }

  const path = req.nextUrl.searchParams.get("path");
  if (!path) {
    return NextResponse.json({ error: "Pfad fehlt." }, { status: 400 });
  }

  const owner = attachmentOwner(path);
  const missing = () => NextResponse.json({ error: "Anhang nicht gefunden." }, { status: 404 });
  if (!owner) return missing();

  // Erst in der Sitzung auf Beteiligung und Absender einschränken, dann begrenzen.
  // Derselbe Upload kann in mehreren Nachrichten des Absenders vorkommen.
  const { data: msg, error: lookupError } = await supabase
    .from("messages")
    .select("sender_id, recipient_id, recipient_group, attachments")
    .eq("sender_id", owner)
    .is("conversation_id", null)
    .or(`sender_id.eq.${user.id},recipient_id.eq.${user.id},recipient_group.eq.all_creators`)
    .contains("attachments", [path])
    .limit(1)
    .maybeSingle();

  if (lookupError) {
    return NextResponse.json({ error: "Anhang derzeit nicht verfügbar." }, { status: 503 });
  }
  if (!msg || msg.sender_id !== owner || !Array.isArray(msg.attachments) || !msg.attachments.includes(path) ||
      (msg.sender_id !== user.id && msg.recipient_id !== user.id && msg.recipient_group !== "all_creators")) return missing();

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const { data: signed, error } = await admin.storage
    .from("message-attachments")
    .createSignedUrl(path, 3600);

  if (error || !signed) {
    return NextResponse.json({ error: "Signed-URL-Fehler." }, { status: 500 });
  }

  return NextResponse.json({ url: signed.signedUrl });
}
