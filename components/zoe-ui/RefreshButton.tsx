"use client";

// Update 2 · Knopf "Aktualisieren" auf jeder Adminseite (Vorgabe Nesip 20.12.2026:
// "Wenn ich aktualisiere, dann direkt!").
//
// Ein Druck macht zweierlei:
//   1. laedt sofort die Datenbankdaten neu (router.refresh fuer Serverseiten und das
//      Ereignis "zoe:refresh" fuer die ZOE-Oberflaeche, siehe ZoeAdmin.subscribe),
//   2. stellt einen Aktualisierungsauftrag an den Haupt-PC (POST /api/live/refresh,
//      Migration 0076). Der Haupt-PC holt ihn ab, misst neu und quittiert.
// Danach zeigt der Knopf "wird aktualisiert ..." bis zur Quittung, dann die neue Messzeit.
// Kommt nach 2 Minuten nichts: "Aktualisierung fehlgeschlagen". Keine Null, keine erfundene Zeit.
// Beim Oeffnen der App und bei Rueckkehr in den Tab passiert dasselbe, hoechstens alle 2 Minuten.
// Gerendert nur fuer den freigegebenen Admin (app/portal/admin/layout.tsx).

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

const AUTO_GAP_MS = 2 * 60_000; // Oeffnen/Rueckkehr: hoechstens einmal je 2 Min.
const WAIT_MS = 2 * 60_000; // ohne Quittung nach 2 Min. "fehlgeschlagen"
const POLL_MS = 5_000;
const LAST_KEY = "zoe.refresh.auto.v1";

// Gruende des Haupt-PCs (Quittung "abgelehnt") in Klartext
const REASONS: Record<string, string> = {
  drossel_2min: "Haupt-PC misst höchstens alle 2 Min.",
  sperre_aktiv: "Haupt-PC ist gesperrt",
  anderer_backstage_lauf: "anderer Backstage-Lauf aktiv",
  charlie: "Haupt-PC ist belegt",
  risiko_stopp: "Risiko-Stopp aktiv",
  unvollstaendig: "Messung unvollständig",
};

// Jede Anzeige (ausser idle) gilt fuer genau einen Markt (Codex-P2 Runde 2)
type View =
  | { kind: "idle" }
  | { kind: "busy"; market: string }
  | { kind: "done"; at: string | null; market: string }
  | { kind: "local"; market: string } // nur Datenbank neu geladen, Auftrag nicht moeglich
  | { kind: "fail"; why: string; market: string };

function hhmm(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(t);
}

function currentMarket(): "DE" | "FR" {
  const m = /(?:^|; )zoe_admin_region=(DE|FR)/.exec(document.cookie)?.[1];
  return m === "FR" ? "FR" : "DE";
}

export function RefreshButton() {
  const router = useRouter();
  const path = usePathname() ?? "";
  const [view, setView] = useState<View>({ kind: "idle" });
  const run = useRef(0); // laufende Runde; eine neue Runde beendet die alte
  const bereich = path.startsWith("/portal/admin/events") ? "events" : "jetzt_live";

  const reload = useCallback(() => {
    router.refresh();
    window.dispatchEvent(new Event("zoe:refresh"));
  }, [router]);

  const start = useCallback(async () => {
    const my = ++run.current;
    const market = currentMarket();
    setView({ kind: "busy", market });
    reload();
    try {
      window.localStorage.setItem(LAST_KEY, String(Date.now()));
    } catch {}
    let id: string | null = null;
    try {
      const r = await fetch("/api/live/refresh", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ market, bereich }),
        cache: "no-store",
      });
      const j = await r.json().catch(() => null);
      if (my !== run.current || currentMarket() !== market) return;
      if (!r.ok || !j?.ok || !j.id) {
        // z. B. 0076 noch nicht eingespielt: Datenbank ist trotzdem neu geladen
        setView(j?.reason === "nicht_verfuegbar" ? { kind: "local", market } : { kind: "fail", why: "Auftrag nicht angenommen", market });
        return;
      }
      id = j.id as string;
    } catch {
      if (my === run.current) setView({ kind: "fail", why: "keine Verbindung", market });
      return;
    }
    const rid: string = id;
    const until = Date.now() + WAIT_MS;
    while (Date.now() < until) {
      await new Promise((ok) => window.setTimeout(ok, POLL_MS));
      if (my !== run.current) return;
      try {
        // Codex-P2: Kontextwechsel (anderer Markt) beendet die Runde, keine fremde "Stand"-Zeit
        if (currentMarket() !== market) {
          run.current++;
          setView({ kind: "idle" });
          return;
        }
        const r: Response = await fetch(`/api/live/refresh?market=${market}&bereich=${bereich}&id=${encodeURIComponent(rid)}`, { cache: "no-store" });
        const s: { ok?: boolean; id?: string; status?: string; reason?: string; finished_at?: string | null } | null =
          await r.json().catch(() => null);
        // nach jeder asynchronen Antwort erneut: gleiche Runde, gleicher Markt
        if (my !== run.current) return;
        if (currentMarket() !== market) {
          run.current++;
          setView({ kind: "idle" });
          return;
        }
        if (!s?.ok || s.id !== rid) continue;
        if (s.status === "erledigt") {
          reload();
          setView({ kind: "done", at: s.finished_at ?? null, market });
          return;
        }
        if (s.status === "abgelehnt") {
          setView({ kind: "fail", why: REASONS[s.reason ?? ""] ?? "vom Haupt-PC abgelehnt", market });
          return;
        }
        if (s.status === "verfallen") break;
      } catch {
        // einzelner Abruf fehlgeschlagen: weiter warten bis zur 2-Min.-Grenze
      }
    }
    if (my === run.current) setView({ kind: "fail", why: "keine Antwort vom Haupt-PC", market });
  }, [bereich, reload]);

  // Bereichswechsel (Events <-> LIVE) beendet die alte Runde. Steht VOR dem Auto-Effekt,
  // damit eine dort neu gestartete Runde nicht gleich wieder verworfen wird (Codex-P2 Runde 2).
  // Nur bei echtem Wechsel, nicht beim ersten Rendern.
  const lastBereich = useRef(bereich);
  useEffect(() => {
    if (lastBereich.current === bereich) return;
    lastBereich.current = bereich;
    run.current++;
    setView({ kind: "idle" });
  }, [bereich]);

  // Oeffnen der App und Rueckkehr in den Tab: hoechstens einmal je 2 Minuten
  useEffect(() => {
    const auto = () => {
      if (document.visibilityState !== "visible") return;
      let last = 0;
      try {
        last = Number(window.localStorage.getItem(LAST_KEY) ?? 0) || 0;
      } catch {}
      if (Date.now() - last >= AUTO_GAP_MS) void start();
    };
    auto();
    document.addEventListener("visibilitychange", auto);
    return () => document.removeEventListener("visibilitychange", auto);
  }, [start]);

  useEffect(() => () => void ++run.current, []);

  // Codex-P2 Runde 2: Marktwechsel (Cookie) macht auch eine schon angezeigte Zeit ungueltig
  useEffect(() => {
    if (view.kind === "idle") return;
    const t = window.setInterval(() => {
      if (currentMarket() !== view.market) {
        run.current++;
        setView({ kind: "idle" });
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [view]);

  const label =
    view.kind === "busy"
      ? "wird aktualisiert …"
      : view.kind === "done"
        ? hhmm(view.at)
          ? `Stand ${hhmm(view.at)}`
          : "aktualisiert"
        : view.kind === "local"
          ? "Daten neu geladen"
          : view.kind === "fail"
            ? `Aktualisierung fehlgeschlagen (${view.why})`
            : "Aktualisieren";

  return (
    <button
      type="button"
      onClick={() => void start()}
      disabled={view.kind === "busy"}
      aria-live="polite"
      data-zoe-refresh=""
      style={{
        position: "fixed",
        right: 12,
        bottom: "calc(env(safe-area-inset-bottom, 0px) + 84px)",
        zIndex: 2147483000,
        minHeight: 44,
        maxWidth: "min(92vw, 360px)",
        padding: "0 16px",
        borderRadius: 22,
        border: "1px solid rgba(0,0,0,.15)",
        background: view.kind === "fail" ? "#fff4f2" : "#ffffff",
        color: view.kind === "fail" ? "#a1260d" : "#111",
        font: "600 14px/1.2 system-ui, -apple-system, sans-serif",
        boxShadow: "0 4px 16px rgba(0,0,0,.18)",
        cursor: view.kind === "busy" ? "progress" : "pointer",
      }}
    >
      {label}
    </button>
  );
}
