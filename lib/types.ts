export type Phase = "lobby" | "bidding" | "review" | "done";

export type Settings = {
  credits: number; // starting credits per captain
  minBid: number; // lowest opening bid
  increment: number; // a new bid must beat the top bid by at least this much
  durationSec: number; // length of a bidding round
  antiSnipeSec: number; // a bid in the final N seconds pushes the end back to N seconds (0 = off)
};

export type Captain = { id: string; name: string; token: string; color: string };
export type Player = { id: string; name: string; note?: string };

export type HighBid = { captainId: string; amount: number; at: number };
export type Sale = { captainId: string; price: number; via: "bid" | "assigned"; round: number };

export type LogEntry = {
  t: number;
  kind: "bid" | "info";
  text?: string;
  playerId?: string;
  captainId?: string;
  amount?: number;
};

/** The full stored record, secrets included. Never sent to the browser as-is. */
export type Draft = {
  id: string;
  name: string;
  adminKey: string;
  createdAt: number;
  settings: Settings;
  captains: Captain[];
  players: Player[];
  phase: Phase;
  round: number;
  endsAt: number | null;
  high: Record<string, HighBid>; // open round: playerId -> leading bid
  sold: Record<string, Sale>; // closed: playerId -> owner
  log: LogEntry[];
};

export type PublicCaptain = Omit<Captain, "token"> & { token?: string };

/** What the API returns. Tokens are only included for the admin. */
export type DraftView = Omit<Draft, "adminKey" | "captains"> & {
  captains: PublicCaptain[];
  serverNow: number;
  meId: string | null;
  isAdmin: boolean;
  roster: { base: number; extra: number }; // base players per team, and how many teams get one more
};
