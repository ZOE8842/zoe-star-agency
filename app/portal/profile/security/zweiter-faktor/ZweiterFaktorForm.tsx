"use client";

// ENTWURF (SCOUTRECHTE-0538, Vorgabe 9): zweiten Faktor (Authenticator-App, TOTP) einrichten und
// bestaetigen. Nutzt nur die Supabase-MFA-Schnittstelle des angemeldeten Kontos (enroll, challenge,
// verify). Aendert KEINE Projekt-Einstellung; ist MFA im Projekt nicht aktiv, meldet Supabase
// einen Fehler und die Seite zeigt ihn. Danach hat die Sitzung aal2 (Voraussetzung fuer den Scout-Bereich).

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Schritt = { kind: "laden" } | { kind: "start" } | { kind: "aktiv" } | { kind: "einrichten"; factorId: string; qr: string; secret: string } |
  { kind: "bestaetigen"; factorId: string } | { kind: "fehler"; text: string };

export function ZweiterFaktorForm({ ziel }: { ziel: string | null }) {
  const [schritt, setSchritt] = useState<Schritt>({ kind: "laden" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const sb = createClient();
      const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.currentLevel === "aal2") return setSchritt({ kind: "aktiv" });
      const { data: list, error } = await sb.auth.mfa.listFactors();
      if (error) return setSchritt({ kind: "fehler", text: "Zweiter Faktor ist in diesem Portal noch nicht verfügbar." });
      const vorhanden = list?.totp?.find((f) => f.status === "verified");
      if (vorhanden) return setSchritt({ kind: "bestaetigen", factorId: vorhanden.id });
      setSchritt({ kind: "start" });
    })().catch(() => setSchritt({ kind: "fehler", text: "Zweiter Faktor konnte nicht geprüft werden." }));
  }, []);

  async function einrichten() {
    setBusy(true); setMeldung(null);
    try {
      const sb = createClient();
      // Pruefer P2-2: abgebrochene, unbestaetigte Einrichtungen zuerst entfernen (sonst blockiert der Name)
      const { data: list } = await sb.auth.mfa.listFactors();
      for (const f of list?.all ?? []) if (f.factor_type === "totp" && f.status !== "verified") await sb.auth.mfa.unenroll({ factorId: f.id });
      const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator-App" });
      if (error || !data) return setMeldung("Einrichten nicht möglich (zweiter Faktor im Portal noch nicht freigeschaltet).");
      setSchritt({ kind: "einrichten", factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    } finally { setBusy(false) }
  }

  async function pruefen(factorId: string) {
    if (!/^[0-9]{6}$/.test(code)) return setMeldung("Bitte den 6-stelligen Code aus der App eingeben.");
    setBusy(true); setMeldung(null);
    try {
      const sb = createClient();
      const { data: ch, error: e1 } = await sb.auth.mfa.challenge({ factorId });
      if (e1 || !ch) return setMeldung("Prüfung nicht möglich. Bitte erneut versuchen.");
      const { error: e2 } = await sb.auth.mfa.verify({ factorId, challengeId: ch.id, code });
      if (e2) return setMeldung("Code falsch oder abgelaufen.");
      setSchritt({ kind: "aktiv" }); setCode("");
      // nur feste, interne Ziele (kein offener Weiterleiter)
      if (ziel === "scout") window.location.assign("/portal/scout");
    } finally { setBusy(false) }
  }

  if (schritt.kind === "aktiv") return <p className="text-cream/80 text-sm">Zweiter Faktor ist für diese Sitzung bestätigt.</p>;
  if (schritt.kind === "fehler") return <p role="alert" className="text-cream/80 text-sm">{schritt.text}</p>;
  return (
    <div className="space-y-4 text-sm text-cream/80">
      {schritt.kind === "laden" && <p role="status">Wird geprüft …</p>}
      {schritt.kind === "start" && (
        <button type="button" onClick={einrichten} disabled={busy} className="btn-luxe">Authenticator-App einrichten</button>
      )}
      {schritt.kind === "einrichten" && (
        <>
          <p>1. QR-Code mit der Authenticator-App scannen oder den Schlüssel eintippen.</p>
          {/* qr_code ist ein data:image/svg+xml-Bild von Supabase */}
          {/^data:image\/svg\+xml/.test(schritt.qr) && <img src={schritt.qr} alt="QR-Code für die Authenticator-App" width={180} height={180} />}
          <p className="font-mono break-all">{schritt.secret}</p>
          <p>2. Den 6-stelligen Code aus der App eingeben.</p>
        </>
      )}
      {(schritt.kind === "einrichten" || schritt.kind === "bestaetigen") && (
        <form onSubmit={(e) => { e.preventDefault(); void pruefen(schritt.factorId) }} className="space-y-3">
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            aria-label="6-stelliger Code" className="input-luxe w-40" />
          <button type="submit" disabled={busy} className="btn-luxe">Bestätigen</button>
        </form>
      )}
      {meldung && <p role="alert">{meldung}</p>}
    </div>
  );
}
