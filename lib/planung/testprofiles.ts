// Isolierte Testprofile für die lokale Abnahme der Planungsseite (Antwort 23:30, Nachtrag).
// Fiktiv, keine echten Creator. Nur mit ZOE_PLANUNG_TESTPROFILE=1 und nie in Produktion (VERCEL_ENV).

import type { PlanInput } from "./core";

export const testProfilesEnabled = () =>
  process.env.ZOE_PLANUNG_TESTPROFILE === "1" && process.env.VERCEL_ENV !== "production";

export function testSnapshot(today: string): PlanInput {
  const ids = ["7100000000000000001", "7100000000000000002", "7100000000000000003"];
  const handles = ["test.creator", "test.tuerkce", "test.francais"];
  return {
    today, asOf: "Testprofile (fiktiv)", market: "DE",
    groups: [{ market: "DE", label: "Testgruppe", current: true, ids }],
    people: ids.map((id, i) => ({ market: "DE" as const, id, handle: handles[i], active: true, tier: "Creator",
      days: null, minutes: null, diamonds: null, agency: null, sent: null })),
    lessons: [], plans: {},
  };
}
