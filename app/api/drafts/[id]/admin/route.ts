import { adminAct, DraftError, settle, toView, type AdminAction } from "@/lib/engine";
import { handle, json, readBody } from "@/lib/http";
import { mutateDraft } from "@/lib/store";

export async function POST(req: Request, ctx: RouteContext<"/api/drafts/[id]/admin">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const key = req.headers.get("x-admin-key") ?? "";
    const action = await readBody<AdminAction>(req);

    const draft = await mutateDraft(id, (d) => {
      if (!key || key !== d.adminKey) throw new DraftError("This admin link isn't valid.", 403);
      return adminAct(settle(d, Date.now()), action, Date.now());
    });

    return json(toView(draft, Date.now(), { isAdmin: true }));
  });
}
