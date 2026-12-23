// Klickfenster (Oberchat, Entwurf 23.12.2026): "Bestätigen" nur, solange die Sichtung des gebundenen Raums hoechstens
// so alt ist, wie live_take_click (0088) beim Klick zulaesst: live_take_klick_frist() = 3 Min., Ablehnung bei
// status_at < now - Frist (genau 180 s ist noch erlaubt) oder status_at > now. Gleiche Fristquelle: ein Test
// vergleicht diesen Wert mit der SQL-Funktion. Gilt fuer DE und FR gleich.
// Notabschaltung: ZOE_TAKE_FENSTER=0 (fehlend = an); wirkt erst nach neuem Deployment. Der Server bleibt
// massgeblich, die Karte ist nur eine Vorabpruefung.
export const TAKE_SICHTUNG_MAX_MS = 180_000;

export function takeWindowEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.ZOE_TAKE_FENSTER !== "0";
}

/** Ende des Klickfensters (ms UTC) aus der Sichtung des gebundenen Raums; ohne Raum oder gueltige Zeit undefined */
export function takeUntilFor(p: { takeRoom?: string; seenAt?: number }): number | undefined {
  if (!p.takeRoom || typeof p.seenAt !== "number" || !Number.isFinite(p.seenAt)) return undefined;
  return p.seenAt + TAKE_SICHTUNG_MAX_MS;
}
