"use server";

// 05/06 · Admin-Aktionen für die Push-Runde (nur freigegebener Admin, jede Aktion prüft erneut).
// Wirkt ausschließlich über die Funktionen aus Migration 0070. Ist 0070 nicht eingespielt: "nicht verbunden".
// Kein Versand: Links und Nachrichten werden nur zum Kopieren angezeigt. Linkkennungen werden nur einmal
// an den Admin zurückgegeben, nie gespeichert (nur ihr SHA-256) und nie protokolliert.

import { randomBytes } from "node:crypto";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { isMissingRelation } from "@/lib/live/data";
import { hasLiveAccess } from "@/lib/live/access-once";
import { isIsoDate } from "@/lib/planung/core";
import { readSnapshotFile } from "@/lib/planung/snapshot";
import { rosterState, snapshotSyncIssue } from "@/lib/push/admin";
import { rosterRows } from "@/lib/push/roster";
import { hashToken } from "@/lib/push/store";
import { buildYang, type OverviewRow, type YangExport } from "@/lib/push/yang";
import { addDays } from "@/lib/push/rules";
import { personalMessage, pushDates } from "@/lib/push/dates";
import { testWeek } from "@/lib/push/time";
import { createClient as createServiceClient } from "@supabase/supabase-js";

type Fail = { ok: false; message: string };
const NOT_CONNECTED: Fail = { ok: false, message: "Push-Speicher nicht verbunden (Migration 0070 nicht eingespielt)." };

const WRONG_WEEK: Fail = { ok: false, message: "Die Planungswoche stimmt nicht mehr. Bitte neu laden." };

type RosterStamp = { roster_complete?: boolean; roster_synced_at?: string | null };
const STALE_ROSTER: Fail = { ok: false, message: "Wochenliste fehlt, ist unvollständig oder veraltet. Bitte zuerst abgleichen." };

function rosterReady(stamp: RosterStamp | undefined, rows: unknown): boolean {
  if (!Array.isArray(rows) || typeof stamp?.roster_synced_at !== "string") return false;
  const state = rosterState(stamp.roster_synced_at, stamp.roster_complete === true, rows.length, Date.now());
  return state === "vollstaendig" || state === "leer";
}

async function guard() {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) return null;
  return supabase;
}

async function campaignId(sb: NonNullable<Awaited<ReturnType<typeof guard>>>, week: string) {
  const { data, error } = await sb.rpc("push_admin_campaign", { p_market: "DE", p_week_start: week });
  if (error) return { error: isMissingRelation(error) ? NOT_CONNECTED : ({ ok: false, message: "Runde konnte nicht angelegt werden." } as Fail) };
  const d = data as { ok?: boolean; campaign_id?: string; reason?: string };
  if (!d?.ok || !d.campaign_id) return { error: { ok: false, message: "Runde abgelehnt: " + (d?.reason ?? "unbekannt") } as Fail };
  return { id: d.campaign_id };
}

// Wochenliste aus Gruppen + bestätigten Einzelpersonen an 0070 übergeben
export async function syncWeekRosterAction(expectedWeek: unknown): Promise<Fail | { ok: true; rows: number; removed: number; problems: string[]; eligible: { creatorId: string; handle: string }[] }> {
  const sb = await guard();
  if (!sb) return { ok: false, message: "Kein Zugriff." };
  const snap = await readSnapshotFile();
  if (snap.kind !== "ok" || !snap.rosterAt) return { ok: false, message: "Creator-Liste noch nicht verbunden." };
  const now = new Date();
  const week = testWeek(now);
  if (expectedWeek !== week) return WRONG_WEEK;
  const issue = snapshotSyncIssue(snap.data.today, snap.rosterAt, week, now.getTime());
  if (issue) return { ok: false, message: issue };
  const { rows, problems } = rosterRows(snap.data);
  const c = await campaignId(sb, week);
  if ("error" in c) return c.error!;
  const { data, error } = await sb.rpc("push_admin_roster", {
    p_campaign_id: c.id, p_rows: rows, p_synced_at: snap.rosterAt, p_complete: problems.length === 0, p_source: "gruppen+einzeln",
  });
  if (error) return isMissingRelation(error) ? NOT_CONNECTED : { ok: false, message: "Abgleich fehlgeschlagen." };
  const d = data as { ok?: boolean; rows?: number; removed?: number; reason?: string };
  if (!d?.ok) return { ok: false, message: "Abgleich abgelehnt: " + (d?.reason ?? "unbekannt") };
  const eligible = rows.filter(r => r.eligible).map(r => ({ creatorId: r.creator_id, handle: r.handle }));
  return { ok: true, rows: d.rows ?? 0, removed: d.removed ?? 0, problems, eligible };
}

// 0102 (26.12.2026): Empfänger-Schlüssel = Backstage-ID oder @handle (Gruppenmitglied ohne Backstage-ID).
// Persönliche Links für alle berechtigten Empfänger ohne aktiven Link. Nur Anzeige, kein Versand.
// reissue: Liste von Backstage-IDs, deren Link neu ausgestellt wird (alter Link wird ungültig)
export async function createLinksAction(reissue: unknown, expectedWeek: unknown): Promise<Fail | { ok: true; links: { creatorId: string; handle: string; language: string; message: string }[] }> {
  const sb = await guard();
  if (!sb) return { ok: false, message: "Kein Zugriff." };
  if (!Array.isArray(reissue) || !reissue.every(x => typeof x === "string" && /^([0-9]{5,25}|@[a-z0-9._]{1,24})$/.test(x))) {
    return { ok: false, message: "Ungültige Auswahl." };
  }
  const again = new Set<string>(reissue);
  const week = testWeek(new Date());
  if (expectedWeek !== week) return WRONG_WEEK;
  const { data, error } = await sb.rpc("push_admin_week", { p_market: "DE", p_week_start: week });
  if (error) return isMissingRelation(error) ? NOT_CONNECTED : { ok: false, message: "Übersicht nicht lesbar." };
  const d = data as { ok?: boolean; campaign_id?: string; campaign?: RosterStamp; rows?: { creator_id: string; handle: string; language: string; eligible: boolean; link: string; link_revision: number; status: string }[] };
  if (!d?.ok || !d.campaign_id) return { ok: false, message: "Erst die Wochenliste übernehmen." };
  if (!rosterReady(d.campaign, d.rows)) return STALE_ROSTER;
  // 1.5: fester Ursprung statt Host-Header (kein Einschleusen fremder Domains in persönliche Links)
  const origin = process.env.ZOE_PUSH_ORIGIN ?? "";
  let okOrigin = false;
  try { okOrigin = origin.startsWith("https://") && new URL(origin).origin === origin; } catch {}
  if (!okOrigin && !(process.env.ZOE_PUSH_TESTMODE === "1" && origin.startsWith("http://127.0.0.1"))) {
    return { ok: false, message: "Linkadresse nicht eingerichtet (fester HTTPS-Ursprung fehlt)." };
  }
  const links: { creatorId: string; handle: string; language: string; message: string }[] = [];
  for (const r of d.rows ?? []) {
    if (!r.eligible || r.status !== "offen") continue;
    if (again.size ? !again.has(r.creator_id) : r.link === "aktiv") continue;
    const token = randomBytes(32).toString("base64url");
    const res = await sb.rpc("push_admin_link", { p_campaign_id: d.campaign_id, p_creator_id: r.creator_id, p_token_hash: hashToken(token),
      p_expected_revision: r.link === "keiner" ? null : r.link_revision });
    if (res.error || !(res.data as { ok?: boolean })?.ok) continue;
    const lang = r.language === "FR" || r.language === "TR" ? r.language : "DE";
    links.push({ creatorId: r.creator_id, handle: r.handle, language: lang, message: personalMessage(week, lang, `${origin}/push#${token}`) });
  }
  if (again.size && !links.length) {
    return { ok: false, message: "Link nicht neu ausgestellt. Bitte Empfänger und Linkstatus prüfen." };
  }
  return { ok: true, links };
}

export async function revokeLinkAction(creatorId: unknown, expectedWeek: unknown): Promise<Fail | { ok: true }> {
  const sb = await guard();
  if (!sb) return { ok: false, message: "Kein Zugriff." };
  if (typeof creatorId !== "string" || !/^([0-9]{5,25}|@[a-z0-9._]{1,24})$/.test(creatorId)) return { ok: false, message: "ID ungültig." };
  const week = testWeek(new Date());
  if (expectedWeek !== week) return WRONG_WEEK;
  const ov = await sb.rpc("push_admin_week", { p_market: "DE", p_week_start: week });
  const id = (ov.data as { campaign_id?: string })?.campaign_id;
  if (ov.error || !id) return NOT_CONNECTED;
  const { data } = await sb.rpc("push_admin_revoke", { p_campaign_id: id, p_creator_id: creatorId });
  return (data as { ok?: boolean })?.ok ? { ok: true } : { ok: false, message: "Kein aktiver Link." };
}

// 06 · Yang-Export (nur lesen, setzt keinen Status)
export async function yangExportAction(expectedWeek: unknown): Promise<Fail | ({ ok: true; campaignId: string; weekStart: string } & YangExport)> {
  const sb = await guard();
  if (!sb) return { ok: false, message: "Kein Zugriff." };
  const week = testWeek(new Date());
  if (expectedWeek !== week) return WRONG_WEEK;
  const { data, error } = await sb.rpc("push_admin_week", { p_market: "DE", p_week_start: week });
  if (error) return isMissingRelation(error) ? NOT_CONNECTED : { ok: false, message: "Übersicht nicht lesbar." };
  const d = data as { ok?: boolean; campaign_id?: string; campaign?: RosterStamp; rows?: OverviewRow[] };
  if (!d?.ok || !d.campaign_id) return { ok: false, message: "Für diese Woche gibt es noch keine Runde." };
  if (!rosterReady(d.campaign, d.rows)) return STALE_ROSTER;
  return { ok: true, campaignId: d.campaign_id, weekStart: week, ...buildYang(d.rows ?? [], week) };
}

// 06 · Nesip bestätigt von Hand: diese Versionen sind an Yang gesendet (Kopieren allein zählt nicht)
// Codex P2: die Runde des Exports wird mitgegeben, nicht neu aus dem heutigen Datum berechnet
export async function markSentAction(campaignId: unknown, items: unknown): Promise<Fail | { ok: true; marked: number; conflicts: number }> {
  const sb = await guard();
  if (!sb) return { ok: false, message: "Kein Zugriff." };
  if (!Array.isArray(items) || items.length > 500) return { ok: false, message: "Eingabe ungültig." };
  if (typeof campaignId !== "string" || !/^[0-9a-f-]{36}$/.test(campaignId)) return { ok: false, message: "Runde ungültig." };
  const id = campaignId;
  let marked = 0, conflicts = 0;
  for (const it of items as { creatorId?: unknown; version?: unknown }[]) {
    if (typeof it?.creatorId !== "string" || !Number.isInteger(it?.version)) continue;
    const { data } = await sb.rpc("push_admin_mark_sent", { p_campaign_id: id, p_creator_id: it.creatorId, p_version: it.version });
    if ((data as { ok?: boolean })?.ok) marked++; else conflicts++;
  }
  return { ok: true, marked, conflicts };
}

// ---------------------------------------------------------------------------------------------------------
// 05 · Fold-Versand der persönlichen Links (Regel F: nur auf Nesips Knopfdruck). Diese Aktionen legen NUR
// Aufträge an (0086 push_send_request, nur service_role). Gesendet wird am Haupt-PC je Auftrag genau eine Person.
// Der Plan wird hier auf dem Server neu berechnet; aus dem Browser zählen nur IDs und der Bestätigungstext.

type FoldPlanRow = { creator_id: string; handle: string; eligible: boolean; origin?: string; submitted: boolean; device_status: string | null;
  link_manual?: boolean; order_offen?: boolean };
type Klaeren = { creatorId: string; handle: string; status: string };
// gleiche Zustaende wie push_admin_device_resolve (0077), ohne den Normalfall "gesendet_unbestaetigt"
const KLAEREN = new Set(["unklar", "link_ausgestellt", "vorbereitet"]);
const FOLD_MAX = 100; // höchstens so viele Aufträge je Knopfdruck; Rest im nächsten Durchgang (gleiche Regel wie 0086)

function foldClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createServiceClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } }) : null;
}

async function foldPlan(sr: NonNullable<ReturnType<typeof foldClient>>, week: string, reviewOnly = false) {
  const [plan, stand] = await Promise.all([
    sr.rpc("push_device_plan", { p_market: "DE", p_week_start: week }),
    reviewOnly ? { data: {}, error: null } : sr.rpc("push_send_stand", { p_week_start: week }),
  ]);
  if (plan.error || stand.error) return null;
  const p = plan.data as RosterStamp & { ok?: boolean; rows?: FoldPlanRow[] };
  // Bei der Nachsicht weder eine fehlende Runde noch eine alte RPC ohne Auftragsstatus als leere Liste ausgeben.
  if (reviewOnly && (!p?.ok || !Array.isArray(p.rows) || p.rows.some(r => typeof r.order_offen !== "boolean"))) return null;
  if (!p?.ok) return { offen: [] as { creatorId: string; handle: string }[], klaeren: [] as Klaeren[], stand: {}, vollstaendig: false };
  const offen = (p.rows ?? [])
    // Codex P2: dieselben Regeln wie push_send_request (sonst kippt ein einzelner Eintrag die ganze Anfrage)
    .filter((r) => r.eligible && r.origin !== "test" && !r.submitted && !r.link_manual && !r.order_offen
      && (r.device_status === null || r.device_status === "fehlgeschlagen"))
    .map((r) => ({ creatorId: r.creator_id, handle: r.handle }))
    .sort((a, b) => a.creatorId.localeCompare(b.creatorId))
    .slice(0, FOLD_MAX);
  // 7.1.12: haengengebliebene oder unklare Geraeteversaende, die Nesip nach Sichtpruefung aufloest
  const klaeren = (p.rows ?? [])
    // Codex-P2: nur ohne offenen/laufenden Sendeauftrag (sonst koennte der Worker noch senden -> Doppelversand)
    .filter((r) => r.origin !== "test" && r.device_status !== null && KLAEREN.has(r.device_status) && r.order_offen === false)
    .map((r) => ({ creatorId: r.creator_id, handle: r.handle, status: r.device_status as string }))
    .sort((a, b) => a.creatorId.localeCompare(b.creatorId));
  return { offen, klaeren, stand: (stand.data ?? {}) as Record<string, number>, vollstaendig: rosterReady(p, p.rows) };
}

export async function foldVersandPlanAction(expectedWeek: unknown): Promise<Fail | { ok: true; week: string; offen: { creatorId: string; handle: string }[]; klaeren: Klaeren[]; stand: Record<string, number> }> {
  const sb = await guard();
  if (!sb) return { ok: false, message: "Kein Zugriff." };
  const week = testWeek(new Date());
  if (expectedWeek !== week) return WRONG_WEEK;
  const sr = foldClient();
  if (!sr) return { ok: false, message: "Sendeweg nicht verbunden (Server-Schlüssel fehlt)." };
  const p = await foldPlan(sr, week);
  if (!p) return { ok: false, message: "Sendeweg nicht verbunden (0077/0086 nicht eingespielt)." };
  if (!p.vollstaendig) return STALE_ROSTER;
  return { ok: true, week, offen: p.offen, klaeren: p.klaeren, stand: p.stand };
}

// Nur die laufende und die unmittelbar vorherige Planungsrunde in Berlin.
// Beim Speichern erneut aus derselben Auswahl berechnen, damit eine alte Vorschau nie die Runde wechselt.
function reviewWeek(previous: boolean) {
  const current = testWeek(new Date());
  return previous ? addDays(current, -7) : current;
}

// 7.1.13 (Befund Codex/05): Liste der unklaren Geraeteversaende UNABHAENGIG vom Fold-Plan. Sie braucht keine
// vollstaendige/aktuelle Wochenliste (z. B. Frist abgelaufen, Runde abgeschlossen), sendet nichts.
export async function deviceKlaerenAction(previous = false): Promise<Fail | { ok: true; week: string; range: string; previous: boolean; klaeren: Klaeren[] }> {
  const sb = await guard();
  if (!sb) return { ok: false, message: "Kein Zugriff." };
  const sr = foldClient();
  if (!sr) return { ok: false, message: "Sendeweg nicht verbunden (Server-Schlüssel fehlt)." };
  if (typeof previous !== "boolean") return { ok: false, message: "Auswahl ungültig." };
  const week = reviewWeek(previous);
  const p = await foldPlan(sr, week, true);
  if (!p) return { ok: false, message: "Für diese Woche ist keine Runde vorhanden oder der Auftragsstand ist nicht abrufbar." };
  return { ok: true, week, previous, range: pushDates(week, "DE").range, klaeren: p.klaeren };
}

// Archiv ausschließlich zum Nachlesen. Ältere Runden erhalten keine Auflösungsaktion.
export async function deviceArchiveAction(requested: unknown): Promise<Fail | {
  ok: true; week: string; range: string; entries: { handle: string; status: string }[];
}> {
  const sb = await guard();
  if (!sb) return { ok: false, message: "Kein Zugriff." };
  const latest = addDays(testWeek(new Date()), -14);
  if (!isIsoDate(requested) || requested > latest || new Date(requested + "T12:00Z").getUTCDay() !== 3) {
    return { ok: false, message: "Bitte einen Mittwoch vor der Vorwoche wählen." };
  }
  const sr = foldClient();
  if (!sr) return { ok: false, message: "Der Auftragsstand ist nicht erreichbar." };
  const plan = await foldPlan(sr, requested, true);
  if (!plan) return { ok: false, message: "Keine Runde gefunden oder Auftragsstand nicht abrufbar." };
  return {
    ok: true, week: requested, range: pushDates(requested, "DE").range,
    entries: plan.klaeren.map(({ handle, status }) => ({ handle, status })),
  };
}

// 7.1.12 (05, 23.12.2026): unklaren Geraeteversand nach Sichtpruefung von Hand aufloesen. Nur Admin-Sitzung
// (push_admin_device_resolve prueft portal_is_allowed_admin), kein Versand. "fehlgeschlagen" gibt die Person
// fuer einen spaeteren Sendeauftrag (wieder nur auf Knopfdruck) frei, "zugestellt" schliesst sie ab.
export async function deviceResolveAction(creatorId: unknown, status: unknown, vorschauWoche: unknown, previous = false): Promise<Fail | { ok: true; status: string }> {
  const sb = await guard();
  if (!sb) return { ok: false, message: "Kein Zugriff." };
  if (typeof creatorId !== "string" || !/^([0-9]{5,25}|@[a-z0-9._]{1,24})$/.test(creatorId)) return { ok: false, message: "ID ungültig." };
  if (status !== "zugestellt" && status !== "fehlgeschlagen") return { ok: false, message: "Status ungültig." };
  if (typeof previous !== "boolean") return { ok: false, message: "Auswahl ungültig." };
  const week = reviewWeek(previous);
  if (vorschauWoche !== week) return { ok: false, message: "Die Woche hat inzwischen gewechselt. Neu laden und noch einmal prüfen." };
  // Codex-P2: unmittelbar vorher auf dem Server neu pruefen, dass die Person weiter unklar ist und KEIN
  // offener oder laufender Sendeauftrag besteht (sonst nichts aendern)
  const sr = foldClient();
  if (!sr) return { ok: false, message: "Sendeweg nicht verbunden (Server-Schlüssel fehlt)." };
  const plan = await foldPlan(sr, week, true);
  if (!plan) return { ok: false, message: "Für diese Woche ist keine Runde vorhanden oder der Auftragsstand ist nicht abrufbar." };
  if (!plan.klaeren.some((k) => k.creatorId === creatorId)) {
    return { ok: false, message: "Nicht auflösbar: kein unklarer Versand mehr oder ein Sendeauftrag läuft noch. Neu laden." };
  }
  const ov = await sb.rpc("push_admin_week", { p_market: "DE", p_week_start: week });
  const id = (ov.data as { campaign_id?: string })?.campaign_id;
  if (ov.error || !id) return NOT_CONNECTED;
  const { data, error } = await sb.rpc("push_admin_device_resolve", { p_campaign_id: id, p_creator_id: creatorId, p_status: status });
  if (error) return isMissingRelation(error) ? NOT_CONNECTED : { ok: false, message: "Auflösen fehlgeschlagen." };
  const d = data as { ok?: boolean; status?: string; reason?: string };
  if (!d?.ok) return { ok: false, message: d?.reason === "forbidden" ? "Kein Zugriff." : d?.reason === "bad_transition" ? "Dieser Versand ist nicht mehr unklar. Neu laden." : "Abgelehnt." };
  return { ok: true, status: d.status ?? status };
}

export async function foldVersandAction(ids: unknown, bestaetigung: unknown, vorschauWoche: unknown): Promise<Fail | { ok: true; angelegt: number; doppelt: number }> {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) return { ok: false, message: "Kein Zugriff." };
  const sr = foldClient();                       // nur zum LESEN des Plans; angelegt wird mit der Admin-Sitzung
  if (!sr) return { ok: false, message: "Sendeweg nicht verbunden (Server-Schlüssel fehlt)." };
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 || !ids.every((x) => typeof x === "string" && /^([0-9]{5,25}|@[a-z0-9._]{1,24})$/.test(x))) {
    return { ok: false, message: "Auswahl ungültig." };
  }
  const week = testWeek(new Date());
  // Codex P2: nur für genau die Woche, die in der Vorschau stand (kein stiller Wochenwechsel)
  if (vorschauWoche !== week) return { ok: false, message: "Die Woche hat inzwischen gewechselt. Neu laden und noch einmal prüfen." };
  const p = await foldPlan(sr, week);
  if (!p || !p.vollstaendig) return { ok: false, message: "Sendeweg oder Wochenliste nicht bereit." };
  // 0102/Codex P2: beide Listen mit DERSELBEN Sortierung vergleichen (Ziffern-IDs und @handle gemischt)
  const soll = p.offen.map((o) => o.creatorId).sort();
  const ist = [...(ids as string[])].sort();
  // Codex-Muster Akademie: weicht der neu berechnete Plan ab oder passt die Bestätigung nicht, wird nichts angelegt
  if (JSON.stringify(soll) !== JSON.stringify(ist) || bestaetigung !== `SENDEN ${soll.length}`) {
    await supabase.rpc("push_send_request", { p_week_start: week, p_creator_ids: [], p_bestaetigung: "STAND GEAENDERT" });
    return { ok: false, message: "Der Stand hat sich geändert oder die Bestätigung passt nicht. Neu laden und noch einmal prüfen." };
  }
  // Codex-P1 7.2: Anlegen NUR mit dem Sitzungs-Client (auth.uid() = Admin), nie mit service_role
  const { data, error } = await supabase.rpc("push_send_request", { p_week_start: week, p_creator_ids: soll, p_bestaetigung: bestaetigung });
  if (error) return { ok: false, message: "Aufträge abgelehnt (Stand geändert). Es wurde nichts angelegt." };
  const d = data as { ok?: boolean; created?: number; duplicates?: number; reason?: string };
  if (!d?.ok) return { ok: false, message: d?.reason === "forbidden" ? "Kein Zugriff." : "Nicht bestätigt. Es wurde nichts angelegt." };
  return { ok: true, angelegt: d.created ?? 0, doppelt: d.duplicates ?? 0 };
}
