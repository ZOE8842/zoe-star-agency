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
import { AgentursucheAnsicht, type AnsichtProps } from "./AgentursucheAnsicht";
import { anfragenAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ZOE · Agentursuche", robots: { index: false, follow: false } };

type Params = Record<string, string | string[] | undefined>;
const eins = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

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
        // Zugang aus der Ansicht nur, wenn die eigene Zugangsabfrage nichts liefern konnte (gleiche Quelle, Tabelle
        // euler_agentursuche_zugang) UND die Ansicht einen gueltigen, gedeuteten Zugang liefert. null ueberdeckt
        // den Fehlerzustand nie (Codex P2 zu 6cd5f87): dann bleibt "Zugangsstand nicht abrufbar".
        if (!zugangAbrufbar && e.zugang) { zugang = e.zugang; zugangAbrufbar = true; }
      } else meldung = e.art === "abgelehnt" ? e.meldung : "fehler";
    }
  }
  return <AgentursucheAnsicht {...p} zugang={zugang} zugangAbrufbar={zugangAbrufbar} meldung={meldung} />;
}
