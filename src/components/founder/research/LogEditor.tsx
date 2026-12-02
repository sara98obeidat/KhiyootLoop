"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { LogRow } from "@/lib/research/types";

const FIELDS: { key: keyof LogRow; label: string; hint?: string; wide?: boolean; type?: "date" }[] = [
  { key: "hypothesis", label: "Hypothesis", wide: true, hint: "What you expect to learn, written before the test." },
  { key: "planned_audience", label: "Planned audience / recruitment", wide: true },
  { key: "metric", label: "Metric" },
  { key: "denominator", label: "Denominator" },
  { key: "success_criterion", label: "Success criterion (enter before the test starts)", wide: true, hint: "The date and time you write this are recorded, so readers can see it came first." },
  { key: "start_date", label: "Start date", type: "date" },
  { key: "end_date", label: "End date", type: "date" },
  { key: "results_notes", label: "Results notes", wide: true },
  { key: "learning", label: "Learning", wide: true },
  { key: "decision", label: "Decision", wide: true },
  { key: "next_changes", label: "Changes made for the next version", wide: true },
];

type Draft = Record<string, string>;

function toDraft(row: LogRow | null, version: string): Draft {
  const d: Draft = { version: row?.version ?? version };
  for (const f of FIELDS) d[f.key] = (row?.[f.key] as string | null) ?? "";
  return d;
}

export function LogEditor({ row, versions, defaultVersion }: { row: LogRow | null; versions: string[]; defaultVersion: string }) {
  const router = useRouter();
  const [d, setD] = useState<Draft>(() => toDraft(row, defaultVersion));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const idp = row?.id ?? "new";

  async function send(body: unknown) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/founder/research/log", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setMsg({ ok: true, text: "Saved." });
        if (!row) setD(toDraft(null, defaultVersion));
        router.refresh();
      } else setMsg({ ok: false, text: data?.message ?? "Could not save." });
    } catch {
      setMsg({ ok: false, text: "Could not reach the server." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="card log-form"
      onSubmit={(e) => {
        e.preventDefault();
        const entry: Record<string, string | null> = { version: d.version };
        for (const f of FIELDS) entry[f.key] = d[f.key] ?? "";
        void send({ action: "save", entry: row ? { ...entry, id: row.id } : entry });
      }}
    >
      <div>
        <label className="field" htmlFor={`${idp}-version`}>Version</label>
        <select id={`${idp}-version`} value={d.version} onChange={(e) => setD({ ...d, version: e.target.value })}>
          {versions.map((v) => (
            <option key={v} value={v}>{v}</option>
          ))}
        </select>
      </div>
      {row?.criterion_recorded_at && (
        <p className="small muted" style={{ alignSelf: "end" }}>
          Success criterion last written: {new Date(row.criterion_recorded_at).toLocaleString("en-GB", { timeZone: "Asia/Amman" })} (Amman)
        </p>
      )}
      {FIELDS.map((f) => (
        <div key={f.key} className={f.wide ? "wide" : undefined}>
          <label className="field" htmlFor={`${idp}-${f.key}`}>{f.label}</label>
          {f.type === "date" ? (
            <input id={`${idp}-${f.key}`} type="date" value={d[f.key]} onChange={(e) => setD({ ...d, [f.key]: e.target.value })} />
          ) : (
            <textarea id={`${idp}-${f.key}`} rows={f.wide ? 3 : 2} value={d[f.key]} onChange={(e) => setD({ ...d, [f.key]: e.target.value })} />
          )}
          {f.hint && <p className="hint">{f.hint}</p>}
        </div>
      ))}
      <div className="wide cta-row" style={{ marginTop: 0 }}>
        <button className="btn btn-primary" type="submit" disabled={busy}>{row ? "Save changes" : "Add log entry"}</button>
        {row && (
          <button
            type="button"
            className="btn btn-quiet"
            disabled={busy}
            onClick={() => {
              if (window.confirm("Delete this log entry? This cannot be undone.")) void send({ action: "delete", id: row.id });
            }}
          >
            Delete entry
          </button>
        )}
        <span aria-live="polite" className={msg?.ok ? "small" : "field-error"}>{msg?.text}</span>
      </div>
    </form>
  );
}
