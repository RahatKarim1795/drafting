import { DraftError, placeBid, settle, toView } from "@/lib/engine";
import { handle, json, readBody } from "@/lib/http";
import { mutateDraft } from "@/lib/store";

export async function POST(req: Request, ctx: RouteContext<"/api/drafts/[id]/bid">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const token = req.headers.get("x-captain-token") ?? "";
    const body = await readBody<{ playerId?: string; amount?: number }>(req);

    let meId = "";
    const { draft, ver } = await mutateDraft(id, (d) => {
      const me = d.captains.find((c) => c.token === token);
      if (!token || !me) throw new DraftError("This captain link isn't valid.", 403);
      meId = me.id;
      const now = Date.now();
      return placeBid(settle(d, now), me.id, String(body.playerId ?? ""), body.amount, now);
    });

    return json(toView(draft, Date.now(), ver, { meId }));
  });
}
