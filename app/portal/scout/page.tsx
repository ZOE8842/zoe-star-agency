// Scout-Bereich (SCOUTRECHTE-0538, Vorgabe 9). Nur fuer freigegebene Scouts mit zweitem Faktor
// ausserhalb der Portalpause (requireScout). Die Seite liefert nur die Huelle; Daten kommen ueber
// die Server Actions in ./actions.ts, die die Pruefung erneut ausfuehren. ENTWURF: erst nutzbar,
// wenn 0089 eingespielt, Zugaenge vergeben und der zweite Faktor eingerichtet sind.

import { requireScout } from "@/lib/scout/zugang-server";
import { ZoeScout } from "@/components/zoe-ui/ZoeScout";

export const dynamic = "force-dynamic";

export default async function ScoutPage() {
  const { supabase } = await requireScout();
  // Startmarkt = erster zugewiesener Markt (die Datenbank entscheidet, nicht der Browser)
  const { data: de } = await supabase.rpc("portal_scout_markt_ok", { p_market: "DE" });
  return <ZoeScout market={de === true ? "DE" : "FR"} />;
}
