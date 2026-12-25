// Agentursuche (Weg b) · Darstellung der Admin-Ansicht (ENTWURF 25.12.2026).
//
// Reine Server-Komponente ohne eigenen Zustand: sie bekommt das bereits gepruefte Ansichtsmodell
// (lib/euler/agentursuche-admin.ts) und gibt alles als Text aus. React maskiert jeden Text, es gibt
// kein dangerouslySetInnerHTML und keine Links aus Trefferdaten. Aus Treffern folgt keine Aktion:
// der einzige Knopf ist "Suche anfragen".

import type { CSSProperties, ReactNode } from "react";
import { BEREICHE, MELDUNG, STATUS_TEXT, TEXT, berlinZeit, type Auftrag, type Bereich, type Meldung, type Zugang } from "@/lib/euler/agentursuche-admin";

export type AnsichtProps = {
  zustand: "kein_zugriff" | "nicht_eingerichtet" | "bereit";
  warnung: boolean;
  meldung: Meldung | null;
  auftrag: Auftrag | null;
  // Zugangsstand: immer angezeigt; nicht abrufbar = Abfrage fehlt oder scheiterte (kein Ersatzwert)
  zugang: Zugang | null;
  zugangAbrufbar: boolean;
  trefferVerworfen: boolean;
  wiederverwendet: boolean;
  bereich: Bereich;
  action: (fd: FormData) => Promise<void>;
};

const S: Record<string, CSSProperties> = {
  main: { maxWidth: 760, overflowWrap: "anywhere", margin: "0 auto", padding: "24px 16px", fontFamily: "DM, system-ui, sans-serif", lineHeight: 1.45 },
  box: { border: "1px solid rgba(127,127,127,.35)", borderRadius: 12, padding: "12px 14px", margin: "0 0 16px" },
  stoerung: { border: "2px solid #c0392b", background: "rgba(192,57,43,.10)", borderRadius: 12, padding: "12px 14px", margin: "0 0 16px" },
  hinweis: { border: "1px solid #b7950b", background: "rgba(183,149,11,.10)", borderRadius: 12, padding: "10px 14px", margin: "0 0 12px" },
  feld: { display: "block", width: "100%", minHeight: 44, padding: "0 12px", borderRadius: 10, border: "1px solid rgba(127,127,127,.5)", font: "inherit", boxSizing: "border-box" },
  knopf: { minHeight: 44, padding: "0 18px", borderRadius: 12, border: "1px solid currentColor", fontWeight: 600, font: "inherit" },
  dl: { display: "grid", gridTemplateColumns: "max-content minmax(0, 1fr)", gap: "4px 12px", margin: 0 },
};

function Rahmen({ children }: { children: ReactNode }) {
  return (
    <div data-zoe-surface="">
      <main style={S.main}>
        <h1 style={{ fontSize: 22, margin: "0 0 4px" }}>Agentursuche (Euler-Katalog)</h1>
        <p style={{ margin: "0 0 16px", opacity: 0.8 }}>Entwurf · Abfrage läuft nur über den Haupt-PC, nie direkt aus der Web-App.</p>
        {children}
      </main>
    </div>
  );
}

function ZugangBox({ zugang, abrufbar }: { zugang: Zugang | null; abrufbar: boolean }) {
  if (!abrufbar) {
    return <section style={S.box} data-zugang="nicht_abrufbar"><strong>{TEXT.zugangNichtAbrufbar}</strong></section>;
  }
  if (!zugang) {
    return <section style={S.box} data-zugang="keiner"><strong>{TEXT.keinZugang}</strong></section>;
  }
  const zeit = berlinZeit(zugang.zeit);
  const eingang = berlinZeit(zugang.eingang_at);
  const stoerung = zugang.zugang !== "bereit";
  return (
    <section style={stoerung ? S.stoerung : S.box} data-zugang={zugang.zugang} role={stoerung ? "alert" : undefined}>
      {stoerung && <p style={{ margin: "0 0 4px", fontWeight: 700 }}>Störung</p>}
      <p style={{ margin: "0 0 4px", fontWeight: 600 }}>
        {zugang.zugang === "halt" ? TEXT.halt : zugang.zugang === "kontingent_erschoepft" ? TEXT.kontingent : TEXT.bereit}
      </p>
      {stoerung && zugang.grund && <p style={{ margin: "0 0 4px" }}>Grund: <code>{zugang.grund}</code></p>}
      <p style={{ margin: 0, fontSize: 14 }}>
        {zeit ? <>Beobachtet {zeit} (Uhrzeit des Haupt-PC)</> : <>Beobachtungszeit fehlt</>}
        {eingang && <> · eingegangen {eingang}</>}
      </p>
    </section>
  );
}

function AuftragBox({ auftrag, verworfen, wiederverwendet }: { auftrag: Auftrag; verworfen: boolean; wiederverwendet: boolean }) {
  // Die Anzeige verwirft z. B. rein unsichtbare Namen aus aelteren
  // Antworten. Ohne lesbare Treffer ist ein gemeldetes "ok" kein Erfolg.
  const unlesbar = auftrag.status === "ok" && auftrag.treffer.length === 0;
  const status = unlesbar ? "fehler" : auftrag.status;
  const messzeit = berlinZeit(auftrag.messzeit);
  const angefragt = berlinZeit(auftrag.angefragt_at);
  return (
    <section style={S.box} data-status={status}>
      <h2 style={{ fontSize: 18, margin: "0 0 8px" }}>Auftrag · Markt {auftrag.bereich}</h2>
      {wiederverwendet && !unlesbar && <p style={S.hinweis}>{TEXT.wiederverwendet}</p>}
      <dl style={S.dl}>
        <dt>Status</dt><dd style={{ margin: 0 }}>{STATUS_TEXT[status]}</dd>
        {auftrag.grund && <><dt>Grund</dt><dd style={{ margin: 0 }}><code>{auftrag.grund}</code></dd></>}
        <dt>Messzeit</dt><dd style={{ margin: 0 }}>{messzeit ?? "keine gültige Messzeit"}</dd>
        <dt>Angefragt</dt><dd style={{ margin: 0 }}>{angefragt ?? "unbekannt"}</dd>
      </dl>
      {(auftrag.status === "offen" || auftrag.status === "in_arbeit") && (
        <p style={{ margin: "10px 0 0" }}>
          <a href={`/portal/admin/agentursuche?id=${auftrag.id}`}>Stand neu laden</a>
        </p>
      )}
      {unlesbar && <p role="alert" style={S.stoerung}>Keine lesbaren Treffer in der Antwort. Das Suchergebnis lässt sich nicht beurteilen.</p>}
      {status === "ok" && (
        <div style={{ marginTop: 12 }}>
          <p style={S.hinweis}><strong>{TEXT.keinNachweis}</strong> {TEXT.katalog}</p>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {auftrag.treffer.map((t) => (
              <li key={t.agency_id}><code>{t.agency_id}</code> · {t.name}</li>
            ))}
          </ul>
          {auftrag.has_more === true && <p style={{ margin: "8px 0 0" }}>{TEXT.hasMore}</p>}
          {verworfen && <p style={{ margin: "8px 0 0" }}>Einzelne Treffer waren unlesbar und werden nicht angezeigt.</p>}
        </div>
      )}
      {auftrag.status === "leer" && (
        <div style={{ marginTop: 12 }}>
          <p style={S.hinweis}>{TEXT.leer}</p>
          {auftrag.has_more === true && <p style={{ margin: 0 }}>{TEXT.hasMore}</p>}
        </div>
      )}
    </section>
  );
}

export function AgentursucheAnsicht(p: AnsichtProps) {
  if (p.zustand === "kein_zugriff") {
    return <Rahmen><p>{MELDUNG.kein_zugriff}</p></Rahmen>;
  }
  if (p.zustand === "nicht_eingerichtet") {
    return (
      <Rahmen>
        <section style={S.box}>
          <strong>{TEXT.nichtEingerichtet}</strong>
          <p style={{ margin: "6px 0 0" }}>Die Datenbankfunktionen fehlen noch. Es werden keine Anfragen angenommen.</p>
        </section>
      </Rahmen>
    );
  }
  // Knopf nur aktiv, solange kein Halt und kein erschoepftes Kontingent bekannt ist
  const gestoppt = p.zugang?.zugang === "halt" || p.zugang?.zugang === "kontingent_erschoepft";
  return (
    <Rahmen>
      {p.warnung && (
        <section style={S.stoerung} role="alert" data-warnung="loeschlauf_ueberfaellig">
          <strong>{TEXT.warnung}</strong>
        </section>
      )}
      {p.meldung && <p style={S.hinweis} data-meldung={p.meldung}>{MELDUNG[p.meldung]}</p>}
      <form action={p.action} style={{ ...S.box, display: "grid", gap: 10 }}>
        <label>
          Suchtext (Agenturbezeichnung, 3 bis 128 Zeichen)
          {/* HTML-Laengenlimits wuerden ein Zeichen ausserhalb der BMP doppelt zaehlen. Das pattern (Browser: v-Flag,
              zaehlt Codepoints) folgt der gemeinsamen Regel (lib/euler/agentursuche-zeichen.ts): nur U+0020 am Rand,
              3..128 Zeichen, keine Steuerzeichen (C0, DEL, C1). Es laesst eher zu wenig zu; massgeblich ist der Server.
              Randleerzeichen hoechstens 64 je Seite, damit das Rohlimit des Servers (4096) nie erreicht wird (Codex P3). */}
          <input name="query" required pattern=" {0,64}[^\x00-\x20\x7F-\x9F][^\x00-\x1F\x7F-\x9F]{1,126}[^\x00-\x20\x7F-\x9F] {0,64}"
            title="3 bis 128 Zeichen ohne Steuerzeichen; Leerzeichen am Rand werden entfernt"
            autoComplete="off" style={S.feld} />
        </label>
        <label>
          Markt
          <select name="bereich" defaultValue={p.bereich} style={S.feld}>
            {BEREICHE.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <div>
          <button type="submit" disabled={gestoppt} style={S.knopf}>Suche anfragen</button>
          {gestoppt && <span style={{ marginLeft: 10 }}>Gesperrt, solange der Haupt-PC eine Störung meldet.</span>}
        </div>
      </form>
      <ZugangBox zugang={p.zugang} abrufbar={p.zugangAbrufbar} />
      {p.auftrag && <AuftragBox auftrag={p.auftrag} verworfen={p.trefferVerworfen} wiederverwendet={p.wiederverwendet} />}
    </Rahmen>
  );
}
