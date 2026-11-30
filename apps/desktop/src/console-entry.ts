import { isRecord } from "@featra/work-format/guards";

/** A console message's level, as Electron 35 on names it. */
export type ConsoleLevel = "debug" | "info" | "warning" | "error";

const LEVELS: readonly ConsoleLevel[] = ["debug", "info", "warning", "error"];

/** The older numeric levels, by number: 0 verbose, 1 info, 2 warning, 3 error. */
const NUMBERED: readonly ConsoleLevel[] = ["debug", "info", "warning", "error"];

function levelOf(raw: unknown): ConsoleLevel | null {
  if (typeof raw === "number") return NUMBERED[raw] ?? null;
  return LEVELS.find((l) => l === raw) ?? null;
}

/**
 * A console message as Electron gives it: an event with its level (Electron 35 on), or the older arguments. Its text is
 * the message and where it was written, at most `max` characters; null when it isn't a message.
 */
export function consoleEntry(args: unknown[], max: number): { level: ConsoleLevel; text: string } | null {
  const [event, oldLevel, oldMessage, oldLine, oldSource] = args;
  const e: Record<string, unknown> = isRecord(event) ? event : {};
  const level = levelOf(e.level ?? oldLevel);
  if (level === null) return null;
  const message = typeof e.message === "string" ? e.message : typeof oldMessage === "string" ? oldMessage : "";
  const source = typeof e.sourceId === "string" ? e.sourceId : typeof oldSource === "string" ? oldSource : "";
  const line = typeof e.lineNumber === "number" ? e.lineNumber : typeof oldLine === "number" ? oldLine : 0;
  const at = source ? ` (${source}${line ? `:${line}` : ""})` : "";
  return { level, text: `${message}${at}`.slice(0, max) };
}
