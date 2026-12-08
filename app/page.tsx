"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { forgetDraft, rememberDraft, useRecentDrafts } from "@/components/recent";

function lines(s: string) {
  return s
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

export default function Home() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [captains, setCaptains] = useState("");
  const [players, setPlayers] = useState("");
  const [credits, setCredits] = useState("100");
  const [minBid, setMinBid] = useState("1");
  const [increment, setIncrement] = useState("1");
  const [seconds, setSeconds] = useState("15");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recent = useRecentDrafts();

  const capList = lines(captains);
  const playerList = lines(players).map((l) => {
    const [n, ...rest] = l.split(",");
    return { name: n.trim(), note: rest.join(",").trim() || undefined };
  });

  let shape = "";
  if (capList.length >= 2 && playerList.length >= capList.length) {
    const base = Math.floor(playerList.length / capList.length);
    const extra = playerList.length % capList.length;
    shape = extra
      ? `${playerList.length} players across ${capList.length} teams: ${extra} team${extra === 1 ? "" : "s"} of ${base + 1}, ${capList.length - extra} of ${base}.`
      : `${playerList.length} players across ${capList.length} teams: ${base} each.`;
  }
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const p of playerList) {
    const k = p.name.toLowerCase();
    if (seen.has(k)) dupes.add(p.name);
    seen.add(k);
  }
  const bidSec = Math.min(120, Math.max(5, Math.floor(Number(seconds)) || 15));
  const minMinutes = Math.ceil((playerList.length * (bidSec + 4)) / 60);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          captains: capList,
          players: playerList,
          settings: {
            credits: Number(credits),
            minBid: Number(minBid),
            increment: Number(increment),
            bidSeconds: bidSec,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't create the draft.");
      rememberDraft({ id: data.id, adminKey: data.adminKey, name: name.trim() || "Team draft", createdAt: Date.now() });
      router.push(`/d/${data.id}/admin/${data.adminKey}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the draft.");
      setBusy(false);
    }
  }

  const field = "w-full rounded-md border border-line bg-card px-3";
  const num = `${field} h-11 tabular-nums`;

  return (
    <main className="flex-1 mx-auto w-full max-w-5xl px-4 py-10 sm:py-14">
      <h1 className="cond text-5xl sm:text-7xl font-extrabold leading-[0.95] max-w-[14ch]">Bid for your team.</h1>
      <p className="mt-4 text-lg text-muted max-w-[60ch] leading-relaxed">
        Captains get the same pot of credits. Players come up one at a time, and each bid restarts a short clock.
        When it runs out, the top bidder gets the player.
      </p>

      <form onSubmit={create} className="mt-10 grid gap-8 lg:grid-cols-[1fr_340px]">
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="sm:col-span-2 block">
            <span className="font-semibold">Draft name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Friday night five-a-side"
              className={`${field} h-11 mt-1.5`}
            />
          </label>
          <label className="block">
            <span className="font-semibold">Captains</span>
            <span className="block text-sm text-muted">One per line</span>
            <textarea
              value={captains}
              onChange={(e) => setCaptains(e.target.value)}
              rows={8}
              required
              placeholder={"Arif\nNadia\nSabbir\nTanvir"}
              className={`${field} py-2 mt-1.5 leading-relaxed`}
            />
          </label>
          <label className="block">
            <span className="font-semibold">Players</span>
            <span className="block text-sm text-muted">One per line. Add a note after a comma, like “Rafi, keeper”</span>
            <textarea
              value={players}
              onChange={(e) => setPlayers(e.target.value)}
              rows={8}
              required
              placeholder={"Rafi, keeper\nMim\nShakib\nJoya, quick on the wing"}
              className={`${field} py-2 mt-1.5 leading-relaxed`}
            />
          </label>
          <div className="sm:col-span-2 min-h-6">
            <p className="text-muted">{shape || "Captains aren’t in the player list unless you add them there too."}</p>
            {dupes.size > 0 && (
              <p className="text-alarm mt-1">
                Listed twice: {[...dupes].join(", ")}. Add a note after a comma to tell them apart.
              </p>
            )}
          </div>
        </div>

        <div className="rounded-md border border-line bg-card p-5 h-fit">
          <h2 className="semi-cond text-xl font-bold mb-4">Rules</h2>
          <div className="grid grid-cols-2 gap-4">
            <label className="block col-span-2">
              <span className="font-medium">Credits per captain</span>
              <input type="number" min={1} value={credits} onChange={(e) => setCredits(e.target.value)} className={`${num} mt-1`} />
            </label>
            <label className="block">
              <span className="font-medium">Opening bid</span>
              <input type="number" min={1} value={minBid} onChange={(e) => setMinBid(e.target.value)} className={`${num} mt-1`} />
            </label>
            <label className="block">
              <span className="font-medium">Raise by at least</span>
              <input type="number" min={1} value={increment} onChange={(e) => setIncrement(e.target.value)} className={`${num} mt-1`} />
            </label>
            <label className="block col-span-2">
              <span className="font-medium">Clock per player</span>
              <span className="block text-sm text-muted">Seconds. Every bid resets it.</span>
              <input type="number" min={5} max={120} value={seconds} onChange={(e) => setSeconds(e.target.value)} className={`${num} mt-1`} />
            </label>
          </div>
          <p className="mt-4 text-sm text-muted leading-relaxed">
            Captains always keep the opening bid for each empty spot on their team, so nobody can spend everything on one
            player.
            {playerList.length > 0 && ` With ${playerList.length} players, expect at least ${minMinutes} minutes.`}
          </p>
          <button
            type="submit"
            disabled={busy}
            className="mt-5 w-full h-12 rounded-md bg-pitch text-white text-lg font-semibold hover:bg-pitch-deep disabled:opacity-50"
          >
            {busy ? "Creating…" : "Create draft"}
          </button>
          {error && <p className="mt-3 text-alarm">{error}</p>}
        </div>
      </form>

      {recent.length > 0 && (
        <section className="mt-14">
          <h2 className="semi-cond text-xl font-bold mb-2">Drafts you run on this device</h2>
          <ul className="divide-y divide-line border-y border-line">
            {recent.map((d) => (
              <li key={d.id} className="py-2.5 flex items-center gap-3">
                <a href={`/d/${d.id}/admin/${d.adminKey}`} className="flex-1 font-semibold text-pitch underline-offset-2 hover:underline">
                  {d.name}
                </a>
                <span className="text-sm text-muted">{new Date(d.createdAt).toLocaleDateString()}</span>
                <button
                  type="button"
                  className="text-sm text-muted hover:text-alarm"
                  onClick={() => forgetDraft(d.id)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
