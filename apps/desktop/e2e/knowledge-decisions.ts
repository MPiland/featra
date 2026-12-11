import { addEntry, formatEntry, LOG_FILES, newLogFile } from "@featra/work-format";

/**
 * The project's decisions.md for the knowledge journeys (STORY-97, STORY-98): one decision, written as the MCP's
 * decision log writes one, which the fake agent's hand-in (fake-agent-knowledge.mjs) supersedes.
 */
const SIDE_FILE = { decision: "Keep hand-ins in a side file", why: "One file per story.", rejected: [], card: null };
export const decisions = () =>
  addEntry(
    newLogFile(LOG_FILES.decision),
    formatEntry({ kind: "decision", ...SIDE_FILE }, { date: "2026-11-20", session: "Dev Lead", id: "side-file" }),
  );
