import { isRecord } from "@featra/work-format";
import { SAVE_FAILED_REASONS } from "@featra/client/bridge";

/**
 * Why a settings save failed, for Settings to show (BUG-32): a short reason by the error's code, never the system's
 * message, which names the user's folders. The caller logs the full error. EPERM means another program holds the file
 * only on Windows (busy-retry.ts); elsewhere it is a permission refusal.
 */
export function saveFailedReason(err: unknown, platform: NodeJS.Platform = process.platform): string {
  const code = isRecord(err) ? err.code : undefined;
  if (code === "EBUSY" || (code === "EPERM" && platform === "win32")) return SAVE_FAILED_REASONS.busy;
  if (code === "EPERM" || code === "EACCES" || code === "EROFS") return SAVE_FAILED_REASONS.denied;
  if (code === "ENOSPC") return SAVE_FAILED_REASONS.full;
  return SAVE_FAILED_REASONS.other;
}
