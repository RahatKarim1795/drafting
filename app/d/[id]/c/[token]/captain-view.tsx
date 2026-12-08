"use client";

import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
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
  type Stage,
  type TeamStat,
} from "@/components/board";
import { useDraft, useServerNow, useWakeLock } from "@/components/useDraft";
import type { DraftView, PublicCaptain } from "@/lib/types";

const buzz = (pattern: number | number[]) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* not supported */
  }
};

export default function CaptainView() {
  const { id, token } = useParams<{ id: string; token: string }>();
  const { view, error, post, offset } = useDraft(id, { token });
  const now = useServerNow(offset);
  useWakeLock(view?.phase === "live");
  const outbid = useOutbid(view);

  if (!view || !view.meId) return <LoadState error={error} />;

  const me = view.captains.find((c) => c.id === view.meId)!;
  const mine = teamStats(view)[me.id];
  const st = stageOf(view, now);

  return (
    <div className="flex-1">
      <header className="sticky top-0 z-10 bg-paper/95 backdrop-blur border-b border-line">
        <div className="h-1.5" style={{ background: me.color }} />
        <div className="mx-auto max-w-6xl px-4 py-2.5 flex items-end gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted truncate">{view.name}</p>
            <h1 className="cond text-3xl font-extrabold leading-none truncate">{me.name}</h1>
          </div>
          <dl className="flex gap-4 text-right tabular-nums leading-tight">
            <div>
              <dt className="text-xs text-muted">Credits</dt>
              <dd className="text-xl font-bold">{mine.free}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Players</dt>
              <dd className="text-xl font-bold">
                {mine.count}
                <span className="text-sm text-muted font-medium">/{rosterLabel(view)}</span>
              </dd>
            </div>
          </dl>
        </div>
        <ConnectionBanner error={error} />
      </header>

      <main className="mx-auto max-w-6xl px-4 py-4 grid gap-8 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-8">
          <StageCard view={view} now={now} size="phone" meId={me.id}>
            <BidPanel view={view} stage={st} me={me} mine={mine} outbid={outbid} post={post} />
          </StageCard>
          <Teams view={view} highlightId={me.id} />
        </div>
        <aside className="space-y-8 min-w-0">
          <Pool view={view} />
          <Activity view={view} limit={15} />
        </aside>
      </main>
    </div>
  );
}

/** Who outbid this captain on the player who's up right now, if anyone. Buzzes the phone when it happens. */
function useOutbid(view: DraftView | null) {
  const lot = view?.lot;
  const meId = view?.meId;
  let by: string | null = null;
  if (view && lot && meId && lot.top && lot.top.captainId !== meId) {
    const iBid = view.log.some((e) => e.kind === "bid" && e.captainId === meId && e.playerId === lot.playerId && e.t >= lot.since);
    if (iBid) by = view.captains.find((c) => c.id === lot.top!.captainId)?.name ?? "Someone";
  }

  // Buzz only for outbids that happen while the page is open, not ones from before it loaded.
  const prev = useRef<string | null | undefined>(undefined);
  const key = by && lot?.top ? `${lot.playerId}:${lot.top.amount}` : null;
  useEffect(() => {
    if (view && prev.current !== undefined && key && key !== prev.current) buzz(180);
    if (view) prev.current = key;
  }, [key, view]);

  const lastWin = view?.last && view.last.captainId === meId ? view.last.at : 0;
  const prevWin = useRef(0);
  useEffect(() => {
    if (lastWin && prevWin.current && lastWin !== prevWin.current) buzz([60, 50, 60]);
    prevWin.current = lastWin;
  }, [lastWin]);

  return by;
}

function BidPanel({
  view,
  stage,
  me,
  mine,
  outbid,
  post,
}: {
  view: DraftView;
  stage: Stage;
  me: PublicCaptain;
  mine: TeamStat;
  outbid: string | null;
  post: (path: "bid", body: unknown) => Promise<string | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ msg: string; lot: string } | null>(null);
  const [custom, setCustom] = useState("");
  const [showCustom, setShowCustom] = useState(false);

  if (stage.kind !== "bidding" && stage.kind !== "ready") return null;
  const lot = stage.lot;
  const open = stage.kind === "bidding";
  const { minBid, increment } = view.settings;
  const top = lot.top;
  const lowest = top ? top.amount + increment : minBid;
  const box = "px-4 pb-4";
  const note = (text: string, tone: "plain" | "good" | "bad" = "plain") => (
    <div className={box}>
      <p
        className={`rounded-md px-3 py-3 font-semibold ${tone === "bad" ? "text-alarm bg-[#fdeeee]" : "bg-paper"}`}
        style={tone === "good" ? { background: me.color, color: textOn(me.color) } : undefined}
      >
        {text}
      </p>
    </div>
  );

  if (top?.captainId === me.id) return note("You have the top bid. If nobody beats it, they’re yours.", "good");
  if (!mine.room) return note("Your team is full. You can watch the rest of the auction.");
  if (mine.maxBid < lowest)
    return note(
      mine.reserve > 0
        ? `You can bid up to ${mine.maxBid} right now (you need to keep ${mine.reserve} for your other empty spots), so you can’t beat ${top?.amount ?? lowest}.`
        : `You have ${mine.free} credits left, so you can’t beat ${top?.amount ?? lowest}.`,
    );

  const amounts = [...new Set([lowest, lowest + 4 * increment, lowest + 9 * increment])].filter((a) => a <= mine.maxBid);
  const customAmount = Math.floor(Number(custom));
  const customOk = custom !== "" && customAmount >= lowest && customAmount <= mine.maxBid;
  const shownErr = err && err.lot === `${lot.playerId}:${lot.since}` ? err.msg : null;

  async function bid(amount: number) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    const e = await post("bid", { playerId: lot.playerId, amount });
    setBusy(false);
    if (e) setErr({ msg: e, lot: `${lot.playerId}:${lot.since}` });
    else {
      setCustom("");
      setShowCustom(false);
    }
  }

  return (
    <div className={`${box} space-y-2.5`}>
      {outbid && open && <p className="font-semibold text-alarm">{outbid} outbid you.</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => bid(amounts[0])}
          disabled={!open || busy}
          className="flex-1 h-14 rounded-md bg-pitch text-white text-xl font-bold tabular-nums hover:bg-pitch-deep disabled:bg-line disabled:text-muted"
        >
          {!open ? `Opens in ${Math.ceil((stage.kind === "ready" ? stage.left : 0) / 1000)}` : busy ? "Bidding…" : `Bid ${amounts[0]}`}
        </button>
        {amounts.slice(1).map((a) => (
          <button
            key={a}
            type="button"
            onClick={() => bid(a)}
            disabled={!open || busy}
            className="h-14 min-w-16 px-3 rounded-md border-2 border-pitch text-pitch text-lg font-bold tabular-nums hover:bg-pitch hover:text-white disabled:border-line disabled:text-muted disabled:bg-transparent"
          >
            {a}
          </button>
        ))}
      </div>

      {showCustom ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (customOk) bid(customAmount);
          }}
        >
          <input
            type="number"
            inputMode="numeric"
            autoFocus
            min={lowest}
            max={mine.maxBid}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            placeholder={`${lowest} to ${mine.maxBid}`}
            aria-label="Your bid"
            className="flex-1 h-12 rounded-md border border-line px-3 text-lg font-bold tabular-nums"
          />
          <button
            type="submit"
            disabled={!open || busy || !customOk}
            className="h-12 px-4 rounded-md bg-ink text-white font-semibold disabled:bg-line disabled:text-muted"
          >
            {customOk ? `Bid ${customAmount}` : "Bid"}
          </button>
        </form>
      ) : (
        <button type="button" onClick={() => setShowCustom(true)} className="text-sm font-semibold text-pitch underline underline-offset-2">
          Bid a different amount
        </button>
      )}

      {shownErr && <p className="text-alarm text-sm font-medium">{shownErr}</p>}
      <p className="text-sm text-muted">
        You can bid up to {mine.maxBid}
        {mine.reserve > 0 ? `, keeping ${mine.reserve} for your other empty spots` : ""}.
      </p>
    </div>
  );
}
