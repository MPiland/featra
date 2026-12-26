import type { OutsideItem } from "@featra/work-format/inbox";
import { OUTSIDE_COPY } from "@featra/work-format/merge-copy";
import type { InboxBridge } from "../../inbox.ts";
import { Button } from "../controls/Button.tsx";
import { useAction } from "../work/useAction.ts";

interface OutsideInboxItemProps {
  item: OutsideItem;
  /** The project's name, as the Inbox shows it. */
  project: string;
  onDismiss: InboxBridge["dismissOutside"];
}

/**
 * A story whose PR was merged on GitHub outside Featra: what couldn't be removed after that (BUG-94), or what it waits
 * for before it shows as merged here (BUG-100). It goes on Dismiss, or once nothing it says is still so.
 */
export function OutsideInboxItem({ item, project, onDismiss }: OutsideInboxItemProps) {
  const action = useAction();
  return (
    <li className="inbox-item" data-outside={item.story}>
      <div className="inbox-head">
        <span className="inbox-kind">{OUTSIDE_COPY.kind(item.story)}</span>
        <span className="inbox-tool">{item.title}</span>
        <span className="inbox-project">{project}</span>
      </div>
      {item.notes.map((note) => (
        <p key={note} className="meta inbox-note">
          {note}
        </p>
      ))}
      <div className="inbox-actions" data-actions="inbox">
        <Button
          size="sm"
          disabled={action.busy}
          label={OUTSIDE_COPY.dismissLabel(item.story)}
          onClick={() => void action.run(() => onDismiss(item.project, item.story))}
        >
          {OUTSIDE_COPY.dismiss}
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
