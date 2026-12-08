"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { budget, poolOf } from "@/lib/engine";
import type { DraftView, Lot, Player, PublicCaptain } from "@/lib/types";

/* --------------------------------------------------------------- helpers */

export function textOn(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#0f2a1b" : "#ffffff";
}

export const tint = (hex: string, pct: number) => `color-mix(in srgb, ${hex} ${pct}%, white)`;

export function rosterLabel(view: DraftView) {
  const { base, extra } = view.roster;
  return extra ? `${base}–${base + 1}` : `${base}`;
}

export type TeamLine = { player: Player; price: number; placed: boolean };
export type TeamStat = { captain: PublicCaptain; lines: TeamLine[] } & ReturnType<typeof budget>;

export function teamStats(view: DraftView): Record<string, TeamStat> {
  const out: Record<string, TeamStat> = {};
  for (const c of view.captains) out[c.id] = { captain: c, lines: [], ...budget(view, c.id) };
  const byId = new Map(view.players.map((p) => [p.id, p]));
  for (const [pid, s] of Object.entries(view.sold)) {
    const p = byId.get(pid);
    if (p && out[s.captainId]) out[s.captainId].lines.push({ player: p, price: s.price, placed: s.via === "placed" });
  }
  for (const t of Object.values(out)) t.lines.sort((a, b) => b.price - a.price || a.player.name.localeCompare(b.player.name));
  return out;
}

export type Stage =
  | { kind: "lobby" }
  | { kind: "done" }
  | { kind: "paused"; lot: Lot | null }
  | { kind: "ready"; lot: Lot; left: number }
  | { kind: "bidding"; lot: Lot; left: number }
  | { kind: "closing"; lot: Lot }
  | { kind: "waiting"; unsold: number }; // every player has been up

/** What's happening right now, by the server's clock. */
export function stageOf(view: DraftView, now: number): Stage {
  if (view.phase === "lobby") return { kind: "lobby" };
  if (view.phase === "done") return { kind: "done" };
  if (view.paused) return { kind: "paused", lot: view.lot };
  const lot = view.lot;
  if (!lot) return { kind: "waiting", unsold: view.unsold.length };
  if (now < lot.opensAt) return { kind: "ready", lot, left: lot.opensAt - now };
  if (now < lot.endsAt) return { kind: "bidding", lot, left: lot.endsAt - now };
  return { kind: "closing", lot };
}

const secs = (ms: number) => Math.max(0, Math.ceil(ms / 1000));

/* ------------------------------------------------------------- stage */

/**
 * The player who's up, the clock and the top bid. The centre of every screen.
 * `children` sits under it (the captain's bid buttons).
 */
export function StageCard({
  view,
  now,
  size = "tv",
  meId,
  children,
}: {
  view: DraftView;
  now: number;
  size?: "tv" | "phone";
  meId?: string | null;
  children?: ReactNode;
}) {
  const st = stageOf(view, now);
  const caps = new Map(view.captains.map((c) => [c.id, c]));
  const players = new Map(view.players.map((p) => [p.id, p]));
  const tv = size === "tv";
  const pad = tv ? "p-6 sm:p-8" : "p-4";

  const shell = (body: ReactNode, accent?: string) => (
    <section
      aria-label="Up for bidding"
      className="rounded-lg bg-card border-2 border-line overflow-hidden"
      style={accent ? { borderColor: accent } : undefined}
    >
      {body}
      {children}
    </section>
  );

  if (st.kind === "lobby")
    return shell(
      <div className={pad}>
        <p className={`semi-cond font-bold ${tv ? "text-3xl" : "text-2xl"}`}>Waiting for the admin to start the auction</p>
        <p className="mt-2 text-muted max-w-[60ch]">
          Players come up one at a time, in random order. Each one has a {view.settings.bidSeconds}-second clock, and every
          bid resets it. When the clock runs out, the top bidder gets the player.
        </p>
      </div>,
    );

  if (st.kind === "done")
    return shell(
      <div className={pad}>
        <p className={`cond font-extrabold leading-none ${tv ? "text-6xl" : "text-4xl"}`}>Teams are final</p>
        <p className="mt-2 text-muted">Every player has a team.</p>
      </div>,
    );

  if (st.kind === "waiting")
    return shell(
      <div className={pad}>
        <LastResult view={view} caps={caps} players={players} meId={meId} />
        <p className={`cond font-extrabold leading-none mt-3 ${tv ? "text-5xl" : "text-3xl"}`}>
          {st.unsold ? "Every player has been up" : "Every player has a team"}
        </p>
        <p className="mt-2 text-muted">
          {st.unsold
            ? `${st.unsold} ${st.unsold === 1 ? "player" : "players"} got no bids. The admin will put them up again or place them.`
            : "Waiting for the admin to lock the teams."}
        </p>
      </div>,
    );

  const lot = st.lot;
  const player = lot ? players.get(lot.playerId) : undefined;
  const top = lot?.top ?? null;
  const leader = top ? caps.get(top.captainId) : undefined;
  const accent = leader?.color;

  let status: ReactNode;
  let clock: ReactNode = null;
  let frac = 0;
  if (st.kind === "paused") status = <span className="text-alarm font-semibold">Paused by the admin</span>;
  else if (st.kind === "ready") {
    status = "Next up";
    frac = 1;
    clock = (
      <div className="text-right leading-none shrink-0">
        <div className={`wide font-extrabold tabular-nums text-muted ${tv ? "text-6xl" : "text-5xl"}`}>{secs(st.left)}</div>
        <div className="mt-1 text-sm text-muted">bidding opens</div>
      </div>
    );
  } else if (st.kind === "bidding") {
    status = "Up now";
    frac = Math.min(1, st.left / (view.settings.bidSeconds * 1000));
    const urgent = st.left <= 5000;
    clock = (
      <div className="text-right leading-none shrink-0" role="timer" aria-live="off">
        <div
          className={`wide font-extrabold tabular-nums ${tv ? "text-7xl sm:text-9xl" : "text-6xl"} ${urgent ? "text-alarm final-seconds" : ""}`}
        >
          {secs(st.left)}
        </div>
        <div className="mt-1 text-sm text-muted">seconds left</div>
      </div>
    );
  } else status = "Time’s up";

  const done = Object.keys(view.sold).length + view.unsold.length;
  const progress = `${Math.min(done + 1, view.players.length)} of ${view.players.length}`;

  return shell(
    <>
      <div className={tv ? "px-6 sm:px-8 pt-5 sm:pt-6" : "px-4 pt-4"}>
        {st.kind === "ready" && (
          <div className="mb-3">
            <LastResult view={view} caps={caps} players={players} meId={meId} />
          </div>
        )}
        <div className="flex justify-between text-sm sm:text-base text-muted">
          <span>{status}</span>
          <span className="tabular-nums">Player {progress}</span>
        </div>
        <div className="flex items-end gap-4 mt-1">
          <div className="min-w-0 flex-1">
            <h2 className={`cond font-extrabold leading-[0.9] break-words ${tv ? "text-6xl sm:text-8xl" : "text-5xl"}`}>
              {player?.name ?? "…"}
            </h2>
            {player?.note && <p className={`text-muted mt-1.5 ${tv ? "text-xl" : "text-base"}`}>{player.note}</p>}
          </div>
          {clock}
        </div>
      </div>

      <div className={`h-2.5 mt-4 ${tv ? "mx-6 sm:mx-8" : "mx-4"} rounded-full bg-paper overflow-hidden`} aria-hidden>
        <div
          className="h-full rounded-full"
          style={{ width: `${frac * 100}%`, background: st.kind === "ready" ? "#d0d9d1" : (accent ?? "#0f2a1b") }}
        />
      </div>

      <div className={`flex items-center gap-3 ${tv ? "px-6 sm:px-8 py-5" : "px-4 py-3.5"}`}>
        {top && leader ? (
          <>
            <span className={`cond font-extrabold tabular-nums leading-none ${tv ? "text-6xl" : "text-4xl"}`}>{top.amount}</span>
            <span
              className={`rounded px-2 py-1 font-bold ${tv ? "text-2xl" : "text-lg"}`}
              style={{ background: leader.color, color: textOn(leader.color) }}
            >
              {leader.id === meId ? "You" : leader.name}
            </span>
            <span className="text-muted ml-auto text-sm">
              {lot!.bids} {lot!.bids === 1 ? "bid" : "bids"}
            </span>
          </>
        ) : (
          <span className={`text-muted ${tv ? "text-2xl" : "text-lg"}`}>No bids yet. Opening bid {view.settings.minBid}.</span>
        )}
      </div>
    </>,
    accent,
  );
}

function LastResult({
  view,
  caps,
  players,
  meId,
}: {
  view: DraftView;
  caps: Map<string, PublicCaptain>;
  players: Map<string, Player>;
  meId?: string | null;
}) {
  const last = view.last;
  if (!last) return null;
  const p = players.get(last.playerId);
  if (!p) return null;
  const c = last.captainId ? caps.get(last.captainId) : undefined;
  if (!c)
    return <p className="rounded-md bg-paper px-3 py-2 font-semibold">No bids on {p.name}. They’ll come back at the end.</p>;
  return (
    <p className="rounded-md px-3 py-2 font-semibold" style={{ background: c.color, color: textOn(c.color) }}>
      {c.id === meId ? `You got ${p.name} for ${last.price}` : `${p.name} goes to ${c.name} for ${last.price}`}
    </p>
  );
}

/* ------------------------------------------------------------- teams */

export function Teams({
  view,
  highlightId,
  onRemove,
}: {
  view: DraftView;
  highlightId?: string | null;
  onRemove?: (playerId: string, name: string) => void;
}) {
  const stats = teamStats(view);
  const target = rosterLabel(view);
  return (
    <section aria-label="Teams" className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
      {view.captains.map((c) => {
        const t = stats[c.id];
        const mine = c.id === highlightId;
        return (
          <div
            key={c.id}
            className="rounded-md bg-card border border-line overflow-hidden"
            style={mine ? { borderColor: c.color, boxShadow: `0 0 0 1px ${c.color}` } : undefined}
          >
            <div className="px-3 py-2.5" style={{ background: c.color, color: textOn(c.color) }}>
              <div className="cond text-xl font-extrabold leading-tight truncate">
                {c.name}
                {mine ? " (you)" : ""}
              </div>
              <div className="text-sm opacity-90 tabular-nums flex justify-between gap-2">
                <span>{t.free} credits left</span>
                <span>
                  {t.count} of {target}
                </span>
              </div>
            </div>
            <ul className="divide-y divide-line">
              {t.lines.length === 0 && <li className="px-3 py-2 text-sm text-muted">No players yet</li>}
              {t.lines.map((l) => (
                <li key={l.player.id} className="px-3 py-1.5 flex items-baseline gap-2 text-sm">
                  <span className="truncate flex-1 font-medium">
                    {l.player.name}
                    {l.placed && <span className="ml-1.5 text-xs text-muted font-normal">placed</span>}
                  </span>
                  <span className="tabular-nums font-semibold">{l.placed ? "–" : l.price}</span>
                  {onRemove && (
                    <button
                      type="button"
                      onClick={() => onRemove(l.player.id, l.player.name)}
                      className="text-muted hover:text-alarm px-1 -mr-1 rounded"
                      aria-label={`Take ${l.player.name} off ${c.name}'s team`}
                      title="Take off this team"
                    >
                      ×
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

/* -------------------------------------------------------------- pool */

export function Pool({ view }: { view: DraftView }) {
  if (view.phase === "done") return null;
  const pool = poolOf(view);
  const unsold = view.unsold.map((id) => view.players.find((p) => p.id === id)).filter((p): p is Player => !!p);
  return (
    <section aria-label="Players still to come" className="space-y-5">
      <div>
        <h2 className="semi-cond text-lg font-bold mb-2">Still to come ({pool.length})</h2>
        {pool.length === 0 ? (
          <p className="text-sm text-muted">Nobody left in the pool.</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {pool.map((p) => (
              <li key={p.id} className="rounded bg-card border border-line px-2 py-1 text-sm">
                {p.name}
                {p.note && <span className="text-muted">, {p.note}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {unsold.length > 0 && (
        <div>
          <h2 className="semi-cond text-lg font-bold mb-1">No bids yet ({unsold.length})</h2>
          <p className="text-sm text-muted mb-2">They come back after everyone else has been up.</p>
          <ul className="flex flex-wrap gap-1.5">
            {unsold.map((p) => (
              <li key={p.id} className="rounded border border-dashed border-muted px-2 py-1 text-sm">
                {p.name}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/* ----------------------------------------------------------- activity */

export function Activity({ view, limit = 25 }: { view: DraftView; limit?: number }) {
  const caps = new Map(view.captains.map((c) => [c.id, c]));
  const players = new Map(view.players.map((p) => [p.id, p]));
  const items = [...view.log].reverse().slice(0, limit);
  return (
    <section aria-label="Activity">
      <h2 className="semi-cond text-lg font-bold mb-2">Activity</h2>
      <ol className="space-y-1.5 text-sm">
        {items.map((e, i) => {
          const time = new Date(e.t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
          const c = caps.get(e.captainId ?? "");
          let body: ReactNode = e.text;
          if (e.kind === "bid")
            body = (
              <>
                <b className="font-semibold">{c?.name}</b> bid <b className="font-semibold tabular-nums">{e.amount}</b> on{" "}
                {players.get(e.playerId ?? "")?.name}
              </>
            );
          return (
            <li
              key={`${e.t}-${i}`}
              className={`flex gap-2 items-baseline ${e.kind === "info" ? "text-muted" : ""} ${e.kind === "sold" ? "font-semibold" : ""}`}
            >
              <span
                className="size-2.5 rounded-full shrink-0 translate-y-[1px]"
                style={{ background: c?.color ?? "transparent" }}
                aria-hidden
              />
              <span className="flex-1">{body}</span>
              <time className="text-muted tabular-nums text-xs font-normal">{time}</time>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/* -------------------------------------------------------------- shell */

export function LoadState({ error }: { error: string | null }) {
  return (
    <main className="flex-1 grid place-items-center p-8 text-center">
      {error ? (
        <div>
          <p className="semi-cond text-2xl font-bold">{error}</p>
          <Link href="/" className="mt-3 inline-block underline text-pitch">
            Go to the start page
          </Link>
        </div>
      ) : (
        <p className="text-muted">Loading the draft…</p>
      )}
    </main>
  );
}

export function ConnectionBanner({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="bg-alarm text-white text-sm text-center py-1">{error}</p>;
}
