"use client";

// LIVE-Raster · Oberflaeche (iPhone zuerst, zweispaltig).
// Alle Texte laufen ueber React (automatisch escaped), keine HTML-Strings.
// Neu laden alle 30 s, aber nur bei sichtbarem Tab.

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Clock, ExternalLink, Eye, Gem, Gift, Star, Undo2, UserPlus, Users, VideoOff, X } from "lucide-react";
import type { BoardView, CardView, DecisionView, MarketStatus, RoomCard } from "@/lib/live/data";
import { emptyText, formatCount, formatDuration, sourceLabel, type SourceState } from "@/lib/live/view";
import { decideLive } from "./actions";

type MarketFilter = "ALL" | "DE" | "FR";
type Tab = "scout" | "team" | "mine" | "out";
const MARKET_KEY = "zoe_live_market";
const REFRESH_MS = 30_000;

const hhmm = (t: number | null) =>
  t === null
    ? "–"
    : new Date(t).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });

const ago = (t: number | null, now: number) => {
  if (t === null) return "–";
  if (t > now + 2 * 60_000) return "Zeit liegt in der Zukunft";
  const min = Math.max(0, Math.round((now - t) / 60_000));
  return min < 1 ? "gerade eben" : `vor ${min} Min.`;
};

// Schlechtester Zustand gewinnt, wenn "Alle" beide Maerkte zeigt.
// "Außerhalb Scout-Fenster" ist planmaessig, kein Ausfall: zwischen veraltet und ok
const RANK: SourceState[] = ["blocked", "unreachable", "not_connected", "stale", "outside_window", "ok"];
function worst(states: SourceState[]): SourceState {
  return RANK.find((s) => states.includes(s)) ?? "not_connected";
}

function cardsForMarket(cards: RoomCard[], market: MarketFilter): CardView[] {
  if (market === "ALL") return cards;
  const filtered: CardView[] = [];
  for (const card of cards) {
    // Nicht bloss die Laenderkennzeichnung pruefen: Beide Aktionen nutzen
    // den Schluessel und Markt der jeweils angezeigten Karte.
    if (card.market === market) {
      filtered.push(card.alternate ? { ...card, markets: [market] } : card);
    } else if (card.alternate?.market === market) {
      filtered.push(card.alternate);
    }
  }
  return filtered.sort((a, b) => (b.diamonds ?? -1) - (a.diamonds ?? -1));
}

export default function LiveBoard({ board }: { board: BoardView }) {
  const router = useRouter();
  const [market, setMarket] = useState<MarketFilter>("ALL");
  const [tab, setTab] = useState<Tab>("scout");
  const [open, setOpen] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [busy, startTransition] = useTransition();

  // letzte Region merken
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(MARKET_KEY);
      if (saved === "DE" || saved === "FR" || saved === "ALL") setMarket(saved);
    } catch {
      // Bei gesperrtem Speicher bleibt der Filter auf "Alle".
    }
  }, []);
  const chooseMarket = (m: MarketFilter) => {
    setMarket(m);
    try {
      window.localStorage.setItem(MARKET_KEY, m);
    } catch {
      // Die Auswahl gilt weiterhin in der geoeffneten Ansicht.
    }
  };

  // Neu laden nur bei sichtbarem Tab
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(tick, REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);

  const inMarket = useCallback(
    (markets: string[]) => market === "ALL" || markets.includes(market),
    [market],
  );
  const scout = useMemo(() => cardsForMarket(board.scout, market), [board.scout, market]);
  const team = useMemo(() => cardsForMarket(board.team, market), [board.team, market]);
  const mine = useMemo(() => board.mine.filter((d) => inMarket([d.market])), [board.mine, inMarket]);
  const out = useMemo(() => board.out.filter((d) => inMarket([d.market])), [board.out, inMarket]);

  // Ein Lesefehler kann auch bei bestehender Verbindung auftreten. Die
  // leeren Ersatzlisten sind dann keine belastbaren Zahlen oder Alarmdaten.
  if (!board.connected || board.problem) {
    return (
      <div role="alert" className="rounded-2xl border border-champagne/25 bg-white/[0.03] p-5 text-cream/80 text-sm">
        {board.problem === "read_failed" ? (
          <p>Die Daten konnten nicht gelesen werden.</p>
        ) : (
          <p><strong>Noch nicht verbunden.</strong> Die Tabellen für das LIVE-Raster fehlen.</p>
        )}
        <button type="button" className="mt-2 min-h-11 underline" onClick={() => router.refresh()}>
          Erneut laden
        </button>
      </div>
    );
  }

  const statuses: MarketStatus[] = market === "ALL" ? [board.markets.DE, board.markets.FR] : [board.markets[market]];
  const feedState = worst(statuses.map((s) => s.feed));
  const teamState = worst(statuses.map((s) => s.team));

  const act = (key: string, input: { market: string; creatorKey: string; roomId: string; action: "green" | "red" | "undo"; expectedVersion: number }) => {
    startTransition(async () => {
      try {
        const res = await decideLive(input);
        setNotes((n) => ({ ...n, [key]: { ok: res.ok, text: res.message } }));
      } catch {
        setNotes((n) => ({ ...n, [key]: { ok: false, text: "Speichern fehlgeschlagen." } }));
      }
      router.refresh();
    });
  };

  return (
    <div className="text-cream">
      {/* Markt */}
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="inline-flex rounded-xl bg-white/[0.06] p-1" role="tablist" aria-label="Markt">
          {(["ALL", "DE", "FR"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => chooseMarket(m)}
              className={`px-3.5 py-1.5 rounded-lg text-sm ${market === m ? "bg-champagne text-ink font-semibold" : "text-cream/70"}`}
              aria-pressed={market === m}
            >
              {m === "ALL" ? "Alle" : m}
            </button>
          ))}
        </div>
        <span className="text-xs text-cream/50">Stand {hhmm(board.generatedAt)} Uhr</span>
      </div>

      {/* Datenstand und Abdeckung */}
      <StatusBar board={board} statuses={statuses} market={market} feedState={feedState} />

      {/* Tabs */}
      <div className="grid grid-cols-4 gap-1.5 my-4 text-xs md:text-sm" role="tablist">
        {(
          [
            ["scout", `Scouting ${scout.length}`],
            ["team", `Mein Team ${team.length}`],
            ["mine", `Meine ${mine.length}`],
            ["out", `Raus ${out.length}`],
          ] as const
        ).map(([t, label]) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              setOpen(null);
            }}
            className={`rounded-xl px-2 py-2 border ${tab === t ? "border-champagne bg-champagne/15 text-champagne" : "border-white/10 text-cream/70"}`}
            aria-pressed={tab === t}
          >
            {label}
          </button>
        ))}
      </div>

      {(tab === "scout" || tab === "team") && (
        <Grid
          cards={tab === "scout" ? scout : team}
          kind={tab}
          now={board.generatedAt}
          empty={
            tab === "team"
              ? emptyText(teamState, "team")
              : market === "ALL"
                ? `DE: ${board.markets.DE.scoutEmpty} FR: ${board.markets.FR.scoutEmpty}`
                : board.markets[market].scoutEmpty
          }
          open={open}
          setOpen={setOpen}
          notes={notes}
          busy={busy}
          act={act}
        />
      )}
      {(tab === "mine" || tab === "out") && (
        <DecisionList list={tab === "mine" ? mine : out} kind={tab} notes={notes} busy={busy} act={act} />
      )}

      <p className="text-[11px] text-cream/40 mt-6 leading-relaxed">
        Nur erfasste Räume und Ereignisse. Der Scout-Feed liefert eine Stichprobe laufender LIVEs, keine vollständige
        Masterliste. Eine frühere Sichtung belegt keine aktuelle Anwesenheit. Zeiten in Berlin.
      </p>
    </div>
  );
}

function StatusBar({
  board,
  statuses,
  market,
  feedState,
}: {
  board: BoardView;
  statuses: MarketStatus[];
  market: MarketFilter;
  feedState: SourceState;
}) {
  const markets = market === "ALL" ? (["DE", "FR"] as const) : ([market] as const);
  const pending = statuses.reduce((s, m) => s + m.pending, 0);
  const unclear = statuses.reduce((s, m) => s + m.unclear, 0);
  const bad = feedState !== "ok" && feedState !== "outside_window";
  return (
    <div className={`rounded-2xl border p-3.5 text-xs leading-relaxed ${bad ? "border-red-400/40 bg-red-500/[0.06]" : "border-white/10 bg-white/[0.03]"}`}>
      {markets.map((m) => {
        const s = board.markets[m];
        return (
          <div key={m} className="flex flex-wrap gap-x-3 gap-y-0.5">
            <span className="font-semibold text-cream">{m}</span>
            <span className={s.feed === "ok" ? "text-emerald-300" : s.feed === "outside_window" ? "text-amber-300" : "text-red-300"}>
              Feed: {sourceLabel(s.feed, board.generatedAt)}
            </span>
            <span className="text-cream/60">letzter Abgleich {hhmm(s.lastSuccessAt)} Uhr</span>
            {/* Aura 26.12.: Raumdaten nur über Euler; ohne Meldung "über Euler, noch nicht verbunden" */}
            <span className="text-cream/60">Raumdaten: {s.roomWs === "not_connected" ? "über Euler, noch nicht verbunden" : sourceLabel(s.roomWs)}</span>
            {s.roomsSeen !== null && <span className="text-cream/60">{s.roomsSeen} Räume im letzten Stapel</span>}
            {s.note && <span className="text-cream/50 basis-full">{s.note}</span>}
            <span className={`basis-full ${s.team === "ok" ? "text-cream/60" : "text-amber-300"}`}>
              Team laut Backstage: {sourceLabel(s.team)} · Stand {hhmm(s.teamScrapedAt)} Uhr ({ago(s.teamScrapedAt, board.generatedAt)})
              {s.teamLiveCount !== null && s.teamLiveTotal !== null ? ` · ${s.teamLiveCount} von ${s.teamLiveTotal} LIVE` : ""}
            </span>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-x-3 mt-1 text-cream/60">
        <span>Offene Prüfungen: {pending}</span>
        {unclear > 0 && <span className="text-amber-300">Status unklar: {unclear}</span>}
        <span>
          Raumalarme · DE und FR · letzte 24 Stunden · {board.alertsArmed
            ? board.alertsOpen === null ? "aktiv · Anzahl unbekannt" : `aktiv · ${board.alertsOpen} offen`
            : "aus (nicht aktiviert)"}
        </span>
      </div>
    </div>
  );
}

type Act = (
  key: string,
  input: { market: string; creatorKey: string; roomId: string; action: "green" | "red" | "undo"; expectedVersion: number },
) => void;

function Grid({
  cards,
  kind,
  now,
  empty,
  open,
  setOpen,
  notes,
  busy,
  act,
}: {
  cards: CardView[];
  kind: "scout" | "team";
  now: number;
  empty: string;
  open: string | null;
  setOpen: (k: string | null) => void;
  notes: Record<string, { ok: boolean; text: string }>;
  busy: boolean;
  act: Act;
}) {
  if (cards.length === 0) {
    return <p className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-sm text-cream/70">{empty}</p>;
  }
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
      {cards.map((c) => (
        <Card
          key={c.key}
          c={c}
          kind={kind}
          now={now}
          isOpen={open === c.key}
          toggle={() => setOpen(open === c.key ? null : c.key)}
          note={notes[c.key]}
          busy={busy}
          act={act}
        />
      ))}
    </div>
  );
}

function Metric({ icon, value, label, gold }: { icon: React.ReactNode; value: string; label: string; gold?: boolean }) {
  return (
    <span className={`flex items-center gap-1 ${gold ? "text-champagne" : "text-cream/85"}`} title={label} aria-label={`${label}: ${value}`}>
      {icon}
      <span className="tabular-nums">{value}</span>
    </span>
  );
}

function Card({
  c,
  kind,
  now,
  isOpen,
  toggle,
  note,
  busy,
  act,
}: {
  c: CardView;
  kind: "scout" | "team";
  now: number;
  isOpen: boolean;
  toggle: () => void;
  note?: { ok: boolean; text: string };
  busy: boolean;
  act: Act;
}) {
  const dur = (c.startKnown || c.durationMs < 0 ? "" : "≥") + formatDuration(c.durationMs);
  const stale = c.backstageFresh === "stale";
  const missingTime = c.origin === "backstage" && c.backstageAt === null;
  // Entscheidung Nesip 19.12.2026: "LIVE laut Backstage, Stand vor xx min"
  const backstageMin = c.backstageAt !== null ? Math.max(0, Math.round((now - c.backstageAt) / 60_000)) : null;
  const badge = stale
    ? "Stand veraltet"
    : c.origin === "backstage"
      ? backstageMin !== null ? `LIVE laut Backstage, Stand vor ${backstageMin} min` : "Stand unbekannt"
      : "LIVE";
  const dia = (c.diamondsPartial ? "≥" : "") + formatCount(c.diamonds);
  const icon = "h-3.5 w-3.5 shrink-0";
  return (
    <article className={`rounded-2xl border border-white/10 bg-white/[0.04] overflow-hidden ${isOpen ? "col-span-2 md:col-span-3 lg:col-span-4" : ""}`}>
      <button type="button" onClick={toggle} className="block w-full text-left" aria-expanded={isOpen}>
        <div className="relative aspect-[4/5] max-h-72 w-full bg-gradient-to-b from-white/[0.06] to-black/40 flex items-center justify-center">
          <div className="flex flex-col items-center gap-1 text-cream/40 text-xs">
            <VideoOff className="h-6 w-6" aria-hidden />
            Vorschau fehlt
          </div>
          <span className={`absolute left-2 top-2 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${stale || missingTime ? "bg-amber-400 text-black" : "bg-rose-500 text-white"}`}>{badge}</span>
          <span className="absolute right-2 top-2 flex gap-1">
            {c.markets.map((m) => (
              <span key={m} className="rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-cream">
                {m}
              </span>
            ))}
          </span>
          <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 to-transparent">
            <p className="font-semibold text-sm truncate">@{c.handle}</p>
            {c.identityOpen && <p className="text-[10px] text-amber-300">Identität offen</p>}
            <div className="grid grid-cols-3 gap-x-1 gap-y-1 mt-1 text-[11px]">
              <Metric icon={<Clock className={icon} aria-hidden />} value={dur} label="Dauer" />
              <Metric icon={<Gem className={icon} aria-hidden />} value={dia} label="Diamanten (Sitzung, beobachtet)" gold />
              <Metric icon={<Gift className={icon} aria-hidden />} value={formatCount(c.gifters)} label="Schenkende" />
              <Metric icon={<Eye className={icon} aria-hidden />} value={formatCount(c.viewersTotal)} label="Zuschauer gesamt" />
              <Metric icon={<Users className={icon} aria-hidden />} value={formatCount(c.viewersNow)} label="Zuschauer aktuell" />
              <Metric icon={<UserPlus className={icon} aria-hidden />} value={formatCount(c.followersNew)} label="Neue Follower" />
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between px-2.5 py-2 text-[11px] text-cream/70">
          <span className="flex items-center gap-1">
            <Star className="h-3.5 w-3.5 text-champagne" aria-hidden />
            {c.marked > 0 ? `${c.marked} markiert` : "keine Markierung"}
          </span>
          <span aria-hidden>{isOpen ? "‹" : "›"}</span>
        </div>
      </button>

      {isOpen && (
        <div className="border-t border-white/10 p-3.5 text-sm space-y-3">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-cream/75">
            <dt>Likes gesamt</dt>
            <dd className="text-right tabular-nums">{formatCount(c.likes)}</dd>
            <dt>Follower</dt>
            <dd className="text-right tabular-nums">{formatCount(c.followerCount)}</dd>
            <dt>Start</dt>
            <dd className="text-right">{c.durationMs < 0 ? "unbekannt" : c.startKnown ? `${hhmm(now - c.durationMs)} Uhr` : `unbekannt (gesehen ab ${hhmm(now - c.durationMs)})`}</dd>
            <dt>LIVE-Status</dt>
            <dd className="text-right">{ago(c.statusAt, now)}</dd>
            <dt>Messwerte</dt>
            <dd className="text-right">{ago(c.measuredAt, now)}</dd>
            <dt>Raum beobachtet seit</dt>
            <dd className="text-right">{c.observedSince ? `${hhmm(c.observedSince)} Uhr` : "nicht verbunden"}</dd>
            {kind === "scout" && (
              <>
                <dt>Einladbar geprüft</dt>
                <dd className="text-right">{c.checkedAt ? `${hhmm(c.checkedAt)} Uhr` : "–"}</dd>
                <dt>Prüf-Anforderung</dt>
                <dd className="text-right">{c.checkRequestedAt ? `${hhmm(c.checkRequestedAt)} Uhr` : "–"}</dd>
              </>
            )}
            {c.labels.length > 0 && (
              <>
                <dt>Raum</dt>
                <dd className="text-right">{c.labels.join(" · ")}</dd>
              </>
            )}
          </dl>
          {c.backstageAt !== null && (
            <p className={`text-[11px] ${stale ? "text-amber-300" : "text-cream/50"}`}>
              Backstage-Übersicht, Stand {hhmm(c.backstageAt)} Uhr ({ago(c.backstageAt, now)}).{" "}
              {stale && "Kein aktueller LIVE-Nachweis. "}
              {c.backstageDiamonds ? "Diamanten laut Backstage." : c.diamonds !== null ? "Diamanten aus Raumdaten." : null}
            </p>
          )}
          {c.diamondsPartial && (
            <p className="text-[11px] text-cream/50">
              Diamanten: mindestens beobachtet seit {hhmm(c.observedSince)} Uhr, alle Geschenke im Raum. Bedeutung noch
              mit Backstage abzugleichen.
            </p>
          )}

          <div>
            <p className="text-xs font-semibold text-cream mb-1">Hinweise</p>
            {c.hints.length === 0 ? (
              <p className="text-xs text-cream/50">Keine erfassten Ereignisse markierter Supporter.</p>
            ) : (
              <ul className="space-y-1 text-xs">
                {c.hints.map((h, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span>
                      <span className="text-champagne">{h.supporter}</span>{" "}
                      {h.role === "visit"
                        ? "im Raum gesehen · kein Geschenk belegt"
                        : `${h.count ?? "?"} × ${h.giftName ?? "Geschenk"} → ${h.role === "host" ? "Host" : h.role === "guest" ? "Gast" : "Empfänger unbekannt"}`}
                    </span>
                    <span className="text-cream/50 shrink-0">{ago(h.at, now)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {c.tiktokUrl && (
            <a
              href={c.tiktokUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-champagne text-sm underline underline-offset-2"
            >
              In TikTok öffnen <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </a>
          )}

          {c.markets.length > 1 && (
            <p className="text-xs text-cream/80">
              {kind === "scout" ? "Messwerte und Entscheidungen" : "Messwerte"} für {c.market}. Für den anderen Markt oben den Filter wechseln.
            </p>
          )}
          {c.identityOpen && (
            <p className="text-[11px] text-amber-300">
              Identität offen: keine stabile TikTok-ID (sec_uid). Nur Anzeige, keine Prüfung, Entscheidung oder Alarm.
            </p>
          )}
          {kind === "scout" && !c.identityOpen && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => act(c.key, { market: c.market, creatorKey: c.creatorKey, roomId: c.roomId, action: "red", expectedVersion: c.expectedVersion })}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-rose-900/60 py-2.5 text-rose-100 disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden /> Raus
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => act(c.key, { market: c.market, creatorKey: c.creatorKey, roomId: c.roomId, action: "green", expectedVersion: c.expectedVersion })}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-400 py-2.5 font-semibold text-emerald-950 disabled:opacity-50"
              >
                <Check className="h-4 w-4" aria-hidden /> Übernehmen
              </button>
            </div>
          )}
          {note && (
            <p role="status" className={`text-xs ${note.ok ? "text-emerald-300" : "text-amber-300"}`}>
              {note.text}
            </p>
          )}
        </div>
      )}
    </article>
  );
}

function DecisionList({
  list,
  kind,
  notes,
  busy,
  act,
}: {
  list: DecisionView[];
  kind: "mine" | "out";
  notes: Record<string, { ok: boolean; text: string }>;
  busy: boolean;
  act: Act;
}) {
  if (list.length === 0) {
    return (
      <p className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-sm text-cream/70">
        {kind === "mine" ? "Noch niemand übernommen." : "Noch niemand aussortiert."}
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {list.map((d) => {
        const key = `d:${d.creatorKey}`;
        const note = notes[key];
        return (
          <li key={d.creatorKey} className="rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold truncate">@{d.handle}</p>
                <p className="text-xs text-cream/50">
                  {d.market} · {kind === "mine" ? "übernommen" : "aussortiert"} {hhmm(d.decidedAt)} Uhr
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {d.tiktokUrl && (
                  <a href={d.tiktokUrl} target="_blank" rel="noopener noreferrer" className="text-champagne" aria-label="In TikTok öffnen">
                    <ExternalLink className="h-4 w-4" aria-hidden />
                  </a>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    act(key, { market: d.market, creatorKey: d.creatorKey, roomId: d.roomId ?? "0", action: "undo", expectedVersion: d.version })
                  }
                  className="flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs disabled:opacity-50"
                >
                  <Undo2 className="h-3.5 w-3.5" aria-hidden /> Rückgängig
                </button>
              </div>
            </div>
            {note && (
              <p role="status" className={`mt-1 text-xs ${note.ok ? "text-emerald-300" : "text-amber-300"}`}>
                {note.text}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
