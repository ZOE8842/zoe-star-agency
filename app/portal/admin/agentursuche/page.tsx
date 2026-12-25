// /portal/admin/agentursuche · Admin-Ansicht der Euler-Agentursuche (Weg b, ENTWURF 25.12.2026).
//
// Zugriff: requireAdmin() (Sitzung, Rolle, Portalpause) UND portal_is_allowed_admin(), wie Planung/Events.
// Daten nur ueber die Admin-RPCs aus supabase/entwurf/0090 (NICHT eingespielt) mit dem Sitzungs-Client:
//   * IMMER euler_agentursuche_loeschlauf_ueberfaellig() -> Warnung (liest, aendert nichts), unabhaengig vom Auftrag
//   * IMMER euler_agentursuche_zugang_ansicht()           -> Zugangsstand (Name vorlaeufig, Abgleich 00/04);
//     fehlt sie: "Zugangsstand nicht abrufbar", Anfrageknopf nur gesperrt bei bekanntem Halt/Kontingent
//   * mit ?id=<uuid>: euler_agentursuche_ansicht(p_id)    -> Auftrag, Warnung, Zugang
// Warnung = ueberfaellig, sobald Loeschlauf-Abfrage ODER Ansicht es meldet (Codex P2 zu c367057).
// Fehlt 0090 (Funktion unbekannt): "Agentursuche ist noch nicht eingerichtet", kein Rohfehler.
// Bewusst ohne Menueeintrag, solange 0090 nicht eingespielt und der Schalter AUS ist.

import { cookies } from "next/headers";
import type { Metadata } from "next";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/access-once";
import { deuteAntwort, deuteLoeschlauf, deuteZugangAnsicht, fehltFunktion, istMeldung, istUuid, type Bereich, type Meldung, type Zugang } from "@/lib/euler/agentursuche-admin";
import { zeitMikros } from "@/lib/euler/agentursuche-zeit";
import { AgentursucheAnsicht, type AnsichtProps } from "./AgentursucheAnsicht";
import { anfragenAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ZOE · Agentursuche", robots: { index: false, follow: false } };

type Params = Record<string, string | string[] | undefined>;
const eins = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

// Beide RPCs lesen denselben globalen Zustand nacheinander. Zwischen den
// Aufrufen kann der Haupt-PC eine neue Meldung abgegeben haben.
function aktuellerZugang(erster: Zugang | null, zweiter: Zugang): Zugang {
  if (!erster) return zweiter;
  // exakt auf die Mikrosekunde (BigInt, UTC); ungueltige Zeiten sind schon beim Deuten null (strenge Pruefung)
  const vergleich = (a: string | null, b: string | null): number | null => {
    const x = zeitMikros(a);
    const y = zeitMikros(b);
    if (x === null || y === null) return null;
    return x === y ? 0 : y > x ? 1 : -1;
  };
  const zeit = vergleich(erster.zeit, zweiter.zeit);
  if (zeit !== null && zeit !== 0) return zeit > 0 ? zweiter : erster;
  if (zeit === 0) {
    // 0090 akzeptiert auch neue Meldungen mit derselben Beobachtungszeit: dann entscheidet der Eingang.
    const eingang = vergleich(erster.eingang_at, zweiter.eingang_at);
    if (eingang !== null && eingang !== 0) return eingang > 0 ? zweiter : erster;
  }
  // Ohne klare Reihenfolge darf "bereit" keine bekannte Stoerung verdecken.
  return erster.zugang === "bereit" ? zweiter : erster;
}

export default async function AgentursuchePage({ searchParams }: { searchParams: Promise<Params> }) {
  const { supabase } = await requireAdmin();
  const params = await searchParams;
  const region = (await cookies()).get("zoe_admin_region")?.value;
  const basis: AnsichtProps = {
    zustand: "bereit", warnung: false, meldung: null, auftrag: null, zugang: null, zugangAbrufbar: false,
    trefferVerworfen: false, wiederverwendet: false, bereich: (region === "FR" ? "FR" : "DE") as Bereich, action: anfragenAction,
  };
  if (!(await hasLiveAccess(supabase))) return <AgentursucheAnsicht {...basis} zustand="kein_zugriff" />;
  const nichtEingerichtet = <AgentursucheAnsicht {...basis} zustand="nicht_eingerichtet" />;

  const m = eins(params.meldung);
  // "nicht_eingerichtet" aus der Adresse zaehlt nicht: das entscheidet allein der RPC-Aufruf unten
  let meldung: Meldung | null = istMeldung(m) && m !== "nicht_eingerichtet" ? m : null;
  const id = eins(params.id);
  const p: AnsichtProps = { ...basis };
  // Rohfehler bleiben hier; nach aussen gehen nur feste Zustaende
  const rufe = async (name: string, args?: Record<string, unknown>) => {
    try {
      const { data, error } = await supabase.rpc(name, args);
      return error ? { fehlt: fehltFunktion(error), fehler: true, data: null } : { fehlt: false, fehler: false, data: data as unknown };
    } catch {
      return { fehlt: false, fehler: true, data: null };
    }
  };

  // 1. Warnung: immer, unabhaengig vom Auftrag
  const ll = await rufe("euler_agentursuche_loeschlauf_ueberfaellig");
  if (ll.fehlt) return nichtEingerichtet;
  if (ll.fehler) meldung = meldung ?? "fehler";
  else {
    const l = deuteLoeschlauf(ll.data);
    if (l.art === "ok") p.warnung = l.warnung;
    else meldung = meldung ?? (l.art === "abgelehnt" ? l.meldung : "fehler");
  }

  // 2. Zugangsstand: immer; fehlt die RPC oder ist die Antwort unlesbar -> "nicht abrufbar"
  let zugang: Zugang | null = null;
  let zugangAbrufbar = false;
  const za = await rufe("euler_agentursuche_zugang_ansicht");
  if (!za.fehler) {
    const z = deuteZugangAnsicht(za.data);
    if (z.art === "ok") { zugang = z.zugang; zugangAbrufbar = true; }
  }

  // 3. Auftrag (nur mit gueltiger UUID)
  if (istUuid(id)) {
    const r = await rufe("euler_agentursuche_ansicht", { p_id: id });
    if (r.fehlt) return nichtEingerichtet;
    if (r.fehler) meldung = "fehler";
    else {
      const e = deuteAntwort(r.data);
      if (e.art === "ok") {
        Object.assign(p, { auftrag: e.auftrag, trefferVerworfen: e.trefferVerworfen, wiederverwendet: eins(params.wv) === "1" });
        p.warnung = p.warnung || e.warnung;
        // Eine fehlende Meldung verdeckt weder eine Stoerung noch einen Abruffehler.
        if (e.zugang) {
          zugang = aktuellerZugang(zugang, e.zugang);
          zugangAbrufbar = true;
        }
      } else meldung = e.art === "abgelehnt" ? e.meldung : "fehler";
    }
  }
  return <AgentursucheAnsicht {...p} zugang={zugang} zugangAbrufbar={zugangAbrufbar} meldung={meldung} />;
}
