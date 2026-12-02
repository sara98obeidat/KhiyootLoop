import { SMALL_SAMPLE, pct, type Row, type Table } from "@/lib/research/metrics";

export function RowsTable({ title, rows, caption }: { title: string; rows: Row[]; caption?: string }) {
  const den = rows[0]?.denominator ?? 0;
  return (
    <div className="data-wrap">
      <table className="data">
        <caption style={{ textAlign: "start", fontWeight: 700, padding: "4px 0" }}>
          {title}
          {caption && <span className="small muted" style={{ display: "block", fontWeight: 400 }}>{caption}</span>}
        </caption>
        <thead>
          <tr>
            <th scope="col">Answer</th>
            <th scope="col" className="num">Count</th>
            <th scope="col" className="num">Denominator</th>
            <th scope="col" className="num">Percent</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td>
                {r.label}
                {r.note && <span className="small muted"> ({r.note})</span>}
              </td>
              <td className="num">{r.count}</td>
              <td className="num">{r.denominator}</td>
              <td className="num">{pct(r.count, r.denominator)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {den > 0 && den < SMALL_SAMPLE && <p className="small muted">Small sample ({den}): percentages are unstable and do not show demand.</p>}
    </div>
  );
}

export function DataTable({ table }: { table: Table }) {
  return (
    <div className="data-wrap">
      <table className="data">
        <caption style={{ textAlign: "start", fontWeight: 700, padding: "4px 0" }}>
          {table.title}
          {table.description && <span className="small muted" style={{ display: "block", fontWeight: 400 }}>{table.description}</span>}
        </caption>
        <thead>
          <tr>
            {table.columns.map((c, i) => (
              <th key={c} scope="col" className={i > 0 && typeof table.rows[0]?.[i] === "number" ? "num" : undefined}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.length === 0 && (
            <tr>
              <td colSpan={table.columns.length} className="muted">No records yet.</td>
            </tr>
          )}
          {table.rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, k) => (
                <td key={k} className={typeof v === "number" ? "num" : undefined}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ResearchNav({ current }: { current: "orders" | "research" | "records" | "log" }) {
  const items: [typeof current, string, string][] = [
    ["orders", "/founder", "Orders"],
    ["research", "/founder/research", "Research dashboard"],
    ["records", "/founder/research/records", "Research records"],
    ["log", "/founder/research/log", "Experiment log"],
  ];
  return (
    <nav className="research-nav" aria-label="Founder sections">
      {items.map(([k, href, label]) => (
        <a key={k} href={href} className="btn btn-quiet btn-small" aria-current={k === current ? "page" : undefined}>
          {label}
        </a>
      ))}
    </nav>
  );
}
