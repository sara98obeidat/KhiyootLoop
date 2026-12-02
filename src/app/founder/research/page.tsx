import type { Metadata } from "next";
import { FounderGate } from "@/components/founder/FounderGate";
import { DataTable, ResearchNav, RowsTable } from "@/components/founder/research/Tables";
import { FilterForm } from "@/components/founder/research/FilterForm";
import { INACTIVITY_MINUTES, getVersion } from "@/config/experiment";
import { computeDashboard, filterWindow, pct, SMALL_SAMPLE, type Dashboard } from "@/lib/research/metrics";
import { filterQuery, parseFilter } from "@/lib/research/filters";
import { getFounderResearch } from "@/lib/research/runtime";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Research dashboard", robots: { index: false, follow: false } };

export default async function ResearchDashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const fr = await getFounderResearch();
  if (!fr.ok) return <FounderGate session={fr} />;
  const f = parseFilter(await searchParams);
  const cfg = getVersion(f.version)!;
  let d: Dashboard | null = null;
  let loadError: string | null = null;
  try {
    const data = await fr.reader.load({ ...filterWindow(f), experimentId: cfg.experimentId, version: cfg.version });
    d = computeDashboard(data, cfg, f);
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    loadError = /does not exist|could not find the table|PGRST205|42P01/i.test(m)
      ? "The research tables are not in the database yet. Run supabase/migrations/20261202000001_discover_research.sql in the Supabase SQL editor (see docs/DISCOVER.md)."
      : `Could not load research data: ${m.slice(0, 200)}`;
  }
  const q = filterQuery(f);

  return (
    <div>
      <h1>Research: /discover</h1>
      <ResearchNav current="research" />
      {fr.backend === "memory" && <p className="notice notice-warn small">Development mode: research data is in temporary memory, not Supabase.</p>}
      <p className="notice notice-info">
        <strong>Reminder:</strong> product selections and quote requests are <strong>interest signals, not completed sales</strong>. No payment
        was taken. Small numbers cannot show demand or statistical significance.
      </p>
      <FilterForm f={f} action="/founder/research" />

      <section className="card" style={{ marginTop: 16 }} aria-labelledby="dl-title">
        <h2 id="dl-title" style={{ marginTop: 0 }}>Download Excel (current filters)</h2>
        <div className="cta-row" style={{ marginTop: 8 }}>
          <a className="btn btn-primary" href={`/api/founder/research/export?${filterQuery(f, { kind: "academic" })}`}>
            Anonymised workbook (.xlsx)
          </a>
          <a className="btn btn-secondary" href={`/api/founder/research/export?${filterQuery(f, { kind: "contact" })}`}>
            Contact export (confidential)
          </a>
          <a className="btn btn-quiet" href={`/api/founder/research/export?${filterQuery(f, { kind: "freetext" })}`}>
            Free-text review (confidential)
          </a>
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>
          The anonymised workbook has no emails, request references or typed text, and is meant for your assignment after your own
          check. The two confidential files are for you only. Internal test records are {f.includeInternal ? "INCLUDED" : "excluded"}.
        </p>
      </section>

      {loadError && <p className="notice notice-error" style={{ marginTop: 16 }}>{loadError}</p>}
      {d && (
        <>
          {d.versionInfo.configChangedWarning && (
            <p className="notice notice-error" style={{ marginTop: 16 }}>
              Warning: the {f.version} page content was changed after it was first published. Create a new version for changes (see
              docs/DISCOVER.md) so results are not mixed.
            </p>
          )}
          <p className="small muted" style={{ marginTop: 12 }}>
            Version {f.version}
            {d.versionInfo.firstPublishedAt ? `, first shown ${new Date(d.versionInfo.firstPublishedAt).toLocaleString("en-GB", { timeZone: "Asia/Amman" })} (Amman)` : ", no visits recorded yet"}.
            Versions are never combined here. Times are Amman time.
          </p>

          <div className="metric-grid">
            <Stat value={d.totals.eligibleMeasuredVisitors} label="Eligible measured visitors (unique browser IDs, not guaranteed unique people)" />
            <Stat value={d.totals.sessions} label="Sessions (measured + saved without measurement)" />
            <Stat value={d.totals.savedResponses} label="Sessions with saved answers" />
            <Stat value={d.totals.quoteRequests} label={`Saved quote requests (all; ${d.totals.quoteRequestsUnlinked} without a measured visitor)`} />
            <Stat value={d.totals.internalExcluded} label="Internal test sessions excluded" />
          </div>

          <section className="research-section">
            <h2>Rates</h2>
            <div className="data-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th scope="col">Rate</th>
                    <th scope="col" className="num">Count</th>
                    <th scope="col" className="num">Denominator</th>
                    <th scope="col" className="num">Percent</th>
                    <th scope="col">Definition</th>
                  </tr>
                </thead>
                <tbody>
                  {d.rates.map((r) => (
                    <tr key={r.label}>
                      <td>{r.label}</td>
                      <td className="num">{r.numerator}</td>
                      <td className="num">{r.denominator}</td>
                      <td className="num">{pct(r.numerator, r.denominator)}{r.denominator > 0 && r.denominator < SMALL_SAMPLE ? " *" : ""}</td>
                      <td className="small">{r.definition}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="small muted">* fewer than {SMALL_SAMPLE} in the denominator. Saved requests without a measured visitor are counted above but never in these rates.</p>
            </div>
          </section>

          <section className="research-section">
            <h2>Product preference (before prices)</h2>
            <RowsTable title="First choice" caption="Sessions with a recorded first choice. Frozen before any price was shown." rows={d.firstChoice} />
            <RowsTable title="Second choice (optional)" caption="Sessions whose first choice was a product or Other." rows={d.secondChoice} />
            <RowsTable title="'Other' and 'None of these'" rows={d.otherNone} />
            <RowsTable title="Buying purpose" caption="Sessions that chose a product or Other." rows={d.purpose} />
          </section>

          <section className="research-section">
            <h2>Prices</h2>
            <DataTable table={d.priceExposures} />
            <DataTable table={d.priceActions} />
          </section>

          <section className="research-section">
            <h2>Customization</h2>
            <RowsTable title="Bag and scarf funnel" caption="Unique measured visitors." rows={d.bagScarfFunnel} />
            <DataTable table={d.optionPreferences} />
            <DataTable table={d.conceptFlow} />
            <DataTable table={d.conceptPreferences} />
          </section>

          <section className="research-section">
            <h2>Quote requests</h2>
            <DataTable table={d.quotesByProduct} />
          </section>

          <section className="research-section">
            <h2>Questions</h2>
            <RowsTable title="What the preview helped decide (multi-select)" caption="Only sessions that were actually shown a preview." rows={d.previewFeedback} />
            <RowsTable title="Longest acceptable production wait (preference, not a promise)" rows={d.waitTime} />
            <RowsTable title="Top two purchase priorities (multi-select)" rows={d.priorities} />
            <RowsTable title="What stopped you from continuing? (multi-select)" caption="Asked only after 'Finish for now'. Leaving the page is never counted here." rows={d.stopReasons} />
          </section>

          <section className="research-section">
            <h2>About visitors (optional answers)</h2>
            <RowsTable title="Gender" caption="'Not answered' and 'Prefer not to say' are different." rows={d.gender} />
            <RowsTable title="Age group" rows={d.age} />
          </section>

          <section className="research-section">
            <h2>Sources, errors and unfinished visits</h2>
            <DataTable table={d.sources} />
            <RowsTable title="Session status" caption={`Inactivity rule: no activity for ${INACTIVITY_MINUTES} minutes and nothing saved = apparently unfinished.`} rows={d.statuses} />
            <RowsTable title="Apparently unfinished: last step reached" rows={d.unfinishedByStep} />
            <DataTable table={d.errors} />
          </section>
          <p className="small muted">Export link for these filters: <code>{`/api/founder/research/export?${q}`}</code></p>
        </>
      )}
    </div>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="stat">
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}
