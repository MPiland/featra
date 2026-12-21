import { isRecord } from "@featra/work-format";
import { SAVE_FAILED_REASONS } from "@featra/client/bridge";
import { isBusy } from "@featra/server/busy-retry";

/**
 * Why a settings save failed, for Settings to show (BUG-32): a short reason by the error's code, never the system's
 * message, which names the user's folders. The caller logs the full error.
 */
export function saveFailedReason(err: unknown): string {
  if (isBusy(err)) return SAVE_FAILED_REASONS.busy;
  const code = isRecord(err) ? err.code : undefined;
  if (code === "EACCES" || code === "EROFS") return SAVE_FAILED_REASONS.denied;
  if (code === "ENOSPC") return SAVE_FAILED_REASONS.full;
  return SAVE_FAILED_REASONS.other;
}
