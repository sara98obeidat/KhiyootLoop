import { z } from "zod";
import { requireFounderResearch } from "@/lib/research/founderGuard";
import { json, readJson } from "@/lib/http/request";

export const dynamic = "force-dynamic";

const Schema = z.object({ id: z.uuid(), status: z.enum(["new", "contacted", "quoted", "closed"]) }).strict();

export async function POST(req: Request) {
  const auth = await requireFounderResearch(req, { mutating: true });
  if (!auth.ok) return auth.response;
  const body = await readJson(req);
  if (!body.ok) return json({ ok: false, message: body.message }, body.status);
  const p = Schema.safeParse(body.value);
  if (!p.success) return json({ ok: false, message: "Invalid request." }, 400);
  try {
    const ok = await auth.fr.reader.setQuoteFollowUp(p.data.id, p.data.status);
    return ok ? json({ ok: true }) : json({ ok: false, message: "Request not found." }, 404);
  } catch (e) {
    console.error("[research quote-status] failed:", e instanceof Error ? e.message : e);
    return json({ ok: false, message: "Could not update the request." }, 500);
  }
}
