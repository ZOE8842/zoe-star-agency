// /portal/admin/finanzen · ZOE Finanzen 1.6 (Agent 07 für Bereich 10, lokaler Einbau 20.12.2026).
//
// Zugriff: requireAdmin() (Sitzung, Rolle, Portalpause) UND portal_is_allowed_admin().
// Nur lesend über die Admin-Sitzung (RLS), nie Service-Role. Je Monat: Agenturumsatz (Ist),
// Bonus nach Topf, Backstage-Prognose getrennt, Beitrag je Creator. Fehlend = "–" mit Grund.

import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { hasLiveAccess } from "@/lib/live/access-once";
import { berlinDate } from "@/lib/push/time";
import { officialGap, pickMonth, shiftMonth, standAngabe, type Cell, type Total } from "@/lib/finanzen/core";
import { loadFinanceMonth } from "@/lib/finanzen/load";
import styles from "./finanzen.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ZOE · Finanzen", robots: { index: false, follow: false } };

const usd = (n: number) => n.toLocaleString("de-DE", { style: "currency", currency: "USD", minimumFractionDigits: 2 });
const monthLabel = (m: string) => new Date(m + "T12:00Z").toLocaleDateString("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });

function V({ c, money = true }: { c: Cell; money?: boolean }) {
  if (c.v === null) return <span className={styles.miss} title={c.why}>– <small>{c.why}</small></span>;
  return <span>{money ? usd(c.v) : c.v.toLocaleString("de-DE")}</span>;
}

function T({ label, t }: { label: string; t: Total }) {
  return (
    <div className={styles.metric}>
      <b>{t.sum === null ? "–" : usd(t.sum)}</b>
      <small>{label} · {t.known} belegt{t.missing ? `, ${t.missing} fehlen` : ""}</small>
    </div>
  );
}

export default async function FinanzenPage({ searchParams }: { searchParams: Promise<{ monat?: string }> }) {
  const { supabase } = await requireAdmin();
  if (!(await hasLiveAccess(supabase))) {
    return <main style={{ padding: 24, fontFamily: "system-ui, sans-serif" }}>Kein Zugriff. Dieses Konto ist nicht als Admin freigegeben.</main>;
  }
  const current = berlinDate(new Date()).slice(0, 8) + "01";
  const month = pickMonth((await searchParams).monat, current);
  const { data, creatorAt, monthlyAt, official, officialError } = await loadFinanceMonth(supabase, month, current);
  // Pruefauftrag 26.12.: Stand je Quelle statt eines gemeinsamen jüngsten Stempels
  const jetzt = Date.now();
  const standCreator = standAngabe(creatorAt, jetzt);
  const standMonat = standAngabe(monthlyAt, jetzt);
  const gap = officialGap(official, data.totals.agency.sum);
  const at = (s: string | null) => (s ? new Date(s).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" }) : "–");
  const prev = shiftMonth(month, -1), next = shiftMonth(month, 1);

  return (
    <div data-zoe-surface="">
    <main className={styles.panel}>
      <header className={styles.head}>
        <h1>Finanzen</h1>
        <nav aria-label="Monat">
          <Link href={`?monat=${prev.slice(0, 7)}`}>‹ {monthLabel(prev)}</Link>
          <strong>{monthLabel(month)}{data.running ? " (laufend)" : ""}</strong>
          {next <= current && <Link href={`?monat=${next.slice(0, 7)}`}>{monthLabel(next)} ›</Link>}
        </nav>
        <small>
          Nur Ist-Werte aus Backstage · Prognose getrennt
          <br />Creator-Werte {standCreator.text}{standCreator.veraltet && <strong> · veraltet</strong>}
          {" "}· Monatswerte {standMonat.text}{standMonat.veraltet && <strong> · veraltet</strong>}
          <br />Markt: alle Creator (nicht nach Flagge getrennt; {data.market.why})
        </small>
      </header>

      <section className={styles.metrics} aria-label="Summen">
        <T label="Agenturanteil (Backstage-Bonus, Ist)" t={data.totals.agency} />
        <T label="Topf Aktivität" t={data.totals.activity} />
        <T label="Topf Stufe" t={data.totals.tier} />
        <T label="Topf Inkrementell" t={data.totals.incremental} />
        <T label="Prognose Backstage (kein Ist)" t={data.totals.forecast} />
      </section>
      {data.notes.map((n) => <p key={n} className={styles.note}>{n}</p>)}

      <section aria-label="Offizieller Stand Backstage">
        {/* R2: Creator-Erlös getrennt vom Agenturanteil; es gibt dafür keine Quelle */}
        <p className={styles.note}>Creator-Erlös: – ({data.creatorRevenue.why})</p>
        {/* R2: Summen je Marktangabe aus Backstage-Meta; ohne Angabe wird kein Markt angenommen */}
        <div className={styles.metrics} aria-label="Summe je Marktangabe">
          {data.byMarket.map((m) => (
            <div key={m.market ?? "ohne"} className={styles.metric}>
              <b>{m.agency.sum === null ? "–" : usd(m.agency.sum)}</b>
              <small>Creator-Summe {m.market ?? "ohne Marktangabe"} · {m.agency.known} belegt{m.agency.missing ? `, ${m.agency.missing} fehlen` : ""}</small>
              <small>Stufe {m.tier.sum === null ? "–" : usd(m.tier.sum)} · Aktivität {m.activity.sum === null ? "–" : usd(m.activity.sum)} · Inkrementell {m.incremental.sum === null ? "–" : usd(m.incremental.sum)}</small>
            </div>
          ))}
        </div>
        <h2 className={styles.h2}>Offizieller Agenturstand (Backstage)</h2>
        {official.length === 0 ? (
          <p className={styles.note}>– {officialError ? "Backstage-Übersicht nicht lesbar" : "kein offizieller Stand für diesen Monat in der Datenbank"}</p>
        ) : (
          <div className={styles.metrics}>
            {official.map((o) => (
              <div key={o.region} className={styles.metric}>
                <b>{o.bonus === null ? "–" : usd(o.bonus)}</b>
                <small>Markt {o.region} · Stand {at(o.updateAt)}</small>
                <small>
                  Stufe {o.pots.stufen === null ? "–" : usd(o.pots.stufen)} · Aktivität {o.pots.aktivitaet === null ? "–" : usd(o.pots.aktivitaet)} ·
                  Inkrementell {o.pots.inkrementell === null ? "–" : usd(o.pots.inkrementell)} · Regional {o.pots.regional === null ? "–" : usd(o.pots.regional)}
                </small>
                <small>Prognose (kein Ist) {o.prognose === null ? "–" : usd(o.prognose)}</small>
              </div>
            ))}
          </div>
        )}
        <p className={styles.note}>
          {/* ChatGPT 0200 Punkt 3: Abgleichsabweichung, kein belegter Verlust */}
          Abgleichsabweichung (kein Verlust), offiziell minus Summe je Creator: {gap.v === null ? "– (" + gap.why + ")" : usd(gap.v)}
        </p>
        <p className={styles.note}>Mögliche Ursachen: anderer Stichtag der Creator-Werte, regionaler Topf ohne Creator-Zuordnung. Keine Verteilung auf Creator.</p>
      </section>

      {data.creators.length === 0 ? (
        <p>Für {monthLabel(month)} liegen keine Umsatz- oder Monatswerte vor.</p>
      ) : (
        <ol className={styles.list} aria-label="Beitrag je Creator">
          {data.creators.map((c) => (
            <li key={c.handle}>
              <div className={styles.who}>
                <b>@{c.handle}</b> <small>{c.market ?? "Markt –"}</small>
                <span>{c.share === null ? "–" : c.share.toLocaleString("de-DE") + " %"}</span>
              </div>
              <dl>
                <div><dt>Agenturanteil (Ist)</dt><dd><V c={c.agency} />{c.agencySource === "toepfe" && <small> (Summe der Töpfe)</small>}</dd></div>
                <div><dt>Aktivität</dt><dd><V c={c.activity} /></dd></div>
                <div><dt>Stufe</dt><dd><V c={c.tier} /></dd></div>
                <div><dt>Inkrementell</dt><dd><V c={c.incremental} /></dd></div>
                <div><dt>Prognose</dt><dd><V c={c.forecast} /></dd></div>
                <div><dt>Diamanten</dt><dd><V c={c.diamonds} money={false} /></dd></div>
                <div><dt>Gültige Tage</dt><dd><V c={c.days} money={false} /></dd></div>
              </dl>
            </li>
          ))}
        </ol>
      )}
    </main>
    </div>
  );
}
