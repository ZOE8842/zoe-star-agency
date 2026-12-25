"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { berlinInput, berlinInstants } from "@/lib/services/berlin-slot";
import { updateBigMatch } from "./actions";

interface Row {
  id: string;
  updated_at: string;
  status: string;
  admin_note: string | null;
  scheduled_for: string | null;
}

const STATUSES = [
  { v: "requested", l: "Angefragt" },
  { v: "in_review", l: "In Pruefung" },
  { v: "partner_found", l: "Partner gefunden" },
  { v: "scheduled", l: "Geplant" },
  { v: "done", l: "Abgeschlossen" },
  { v: "rejected", l: "Abgelehnt" },
];

// Die Zeile wird nach dem Speichern mit neuem updated_at neu aufgebaut (key).
// Damit die Bestaetigung nicht sofort verschwindet, uebersteht sie genau einen Neuaufbau.
const carried = new Map<string, string>();

// B2 Barrierefreiheit: "entry" benennt den Eintrag, damit jedes Feld im Screenreader seinem Match zugeordnet ist.
export function AdminControls({ row, entry = "diesen Eintrag" }: { row: Row; entry?: string }) {
  const router = useRouter();
  const [status, setStatus] = useState(row.status);
  const [note, setNote] = useState(row.admin_note ?? "");
  const original = row.scheduled_for ? berlinInput(row.scheduled_for) : "";
  const [scheduled, setScheduled] = useState(original);
  const [choice, setChoice] = useState("");
  const options = berlinInstants(scheduled);
  const changedTime = scheduled !== original || !!choice;
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(() => {
    const m = carried.get(row.id) ?? null;
    carried.delete(row.id);
    return m;
  });

  async function save() {
    if (saving) return;
    if (status === "scheduled" && !scheduled) return setMsg("Bitte einen Termin angeben.");
    if (scheduled && !options.length) return setMsg("Diese Uhrzeit gibt es in Berlin nicht.");
    if (changedTime && options.length > 1 && !choice) return setMsg("Bitte die Zeitumstellung beachten und eine Uhrzeit auswählen.");
    setSaving(true);
    setMsg(null);
    try {
      const r = await updateBigMatch({
        id: row.id,
        expectedUpdatedAt: row.updated_at,
        status: status as "requested" | "in_review" | "partner_found" | "scheduled" | "done" | "rejected",
        admin_note: note,
        // Auch Sekunden und die genaue Uhrzeit bei der Zeitumstellung bewahren.
        ...(changedTime ? { scheduled_for: scheduled ? choice || options[0] : null } : {}),
      });
      if (!r.ok) return setMsg(r.error || "Speichern fehlgeschlagen.");
      const done = r.warning ?? "Gespeichert.";
      setMsg(done);
      carried.set(row.id, done);
      router.refresh();
    } catch {
      setMsg("Speicherstand unklar. Bitte vor einem neuen Versuch aktualisieren.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3 mt-3 pt-3 border-t border-champagne/10">
      <div className="grid md:grid-cols-2 gap-3">
        <div>
          <p className="text-cream/45 text-[10px] uppercase tracking-[0.25em] mb-1">Status</p>
          <select
            aria-label={`Status für ${entry}`}
            disabled={saving}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="w-full bg-transparent border border-champagne/20 text-cream py-1.5 px-2 text-sm"
          >
            {STATUSES.map((s) => (
              <option key={s.v} value={s.v} className="bg-ink">{s.l}</option>
            ))}
          </select>
        </div>
        <div>
          <p className="text-cream/45 text-[10px] uppercase tracking-[0.25em] mb-1">
            Termin · Berliner Zeit
          </p>
          <input
            aria-label={`Termin · Berliner Zeit für ${entry}`}
            type="datetime-local" disabled={saving} value={scheduled}
            onChange={(e) => { setScheduled(e.target.value); setChoice(""); }}
            className="w-full bg-transparent border border-champagne/20 text-cream py-1.5 px-2 text-sm"
          />
          {options.length > 1 && (
            <select aria-label={`Zeitumstellung für ${entry}`} disabled={saving} value={choice}
              onChange={e => setChoice(e.target.value)} className="bg-ink text-cream mt-2">
              <option value="">{scheduled === original ? "Gespeicherten Zeitpunkt behalten" : "Zeit auswählen"}</option>
              <option value={options[0]}>Erste Uhrzeit (Sommerzeit)</option>
              <option value={options[1]}>Zweite Uhrzeit (Winterzeit)</option>
            </select>
          )}
        </div>
      </div>
      <div>
        <p className="text-cream/45 text-[10px] uppercase tracking-[0.25em] mb-1">
          Interne Notiz
        </p>
        <textarea
          aria-label={`Interne Notiz für ${entry}`}
          disabled={saving}
          value={note}
          rows={2}
          maxLength={1000}
          onChange={(e) => setNote(e.target.value)}
          placeholder="nur intern sichtbar"
          className="w-full bg-transparent border border-champagne/20 text-cream py-1.5 px-2 text-sm placeholder-cream/30"
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <button
          onClick={save}
          disabled={saving}
          className="text-champagne hover:text-champagne-300 border border-champagne/40 px-3 py-1 text-[10px] uppercase tracking-[0.25em] disabled:opacity-50"
        >
          {saving ? "Speichere…" : "Speichern"}
        </button>
        {msg && <span className="text-cream/55 text-xs">{msg}</span>}
      </div>
    </div>
  );
}
