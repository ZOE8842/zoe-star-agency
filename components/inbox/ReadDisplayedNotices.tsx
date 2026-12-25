"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Entry = { id: string; bundle_count: number };

// Erst beim Öffnen im sichtbaren Tab, nie beim Vorladen der Serverkomponente.
// Neue Einträge und inzwischen erweiterte Bündel bleiben ungelesen.
export function ReadDisplayedNotices({ userId, entries }: { userId: string; entries: Entry[] }) {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const key = JSON.stringify(entries);

  useEffect(() => {
    let disposed = false;
    let started = false;
    setFailed(false);
    async function read() {
      if (started || disposed || document.visibilityState !== "visible") return;
      started = true;
      const groups = new Map<number, string[]>();
      for (const entry of JSON.parse(key) as Entry[]) {
        const ids = groups.get(entry.bundle_count) ?? [];
        ids.push(entry.id);
        groups.set(entry.bundle_count, ids);
      }
      if (!groups.size) return;
      try {
        const db = createClient();
        const read_at = new Date().toISOString();
        for (const [size, ids] of groups) {
          if (disposed) return;
          const result = await db.from("notifications").update({ status: "read", read_at }, { count: "exact" })
            .eq("user_id", userId).eq("status", "unread").eq("bundle_count", size).in("id", ids);
          if (result.error) {
            if (!disposed) setFailed(true);
            return;
          }
          if (result.count !== ids.length) {
            // Weniger getroffen: vielleicht hat ein zweiter Tab schon markiert. Nur melden, wenn noch etwas ungelesen ist.
            const rest = await db.from("notifications").select("id", { count: "exact", head: true })
              .eq("user_id", userId).eq("status", "unread").in("id", ids);
            if (rest.error || rest.count !== 0) {
              if (!disposed) setFailed(true);
              return;
            }
          }
        }
        if (!disposed) router.refresh();
      } catch {
        if (!disposed) setFailed(true);
      }
    }
    const onVisible = () => { void read(); };
    document.addEventListener("visibilitychange", onVisible);
    queueMicrotask(onVisible);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key, userId, router]);

  return failed ? <p role="status">Lesestand nicht vollständig bestätigt. Bitte neu laden.</p> : null;
}
