import { DraftError, settle, toView } from "@/lib/engine";
import { handle, json } from "@/lib/http";
import { loadDraft, loadMeta, mutateDraft } from "@/lib/store";

/**
 * Polled about once a second by every open page.
 * Send `x-draft-ver` with the version you already have: if nothing changed,
 * the answer is a tiny `{ same: true }`.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/drafts/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const known = Number(req.headers.get("x-draft-ver") ?? -1);

    const meta = await loadMeta(id);
    if (!meta) throw new DraftError("This draft doesn't exist or has expired.", 404);
    const now = Date.now();
    const due = meta.due > 0 && now >= meta.due;
    if (known === meta.ver && !due) return json({ same: true, ver: meta.ver, serverNow: now });

    // A player's clock ran out: close them and put up the next one. Whoever polls first does it.
    const stored = due ? await mutateDraft(id, (d) => settle(d, Date.now())) : await loadDraft(id);
    if (!stored) throw new DraftError("This draft doesn't exist or has expired.", 404);

    const { draft, ver } = stored;
    const adminKey = req.headers.get("x-admin-key");
    const token = req.headers.get("x-captain-token");
    const isAdmin = !!adminKey && adminKey === draft.adminKey;
    const me = token ? draft.captains.find((c) => c.token === token) : undefined;
    if (adminKey && !isAdmin) throw new DraftError("This admin link isn't valid.", 403);
    if (token && !me) throw new DraftError("This captain link isn't valid.", 403);

    return json(toView(draft, Date.now(), ver, { isAdmin, meId: me?.id }));
  });
}
