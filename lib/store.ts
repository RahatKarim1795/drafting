import { Redis } from "@upstash/redis";
import type { Draft } from "./types";
import { DraftError } from "./engine";

/**
 * Drafts live in Upstash Redis on Vercel (env vars from the Vercel ↔ Upstash
 * integration). Locally, with no env vars set, an in-memory store is used.
 *
 * Every write is a compare-and-set on a version number, so two captains
 * bidding in the same millisecond can't overwrite each other.
 */

type Stored = { draft: Draft; ver: number };

interface Backend {
  read(id: string): Promise<Stored | null>;
  /** Write only if the stored version is still `expected`. */
  cas(id: string, draft: Draft, expected: number): Promise<boolean>;
}

const TTL_SEC = 60 * 60 * 24 * 30; // keep drafts for 30 days

const CAS_SCRIPT = `
local cur = redis.call('GET', KEYS[2])
if cur == false then cur = '0' end
if cur ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[3], 'EX', ARGV[4])
redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[4])
return 1
`;

function redisBackend(url: string, token: string): Backend {
  const redis = new Redis({ url, token, automaticDeserialization: false });
  const k = (id: string) => [`draft:${id}`, `draft:${id}:v`];
  return {
    async read(id) {
      const [raw, ver] = (await redis.mget<(string | null)[]>(...k(id))) ?? [];
      if (!raw) return null;
      return { draft: JSON.parse(raw) as Draft, ver: Number(ver ?? 0) };
    },
    async cas(id, draft, expected) {
      const res = await redis.eval(CAS_SCRIPT, k(id), [String(expected), String(expected + 1), JSON.stringify(draft), String(TTL_SEC)]);
      return Number(res) === 1;
    },
  };
}

function memoryBackend(): Backend {
  const g = globalThis as unknown as { __draftMem?: Map<string, { json: string; ver: number }> };
  const mem = (g.__draftMem ??= new Map());
  return {
    async read(id) {
      const hit = mem.get(id);
      return hit ? { draft: JSON.parse(hit.json) as Draft, ver: hit.ver } : null;
    },
    async cas(id, draft, expected) {
      const cur = mem.get(id)?.ver ?? 0;
      if (cur !== expected) return false;
      mem.set(id, { json: JSON.stringify(draft), ver: cur + 1 });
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

export async function loadDraft(id: string): Promise<Stored | null> {
  if (!/^[a-z0-9]{4,16}$/i.test(id)) return null;
  return getBackend().read(id);
}

export async function insertDraft(draft: Draft) {
  const ok = await getBackend().cas(draft.id, draft, 0);
  if (!ok) throw new DraftError("Couldn't create the draft, please try again.", 409);
}

/** Read → change → write, retrying when someone else wrote in between. */
export async function mutateDraft(id: string, change: (d: Draft) => Draft): Promise<Draft> {
  const be = getBackend();
  for (let attempt = 0; attempt < 12; attempt++) {
    const cur = await be.read(id);
    if (!cur) throw new DraftError("This draft doesn't exist or has expired.", 404);
    const next = change(cur.draft); // may throw DraftError
    if (next === cur.draft) return next;
    if (await be.cas(id, next, cur.ver)) return next;
    await new Promise((r) => setTimeout(r, 15 + Math.random() * 40 * (attempt + 1)));
  }
  throw new DraftError("The draft is busy, please try again.", 503);
}
