import type { Metadata } from "next";
import { FounderGate } from "@/components/founder/FounderGate";
import { ResearchNav } from "@/components/founder/research/Tables";
import { LogEditor } from "@/components/founder/research/LogEditor";
import { CURRENT_VERSION, VERSIONS } from "@/config/experiment";
import { getFounderResearch } from "@/lib/research/runtime";
import type { LogRow } from "@/lib/research/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Experiment log", robots: { index: false, follow: false } };

export default async function ExperimentLogPage() {
  const fr = await getFounderResearch();
  if (!fr.ok) return <FounderGate session={fr} />;
  let rows: LogRow[] = [];
  let loadError: string | null = null;
  try {
    rows = await fr.reader.listLog();
  } catch (e) {
    loadError = e instanceof Error ? e.message.slice(0, 200) : "Could not load the log.";
  }
  const versions = Object.keys(VERSIONS);
  return (
    <div>
      <h1>Experiment log</h1>
      <ResearchNav current="log" />
      <p>
        Write your hypothesis, metric and success criterion <strong>before</strong> sharing the links. Nothing here is filled in or judged
        automatically; the site never marks a hypothesis as validated.
      </p>
      {loadError && <p className="notice notice-error">{loadError}</p>}
      {rows.map((r) => (
        <section key={r.id} className="research-section">
          <h2>{r.version} entry</h2>
          <LogEditor row={r} versions={versions} defaultVersion={CURRENT_VERSION} />
        </section>
      ))}
      <section className="research-section">
        <h2>New entry</h2>
        <LogEditor row={null} versions={versions} defaultVersion={CURRENT_VERSION} />
      </section>
    </div>
  );
}
