"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { VISITOR_KEY, readJson, type VisitorRecord } from "@/lib/research/client";

async function post(url: string, body: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => null);
    return res.ok && data?.ok ? null : (data?.message ?? "Could not save.");
  } catch {
    return "Could not reach the server.";
  }
}

/** Mark/unmark one session (or one quote request) as an internal check. */
export function InternalToggle({ sessionId, quoteId, flag }: { sessionId?: string; quoteId?: string; flag: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span>
      <button
        type="button"
        className="btn btn-quiet btn-small"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const err = await post("/api/founder/research/internal", { flag: !flag, ...(sessionId ? { sessionIds: [sessionId] } : {}), ...(quoteId ? { quoteId } : {}) });
          setBusy(false);
          setError(err);
          if (!err) router.refresh();
        }}
      >
        {flag ? "Unmark internal test" : "Mark as internal test"}
      </button>
      {error && <span className="field-error"> {error}</span>}
    </span>
  );
}

/** Finds the research browser ID stored in THIS browser and marks its sessions as internal checks. */
export function ThisBrowserInternal() {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  async function run(flag: boolean) {
    const v = readJson<VisitorRecord>("local", VISITOR_KEY);
    if (!v?.visitorId) {
      setMsg("This browser has no research ID yet. It gets one when you go through /discover and agree to measurement. Sessions where you declined measurement can be marked one by one below.");
      return;
    }
    const err = await post("/api/founder/research/internal", { flag, visitorId: v.visitorId });
    setMsg(err ?? (flag ? "Sessions and requests from this browser are now marked as internal tests." : "Internal-test mark removed for this browser."));
    if (!err) router.refresh();
  }
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h2 style={{ marginTop: 0 }}>Your own test visits</h2>
      <p className="small">
        Use this after testing /discover yourself in this browser. It marks only records from this browser&apos;s random research ID.
        It never marks records by source or any other rule.
      </p>
      <div className="cta-row" style={{ marginTop: 0 }}>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => run(true)}>Mark this browser&apos;s sessions as internal tests</button>
        <button type="button" className="btn btn-quiet btn-small" onClick={() => run(false)}>Unmark this browser</button>
      </div>
      <p className="small" aria-live="polite">{msg}</p>
    </div>
  );
}

export function FollowUpSelect({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  return (
    <span>
      <label className="visually-hidden" htmlFor={`fu-${id}`}>Follow-up status</label>
      <select
        id={`fu-${id}`}
        defaultValue={status}
        style={{ minWidth: 130, width: "auto" }}
        onChange={async (e) => {
          const err = await post("/api/founder/research/quote-status", { id, status: e.target.value });
          setError(err);
          if (!err) router.refresh();
        }}
      >
        <option value="new">New</option>
        <option value="contacted">Contacted</option>
        <option value="quoted">Quoted</option>
        <option value="closed">Closed</option>
      </select>
      {error && <span className="field-error"> {error}</span>}
    </span>
  );
}
