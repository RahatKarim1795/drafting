import { DraftError, settle, toView } from "@/lib/engine";
import { handle, json } from "@/lib/http";
import { loadDraft } from "@/lib/store";

export async function GET(req: Request, ctx: RouteContext<"/api/drafts/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const stored = await loadDraft(id);
    if (!stored) throw new DraftError("This draft doesn't exist or has expired.", 404);

    const now = Date.now();
    const draft = settle(stored.draft, now);
    const adminKey = req.headers.get("x-admin-key");
    const token = req.headers.get("x-captain-token");
    const isAdmin = !!adminKey && adminKey === draft.adminKey;
    const me = token ? draft.captains.find((c) => c.token === token) : undefined;
    if (adminKey && !isAdmin) throw new DraftError("This admin link isn't valid.", 403);
    if (token && !me) throw new DraftError("This captain link isn't valid.", 403);

    return json(toView(draft, now, { isAdmin, meId: me?.id }));
  });
}
