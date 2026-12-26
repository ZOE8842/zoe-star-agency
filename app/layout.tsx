import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "@/styles/globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import { baseUrl } from "@/lib/seo/routes";
import { JsonLd, organizationSchema, websiteSchema } from "@/components/JsonLd";
import { PublicAnalyticsTracker } from "@/components/analytics/PublicAnalyticsTracker";
import { InstallHint } from "@/components/install/InstallHint";
import { PushSetup } from "@/components/pwa/PushSetup";
import { PermissionHint } from "@/components/pwa/PermissionHint";
import { BadgeSync } from "@/components/pwa/BadgeSync";
import { createClient } from "@/lib/supabase/server";
import { getEffectiveLocale } from "@/lib/i18n";
import { RTL_LOCALES } from "@/lib/i18n/config";

// Schriften lokal im Repo (app/fonts) statt next/font/google: kein Build hängt mehr von einem Abruf bei Google ab
// (Builds 99 um 10:46 und 10:51 scheiterten daran). Quelle: google/fonts, Lizenz SIL OFL 1.1 (Texte unter
// public/fonts/*-OFL.txt, verlinkt im Impressum). Codex out71: die Originaldateien VOLLSTÄNDIG und unverändert
// (kein Zuschneiden, keine Achsenbegrenzung, Namen unverändert), nur verlustfrei als woff2 verpackt.
// Bisheriges Aussehen bleibt: Gewichte per Deklaration auf 300–700 (Inter) bzw. 400–900 (Playfair) begrenzt,
// optische Größe von Inter fest auf 14 über font-optical-sizing: none (styles/globals.css).
// Ausweichschriften mit den alten Maßen aus next/font/google (Inter Fallback, Playfair Display Fallback, globals.css).
const inter = localFont({
  src: [{ path: "./fonts/InterVariable.woff2", weight: "300 700", style: "normal" }],
  variable: "--font-inter",
  display: "swap",
  // Codex out71: gleiche Zeichenbereiche wie bisher bei Google (unicode-range in der Deklaration, Datei unverändert):
  // Zeichen außerhalb (z. B. der Pfeil U+2192) kommen wie vorher aus der Ausweichschrift, das Aussehen bleibt gleich.
  declarations: [{ prop: "unicode-range", value: "U+100-2BA, U+102-103, U+110-111, U+128-129, U+131, U+152-153, U+168-169, U+1A0-1A1, U+1AF-1B0, U+1C80-1C8A, U+1D00-1DBF, U+1E00-1E9F, U+1EA0-1EF9, U+1EF2-1EFF, U+1F??, U+2000-206F, U+2020, U+20A0-20AB, U+20AB, U+20AC, U+20AD-20C0, U+20B4, U+2113, U+2116, U+2122, U+2191, U+2193, U+2212, U+2215, U+2BB-2BC, U+2BD-2C5, U+2C6, U+2C60-2C7F, U+2C7-2CC, U+2CE-2D7, U+2DA, U+2DC, U+2DD-2FF, U+2DE0-2DFF, U+300-301, U+301, U+303-304, U+304, U+308, U+308-309, U+323, U+329, U+370-377, U+37A-37F, U+384-38A, U+38C, U+38E-3A1, U+3A3-3FF, U+400-45F, U+460-52F, U+490-491, U+4B0-4B1, U+??, U+A640-A69F, U+A720-A7FF, U+FE2E-FE2F, U+FEFF, U+FFFD" }],
  fallback: ["Inter Fallback"],
  adjustFontFallback: false,
});

const playfair = localFont({
  src: [
    { path: "./fonts/PlayfairDisplayVariable.woff2", weight: "400 900", style: "normal" },
    { path: "./fonts/PlayfairDisplayItalicVariable.woff2", weight: "400 900", style: "italic" },
  ],
  variable: "--font-playfair",
  display: "swap",
  // Codex out71: nur Inter wird vorgeladen (Fließtext); Playfair lädt bei Bedarf
  preload: false,
  // Codex out71: gleiche Zeichenbereiche wie bisher bei Google (unicode-range in der Deklaration, Datei unverändert):
  // Zeichen außerhalb (z. B. der Pfeil U+2192) kommen wie vorher aus der Ausweichschrift, das Aussehen bleibt gleich.
  declarations: [{ prop: "unicode-range", value: "U+100-2BA, U+102-103, U+110-111, U+128-129, U+131, U+152-153, U+168-169, U+1A0-1A1, U+1AF-1B0, U+1D00-1DBF, U+1E00-1E9F, U+1EA0-1EF9, U+1EF2-1EFF, U+2000-206F, U+2020, U+20A0-20AB, U+20AB, U+20AC, U+20AD-20C0, U+2113, U+2116, U+2122, U+2191, U+2193, U+2212, U+2215, U+2BB-2BC, U+2BD-2C5, U+2C6, U+2C60-2C7F, U+2C7-2CC, U+2CE-2D7, U+2DA, U+2DC, U+2DD-2FF, U+300-301, U+301, U+303-304, U+304, U+308, U+308-309, U+323, U+329, U+400-45F, U+490-491, U+4B0-4B1, U+??, U+A720-A7FF, U+FEFF, U+FFFD" }],
  fallback: ["Playfair Display Fallback"],
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(baseUrl()),
  title: {
    default: "ZOE Star Agency · Premium Talent · Media · Entertainment",
    template: "%s · ZOE Star Agency",
  },
  description:
    "Premium Creator Talent Agency. ZOE Star Agency baut die nächste Generation von Creator-Marken — mit redaktioneller Präzision, Business-Tiefe und globalem Anspruch.",
  applicationName: "ZOE Star Agency",
  keywords: [
    "ZOE Star Agency",
    "TikTok Agency",
    "Creator Management",
    "Talent Agency",
    "Live Creator",
    "Deutschland",
  ],
  openGraph: {
    type: "website",
    locale: "de_DE",
    url: "/",
    siteName: "ZOE Star Agency",
    title: "ZOE Star Agency · Premium Talent · Media · Entertainment",
    description:
      "Premium Creator Talent Agency — multi-vertical brand für Talent, Media, Events und Studio.",
    images: [
      {
        url: "/brand/og-image.png",
        width: 1200,
        height: 630,
        alt: "ZOE Star Agency",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "ZOE Star Agency",
    description: "Premium Creator Talent Agency",
    images: ["/brand/og-image.png"],
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/app-icons/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/app-icons/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: "/app-icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "ZOE⭐",
    statusBarStyle: "black-translucent",
  },
  alternates: {
    canonical: "/",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // iPhone-Notch + Home-Indicator nutzen
  themeColor: [
    { media: "(prefers-color-scheme: dark)",  color: "#0A0A0A" },
    { media: "(prefers-color-scheme: light)", color: "#6B0F1A" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // i18n: lang + dir-Attribut basierend auf Effective-Locale.
  // - Eingeloggt: profiles.language
  // - Nicht eingeloggt: Cookie zoe_public_lang → Accept-Language → 'de'
  const locale = await getEffectiveLocale();
  const dir = RTL_LOCALES.has(locale) ? "rtl" : "ltr";

  // Login-Status fuer PWA-Push-Components (Subscribe + Badge + Permission-Hint
  // nur wenn eingeloggt; SW-Registration laeuft trotzdem global).
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  const loggedIn = !!user;

  return (
    <html lang={locale} dir={dir} className={`${inter.variable} ${playfair.variable}`} suppressHydrationWarning>
      <body className="bg-ink text-cream antialiased">
        <JsonLd data={[organizationSchema(), websiteSchema()]} />
        <PublicAnalyticsTracker />
        <PushSetup loggedIn={loggedIn} />
        {loggedIn && <PermissionHint loggedIn />}
        {loggedIn && <BadgeSync loggedIn />}
        <InstallHint />
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
