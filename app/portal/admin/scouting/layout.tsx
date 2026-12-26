// Komplettcheck 97 S1: Scouting und Supporter-Liste werden aus der ZOE-App geöffnet und übernehmen
// deren Hell/Dunkel-Wahl (zoe.color.v1). Nur Anzeige, keine Funktion ändert sich.
import type { ReactNode } from "react";
import { EARLY_SCRIPT, ZoeColorScope } from "@/components/zoe-ui/ZoeColorScope";

export default function ScoutingLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* frühes Setzen gegen Flackern; danach hält ZoeColorScope den App-Modus */}
      <script dangerouslySetInnerHTML={{ __html: EARLY_SCRIPT }} />
      <ZoeColorScope />
      {children}
    </>
  );
}
