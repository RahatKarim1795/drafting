"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DraftView } from "@/lib/types";

type Auth = { adminKey?: string; token?: string };
type Same = { same: true; ver: number; serverNow: number };

export function useDraft(id: string, auth: Auth = {}) {
  const [view, setView] = useState<DraftView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0); // server clock minus this device's clock
  const seq = useRef(0);
  const applied = useRef(0);
  const ver = useRef(-1);

  const headers = useMemo(() => {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (auth.adminKey) h["x-admin-key"] = auth.adminKey;
    if (auth.token) h["x-captain-token"] = auth.token;
    return h;
  }, [auth.adminKey, auth.token]);

  const apply = useCallback((n: number, data: DraftView | Same, t0: number, t1: number) => {
    if (n < applied.current) return; // an older response arrived late
    applied.current = n;
    setOffset(data.serverNow - (t0 + t1) / 2);
    setError(null);
    if ("same" in data) return;
    ver.current = data.ver;
    setView(data);
  }, []);

  const refresh = useCallback(async () => {
    const n = ++seq.current;
    const t0 = Date.now();
    try {
      const res = await fetch(`/api/drafts/${id}`, {
        headers: { ...headers, "x-draft-ver": String(ver.current) },
        cache: "no-store",
      });
      const t1 = Date.now();
      const data = await res.json();
      if (!res.ok) {
        if (n >= applied.current) setError(data.error ?? "Couldn't load the draft.");
        return;
      }
      apply(n, data, t0, t1);
    } catch {
      if (n >= applied.current) setError("Can't reach the server. Retrying…");
    }
  }, [id, headers, apply]);

  /** POST to an endpoint; returns an error message, or null on success. */
  const post = useCallback(
    async (path: "bid" | "admin", body: unknown): Promise<string | null> => {
      const n = ++seq.current;
      const t0 = Date.now();
      try {
        const res = await fetch(`/api/drafts/${id}/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
        const t1 = Date.now();
        const data = await res.json();
        if (!res.ok) {
          refresh();
          return data.error ?? "That didn't work.";
        }
        apply(n, data, t0, t1);
        return null;
      } catch {
        return "Can't reach the server. Check your connection and try again.";
      }
    },
    [id, headers, apply, refresh],
  );

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await refresh();
      if (stop) return;
      timer = setTimeout(loop, document.visibilityState === "visible" ? 1000 : 5000);
    };
    loop();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  return { view, error, post, refresh, offset };
}

/** Current server time, ticking several times a second. */
export function useServerNow(offset: number, intervalMs = 100) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now() + offset);
    tick();
    const t = setInterval(tick, intervalMs);
    return () => clearInterval(t);
  }, [offset, intervalMs]);
  return now;
}

/** Keeps a phone's screen awake while `on` (where the browser supports it). */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        lock = await navigator.wakeLock.request("screen");
        if (cancelled) lock.release();
      } catch {
        /* not allowed right now (e.g. tab hidden): fine */
      }
    };
    request();
    const onVisible = () => {
      if (document.visibilityState === "visible") request();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      lock?.release().catch(() => {});
    };
  }, [on]);
}
