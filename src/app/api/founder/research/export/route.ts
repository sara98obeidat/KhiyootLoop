import { getVersion } from "@/config/experiment";
import { buildContext, buildWorkbook, exportFileName, type ExportKind } from "@/lib/research/export";
import { filterWindow } from "@/lib/research/metrics";
import { parseFilter } from "@/lib/research/filters";
import { requireFounderResearch } from "@/lib/research/founderGuard";
import { getRuntime } from "@/lib/runtime";
import { json } from "@/lib/http/request";

export const dynamic = "force-dynamic";

/** Founder-only Excel download. Never public: authorised on the server and by row-level security. */
export async function GET(req: Request) {
  const auth = await requireFounderResearch(req, { mutating: false });
  if (!auth.ok) return auth.response;
  const url = new URL(req.url);
  const kindParam = url.searchParams.get("kind") ?? "academic";
  const kind: ExportKind | null = kindParam === "academic" || kindParam === "contact" || kindParam === "freetext" ? kindParam : null;
  if (!kind) return json({ ok: false, message: "Unknown export." }, 400);
  const filter = parseFilter(url.searchParams);
  const cfg = getVersion(filter.version)!;
  const rt = getRuntime();
  if (!rt.ok) return json({ ok: false, message: "Not configured." }, 503);
  try {
    const data = await auth.fr.reader.load({ ...filterWindow(filter), experimentId: cfg.experimentId, version: cfg.version });
    const now = new Date();
    const buf = await buildWorkbook(kind, buildContext(data, cfg, filter, rt.secret, now));
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${exportFileName(kind, filter, now)}"`,
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch (e) {
    console.error("[research export] failed:", e instanceof Error ? e.message : e);
    return json({ ok: false, message: "The export could not be created. Check that the research database migration has been run." }, 500);
  }
}
