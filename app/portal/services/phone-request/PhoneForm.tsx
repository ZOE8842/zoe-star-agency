"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { berlinInstants } from "@/lib/services/berlin-slot";
import { berlinDate } from "@/lib/push/time";
import { addDays } from "@/lib/push/rules";
import { submitPhoneRequest } from "./actions";
import {
  PHONE_CHANNELS,
  PHONE_CHANNEL_LABEL,
  PHONE_STATUS_LABEL,
  PHONE_STATUS_TONE,
  type PhoneChannel,
} from "@/lib/services/phone";

interface ProfileChannels {
  telegram_username: string | null;
  instagram_username: string | null;
  whatsapp_url: string | null;
}

interface HistoryRow {
  id: string;
  channel: string;
  contact_value: string;
  earliest_at: string;
  latest_at: string;
  status: string;
  note: string | null;
  created_at: string;
}

interface Props {
  channels: ProfileChannels;
  history: HistoryRow[];
}

function defaultISO(daysAhead: number, hour: number): string {
  return addDays(berlinDate(new Date()), daysAhead) + "T" + String(hour).padStart(2, "0") + ":00";
}

export function PhoneForm({ channels, history }: Props) {
  const router = useRouter();
  const id = useId();
  const [channel, setChannel] = useState<PhoneChannel | "">(() => {
    if (channels.telegram_username) return "telegram";
    if (channels.whatsapp_url) return "whatsapp";
    if (channels.instagram_username) return "instagram";
    return "";
  });
  const [contactValue, setContactValue] = useState(() => {
    if (channels.telegram_username) return `@${channels.telegram_username}`;
    if (channels.whatsapp_url) return channels.whatsapp_url;
    if (channels.instagram_username) return `@${channels.instagram_username}`;
    return "";
  });
  const [earliestLocal, setEarliestLocal] = useState(() => defaultISO(1, 14));
  const [latestLocal, setLatestLocal] = useState(() => defaultISO(1, 20));
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const onChannel = (next: PhoneChannel) => {
    if (channel === next) return;
    setError(null);
    setInfo(null);
    setChannel(next);
    if (next === "telegram" && channels.telegram_username)
      setContactValue(`@${channels.telegram_username}`);
    else if (next === "whatsapp" && channels.whatsapp_url)
      setContactValue(channels.whatsapp_url);
    else if (next === "instagram" && channels.instagram_username)
      setContactValue(`@${channels.instagram_username}`);
    else setContactValue("");
  };

  const missing = !channel ? "Bitte wähle zuerst einen Kontaktkanal."
    : !contactValue.trim() ? "Bitte gib an, wie wir dich erreichen können."
    : !earliestLocal || !latestLocal ? "Bitte gib Anfang und Ende des Zeitfensters an." : "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !channel || missing) return;
    setError(null);
    setInfo(null);
    const start = berlinInstants(earliestLocal);
    const end = berlinInstants(latestLocal);
    if (start.length !== 1 || end.length !== 1) return setError("Bitte gültige Berliner Zeiten wählen.");
    setSubmitting(true);
    try {
      const r = await submitPhoneRequest({
        channel,
        contact_value: contactValue,
        earliest_at: start[0],
        latest_at: end[0],
        note: note || undefined,
      });
      if (!r.ok) {
        setError(r.error || "Konnte nicht speichern.");
        return;
      }
      setInfo("Deine Gesprächsanfrage wurde gespeichert.");
      setNote("");
      router.refresh();
    } catch {
      setError("Speicherstand unklar. Bitte vor einem neuen Versuch den Verlauf prüfen.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <section className="border border-champagne/15 p-5 md:p-7 mb-10">
        <p id={id + "-title"} className="eyebrow mb-5">Wann dürfen wir dich erreichen?</p>

        <form onSubmit={submit} aria-labelledby={id + "-title"}
          onChange={() => { setError(null); setInfo(null); }}
          className="[&_:focus-visible]:outline [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-4 [&_:focus-visible]:outline-champagne">
          <fieldset aria-labelledby={id + "-title"} disabled={submitting} className="space-y-7 min-w-0">
          {/* Channel-Toggle */}
          <fieldset>
            <legend className="eyebrow text-cream/80 mb-2.5 block">Kontaktkanal (Pflichtfeld)</legend>
            <div className="flex flex-wrap gap-2">
              {PHONE_CHANNELS.map((c) => (
                <button
                  key={c}
                  aria-pressed={channel === c}
                  type="button"
                  onClick={() => onChannel(c)}
                  className={`px-4 py-2.5 text-sm border transition-all ${
                    channel === c
                      ? "border-champagne bg-champagne/10 text-champagne"
                      : "border-champagne/20 text-cream/70 hover:border-champagne/50 hover:text-cream"
                  }`}
                >
                  {channel === c && <span aria-hidden="true" className="mr-1.5">✓</span>}
                  {PHONE_CHANNEL_LABEL[c]}
                </button>
              ))}
            </div>
            <p id={id + "-help"} className="text-cream/80 text-sm mt-2">
              {channel === "whatsapp"
                ? "Link (wa.me/...) oder Nummer. Nummer ist fuer das ZOE Team sichtbar."
                : channel ? "Gib deinen Benutzernamen für den gewählten Kanal ein." : "Wähle Telegram, Instagram oder WhatsApp."}
            </p>
          </fieldset>

          {/* Contact-Value */}
          <div>
            <label htmlFor={id + "-contact"} className="eyebrow text-cream/80 mb-2.5 block">Erreichbar unter (Pflichtfeld)</label>
            <input id={id + "-contact"} required aria-describedby={id + "-help"}
              type="text"
              value={contactValue}
              onChange={(e) => setContactValue(e.target.value)}
              placeholder={
                channel === "whatsapp" ? "https://wa.me/49..." :
                channel === "telegram" ? "@username" :
                channel === "instagram" ? "@handle" :
                "kanal zuerst waehlen"
              }
              maxLength={200}
              className="w-full bg-transparent border-b border-champagne/20 focus:border-champagne text-cream py-2.5 placeholder-cream/25"
            />
          </div>

          {/* Time-Window */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label htmlFor={id + "-start"} className="eyebrow text-cream/80 mb-2.5 block">Früheste Zeit (Pflichtfeld)</label>
              <input id={id + "-start"} required aria-describedby={id + "-period"}
                type="datetime-local"
                value={earliestLocal}
                onChange={(e) => setEarliestLocal(e.target.value)}
                className="w-full bg-transparent border-b border-champagne/20 focus:border-champagne text-cream py-2.5"
              />
            </div>
            <div>
              <label htmlFor={id + "-end"} className="eyebrow text-cream/80 mb-2.5 block">Späteste Zeit (Pflichtfeld)</label>
              <input id={id + "-end"} required aria-describedby={id + "-period"}
                type="datetime-local"
                value={latestLocal}
                onChange={(e) => setLatestLocal(e.target.value)}
                className="w-full bg-transparent border-b border-champagne/20 focus:border-champagne text-cream py-2.5"
              />
            </div>
          </div>

          <p id={id + "-period"} className="text-cream/80 text-sm leading-relaxed">
            Wähle ein zukünftiges Zeitfenster von mindestens 5 Stunden am selben Tag, ab 09:00 und vor 22:00 Uhr (Berlin).
            Kein Sofort-Termin — wir melden uns innerhalb deines Fensters.
          </p>

          {/* Note */}
          <div>
            <label htmlFor={id + "-note"} className="eyebrow text-cream/80 mb-2.5 block">Worum geht es? (optional)</label>
            <input id={id + "-note"}
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 240))}
              maxLength={240}
              placeholder="z.B. Match-Anfrage besprechen"
              className="w-full bg-transparent border-b border-champagne/20 focus:border-champagne text-cream py-2.5 placeholder-cream/25"
            />
          </div>

          {error && <p role="alert" className="text-champagne text-sm">{error}</p>}
          <p role="status" id={id + "-status"} className="text-champagne text-sm">
            {submitting ? "Anfrage wird gesendet …" : info || missing}
          </p>

          <button
            type="submit"
            disabled={!!missing || submitting}
            aria-describedby={id + "-status"}
            className="btn-cta btn-shimmer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {submitting ? "Sende…" : "Gespräch anfragen"}
            {!submitting && <span className="btn-cta-arrow" aria-hidden>→</span>}
          </button>
          </fieldset>
        </form>
      </section>

      {history.length > 0 && (
        <section>
          <p className="eyebrow mb-4">Deine Anfragen</p>
          <ul className="space-y-2">
            {history.map((h) => (
              <li key={h.id} className="border-t border-champagne/10 last:border-b py-3">
                <div className="flex items-baseline justify-between gap-3 flex-wrap">
                  <p className="text-cream text-sm md:text-base">
                    {PHONE_CHANNEL_LABEL[h.channel as PhoneChannel] ?? h.channel} ·{" "}
                    <span className="text-cream/55">{h.contact_value}</span>
                  </p>
                  <span className={`shrink-0 px-2.5 py-0.5 text-[10px] uppercase tracking-[0.25em] ${PHONE_STATUS_TONE[h.status] ?? ""}`}>
                    {PHONE_STATUS_LABEL[h.status] ?? h.status}
                  </span>
                </div>
                <p className="text-cream/45 text-xs mt-1">
                  {new Date(h.earliest_at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" })}
                  {" — "}
                  {new Date(h.latest_at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" })} (Berlin)
                </p>
                {h.note && (
                  <p className="text-cream/55 text-xs italic mt-1">„{h.note}"</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
