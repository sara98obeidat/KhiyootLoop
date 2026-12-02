import { z } from "zod";
import { requireFounderResearch } from "@/lib/research/founderGuard";
import { json, readJson } from "@/lib/http/request";

export const dynamic = "force-dynamic";

const Schema = z
  .object({
    flag: z.boolean(),
    sessionIds: z.array(z.uuid()).max(500).optional(),
    visitorId: z.uuid().optional(),
    quoteId: z.uuid().optional(),
  })
  .strict();

/** Founder marks (or unmarks) records as internal checks, to exclude them from results. */
export async function POST(req: Request) {
  const auth = await requireFounderResearch(req, { mutating: true });
  if (!auth.ok) return auth.response;
  const body = await readJson(req);
  if (!body.ok) return json({ ok: false, message: body.message }, body.status);
  const p = Schema.safeParse(body.value);
  if (!p.success) return json({ ok: false, message: "Invalid request." }, 400);
  const r = auth.fr.reader;
  try {
    let sessions = 0;
    let quote = false;
    if (p.data.sessionIds?.length) sessions += await r.setSessionsInternal(p.data.sessionIds, p.data.flag);
    if (p.data.visitorId) sessions += await r.setVisitorInternal(p.data.visitorId, p.data.flag);
    if (p.data.quoteId) quote = await r.setQuoteInternal(p.data.quoteId, p.data.flag);
    return json({ ok: true, sessions, quote });
  } catch (e) {
    console.error("[research internal] failed:", e instanceof Error ? e.message : e);
    return json({ ok: false, message: "Could not update the records." }, 500);
  }
}
