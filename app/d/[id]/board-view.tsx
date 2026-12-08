"use client";

import { useParams } from "next/navigation";
import { Activity, ConnectionBanner, LoadState, Pool, rosterLabel, StageCard, Teams } from "@/components/board";
import { useDraft, useServerNow, useWakeLock } from "@/components/useDraft";

/** The public board: made for a TV or projector, read-only. */
export default function BoardView() {
  const { id } = useParams<{ id: string }>();
  const { view, error, offset } = useDraft(id);
  const now = useServerNow(offset);
  useWakeLock(view?.phase === "live");

  if (!view) return <LoadState error={error} />;

  return (
    <div className="flex-1">
      <header className="border-b border-line">
        <div className="mx-auto max-w-7xl px-4 py-4">
          <h1 className="cond text-4xl sm:text-5xl font-extrabold leading-none">{view.name}</h1>
          <p className="mt-2 text-muted tabular-nums">
            {view.players.length} players, {view.captains.length} teams of {rosterLabel(view)},{" "}
            {view.settings.credits} credits per captain
          </p>
        </div>
        <ConnectionBanner error={error} />
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 space-y-8">
        <StageCard view={view} now={now} />
        <Teams view={view} />
        <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
          <Pool view={view} />
          <Activity view={view} />
        </div>
      </main>
    </div>
  );
}
