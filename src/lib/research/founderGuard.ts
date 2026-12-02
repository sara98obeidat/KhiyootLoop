import "server-only";
import { isSameOrigin, json } from "@/lib/http/request";
import { getFounderResearch, type FounderResearch } from "./runtime";

/** Server-side founder check for research routes (the database checks again with row-level security). */
export async function requireFounderResearch(
  req: Request,
  opts: { mutating: boolean },
): Promise<{ ok: true; fr: Extract<FounderResearch, { ok: true }> } | { ok: false; response: Response }> {
  if (opts.mutating && !isSameOrigin(req)) {
    return { ok: false, response: json({ ok: false, code: "forbidden", message: "Cross-site request refused." }, 403) };
  }
  const fr = await getFounderResearch();
  if (!fr.ok) {
    return {
      ok: false,
      response: json({ ok: false, code: fr.reason, message: "Founder sign-in required." }, fr.reason === "not_founder" ? 403 : fr.reason === "not_configured" ? 503 : 401),
    };
  }
  return { ok: true, fr };
}
