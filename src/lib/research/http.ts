import "server-only";
import { clientIpFromHeaders, sha256Hex } from "@/lib/security";
import { isSameOrigin, json, readJson } from "@/lib/http/request";
import { appVersion, getResearchRuntime } from "./runtime";
import type { DiscoverDeps, DiscoverResult } from "./service";

const SERVER_ERROR: Record<string, string> = {
  track: "Step tracking could not be saved.",
  submit: "We could not confirm that your answers were saved because of a server problem. Please try again: pressing the button again will not create a duplicate.",
  quote: "We could not confirm that your request was saved because of a server problem. Please try again: pressing the button again will not create a duplicate request.",
};

/** Shared handling for the public /discover endpoints. */
export async function discoverPost(
  req: Request,
  kind: "track" | "submit" | "quote",
  handler: (raw: unknown, deps: DiscoverDeps) => Promise<DiscoverResult>,
) {
  if (!isSameOrigin(req)) return json({ ok: false, code: "forbidden", message: "Requests must come from this website." }, 403);
  const rt = getResearchRuntime();
  if (!rt.ok) {
    console.error(`[discover:${kind}] not configured:`, rt.reason);
    return json(
      { ok: false, code: "not_configured", message: "Saving is not available right now because the research database is not set up. Nothing was saved." },
      503,
    );
  }
  const body = await readJson(req);
  if (!body.ok) return json({ ok: false, code: "bad_request", message: body.message }, body.status);
  const deps: DiscoverDeps = {
    writer: rt.writer,
    rateLimit: rt.rateLimit,
    clientKey: sha256Hex(`${rt.secret}|${clientIpFromHeaders(req.headers)}`).slice(0, 32),
    appVersion: appVersion(),
  };
  try {
    const result = await handler(body.value, deps);
    if (!result.body.ok && result.status >= 400 && result.status !== 429 && kind !== "track") {
      await rt.writer.logError({
        session_id: sessionIdOf(body.value),
        experiment_id: "collection_discovery",
        version: versionOf(body.value),
        origin: "server",
        code: `${kind}_${String(result.body.code ?? "rejected")}`.slice(0, 60),
        step: null,
        detail: String(result.body.message ?? "").slice(0, 300),
      });
    }
    return json(result.body, result.status);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`[discover:${kind}] failed:`, message);
    await rt.writer
      .logError({
        session_id: sessionIdOf(body.value),
        experiment_id: "collection_discovery",
        version: versionOf(body.value),
        origin: "server",
        code: `${kind}_persistence_failed`,
        step: null,
        detail: classify(message),
      })
      .catch(() => {});
    const missing = /does not exist|could not find the table|PGRST205|42P01/i.test(message);
    return json(
      {
        ok: false,
        code: missing ? "tables_missing" : "server_error",
        message: missing ? "Saving is not available yet: the research tables have not been created in the database. Nothing was saved." : SERVER_ERROR[kind],
      },
      missing ? 503 : 500,
    );
  }
}

function classify(message: string) {
  // Keep only a short technical hint; never echo request content.
  return message.replace(/[^\w\s.:'()-]/g, " ").slice(0, 300);
}

function sessionIdOf(v: unknown): string | null {
  const id = (v as { session?: { sessionId?: unknown } } | null)?.session?.sessionId;
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

function versionOf(v: unknown): string | null {
  const ver = (v as { session?: { version?: unknown } } | null)?.session?.version;
  return typeof ver === "string" && /^V[0-9]{1,3}$/.test(ver) ? ver : null;
}
