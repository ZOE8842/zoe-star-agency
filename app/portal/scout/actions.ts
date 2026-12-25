"use server";

// Scout-Bereich (SCOUTRECHTE-0538, Vorgabe 9): Server Actions. Jede Aktion prueft ERNEUT
// requireScout (Anmeldung + Portalpause + zweiter Faktor + freigegebener Scout) und liest bzw.
// handelt nur ueber lib/scout/zugang.ts (0089-Funktionen). Markt und Rechte prueft zusaetzlich
// die Datenbank. Keine Admin-Rechte, keine Service-Rolle, kein Tabellenzugriff.

import { z } from "zod";
import { requireScout } from "@/lib/scout/zugang-server";
import {
  BESTAETIGUNG_GESPERRT,
  bestaetigbar,
  loadScout,
  scoutAusblenden,
  scoutBestaetigen,
  scoutEinblenden,
  scoutZurueckgeben,
  SCOUT_MELDUNG,
} from "@/lib/scout/zugang";
import {
  countsFor,
  DECIDE_MESSAGES,
  PAGE_SIZE,
  planDecision,
  queryProfiles,
  ZOE_ORDERS,
  type ZoeResponse,
  type ZoeStatus,
} from "@/lib/zoe-ui/model";

const SCOUT_VIEWS = ["live", "mine", "hidden"] as const;

const QueryInput = z.object({
  market: z.enum(["DE", "FR"]),
  view: z.enum(SCOUT_VIEWS),
  search: z.string().max(200).default(""),
  only: z.boolean().default(false),
  support: z.enum(["all", "gift", "visit"]).default("all"),
  order: z.enum(ZOE_ORDERS as unknown as ["diamonds", "minutes", "eyes", "name"]).default("diamonds"),
  offset: z.number().int().min(0).max(1_000_000).default(0),
  limit: z.number().int().min(1).max(48).default(PAGE_SIZE),
});

const DecideInput = z.object({
  id: z.string().max(200),
  state: z.enum(["active", "off", "mine"]),
  version: z.number().int().min(0).max(1_000_000),
  market: z.enum(["DE", "FR"]),
});

export type ScoutQueryOutcome = { ok: true; data: ZoeResponse } | { ok: false; message: string };
export type ScoutDecideOutcome = { ok: true; revision: number; previous: ZoeStatus } | { ok: false; message: string };

const asOf = (now: number) =>
  new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(now));

export async function scoutQuery(raw: unknown): Promise<ScoutQueryOutcome> {
  const { supabase, user } = await requireScout();
  const parsed = QueryInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Ungültige Anfrage." };
  const req = { ...parsed.data, support: "all" as const, only: false };   // keine Supporter-Daten fuer Scouts
  const now = Date.now();
  const lage = await loadScout(supabase, req.market, now, user.id);
  if (!lage.ok) return { ok: false, message: lage.reason === "kein_zugang" ? SCOUT_MELDUNG.kein_zugang : "Daten konnten nicht geladen werden." };
  const page = queryProfiles(lage.profiles, { ...req, dash: false });
  const counts = countsFor(lage.profiles, req.market);
  const feedOK = lage.feed === "ok";
  return {
    ok: true,
    data: {
      total: page.total,
      items: page.items,
      counts: feedOK ? counts : { ...counts, live: null },
      summary: { asOf: asOf(now), today: null, yesterday: null, active: null, month: null, growth: null, rate: null, bonus: null, forecast: null },
      feedOK,
      ...(feedOK ? {} : { liveReason: "Scout-Feed nicht aktuell" }),
      ...(req.view === "live" && feedOK && page.total === 0 ? { emptyText: "Gerade kein geprüft freies LIVE in diesem Markt." } : {}),
    },
  };
}

export async function scoutDecide(raw: unknown): Promise<ScoutDecideOutcome> {
  const { supabase, user } = await requireScout();
  const parsed = DecideInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: DECIDE_MESSAGES.bad_request };
  const { id, state, version, market } = parsed.data;
  // Aktuellen Stand nur ueber die Scout-Funktionen lesen (gleiche Planung wie im Admin)
  const lage = await loadScout(supabase, market, Date.now(), user.id);
  if (!lage.ok) return { ok: false, message: SCOUT_MELDUNG.kein_zugang };
  const p = lage.profiles.find((x) => x.id === id);
  // wie Admin (B1): fuer dich ausgeblendet -> nichts bestaetigen
  if (state === "mine" && p?.hidden === true) return { ok: false, message: "Für dich ausgeblendet. Nichts bestätigt." };
  const current = p ? { state: p.status === "mine" ? "green" : p.status === "taken" ? "green" : p.status === "off" ? "red" : "withdrawn",
    version: p.version, by: p.status === "mine" ? user.id : null } : null;
  const plan = planDecision(id, p && p.version > 0 ? current : null, state, version, { viewer: user.id, hidden: p?.hidden === true });
  if (!plan.ok) return { ok: false, message: DECIDE_MESSAGES[plan.reason] ?? "Abgelehnt." };
  let res;
  if (plan.action === "green") {
    // ANZEIGE-0632 Punkt 2: neue Kandidaten erst nach eingespieltem 0088/0089 bestaetigbar
    if (!p || !bestaetigbar(p)) return { ok: false, message: BESTAETIGUNG_GESPERRT };
    // Raum aus der eigenen Scout-Sicht, nie aus dem Browser: videoKey setzt buildCandidates nur fuer
    // ein frei geprueftes Profil mit Pruefung genau dieses Raums (gleiche Regel wie in der Admin-Ansicht)
    const room = p?.eligible === "free" ? p.videoKey : undefined;
    if (!room) return { ok: false, message: DECIDE_MESSAGES.room_unknown };
    res = await scoutBestaetigen(supabase, market, id, room, plan.expectedVersion);
  } else if (plan.action === "undo") res = await scoutZurueckgeben(supabase, market, id, plan.expectedVersion);
  else if (plan.action === "hide") res = await scoutAusblenden(supabase, market, id, p?.handle ?? "");
  else res = await scoutEinblenden(supabase, id);
  if (!res.ok) return { ok: false, message: SCOUT_MELDUNG[res.reason] ?? DECIDE_MESSAGES[res.reason] ?? "Abgelehnt." };
  return { ok: true, revision: res.version ?? plan.expectedVersion, previous: plan.previous };
}
