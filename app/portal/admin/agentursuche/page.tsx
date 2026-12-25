// /portal/admin/agentursuche · Admin-Ansicht der Euler-Agentursuche (Weg b, ENTWURF 25.12.2026).
//
// Zugriff: requireAdmin() (Sitzung, Rolle, Portalpause) UND portal_is_allowed_admin(), wie Planung/Events.
// Daten nur ueber die Admin-RPCs aus supabase/entwurf/0090 (NICHT eingespielt) mit dem Sitzungs-Client:
//   * mit ?id=<uuid>: euler_agentursuche_ansicht(p_id)   -> Auftrag, Warnung, Zugang
//   * ohne id:        euler_agentursuche_loeschlauf_ueberfaellig() -> nur die Warnung (liest, aendert nichts)
// Fehlt 0090 (Funktion unbekannt): "Agentursuche ist noch nicht eingerichtet", kein Rohfehler.
// Bewusst ohne Menueeintrag, solange 0090 nicht eingespielt und der Schalter AUS ist.

import { cookies } from "next/headers";
import type { Metadata } from "next";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/access-once";
import { deuteAntwort, deuteLoeschlauf, fehltFunktion, istMeldung, istUuid, type Bereich, type Meldung } from "@/lib/euler/agentursuche-admin";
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
    zustand: "bereit", warnung: false, meldung: null, auftrag: null, zugang: null, zugangGeladen: false,
    trefferVerworfen: false, wiederverwendet: false, bereich: (region === "FR" ? "FR" : "DE") as Bereich, action: anfragenAction,
  };
  if (!(await hasLiveAccess(supabase))) return <AgentursucheAnsicht {...basis} zustand="kein_zugriff" />;

  const m = eins(params.meldung);
  // "nicht_eingerichtet" aus der Adresse zaehlt nicht: das entscheidet allein der RPC-Aufruf unten
  let meldung: Meldung | null = istMeldung(m) && m !== "nicht_eingerichtet" ? m : null;
  const id = eins(params.id);
  const p: AnsichtProps = { ...basis };

  try {
    if (istUuid(id)) {
      const { data, error } = await supabase.rpc("euler_agentursuche_ansicht", { p_id: id });
      if (error) {
        if (fehltFunktion(error)) return <AgentursucheAnsicht {...basis} zustand="nicht_eingerichtet" />;
        meldung = "fehler";
      } else {
        const e = deuteAntwort(data);
        if (e.art === "ok") {
          Object.assign(p, { auftrag: e.auftrag, zugang: e.zugang, zugangGeladen: true, warnung: e.warnung,
            trefferVerworfen: e.trefferVerworfen, wiederverwendet: eins(params.wv) === "1" });
        } else meldung = e.art === "abgelehnt" ? e.meldung : "fehler";
      }
    } else {
      const { data, error } = await supabase.rpc("euler_agentursuche_loeschlauf_ueberfaellig");
      if (error) {
        if (fehltFunktion(error)) return <AgentursucheAnsicht {...basis} zustand="nicht_eingerichtet" />;
        meldung = meldung ?? "fehler";
      } else {
        const l = deuteLoeschlauf(data);
        if (l.art === "ok") p.warnung = l.warnung;
        else meldung = meldung ?? (l.art === "abgelehnt" ? l.meldung : "fehler");
      }
    }
  } catch {
    meldung = "fehler";
  }
  return <AgentursucheAnsicht {...p} meldung={meldung} />;
}
