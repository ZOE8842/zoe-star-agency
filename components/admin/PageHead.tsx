import Link from "next/link";

// B3 (AUFTEILUNG-2212): gemeinsamer Seitenkopf der klassischen Adminseiten.
// Statt der reinen Zeile "Admin · Bereich" steht ein Pfad "Admin › Bereich" wie in der ZOE-Oberflaeche.
// "Admin" fuehrt zur Adminuebersicht zurueck; auf schmalen Geraeten ist die Flaeche mindestens 44 px hoch.
// Gestaltung bleibt beim bisherigen Eyebrow-Stil (gleiche Farben, gleiche Schrift).
export function PageHead({ section, className = "" }: { section: string; className?: string }) {
  return (
    <nav aria-label="Pfad" className={`eyebrow ${className}`.trim()}>
      <Link href="/portal/admin" className="inline-flex min-h-[44px] items-center hover:text-champagne md:min-h-0">
        Admin
      </Link>
      <span aria-hidden="true"> › </span>
      <span aria-current="page">{section}</span>
    </nav>
  );
}
