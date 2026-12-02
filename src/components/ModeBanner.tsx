import { currentOrderMode, TEST_NOTICE } from "@/config/site";
import { HideOnDiscover } from "./DiscoverAware";
import { devMemoryBackendEnabled, supabaseConfigured, devFakeEmailMode } from "@/lib/env";

export function ModeBanner() {
  const test = currentOrderMode() === "test";
  const devMemory = !supabaseConfigured() && devMemoryBackendEnabled();
  const fakeEmail = devFakeEmailMode();
  return (
    <>
      {test && (
        // The classroom order notice does not apply to the /discover concept test, which has its own disclosures.
        <HideOnDiscover>
          <div className="test-banner" role="note">
            {TEST_NOTICE}
          </div>
        </HideOnDiscover>
      )}
      {devMemory && (
        <div className="dev-banner" role="note">
          Development mode: orders are kept in temporary memory, not in the database.
          {fakeEmail ? ` Emails are simulated (${fakeEmail}).` : ""}
        </div>
      )}
    </>
  );
}
