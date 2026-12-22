// Akademie · Senden-Plan (reine Funktionen, Browser und Server rechnen damit gleich). Agent 07, 22.12.2026.
// Aus der Vorbereitung werden alle entfernt, die für dieselbe Lektion schon einen Auftrag haben
// (wartet, läuft oder gesendet). Die Bestätigung im Dialog lautet genau "SENDEN <Anzahl>".

import type { Vorbereitet, Vorbereitung } from "@/lib/akademie/tabelle";

export const MAX_SENDEN = 30;
export interface SendenPlan { items: Vorbereitet[]; schonBeauftragt: string[]; zuViele: boolean }

export function sendenPlan(v: Vorbereitung, belegt: ReadonlySet<string>): SendenPlan {
  const items: Vorbereitet[] = [], schonBeauftragt: string[] = [];
  for (const i of v.items) {
    // gleicher Aufbau wie belegKey(): "<Markt>:<ID>|<Lektion>", i.key ist "<Markt>:<ID>"
    if (belegt.has(`${i.key}|${i.lektion}`)) schonBeauftragt.push(i.handle);
    else items.push(i);
  }
  return { items, schonBeauftragt, zuViele: items.length > MAX_SENDEN };
}

export const bestaetigungsText = (n: number) => `SENDEN ${n}`;

// Inhalt, den der Dialog zeigt, als sortierte Liste. Die Serveraktion vergleicht ihn mit ihrem eigenen Plan.
export const planInhalt = (items: Vorbereitet[]) => items.map((i) => `${i.key}|${i.handle}|${i.lektion}|${i.paket}|${i.sprache}|${i.format}`).sort();

// Inhalt für den Dialog: je Paket, wie viele Creator es bekommen
export function paketUebersicht(items: Vorbereitet[]): { paket: string; titel: string; anzahl: number }[] {
  const m = new Map<string, { paket: string; titel: string; anzahl: number }>();
  for (const i of items) {
    const e = m.get(i.paket) ?? { paket: i.paket, titel: i.titel, anzahl: 0 };
    e.anzahl += 1;
    m.set(i.paket, e);
  }
  return [...m.values()].sort((a, b) => a.paket.localeCompare(b.paket));
}
