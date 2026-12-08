"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Activity,
  ConnectionBanner,
  LoadState,
  Pool,
  rosterLabel,
  StageCard,
  stageOf,
  teamStats,
  Teams,
  textOn,
} from "@/components/board";
import { rememberDraft } from "@/components/recent";
import { useDraft, useServerNow } from "@/components/useDraft";
import { hasRoomFor, type AdminAction } from "@/lib/engine";
import type { DraftView } from "@/lib/types";

export default function AdminView() {
  const { id, key } = useParams<{ id: string; key: string }>();
  const { view, error, post, offset } = useDraft(id, { adminKey: key });
  const now = useServerNow(offset);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (view?.isAdmin) rememberDraft({ id, adminKey: key, name: view.name, createdAt: view.createdAt });
  }, [view?.isAdmin, view?.name, view?.createdAt, id, key]);

  async function act(a: AdminAction) {
    setBusy(true);
    setActionError(null);
    const err = await post("admin", a);
    setBusy(false);
    if (err) setActionError(err);
  }

  // P pauses and resumes, unless you're typing somewhere.
  const live = view?.phase === "live";
  const paused = !!view?.paused;
  useEffect(() => {
    if (!live) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key.toLowerCase() !== "p" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (el.closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      act({ action: paused ? "resume" : "pause" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, paused]);

  if (!view || !view.isAdmin) return <LoadState error={error} />;

  return (
    <div className="flex-1">
      <header className="border-b border-line">
        <div className="mx-auto max-w-7xl px-4 py-4 flex flex-wrap items-end gap-x-6 gap-y-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-muted">
              Admin view.{" "}
              <Link href={`/d/${id}`} target="_blank" className="underline text-pitch">
                Open the public board
              </Link>{" "}
              for a TV or projector.
            </p>
            <h1 className="cond text-4xl sm:text-5xl font-extrabold leading-none mt-1">{view.name}</h1>
            <p className="mt-2 text-muted tabular-nums">
              {view.players.length} players, {view.captains.length} captains, {rosterLabel(view)} per team,{" "}
              {view.settings.credits} credits each, {view.settings.bidSeconds}s per bid
            </p>
          </div>
        </div>
        <ConnectionBanner error={error} />
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 space-y-8">
        <div className="grid gap-6 lg:grid-cols-[1fr_360px] items-start">
          <StageCard view={view} now={now} />
          <Controls view={view} now={now} act={act} busy={busy} error={actionError} />
        </div>
        <CaptainLinks view={view} id={id} open={view.phase === "lobby"} />
        <Teams
          view={view}
          onRemove={
            view.phase === "live"
              ? (playerId, name) => {
                  if (confirm(`Take ${name} off this team? Their price is refunded and they go back in the pool.`))
                    act({ action: "unassign", playerId });
                }
              : undefined
          }
        />
        <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
          <Pool view={view} />
          <Activity view={view} />
        </div>
      </main>
    </div>
  );
}

/* ------------------------------------------------------------ controls */

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg bg-card border border-line p-4 sm:p-5">
      <h2 className="semi-cond text-xl font-bold mb-3">{title}</h2>
      {children}
    </section>
  );
}

const btn = "h-11 px-4 rounded-md font-semibold disabled:opacity-40";
const primary = `${btn} bg-pitch text-white hover:bg-pitch-deep`;
const secondary = `${btn} border border-line bg-card hover:border-ink`;

function Controls({
  view,
  now,
  act,
  busy,
  error,
}: {
  view: DraftView;
  now: number;
  act: (a: AdminAction) => Promise<void>;
  busy: boolean;
  error: string | null;
}) {
  const st = stageOf(view, now);
  const err = error && <p className="mt-3 text-alarm text-sm">{error}</p>;
  const players = new Map(view.players.map((p) => [p.id, p]));
  const caps = new Map(view.captains.map((c) => [c.id, c]));

  if (view.phase === "lobby")
    return (
      <Panel title="Ready when you are">
        <p className="mb-4 text-muted">
          Send each captain their link first. When you start, players come up one at a time in random order, each with a{" "}
          {view.settings.bidSeconds}-second clock that resets on every bid.
        </p>
        <button className={`${primary} w-full h-12 text-lg`} disabled={busy} onClick={() => act({ action: "start" })}>
          Start the auction
        </button>
        {err}
      </Panel>
    );

  if (view.phase === "done")
    return (
      <Panel title="Teams are final">
        <div className="flex flex-wrap gap-2">
          <CopyButton text={teamsAsText(view)} label="Copy teams as text" className={primary} />
          <button className={secondary} disabled={busy} onClick={() => act({ action: "reopen" })}>
            Unlock the teams
          </button>
        </div>
        {err}
      </Panel>
    );

  // Live: someone is up (or paused with someone up).
  const lot = view.lot;
  if (lot) {
    const p = players.get(lot.playerId);
    const leader = lot.top ? caps.get(lot.top.captainId) : undefined;
    return (
      <Panel title={view.paused ? "Bidding is paused" : `${p?.name ?? "A player"} is up`}>
        <div className="grid gap-2">
          {view.paused ? (
            <button className={`${primary} h-12 text-lg`} disabled={busy} onClick={() => act({ action: "resume" })}>
              Resume bidding
            </button>
          ) : (
            <button
              className={`${btn} h-12 text-lg bg-ink text-white hover:opacity-90`}
              disabled={busy}
              onClick={() => act({ action: "pause" })}
            >
              Pause bidding
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              className={secondary}
              disabled={busy || st.kind === "ready"}
              onClick={() => {
                const msg = leader
                  ? `Close bidding on ${p?.name} now? They go to ${leader.name} for ${lot.top!.amount}.`
                  : `Close bidding on ${p?.name} now? Nobody has bid, so they'll come back at the end.`;
                if (confirm(msg)) act({ action: "sellNow" });
              }}
            >
              {leader ? "Sell now" : "Close now"}
            </button>
            <button
              className={secondary}
              disabled={busy}
              onClick={() => {
                const msg = lot.bids
                  ? `Skip ${p?.name}? Their ${lot.bids} bids are dropped and they come back at the end.`
                  : `Skip ${p?.name}? They come back at the end.`;
                if (confirm(msg)) act({ action: "skip" });
              }}
            >
              Skip player
            </button>
          </div>
        </div>
        <p className="mt-3 text-sm text-muted">
          {view.paused
            ? "Resuming gives everyone a fresh clock on this player. "
            : "Pausing stops the clock and blocks bids. "}
          Press P to pause or resume.
        </p>
        {err}
      </Panel>
    );
  }

  // Live, nobody up: paused between players, or every player has been up.
  const unsold = view.unsold.map((pid) => players.get(pid)!).filter(Boolean);
  const leftInPool = view.players.length - Object.keys(view.sold).length - unsold.length;

  if (view.paused && leftInPool > 0)
    return (
      <Panel title="Bidding is paused">
        <button className={`${primary} w-full h-12 text-lg`} disabled={busy} onClick={() => act({ action: "resume" })}>
          Resume bidding
        </button>
        <p className="mt-3 text-sm text-muted">The next player comes up when you resume. Press P to pause or resume.</p>
        {err}
      </Panel>
    );

  if (unsold.length === 0)
    return (
      <Panel title="Every player has a team">
        <p className="mb-4 text-muted">
          Check the teams. You can still take a player off a team with ×, which refunds their price and puts them back up.
        </p>
        <button className={`${primary} w-full h-12 text-lg`} disabled={busy} onClick={() => act({ action: "lock" })}>
          Lock the teams
        </button>
        {err}
      </Panel>
    );

  return (
    <Panel title={`${unsold.length} ${unsold.length === 1 ? "player" : "players"} got no bids`}>
      <p className="mb-4 text-muted">
        Put them up for another round of bidding, place them at random (smallest teams first, free), or place them yourself.
      </p>
      <div className="grid grid-cols-2 gap-2 mb-4">
        <button className={primary} disabled={busy} onClick={() => act({ action: "rerunUnsold" })}>
          Auction again
        </button>
        <button className={secondary} disabled={busy} onClick={() => act({ action: "autoAssign" })}>
          Place at random
        </button>
      </div>
      <ul className="divide-y divide-line border-y border-line">
        {unsold.map((p) => (
          <PlaceRow key={p.id} view={view} playerId={p.id} name={p.name} busy={busy} act={act} />
        ))}
      </ul>
      {err}
    </Panel>
  );
}

function PlaceRow({
  view,
  playerId,
  name,
  busy,
  act,
}: {
  view: DraftView;
  playerId: string;
  name: string;
  busy: boolean;
  act: (a: AdminAction) => Promise<void>;
}) {
  const [to, setTo] = useState("");
  const stats = teamStats(view);
  const options = view.captains.filter((c) => hasRoomFor(view, c.id));
  return (
    <li className="py-2 flex flex-wrap items-center gap-2">
      <span className="cond text-lg font-bold flex-1 min-w-24">{name}</span>
      <select
        value={to}
        onChange={(e) => setTo(e.target.value)}
        aria-label={`Team for ${name}`}
        className="h-10 rounded-md border border-line bg-card px-2 max-w-40"
      >
        <option value="">Choose a team</option>
        {options.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} ({stats[c.id].count})
          </option>
        ))}
      </select>
      <button
        className={`${secondary} h-10`}
        disabled={busy || !to}
        onClick={() => act({ action: "assign", playerId, captainId: to }).then(() => setTo(""))}
      >
        Place
      </button>
    </li>
  );
}

/* ---------------------------------------------------------------- links */

const noSubscribe = () => () => {};

function CaptainLinks({ view, id, open }: { view: DraftView; id: string; open: boolean }) {
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
  const canShare = useSyncExternalStore(noSubscribe, () => typeof navigator.share === "function", () => false);

  return (
    <details open={open} className="rounded-lg bg-card border border-line p-4 sm:p-5">
      <summary className="semi-cond text-xl font-bold cursor-pointer select-none">Captain links</summary>
      <p className="mt-2 mb-3 text-muted max-w-[70ch]">
        Each link lets one captain bid for their team, so send it to them privately. Anyone can watch on the public board.
      </p>
      <ul className="space-y-2">
        {view.captains.map((c) => {
          const url = `${origin}/d/${id}/c/${c.token}`;
          return (
            <li key={c.id} className="flex flex-wrap items-center gap-2">
              <span
                className="cond font-extrabold text-lg rounded px-2 py-0.5 min-w-28"
                style={{ background: c.color, color: textOn(c.color) }}
              >
                {c.name}
              </span>
              <input
                readOnly
                value={url}
                onFocus={(e) => e.target.select()}
                aria-label={`${c.name}'s link`}
                className="flex-1 min-w-48 h-10 rounded-md border border-line px-2 text-sm text-muted bg-paper"
              />
              <CopyButton text={url} label="Copy" className={secondary} />
              {canShare && (
                <button
                  type="button"
                  className={secondary}
                  onClick={() =>
                    navigator.share({ title: `${view.name}: your captain link`, text: `${c.name}, bid for your team here:`, url }).catch(() => {})
                  }
                >
                  Share
                </button>
              )}
            </li>
          );
        })}
        <li className="flex flex-wrap items-center gap-2 pt-2">
          <span className="font-semibold min-w-28 px-2">Public board</span>
          <input
            readOnly
            value={`${origin}/d/${id}`}
            onFocus={(e) => e.target.select()}
            aria-label="Public board link"
            className="flex-1 min-w-48 h-10 rounded-md border border-line px-2 text-sm text-muted bg-paper"
          />
          <CopyButton text={`${origin}/d/${id}`} label="Copy" className={secondary} />
        </li>
      </ul>
    </details>
  );
}

function CopyButton({ text, label, className }: { text: string; label: string; className: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          prompt("Copy this:", text);
        }
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

function teamsAsText(view: DraftView) {
  const stats = teamStats(view);
  const lines = [`${view.name}: final teams`, ""];
  for (const c of view.captains) {
    const t = stats[c.id];
    lines.push(`${c.name} (${t.spent} credits spent)`);
    for (const l of t.lines) lines.push(`- ${l.player.name}${l.placed ? " (placed)" : ` ${l.price}`}`);
    lines.push("");
  }
  return lines.join("\n").trim();
}
