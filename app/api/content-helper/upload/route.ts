// Content-Helper Upload — Video/Bild in private creator-content Bucket.
// User-Folder isoliert. Bilder bis 5 MB, Videos bis 200 MB. Pfad: <user.id>/<uuid>.<ext>

import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { contentFormats, uploadProblem } from "@/lib/services/content-file";
import { contentAccess } from "@/lib/services/content-access";
import { randomUUID } from "crypto";
import { createClient as createServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Nicht eingeloggt." }, { status: 401 });
  }
  if (!(await contentAccess(supabase, user.id))) {
    return NextResponse.json({ error: "Kein Zugriff auf den Content-Helfer." }, { status: 403 });
  }

  const fd = await req.formData().catch(() => null);
  if (!fd) return NextResponse.json({ error: "Upload nicht lesbar." }, { status: 400 });
  const file = fd.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Keine Datei." }, { status: 400 });
  }
  const kind = fd.get("kind") ?? (file.type.startsWith("image/") ? "image" : "video_file");
  const problem = uploadProblem(String(kind), file);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  const ext = contentFormats[file.type as keyof typeof contentFormats];
  const path = `${user.id}/${randomUUID()}.${ext}`;
  const buf = Buffer.from(await file.arrayBuffer());

  const { data, error } = await admin.storage
    .from("creator-content")
    .upload(path, buf, { contentType: file.type, upsert: false });
  if (error || data?.path !== path) {
    return NextResponse.json({ error: "Upload nicht bestätigt." }, { status: 500 });
  }

  return NextResponse.json({ success: true, storage_path: path, size: file.size, mime: file.type });
}
