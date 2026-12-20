// /push · persönlicher Wochenlink für Push-Zeiten (Push 1.2).
// Das Geheimnis steht im #-Teil des Links (/push#…): Er wird nicht an den Server übertragen,
// erscheint nicht in Server-/Zugriffsprotokollen und nicht im Referrer. Öffnen speichert nichts.

import type { Metadata } from "next";
import { PushLink } from "./PushLink";

export const dynamic = "force-dynamic"; // Root-Layout liest die Sitzung; Seite selbst enthält keine Daten
export const metadata: Metadata = {
  title: "Push-Zeiten",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default function PushPage() {
  return (
    <>
      {/* eigenes Stylesheet nur für diese Seite (Vorlage ZOE-Push-1.2.html) */}
      <link rel="stylesheet" href="/push/push.css" precedence="default" />
      <PushLink />
    </>
  );
}
