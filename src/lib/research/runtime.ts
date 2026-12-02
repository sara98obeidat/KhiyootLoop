import "server-only";
import { devMemoryBackendEnabled, supabaseConfigured } from "@/lib/env";
import { getFounderSession } from "@/lib/founder";
import { getRuntime } from "@/lib/runtime";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseForUser } from "@/lib/supabase/server";
import {
  MemoryResearchStore,
  SupabaseResearchReader,
  SupabaseResearchWriter,
  type ResearchReader,
  type ResearchWriter,
} from "./store";

const g = globalThis as unknown as { __klResearchStore?: MemoryResearchStore };

/** Development/test-only in-memory research store. */
export function devResearchStore(): MemoryResearchStore {
  g.__klResearchStore ??= new MemoryResearchStore();
  return g.__klResearchStore;
}

export type ResearchRuntime =
  | {
      ok: true;
      backend: "supabase" | "memory";
      writer: ResearchWriter;
      rateLimit: (bucket: string, windowSeconds: number, max: number) => Promise<boolean>;
      secret: string;
    }
  | { ok: false; reason: string };

/** Server-side writer for the public /discover endpoints. */
export function getResearchRuntime(): ResearchRuntime {
  const rt = getRuntime();
  if (!rt.ok) return { ok: false, reason: rt.reason };
  const rateLimit = (b: string, w: number, m: number) => rt.store.checkRateLimit(b, w, m);
  if (rt.backend === "supabase") {
    return { ok: true, backend: "supabase", writer: new SupabaseResearchWriter(supabaseAdmin()), rateLimit, secret: rt.secret };
  }
  return { ok: true, backend: "memory", writer: devResearchStore(), rateLimit, secret: rt.secret };
}

export type FounderResearch =
  | { ok: true; email: string; reader: ResearchReader; backend: "supabase" | "memory" }
  | { ok: false; reason: "not_signed_in" | "not_founder" | "not_configured" };

/** Founder-only access. The Supabase reader runs as the signed-in founder (row-level security). */
export async function getFounderResearch(): Promise<FounderResearch> {
  const session = await getFounderSession();
  if (!session.ok) return session;
  if (session.backend === "supabase" && supabaseConfigured()) {
    return { ok: true, email: session.email, backend: "supabase", reader: new SupabaseResearchReader(await supabaseForUser()) };
  }
  if (devMemoryBackendEnabled()) return { ok: true, email: session.email, backend: "memory", reader: devResearchStore() };
  return { ok: false, reason: "not_configured" };
}

/** Build/app version recorded with events (from Vercel when available). */
export function appVersion(): string | null {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.trim();
  if (sha) return sha.slice(0, 12);
  return process.env.npm_package_version ? `local-${process.env.npm_package_version}` : null;
}
