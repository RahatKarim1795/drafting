import type { Captain, Draft, DraftView, HighBid, Player, Sale, Settings } from "./types";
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
    durationSec: int(s.durationSec, 300, 15, 24 * 3600),
    antiSnipeSec: int(s.antiSnipeSec, 10, 0, 300),
  };
  if (settings.minBid > settings.credits) throw new DraftError("The minimum bid can't be more than the starting credits.");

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
    round: 0,
    endsAt: null,
    high: {},
    sold: {},
    log: [{ t: now, kind: "info", text: "Draft created." }],
  };
}

/* ------------------------------------------------------------- derived */

/** The parts of a draft the roster rules need; both the stored draft and the browser view fit. */
type Board = { captains: { id: string }[]; players: unknown[]; sold: Record<string, Sale>; high: Record<string, HighBid> };

export function rosterShape(d: Pick<Board, "players" | "captains">) {
  const n = d.players.length;
  const c = d.captains.length;
  return { base: Math.floor(n / c), extra: n % c };
}

/** Players each captain currently holds: bought in earlier rounds plus leading in the open round. */
export function holdings(d: Board) {
  const count: Record<string, number> = {};
  const committed: Record<string, number> = {};
  for (const c of d.captains) {
    count[c.id] = 0;
    committed[c.id] = 0;
  }
  for (const s of Object.values(d.sold)) {
    count[s.captainId] = (count[s.captainId] ?? 0) + 1;
    committed[s.captainId] = (committed[s.captainId] ?? 0) + s.price;
  }
  for (const h of Object.values(d.high)) {
    count[h.captainId] = (count[h.captainId] ?? 0) + 1;
    committed[h.captainId] = (committed[h.captainId] ?? 0) + h.amount;
  }
  return { count, committed };
}

/**
 * Teams are kept as even as possible: everyone gets `base` players, and `extra`
 * teams may hold one more. Whoever fills an extra slot first keeps it until outbid.
 */
export function hasRoomFor(d: Board, captainId: string, count = holdings(d).count) {
  const { base, extra } = rosterShape(d);
  const n = count[captainId] ?? 0;
  if (n < base) return true;
  if (n > base || extra === 0) return false;
  const extrasTaken = d.captains.filter((c) => c.id !== captainId && (count[c.id] ?? 0) > base).length;
  return extrasTaken < extra;
}

/** Closes the round if its time has passed. Pure: returns a new draft when something changes. */
export function settle(d: Draft, now: number): Draft {
  if (d.phase !== "bidding" || d.endsAt === null || now < d.endsAt) return d;
  const sold = { ...d.sold };
  let count = 0;
  for (const [playerId, h] of Object.entries(d.high)) {
    sold[playerId] = { captainId: h.captainId, price: h.amount, via: "bid", round: d.round };
    count++;
  }
  const left = d.players.length - Object.keys(sold).length;
  const msg =
    `Round ${d.round} closed: ${count} player${count === 1 ? "" : "s"} sold` +
    (left ? `, ${left} still without a team.` : ". Every player has a team.");
  return {
    ...d,
    phase: "review",
    sold,
    high: {},
    log: pushLog(d.log, { t: d.endsAt, kind: "info", text: msg }),
  };
}

function pushLog(log: Draft["log"], entry: Draft["log"][number]) {
  const next = [...log, entry];
  return next.length > LOG_LIMIT ? next.slice(next.length - LOG_LIMIT) : next;
}

export function toView(d: Draft, now: number, who: { meId?: string | null; isAdmin?: boolean }): DraftView {
  const { adminKey: _adminKey, captains, ...rest } = d;
  void _adminKey;
  return {
    ...rest,
    captains: captains.map(({ token, ...c }) => (who.isAdmin ? { ...c, token } : c)),
    serverNow: now,
    meId: who.meId ?? null,
    isAdmin: !!who.isAdmin,
    roster: rosterShape(d),
  };
}

/* ----------------------------------------------------------------- bid */

export function placeBid(d: Draft, captainId: string, playerId: string, rawAmount: unknown, now: number): Draft {
  if (d.phase === "lobby") throw new DraftError("Bidding hasn't started yet.");
  if (d.phase !== "bidding" || d.endsAt === null || now >= d.endsAt) throw new DraftError("Bidding is closed.");

  const player = d.players.find((p) => p.id === playerId);
  if (!player) throw new DraftError("That player isn't in this draft.", 404);
  if (d.sold[playerId]) throw new DraftError(`${player.name} already has a team.`);

  const amount = Math.floor(Number(rawAmount));
  if (!Number.isFinite(amount) || amount <= 0) throw new DraftError("Enter a whole number of credits.");

  const top = d.high[playerId];
  if (top?.captainId === captainId) throw new DraftError(`You're already the top bidder on ${player.name}.`);
  const lowest = top ? top.amount + d.settings.increment : d.settings.minBid;
  if (amount < lowest) throw new DraftError(`Bid at least ${lowest} on ${player.name}.`);

  const { count, committed } = holdings(d);
  const free = d.settings.credits - (committed[captainId] ?? 0);
  if (amount > free) throw new DraftError(`You only have ${free} credits free.`);
  if (!hasRoomFor(d, captainId, count)) throw new DraftError("Your team is full. You need to be outbid somewhere before you can bid again.");

  let endsAt = d.endsAt;
  const snipe = d.settings.antiSnipeSec * 1000;
  let extended = false;
  if (snipe > 0 && endsAt - now < snipe) {
    endsAt = now + snipe;
    extended = true;
  }

  let log = pushLog(d.log, { t: now, kind: "bid", playerId, captainId, amount });
  if (extended) log = pushLog(log, { t: now, kind: "info", text: `Late bid: clock reset to ${d.settings.antiSnipeSec}s.` });

  return { ...d, endsAt, high: { ...d.high, [playerId]: { captainId, amount, at: now } }, log };
}

/* --------------------------------------------------------------- admin */

export type AdminAction =
  | { action: "start"; durationSec?: number }
  | { action: "extend"; seconds: number }
  | { action: "endNow" }
  | { action: "assign"; playerId: string; captainId: string }
  | { action: "unassign"; playerId: string }
  | { action: "autoAssign" }
  | { action: "lock" }
  | { action: "reopen" };

export function adminAct(d: Draft, a: AdminAction, now: number): Draft {
  const info = (text: string) => pushLog(d.log, { t: now, kind: "info", text });
  const unsold = d.players.filter((p) => !d.sold[p.id]);

  switch (a.action) {
    case "start": {
      if (d.phase !== "lobby" && d.phase !== "review") throw new DraftError("A round is already running.");
      if (unsold.length === 0) throw new DraftError("Every player already has a team.");
      const dur = int(a.durationSec, d.settings.durationSec, 15, 24 * 3600);
      const round = d.round + 1;
      return {
        ...d,
        phase: "bidding",
        round,
        endsAt: now + dur * 1000,
        high: {},
        log: info(
          round === 1
            ? `Bidding is open on all ${unsold.length} players.`
            : `Round ${round} is open on the ${unsold.length} player${unsold.length === 1 ? "" : "s"} without a team.`,
        ),
      };
    }
    case "extend": {
      if (d.phase !== "bidding" || d.endsAt === null) throw new DraftError("No round is running.");
      const sec = int(a.seconds, 60, -3600, 3600);
      const endsAt = Math.max(now + 1000, d.endsAt + sec * 1000);
      return { ...d, endsAt, log: info(sec >= 0 ? `Admin added ${sec}s to the clock.` : `Admin cut ${-sec}s from the clock.`) };
    }
    case "endNow": {
      if (d.phase !== "bidding") throw new DraftError("No round is running.");
      return settle({ ...d, endsAt: now }, now);
    }
    case "assign": {
      if (d.phase !== "review") throw new DraftError("Players can only be placed between rounds.");
      const p = d.players.find((x) => x.id === a.playerId);
      const c = d.captains.find((x) => x.id === a.captainId);
      if (!p || !c) throw new DraftError("Unknown player or captain.", 404);
      if (d.sold[p.id]) throw new DraftError(`${p.name} already has a team.`);
      if (!hasRoomFor(d, c.id)) throw new DraftError(`${c.name}'s team is full.`);
      return {
        ...d,
        sold: { ...d.sold, [p.id]: { captainId: c.id, price: 0, via: "assigned", round: d.round } },
        log: info(`Admin placed ${p.name} on ${c.name}'s team.`),
      };
    }
    case "unassign": {
      if (d.phase !== "review") throw new DraftError("Players can only be moved between rounds.");
      const p = d.players.find((x) => x.id === a.playerId);
      const s = p && d.sold[p.id];
      if (!p || !s) throw new DraftError("That player doesn't have a team.");
      const sold = { ...d.sold };
      delete sold[p.id];
      const c = d.captains.find((x) => x.id === s.captainId);
      const refund = s.price ? ` ${s.price} credits refunded.` : "";
      return { ...d, sold, log: info(`Admin took ${p.name} off ${c ? `${c.name}'s` : "their"} team.${refund}`) };
    }
    case "autoAssign": {
      if (d.phase !== "review") throw new DraftError("Players can only be placed between rounds.");
      if (unsold.length === 0) throw new DraftError("Every player already has a team.");
      let next = d;
      const order = shuffle(unsold);
      for (const p of order) {
        const { count } = holdings(next);
        const open = next.captains.filter((c) => hasRoomFor(next, c.id, count));
        const fewest = Math.min(...open.map((c) => count[c.id]));
        const pool = open.filter((c) => count[c.id] === fewest);
        const pick = pool[Math.floor(Math.random() * pool.length)];
        if (!pick) break;
        next = {
          ...next,
          sold: { ...next.sold, [p.id]: { captainId: pick.id, price: 0, via: "assigned", round: next.round } },
        };
      }
      return { ...next, log: info(`Admin placed the remaining ${order.length} player${order.length === 1 ? "" : "s"} at random, smallest teams first.`) };
    }
    case "lock": {
      if (d.phase !== "review") throw new DraftError("Close the round first.");
      if (unsold.length) throw new DraftError(`${unsold.length} player${unsold.length === 1 ? " still needs" : "s still need"} a team.`);
      return { ...d, phase: "done", log: info("Teams are final.") };
    }
    case "reopen": {
      if (d.phase !== "done") throw new DraftError("Teams aren't locked.");
      return { ...d, phase: "review", log: info("Admin unlocked the teams.") };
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
