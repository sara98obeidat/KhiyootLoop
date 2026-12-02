import { VERSIONS } from "@/config/experiment";
import type { DashboardFilter } from "@/lib/research/metrics";
import { SOURCE_LABELS } from "@/lib/research/source";

export function FilterForm({ f, action }: { f: DashboardFilter; action: string }) {
  const cfg = VERSIONS[f.version];
  return (
    <form className="card research-filters" method="get" action={action} role="search" aria-label="Filter research data">
      <div>
        <label className="field" htmlFor="version">Experiment version</label>
        <select id="version" name="version" defaultValue={f.version}>
          {Object.keys(VERSIONS).map((v) => (
            <option key={v} value={v}>collection_discovery {v}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="field" htmlFor="from">From (Amman date)</label>
        <input id="from" name="from" type="date" defaultValue={f.from ?? ""} />
      </div>
      <div>
        <label className="field" htmlFor="to">To (Amman date)</label>
        <input id="to" name="to" type="date" defaultValue={f.to ?? ""} />
      </div>
      <div>
        <label className="field" htmlFor="source">Recruitment source</label>
        <select id="source" name="source" defaultValue={f.source ?? ""}>
          <option value="">All</option>
          {SOURCE_LABELS.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="field" htmlFor="product">Product</label>
        <select id="product" name="product" defaultValue={f.product ?? ""}>
          <option value="">All</option>
          {cfg.products.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
          <option value="other">Other</option>
          <option value="none">None of these</option>
        </select>
      </div>
      <div>
        <label className="field" htmlFor="purpose">Buying purpose</label>
        <select id="purpose" name="purpose" defaultValue={f.purpose ?? ""}>
          <option value="">All</option>
          {cfg.purposes.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="check" htmlFor="internal">
          <input id="internal" type="checkbox" name="internal" value="1" defaultChecked={f.includeInternal} />
          <span>Include internal test records</span>
        </label>
      </div>
      <button className="btn btn-primary" type="submit">Apply filters</button>
    </form>
  );
}
