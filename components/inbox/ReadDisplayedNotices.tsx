"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Entry = { id: string; bundle_count: number };

type Coverage = { version: string; parts: [number, number][] };

// Auch bei langen Texten muss jede Zeile im sichtbaren Bereich gewesen sein.
// Beim Springen über Text oder Scrollen im Hintergrund bleiben Lücken offen.
function displayed(node: HTMLElement, seen: WeakMap<HTMLElement, Coverage>, version: string, top: number) {
  const box = node.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0;
  const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight);
  if (!box.height || !box.width || box.left < left || box.right > left + (viewport?.width ?? window.innerWidth)
    || box.bottom <= top || box.top >= bottom || (node.checkVisibility && !node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))) return false;

  version += ":" + box.width + ":" + box.height;
  const prior = seen.get(node);
  const parts = prior?.version === version ? prior.parts : [];
  parts.push([Math.max(0, top - box.top), Math.min(box.height, bottom - box.top)]);
  parts.sort((a, b) => a[0] - b[0]);
  const merged: Coverage["parts"] = [];
  for (const part of parts) {
    const last = merged.at(-1);
    if (last && last[1] >= part[0]) last[1] = Math.max(last[1], part[1]);
    else merged.push(part);
  }
  seen.set(node, { version, parts: merged });
  return merged[0][0] === 0 && merged[0][1] >= box.height;
}

// Erst nach Anzeige im sichtbaren Tab, nie beim Vorladen der Serverkomponente.
// Neue Einträge und inzwischen erweiterte Bündel bleiben ungelesen.
export function ReadDisplayedNotices({ userId, entries }: { userId: string; entries: Entry[] }) {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const key = JSON.stringify(entries);
  const anchor = useRef<HTMLSpanElement>(null);
  const seen = useRef(new WeakMap<HTMLElement, Coverage>());

  useEffect(() => {
    let disposed = false;
    const section = anchor.current?.parentElement;
    if (!section) return;
    const unread = new Map((JSON.parse(key) as Entry[]).map(entry => [entry.id, entry]));
    const header = document.querySelector("header.sticky");
    let frame = 0;
    let writing = false;
    let stopped = false;
    const ready = new Set<string>();
    function scan() {
      frame = 0;
      if (disposed || stopped || document.visibilityState !== "visible") return;
      const top = Math.max(window.visualViewport?.offsetTop ?? 0, header?.getBoundingClientRect().bottom ?? 0);
      for (const node of section!.querySelectorAll<HTMLElement>("[data-unread-notice]")) {
        const entry = unread.get(node.dataset.unreadNotice!);
        if (entry && displayed(node, seen.current, userId + ":" + entry.id + ":" + entry.bundle_count, top)) {
          ready.add(entry.id);
        }
      }
      void read();
    }
    function schedule() {
      if (!frame && !disposed && !stopped && document.visibilityState === "visible") frame = window.requestAnimationFrame(scan);
    }
    function fail() {
      stopped = true;
      if (!disposed) setFailed(true);
    }
    setFailed(false);
    async function read() {
      if (writing || !ready.size || disposed || stopped || document.visibilityState !== "visible") return;
      writing = true;
      const groups = new Map<number, string[]>();
      for (const id of ready) {
        const entry = unread.get(id)!;
        const ids = groups.get(entry.bundle_count) ?? [];
        ids.push(entry.id);
        groups.set(entry.bundle_count, ids);
      }

      try {
        const db = createClient();
        const read_at = new Date().toISOString();
        for (const [size, ids] of groups) {
          if (disposed || document.visibilityState !== "visible") return;
          for (const id of ids) {
            unread.delete(id);
            ready.delete(id);
          }
          const result = await db.from("notifications").update({ status: "read", read_at }, { count: "exact" })
            .eq("user_id", userId).eq("status", "unread").eq("bundle_count", size).in("id", ids);
          if (result.error) {
            fail();
            return;
          }
          if (result.count !== ids.length) {
            // Weniger getroffen: vielleicht hat ein zweiter Tab schon markiert. Nur melden, wenn noch etwas ungelesen ist.
            const rest = await db.from("notifications").select("id", { count: "exact", head: true })
              .eq("user_id", userId).eq("status", "unread").in("id", ids);
            if (rest.error || rest.count !== 0) {
              fail();
              return;
            }
          }
        }
        if (!disposed && !ready.size) router.refresh();
      } catch {
        fail();
      } finally {
        writing = false;
        if (ready.size) schedule();
      }
    }
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    const resize = new ResizeObserver(schedule);
    resize.observe(section);
    if (header) resize.observe(header);
    schedule();
    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      resize.disconnect();
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, [key, userId, router]);

  return <><span ref={anchor} hidden />{failed && <p role="status">Lesestand nicht vollständig bestätigt. Bitte neu laden.</p>}</>;
}
