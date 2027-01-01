/**
 * What the desktop host asks of the server's terminals, and what it hears back (STORY-27), over the host's own channel:
 * no page and no agent reaches it. `id` is the host's number for a terminal.
 */
export type TerminalAsk =
  | { type: "terminalOpen"; id: number; dir: string; cols: number; rows: number }
  | { type: "terminalInput"; id: number; data: string }
  | { type: "terminalResize"; id: number; cols: number; rows: number }
  | { type: "terminalClose"; id: number };

export type TerminalNews =
  | { type: "terminalOutput"; id: number; data: string }
  /** It ended; `error` when it never started. */
  | { type: "terminalExit"; id: number; error?: string };

/** A Windows console's size is two signed 16-bit numbers. */
const MAX_SIDE = 0x7fff;
const side = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0 && value <= MAX_SIDE;

export function parseTerminalAsk(raw: Record<string, unknown>): TerminalAsk | null {
  const { type, id, dir, data, cols, rows } = raw;
  if (typeof id !== "number" || !Number.isSafeInteger(id)) return null;
  if (type === "terminalInput" && typeof data === "string") return { type, id, data };
  if (type === "terminalClose") return { type, id };
  if (!side(cols) || !side(rows)) return null;
  if (type === "terminalResize") return { type, id, cols, rows };
  return type === "terminalOpen" && typeof dir === "string" && dir ? { type, id, dir, cols, rows } : null;
}

export function parseTerminalNews(raw: Record<string, unknown>): TerminalNews | null {
  const { type, id, data, error } = raw;
  if (typeof id !== "number" || !Number.isSafeInteger(id)) return null;
  if (type === "terminalOutput" && typeof data === "string") return { type, id, data };
  if (type !== "terminalExit") return null;
  return typeof error === "string" ? { type, id, error } : { type, id };
}
