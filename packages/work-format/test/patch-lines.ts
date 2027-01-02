/** Changed lines for the tests of comments on them (STORY-101), read by the real parser. */
import type { CommentLine } from "../src/index.ts";
import { parsePatch } from "../src/diff-text.ts";

export const hunksOf = (...rows: string[]) => parsePatch(`${rows.join("\n")}\n`);
/** One part that starts at line `from` on both sides. */
export const part = (from: number, ...rows: string[]) => {
  const old = rows.filter((r) => !r.startsWith("+")).length;
  const now = rows.filter((r) => !r.startsWith("-")).length;
  return hunksOf(`@@ -${from},${old} +${from},${now} @@`, ...rows);
};
export const added = (text: string, line = 1): CommentLine => ({ kind: "added", text, old: null, new: line });
