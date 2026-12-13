/**
 * A Featra started again on the same project (PR #140): the first one closes the project, and a second, with its own
 * services and PR interval, opens it once the test has changed GitHub meanwhile. What waits on CI is then known from
 * the cards alone. Shared by the tests of what a restart reads.
 */
import { fileURLToPath } from "node:url";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import { createServices } from "../src/services.ts";
import { FAKE_GH_TIMEOUT_MS, type FakeGh } from "./fake-gh.ts";
import { fakeClaude } from "./fake-query.ts";
import { intervalTimers } from "./interval-timers.ts";
import { clockNow, type StoryWorld } from "./story-fixture.ts";

export function featraAgain(w: StoryWorld, gh: FakeGh) {
  w.allowed.set([]);
  const interval = intervalTimers((check) => w.until(check));
  const allowed = createAllowedProjects();
  const services = createServices({
    allowed,
    log: () => {},
    now: () => clockNow,
    claude: fakeClaude().deps,
    mcpEntry: fileURLToPath(import.meta.url),
    ghCommand: gh.command,
    ghTimeoutMs: FAKE_GH_TIMEOUT_MS,
    prTimers: interval.prTimers,
  });
  return {
    /** The second Featra's PR interval passes: its bug checks' read finishes. */
    passes: interval.passes,
    /** The second Featra opens the project. */
    open: () => allowed.set([w.dir]),
    close: () => services.close(),
  };
}
