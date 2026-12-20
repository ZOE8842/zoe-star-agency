// Push 1.2 · Speicher für den Wochenlink (nur Server).
//
// Echt:  Supabase-Funktionen aus Migration 0070 über service_role (push_link_get / push_link_save).
//        Fehlen die Funktionen (Migration nicht eingespielt): "nicht verbunden", nie Beispieldaten.
// Test:  nur außerhalb der Produktion (VERCEL_ENV !== "production") und nur für feste Test-Links
//        ("test_…"). Fiktive Testprofile, Speicherung im Cookie dieses Browsers. Keine echten Creator.
//
// Das Link-Geheimnis kommt nur im Request-Body an (Link mit #-Teil), wird hier gehasht und nie protokolliert.

import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { isMissingRelation } from "@/lib/live/data";
import { slotsOk, type Decision, type Slots } from "./rules";
import { pushDeadline, testWeek } from "./time";

export interface LinkState {
  ok: true;
  market: "DE" | "FR";
  weekStart: string;
  deadline: string;
  graceUntil: string | null;
  open: boolean;
  lateNow: boolean;
  handle: string;
  language: "DE" | "FR" | "TR" | "EN";
  decision: Decision | null;
  slots: Slots | null;
  version: number;
  late: boolean | null;
  test: boolean;
}
export type LinkFail = { ok: false; reason: "invalid" | "market_locked" | "not_connected" | "failed" };
export type SaveFail = { ok: false; reason: "invalid" | "market_locked" | "closed" | "bad_slots" | "conflict" | "already_submitted" | "not_connected" | "failed"; version?: number };
export type SaveOk = { ok: true; version: number; late: boolean; decision: Decision; slots: Slots; weekStart: string; test: boolean };

const TOKEN_RE = /^[A-Za-z0-9_-]{20,100}$/;
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

// ---------- Testmodus (Vorschau) ----------
// Grenze (Codex P2, 20.12.): Der Testspeicher liegt im Cookie dieses Browsers und ist NICHT atomar.
// Zwei gleichzeitige Anfragen desselben Browsers können sich überschreiben. Die verbindliche Regel
// "erste Einreichung endgültig" setzt nur die Datenbank (0070) durch. Testmodus = Anschauung.
// Codex P2: nur ausdrücklich erlaubt (Vercel-Vorschau oder ZOE_PUSH_TESTMODE=1), nie in Produktion
export const TEST_ALLOWED = () =>
  process.env.VERCEL_ENV !== "production" &&
  (process.env.VERCEL_ENV === "preview" || process.env.ZOE_PUSH_TESTMODE === "1");
const TEST_PROFILES: Record<string, { handle: string; language: LinkState["language"]; market: "DE" | "FR" }> = {
  test_de_creator_ohne_portal_0001: { handle: "test.creator", language: "DE", market: "DE" },
  test_tr_creator_ohne_portal_0002: { handle: "test.tuerkce", language: "TR", market: "DE" },
  test_fr_sprache_de_agentur_0003: { handle: "test.francais", language: "FR", market: "DE" },
  test_fr_agentur_gesperrt_000004: { handle: "test.france", language: "FR", market: "FR" },
};
export const TEST_TOKENS = Object.keys(TEST_PROFILES);
const TEST_COOKIE = "zoe_push_test";
type TestEntry = { decision: Decision; slots: Slots; version: number; late: boolean; updatedAt: string };

async function readTest(): Promise<Record<string, TestEntry>> {
  try {
    const raw = (await cookies()).get(TEST_COOKIE)?.value;
    const v = raw ? JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) : {};
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

function testState(token: string, store: Record<string, TestEntry>, now: Date): LinkState | LinkFail {
  const p = TEST_PROFILES[token];
  if (!p) return { ok: false, reason: "invalid" };
  if (p.market !== "DE") return { ok: false, reason: "market_locked" };
  const weekStart = testWeek(now);
  const deadline = pushDeadline(weekStart).toISOString();
  const e = store[`${token}|${weekStart}`]; // Codex P2: je Link UND Woche, alte Woche blockiert nicht
  return {
    ok: true, market: "DE", weekStart, deadline, graceUntil: null,
    open: now < new Date(deadline), lateNow: now >= new Date(deadline),
    handle: p.handle, language: p.language,
    decision: e?.decision ?? null, slots: e?.slots ?? null, version: e?.version ?? 0, late: e?.late ?? null, test: true,
  };
}

// ---------- Echt ----------
function sr() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

export async function getLink(token: unknown): Promise<LinkState | LinkFail> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return { ok: false, reason: "invalid" };
  if (token.startsWith("test_")) {
    if (!TEST_ALLOWED()) return { ok: false, reason: "invalid" };
    return testState(token, await readTest(), new Date());
  }
  const sb = sr();
  if (!sb) return { ok: false, reason: "not_connected" };
  const { data, error } = await sb.rpc("push_link_get", { p_token_hash: hashToken(token) });
  if (error) return { ok: false, reason: isMissingRelation(error) ? "not_connected" : "failed" };
  const d = data as Record<string, unknown>;
  if (!d?.ok) return { ok: false, reason: d?.reason === "market_locked" ? "market_locked" : "invalid" };
  return {
    ok: true, market: "DE", weekStart: String(d.week_start), deadline: String(d.deadline),
    graceUntil: (d.grace_until as string) ?? null, open: d.open === true, lateNow: d.late_now === true,
    handle: String(d.handle), language: (d.language as LinkState["language"]) ?? "DE",
    decision: (d.decision as Decision) ?? null, slots: (d.slots as Slots) ?? null,
    version: Number(d.version ?? 0), late: (d.late as boolean) ?? null, test: false,
  };
}

export async function saveLink(token: unknown, decision: unknown, slots: unknown, expected: unknown): Promise<SaveOk | SaveFail> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return { ok: false, reason: "invalid" };
  if (!slotsOk(decision, slots)) return { ok: false, reason: "bad_slots" };
  const v = typeof expected === "number" && Number.isInteger(expected) && expected >= 0 ? expected : -1;
  const dec = decision as Decision, sl = slots as Slots;
  if (token.startsWith("test_")) {
    if (!TEST_ALLOWED()) return { ok: false, reason: "invalid" };
    const store = await readTest(), now = new Date();
    const st = testState(token, store, now);
    if (!st.ok) return { ok: false, reason: st.reason === "market_locked" ? "market_locked" : "invalid" };
    if (st.decision) return { ok: false, reason: "already_submitted", version: st.version }; // Push 1.5
    if (!st.open) return { ok: false, reason: "closed" };
    if (st.version !== v) return { ok: false, reason: "conflict", version: st.version };
    store[`${token}|${st.weekStart}`] = { decision: dec, slots: sl, version: st.version + 1, late: false, updatedAt: now.toISOString() };
    (await cookies()).set(TEST_COOKIE, Buffer.from(JSON.stringify(store)).toString("base64url"), {
      httpOnly: true, sameSite: "strict", secure: !!process.env.VERCEL /* auf Vercel immer https; lokal http */, path: "/", maxAge: 60 * 60 * 24 * 7,
    });
    return { ok: true, version: st.version + 1, late: false, decision: dec, slots: sl, weekStart: st.weekStart, test: true };
  }
  const sb = sr();
  if (!sb) return { ok: false, reason: "not_connected" };
  const { data, error } = await sb.rpc("push_link_save", {
    p_token_hash: hashToken(token), p_decision: dec, p_slots: sl, p_expected_version: v,
  });
  if (error) return { ok: false, reason: isMissingRelation(error) ? "not_connected" : "failed" };
  const d = data as Record<string, unknown>;
  if (!d?.ok) {
    const r = String(d?.reason ?? "failed");
    const known = ["invalid", "market_locked", "closed", "bad_slots", "conflict", "already_submitted"] as const;
    return { ok: false, reason: (known as readonly string[]).includes(r) ? (r as SaveFail["reason"]) : "failed", version: d?.version as number | undefined };
  }
  return { ok: true, version: Number(d.version), late: d.late === true, decision: dec, slots: sl, weekStart: String(d.week_start), test: false };
}

// Für die Admin-Ansicht der Vorschau: Testantworten dieses Browsers
export async function testOverview(now = new Date()) {
  if (!TEST_ALLOWED()) return null;
  const store = await readTest();
  return TEST_TOKENS.filter((t) => TEST_PROFILES[t].market === "DE").map((t) => {
    const p = TEST_PROFILES[t], e = store[`${t}|${testWeek(now)}`];
    return { handle: p.handle, language: p.language, decision: e?.decision ?? null, slots: e?.slots ?? null,
      version: e?.version ?? 0, status: !e ? "offen" : e.decision === "no_push" ? "verzichtet" : "gemeldet", weekStart: testWeek(now) };
  });
}
