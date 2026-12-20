// Push 1.2 · einziger Schreibweg des persönlichen Wochenlinks (ohne Login).
// Bewusst ein eigener API-Pfad statt Server Actions: Die Portalpause lässt genau diesen Pfad zu
// (OPEN_API_PREFIXES), keine anderen Aktionen (Codex P1, 20.12.2026).
// Berechtigung = gültige, nicht widerrufene Linkkennung; Prüfung in der Datenbank (Migration 0070).
// Die Kennung kommt nur im Body, wird gehasht und nie protokolliert.

import { NextResponse } from "next/server";
import { getLink, saveLink } from "@/lib/push/store";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }
  try {
    const res = body.op === "save"
      ? await saveLink(body.token, body.decision, body.slots, body.version)
      : body.op === "get"
        ? await getLink(body.token)
        : { ok: false, reason: "bad_request" };
    return NextResponse.json(res, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch {
    return NextResponse.json({ ok: false, reason: "failed" }, { status: 500 });
  }
}
