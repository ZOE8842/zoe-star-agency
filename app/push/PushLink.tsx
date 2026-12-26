"use client";

// Push 1.2 · Formular des persönlichen Wochenlinks (Aufbau nach ZOE-Push-1.2.html).
// Linkkennung aus dem #-Teil. Ohne Kennung oder mit #vorschau: reine Formularvorschau ohne Empfänger,
// Senden deaktiviert. Bestätigung erst nach echter Speicherung (Antwort des Servers).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

// Einziger Weg zum Server: /api/push-link (Portalpause lässt nur diesen Pfad zu)
async function api(body: Record<string, unknown>) {
  try {
    const r = await fetch("/api/push-link", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), cache: "no-store", referrerPolicy: "no-referrer" });
    return await r.json();
  } catch {
    return { ok: false, reason: "failed" };
  }
}
const KEY = "zoe.push.k";
import { PUSH_TEXT, type PushLang } from "@/lib/push/texts";
import { pushDates } from "@/lib/push/dates";
import { liveWindow, slotsOk, type Decision, type Slots } from "@/lib/push/rules";
import { pushDeadline, testWeek } from "@/lib/push/time";
import { PushFields } from "@/components/planung/PushFields";

type State =
  | { kind: "loading" }
  | { kind: "error"; reason: string }
  | { kind: "ready"; preview: boolean; test: boolean; weekStart: string; open: boolean; lateNow: boolean; handle: string | null;
      language: PushLang; decision: Decision | null; slots: Slots | null; version: number };

const EMPTY: Slots = ["", "", "", "", ""];
const toLang = (l: string | undefined): PushLang => (l === "FR" || l === "TR" ? l : "DE");

export function PushLink() {
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [lang, setLang] = useState<PushLang>("DE");
  const [theme, setTheme] = useState<"white" | "black">("black");
  const [times, setTimes] = useState<Slots>(EMPTY);
  const [skip, setSkip] = useState(false);
  const [step, setStep] = useState<"edit" | "check" | "saved">("edit");
  const [warn, setWarn] = useState("");
  const [busy, setBusy] = useState(false);
  const current = useRef<string | null>(null);
  const seq = useRef(0); // Codex P2: jede Anfrage hat eine Nummer, nur die neueste darf den Zustand setzen

  const load = useCallback(async (t: string | null) => {
    if (!t || t === "vorschau") {
      const weekStart = testWeek(new Date());
      setState({ kind: "ready", preview: true, test: false, weekStart, open: new Date() < pushDeadline(weekStart),
        lateNow: false, handle: null, language: "DE", decision: null, slots: null, version: 0 });
      return;
    }
    const my = ++seq.current;
    setState({ kind: "loading" });
    const r = await api({ op: "get", token: t });
    if (my !== seq.current || current.current !== t) return;
    if (!r.ok) return setState({ kind: "error", reason: r.reason });
    if (typeof r.handle !== "string" || !r.handle.trim()) return setState({ kind: "error", reason: "invalid" });
    setState({ kind: "ready", preview: false, test: r.test, weekStart: r.weekStart, open: r.open, lateNow: r.lateNow,
      handle: r.handle, language: toLang(r.language), decision: r.decision, slots: r.slots, version: r.version });
    setLang(toLang(r.language));
    setTimes(r.slots ?? EMPTY);
    setSkip(r.decision === "no_push");
    setStep(r.decision ? "saved" : "edit");
  }, []);

  useEffect(() => {
    try { if (localStorage.getItem("zoe.color.v1") === "white") setTheme("white"); } catch {}
    const read = () => {
      // Nur ein Reload des konkreten Verlaufseintrags darf denselben Link wiederherstellen.
      // Ein neuer Besuch von /push ist eine Vorschau, auch im selben Tab.
      let t: string | null = null;
      const fragment = location.hash.slice(1);
      try { t = decodeURIComponent(fragment) || null; } catch { t = "!"; }
      const stateKey = history.state?.zoePushEntry;
      if (t && t !== "vorschau") {
        const entry = crypto.randomUUID();
        try { sessionStorage.setItem(KEY, JSON.stringify({ entry, t })); } catch {}
        history.replaceState({ ...history.state, zoePushEntry: entry }, "", location.pathname);
      } else if (!fragment && typeof stateKey === "string") {
        // Gewollt: Neuladen oder Zurück auf GENAU diesen Verlaufseintrag (der mit dem Link geöffnet wurde) zeigt denselben
        // Empfänger. Ein neuer Aufruf von /push hat keinen Eintrag -> Vorschau (Codex-Hinweis 1.9.4 geprüft, kein Fehler).
        try {
          const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
          if (saved?.entry === stateKey && typeof saved.t === "string") t = saved.t;
        } catch {}
      } else {
        try { sessionStorage.removeItem(KEY); } catch {}
      }
      setBusy(false);
      current.current = t;
      setToken(t); setStep("edit"); setWarn(""); setTimes(EMPTY); setSkip(false);
      void load(t);
    };
    read();
    // anderer Link im selben Tab (nur #-Teil geändert): neu laden statt alten Stand zeigen
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [load]);

  const T = PUSH_TEXT[lang];
  const t = T.t, g = T.g;
  const dates = useMemo(() => (state.kind === "ready" ? pushDates(state.weekStart, lang) : null), [state, lang]);
  const dayNames = t[6].split(",");

  const win = (v: string, i: number) => {
    const w = liveWindow(v, i);
    const dn = (d: number) => g[17 + ((d + 2 + 7) % 7)];
    return `${g[12]} · ${dn(w.fromDay)} ${w.from} – ${w.toDay === w.fromDay ? "" : dn(w.toDay) + " "}${w.to}`;
  };
  const setTheme2 = (v: "white" | "black") => { setTheme(v); try { localStorage.setItem("zoe.color.v1", v); } catch {} };

  async function send() {
    if (state.kind !== "ready" || state.preview || !state.handle || !token || current.current !== token || busy || !state.open || step !== "check") return;
    const decision: Decision = skip ? "no_push" : "times";
    const slots: Slots = skip ? EMPTY : times;
    setBusy(true);
    const sent = token, my = ++seq.current;
    const r = await api({ op: "save", token, decision, slots, version: state.version });
    // Codex P2 (1.9.4): eine veraltete Antwort (Link inzwischen gewechselt) darf die Sperre des neuen Links nicht lösen
    if (my !== seq.current || current.current !== sent) return;
    setBusy(false);
    if (r.ok) {
      setState({ ...state, decision: r.decision, slots: r.slots, version: r.version });
      setStep("saved");
      return;
    }
    if (r.reason === "already_submitted" || r.reason === "conflict") { await load(token); if (current.current !== sent) return; setWarn(T.already); return; }
    setWarn(r.reason === "closed" ? T.closed : r.reason === "invalid" ? T.invalid : r.reason === "bad_slots" ? t[13]
      : r.reason === "not_connected" ? T.notConnected : T.failed);
    if (r.reason === "closed") await load(token);
  }

  function check(e: React.FormEvent) {
    e.preventDefault();
    if (!slotsOk(skip ? "no_push" : "times", skip ? EMPTY : times)) { setWarn(t[13]); return; }
    setWarn(""); setStep("check");
  }

  const summary = (dec: Decision | null, sl: Slots | null) =>
    dec === "no_push" ? T.savedSkip
      : (sl ?? EMPTY).map((v, i) => (v ? `${dayNames[i]} ${dates?.dayDate(i)} · ${g[16]} ${v}\n${win(v, i)}` : "")).filter(Boolean).join("\n\n");

  const copy = {
    DE: ["Nur Vorschau. Kein Account zugeordnet. Hier wird nichts gespeichert.", "Deine Antwort gilt für", "Falscher Account? Abbrechen", "Bitte fordere im privaten Agentur-Chat deinen eigenen Link an."],
    FR: ["Aperçu sans compte associé. Rien ne sera enregistré.", "Ta réponse concerne", "Mauvais compte ? Annuler", "Demande ton lien personnel en privé à l’agence."],
    TR: ["Önizleme. Bir hesap seçili değil. Hiçbir şey kaydedilmez.", "Yanıtın bu hesap için geçerli", "Yanlış hesap mı? İptal et", "Ajanstan özel mesajla kendi bağlantını iste."],
  }[lang];
  function cancelLink() {
    if (busy) return;
    ++seq.current;
    current.current = null;
    setToken(null);
    try { sessionStorage.removeItem(KEY); } catch {}
    history.replaceState({ ...history.state, zoePushEntry: null }, "", location.pathname);
    setState({ kind: "error", reason: "wrong_account" });
    setTimes(EMPTY); setSkip(false); setWarn("");
  }
  const account = state.kind === "ready" && dates && (
    <div data-push-account="" style={{ overflowWrap: "anywhere", marginBottom: 12 }}>
      <strong>{state.preview ? copy[0] : <>{copy[1]} <bdi dir="ltr">@{state.handle}</bdi> · {dates.range}</>}</strong>
      {!state.preview && <button className="all" type="button" disabled={busy} onClick={cancelLink}
        style={{ minHeight: 44, whiteSpace: "normal" }}>{copy[2]}</button>}
    </div>
  );
  const market = "DE";
  return (
    <div className="zp" data-zoe-theme={theme} data-zoe-market={market}>
      <div className="line" />
      <header>
        <div className="row">
          {/* Original-Logo, unverändert (brand/zoe-de.webp aus ZOE-Update-1.1) */}
          <img className="zoe-brand" src="/brand/zoe-de.webp" alt="ZOE Star Agency" width={60} height={60} />
          <div className="mark">{T.agency}</div>
        </div>
        <div className="row">
          <div className="switch" aria-label="Design">
            <button type="button" aria-pressed={theme === "white"} onClick={() => setTheme2("white")}>{t[19]}</button>
            <button type="button" aria-pressed={theme === "black"} onClick={() => setTheme2("black")}>{t[20]}</button>
          </div>
        </div>
      </header>
      <main>
        <div className="bar">
          <span>{state.kind === "ready" && state.preview ? t[0] : state.kind === "ready" && state.test ? T.test : state.kind === "ready" && state.handle ? "@" + state.handle : ""}</span>
          <select aria-label="Sprache" value={lang} onChange={(e) => setLang(toLang(e.target.value))}>
            <option value="DE">Deutsch</option><option value="FR">Français</option><option value="TR">Türkçe</option>
          </select>
        </div>

        {state.kind === "loading" && <div className="card"><p>{T.loading}</p></div>}
        {state.kind === "error" && (
          <div className="card">
            <h2>{state.reason === "market_locked" ? "ZOE Star France" : T.checkTitle}</h2>
            <p>{state.reason === "wrong_account" ? copy[3] : state.reason === "market_locked" ? t[16] : state.reason === "not_connected" || state.reason === "failed" ? T.notConnected : T.invalid}</p>
          </div>
        )}

        {state.kind === "ready" && dates && (
          <div className="grid">
            <section>
              <span className="date">{dates.range}</span>
              <h1>{t[2]}</h1>
              <p>{t[3]}</p>
              <p className="start"><strong>{g[6]}</strong>{g[7]}</p>
              <details><summary>{g[8]}</summary><p>{g[9]}</p><p>{g[10]}</p></details>
              <div className="hint"><small>{g[14]}</small><strong>{dates.deadlineTitle}</strong>{dates.deadlineText}</div>
              {step === "edit" && <a className="jump" href="#slots" onClick={(e) => { e.preventDefault(); document.getElementById("slots")?.scrollIntoView(); }}>{g[4]} ↓</a>}
            </section>

            {step === "saved" && !state.preview ? (
              <section className="card" aria-live="polite">
                <h2>{T.savedTitle}</h2>
                <p className="summary">{summary(state.decision, state.slots)}</p>
                <p>{T.savedNote}</p>
                {warn && <p className="warn" role="alert">{warn}</p>}
              </section>
            ) : step === "check" ? (
              <section className="card" aria-live="polite">
                <h2>{T.checkTitle}</h2>
                {account}
                <p className="summary">{summary(skip ? "no_push" : "times", skip ? EMPTY : times)}</p>
                <p className="warn">{T.final}</p>
                {state.lateNow && state.open && <p className="warn">{T.late}</p>}
                <p className="warn" role="alert">{warn}</p>
                <button type="button" className="submit" disabled={busy || state.preview || !state.open} onClick={send}>
                  {busy ? T.saving : skip ? T.saveSkip : T.save}
                </button>
                {state.preview && <p className="note">{t[15]}</p>}
                <button type="button" className="all" onClick={() => setStep("edit")}>{t[12]}</button>
              </section>
            ) : (
              <form id="slots" className="card" onSubmit={check}>
                {account}
                {!state.open && !state.preview && <p className="warn">{T.closed}</p>}
                {/* Push 26.12.: nur der Eintrag über den Link zählt (bisher nur DE) */}
                {"linkOnly" in T && <p className="note">{T.linkOnly}</p>}
                {/* 1.3: gemeinsame Eingabe (components/planung/PushFields). Kontrollierter Wert = eigene Antwort aus 0070;
                    gespeichert wird nur über /api/push-link, keine zweite Speicherung. */}
                <PushFields language={lang} dates={dates.days} value={{ times, skip }}
                  disabled={!state.open && !state.preview}
                  change={(n) => { setTimes(n.times as Slots); setSkip(n.skip); setWarn(""); }} />
                <p className="warn" role="alert">{warn}</p>
                <button className="submit" disabled={!state.open && !state.preview}>{t[11]}</button>
                {state.preview && <p className="note">{t[15]}</p>}
              </form>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
