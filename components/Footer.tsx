import Link from "next/link";
import { Logo } from "./Logo";
import { loadPublicLocale } from "@/lib/i18n";
import { portalPaused } from "@/lib/portal-window";

const SOCIAL = {
  email: "info@zoe-star.de",
  tiktokMain: "https://www.tiktok.com/@zoe.star.agency",
  instagram: "https://www.instagram.com/starzagency_88",
};

export async function Footer() {
  const { t } = await loadPublicLocale();
  return (
    <footer className="bg-ink border-t border-champagne/10 mt-20 pt-12 pb-6 md:pt-14 md:pb-8">
      <div className="container-luxe">

        {/* Top: Logo + Quick-Links */}
        <div className="grid md:grid-cols-12 gap-8 md:gap-10 mb-10">
          {/* Brand */}
          <div className="md:col-span-4">
            <Link href="/" className="inline-block mb-4" aria-label="ZOE Star Agency">
              <Logo variant="horizontal" className="h-7" />
            </Link>
            <p className="text-cream/50 text-xs leading-relaxed max-w-xs">
              {t("footer.tagline")}
            </p>
            <p className="text-champagne/70 text-[10px] uppercase tracking-[0.28em] mt-4">
              {t("homepage.elite_club")}
            </p>
          </div>

          {/* Navigation */}
          <div className="md:col-span-3">
            <p className="eyebrow mb-4">{t("footer.col_agency")}</p>
            <ul className="space-y-2 text-cream/70 text-sm">
              {/* "Creator" zeigte bis 06.09.2026 auf /agency (Leistungsseite
                  ohne einen einzigen Creator). Seitdem hat jeder Bereich
                  seinen eigenen Eintrag. */}
              <li><Link href="/creator" className="hover:text-champagne transition-colors">{t("footer.nav_creator")}</Link></li>
              <li><Link href="/agency" className="hover:text-champagne transition-colors">{t("footer.nav_agency")}</Link></li>
              <li><Link href="/kooperationen" className="hover:text-champagne transition-colors">{t("footer.nav_koop")}</Link></li>
              <li><Link href="/about" className="hover:text-champagne transition-colors">{t("footer.nav_about")}</Link></li>
              <li><Link href="/join" className="hover:text-champagne transition-colors">{t("footer.nav_join")}</Link></li>
              <li><Link href="/contact" className="hover:text-champagne transition-colors">{t("footer.nav_contact")}</Link></li>
              {/* "FAQ" ist in beiden Sprachen gleich, daher ohne i18n-Key. */}
              <li><Link href="/faq" className="hover:text-champagne transition-colors">FAQ</Link></li>
            </ul>
          </div>

          {/* Social */}
          <div className="md:col-span-3">
            <p className="eyebrow mb-4">{t("footer.col_social")}</p>
            <ul className="space-y-2 text-cream/70 text-sm">
              <li>
                <a href={SOCIAL.tiktokMain} target="_blank" rel="noopener noreferrer" className="hover:text-champagne transition-colors">
                  TikTok
                </a>
              </li>
              <li>
                <a href={SOCIAL.instagram} target="_blank" rel="noopener noreferrer" className="hover:text-champagne transition-colors">
                  Instagram
                </a>
              </li>
              <li>
                <a href={`mailto:${SOCIAL.email}`} className="hover:text-champagne transition-colors">
                  {SOCIAL.email}
                </a>
              </li>
            </ul>
          </div>

          {/* Legal + Portal */}
          <div className="md:col-span-2">
            <p className="eyebrow mb-4">{t("footer.col_legal")}</p>
            <ul className="space-y-2 text-cream/70 text-sm">
              <li><Link href="/legal/impressum" className="hover:text-champagne transition-colors">Impressum</Link></li>
              <li><Link href="/legal/datenschutz" className="hover:text-champagne transition-colors">Datenschutz</Link></li>
              <li><Link href="/legal/agb" className="hover:text-champagne transition-colors">AGB</Link></li>
              {/* Waehrend der Portalpause (ZOE_ADMIN_ONLY) kein Portal-Link. */}
              {!portalPaused() && (
                <li><Link href="/portal/login" className="text-cream/45 hover:text-cream/70 transition-colors text-xs">Portal</Link></li>
              )}
            </ul>
          </div>
        </div>

        {/* Copyright */}
        <div className="border-t border-champagne/10 pt-5 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <p className="text-cream/35 text-[10px] uppercase tracking-[0.28em]">
            © {new Date().getFullYear()} ZOE⭐ Star Agency
          </p>
          <p className="text-cream/30 text-[10px] uppercase tracking-[0.28em]">
            {t("footer.copyright_sub")}
          </p>
        </div>
      </div>
    </footer>
  );
}
