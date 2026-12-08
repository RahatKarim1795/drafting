"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import type { DraftView, Player, PublicCaptain } from "@/lib/types";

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

export function fmtClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

export function rosterLabel(view: DraftView) {
  const { base, extra } = view.roster;
  return extra ? `${base}–${base + 1}` : `${base}`;
}

export type TeamLine = { player: Player; price: number; state: "won" | "leading" | "placed" };
export type TeamStat = { captain: PublicCaptain; lines: TeamLine[]; committed: number; free: number; count: number };

export function teamStats(view: DraftView): Record<string, TeamStat> {
  const out: Record<string, TeamStat> = {};
  for (const c of view.captains) out[c.id] = { captain: c, lines: [], committed: 0, free: view.settings.credits, count: 0 };
  const byId = new Map(view.players.map((p) => [p.id, p]));
  for (const [pid, s] of Object.entries(view.sold)) {
    const t = out[s.captainId];
    const p = byId.get(pid);
    if (!t || !p) continue;
    t.lines.push({ player: p, price: s.price, state: s.via === "bid" ? "won" : "placed" });
  }
  for (const [pid, h] of Object.entries(view.high)) {
    const t = out[h.captainId];
    const p = byId.get(pid);
    if (!t || !p) continue;
    t.lines.push({ player: p, price: h.amount, state: "leading" });
  }
  for (const t of Object.values(out)) {
    t.committed = t.lines.reduce((a, l) => a + l.price, 0);
    t.free = view.settings.credits - t.committed;
    t.count = t.lines.length;
    t.lines.sort((a, b) => b.price - a.price || a.player.name.localeCompare(b.player.name));
  }
  return out;
}

/** Bidding counts as open until the server closes it; a few hundred ms of lag is covered by "Closing…". */
export function clockState(view: DraftView, now: number) {
  if (view.phase === "bidding" && view.endsAt !== null) {
    const left = view.endsAt - now;
    return { open: left > 0, left };
  }
  return { open: false, left: 0 };
}

/* ------------------------------------------------------------- clock */

export function Clock({ view, now, size = "xl" }: { view: DraftView; now: number; size?: "xl" | "md" }) {
  const { open, left } = clockState(view, now);
  const big = size === "xl" ? "text-7xl sm:text-8xl" : "text-4xl sm:text-5xl";
  const caption = size === "xl" ? "text-base" : "text-sm";

  if (view.phase === "bidding") {
    const urgent = open && left <= 10_000;
    return (
      <div className="text-right leading-none" role="timer" aria-live="off">
        <div
          className={`wide font-extrabold tabular-nums tracking-tight ${big} ${urgent ? "text-alarm final-seconds" : "text-ink"}`}
        >
          {now === 0 ? "–:––" : open ? fmtClock(left) : "0:00"}
        </div>
        <div className={`mt-1.5 text-muted ${caption}`}>
          {open ? `left in round ${view.round}` : "Closing the round…"}
        </div>
      </div>
    );
  }

  const label =
    view.phase === "lobby"
      ? "Bidding hasn’t started"
      : view.phase === "review"
        ? `Round ${view.round} closed`
        : "Teams are final";
  return (
    <div className="text-right">
      <div className={`semi-cond font-bold ${size === "xl" ? "text-3xl" : "text-xl"}`}>{label}</div>
    </div>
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
  onRemove?: (playerId: string) => void;
}) {
  const stats = teamStats(view);
  const target = rosterLabel(view);
  return (
    <section aria-label="Teams" className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(210px,1fr))]">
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
                  <span className={`truncate flex-1 ${l.state === "leading" ? "text-muted" : "font-medium"}`}>
                    {l.player.name}
                    {l.state === "leading" && <span className="ml-1.5 text-xs">leading</span>}
                    {l.state === "placed" && <span className="ml-1.5 text-xs text-muted">placed</span>}
                  </span>
                  <span className="tabular-nums font-semibold">{l.state === "placed" ? "–" : l.price}</span>
                  {onRemove && l.state !== "leading" && (
                    <button
                      type="button"
                      onClick={() => onRemove(l.player.id)}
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

/* ------------------------------------------------------------ players */

export type Filter = "all" | "nobids" | "mine" | "outbid";

export function PlayerGrid({
  view,
  meId,
  renderAction,
  flashId,
  outbid,
}: {
  view: DraftView;
  meId?: string | null;
  renderAction?: (p: Player) => ReactNode;
  flashId?: string | null;
  outbid?: Set<string>; // players this captain bid on but no longer leads
}) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const caps = useMemo(() => new Map(view.captains.map((c) => [c.id, c])), [view.captains]);

  const list = view.players.filter((p) => {
    if (q && !`${p.name} ${p.note ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())) return false;
    const owner = view.sold[p.id]?.captainId ?? view.high[p.id]?.captainId;
    if (filter === "nobids") return !owner;
    if (filter === "mine") return meId ? owner === meId : !!view.sold[p.id];
    if (filter === "outbid") return !!outbid?.has(p.id);
    return true;
  });

  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "nobids", label: "No bids yet" },
    { id: "mine", label: meId ? "Yours" : "Sold" },
    ...(outbid ? [{ id: "outbid" as const, label: outbid.size ? `Outbid (${outbid.size})` : "Outbid" }] : []),
  ];

  return (
    <section aria-label="Players">
      <div className="flex flex-wrap gap-2 items-center mb-3">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a player"
          aria-label="Find a player"
          className="flex-1 min-w-40 h-10 rounded-md border border-line bg-card px-3"
        />
        <div className="flex rounded-md border border-line bg-card p-0.5" role="group" aria-label="Show">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              aria-pressed={filter === f.id}
              className={`h-9 px-3 rounded text-sm font-medium ${
                filter === f.id ? "bg-ink text-white" : "text-muted hover:text-ink"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {list.length === 0 && <p className="text-muted py-6">No players match.</p>}

      <ul className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(250px,1fr))]">
        {list.map((p) => {
          const sale = view.sold[p.id];
          const top = view.high[p.id];
          const owner = sale ? caps.get(sale.captainId) : top ? caps.get(top.captainId) : undefined;
          const color = owner?.color ?? "#d0d9d1";
          const mine = !!meId && owner?.id === meId;
          return (
            <li
              key={p.id}
              className={`rounded-md bg-card border border-line flex flex-col ${flashId === p.id ? "landed" : ""}`}
              style={{
                borderLeft: `6px solid ${color}`,
                background: sale ? tint(color, 14) : mine ? tint(color, 7) : undefined,
                ["--landed" as string]: color,
              }}
            >
              <div className="px-3 pt-2.5 pb-2 flex gap-3 items-start">
                <div className="min-w-0 flex-1">
                  <div className="cond text-[1.35rem] font-extrabold leading-tight truncate">{p.name}</div>
                  {p.note && <div className="text-sm text-muted truncate">{p.note}</div>}
                  {outbid?.has(p.id) && <div className="text-sm font-semibold text-alarm">You were outbid</div>}
                </div>
                <div className="text-right shrink-0">
                  {sale ? (
                    <>
                      <div className="cond text-[1.35rem] font-extrabold tabular-nums leading-tight">
                        {sale.via === "bid" ? sale.price : "–"}
                      </div>
                      <Chip captain={owner} you={mine} />
                    </>
                  ) : top ? (
                    <>
                      <div className="cond text-[1.35rem] font-extrabold tabular-nums leading-tight">{top.amount}</div>
                      <Chip captain={owner} you={mine} />
                    </>
                  ) : (
                    <div className="text-sm text-muted pt-1">No bids</div>
                  )}
                </div>
              </div>
              {sale && (
                <div className="px-3 pb-2.5 text-sm text-muted">
                  {sale.via === "bid" ? `Won in round ${sale.round}` : "Placed by the admin"}
                </div>
              )}
              {!sale && renderAction?.(p)}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Chip({ captain, you }: { captain?: PublicCaptain; you?: boolean }) {
  if (!captain) return null;
  return (
    <span
      className="inline-block mt-1 max-w-32 truncate rounded px-1.5 py-0.5 text-xs font-semibold align-top"
      style={{ background: captain.color, color: textOn(captain.color) }}
    >
      {you ? "You" : captain.name}
    </span>
  );
}

/* ----------------------------------------------------------- activity */

export function Activity({ view, limit = 30 }: { view: DraftView; limit?: number }) {
  const caps = new Map(view.captains.map((c) => [c.id, c]));
  const players = new Map(view.players.map((p) => [p.id, p]));
  const items = [...view.log].reverse().slice(0, limit);
  return (
    <section aria-label="Activity">
      <h2 className="semi-cond text-lg font-bold mb-2">Activity</h2>
      <ol className="space-y-1.5 text-sm">
        {items.map((e, i) => {
          const time = new Date(e.t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
          if (e.kind === "bid") {
            const c = caps.get(e.captainId ?? "");
            const p = players.get(e.playerId ?? "");
            return (
              <li key={`${e.t}-${i}`} className="flex gap-2 items-baseline">
                <span className="size-2.5 rounded-full shrink-0 translate-y-[1px]" style={{ background: c?.color }} aria-hidden />
                <span className="flex-1">
                  <b className="font-semibold">{c?.name}</b> bid <b className="font-semibold tabular-nums">{e.amount}</b> on{" "}
                  {p?.name}
                </span>
                <time className="text-muted tabular-nums text-xs">{time}</time>
              </li>
            );
          }
          return (
            <li key={`${e.t}-${i}`} className="flex gap-2 items-baseline text-muted">
              <span className="size-2.5 shrink-0" aria-hidden />
              <span className="flex-1">{e.text}</span>
              <time className="tabular-nums text-xs">{time}</time>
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
