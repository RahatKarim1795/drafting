"use client";

import { useParams } from "next/navigation";
import { Activity, Clock, LoadState, PlayerGrid, rosterLabel, Teams } from "@/components/board";
import { useDraft, useServerNow } from "@/components/useDraft";

export default function BoardView() {
  const { id } = useParams<{ id: string }>();
  const { view, error, offset } = useDraft(id);
  const now = useServerNow(offset);

  if (!view) return <LoadState error={error} />;

  return (
    <div className="flex-1">
      <header className="border-b border-line">
        <div className="mx-auto max-w-7xl px-4 py-5 flex flex-wrap items-end gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1">
            <h1 className="cond text-4xl sm:text-6xl font-extrabold leading-none">{view.name}</h1>
            <p className="mt-2 text-muted tabular-nums">
              {view.players.length} players, {view.captains.length} teams of {rosterLabel(view)},{" "}
              {view.settings.credits} credits per captain
            </p>
          </div>
          <Clock view={view} now={now} />
        </div>
        {error && <p className="bg-alarm text-white text-sm text-center py-1">{error}</p>}
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 space-y-8">
        <Teams view={view} />
        <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
          <PlayerGrid view={view} />
          <Activity view={view} />
        </div>
      </main>
    </div>
  );
}
