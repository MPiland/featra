import type { AgentBrowserState } from "@featra/work-format/browser-agent";
import { BROWSER_COPY } from "../../browser.ts";
import { Button } from "../controls/Button.tsx";

/**
 * The bar over the Browser pane's page while an agent drives it (STORY-40): that it does, or, once the user has taken
 * the pane, that the agent waits, with Hand back to let it go on. Nothing while no agent drives.
 */
export function AgentBar({ state, onHandBack }: { state: AgentBrowserState; onHandBack: () => void }) {
  if (state === "off") return null;
  const paused = state === "paused";
  return (
    <div className={`browser-agent${paused ? " paused" : ""}`}>
      <span className="browser-agent-dot" aria-hidden="true" />
      {/* The status alone is announced; Hand back is a control beside it, not part of a live region. */}
      <span className="browser-agent-text" role="status">
        {paused ? BROWSER_COPY.agentPaused : BROWSER_COPY.agentDriving}
      </span>
      {paused && (
        <Button size="sm" onClick={onHandBack}>
          {BROWSER_COPY.handBack}
        </Button>
      )}
    </div>
  );
}
