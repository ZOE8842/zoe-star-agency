"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { uploadProblem } from "@/lib/services/content-file";
import { submitContent } from "../actions";

type Kind = "video_link" | "video_file" | "image" | "profile";

export function SubmitForm() {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>("video_link");
  const [sourceUrl, setSourceUrl] = useState("");
  const [storagePath, setStoragePath] = useState("");
  const [note, setNote] = useState("");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadedName, setUploadedName] = useState<string | null>(null);

  const [submitted, setSubmitted] = useState(false);
  const isUploadKind = kind === "video_file" || kind === "image";

  const hint = isUploadKind
    ? !storagePath && "Bitte wähle eine passende Datei aus und warte auf die Uploadbestätigung."
    : !sourceUrl.trim() && "Bitte gib einen öffentlich erreichbaren Link ein.";

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || uploading || submitting) return;
    // Bei einer fehlgeschlagenen Neuauswahl nie die vorige Datei absenden.
    e.target.value = "";
    setStoragePath("");
    setUploadedName(null);
    const problem = uploadProblem(kind, file);
    setError(problem);
    if (problem) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("kind", kind);
      const res = await fetch("/api/content-helper/upload", { method: "POST", body: fd });
      const j = await res.json();
      if (!res.ok || !j?.success || typeof j.storage_path !== "string" || !j.storage_path ||
          j.mime !== file.type || j.size !== file.size) {
        setError("Upload nicht bestätigt. Bitte erneut auswählen.");
        return;
      }
      setStoragePath(j.storage_path);
      setUploadedName(file.name);
    } catch {
      setError("Upload fehlgeschlagen. Bitte erneut auswählen.");
    } finally {
      setUploading(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitted || submitting || uploading || hint) return;
    setError(null);
    setSubmitting(true);
    try {
      const r = await submitContent({
        kind,
        source_url: isUploadKind ? undefined : sourceUrl,
        video_storage_path: isUploadKind ? storagePath : undefined,
        manual_note: note,
      });
      if (!r.ok || !r.id) {
        setError(r.error || "Konnte nicht speichern.");
        return;
      }
      setSubmitted(true);
      router.push(`/portal/services/content-helper/${r.id}`);
    } catch {
      setError("Speicherstand unklar. Bitte vor einem neuen Versuch den Verlauf prüfen.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="[&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-4 [&_:focus-visible]:outline-champagne" onSubmit={submit}>
      <fieldset disabled={uploading || submitting || submitted} className="border border-champagne/15 p-5 md:p-7 space-y-7">
      <fieldset className="min-w-0">
        <legend className="eyebrow block mb-3">Was reichst du ein?</legend>
        <div className="flex flex-wrap gap-2">
          {([
            { v: "video_link", l: "Video-Link" },
            { v: "video_file", l: "Video-Upload" },
            { v: "image", l: "Bild" },
            { v: "profile", l: "Profil-Check" },
          ] as Array<{ v: Kind; l: string }>).map((k) => (
            <button
              key={k.v}
              aria-pressed={kind === k.v}
              type="button"
              onClick={() => { if (kind === k.v) return; setError(null); setKind(k.v); setStoragePath(""); setUploadedName(null); setSourceUrl(""); }}
              className={`px-4 py-2.5 text-sm border transition-all ${
                kind === k.v
                  ? "border-champagne bg-champagne/10 text-champagne"
                  : "border-champagne/20 text-cream/70 hover:border-champagne/50 hover:text-cream"
              }`}
            >
              {kind === k.v && <span aria-hidden="true" className="mr-1.5">✓</span>}
              {k.l}
            </button>
          ))}
        </div>
      </fieldset>

      {!isUploadKind && (
        <div>
          <label htmlFor="content-url" className="eyebrow block mb-2">
            {kind === "profile" ? "TikTok-Profil-URL" : "Video-URL"}
          </label>
          <input
            id="content-url"
            aria-describedby="content-url-hint"
            type="url"
            required
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
            placeholder={kind === "profile" ? "https://www.tiktok.com/@..." : "https://www.tiktok.com/@.../video/..."}
            className="w-full bg-transparent border-b border-champagne/20 focus:border-champagne text-cream py-2.5 placeholder-cream/25"
          />
          <p id="content-url-hint" className="text-cream/70 text-xs mt-2">
            Direkter, öffentlich erreichbarer HTTPS-Link.
          </p>
        </div>
      )}

      {isUploadKind && (
        <div>
          <label htmlFor="content-file" className="eyebrow block mb-2">
            {kind === "video_file" ? "Video-Datei" : "Bild-Datei"}
          </label>
          <input
            id="content-file"
            aria-describedby="content-file-hint"
            type="file"
            accept={kind === "video_file"
              ? "video/mp4,video/quicktime,video/webm,video/x-m4v"
              : "image/jpeg,image/png,image/webp,image/gif"}
            onChange={onFile}
            disabled={uploading}
            className="block text-cream/70 text-sm file:mr-4 file:py-2 file:px-4 file:border file:border-champagne/30 file:bg-transparent file:text-champagne file:text-[10px] file:uppercase file:tracking-[0.25em] file:hover:border-champagne file:cursor-pointer"
          />
          <p id="content-file-hint" className="text-cream/70 text-xs mt-2">
            {kind === "video_file" ? "Max. 200 MB · MP4 / MOV / WebM / M4V." : "Max. 5 MB · JPEG / PNG / WebP / GIF."}
          </p>
        </div>
      )}

      <div>
        <label htmlFor="content-note" className="eyebrow block mb-2">Hinweis (optional)</label>
        <textarea
          id="content-note"
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, 500))}
          rows={3}
          maxLength={500}
          placeholder="Was sollen wir besonders pruefen? Hook? Schnitt? Watchtime-Strategie?"
          className="w-full bg-transparent border-b border-champagne/20 focus:border-champagne text-cream py-2.5 placeholder-cream/25 resize-none"
        />
      </div>

      {error && <p role="alert" className="text-champagne text-sm">{error}</p>}
      <p role="status" id="content-status" className="text-cream/80 text-sm break-words">
        {submitted ? "Eingereicht. Die Detailseite wird geöffnet."
          : submitting ? "Wird eingereicht…"
          : uploading ? "Datei wird hochgeladen…"
          : uploadedName ? `Hochgeladen: ${uploadedName}` : hint}
      </p>

      <button
        type="submit"
        aria-describedby="content-status"
        disabled={submitted || submitting || uploading || !!hint}
        className="btn-cta btn-shimmer disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {submitting ? "Sende…" : "Einreichen"}
        {!submitting && <span className="btn-cta-arrow" aria-hidden>→</span>}
      </button>
      </fieldset>
    </form>
  );
}
