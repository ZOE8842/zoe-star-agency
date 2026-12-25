"use client";

// Akte bearbeiten: Status + Notiz mit Versionspruefung.
// Der Entwurf merkt sich die Version, auf der er beruht (draftVersion). Ein
// Neuladen (AutoRefresh) aendert sie NICHT. Speichert ein anderes Geraet
// dazwischen, lehnt die Datenbank den Entwurf mit version_conflict ab, statt
// dessen Aenderung still zu ueberschreiben (Codex-Review P2).

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveRecruitProfile } from "../actions";
import { NOTE_MAX, RECRUIT_STATUSES, STATUS_LABEL, transitionKind, type RecruitStatus } from "@/lib/recruiting/status";

export default function ProfileForm({
  creatorId,
  status,
  note,
  version,
}: {
  creatorId: string;
  status: RecruitStatus | null;
  note: string | null;
  version: number;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [next, setNext] = useState<RecruitStatus>(status ?? "interesting");
  const [text, setText] = useState(note ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string; note: string; status: RecruitStatus } | null>(null);
  const [draftVersion, setDraftVersion] = useState(version);
  const [draftBase, setDraftBase] = useState<RecruitStatus | null>(status);
  // Nach erfolgreichem Speichern kann die Seitenantwort noch die alte Version enthalten.
  const outdated = version > draftVersion;
  const changedSinceSave = msg?.ok && (msg.note !== text || msg.status !== next);
  const kind = transitionKind(draftBase, next);

  // Entwurf bewusst auf den aktuellen Server-Stand setzen (eigene Eingabe verwerfen)
  const takeServer = () => {
    setNext(status ?? "interesting");
    setText(note ?? "");
    setDraftVersion(version);
    setDraftBase(status);
    setMsg(null);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (busy || outdated) return;
        start(async () => {
          try {
            const r = await saveRecruitProfile({ creatorId, status: next, note: text, expectedVersion: draftVersion });
            setMsg({ ok: r.ok, text: r.message, note: text, status: next });
            if (r.ok && typeof r.version === "number") {
              setDraftVersion(r.version);
              setDraftBase(next);
            }
          } catch {
            setMsg({ ok: false, text: "Speichern nicht bestätigt.", note: text, status: next });
          }
          router.refresh();
        });
      }}
    >
      {outdated && (
        <div className="mb-3 rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-xs text-amber-200">
          Die Akte wurde inzwischen geändert (jetzt Version {version}, dein Entwurf beruht auf Version {draftVersion}). Speichern wird
          abgelehnt.{" "}
          <button type="button" disabled={busy} onClick={takeServer} className="underline">
            Aktuellen Stand übernehmen
          </button>
        </div>
      )}
      <fieldset className="grid grid-cols-2 sm:grid-cols-3 gap-1.5" disabled={busy}>
        <legend className="sr-only">Status</legend>
        {RECRUIT_STATUSES.map((s) => (
          <label
            key={s}
            className={`cursor-pointer rounded-xl border px-3 py-2 text-sm text-center ${
              next === s ? "border-champagne bg-champagne/15 text-cream font-semibold" : "border-white/10 text-cream/75"
            }`}
          >
            <input type="radio" name="status" value={s} checked={next === s} onChange={() => setNext(s)} className="sr-only" />
            {STATUS_LABEL[s]}
          </label>
        ))}
      </fieldset>
      {kind === "back" && <p className="mt-2 text-xs text-amber-300">Hinweis: Das ist ein Schritt zurück.</p>}
      <label htmlFor="akte-note" className="block mt-3 text-xs text-cream/60">
        Notiz (intern, höchstens {NOTE_MAX} Zeichen)
      </label>
      <textarea
        id="akte-note"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={NOTE_MAX}
        rows={3}
        className="mt-1 w-full rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2 text-base text-cream"
      />
      <div className="mt-2 flex items-center justify-between gap-3">
        <span className="text-xs text-cream/45">Entwurf auf Version {draftVersion}</span>
        <button type="submit" disabled={busy || outdated} className="rounded-xl bg-champagne text-ink font-semibold px-4 py-2 text-sm disabled:opacity-50">
          Speichern
        </button>
      </div>
      {msg && !outdated && (
        changedSinceSave ? (
          <p className="mt-2 text-sm text-amber-300" role="status">Neue Änderungen noch nicht gespeichert.</p>
        ) : (
          <p className={`mt-2 text-sm ${msg.ok ? "text-emerald-300" : "text-rose-300"}`} role="status">
            {msg.text}
          </p>
        )
      )}
      <p className="mt-2 text-xs text-cream/45">Speichern verschickt keine Nachricht und keine Einladung.</p>
    </form>
  );
}
