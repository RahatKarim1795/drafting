import type { Captain, Draft, DraftView, Lot, Player, Sale, Settings } from "./types";
import { randomId } from "./ids";

export class DraftError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const TEAM_COLORS = [
  "#E4572E", // tomato
  "#2F5BD3", // cobalt
  "#E3A008", // amber
  "#7A4CD0", // violet
  "#0F9488", // teal
  "#D6357F", // magenta
  "#6B7A1F", // olive
  "#1E8FD6", // sky
  "#9A4A1C", // rust
  "#4A5568", // slate
];

/** Between players: time to show who won, then a moment to get ready. */
export const GAP_MS = 4000;
/** After start or resume, a short "get ready" before bids open. */
export const READY_MS = 3000;
const LOG_LIMIT = 150;

/* ------------------------------------------------------------------ create */

export type CreateInput = {
  name: string;
  captains: string[];
  players: { name: string; note?: string }[];
  settings: Partial<Settings>;
};

function int(v: unknown, fallback: number, min: number, max: number) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function createDraft(input: CreateInput, now: number): Draft {
  const name = String(input.name ?? "").trim().slice(0, 80) || "Team draft";
  const captainNames = (input.captains ?? []).map((c) => String(c).trim().slice(0, 40)).filter(Boolean);
  const players = (input.players ?? [])
    .map((p) => ({ name: String(p.name ?? "").trim().slice(0, 60), note: p.note ? String(p.note).trim().slice(0, 60) : undefined }))
    .filter((p) => p.name);

  if (captainNames.length < 2) throw new DraftError("Add at least 2 captains.");
  if (captainNames.length > TEAM_COLORS.length) throw new DraftError(`Up to ${TEAM_COLORS.length} captains are supported.`);
  if (new Set(captainNames.map((c) => c.toLowerCase())).size !== captainNames.length)
    throw new DraftError("Captain names must be different from each other.");
  if (players.length < captainNames.length) throw new DraftError("Add at least one player per captain.");
  if (players.length > 200) throw new DraftError("Up to 200 players are supported.");

  const s = input.settings ?? {};
  const settings: Settings = {
    credits: int(s.credits, 100, 1, 1_000_000),
    minBid: int(s.minBid, 1, 1, 1_000_000),
    increment: int(s.increment, 1, 1, 1_000_000),
    bidSeconds: int(s.bidSeconds, 15, 5, 120),
  };
  const biggestTeam = Math.ceil(players.length / captainNames.length);
  if (settings.minBid * biggestTeam > settings.credits)
    throw new DraftError(
      `Each captain needs at least ${settings.minBid * biggestTeam} credits to fill a team of ${biggestTeam} at the opening bid.`,
    );

  const captains: Captain[] = captainNames.map((n, i) => ({
    id: `c${i + 1}`,
    name: n,
    token: randomId(16),
    color: TEAM_COLORS[i],
  }));
  const playerList: Player[] = players.map((p, i) => ({ id: `p${i + 1}`, name: p.name, note: p.note || undefined }));

  return {
    id: randomId(8, "abcdefghjkmnpqrstuvwxyz23456789"),
    name,
    adminKey: randomId(24),
    createdAt: now,
    settings,
    captains,
    players: playerList,
    phase: "lobby",
    paused: false,
    lot: null,
    last: null,
    sold: {},
    unsold: [],
    log: [{ t: now, kind: "info", text: "Draft created." }],
  };
}

/* ------------------------------------------------------------- derived */

/** The parts of a draft the roster rules need; both the stored draft and the browser view fit. */
type Board = {
  captains: { id: string }[];
  players: Player[];
  sold: Record<string, Sale>;
  settings: Settings;
  unsold: string[];
  lot: Lot | null;
};

export function rosterShape(d: Pick<Board, "players" | "captains">) {
  const n = d.players.length;
  const c = d.captains.length;
  return { base: Math.floor(n / c), extra: n % c };
}

export function teamCounts(d: Pick<Board, "captains" | "sold">) {
  const count: Record<string, number> = {};
  const spent: Record<string, number> = {};
  for (const c of d.captains) {
    count[c.id] = 0;
    spent[c.id] = 0;
  }
  for (const s of Object.values(d.sold)) {
    count[s.captainId] = (count[s.captainId] ?? 0) + 1;
    spent[s.captainId] = (spent[s.captainId] ?? 0) + s.price;
  }
  return { count, spent };
}

/**
 * Teams are kept as even as possible: everyone gets `base` players, and `extra`
 * teams may hold one more. Whoever fills an extra slot first keeps it.
 */
export function hasRoomFor(d: Pick<Board, "captains" | "sold" | "players">, captainId: string, count = teamCounts(d).count) {
  const { base, extra } = rosterShape(d);
  const n = count[captainId] ?? 0;
  if (n < base) return true;
  if (n > base || extra === 0) return false;
  const extrasTaken = d.captains.filter((c) => c.id !== captainId && (count[c.id] ?? 0) > base).length;
  return extrasTaken < extra;
}

/**
 * What a captain can still do. A captain must keep the opening bid for every
 * other empty spot on their team, so nobody spends everything on one player.
 */
export function budget(d: Board, captainId: string) {
  const { count, spent } = teamCounts(d);
  const { base } = rosterShape(d);
  const n = count[captainId] ?? 0;
  const free = d.settings.credits - (spent[captainId] ?? 0);
  const spotsAfterThis = Math.max(0, base - n - 1);
  const reserve = spotsAfterThis * d.settings.minBid;
  return {
    count: n,
    spent: spent[captainId] ?? 0,
    free,
    reserve,
    spotsAfterThis,
    maxBid: Math.max(0, free - reserve),
    room: hasRoomFor(d, captainId, count),
  };
}

/** Players still waiting for their turn (not sold, not passed over, not up right now). */
export function poolOf(d: Pick<Board, "players" | "sold" | "unsold" | "lot">) {
  const skip = new Set(d.unsold);
  return d.players.filter((p) => !d.sold[p.id] && !skip.has(p.id) && d.lot?.playerId !== p.id);
}

/** When the server next has to step in on its own (close the current player). 0 = nothing scheduled. */
export function dueAt(d: Draft) {
  return d.phase === "live" && !d.paused && d.lot ? d.lot.endsAt : 0;
}

function pushLog(log: Draft["log"], entry: Draft["log"][number]) {
  const next = [...log, entry];
  return next.length > LOG_LIMIT ? next.slice(next.length - LOG_LIMIT) : next;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* -------------------------------------------------------- transitions */

/** Ends bidding on the current player: the top bidder gets them, or they go to the back of the line. */
function closeLot(d: Draft, at: number): Draft {
  const lot = d.lot;
  if (!lot) return d;
  const player = d.players.find((p) => p.id === lot.playerId);
  const name = player?.name ?? "That player";
  if (lot.top) {
    const cap = d.captains.find((c) => c.id === lot.top!.captainId);
    return {
      ...d,
      lot: null,
      sold: { ...d.sold, [lot.playerId]: { captainId: lot.top.captainId, price: lot.top.amount, via: "bid", at } },
      last: { playerId: lot.playerId, captainId: lot.top.captainId, price: lot.top.amount, at },
      log: pushLog(d.log, {
        t: at,
        kind: "sold",
        playerId: lot.playerId,
        captainId: lot.top.captainId,
        amount: lot.top.amount,
        text: `${name} goes to ${cap?.name ?? "a captain"} for ${lot.top.amount}.`,
      }),
    };
  }
  return {
    ...d,
    lot: null,
    unsold: [...d.unsold, lot.playerId],
    last: { playerId: lot.playerId, captainId: null, price: 0, at },
    log: pushLog(d.log, { t: at, kind: "info", text: `No bids on ${name}. They'll come back at the end.` }),
  };
}

/** Puts the next player up, picked at random from the pool. */
function openNext(d: Draft, now: number, gap: number): Draft {
  if (d.phase !== "live" || d.paused || d.lot) return d;
  const pool = poolOf(d);
  if (pool.length === 0) return d;

  // If only one team still has room, everyone left goes there without bidding.
  const { count } = teamCounts(d);
  const open = d.captains.filter((c) => hasRoomFor(d, c.id, count));
  if (open.length === 1) {
    const cap = open[0];
    const rest = [...pool.map((p) => p.id), ...d.unsold];
    let next: Draft = d;
    let placed = 0;
    for (const pid of rest) {
      if (!hasRoomFor(next, cap.id)) break;
      next = { ...next, sold: { ...next.sold, [pid]: { captainId: cap.id, price: 0, via: "placed", at: now } } };
      placed++;
    }
    return {
      ...next,
      unsold: next.unsold.filter((pid) => !next.sold[pid]),
      log: pushLog(next.log, {
        t: now,
        kind: "info",
        text: `Only ${cap.name}'s team has room left, so the last ${plural(placed, "player")} join them for free.`,
      }),
    };
  }

  const pick = pool[Math.floor(Math.random() * pool.length)];
  const opensAt = now + gap;
  return {
    ...d,
    lot: { playerId: pick.id, since: now, opensAt, endsAt: opensAt + d.settings.bidSeconds * 1000, top: null, bids: 0 },
  };
}

/** Moves the auction along if the current player's clock has run out. Pure. */
export function settle(d: Draft, now: number): Draft {
  if (d.phase !== "live" || d.paused || !d.lot || now < d.lot.endsAt) return d;
  return openNext(closeLot(d, d.lot.endsAt), now, GAP_MS);
}

export function toView(d: Draft, now: number, ver: number, who: { meId?: string | null; isAdmin?: boolean }): DraftView {
  const { adminKey: _adminKey, captains, log, ...rest } = d;
  void _adminKey;
  return {
    ...rest,
    log: log.slice(-40),
    captains: captains.map(({ token, ...c }) => (who.isAdmin ? { ...c, token } : c)),
    ver,
    serverNow: now,
    meId: who.meId ?? null,
    isAdmin: !!who.isAdmin,
    roster: rosterShape(d),
  };
}

/* ----------------------------------------------------------------- bid */

export function placeBid(d: Draft, captainId: string, playerId: string, rawAmount: unknown, now: number): Draft {
  if (d.phase === "lobby") throw new DraftError("The auction hasn't started yet.");
  if (d.phase === "done") throw new DraftError("The auction is over.");
  if (d.paused) throw new DraftError("Bidding is paused.");

  const lot = d.lot;
  if (!lot || lot.playerId !== playerId) throw new DraftError("That player isn't up anymore.", 409);
  const name = d.players.find((p) => p.id === playerId)?.name ?? "this player";
  if (now < lot.opensAt) throw new DraftError(`Bidding on ${name} opens in ${Math.ceil((lot.opensAt - now) / 1000)}s.`);
  if (now >= lot.endsAt) throw new DraftError(`Time's up on ${name}.`);

  const amount = Math.floor(Number(rawAmount));
  if (!Number.isFinite(amount) || amount <= 0) throw new DraftError("Enter a whole number of credits.");
  if (lot.top?.captainId === captainId) throw new DraftError("You already have the top bid.");
  const lowest = lot.top ? lot.top.amount + d.settings.increment : d.settings.minBid;
  if (amount < lowest) throw new DraftError(`Someone got there first. Bid at least ${lowest}.`, 409);

  const b = budget(d, captainId);
  if (!b.room) throw new DraftError("Your team is full.");
  if (amount > b.maxBid)
    throw new DraftError(
      b.reserve > 0
        ? `You can bid up to ${b.maxBid}. Keep ${b.reserve} for your other ${plural(b.spotsAfterThis, "empty spot")}.`
        : `You only have ${b.free} credits left.`,
    );

  return {
    ...d,
    lot: { ...lot, top: { captainId, amount, at: now }, endsAt: now + d.settings.bidSeconds * 1000, bids: lot.bids + 1 },
    log: pushLog(d.log, { t: now, kind: "bid", playerId, captainId, amount }),
  };
}

/* --------------------------------------------------------------- admin */

export type AdminAction =
  | { action: "start" }
  | { action: "pause" }
  | { action: "resume" }
  | { action: "sellNow" }
  | { action: "skip" }
  | { action: "assign"; playerId: string; captainId: string }
  | { action: "unassign"; playerId: string }
  | { action: "rerunUnsold" }
  | { action: "autoAssign" }
  | { action: "lock" }
  | { action: "reopen" };

export function adminAct(d: Draft, a: AdminAction, now: number): Draft {
  const info = (x: Draft, text: string): Draft => ({ ...x, log: pushLog(x.log, { t: now, kind: "info", text }) });
  const nameOf = (pid: string) => d.players.find((p) => p.id === pid)?.name ?? "That player";
  const live = () => {
    if (d.phase === "lobby") throw new DraftError("Start the auction first.");
    if (d.phase === "done") throw new DraftError("Unlock the teams first.");
  };

  switch (a.action) {
    case "start": {
      if (d.phase !== "lobby") throw new DraftError("The auction has already started.");
      return openNext(info({ ...d, phase: "live", paused: false }, "The auction has started."), now, READY_MS);
    }
    case "pause": {
      live();
      if (d.paused) return d;
      return info({ ...d, paused: true }, "The admin paused bidding.");
    }
    case "resume": {
      live();
      if (!d.paused) return d;
      const next = info({ ...d, paused: false }, "Bidding is back on.");
      if (next.lot) {
        // A fresh clock for the player who was up, so nobody is caught out.
        const opensAt = now + READY_MS;
        return { ...next, lot: { ...next.lot, opensAt, endsAt: opensAt + d.settings.bidSeconds * 1000 } };
      }
      return openNext(next, now, READY_MS);
    }
    case "sellNow": {
      live();
      if (!d.lot) throw new DraftError("Nobody is up right now.");
      const closed = closeLot(d, now);
      return d.paused ? closed : openNext(closed, now, GAP_MS);
    }
    case "skip": {
      live();
      if (!d.lot) throw new DraftError("Nobody is up right now.");
      const skipped = info(
        { ...d, lot: null, last: null, unsold: [...d.unsold, d.lot.playerId] },
        `The admin skipped ${nameOf(d.lot.playerId)}. They'll come back at the end.`,
      );
      return d.paused ? skipped : openNext(skipped, now, READY_MS);
    }
    case "assign": {
      live();
      const p = d.players.find((x) => x.id === a.playerId);
      const c = d.captains.find((x) => x.id === a.captainId);
      if (!p || !c) throw new DraftError("Unknown player or captain.", 404);
      if (d.sold[p.id]) throw new DraftError(`${p.name} already has a team.`);
      if (d.lot?.playerId === p.id) throw new DraftError(`${p.name} is up for bidding right now.`);
      if (!hasRoomFor(d, c.id)) throw new DraftError(`${c.name}'s team is full.`);
      const next = info(
        {
          ...d,
          sold: { ...d.sold, [p.id]: { captainId: c.id, price: 0, via: "placed", at: now } },
          unsold: d.unsold.filter((x) => x !== p.id),
        },
        `The admin put ${p.name} on ${c.name}'s team.`,
      );
      return openNext(next, now, READY_MS);
    }
    case "unassign": {
      live();
      const s = d.sold[a.playerId];
      if (!s) throw new DraftError("That player doesn't have a team.");
      const sold = { ...d.sold };
      delete sold[a.playerId];
      const c = d.captains.find((x) => x.id === s.captainId);
      const refund = s.price ? ` ${s.price} credits refunded.` : "";
      const next = info(
        { ...d, sold },
        `The admin took ${nameOf(a.playerId)} off ${c ? `${c.name}'s` : "their"} team.${refund} They're back in the pool.`,
      );
      return openNext(next, now, READY_MS);
    }
    case "rerunUnsold": {
      live();
      if (!d.unsold.length) throw new DraftError("There are no players without bids.");
      return openNext(
        info({ ...d, unsold: [] }, `${plural(d.unsold.length, "player")} without bids are back up for auction.`),
        now,
        READY_MS,
      );
    }
    case "autoAssign": {
      live();
      if (d.lot || poolOf(d).length) throw new DraftError("Wait until every player has been up.");
      if (!d.unsold.length) throw new DraftError("Every player already has a team.");
      let next: Draft = d;
      for (const pid of shuffle(d.unsold)) {
        const { count } = teamCounts(next);
        const open = next.captains.filter((c) => hasRoomFor(next, c.id, count));
        if (!open.length) break;
        const fewest = Math.min(...open.map((c) => count[c.id]));
        const pool = open.filter((c) => count[c.id] === fewest);
        const pick = pool[Math.floor(Math.random() * pool.length)];
        next = {
          ...next,
          sold: { ...next.sold, [pid]: { captainId: pick.id, price: 0, via: "placed", at: now } },
          unsold: next.unsold.filter((x) => x !== pid),
        };
      }
      return info(next, `The admin placed the last ${plural(d.unsold.length, "player")} at random, smallest teams first.`);
    }
    case "lock": {
      live();
      const left = d.players.filter((p) => !d.sold[p.id]).length;
      if (left) throw new DraftError(`${plural(left, "player")} still ${left === 1 ? "needs" : "need"} a team.`);
      return info({ ...d, phase: "done", paused: false, lot: null }, "Teams are final.");
    }
    case "reopen": {
      if (d.phase !== "done") throw new DraftError("Teams aren't locked.");
      return info({ ...d, phase: "live", paused: false }, "The admin unlocked the teams.");
    }
    default:
      throw new DraftError("Unknown action.");
  }
}

function shuffle<T>(arr: T[]) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
