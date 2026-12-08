/**
 * lobby: captains are joining.
 * live:  the auction is running (or paused). One player is up at a time.
 * done:  the admin locked the teams.
 */
export type Phase = "lobby" | "live" | "done";

export type Settings = {
  credits: number; // starting credits per captain
  minBid: number; // lowest opening bid
  increment: number; // a new bid must beat the top bid by at least this much
  bidSeconds: number; // the clock for each player; every bid resets it to this
};

export type Captain = { id: string; name: string; token: string; color: string };
export type Player = { id: string; name: string; note?: string };

export type HighBid = { captainId: string; amount: number; at: number };
export type Sale = { captainId: string; price: number; via: "bid" | "placed"; at: number };

/** The player currently up for bidding. Bids are accepted from opensAt until endsAt. */
export type Lot = { playerId: string; since: number; opensAt: number; endsAt: number; top: HighBid | null; bids: number };

/** How the previous player went, shown during the short gap before the next one. */
export type LastResult = { playerId: string; captainId: string | null; price: number; at: number };

export type LogEntry = {
  t: number;
  kind: "bid" | "sold" | "info";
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
  paused: boolean;
  lot: Lot | null;
  last: LastResult | null;
  sold: Record<string, Sale>; // playerId -> owner
  unsold: string[]; // players who got no bids, in the order they came up
  log: LogEntry[];
};

export type PublicCaptain = Omit<Captain, "token"> & { token?: string };

/** What the API returns. Tokens are only included for the admin. */
export type DraftView = Omit<Draft, "adminKey" | "captains"> & {
  captains: PublicCaptain[];
  ver: number;
  serverNow: number;
  meId: string | null;
  isAdmin: boolean;
  roster: { base: number; extra: number }; // base players per team, and how many teams get one more
};
