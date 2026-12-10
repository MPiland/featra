import { isUatStuck, UAT_COPY, type UatStatus } from "@featra/work-format/uat";
import { Button } from "../controls/Button.tsx";
import { useAction } from "../work/useAction.ts";
import { useUatNav } from "./uat-nav.tsx";

/**
 * Why no Tester is writing feature `id`'s scenarios (STORY-93): its agents get no Featra tools, or its Tester didn't
 * start. Says what to fix, with "Write scenarios again", and why that was refused. Nothing for any other status.
 */
export function UatStuck({ id, status }: { id: string; status: UatStatus }) {
  const nav = useUatNav();
  const action = useAction();
  if (!isUatStuck(status)) return null;
  return (
    <div className="uat-stuck" data-stuck={status}>
      <p className="meta">{UAT_COPY.stuck[status]}</p>
      {nav && (
        <Button disabled={action.busy} onClick={() => void action.run(() => nav.retry(id))}>
          {UAT_COPY.retry}
        </Button>
      )}
      {action.error && (
        <p className="card-error" role="alert">
          {action.error}
        </p>
      )}
    </div>
  );
}
