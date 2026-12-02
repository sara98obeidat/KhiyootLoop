import type { Metadata } from "next";
import { FounderGate } from "@/components/founder/FounderGate";
import { ResearchNav } from "@/components/founder/research/Tables";
import { FilterForm } from "@/components/founder/research/FilterForm";
import { FollowUpSelect, InternalToggle, ThisBrowserInternal } from "@/components/founder/research/RecordActions";
import { getVersion } from "@/config/experiment";
import { ammanTime, buildJourneys, filterWindow, labelOf, type Journey } from "@/lib/research/metrics";
import { parseFilter } from "@/lib/research/filters";
import { getFounderResearch } from "@/lib/research/runtime";
import type { QuoteRow } from "@/lib/research/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Research records", robots: { index: false, follow: false } };

export default async function ResearchRecords({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const fr = await getFounderResearch();
  if (!fr.ok) return <FounderGate session={fr} />;
  const f = { ...parseFilter(await searchParams), includeInternal: true };
  const cfg = getVersion(f.version)!;
  let journeys: Journey[] = [];
  let quotes: QuoteRow[] = [];
  let loadError: string | null = null;
  try {
    const data = await fr.reader.load({ ...filterWindow(f), experimentId: cfg.experimentId, version: cfg.version });
    journeys = buildJourneys(data).sort((a, b) => b.lastActivity.localeCompare(a.lastActivity));
    quotes = [...data.quotes].sort((a, b) => b.created_at.localeCompare(a.created_at));
  } catch (e) {
    loadError = e instanceof Error ? e.message.slice(0, 200) : "Could not load records.";
  }
  const shown = journeys.slice(0, 300);
  return (
    <div>
      <h1>Research records</h1>
      <ResearchNav current="records" />
      <p className="small muted">Founder-only. All records are shown here, including internal tests, so you can mark or unmark them. Times are Amman time.</p>
      <FilterForm f={f} action="/founder/research/records" />
      <ThisBrowserInternal />
      {loadError && <p className="notice notice-error">{loadError}</p>}

      <section className="research-section">
        <h2>Quote requests ({quotes.length})</h2>
        <p className="small">Reply by hand. No automatic email is sent by the site. These are requests, not orders.</p>
        <div className="data-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Reference</th><th>Saved</th><th>Email</th><th>Product</th><th>Estimate</th><th>Selection</th><th>Follow-up</th><th>Internal</th>
              </tr>
            </thead>
            <tbody>
              {quotes.length === 0 && <tr><td colSpan={8} className="muted">No quote requests yet.</td></tr>}
              {quotes.map((q) => (
                <tr key={q.id}>
                  <td><strong>{q.reference}</strong></td>
                  <td>{ammanTime(q.created_at)}</td>
                  <td style={{ overflowWrap: "anywhere" }}>{q.email}</td>
                  <td>{labelOf(cfg, q.product)}{q.size ? ` (${q.size})` : ""}</td>
                  <td>{q.price_text}</td>
                  <td className="small" style={{ minWidth: 220 }}>
                    {Object.entries(q.selection).filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => (
                      <div key={k}><span className="muted">{k}:</span> <span dir="auto">{typeof v === "object" ? JSON.stringify(v) : String(v)}</span></div>
                    ))}
                  </td>
                  <td><FollowUpSelect id={q.id} status={q.follow_up_status} /></td>
                  <td>{q.is_internal_test ? "yes " : ""}<InternalToggle quoteId={q.id} flag={q.is_internal_test} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="research-section">
        <h2>Sessions ({journeys.length}{journeys.length > shown.length ? `, newest ${shown.length} shown` : ""})</h2>
        <div className="data-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Last activity</th><th>Source</th><th>Measured</th><th>First choice</th><th>Final product</th><th>Last step</th><th>Status / outcome</th><th>Internal</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={8} className="muted">No sessions yet.</td></tr>}
              {shown.map((j) => (
                <tr key={j.session.session_id}>
                  <td>{ammanTime(j.lastActivity)}</td>
                  <td>{j.session.session_source}</td>
                  <td>{j.session.measured ? "yes" : "no"}</td>
                  <td>{labelOf(cfg, j.response?.initial_first_choice) || "—"}</td>
                  <td>{labelOf(cfg, j.response?.current_product) || "—"}</td>
                  <td>{j.furthestStep || "—"}</td>
                  <td>{j.status} / {j.outcome}</td>
                  <td>{j.session.is_internal_test ? "yes " : ""}<InternalToggle sessionId={j.session.session_id} flag={j.session.is_internal_test} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
