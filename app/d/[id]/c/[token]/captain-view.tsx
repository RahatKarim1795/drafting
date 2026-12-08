"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { Activity, Clock, clockState, LoadState, PlayerGrid, rosterLabel, teamStats, Teams } from "@/components/board";
import { useDraft, useServerNow } from "@/components/useDraft";
import { hasRoomFor } from "@/lib/engine";
import type { DraftView, Player } from "@/lib/types";

export default function CaptainView() {
  const { id, token } = useParams<{ id: string; token: string }>();
  const { view, error, post, offset } = useDraft(id, { token });
  const now = useServerNow(offset);
  const [flash, setFlash] = useState<string | null>(null);

  if (!view || !view.meId) return <LoadState error={error} />;

  const me = view.captains.find((c) => c.id === view.meId)!;
  const mine = teamStats(view)[me.id];
  const { open } = clockState(view, now);
  const room = hasRoomFor(view, me.id);
  const closed = view.phase === "review" || view.phase === "done";
  const outbid = new Set(
    view.log
      .filter((e) => e.kind === "bid" && e.captainId === me.id && e.playerId)
      .map((e) => e.playerId!)
      .filter((pid) => !view.sold[pid] && view.high[pid] && view.high[pid].captainId !== me.id),
  );

  async function bid(playerId: string, amount: number) {
    const err = await post("bid", { playerId, amount });
    if (!err) {
      setFlash(null);
      requestAnimationFrame(() => setFlash(playerId));
    }
    return err;
  }

  return (
    <div className="flex-1">
      <header className="sticky top-0 z-10 bg-paper/95 backdrop-blur border-b border-line">
        <div className="h-1.5" style={{ background: me.color }} />
        <div className="mx-auto max-w-6xl px-4 py-3 flex items-end gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-muted truncate">{view.name}</p>
            <h1 className="cond text-3xl sm:text-4xl font-extrabold leading-none truncate">{me.name}</h1>
            <p className="mt-1.5 text-sm sm:text-base tabular-nums">
              <b className="font-bold">{mine.free}</b> of {view.settings.credits} credits free,{" "}
              <b className="font-bold">{mine.count}</b> of {rosterLabel(view)} players
            </p>
          </div>
          <Clock view={view} now={now} size="md" />
        </div>
        {error && <p className="bg-alarm text-white text-sm text-center py-1">{error}</p>}
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5 grid gap-8 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          {view.phase !== "done" && <Notice view={view} open={open} room={room} />}
          {closed && (
            <div className="mb-8">
              <Teams view={view} highlightId={me.id} />
            </div>
          )}
          <PlayerGrid
            view={view}
            meId={me.id}
            flashId={flash}
            outbid={outbid}
            renderAction={(p) => (
              <BidRow key={p.id} view={view} player={p} meId={me.id} open={open} free={mine.free} room={room} onBid={bid} />
            )}
          />
        </div>
        <aside className="space-y-8 min-w-0">
          {!closed && <Teams view={view} highlightId={me.id} />}
          <Activity view={view} limit={20} />
        </aside>
      </main>
    </div>
  );
}

function Notice({ view, open, room }: { view: DraftView; open: boolean; room: boolean }) {
  let text: string;
  if (view.phase === "lobby")
    text = `Bidding opens when the admin starts the round. You'll have ${view.settings.credits} credits for ${rosterLabel(view)} players. Keep this page open.`;
  else if (view.phase === "bidding" && open)
    text = room
      ? `Bid on any player, any time. When the clock runs out, the top bid on each player wins. Credits in your leading bids are held until someone outbids you.${
          view.settings.antiSnipeSec ? ` A bid in the last ${view.settings.antiSnipeSec}s resets the clock to ${view.settings.antiSnipeSec}s.` : ""
        }`
      : "Your team is full. If someone outbids you on a player, you can bid again.";
  else if (view.phase === "bidding") text = "Time's up. Closing the round…";
  else if (view.phase === "review")
    text = "This round is closed. The admin will place the remaining players or open another round for them.";
  else text = "Teams are final.";
  return <p className="mb-4 rounded-md bg-card border border-line px-3 py-2.5 text-sm sm:text-[0.95rem] leading-relaxed max-w-[70ch]">{text}</p>;
}

function BidRow({
  view,
  player,
  meId,
  open,
  free,
  room,
  onBid,
}: {
  view: DraftView;
  player: Player;
  meId: string;
  open: boolean;
  free: number;
  room: boolean;
  onBid: (playerId: string, amount: number) => Promise<string | null>;
}) {
  const [typed, setTyped] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const { minBid, increment } = view.settings;
  const top = view.high[player.id];

  if (view.phase === "lobby") return <p className="px-3 pb-2.5 text-sm text-muted">Opening bid {minBid}</p>;
  if (!open) return null;
  if (top?.captainId === meId)
    return <p className="px-3 pb-2.5 text-sm font-semibold">You’re the top bidder. It’s yours if nobody bids higher.</p>;

  const lowest = top ? top.amount + increment : minBid;
  const parsed = Math.floor(Number(typed));
  const amount = typed === "" || !Number.isFinite(parsed) ? lowest : Math.max(parsed, lowest);
  const tooMuch = amount > free;
  const blocked = !room || lowest > free;
  const reason = !room ? "Your team is full" : lowest > free ? "Not enough credits" : tooMuch ? `You have ${free} free` : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || blocked || tooMuch) return;
    setBusy(true);
    setErr(null);
    const error = await onBid(player.id, amount);
    setBusy(false);
    if (error) setErr(error);
    else setTyped("");
  }

  const step = (dir: 1 | -1) => setTyped(String(Math.max(lowest, amount + dir * increment)));

  return (
    <form onSubmit={submit} className="px-3 pb-3 mt-auto">
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={() => step(-1)}
          disabled={amount <= lowest || blocked}
          className="size-10 rounded-md border border-line text-lg font-bold disabled:opacity-35"
          aria-label="Lower bid"
        >
          −
        </button>
        <input
          type="number"
          inputMode="numeric"
          min={lowest}
          step={increment}
          value={typed === "" ? String(lowest) : typed}
          onChange={(e) => setTyped(e.target.value)}
          onFocus={(e) => e.target.select()}
          disabled={blocked}
          aria-label={`Bid on ${player.name}`}
          className="w-0 flex-1 h-10 rounded-md border border-line px-2 text-center text-lg font-bold tabular-nums disabled:opacity-35"
        />
        <button
          type="button"
          onClick={() => step(1)}
          disabled={blocked}
          className="size-10 rounded-md border border-line text-lg font-bold disabled:opacity-35"
          aria-label="Raise bid"
        >
          +
        </button>
        <button
          type="submit"
          disabled={busy || blocked || tooMuch}
          className="h-10 px-3.5 rounded-md bg-pitch text-white font-semibold whitespace-nowrap tabular-nums hover:bg-pitch-deep disabled:bg-line disabled:text-muted"
        >
          {busy ? "Bidding…" : `Bid ${amount}`}
        </button>
      </div>
      {(err || reason) && <p className={`mt-1.5 text-sm ${err ? "text-alarm" : "text-muted"}`}>{err ?? reason}</p>}
    </form>
  );
}
