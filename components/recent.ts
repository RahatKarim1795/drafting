"use client";

import { useMemo, useSyncExternalStore } from "react";

export type RecentDraft = { id: string; adminKey: string; name: string; createdAt: number };

const KEY = "team-draft:admin";

const EVENT = "team-draft:recent";

function parse(json: string | null): RecentDraft[] {
  try {
    const raw = JSON.parse(json ?? "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function listDrafts(): RecentDraft[] {
  try {
    return parse(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

export function rememberDraft(d: RecentDraft) {
  try {
    const rest = listDrafts().filter((x) => x.id !== d.id);
    localStorage.setItem(KEY, JSON.stringify([d, ...rest].slice(0, 20)));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* storage unavailable: nothing to remember */
  }
}

export function forgetDraft(id: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify(listDrafts().filter((x) => x.id !== id)));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* ignore */
  }
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** Drafts this browser created, newest first. Empty during server rendering. */
export function useRecentDrafts() {
  const json = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(KEY);
      } catch {
        return null;
      }
    },
    () => null,
  );
  return useMemo(() => parse(json), [json]);
}
