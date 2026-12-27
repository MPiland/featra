import { useContext, type MouseEvent } from "react";
import { httpsLink, prLabel, type PrStatus } from "@featra/work-format/prs";
import { prChecksTone, prStateTone } from "@featra/work-format/status-tones";
import { PR_COPY } from "../../card-pane.ts";
import { ExternalLinkContext } from "../external-link.ts";

/**
 * A story's PR chip (STORY-11): the PR number as a link to the PR, its full URL on hover, then the PR's state and its
 * checks as last read. Before the first read, or in local mode, the link stands alone. A `pr` that isn't a link (older
 * cards recorded the number alone) is its number as text. `compact` (the Work row) shows
 * the checks as a mark that says itself on hover and to screen readers. One merged into another branch than its feature's
 * is a warning that names the branch, without its checks: nothing about it reads as done (BUG-104).
 */
export function PrChip({ url, status, compact = false }: { url: string; status?: PrStatus | null; compact?: boolean }) {
  const openExternal = useContext(ExternalLinkContext);
  const open = (e: MouseEvent) => {
    e.preventDefault();
    openExternal(url);
  };
  const elsewhere = status?.elsewhere;
  const checks = status && !elsewhere && status.checks !== "none" ? status.checks : null;
  return (
    <span className="pr-chip">
      {httpsLink(url) ? (
        <a href={url} title={url} onClick={open}>
          {prLabel(url)}
        </a>
      ) : (
        <span className="pr-number">{prLabel(url)}</span>
      )}
      {status && (
        <span className={`pr-state pr-${status.state} tone-${elsewhere ? "attention" : prStateTone(status.state)}`}>
          {elsewhere ? PR_COPY.elsewhere(elsewhere) : PR_COPY.state[status.state]}
        </span>
      )}
      {checks &&
        (compact ? (
          <span
            className={`pr-checks checks-${checks} tone-${prChecksTone(checks)}`}
            role="img"
            aria-label={PR_COPY.checks[checks]}
            title={PR_COPY.checks[checks]}
          >
            {PR_COPY.mark[checks]}
          </span>
        ) : (
          <span className={`pr-checks checks-${checks} tone-${prChecksTone(checks)}`}>{PR_COPY.checks[checks]}</span>
        ))}
    </span>
  );
}
