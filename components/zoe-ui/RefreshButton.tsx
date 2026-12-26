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

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";

const AUTO_GAP_MS = 2 * 60_000; // sichtbar: alle 2 Min. ein Auftrag
const SHOW_GAP_MS = 30_000; // Oeffnen/Rueckkehr: sofort, aber nicht oefter als alle 30 s
const WAIT_MS = 2 * 60_000; // ohne Quittung nach 2 Min. "fehlgeschlagen"
const POLL_MS = 5_000;
const LAST_KEY = "zoe.refresh.auto.v1";

// Gruende des Haupt-PCs (Quittung "abgelehnt") in Klartext
const REASONS: Record<string, string> = {
  sperre_aktiv: "Haupt-PC ist gesperrt",
  anderer_backstage_lauf: "anderer Backstage-Lauf aktiv",
  charlie: "Haupt-PC ist belegt",
  risiko_stopp: "Risiko-Stopp aktiv",
  unvollstaendig: "Messung unvollständig",
};

// Jede Anzeige (ausser idle) gilt fuer genau einen Markt (Codex-P2 Runde 2)
type View =
  | { kind: "idle" }
  | { kind: "choose"; market: null }
  | { kind: "busy"; market: string }
  | { kind: "cooldown"; market: string }
  | { kind: "done"; at: string | null; market: string }
  | { kind: "local"; market: string } // nur Datenbank neu geladen, Auftrag nicht moeglich
  | { kind: "fail"; why: string; market: string | null };

function hhmm(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(t);
}

function currentMarket(): "DE" | "FR" | null {
  // Kein Cookie-Rueckfall, solange das Overlay dieses Tabs noch laedt.
  const host = document.querySelector("[data-zoe-overlay], [data-zoe-scout-overlay]");
  if (host) {
    const pressed = host.shadowRoot?.querySelectorAll<HTMLElement>('header [data-a^="market-"][aria-pressed="true"]');
    if (pressed?.length !== 1) return null;
    const a = pressed[0].dataset.a;
    return a === "market-DE" ? "DE" : a === "market-FR" ? "FR" : null;
  }
  // Ohne Overlay muss die bestaetigte Wahl der Leiste zum Regionscookie passen.
  // Mobil- und Desktop-Leiste zeigen dieselbe Auswahl. Das Login-Logo ist kein Nachweis.
  const choices = document.querySelectorAll<HTMLElement>('[data-zoe-refresh-market][aria-pressed="true"]');
  const market = choices[0]?.dataset.zoeRefreshMarket;
  if (market !== "DE" && market !== "FR") return null;
  if (Array.from(choices).some(el => el.dataset.zoeRefreshMarket !== market)) return null;
  try {
    const values = document.cookie.split(";").map(v => v.trim()).filter(v => v.startsWith("zoe_admin_region="));
    return values.length === 1 && values[0] === "zoe_admin_region=" + market ? market : null;
  } catch {
    return null;
  }
}

export function RefreshButton() {
  const router = useRouter();
  const path = usePathname() ?? "";
  const [view, setView] = useState<View>({ kind: "idle" });
  // laeuft gerade eine Runde? (fuer die Drossel beim Tab-Wechsel)
  const busyRef = useRef(false);
  // Die Startabstaende gelten auch bei gesperrtem oder vollem Browserspeicher.
  const starts = useRef(new Map<string, number>());
  // Keine Ableitung aus der Anzeige mehr: Ein verspaeteter Effekt der alten Anzeige
  // ("done") konnte die Sperre direkt nach einem Neustart kurz loesen. Gesetzt wird sie
  // synchron in start(), geloest im finally sowie bei Abbruch, Markt- und Bereichswechsel.
  // One controller for the Shadow DOM and the ordinary admin pages.
  const [dock, setDock] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const sync = () => {
      const overlay = document.querySelector("[data-zoe-overlay]")?.shadowRoot;
      const slot = overlay?.querySelector<HTMLElement>("[data-refresh-slot]") ??
        Array.from(document.querySelectorAll<HTMLElement>("[data-refresh-slot]")).find(el => el.getClientRects().length);
      setDock(slot ?? null);
    };
    sync();
    window.addEventListener("zoe:refresh-slot", sync);
    window.addEventListener("resize", sync);
    return () => {
      window.removeEventListener("zoe:refresh-slot", sync);
      window.removeEventListener("resize", sync);
    };
  }, [path]);
  // Pruefauftrag Handy-Fotos 26.12. (Vorschlag, Besitzer Bauleitung): Die Meldung schwebte als position:fixed
  // ueber dem Inhalt unter dem Kopf und verdeckte dort Text. Jetzt steht sie im Fluss: in der ZOE-Oberflaeche
  // in einem eigenen Platzhalter direkt nach dem header, auf React-Seiten an der Stelle des Knopfs unter der Leiste.
  const [statusHost, setStatusHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const header = dock?.closest("header");
    if (!header) { setStatusHost(null); return; }
    let host = header.nextElementSibling as HTMLElement | null;
    if (!host || !host.hasAttribute("data-refresh-status")) {
      host = header.ownerDocument.createElement("div");
      host.setAttribute("data-refresh-status", "");
      header.after(host);
    }
    setStatusHost(host);
  }, [dock, path]);

  const run = useRef(0); // laufende Runde; eine neue Runde beendet die alte
  const bereich = path.startsWith("/portal/admin/events") ? "events" : "jetzt_live";

  const reload = useCallback(() => {
    // Keep filters, selection and scroll in a mounted overlay. Its own query reads the database.
    if (!document.querySelector("[data-zoe-overlay]")?.shadowRoot?.querySelector("header")) router.refresh();
    window.dispatchEvent(new Event("zoe:refresh"));
  }, [router]);

  const start = useCallback(async () => {
    if (busyRef.current) return;
    const market = currentMarket();
    if (market === null) {
      setView({ kind: "choose", market });
      return;
    }
    busyRef.current = true;
    const my = ++run.current;
    // Am Ende der eigenen Runde sofort freigeben, nicht erst im nachgelagerten Effekt.
    // Sonst fiele ein Takt direkt nach dem Ende aus. Waehrend der Runde bleibt die Sperre.
    try {
    // Ein Wechsel kann schon waehrend des POST eintreten. In diesem Fall
    // sofort freigeben, ohne auf den naechsten Anzeige-Timer zu warten.
    const stillCurrent = () => {
      if (my !== run.current) return false;
      if (currentMarket() !== market) {
        run.current++;
        busyRef.current = false;
        setView({ kind: "idle" });
        return false;
      }
      return true;
    };
    const started = Date.now();
    const until = started + WAIT_MS;
    const key = LAST_KEY + "." + market + "." + bereich;
    starts.current.set(key, started);
    setView({ kind: "busy", market });
    reload();
    try {
      window.localStorage.setItem(key, String(started));
    } catch {}
    let id: string | null = null;
    try {
      const r = await fetch("/api/live/refresh", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ market, bereich }),
        cache: "no-store", signal: AbortSignal.timeout(15_000),
      });
      const j = await r.json().catch(() => null);
      if (!stillCurrent()) return;
      if (!r.ok || !j?.ok || !j.id) {
        // z. B. 0076 noch nicht eingespielt: Datenbank ist trotzdem neu geladen
        setView(j?.reason === "nicht_verfuegbar" ? { kind: "local", market } : { kind: "fail", why: "Auftrag nicht angenommen", market });
        return;
      }
      id = j.id as string;
    } catch {
      if (stillCurrent()) setView({ kind: "fail", why: "keine Verbindung", market });
      return;
    }
    const rid: string = id;
    while (Date.now() < until) {
      await new Promise((ok) => window.setTimeout(ok, Math.min(POLL_MS, Math.max(0, until - Date.now()))));
      if (!stillCurrent()) return;
      const remaining = until - Date.now();
      if (remaining <= 0) break;
      try {
        const r: Response = await fetch(`/api/live/refresh?market=${market}&bereich=${bereich}&id=${encodeURIComponent(rid)}`, { cache: "no-store", signal: AbortSignal.timeout(Math.min(10_000, remaining)) });
        const s: { ok?: boolean; id?: string; status?: string; reason?: string; finished_at?: string | null } | null =
          await r.json().catch(() => null);
        if (!stillCurrent()) return;
        if (Date.now() >= until) break;
        if (!r.ok || !s?.ok || s.id !== rid) continue;
        if (s.status === "erledigt") {
          reload();
          setView({ kind: "done", at: s.finished_at ?? null, market });
          return;
        }
        if (s.status === "abgelehnt") {
          setView(s.reason === "drossel_2min"
            ? { kind: "cooldown", market }
            : { kind: "fail", why: REASONS[s.reason ?? ""] ?? "vom Haupt-PC abgelehnt", market });
          return;
        }
        if (s.status === "verfallen") break;
      } catch {
        // einzelner Abruf fehlgeschlagen: weiter warten bis zur 2-Min.-Grenze
      }
    }
    if (stillCurrent()) setView({ kind: "fail", why: "keine Antwort vom Haupt-PC", market });
    } finally {
      if (my === run.current) busyRef.current = false;
    }
  }, [bereich, reload]);

  // Bereichswechsel (Events <-> LIVE) beendet die alte Runde. Steht VOR dem Auto-Effekt,
  // damit eine dort neu gestartete Runde nicht gleich wieder verworfen wird (Codex-P2 Runde 2).
  // Nur bei echtem Wechsel, nicht beim ersten Rendern.
  const lastBereich = useRef(bereich);
  useEffect(() => {
    if (lastBereich.current === bereich) return;
    lastBereich.current = bereich;
    run.current++;
    busyRef.current = false; // Codex-P3: sofort, damit der Auto-Start im neuen Bereich nicht ausfaellt
    setView({ kind: "idle" });
  }, [bereich]);

  // Update 6 (Vorgabe Nesip 22.12.): "Wenn ich die App aufmache, soll er in Echtzeit ziehen."
  // Oeffnen und Rueckkehr in den Tab: sofort ein Auftrag. Solange die App sichtbar ist:
  // alle 2 Minuten ein neuer. Unsichtbar: keine Anfrage an Backstage. Doppelte Auftraege
  // verhindert der Server (ein offener je Markt), die Drossel am Haupt-PC bleibt (2 Min.).
  useEffect(() => {
    const visible = () => document.visibilityState === "visible";
    // Codex-P2: haeufige Tab-Wechsel nicht als Anfrageflut - laeuft schon eine Runde oder liegt
    // der letzte Start unter 30 s zurueck, nichts neu anstossen
    const lastStartOrHint = () => {
      const market = currentMarket();
      if (market === null) {
        // Beim Laden fehlt die Leiste noch. Sobald sie bereit ist, meldet
        // sie sich per zoe:refresh-market, auch ohne bestaetigte Auswahl.
        const host = document.querySelector("[data-zoe-overlay], [data-zoe-scout-overlay]");
        if (host ? !host.shadowRoot?.querySelector("header") : document.querySelector("[data-zoe-market-pending]")) return null;
        // Dieselbe Ansicht behalten, damit der Hinweis nach 5 s ausgeblendet bleibt.
        setView(prev => prev.kind === "choose" ? prev : { kind: "choose", market: null });
        return null;
      }
      const key = LAST_KEY + "." + market + "." + bereich;
      const now = Date.now();
      const local = starts.current.get(key) ?? 0;
      let shared = 0;
      try { shared = Number(window.localStorage.getItem(key)); } catch {}
      return Math.max(local <= now ? local : 0, Number.isFinite(shared) && shared <= now ? shared : 0);
    };
    const onShow = () => {
      if (!visible() || busyRef.current) return;
      const last = lastStartOrHint();
      if (last === null) return;
      if (Date.now() - last >= SHOW_GAP_MS) void start();
    };
    const tick = () => {
      if (!visible()) return;
      if (busyRef.current) return;
      const last = lastStartOrHint();
      if (last === null) return;
      if (Date.now() - last >= AUTO_GAP_MS) void start();
    };
    // Bei sofortigem Abbau (u.a. Strict Mode) keine verwaiste Runde starten.
    let active = true;
    queueMicrotask(() => { if (active) onShow(); });
    const timer = window.setInterval(tick, 15_000);
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("zoe:refresh-market", onShow);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("zoe:refresh-market", onShow);
    };
  }, [start, bereich]);

  useEffect(() => () => void ++run.current, []);

  // Codex-P2 Runde 2: Marktwechsel (Cookie) macht auch eine schon angezeigte Zeit ungueltig
  useEffect(() => {
    if (view.kind === "idle") return;
    const t = window.setInterval(() => {
      if (currentMarket() !== view.market) {
        run.current++;
        busyRef.current = false;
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
          ? `Haupt-PC quittiert · ${hhmm(view.at)} Uhr`
          : "Haupt-PC quittiert · Messzeit fehlt"
        : view.kind === "local"
          ? "Nur gespeicherte Daten · Haupt-PC nicht verbunden"
          : view.kind === "fail"
            ? `Aktualisierung fehlgeschlagen (${view.why})`
            : view.kind === "cooldown"
              ? "Der Haupt-PC misst höchstens alle zwei Minuten. Bitte kurz warten."
              : view.kind === "choose" ? "Markt wählen" : "Aktualisieren";

  const busy = view.kind === "busy";
  const [showInfo, setShowInfo] = useState(false);
  useEffect(() => {
    if (view.kind === "idle") { setShowInfo(false); return; }
    setShowInfo(true);
    const id = window.setTimeout(() => setShowInfo(false), 5000);
    return () => window.clearTimeout(id);
  }, [view]);
  const failed = view.kind === "fail" || view.kind === "local";
  const button = (
    <button type="button" onClick={() => void start()} disabled={busy}
      aria-label="Aktualisieren" aria-busy={busy} title={label} data-zoe-refresh=""
      style={{
        flex: "none", display: "grid", placeItems: "center", height: 44, width: 44, padding: 0,
        borderRadius: 12, border: "1px solid color-mix(in srgb, currentColor 25%, transparent)",
        color: failed ? "#d97706" : "inherit", background: "transparent", cursor: busy ? "progress" : "pointer",
      }}>
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-14-4M4 13a8 8 0 0 0 14 4"/>
        {busy && <circle cx="12" cy="12" r="1.6" fill="currentColor"/>}
      </svg>
    </button>
  );
  // Sichtbar: Zeile im Fluss (verdeckt nichts). Verborgen: nur visuell versteckt, die Vorlesung bleibt erhalten.
  const statusEl = (
    <span role="status" aria-live="polite" data-refresh-status-text="" style={showInfo ? {
      display:"block", margin:"6px 12px", padding:"8px 12px", borderRadius:12,
      font:"500 14px/1.35 system-ui", background: failed ? "#852d17" : "#28282e", color:"#fff", opacity:1,
    } : {
      position:"absolute", width:1, height:1, overflow:"hidden", clip:"rect(0 0 0 0)", whiteSpace:"nowrap", opacity:0,
    }}>{label}</span>
  );
  return (
    <>
      {dock ? createPortal(button, dock) : <div style={{display:"flex",justifyContent:"flex-end",paddingInline:8}}>{button}</div>}
      {statusHost ? createPortal(statusEl, statusHost) : statusEl}
    </>
  );
}
