// ZOE Scout 1.1 · gemeinsamer Vertrag Server/Browser.
// Typen 1:1 aus der Uebergabe ZOE-Scout-1.1/ZoeOverlay.tsx herausgeloest, damit
// scout.d.mts und client.d.mts (Server) nicht von einer Client-Komponente
// abhaengen. Inhalt unveraendert, nur Exporte ergaenzt.

export type ScoutMarket = "DE" | "FR";
export type ScoutView = "live" | "master" | "mine" | "off" | "today" | "own" | "push";
export type ScoutDecision = "active" | "off" | "mine";

export type ScoutProfile = {
  session: string | null;
  id: string;
  version: number;
  handle: string;
  avatar?: string;
  market: ScoutMarket;
  own: boolean;
  live: boolean;
  status: ScoutDecision;
  // free_old (ZOE-Patch S6): Freigabe je Creator aelter als 14 Tage, eigene Stufe, kein Scout-Treffer
  eligible: "own" | "bound" | "unknown" | "free" | "free_old";
  // ZOE-Patch S6: Zeitpunkt (ms) und Quelle der juengsten Pruefung; null = ohne Pruefung
  checkedAt: number | null;
  checkSource: "master" | "talentsuche" | "pruefdienst" | null;
  diamonds: number | null;
  eyes: number | null;
  minutes: number | null;
  days: number | null;
  sessions: number | null;
  likes: number | null;
  views: number | null;
  league?: string;
  watch?: string | null;
  gift?: { name: string; amount: number; unit: string };
  history: { date: string; minutes: number | null; diamonds: number | null }[];
};

export type Request = {
  market: ScoutMarket;
  view: ScoutView;
  search: string;
  only: boolean;
  order: "diamonds" | "minutes" | "eyes" | "name";
  offset: number;
  limit: number;
};

export type Response = {
  sourceOK: boolean;
  feedOK: boolean;
  teamOK: boolean;
  readOnly: boolean;
  // ZOE-Patch S5: Quellenzustand, uebersprungene Feed-Zeilen, Umfang der Profilliste
  feedSkipped?: number;
  feedState?: "ok" | "outside_window" | "paused" | "failure" | "unknown" | null;
  /** Naechster Beginn des Scout-Fensters (ms, UTC), nur bei feedState outside_window. */
  feedNext?: number | null;
  /** Beginn des laufenden Scout-Fensters (ms, UTC) in der Anlaufzeit. */
  feedSince?: number | null;
  scope?: string | null;
  total: number;
  items: ScoutProfile[];
  // freeOld (ZOE-Patch S6): aktive LIVE-Profile mit Freigabe aelter als 14 Tage
  counts: Record<"master" | "off" | "mine" | "own" | "live" | "pending" | "watch" | "freeOld", number>;
  summary: {
    asOf: string;
    today: number | null;
    yesterday: number | null;
    active: number | null;
    month: number | null;
    growth: number | null;
    rate: number | null;
    bonus: number | null;
    forecast: number | null;
  };
};

type Player = (host: HTMLElement, profile: ScoutProfile) => () => void;

export type ZoeAdapter = {
  query(input: Request): Promise<Response>;
  decide(input: {
    id: string;
    state: ScoutDecision;
    version: number;
    market: ScoutMarket;
    session: string | null;
  }): Promise<{ revision: number; previous: ScoutDecision }>;
  subscribe?(invalidate: () => void): () => void;
  attachPreview?: Player;
  attachTile?: Player;
  readSlots?(id: string): Promise<string[]>;
  saveSlots?(id: string, slots: string[]): Promise<void>;
};
