import { z } from "zod";
import { requireFounderResearch } from "@/lib/research/founderGuard";
import { json, readJson } from "@/lib/http/request";

export const dynamic = "force-dynamic";

const text = (max: number) =>
  z
    .string()
    .max(max)
    .transform((s) => (s.trim() ? s.trim() : null))
    .nullable();
const date = z
  .string()
  .regex(/^(\d{4}-\d{2}-\d{2})?$/)
  .transform((s) => (s ? s : null))
  .nullable();

const Entry = z
  .object({
    id: z.uuid().optional(),
    version: z.string().regex(/^V[0-9]{1,3}$/),
    hypothesis: text(2000),
    planned_audience: text(2000),
    metric: text(1000),
    denominator: text(1000),
    success_criterion: text(1000),
    start_date: date,
    end_date: date,
    results_notes: text(4000),
    learning: text(4000),
    decision: text(2000),
    next_changes: text(4000),
  })
  .strict();

const Schema = z.union([
  z.object({ action: z.literal("save"), entry: Entry }).strict(),
  z.object({ action: z.literal("delete"), id: z.uuid() }).strict(),
]);

/** Founder experiment log: entered by hand, never filled in automatically. */
export async function POST(req: Request) {
  const auth = await requireFounderResearch(req, { mutating: true });
  if (!auth.ok) return auth.response;
  const body = await readJson(req);
  if (!body.ok) return json({ ok: false, message: body.message }, body.status);
  const p = Schema.safeParse(body.value);
  if (!p.success) return json({ ok: false, message: "Please check the entries (dates as YYYY-MM-DD, texts not too long)." }, 400);
  try {
    if (p.data.action === "delete") {
      const ok = await auth.fr.reader.deleteLog(p.data.id);
      return ok ? json({ ok: true }) : json({ ok: false, message: "Entry not found." }, 404);
    }
    const row = await auth.fr.reader.saveLog(p.data.entry);
    return json({ ok: true, entry: row });
  } catch (e) {
    console.error("[research log] failed:", e instanceof Error ? e.message : e);
    return json({ ok: false, message: "Could not save the log entry." }, 500);
  }
}
