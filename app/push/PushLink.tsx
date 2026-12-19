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
      // Kennung aus dem #-Teil übernehmen und sofort aus der Adresse entfernen (kein Verlauf, keine Telemetrie).
      // Für Neuladen bleibt sie nur in diesem Tab (sessionStorage).
      let t = decodeURIComponent(location.hash.replace(/^#/, "")) || null;
      if (t && t !== "vorschau") {
        try { sessionStorage.setItem(KEY, t); } catch {}
        history.replaceState(null, "", location.pathname);
      } else if (!t) {
        try { t = sessionStorage.getItem(KEY); } catch {}
      }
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
    if (state.kind !== "ready" || state.preview || !token) return;
    const decision: Decision = skip ? "no_push" : "times";
    const slots: Slots = skip ? EMPTY : times;
    setBusy(true);
    const sent = token, my = ++seq.current;
    const r = await api({ op: "save", token, decision, slots, version: state.version });
    setBusy(false);
    if (my !== seq.current || current.current !== sent) return;
    if (r.ok) {
      setState({ ...state, decision: r.decision, slots: r.slots, version: r.version });
      setStep("saved");
      return;
    }
    if (r.reason === "conflict") { await load(token); if (current.current !== sent) return; setStep("edit"); setWarn(T.conflict); return; }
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
            <p>{state.reason === "market_locked" ? t[16] : state.reason === "not_connected" || state.reason === "failed" ? T.notConnected : T.invalid}</p>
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
              <a className="jump" href="#slots" onClick={(e) => { e.preventDefault(); document.getElementById("slots")?.scrollIntoView(); }}>{g[4]} ↓</a>
            </section>

            {step === "saved" && !state.preview ? (
              <section className="card" aria-live="polite">
                <h2>{T.savedTitle}</h2>
                <p className="summary">{summary(state.decision, state.slots)}</p>
                <p>{state.open ? T.savedNote : T.closed}</p>
                {state.open && <button type="button" className="submit" onClick={() => { setStep("edit"); setWarn(""); }}>{T.edit}</button>}
              </section>
            ) : step === "check" ? (
              <section className="card" aria-live="polite">
                <h2>{T.checkTitle}</h2>
                <p className="summary">{summary(skip ? "no_push" : "times", skip ? EMPTY : times)}</p>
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
                <h2>{t[7]}</h2>
                <small>{t[8]}</small>
                <p className="intro">{g[5]} {g[11]}</p>
                {!state.open && !state.preview && <p className="warn">{T.closed}</p>}
                <div>
                  {dayNames.map((d, i) => (
                    <div className="time" key={i}>
                      <div>
                        <label htmlFor={"d" + i}><b>{d}</b> {dates.dayDate(i)}</label>
                        <div className="action">
                          <input id={"d" + i} type="time" value={times[i]} disabled={skip || (!state.open && !state.preview)}
                            aria-describedby={"win" + i}
                            onChange={(e) => { const n = [...times] as Slots; n[i] = e.target.value; setTimes(n); setWarn(""); }} />
                          <button type="button" aria-label={d + " · " + t[18]} disabled={skip}
                            onClick={() => { const n = [...times] as Slots; n[i] = ""; setTimes(n); }}>×</button>
                        </div>
                      </div>
                      <div className="window" id={"win" + i} aria-live="polite">{times[i] && !skip ? win(times[i], i) : ""}</div>
                    </div>
                  ))}
                </div>
                <button type="button" className="all" disabled={skip || !times.some(Boolean)}
                  onClick={() => { const v = times.find(Boolean); if (v) setTimes(times.map((s) => s || v) as Slots); }}>{t[9]}</button>
                <label className="skip"><input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} />{t[10]}</label>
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
