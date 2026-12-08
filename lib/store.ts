import { Redis } from "@upstash/redis";
import type { Draft } from "./types";
import { DraftError, dueAt } from "./engine";

/**
 * Drafts live in Upstash Redis on Vercel (env vars from the Vercel ↔ Upstash
 * integration). Locally, with no env vars set, an in-memory store is used.
 *
 * Three keys per draft:
 *   draft:<id>      the draft as JSON
 *   draft:<id>:v    a version number, bumped on every write
 *   draft:<id>:due  when the current player's clock runs out (0 if nothing is running)
 *
 * Polls read only the two small keys, so an unchanged draft costs one tiny
 * command. Every write is a compare-and-set on the version, so two captains
 * bidding in the same millisecond can't overwrite each other.
 */

export type Stored = { draft: Draft; ver: number };
export type Meta = { ver: number; due: number };

interface Backend {
  meta(id: string): Promise<Meta | null>;
  read(id: string): Promise<Stored | null>;
  /** Write only if the stored version is still `expected`. */
  cas(id: string, draft: Draft, expected: number): Promise<boolean>;
}

const TTL_SEC = 60 * 60 * 24 * 30; // keep drafts for 30 days after their last change

const CAS_SCRIPT = `
local cur = redis.call('GET', KEYS[2])
if cur == false then cur = '0' end
if cur ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[3], 'EX', ARGV[4])
redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[4])
redis.call('SET', KEYS[3], ARGV[5], 'EX', ARGV[4])
return 1
`;

function redisBackend(url: string, token: string): Backend {
  const redis = new Redis({ url, token, automaticDeserialization: false });
  const keys = (id: string) => ({ doc: `draft:${id}`, ver: `draft:${id}:v`, due: `draft:${id}:due` });
  return {
    async meta(id) {
      const k = keys(id);
      const [ver, due] = (await redis.mget<(string | null)[]>(k.ver, k.due)) ?? [];
      if (ver === null || ver === undefined) return null;
      return { ver: Number(ver), due: Number(due ?? 0) };
    },
    async read(id) {
      const k = keys(id);
      const [raw, ver] = (await redis.mget<(string | null)[]>(k.doc, k.ver)) ?? [];
      if (!raw) return null;
      return { draft: JSON.parse(raw) as Draft, ver: Number(ver ?? 0) };
    },
    async cas(id, draft, expected) {
      const k = keys(id);
      const res = await redis.eval(
        CAS_SCRIPT,
        [k.doc, k.ver, k.due],
        [String(expected), String(expected + 1), JSON.stringify(draft), String(TTL_SEC), String(dueAt(draft))],
      );
      return Number(res) === 1;
    },
  };
}

function memoryBackend(): Backend {
  const g = globalThis as unknown as { __draftMem?: Map<string, { json: string; ver: number; due: number }> };
  const mem = (g.__draftMem ??= new Map());
  return {
    async meta(id) {
      const hit = mem.get(id);
      return hit ? { ver: hit.ver, due: hit.due } : null;
    },
    async read(id) {
      const hit = mem.get(id);
      return hit ? { draft: JSON.parse(hit.json) as Draft, ver: hit.ver } : null;
    },
    async cas(id, draft, expected) {
      const cur = mem.get(id)?.ver ?? 0;
      if (cur !== expected) return false;
      mem.set(id, { json: JSON.stringify(draft), ver: cur + 1, due: dueAt(draft) });
      return true;
    },
  };
}

let backend: Backend | null = null;
function getBackend(): Backend {
  if (backend) return backend;
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) backend = redisBackend(url, token);
  else if (process.env.VERCEL)
    throw new DraftError(
      "No database is connected. In Vercel, add Upstash Redis to this project (Storage tab), then redeploy.",
      500,
    );
  else backend = memoryBackend();
  return backend;
}

const validId = (id: string) => /^[a-z0-9]{4,16}$/i.test(id);

export async function loadMeta(id: string): Promise<Meta | null> {
  return validId(id) ? getBackend().meta(id) : null;
}

export async function loadDraft(id: string): Promise<Stored | null> {
  return validId(id) ? getBackend().read(id) : null;
}

export async function insertDraft(draft: Draft) {
  const ok = await getBackend().cas(draft.id, draft, 0);
  if (!ok) throw new DraftError("Couldn't create the draft, please try again.", 409);
}

/** Read → change → write, retrying when someone else wrote in between. */
export async function mutateDraft(id: string, change: (d: Draft) => Draft): Promise<Stored> {
  const be = getBackend();
  for (let attempt = 0; attempt < 12; attempt++) {
    const cur = await be.read(id);
    if (!cur) throw new DraftError("This draft doesn't exist or has expired.", 404);
    const next = change(cur.draft); // may throw DraftError
    if (next === cur.draft) return cur;
    if (await be.cas(id, next, cur.ver)) return { draft: next, ver: cur.ver + 1 };
    await new Promise((r) => setTimeout(r, 15 + Math.random() * 40 * (attempt + 1)));
  }
  throw new DraftError("The draft is busy, please try again.", 503);
}
