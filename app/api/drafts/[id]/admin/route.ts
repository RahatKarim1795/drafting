import { adminAct, DraftError, settle, toView, type AdminAction } from "@/lib/engine";
import { handle, json, readBody } from "@/lib/http";
import { mutateDraft } from "@/lib/store";

export async function POST(req: Request, ctx: RouteContext<"/api/drafts/[id]/admin">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const key = req.headers.get("x-admin-key") ?? "";
    const action = await readBody<AdminAction>(req);

    const { draft, ver } = await mutateDraft(id, (d) => {
      if (!key || key !== d.adminKey) throw new DraftError("This admin link isn't valid.", 403);
      const now = Date.now();
      return adminAct(settle(d, now), action, now);
    });

    return json(toView(draft, Date.now(), ver, { isAdmin: true }));
  });
}
