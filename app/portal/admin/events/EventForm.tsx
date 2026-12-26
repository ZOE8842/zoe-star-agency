"use client";

import { useState, useEffect, useId, useRef } from "react";
import { useRouter } from "next/navigation";
import { adminCreateEvent, adminUpdateEvent } from "./actions";
import { compressImageIfNeeded } from "@/lib/imageCompress";
import { EVENTSTATUS, KATEGORIE, QUELLE, bezeichnung } from "../../events/labels";

const CATEGORIES = ["live", "battle", "ranking", "special", "announcement"] as const;
const SOURCES = ["agency", "tiktok"] as const;
const STATUSES = ["draft", "open", "closed", "archived"] as const;

export interface EventInitial {
  id: string;
  title: string;
  description: string | null;
  category: string;
  source: string | null;
  start_at: string;
  end_at: string | null;
  max_participants: number | null;
  prize_description: string | null;
  registration_url: string | null;
  rules: string | null;
  cover_image_url: string | null;
  status: string;
  visibility_mode?: "all" | "selected" | null;
  allowed_profile_ids?: string[];
  bearbeitungsstand?: number | null;
  requires_registration?: boolean;
  target_categories?: string[] | null;
  target_languages?: string[] | null;
}

export interface CreatorOption {
  id: string;
  label: string;
  hint?: string;
}

// Schneidet ISO auf "YYYY-MM-DDTHH:MM" fuer datetime-local-Input.
function isoToLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localToIso(local: string): string {
  if (!local) return "";
  const d = new Date(local);
  return isNaN(d.getTime()) ? "" : d.toISOString();
}

export function EventForm({
  initial,
  creators = [],
  availableCategories = [],
  availableLanguages = [],
}: {
  initial?: EventInitial;
  creators?: CreatorOption[];
  availableCategories?: string[];
  availableLanguages?: string[];
}) {
  const router = useRouter();
  const isEdit = !!initial;

  // B2: eindeutige Kennungen für die Zuordnung Beschriftung -> Feld (auch bei mehreren Formularen je Seite)
  const fid = useId();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [category, setCategory] = useState<string>(initial?.category ?? "live");
  const [source, setSource] = useState<string>(initial?.source ?? "agency");
  const [startLocal, setStartLocal] = useState(isoToLocal(initial?.start_at ?? null));
  const [endLocal, setEndLocal] = useState(isoToLocal(initial?.end_at ?? null));
  const [maxParticipants, setMaxParticipants] = useState<string>(
    initial?.max_participants ? String(initial.max_participants) : "",
  );
  const [prize, setPrize] = useState(initial?.prize_description ?? "");
  const [registrationUrl, setRegistrationUrl] = useState(initial?.registration_url ?? "");
  const [rules, setRules] = useState(initial?.rules ?? "");
  const [coverUrl, setCoverUrl] = useState(initial?.cover_image_url ?? "");
  const [coverUploading, setCoverUploading] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [coverFileName, setCoverFileName] = useState<string | null>(null);
  const [status, setStatus] = useState<string>(initial?.status ?? "open");
  const [visibilityMode, setVisibilityMode] = useState<"all" | "selected">(
    initial?.visibility_mode === "selected" ? "selected" : "all",
  );
  const [allowedIds, setAllowedIds] = useState<string[]>(initial?.allowed_profile_ids ?? []);
  const [previous, setPrevious] = useState({
    status, visibility_mode: visibilityMode, allowed_profile_ids: allowedIds,
    bearbeitungsstand: initial?.bearbeitungsstand ?? null,
  });
  // Die Statusleiste speichert separat. Andere Eingaben im Formular erhalten.
  useEffect(() => {
    const saved = initial?.status;
    if (saved) {
      setStatus(saved);
      setPrevious(prev => ({ ...prev, status: saved }));
    }
  }, [initial?.status]);
  const [creatorLimit, setCreatorLimit] = useState(30);
  const [creatorQuery, setCreatorQuery] = useState("");
  const [requiresRegistration, setRequiresRegistration] = useState<boolean>(
    initial?.requires_registration !== false,
  );
  const [targetCategories, setTargetCategories] = useState<string[]>(initial?.target_categories ?? []);
  const [targetLanguages, setTargetLanguages] = useState<string[]>(initial?.target_languages ?? []);

  function toggleInArray(arr: string[], v: string): string[] {
    return arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v];
  }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  // B11: Feld, zu dem der aktuelle Fehler gehört (für aria-invalid, Verknüpfung und Fokus)
  const [fehlerFeld, setFehlerFeld] = useState<"titel" | "start" | "ende" | null>(null);
  const [fehlerNr, setFehlerNr] = useState(0);
  const fehlerRef = useRef<HTMLDivElement>(null);
  const fehlerId = `${fid}-fehler`;

  // Nach jedem Fehler: Fokus auf das betroffene Feld, sonst auf die Fehlermeldung (wird dann angesagt)
  useEffect(() => {
    if (!fehlerNr) return;
    const feld = fehlerFeld ? document.getElementById(`${fid}-${fehlerFeld}`) : null;
    if (feld) feld.focus();
    else fehlerRef.current?.focus();
  }, [fehlerNr, fehlerFeld, fid]);

  function fehler(text: string, feld: "titel" | "start" | "ende" | null = null) {
    setError(text);
    setFehlerFeld(feld);
    setFehlerNr(n => n + 1);
  }
  const fehlerAttr = (feld: "titel" | "start" | "ende") => fehlerFeld === feld && error
    ? { "aria-invalid": true as const, "aria-describedby": fehlerId } : {};

  const selected = new Set(allowedIds);
  const active = new Set(creators.map(c => c.id));
  const missing = allowedIds.filter(id => !active.has(id));
  const q = creatorQuery.trim().toLowerCase();
  const matches = creators.filter((c) => {
    if (!q) return true;
    return c.label.toLowerCase().includes(q) || (c.hint ?? "").toLowerCase().includes(q);
  });
  const filteredCreators = matches.slice(0, creatorLimit);

  function toggleAllowed(id: string) {
    setAllowedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function toggleRequiresRegistration(v: boolean) {
    setRequiresRegistration(v);
  }

  async function handleCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCoverFileName(file.name);
    setCoverUploading(true);
    setCoverError(null);
    try {
      // Client-Side Compression vor Upload (umgeht Vercel 4.5 MB Body-Limit)
      const compressed = await compressImageIfNeeded(file);
      const fd = new FormData();
      fd.append("file", compressed);
      const r = await fetch("/api/events/upload-cover", { method: "POST", body: fd });
      // Defensiv: falls Route nicht JSON liefert (z.B. HTML-Redirect),
      // .json() wuerde sonst silent crashen → keine User-Sichtbarkeit.
      const data = await r.json().catch(() => ({ error: `Upload-Antwort kein JSON (HTTP ${r.status}).` }));
      if (!r.ok || !data.url) {
        setCoverError(data.error ?? "Upload fehlgeschlagen.");
      } else {
        setCoverUrl(data.url);
      }
    } catch (err) {
      setCoverError(err instanceof Error ? err.message : "Upload fehlgeschlagen.");
    } finally {
      setCoverUploading(false);
      // Input zuruecksetzen damit derselbe File erneut hochgeladen werden kann
      e.target.value = "";
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || coverUploading) return;
    setLoading(true);
    setError(null);
    setFehlerFeld(null);
    setSuccess(null);

    // Gleiche Regeln wie der Server (validateInput), aber mit Feldbezug
    if (title.trim().length < 2) {
      fehler(title.trim() ? "Titel zu kurz. Bitte mindestens 2 Zeichen eingeben." : "Titel fehlt. Bitte einen Titel eingeben.", "titel");
      setLoading(false);
      return;
    }
    const start_at = localToIso(startLocal);
    if (!start_at) {
      fehler("Start fehlt oder ist ungültig. Bitte Datum und Uhrzeit wählen.", "start");
      setLoading(false);
      return;
    }

    const end_at = endLocal ? localToIso(endLocal) : null;
    if (endLocal && !end_at) {
      fehler("Ende ist ungültig. Bitte Datum und Uhrzeit prüfen oder das Feld leeren.", "ende");
      setLoading(false);
      return;
    }
    if (end_at && Date.parse(end_at) <= Date.parse(start_at)) {
      fehler("Ende muss nach dem Start liegen.", "ende");
      setLoading(false);
      return;
    }
    const payload = {
      title,
      description: description || null,
      category,
      source,
      start_at,
      end_at,
      max_participants: maxParticipants ? Number(maxParticipants) : null,
      prize_description: prize || null,
      registration_url: registrationUrl || null,
      rules: rules || null,
      cover_image_url: coverUrl || null,
      status,
      visibility_mode: visibilityMode,
      allowed_profile_ids: visibilityMode === "selected" ? allowedIds : [],
      requires_registration: requiresRegistration,
      target_categories: targetCategories,
      target_languages: targetLanguages,
    };
    try {
      const r = isEdit
        ? await adminUpdateEvent(initial!.id, payload, previous)
        : await adminCreateEvent(payload);

      if (!r.ok) {
        fehler(r.error ?? "Fehler beim Speichern.");
        return;
      }

      setSuccess(isEdit ? "Event aktualisiert." : "Event angelegt.");
      if (isEdit) {
        // Neuer Bearbeitungsstand aus der Datenbank, sonst wäre die nächste Speicherung ein Konflikt
        const next = "bearbeitungsstand" in r && typeof r.bearbeitungsstand === "number" ? r.bearbeitungsstand : null;
        setPrevious({ status, visibility_mode: visibilityMode, allowed_profile_ids: payload.allowed_profile_ids,
          bearbeitungsstand: next });
      } else {
        setTitle("");
        setDescription("");
        setStartLocal("");
        setEndLocal("");
        setMaxParticipants("");
        setPrize("");
        setRegistrationUrl("");
        setRules("");
        setCoverUrl("");
        setCoverFileName(null);
        setCoverError(null);
        setCategory("live");
        setSource("agency");
        setStatus("open");
        setVisibilityMode("all");
        setAllowedIds([]);
        setCreatorQuery("");
        setCreatorLimit(30);
        setRequiresRegistration(true);
        setTargetCategories([]);
        setTargetLanguages([]);
      }
      router.refresh();
    } catch {
      fehler("Speichern nicht bestätigt. Bitte vor einem erneuten Versuch die Eventliste prüfen.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate aria-label={isEdit ? "Event bearbeiten" : "Event anlegen"}
      className="border border-champagne/15 p-4 sm:p-8 space-y-5">
      <p className="eyebrow mb-2">{isEdit ? "Event bearbeiten" : "Event anlegen"}</p>
      <p className="text-cream/60 text-sm">Pflichtfelder sind mit * markiert.</p>

      <fieldset disabled={loading} className="grid min-w-0 md:grid-cols-2 gap-4">
        <Field label="Titel" required full id={`${fid}-titel`}>
          <input
            id={`${fid}-titel`}
            type="text" required aria-required="true" value={title} maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            className={inputCls}
            {...fehlerAttr("titel")}
          />
        </Field>

        <Field label="Beschreibung (kurz)" full id={`${fid}-beschreibung`}>
          <textarea
            id={`${fid}-beschreibung`}
            rows={3} value={description ?? ""}
            onChange={(e) => setDescription(e.target.value)}
            className={inputCls + " resize-none"}
          />
        </Field>

        <Field label="Quelle" id={`${fid}-quelle`}>
          <select id={`${fid}-quelle`} value={source} onChange={(e) => setSource(e.target.value)} className={selectCls}>
            {SOURCES.map((s) => <option key={s} value={s}>{bezeichnung(QUELLE, s)}</option>)}
          </select>
        </Field>

        <Field label="Kategorie" id={`${fid}-kategorie`}>
          <select id={`${fid}-kategorie`} value={category} onChange={(e) => setCategory(e.target.value)} className={selectCls}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{bezeichnung(KATEGORIE, c)}</option>)}
          </select>
        </Field>

        <Field label="Start" required id={`${fid}-start`}>
          <input
            id={`${fid}-start`}
            type="datetime-local" required aria-required="true" value={startLocal}
            onChange={(e) => setStartLocal(e.target.value)}
            className={inputCls}
            {...fehlerAttr("start")}
          />
        </Field>

        <Field label="Ende (optional)" id={`${fid}-ende`}>
          <input
            id={`${fid}-ende`}
            type="datetime-local" value={endLocal}
            onChange={(e) => setEndLocal(e.target.value)}
            className={inputCls}
            {...fehlerAttr("ende")}
          />
        </Field>

        <Field label="Status" id={`${fid}-status`}>
          <select id={`${fid}-status`} value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls}>
            {STATUSES.map((s) => <option key={s} value={s}>{bezeichnung(EVENTSTATUS, s)}</option>)}
          </select>
        </Field>

        <Field label="Maximale Teilnehmerzahl (optional)" id={`${fid}-plaetze`}>
          <input
            id={`${fid}-plaetze`}
            type="number" min={1} max={10000} value={maxParticipants}
            onChange={(e) => setMaxParticipants(e.target.value)}
            placeholder="leer = unbegrenzt"
            className={inputCls}
          />
        </Field>

        <Field label="Cover-Bild (optional)" full group id={`${fid}-cover`}>
          <div className="space-y-3">
            {coverUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={coverUrl}
                alt=""
                className="w-full max-w-md max-h-[60vh] object-contain border border-champagne/20 bg-black/40"
              />
            )}
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center px-4 py-2 border border-champagne/40 text-champagne text-xs uppercase tracking-[0.2em] cursor-pointer hover:bg-champagne/10 transition-colors focus-within:ring-2 focus-within:ring-champagne focus-within:ring-offset-2 focus-within:ring-offset-ink">
                {coverUploading ? "Lädt hoch…" : coverUrl ? "Bild ersetzen" : "Bild hochladen"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleCoverUpload}
                  disabled={loading || coverUploading}
                  className="sr-only"
                />
              </label>
              {coverFileName && (
                <span className="text-cream/65 text-xs truncate max-w-[200px]" title={coverFileName}>
                  {coverFileName}
                </span>
              )}
              {coverUrl && (
                <button
                  type="button"
                  onClick={() => { setCoverUrl(""); setCoverFileName(null); }}
                  className="text-cream/45 hover:text-red-300 text-xs uppercase tracking-[0.2em] focus:outline-none focus:ring-2 focus:ring-red-400/60 px-2 py-1"
                >
                  Entfernen
                </button>
              )}
            </div>
            {coverError && (
              <p role="alert" className="text-red-300 text-sm">{coverError}</p>
            )}
            <input
              type="url"
              aria-label="Cover-Bild als Link"
              value={coverUrl ?? ""}
              onChange={(e) => setCoverUrl(e.target.value)}
              placeholder="oder Link einfügen: https://..."
              className={inputCls}
            />
            <p className="text-cream/40 text-xs uppercase tracking-[0.2em]">
              JPEG / PNG / WebP · max 8 MB · empfohlen 1600 × 700
            </p>
          </div>
        </Field>

        <Field label="Gewinn (optional)" full id={`${fid}-gewinn`}>
          <textarea
            id={`${fid}-gewinn`}
            rows={2} value={prize ?? ""}
            onChange={(e) => setPrize(e.target.value)}
            className={inputCls + " resize-none"}
          />
        </Field>

        {source === "tiktok" && (
          <Field label="Anmeldelink bei TikTok (optional)" full id={`${fid}-registrierung`}>
            {/* type=text statt url · Browser-URL-Validation würde sonst
                Submit blockieren wenn Wert vorhanden aber kein valider URL-String.
                Server-Action prüft URL-Format selbst (http(s)-Regex). */}
            <input
              id={`${fid}-registrierung`}
              type="text" inputMode="url" value={registrationUrl ?? ""}
              onChange={(e) => setRegistrationUrl(e.target.value)}
              placeholder="https://... (optional)"
              className={inputCls}
            />
            <p className="text-cream/40 text-xs uppercase tracking-[0.2em] mt-2">
              Optionaler Link zur Anmeldung bei TikTok. Leer lassen, wenn es keine externe Anmeldung gibt.
            </p>
          </Field>
        )}

        <Field label="Anmeldung" full group id={`${fid}-anmeldung`}>
          <div className="flex flex-wrap gap-2">
            {([true, false] as const).map((v) => (
              <button
                key={String(v)}
                type="button"
                aria-pressed={requiresRegistration === v}
                onClick={() => toggleRequiresRegistration(v)}
                className={`min-h-[44px] px-3 py-1.5 text-xs uppercase tracking-[0.2em] border transition-colors${fokusCls} ${
                  requiresRegistration === v
                    ? "bg-champagne text-ink border-champagne"
                    : "border-champagne/30 text-cream/55 hover:border-champagne/60 hover:text-cream"
                }`}
              >
                {v ? "Anmeldung erforderlich" : "Nur Info / Ankündigung"}
              </button>
            ))}
          </div>
          <p className="text-cream/45 text-xs leading-relaxed mt-2 max-w-xl">
            {source === "tiktok"
              ? requiresRegistration
                ? "TikTok-Events: Die Detailseite zeigt den TikTok-Anmeldelink. Eine Anmeldung im Portal gibt es bei TikTok-Events nicht."
                : "TikTok-Events mit „Nur Info“: Die Detailseite zeigt nur den Hinweis, keinen TikTok-Anmeldelink."
              : requiresRegistration
              ? "Creator sehen den Knopf „Im Portal anmelden“. Anmeldungen werden gezählt."
              : "Creator sehen „Keine Anmeldung erforderlich“, ohne Knopf, nur als Information."}
          </p>
        </Field>

        <Field label="Sichtbarkeit" full group id={`${fid}-sichtbarkeit`}>
          <div className="flex flex-wrap gap-2 mb-3">
            {(["all", "selected"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={visibilityMode === m}
                onClick={() => setVisibilityMode(m)}
                className={`min-h-[44px] px-3 py-1.5 text-xs uppercase tracking-[0.2em] border transition-colors${fokusCls} ${
                  visibilityMode === m
                    ? "bg-champagne text-ink border-champagne"
                    : "border-champagne/30 text-cream/55 hover:border-champagne/60 hover:text-cream"
                }`}
              >
                {m === "all" ? "Alle Creator" : "Ausgewählte Creator"}
              </button>
            ))}
          </div>
          {visibilityMode === "selected" && (
            <div className="border border-champagne/15 p-3 space-y-2">
              <p className="text-cream/45 text-xs uppercase tracking-[0.2em]">
                {allowedIds.length} ausgewählt
              </p>
              {missing.length > 0 && (
                <p className="text-sm text-cream/70">
                  {missing.length} ausgewählte Profile sind nicht mehr in der aktiven Liste.{" "}
                  <button type="button" className="underline"
                    onClick={() => setAllowedIds(ids => ids.filter(id => active.has(id)))}>
                    Inaktive aus der Auswahl entfernen
                  </button>
                </p>
              )}
              <input
                type="search"
                value={creatorQuery}
                onChange={(e) => { setCreatorQuery(e.target.value); setCreatorLimit(30); }}
                aria-label="Creator für die Auswahl suchen"
                placeholder="Creator suchen…"
                className={"w-full min-h-[44px] bg-transparent border-b border-cream/20 focus:border-champagne/60 px-1 py-2 text-cream text-base focus:outline-none placeholder-cream/40" + fokusCls}
              />
              <ul className="max-h-60 overflow-y-auto space-y-1">
                {filteredCreators.map((c) => {
                  const on = selected.has(c.id);
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleAllowed(c.id)}
                        className={`w-full min-h-[44px] text-left px-3 py-2 border transition-colors flex items-center justify-between gap-3${fokusCls} ${
                          on
                            ? "border-champagne bg-champagne/10"
                            : "border-transparent hover:border-champagne/30 hover:bg-champagne/5"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm ${on ? "text-cream" : "text-cream/85"}`}>{c.label}</p>
                          {c.hint && (
                            <p className="text-cream/40 text-xs uppercase tracking-[0.2em]">
                              {c.hint}
                            </p>
                          )}
                        </div>
                        <span className={`text-xs uppercase tracking-[0.2em] shrink-0 ${on ? "text-champagne" : "text-cream/35"}`}>
                          {on ? "Ausgewählt" : "Hinzufügen"}
                        </span>
                      </button>
                    </li>
                  );
                })}
                {filteredCreators.length === 0 && (
                  <li className="text-cream/35 text-sm px-3 py-2">Keine Treffer.</li>
                )}
              </ul>
              {matches.length > creatorLimit && (
                <button type="button" className="text-sm text-champagne underline"
                  onClick={() => setCreatorLimit(n => n + 30)}>
                  Mehr anzeigen ({creatorLimit} von {matches.length})
                </button>
              )}
            </div>
          )}
        </Field>

        <Field label="Zielgruppen-Filter (optional)" full group id={`${fid}-zielgruppe`}>
          <p className="text-cream/45 text-xs leading-relaxed mb-3 max-w-xl">
            Optional: Event nur für Creator mit passender Kategorie oder Sprache.
            Sind beide gesetzt, müssen beide passen. Leer bedeutet kein Filter. Admins und Manager sehen immer alles.
          </p>
          {availableCategories.length > 0 && (
            <div className="mb-4">
              <p id={`${fid}-zielgruppe-kategorien`} className="text-cream/55 text-xs uppercase tracking-[0.2em] mb-2">
                Kategorien · {targetCategories.length} ausgewählt
              </p>
              <div role="group" aria-labelledby={`${fid}-zielgruppe-kategorien`} className="flex flex-wrap gap-2">
                {availableCategories.map((cat) => {
                  const on = targetCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setTargetCategories(toggleInArray(targetCategories, cat))}
                      className={`min-h-[44px] px-3 py-1.5 text-xs uppercase tracking-[0.2em] border transition-colors${fokusCls} ${
                        on
                          ? "bg-champagne text-ink border-champagne"
                          : "border-champagne/30 text-cream/65 hover:border-champagne/60 hover:text-cream"
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {availableLanguages.length > 0 && (
            <div>
              <p id={`${fid}-zielgruppe-sprachen`} className="text-cream/55 text-xs uppercase tracking-[0.2em] mb-2">
                Sprachen · {targetLanguages.length} ausgewählt
              </p>
              <div role="group" aria-labelledby={`${fid}-zielgruppe-sprachen`} className="flex flex-wrap gap-2">
                {availableLanguages.map((lang) => {
                  const on = targetLanguages.includes(lang);
                  return (
                    <button
                      key={lang}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setTargetLanguages(toggleInArray(targetLanguages, lang))}
                      className={`min-h-[44px] px-3 py-1.5 text-xs uppercase tracking-[0.2em] border transition-colors${fokusCls} ${
                        on
                          ? "bg-champagne text-ink border-champagne"
                          : "border-champagne/30 text-cream/65 hover:border-champagne/60 hover:text-cream"
                      }`}
                    >
                      {lang}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </Field>

        <Field label="Regeln (lang, optional)" full id={`${fid}-regeln`}>
          <textarea
            id={`${fid}-regeln`}
            rows={5} value={rules ?? ""}
            onChange={(e) => setRules(e.target.value)}
            className={inputCls + " resize-none"}
          />
        </Field>
      </fieldset>

      {/* Feldfehler: Das Feld bekommt den Fokus und liest die Meldung über aria-describedby vor. Damit sie nicht
          doppelt angesagt wird, ist die Meldung dann kein Alarm. Fehler ohne Feldbezug werden als Alarm angesagt. */}
      {error && <div id={fehlerId} ref={fehlerRef} tabIndex={-1} role={fehlerFeld ? undefined : "alert"}
        className="border border-red-500/40 bg-red-500/10 px-4 py-2 text-red-300 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300">{error}</div>}
      {/* Statusbereich bleibt immer im Dokument, nur der Text wechselt (zuverlässige Ansage) */}
      <div role="status" className={success ? "border border-green-500/40 bg-green-500/10 px-4 py-2 text-green-300 text-sm" : "sr-only"}>
        {success ?? ""}
      </div>

      {/* Sticky Save-Bar — bleibt auf Mobile + Desktop am unteren Rand sichtbar.
          Bei langer Form muss der Admin nicht scrollen um zu speichern. */}
      <div
        className="sticky bottom-0 left-0 right-0 -mx-4 -mb-4 px-4 sm:-mx-8 sm:-mb-8 sm:px-8 mt-6 pt-4 bg-ink/95 backdrop-blur-sm border-t border-champagne/20 flex items-center justify-between gap-3 flex-wrap"
        style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}
      >
        <p className="text-cream/45 text-xs uppercase tracking-[0.2em]">
          {isEdit ? "Änderungen werden direkt gespeichert" : "Neues Event anlegen"}
        </p>
        <button type="submit" disabled={loading || coverUploading} className="btn-primary text-xs py-3 px-7 disabled:opacity-50">
          {loading ? (isEdit ? "Speichere…" : "Lege an…") : (isEdit ? "Änderungen speichern" : "Event anlegen")}
        </button>
      </div>
    </form>
  );
}

// B12: sichtbarer Tastaturfokus (Ring) statt nur einer helleren Randfarbe; Mindesthöhe 44 px für Touch
const fokusCls = " focus-visible:ring-2 focus-visible:ring-champagne focus-visible:ring-offset-2 focus-visible:ring-offset-ink";
const inputCls = "w-full min-w-0 min-h-[44px] bg-transparent border border-champagne/30 px-3 py-2 text-cream focus:border-champagne focus:outline-none text-base aria-[invalid=true]:border-red-400" + fokusCls;
const selectCls = "w-full min-w-0 min-h-[44px] bg-ink border border-champagne/30 px-3 py-2 text-cream focus:border-champagne focus:outline-none text-base" + fokusCls;

// B2: Einzelfeld -> <label htmlFor> zeigt auf das Eingabefeld mit derselben Kennung.
// Gruppe (mehrere Knöpfe/Felder) -> role="group", benannt über aria-labelledby.
function Field({ label, required, full, id, group, children }: {
  label: string; required?: boolean; full?: boolean; id: string; group?: boolean; children: React.ReactNode;
}) {
  const text = <>{label}{required && <span className="text-red-300 ml-1" aria-hidden="true">*</span>}</>;
  const cls = "text-cream/70 text-xs uppercase tracking-[0.15em] block mb-2";
  if (group) {
    return (
      <div role="group" aria-labelledby={`${id}-name`} className={full ? "md:col-span-2" : ""}>
        <p id={`${id}-name`} className={cls}>{text}</p>
        {children}
      </div>
    );
  }
  return (
    <div className={full ? "md:col-span-2" : ""}>
      <label htmlFor={id} className={cls}>{text}</label>
      {children}
    </div>
  );
}
