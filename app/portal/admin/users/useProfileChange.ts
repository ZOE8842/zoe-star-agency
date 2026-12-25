"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

export function useProfileChange() {
  const router = useRouter();
  const running = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(change: () => Promise<{ success?: boolean; error?: string }>, commit: () => void) {
    if (running.current) return;
    running.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await change();
      if (!result.success) return setError(result.error || "Änderung nicht bestätigt.");
      commit();
      router.refresh();
    } catch {
      setError("Antwort fehlt. Bitte den aktuellen Stand neu laden.");
    } finally {
      running.current = false;
      setSaving(false);
    }
  }
  return { saving, error, save };
}
