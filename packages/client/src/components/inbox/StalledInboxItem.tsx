import type { StalledItem } from "@featra/work-format/inbox";
import { UAT_COPY } from "@featra/work-format/uat";
import { Button } from "../controls/Button.tsx";
import { useAction } from "../work/useAction.ts";

/** Starts feature `feature`'s Tester in project `project` again: the UAT's "Write scenarios again". */
export type TryStart = (project: string, feature: string) => Promise<{ ok: true } | { ok: false; error: string }>;

interface StalledInboxItemProps {
  item: StalledItem;
  /** The project's name, as the Inbox shows it. */
  project: string;
  onTryAgain: TryStart;
}

/**
 * A feature whose Tester couldn't start because git refused to record it (BUG-66): what that means, git's reason apart
 * from it as git printed it (its last lines, `stalledReason`), and Try again, which says why when it is refused again.
 * The item goes once a start or the Tester's scenarios are recorded.
 */
export function StalledInboxItem({ item, project, onTryAgain }: StalledInboxItemProps) {
  const action = useAction();
  return (
    <li className="inbox-item" data-stalled={item.feature}>
      <div className="inbox-head">
        <span className="inbox-kind">{UAT_COPY.inboxStalled(item.feature)}</span>
        <span className="inbox-tool">{item.title}</span>
        <span className="inbox-project">{project}</span>
      </div>
      <p className="meta">{UAT_COPY.stalledWhy}</p>
      <pre className="checks-output inbox-reason" aria-label={UAT_COPY.gitSaid}>
        {item.why}
      </pre>
      <div className="inbox-actions" data-actions="inbox">
        <Button
          size="sm"
          disabled={action.busy}
          label={UAT_COPY.tryAgainLabel(item.feature)}
          onClick={() => void action.run(() => onTryAgain(item.project, item.feature))}
        >
          {UAT_COPY.tryAgain}
        </Button>
      </div>
      {action.error && (
        <p className="card-error" role="alert">
          {action.error}
        </p>
      )}
    </li>
  );
}
