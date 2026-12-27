// A story's PR wording, on its card and its Work row (STORY-11).
import type { PrChecks, PrState } from "@featra/work-format/prs";

/** A story's PR on its card and its Work row (STORY-11). */
export const PR_COPY = {
  create: "Create PR",
  opening: "Opening PR…",
  state: { open: "Open", draft: "Draft", merged: "Merged", closed: "Closed" } satisfies Record<PrState, string>,
  /** Merged into another branch than its feature's (BUG-104). */
  elsewhere: (branch: string) => `Merged into ${branch}`,
  checks: {
    passing: "Checks passing",
    failing: "Checks failing",
    pending: "Checks running",
  } satisfies Record<Exclude<PrChecks, "none">, string>,
  mark: { passing: "✓", failing: "✗", pending: "…" } satisfies Record<Exclude<PrChecks, "none">, string>,
  report: "Test report",
} as const;
