"use client";

import { useState } from "react";
import { deviceArchiveAction } from "./push-actions";

const labels: Record<string, string> = {
  unklar: "Zustellung unklar", vorbereitet: "Vorbereitet", link_ausgestellt: "Link ausgestellt",
};

export function GeraeteArchiv({ latest }: { latest: string }) {
  const [week, setWeek] = useState(latest);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof deviceArchiveAction>> | null>(null);

  async function load() {
    setBusy(true);
    setResult(null);
    try {
      setResult(await deviceArchiveAction(week));
    } catch {
      setResult({ ok: false, message: "Die Runde konnte nicht geladen werden. Bitte erneut versuchen." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details style={{ padding: 14, borderBottom: "1px solid var(--zoe-line, #e4e6ed)" }}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>Unklare Geräteversände · ältere Runden</summary>
      <p className="my-3 text-sm">Nur zur Ansicht. Zustellungen lassen sich für die aktuelle Runde und die Vorwoche oben prüfen.</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); void load(); }}>
        <label className="grid gap-1 text-sm">
          Mittwoch der Runde
          <input type="date" required max={latest} step={7} disabled={busy} value={week}
            onChange={event => { setWeek(event.target.value); setResult(null); }}
            className="min-h-11 rounded-lg border border-current px-3" />
        </label>
        <button type="submit" disabled={busy || !week} className="min-h-11 rounded-lg border border-current px-4 font-bold">
          {busy ? "Wird geladen …" : "Runde anzeigen"}
        </button>
      </form>
      <div role="status" aria-busy={busy} className="mt-3 text-sm">
        {result && (!result.ok ? result.message : result.week === week && (
          <>
            <strong>{result.range} · {result.entries.length ? result.entries.length + " offen" : "Keine unklaren Geräteversände"}</strong>
            <ul className="mt-2 grid gap-2">
              {result.entries.map((entry, index) => (
                <li key={index} className="flex flex-wrap justify-between gap-2 border-b py-2">
                  <span className="break-all">@{entry.handle}</span>
                  <span>{labels[entry.status] ?? "Status unklar"}</span>
                </li>
              ))}
            </ul>
          </>
        ))}
      </div>
    </details>
  );
}
