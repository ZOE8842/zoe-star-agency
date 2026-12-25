"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

interface ProfileShape {
  id: string;
  display_name: string | null;
  tiktok_username: string | null;
  country: string | null;
  language: string | null;
  bio: string | null;
  telegram_username?: string | null;
  whatsapp_number?: string | null;
  instagram_username?: string | null;
  birthday_day?: number | null;
  birthday_month?: number | null;
}

type ErrorField = "displayName" | "tiktok" | "whatsapp" | "bday" | "bmonth";

const MONTHS = [
  { v: 1, l: "Januar" }, { v: 2, l: "Februar" }, { v: 3, l: "Maerz" },
  { v: 4, l: "April" }, { v: 5, l: "Mai" }, { v: 6, l: "Juni" },
  { v: 7, l: "Juli" }, { v: 8, l: "August" }, { v: 9, l: "September" },
  { v: 10, l: "Oktober" }, { v: 11, l: "November" }, { v: 12, l: "Dezember" },
];

// Ohne Geburtsjahr ist der Schalttag immer eine gültige Auswahl.
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const UNCONFIRMED = "Speichern nicht bestätigt. Bitte prüfe dein Profil vor einem neuen Versuch.";

export function ProfileForm({ profile }: { profile: ProfileShape }) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(profile.display_name || "");
  const [tiktok, setTiktok] = useState(profile.tiktok_username || "");
  const [country, setCountry] = useState(profile.country || "DE");
  const [language, setLanguage] = useState(profile.language || "de");
  const [bio, setBio] = useState(profile.bio || "");
  const [telegram, setTelegram] = useState(profile.telegram_username || "");
  const [whatsapp, setWhatsapp] = useState(profile.whatsapp_number || "");
  const [instagram, setInstagram] = useState(profile.instagram_username || "");
  const [bday, setBday] = useState<string>(profile.birthday_day ? String(profile.birthday_day) : "");
  const [bmonth, setBmonth] = useState<string>(profile.birthday_month ? String(profile.birthday_month) : "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; field?: ErrorField } | null>(null);
  const [success, setSuccess] = useState(false);
  const saving = useRef(false);

  function fieldError(field: ErrorField) {
    return error?.field === field ? error.message : undefined;
  }

  function fail(message: string, field?: ErrorField) {
    setError({ message, field });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving.current) return;
    setError(null);
    setSuccess(false);
    const name = displayName.trim();
    const handle = tiktok.trim().replace(/^@/, "").trim();
    if (!name || !handle) return fail("Bitte gib deinen Anzeigenamen und deinen TikTok-Namen an.", !name ? "displayName" : "tiktok");

    const day = bday ? Number(bday) : null;
    const month = bmonth ? Number(bmonth) : null;
    if ((day === null) !== (month === null)) {
      return fail("Bitte wähle Tag und Monat zusammen oder lass beide leer.", day === null ? "bday" : "bmonth");
    }
    if (day !== null && month !== null && (!Number.isInteger(month) || month < 1 || month > 12 ||
        !Number.isInteger(day) || day < 1 || day > DAYS[month - 1])) {
      return fail("Diesen Geburtstag gibt es nicht. Bitte prüfe Tag und Monat.", "bday");
    }
    if (whatsapp.trim() && !/^\+?[0-9 ()-]{4,32}$/.test(whatsapp.trim())) {
      return fail("Bitte prüfe deine WhatsApp-Nummer. Erlaubt sind Ziffern, Leerzeichen, Klammern, Bindestriche und ein Plus am Anfang.", "whatsapp");
    }

    saving.current = true;
    setLoading(true);
    try {
      const supabase = createClient();
      const { data: session, error: authError } = await supabase.auth.getUser();
      if (authError || !session.user || session.user.id !== profile.id) {
        return fail("Deine Sitzung konnte nicht bestätigt werden. Bitte lade die Seite neu.");
      }
      const { data, error: err } = await supabase.from("profiles").update({
        display_name: name,
        tiktok_username: handle,
        country,
        language,
        bio: bio || null,
        telegram_username: telegram.replace(/^@/, "").trim() || null,
        whatsapp_number: whatsapp.trim() || null,
        instagram_username: instagram.replace(/^@/, "").trim() || null,
        birthday_day: day,
        birthday_month: month,
      }).eq("id", session.user.id).select("id").single();
      if (err || data?.id !== profile.id) {
        if (err?.code === "23505") return fail("Bitte prüfe deinen TikTok-Namen. Er ist bereits vergeben.", "tiktok");
        return fail(UNCONFIRMED);
      }
      setDisplayName(name);
      setTiktok(handle);
    } catch {
      return fail(UNCONFIRMED);
    } finally {
      saving.current = false;
      setLoading(false);
    }
    setSuccess(true);
    router.refresh();
  }

  return (
    <form onSubmit={submit} onChange={() => { setSuccess(false); setError(null); }}
      aria-label="Profil bearbeiten" aria-busy={loading}
      className="border border-champagne/15 p-6 md:p-8 space-y-7 [&_:focus-visible]:outline [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-4 [&_:focus-visible]:outline-cream">
      <fieldset disabled={loading} className="min-w-0 space-y-7">
      <p className="eyebrow mb-2">Profil bearbeiten</p>

      {/* CORE */}
      <Field label="Anzeigename (Pflichtfeld)" error={fieldError("displayName")}>
        {(control) => (
          <input {...control}
            type="text" required value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className={inputCls}
          />
        )}
      </Field>

      <Field label="TikTok-Name (Pflichtfeld)" error={fieldError("tiktok")}>
        {(control) => (
          <div className="flex items-center border border-champagne/30 focus-within:border-champagne">
            <span className="px-3 text-champagne">@</span>
            <input {...control}
              type="text" required value={tiktok}
              onChange={(e) => setTiktok(e.target.value.replace(/^@/, ""))}
              className="min-w-0 flex-1 bg-transparent py-3 pr-4 text-cream text-base"
            />
          </div>
        )}
      </Field>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Land">
          {(control) => (
            <select {...control} value={country} onChange={(e) => setCountry(e.target.value)} className={selectCls}>
              <option value="DE">Deutschland</option>
              <option value="AT">Oesterreich</option>
              <option value="CH">Schweiz</option>
              <option value="FR">Frankreich</option>
              <option value="TR">Tuerkei</option>
              <option value="IT">Italien</option>
              <option value="ES">Spanien</option>
              <option value="OTHER">Andere</option>
            </select>
          )}
        </Field>
        <Field label="Sprache">
          {(control) => (
            <select {...control} value={language} onChange={(e) => setLanguage(e.target.value)} className={selectCls}>
              <option value="de">Deutsch</option>
              <option value="en">English</option>
              <option value="tr">Tuerkce</option>
              <option value="fr">Francais</option>
            </select>
          )}
        </Field>
      </div>

      <Field label="Bio (optional, max 300 Zeichen)">
        {(control) => (
          <textarea {...control}
            rows={3} value={bio} maxLength={300}
            onChange={(e) => setBio(e.target.value)}
            className={inputCls + " resize-none"}
          />
        )}
      </Field>

      {/* CONTACTS · neu */}
      <div className="pt-3 border-t border-champagne/10">
        <p className="eyebrow mb-3">Kontakte (optional)</p>
        <p className="text-cream/80 text-sm mb-4 leading-relaxed">
          Wenn du etwas hinterlegst, ist es für das ZOE-Team intern sichtbar.
          Nichts davon wird öffentlich auf der Webseite gezeigt.
        </p>

        <div className="space-y-5">
          <Field label="Telegram-Username">
            {(control) => (
              <div className="flex items-center border border-champagne/30 focus-within:border-champagne">
                <span className="px-3 text-champagne">@</span>
                <input {...control}
                  type="text" value={telegram} maxLength={64}
                  onChange={(e) => setTelegram(e.target.value)}
                  placeholder="dein_handle"
                  className="min-w-0 flex-1 bg-transparent py-3 pr-4 text-cream placeholder-cream/30 text-base"
                />
              </div>
            )}
          </Field>

          <Field label="WhatsApp-Nummer" error={fieldError("whatsapp")}>
            {(control) => (
              <input {...control}
                type="tel" value={whatsapp} maxLength={32}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="+49 ..."
                className={inputCls + " placeholder-cream/30"}
              />
            )}
          </Field>

          <Field label="Instagram-Username">
            {(control) => (
              <div className="flex items-center border border-champagne/30 focus-within:border-champagne">
                <span className="px-3 text-champagne">@</span>
                <input {...control}
                  type="text" value={instagram} maxLength={64}
                  onChange={(e) => setInstagram(e.target.value.replace(/^@/, ""))}
                  placeholder="dein_handle"
                  className="min-w-0 flex-1 bg-transparent py-3 pr-4 text-cream placeholder-cream/30 text-base"
                />
              </div>
            )}
          </Field>
        </div>
      </div>

      {/* BIRTHDAY · DSGVO: nur Tag + Monat */}
      <div className="pt-3 border-t border-champagne/10">
        <p className="eyebrow mb-3">Geburtstag (optional)</p>
        <p className="text-cream/80 text-sm mb-4">Bitte Tag und Monat zusammen auswählen oder beide leer lassen. Dein Geburtstag bleibt intern.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Geburtstag – Tag" error={fieldError("bday")}>
            {(control) => (
              <select {...control} value={bday} onChange={(e) => setBday(e.target.value)} className={selectCls}>
                <option value="">— Tag —</option>
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Geburtstag – Monat" error={fieldError("bmonth")}>
            {(control) => (
              <select {...control} value={bmonth} onChange={(e) => setBmonth(e.target.value)} className={selectCls}>
                <option value="">— Monat —</option>
                {MONTHS.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
              </select>
            )}
          </Field>
        </div>
      </div>

      </fieldset>
      {error && <div role="alert" tabIndex={-1} ref={(node) => {
        if (node) (node.closest("form")?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? node).focus();
      }} className={error.field ? "sr-only" : errorCls}>{error.message}</div>}
      {success && <div role="status" className="border border-champagne/40 bg-champagne/5 px-4 py-3 text-cream text-sm">Gespeichert.</div>}

      <button type="submit" disabled={loading} className="btn-primary transition-colors text-sm py-3 px-4 disabled:opacity-50">
        {loading ? "Speichere…" : "Profil speichern"}
      </button>
    </form>
  );
}

const inputCls = "w-full bg-transparent border border-champagne/30 px-4 py-3 text-cream focus:border-champagne text-base";
const selectCls = "w-full bg-ink border border-champagne/30 px-4 py-3 text-cream focus:border-champagne text-base";

const errorCls = "border border-red-500 bg-red-500/10 px-4 py-3 text-cream font-medium text-sm";

function Field({ label, children, error }: {
  label: string;
  children: (control: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => React.ReactNode;
  error?: string;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="text-cream/90 text-sm font-medium block mb-2">{label}</label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": error ? id + "-error" : undefined })}
      {error && <p id={id + "-error"} className={errorCls + " mt-2"}>{error}</p>}
    </div>
  );
}
