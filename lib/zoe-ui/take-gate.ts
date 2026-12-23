// Zweig 1 (Oberchat/Nesip 23.12.2026): "Bestätigen" in Frankreich vorerst nicht anbieten.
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

/** Sperrtext fuer einen Markt, oder null wenn "Bestätigen" erlaubt ist. Der Markt muss aus Serverdaten stammen. */
export function takeBlockedText(market: string, env: Record<string, string | undefined> = process.env): string | null {
  return market === "FR" && !takeFrEnabled(env) ? FR_TAKE_TEXT : null;
}
