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

// Schriften lokal im Repo (app/fonts, Lizenz OFL dort beigelegt) statt next/font/google: kein Build hängt mehr
// von einem Abruf bei Google ab (Builds 99 um 10:46 und 10:51 scheiterten daran). Quelle: google/fonts (OFL),
// gleiche Achsen wie der bisherige Abruf (Inter wght 300–700, opsz 14; Playfair wght 400–900, normal und kursiv),
// gleiche Schriftsysteme (Latein, Latein erweitert, Kyrillisch, Griechisch, Vietnamesisch), gleiche Variablen und display.
const inter = localFont({
  src: [{ path: "./fonts/Inter-Variable.woff2", weight: "300 700", style: "normal" }],
  variable: "--font-inter",
  display: "swap",
  adjustFontFallback: "Arial",
});

const playfair = localFont({
  src: [
    { path: "./fonts/PlayfairDisplay-Variable.woff2", weight: "400 900", style: "normal" },
    { path: "./fonts/PlayfairDisplay-Italic-Variable.woff2", weight: "400 900", style: "italic" },
  ],
  variable: "--font-playfair",
  display: "swap",
  adjustFontFallback: "Times New Roman",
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
