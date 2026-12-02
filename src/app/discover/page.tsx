import type { Metadata } from "next";
import { DiscoverExperiment } from "@/components/discover/DiscoverExperiment";
import { currentVersion } from "@/config/experiment";

const cfg = currentVersion();

export const metadata: Metadata = {
  title: "Discover",
  description: cfg.supportingText,
  openGraph: { title: `KhiyootLoop: ${cfg.headline}`, description: cfg.supportingText },
};

export default function DiscoverPage() {
  return <DiscoverExperiment />;
}
