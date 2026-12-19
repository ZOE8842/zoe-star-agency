"use server";

// Push 1.2 · Serveraktionen des persönlichen Wochenlinks. Keine Anmeldung nötig:
// Berechtigung = gültiger, nicht widerrufener Link. Zuordnung, Frist, Markt und Eingaben prüft der Server
// (Datenbankfunktionen aus Migration 0070). Das Link-Geheimnis kommt nur im Body und wird nicht protokolliert.

import { getLink, saveLink } from "@/lib/push/store";

export async function getLinkAction(token: unknown) {
  try {
    return await getLink(token);
  } catch {
    return { ok: false as const, reason: "failed" as const };
  }
}

export async function saveLinkAction(token: unknown, decision: unknown, slots: unknown, expectedVersion: unknown) {
  try {
    return await saveLink(token, decision, slots, expectedVersion);
  } catch {
    return { ok: false as const, reason: "failed" as const };
  }
}
