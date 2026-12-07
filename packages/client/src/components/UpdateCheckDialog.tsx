import { CHECK_COPY, checkText, UPDATE_COPY, type UpdatesBridge } from "../updates.ts";
import { Button } from "./controls/Button.tsx";
import { Dialog } from "./Dialog.tsx";
import { useUpdateCheck } from "./useUpdates.ts";
import { DownloadLink } from "./UpdateNotice.tsx";

interface UpdateCheckDialogProps {
  updates: UpdatesBridge | undefined;
  /** Restart to update, the same as the title bar's: it asks first when agents are working (STORY-91). */
  onRestart: () => void;
  onClose: () => void;
}

/**
 * Help > Check for Updates (STORY-90): checks now, or follows the check already running, and says how it goes: up to
 * date, the newer release's download and its progress, ready to install, or what went wrong. Closing it leaves the
 * check running; a downloaded update still shows Restart to update in the title bar. Where Featra doesn't install
 * updates (macOS until it is signed), a newer release is out, with the title bar's Download link (STORY-92).
 */
export function UpdateCheckDialog({ updates, onRestart, onClose }: UpdateCheckDialogProps) {
  const check = useUpdateCheck(updates);
  const ready = updates && check.kind === "ready";
  return (
    <Dialog
      title={CHECK_COPY.menu}
      onClose={onClose}
      actions={
        ready && (
          <Button variant="primary" onClick={onRestart}>
            {UPDATE_COPY.restart}
          </Button>
        )
      }
    >
      {/* Only the sentence is announced as it changes; the bar carries its value, so a screen reader doesn't read out
          every percent. */}
      <div className="update-check">
        <p role="status">{checkText(check)}</p>
        {check.kind === "available" && (
          <p>
            <DownloadLink update={check} />
          </p>
        )}
        {check.kind === "downloading" && (
          <div className="update-progress">
            <span
              className="update-bar"
              role="progressbar"
              aria-label={CHECK_COPY.progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={check.percent}
            >
              <span style={{ width: `${check.percent}%` }} />
            </span>
            <span>{check.percent}%</span>
          </div>
        )}
      </div>
    </Dialog>
  );
}
