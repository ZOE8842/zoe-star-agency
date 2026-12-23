// Zweig 1 (Oberchat, Entwurf, keine Entscheidung von Nesip, 23.12.2026): "Bestätigen" in Frankreich vorerst nicht anbieten.
// Grund (Rechnung 02, TAKT-1720): Die FR-Suche liefert Sichtungen zu selten fuer die 3-Minuten-Regel von
// live_decide/0088, ein Klick endet dort praktisch nie mit einer Reservierung.
// Schalter: Vercel-Variable ZOE_TAKE_FR. NUR der genaue Wert "1" schaltet FR frei; fehlend, leer oder jeder
// andere Wert = AUS (fail-closed). Rueckweg: ZOE_TAKE_FR=1 setzen - keine Codeaenderung, wirkt aber erst
// nach einem neuen Deployment (Vercel liest Variablen beim Build/Start), also eine Auslieferung.
// DE ist davon nie betroffen. Bereits laufende FR-Auftraege laufen normal zu Ende (zoeTakeStatus prueft
// den Schalter nicht).

export const FR_TAKE_TEXT =
  "Bestätigen ist für Frankreich derzeit nicht verfügbar, weil LIVE-Sichtungen dort zu selten ankommen. Es wurde nichts reserviert und keine Prüfung angefordert.";

/** true nur bei ZOE_TAKE_FR === "1" (genau), sonst false */
export function takeFrEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.ZOE_TAKE_FR === "1";
}

// Commit 2 (Klickfenster, Oberchat 23.12.): "Bestätigen" nur, solange die Sichtung des gebundenen Raums hoechstens
// so alt ist, wie live_take_click (0088) beim Klick zulaesst: live_take_klick_frist() = 3 Min., Ablehnung bei
// status_at < now - Frist (genau 180 s ist noch erlaubt). Gleiche Fristquelle: ein Test vergleicht diesen Wert mit
// der SQL-Funktion. Notabschaltung: ZOE_TAKE_FENSTER=0 (fehlend = an); wirkt erst nach neuem Deployment.
export const TAKE_SICHTUNG_MAX_MS = 180_000;

export function takeWindowEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.ZOE_TAKE_FENSTER !== "0";
}

/** Ende des Klickfensters (ms UTC) aus der Sichtung des gebundenen Raums; ohne Raum oder gueltige Zeit undefined */
export function takeUntilFor(p: { takeRoom?: string; seenAt?: number }): number | undefined {
  if (!p.takeRoom || typeof p.seenAt !== "number" || !Number.isFinite(p.seenAt)) return undefined;
  return p.seenAt + TAKE_SICHTUNG_MAX_MS;
}

/** Sperrtext fuer einen Markt, oder null wenn "Bestätigen" erlaubt ist. Der Markt muss aus Serverdaten stammen. */
export function takeBlockedText(market: string, env: Record<string, string | undefined> = process.env): string | null {
  return market === "FR" && !takeFrEnabled(env) ? FR_TAKE_TEXT : null;
}
