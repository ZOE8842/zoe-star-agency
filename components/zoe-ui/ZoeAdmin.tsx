"use client";

// ZOE-UI 1.0 · echter Adapter fuer die Admin-Ansichten unter /portal/admin/zoe.
//
// * query / decide rufen nur die eigenen Server Actions (app/portal/admin/zoe/actions.ts)
//   auf. Dort: requireAdmin + portal_is_allowed_admin. Keine Schluessel im Browser.
// * readSlots / saveSlots (Push-Entwurf): KEINE Datenbank. Nur Browser-Speicher
//   (localStorage) je Planwoche und ID, in der Oberflaeche als
//   "ENTWURF, nur dieses Gerät" gekennzeichnet. Kein Versand.
// * attachTile / attachPreview werden bewusst NICHT gesetzt: es gibt keinen
//   freigegebenen Videoweg. Die Oberflaeche zeigt Profilbild-Platzhalter und
//   im Profil "In TikTok öffnen".
// * subscribe: alle 60 s neu laden, nur solange der Tab sichtbar ist. Die
//   Oberflaeche laedt auch bei offenem Dialog / Suchfeld (ZOE-Patch P6) und
//   zeigt nach staleAfterMs ohne Erfolg "Stand veraltet · zuletzt hh:mm".
// * Bei Ausfall kein Rueckgriff auf Demo-Daten: Fehlertext + "Erneut versuchen".

import { useMemo } from "react";
import { zoeAdminGlobal, zoeDecide, zoeTakeCancel, zoeTakeStatus, zoeQuery } from "@/app/portal/admin/zoe/actions";
import { cleanSlots, planWeek, slotKey, type ZoeMarket, type ZoeRequest, type ZoeResponse, type ZoeView } from "@/lib/zoe-ui/model";
import { regionCookie, rememberRegion } from "@/lib/zoe-ui/brand";
import { ZOE_CLASSIC_ADMIN } from "@/lib/zoe-ui/entry";
import { ZoeOverlay, type ZoeAdapter, type ZoeLink } from "./ZoeOverlay";

// ZOE 1.1: Marke kommt aus dem Bundle (Originalbilder je Land, brand.js).
// Rueckwege stehen in der Seitenleiste und unter "Mehr" (keine zweite Leiste mehr).
const LINKS: ZoeLink[] = [
  { href: "/portal/admin/finanzen", label: "Finanzen", sub: "Agentur und Backstage DE / FR", icon: "ChartNoAxesCombined" },
  { href: "/portal/admin/events", label: "Events", sub: "Veranstaltungen verwalten", icon: "CalendarDays" },
  { href: "/portal/admin/ranking", label: "LIVE-Analyse", sub: "Ranglisten", icon: "Trophy" },
  { href: "/portal/admin/umsatz", label: "Umsatz", sub: "Creator und Ziele", icon: "ChartNoAxesCombined" },
  { href: "/portal/admin/akademie", label: "Akademie", sub: "Schulungen und Vorschau", icon: "Bookmark" },
  { href: ZOE_CLASSIC_ADMIN, label: "Klassischer Admin", sub: "Bisherige Übersicht", icon: "ChevronLeft" },
];
// Land merken (gleiches Cookie wie RegionMemory); der Modus liegt getrennt in zoe.color.v1
function rememberMarket(m: ZoeMarket) {
  document.cookie = regionCookie(m, window.location.protocol === "https:");
  // ZOE 1.4: auch fuer die Login-Seite merken (Land vor der Anmeldung)
  rememberRegion(m, window.localStorage);
}
const REFRESH_MS = 60_000;
// Drei verpasste Aktualisierungen: Stand gilt als veraltet, LIVE-Kennzeichen "unklar"
// (gleiche Frist wie TAKE_ROOM_TTL_MS fuer Gruen, lib/live/selection.ts)
const STALE_AFTER_MS = 3 * 60_000;

// Fehler mit Text fuer die Oberflaeche (ZOE-Patch P4 liest error.zoe)
function fail(message: string): Error {
  return Object.assign(new Error(message), { zoe: message });
}

// ZOE 1.5 (Tempo): erste Antwort kommt schon mit der Seite (Serverausgabe),
// damit die erste Kennzahl ohne weitere Server-Aktion erscheint.
export type ZoeInitial = { req: ZoeRequest; data: ZoeResponse; at: number } | null;
const INITIAL_MAX_AGE_MS = 15_000;
const sameRequest = (a: ZoeRequest, b: Partial<ZoeRequest>) =>
  a.view === b.view && a.market === b.market && a.search === (b.search ?? "") && a.order === b.order &&
  a.only === (b.only ?? false) && (a.support ?? "all") === (b.support ?? "all") && a.offset === b.offset && a.limit === b.limit &&
  (a.dash ?? false) === (b.dash ?? false);

export function ZoeAdmin({ start, market, initial = null }: { start: ZoeView; market: ZoeMarket; initial?: ZoeInitial }) {
  const adapter = useMemo<ZoeAdapter>(() => {
    let currentMarket: ZoeMarket = market;
    // nur einmal, nur fuer genau dieselbe Startabfrage, nur kurz nach dem Laden
    let pending = initial;
    const born = Date.now();
    return {
      staleAfterMs: STALE_AFTER_MS,
      async query(input) {
        currentMarket = input.market;
        const pre = pending;
        pending = null;
        // Codex P3: Alter ab dem Serverabruf (at) UND ab dem Laden pruefen
        if (pre && Date.now() - pre.at < INITIAL_MAX_AGE_MS && Date.now() - born < INITIAL_MAX_AGE_MS && sameRequest(pre.req, input)) return { ...pre.data, vorab: true }; // Klickfenster: Vorab-Daten setzen keinen Zeitanker (ui.js, Startabruf)
        const res = await zoeQuery(input);
        if (!res.ok) throw fail(res.message);
        return res.data;
      },
      async decide({ id, state, version, confirm, expectRoom, expectSession }) {
        // ZOE 1.4: confirm nur nach dem Dialog "Ja, global aktivieren"
        // B1: automatische Bestaetigung bindet sich an gedrueckten Raum und Sitzung
        const res = await zoeDecide({ id, state, version, market: currentMarket, ...(confirm ? { confirm } : {}),
          ...(typeof expectRoom === "string" ? { expectRoom } : {}), ...(typeof expectSession === "number" ? { expectSession } : {}) });
        // Hotfix 7.1.5: Kennzeichen "Pruefung laeuft" an die Oberflaeche durchreichen
        if (!res.ok) throw Object.assign(fail(res.message), "retry" in res && res.retry ? { retry: res.retry } : {},
          "order" in res ? { order: res.order, expiresAt: res.expiresAt } : {},
          // 30-min-Hinweis: voraussichtliche neue Pruefung fuer den Wartetext
          "recheckFrom" in res && typeof res.recheckFrom === "number" ? { recheckFrom: res.recheckFrom } : {},
          "recheckIn" in res && typeof res.recheckIn === "number" ? { recheckIn: res.recheckIn } : {});
        return { revision: res.revision, previous: res.previous };
      },
      // ENTWURF 0088: Auftrag abfragen (verlaengert nichts) und abbrechen
      async takeStatus({ order }) {
        const res = await zoeTakeStatus({ order });
        // 30-min-Hinweis: Grund des geschlossenen Auftrags mitgeben (Oberflaeche ergaenzt bei "frist")
        if (!res.ok) throw Object.assign(fail(res.message), res.closed ? { closed: true, ...(res.reason ? { reason: res.reason } : {}) } : {});
        return res.done ? { done: true as const, revision: res.revision } : { done: false as const, reason: res.reason };
      },
      async takeCancel({ order }) {
        // Codex B1-0845: ein nicht bestaetigter Abbruch ist KEIN Erfolg
        const res = await zoeTakeCancel({ order });
        if (!res.ok) throw fail("Abbruch nicht bestätigt.");
      },
      // ZOE 1.4: globales Deaktivieren (Masterliste, Dialog mit Begruendung)
      async global({ id, action, version, confirm, reason }) {
        const res = await zoeAdminGlobal({ id, action, version, confirm, reason, market: currentMarket });
        if (!res.ok) throw fail(res.message);
        return { revision: res.revision, previous: res.previous };
      },
      // Update 7: vollstaendige Lead-Liste (nur lesen, Admin-Route mit Sitzung + Freigabe)
      async leads({ market: m, search, page }) {
        const q = new URLSearchParams({ market: m, q: search ?? "", page: String(page ?? 0) });
        const r = await fetch("/api/zoe/leads?" + q.toString(), { cache: "no-store", credentials: "same-origin" });
        const body = await r.json().catch(() => null);
        if (!r.ok || !body || body.ok !== true) throw fail(body && typeof body.message === "string" ? body.message : "Lead-Liste nicht lesbar.");
        return body;
      },
      subscribe(invalidate) {
        const tick = () => {
          if (document.visibilityState === "visible") invalidate();
        };
        const timer = window.setInterval(tick, REFRESH_MS);
        document.addEventListener("visibilitychange", tick);
        // Update 2: Knopf "Aktualisieren" (RefreshButton) laedt sofort neu
        const now = () => invalidate();
        window.addEventListener("zoe:refresh", now);
        return () => {
          window.clearInterval(timer);
          document.removeEventListener("visibilitychange", tick);
          window.removeEventListener("zoe:refresh", now);
        };
      },
      async readSlots(id) {
        try {
          return cleanSlots(JSON.parse(window.localStorage.getItem(slotKey(planWeek(Date.now()), id)) ?? "[]"));
        } catch {
          return [];
        }
      },
      async saveSlots(id, slots) {
        // wirft bei vollem/gesperrtem Speicher; die Oberflaeche meldet dann "Nicht gespeichert"
        window.localStorage.setItem(slotKey(planWeek(Date.now()), id), JSON.stringify(cleanSlots(slots)));
      },
    };
  }, [market, initial]);

  return <ZoeOverlay adapter={adapter} start={start} market={market} links={LINKS} onMarket={rememberMarket} />;
}
