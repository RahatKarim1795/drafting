import { createDraft, type CreateInput } from "@/lib/engine";
import { handle, json, readBody } from "@/lib/http";
import { insertDraft } from "@/lib/store";

export async function POST(req: Request) {
  return handle(async () => {
    const body = await readBody<CreateInput>(req);
    const draft = createDraft(body, Date.now());
    await insertDraft(draft);
    return json({ id: draft.id, adminKey: draft.adminKey });
  });
}
