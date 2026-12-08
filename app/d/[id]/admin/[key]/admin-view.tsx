"use client";

import { useParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Activity, Clock, clockState, LoadState, PlayerGrid, rosterLabel, teamStats, Teams, textOn } from "@/components/board";
import { useDraft, useServerNow } from "@/components/useDraft";
import { hasRoomFor, type AdminAction } from "@/lib/engine";
import type { DraftView } from "@/lib/types";
import { rememberDraft } from "@/components/recent";

export default function AdminView() {
  const { id, key } = useParams<{ id: string; key: string }>();
  const { view, error, post, offset } = useDraft(id, { adminKey: key });
  const now = useServerNow(offset);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (view?.isAdmin) rememberDraft({ id, adminKey: key, name: view.name, createdAt: view.createdAt });
  }, [view?.isAdmin, view?.name, view?.createdAt, id, key]);

  if (!view || !view.isAdmin) return <LoadState error={error} />;

  async function act(a: AdminAction) {
    setBusy(true);
    setActionError(null);
    const err = await post("admin", a);
    setBusy(false);
    if (err) setActionError(err);
  }

  const canEditTeams = view.phase === "review";

  return (
    <div className="flex-1">
      <header className="border-b border-line bg-paper">
        <div className="mx-auto max-w-7xl px-4 py-5 flex flex-wrap items-end gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-muted">
              Admin view.{" "}
              <a href={`/d/${id}`} target="_blank" rel="noreferrer" className="underline text-pitch">
                Open the public board
              </a>
            </p>
            <h1 className="cond text-4xl sm:text-5xl font-extrabold leading-none mt-1">{view.name}</h1>
            <p className="mt-2 text-muted tabular-nums">
              {view.players.length} players, {view.captains.length} captains, {rosterLabel(view)} per team,{" "}
              {view.settings.credits} credits each
            </p>
          </div>
          <Clock view={view} now={now} />
        </div>
        {error && <p className="bg-alarm text-white text-sm text-center py-1">{error}</p>}
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 space-y-8">
        <Controls view={view} now={now} act={act} busy={busy} error={actionError} />
        <CaptainLinks view={view} id={id} open={view.phase === "lobby"} />
        <Teams view={view} onRemove={canEditTeams ? (playerId) => act({ action: "unassign", playerId }) : undefined} />
        <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
          <PlayerGrid view={view} />
          <Activity view={view} />
        </div>
      </main>
    </div>
  );
}

/* ------------------------------------------------------------ controls */

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-md bg-card border border-line p-4 sm:p-5">
      <h2 className="semi-cond text-xl font-bold mb-3">{title}</h2>
      {children}
    </section>
  );
}

const btn = "h-10 px-4 rounded-md font-semibold disabled:opacity-40";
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
  const [minutes, setMinutes] = useState(String(Math.round(view.settings.durationSec / 60) || 1));
  const unsold = view.players.filter((p) => !view.sold[p.id]);
  const { open } = clockState(view, now);
  const err = error && <p className="mt-3 text-alarm text-sm">{error}</p>;

  const startForm = (label: string) => (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        act({ action: "start", durationSec: Math.round(Number(minutes) * 60) });
      }}
    >
      <label className="flex items-center gap-2">
        <span>Round length</span>
        <input
          type="number"
          min={0.25}
          step={0.25}
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
          className="w-20 h-10 rounded-md border border-line px-2 text-center tabular-nums"
        />
        <span>min</span>
      </label>
      <button type="submit" disabled={busy || !(Number(minutes) > 0)} className={primary}>
        {label}
      </button>
    </form>
  );

  if (view.phase === "lobby")
    return (
      <Panel title="Ready to start">
        <p className="mb-3 max-w-[70ch] text-muted">
          Send each captain their link below first. When you start, every player opens for bidding at once and the clock
          starts for everyone.
        </p>
        {startForm("Start bidding")}
        {err}
      </Panel>
    );

  if (view.phase === "bidding")
    return (
      <Panel title={open ? `Round ${view.round} is running` : "Closing the round…"}>
        <div className="flex flex-wrap gap-2">
          <button className={secondary} disabled={busy || !open} onClick={() => act({ action: "extend", seconds: 30 })}>
            Add 30s
          </button>
          <button className={secondary} disabled={busy || !open} onClick={() => act({ action: "extend", seconds: 60 })}>
            Add 1 min
          </button>
          <button className={secondary} disabled={busy || !open} onClick={() => act({ action: "extend", seconds: 300 })}>
            Add 5 min
          </button>
          <button
            className={`${btn} border border-alarm text-alarm hover:bg-alarm hover:text-white`}
            disabled={busy || !open}
            onClick={() => {
              if (confirm("End this round now? Every player with a bid goes to their top bidder.")) act({ action: "endNow" });
            }}
          >
            End round now
          </button>
        </div>
        {err}
      </Panel>
    );

  if (view.phase === "review")
    return (
      <Panel title={unsold.length ? `${unsold.length} player${unsold.length === 1 ? "" : "s"} without a team` : "Every player has a team"}>
        {unsold.length > 0 ? (
          <>
            <p className="mb-4 max-w-[70ch] text-muted">
              Run another round for just these players (captains keep their leftover credits), place them by hand, or
              place them at random. Random placement fills the smallest teams first and costs nothing.
            </p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 mb-5">
              {startForm(`Start round ${view.round + 1}`)}
              <button className={secondary} disabled={busy} onClick={() => act({ action: "autoAssign" })}>
                Place the rest at random
              </button>
            </div>
            <ul className="grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3 border-t border-line">
              {unsold.map((p) => (
                <PlaceRow key={p.id} view={view} playerId={p.id} name={p.name} busy={busy} act={act} />
              ))}
            </ul>
          </>
        ) : (
          <p className="mb-4 text-muted max-w-[70ch]">
            Check the teams below. You can still take a player off a team with ×, which refunds their price. Lock the
            teams when you’re happy.
          </p>
        )}
        <div className="mt-4">
          <button className={primary} disabled={busy || unsold.length > 0} onClick={() => act({ action: "lock" })}>
            Lock the teams
          </button>
        </div>
        {err}
      </Panel>
    );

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
    <li className="py-2 flex flex-wrap items-center gap-2 border-b border-line">
      <span className="cond text-lg font-bold flex-1 min-w-32">{name}</span>
      <select
        value={to}
        onChange={(e) => setTo(e.target.value)}
        aria-label={`Team for ${name}`}
        className="h-10 rounded-md border border-line bg-card px-2"
      >
        <option value="">Choose a team</option>
        {options.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} ({stats[c.id].count} players)
          </option>
        ))}
      </select>
      <button
        className={secondary}
        disabled={busy || !to}
        onClick={() => act({ action: "assign", playerId, captainId: to }).then(() => setTo(""))}
      >
        Place
      </button>
    </li>
  );
}

/* ---------------------------------------------------------------- links */

function CaptainLinks({ view, id, open }: { view: DraftView; id: string; open: boolean }) {
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );

  return (
    <details open={open} className="rounded-md bg-card border border-line p-4 sm:p-5 group">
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
    lines.push(`${c.name} (${t.committed} credits spent)`);
    for (const l of t.lines) lines.push(`- ${l.player.name}${l.state === "placed" ? " (placed)" : ` ${l.price}`}`);
    lines.push("");
  }
  return lines.join("\n").trim();
}
