"use client";

// 05/06 · Bedienfeld der Push-Runde (Admin). Wochenliste übernehmen, persönliche Links erzeugen,
// Yang-Liste kopieren, Versand an Yang von Hand bestätigen. Nichts wird automatisch gesendet.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createLinksAction, deviceKlaerenAction, deviceResolveAction, foldVersandAction, foldVersandPlanAction, markSentAction, revokeLinkAction, syncWeekRosterAction, yangExportAction } from "./push-actions";

type Item = { creatorId: string; handle: string; version: number; slots: number; alreadySent: boolean };
type Link = { creatorId: string; handle: string; language: string; message: string };

export function PushRunde({ week, connected, canSync, syncHint, storageReady, listStatus }: { week: string; storageReady?: boolean; listStatus?: string; connected: boolean; canSync: boolean; syncHint?: string | null }) {
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<Link[]>([]);
  const [yang, setYang] = useState<{ campaignId: string; text: string; items: Item[]; skipped: Record<string, number> } | null>(null);
  // neue Links an die Liste anhängen (gleiche Person: neuer Link ersetzt den alten in der Anzeige)
  const addLinks = (n: Link[]) => setLinks((old) => [...old.filter((o) => !n.some((x) => x.creatorId === o.creatorId)), ...n]);
  // Der Kopierhinweis gilt nur für genau die angezeigte Fassung.
  type CopySource = Link | NonNullable<typeof yang>;
  const [copied, setCopied] = useState<CopySource | null>(null);
  const [fold, setFold] = useState<{ week: string; offen: { creatorId: string; handle: string }[]; stand: Record<string, number> } | null>(null);
  // 7.1.13: unklare Geraeteversaende eigenstaendig (auch ohne aktiven Fold-Plan, z. B. Runde abgeschlossen)
  const [klaer, setKlaer] = useState<{ week: string; previous: boolean; range: string; klaeren: { creatorId: string; handle: string; status: string }[] } | null>(null);

  async function run<T>(f: () => Promise<T>, done: (r: T) => void) {
    setBusy(true); setMsg("");
    try { done(await f()); } catch { setMsg("Aktion fehlgeschlagen."); } finally { setBusy(false); }
  }
  function openReview(previous: boolean) {
    setKlaer(null);
    setFold(null);
    return run(() => deviceKlaerenAction(previous), (r) => {
      if (!r.ok) return setMsg(r.message);
      if (!r.klaeren.length) return setMsg(`${r.range} · Keine unklaren Geräteversände.`);
      setKlaer(r);
    });
  }
  const copy = async (source: CopySource, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(source); } catch { setCopied(null); }
  };

  return (
    <section id="push-runde" aria-label="Push-Runde verwalten" style={box}>
      <strong style={{ fontSize: 15 }}>Push-Runde verwalten</strong>
      <p style={{ margin: "4px 0 10px", fontSize: 13, color: "var(--zoe-sub, #565b68)" }}>
        {connected ? "Push-Speicher verbunden." : (storageReady ? (listStatus || "Empfängerliste prüfen") : "Push-Speicher nicht erreichbar") + " · Links und Yang-Export gesperrt."}
        {" "}Kein automatischer Versand. Kopieren gilt nicht als Versand.
      </p>
      {!canSync && syncHint && <p id="wochenliste-hinweis" style={{ marginBottom: 10, fontSize: 14 }}>
        {syncHint}{connected && " Die gespeicherte Empfängerliste bleibt verfügbar."}
      </p>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button type="button" style={btn} disabled={busy || !canSync} aria-describedby={!canSync && syncHint ? "wochenliste-hinweis" : undefined}
          onClick={() => {
            setYang(null);
            setFold(null);
            setKlaer(null);
            return run(() => syncWeekRosterAction(week), (r) => {
              if (!r.ok) return setMsg(r.message);
              setLinks(old => old.filter(link => r.eligible.some(p => p.creatorId === link.creatorId && p.handle === link.handle)));
              setMsg(`Wochenliste übernommen: ${r.rows} Empfänger, ${r.removed} entfernt${r.problems.length ? " · Hinweise: " + r.problems.join(", ") : ""}`);
              router.refresh();
            });
          }}>
          Wochenliste übernehmen
        </button>
        <button type="button" style={btn} disabled={busy || !connected}
          onClick={() => run(() => createLinksAction([], week), (r) => { if (r.ok) { addLinks(r.links); setMsg(`${r.links.length} neue persönliche Links (nur hier sichtbar, nicht gespeichert)`); } else setMsg(r.message); })}>
          Persönliche Links erstellen
        </button>
        <button type="button" style={btn} disabled={busy || !connected}
          onClick={() => {
            setYang(null);
            return run(() => yangExportAction(week), (r) => {
              if (!r.ok) return setMsg(r.message);
              setYang({ campaignId: r.campaignId, text: r.text, items: r.items, skipped: r.skipped });
            });
          }}>
          Liste für Yang
        </button>
        <button type="button" style={btn} disabled={busy || !connected}
          onClick={() => {
            setKlaer(null);
            setFold(null);
            return run(() => foldVersandPlanAction(week), (r) => {
              if (!r.ok) return setMsg(r.message);
              setFold({ week: r.week, offen: r.offen, stand: r.stand });
            });
          }}>
          Persönliche Links per Fold senden …
        </button>
        <button type="button" style={btn} disabled={busy || !storageReady}
          onClick={() => openReview(false)}>
          Unklare Geräteversände · aktuelle Runde
        </button>
        <button type="button" style={btn} disabled={busy || !storageReady}
          onClick={() => openReview(true)}>
          Unklare Geräteversände · Vorwoche
        </button>
      </div>
      {fold && (
        <div style={{ marginTop: 12, padding: 10, border: "1px solid #9a3412", borderRadius: 10 }}>
          <strong>Fold-Versand Woche ab {fold.week}</strong>
          <p style={{ fontSize: 13, margin: "4px 0" }}>
            {fold.offen.length} Empfänger ohne Antwort und ohne bisherigen Geräteversand. Bisherige Aufträge: {Object.entries(fold.stand).map(([k, v]) => `${k} ${v}`).join(", ") || "keine"}.
            {" "}Der Haupt-PC sendet je Auftrag genau eine Person vom DE-Fold (45–60 s Abstand) und hält bei jeder Unklarheit an.
          </p>
          {fold.offen.length > 0 && (
            <button type="button" style={{ ...btn, borderColor: "#9a3412" }} disabled={busy}
              onClick={() => {
                const soll = `SENDEN ${fold.offen.length}`;
                const ein = prompt(`An ${fold.offen.length} Creator je eine persönliche Nachricht mit Link vom DE-Fold senden?
Zum Bestätigen genau eingeben: ${soll}`);
                if (ein === null) return;
                run(() => foldVersandAction(fold.offen.map((o) => o.creatorId), ein.trim(), fold.week), (r) => { setMsg(r.ok ? `${r.angelegt} Sendeaufträge angelegt${r.doppelt ? `, ${r.doppelt} schon beauftragt` : ""}. Der Haupt-PC arbeitet sie einzeln ab.` : r.message); if (r.ok) setFold(null); });
              }}>
              {fold.offen.length} Sendeaufträge anlegen
            </button>
          )}
          <button type="button" style={btn} onClick={() => setFold(null)}>Schließen</button>
        </div>
      )}
      {klaer && klaer.klaeren.length > 0 && (
        <div style={{ marginTop: 12, padding: 10, border: "1px solid #9a3412", borderRadius: 10 }}>
            <div>
              <strong style={{ fontSize: 13 }}>{klaer.range} · {klaer.klaeren.length} offen · am Fold prüfen</strong>
              {klaer.klaeren.map((k) => (
                <div key={k.creatorId} style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginTop: 6, fontSize: 13 }}>
                  <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>@{k.handle} · {k.status}</span>
                  {(["zugestellt", "fehlgeschlagen"] as const).map((st) => (
                    <button key={st} type="button" style={btn} disabled={busy}
                      onClick={() => {
                        if (!confirm(st === "zugestellt"
                          ? `${klaer.range} · Bei @${k.handle} ist die Nachricht laut Sichtprüfung am Fold angekommen?`
                          : `${klaer.range} · Bei @${k.handle} ist laut Sichtprüfung nichts angekommen? Die Person kann dann später wieder beauftragt werden (nur auf Knopfdruck).`)) return;
                        run(() => deviceResolveAction(k.creatorId, st, klaer.week, klaer.previous), (r) => {
                          setMsg(r.ok ? `${klaer.range} · @${k.handle} als ${r.status} markiert. Es wurde nichts gesendet.` : r.message);
                          if (!r.ok) setKlaer(null);
                          else setKlaer((f) => f ? { ...f, klaeren: f.klaeren.filter((x) => x.creatorId !== k.creatorId) } : f);
                        });
                      }}>
                      {st === "zugestellt" ? "Ist angekommen" : "Nicht angekommen"}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          <button type="button" style={btn} onClick={() => setKlaer(null)}>Schließen</button>
        </div>
      )}
      {msg && <p role="status" style={{ fontSize: 14, margin: "10px 0 0" }}>{msg}</p>}

      {links.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <p style={{ fontSize: 13, color: "#9a3412", margin: "0 0 6px" }}>Diese Links nur einzeln im privaten Chat weitergeben. Neu erstellen macht den alten Link ungültig.</p>
          {links.map((l) => (
            <div key={l.creatorId} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", padding: "6px 0", borderTop: "1px solid var(--zoe-line, #e4e6ed)" }}>
              <span style={{ flex: "1 1 16rem", minWidth: 0, overflowWrap: "anywhere", fontWeight: 700 }}>@{l.handle} · {l.language}</span>
              <button type="button" style={btn} disabled={busy || !connected} onClick={() => copy(l, l.message)}>{copied === l ? "Kopiert" : "Nachricht kopieren"}</button>
              <button type="button" style={btn} disabled={busy}
                onClick={() => { if (confirm(`Link für @${l.handle} neu ausstellen? Der bisherige Link wird ungültig.`)) run(() => createLinksAction([l.creatorId], week), (r) => { if (r.ok) addLinks(r.links); else setMsg(r.message); }); }}>Neu ausstellen</button>
              <button type="button" style={btn} disabled={busy}
                onClick={() => { if (confirm(`Link für @${l.handle} widerrufen?`)) run(() => revokeLinkAction(l.creatorId, week), (r) => { setMsg(r.ok ? `Link für @${l.handle} widerrufen` : r.message); if (r.ok) setLinks((o) => o.filter((x) => x.creatorId !== l.creatorId)); }); }}>Widerrufen</button>
            </div>
          ))}
        </div>
      )}

      {yang && (
        <div style={{ marginTop: 12 }}>
          <p style={{ fontSize: 13, color: "var(--zoe-sub, #565b68)", margin: "0 0 6px" }}>
            {yang.items.length} Creator · ohne {yang.skipped.offen} offene, {yang.skipped.verzichtet} Verzichte, {yang.skipped.nichtBerechtigt} nicht berechtigte
          </p>
          <textarea readOnly value={yang.text || "Noch keine bestätigten Zeiten."} rows={8} style={area} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
            <button type="button" style={btn} disabled={!yang.text} onClick={() => copy(yang, yang.text)}>{copied === yang ? "Kopiert (noch nicht als gesendet markiert)" : "Text kopieren"}</button>
            <button type="button" style={btn} disabled={busy || !yang.items.length}
              onClick={() => { if (confirm("Hast du genau diese Liste an Yang gesendet?")) run(() => markSentAction(yang.campaignId, yang.items.map((i) => ({ creatorId: i.creatorId, version: i.version }))), (r) => setMsg(r.ok ? `${r.marked} als an Yang gesendet bestätigt${r.conflicts ? `, ${r.conflicts} inzwischen geändert (nicht markiert)` : ""}` : r.message)); }}>
              Ich habe diese Liste an Yang gesendet
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

const box: React.CSSProperties = { fontFamily: "DM, system-ui, sans-serif", padding: 14, borderBottom: "1px solid var(--zoe-line, #e4e6ed)", background: "var(--zoe-surface, #fff)", color: "var(--zoe-ink, #151619)" };
const btn: React.CSSProperties = { minHeight: 44, padding: "0 14px", borderRadius: 12, border: "1px solid #d8dce4", background: "var(--zoe-soft, #f7f8fb)", fontWeight: 700, fontSize: 14, cursor: "pointer", color: "var(--zoe-ink, #151619)" };
const area: React.CSSProperties = { width: "100%", font: "inherit", fontSize: 14, padding: 10, borderRadius: 12, border: "1px solid #d8dce4" };
