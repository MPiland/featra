/**
 * BUG-61: every git the server runs that moves a branch or a worktree goes through `moveRefs` (ADR 0066), so the Work
 * list's watches hear each of Featra's own moves and none reads stale git after it. A new call site that runs such a
 * git another way fails here. Pushes and fetches are left out: they move only remote-tracking refs, which a scan never
 * reads.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");

/** A git argument list that moves a branch or worktree: its first arguments. */
const MOVES =
  /\[\s*"(update-ref"|commit"|merge", "--ff-only"|branch", "-[dDfmM]"|worktree", "(add|remove|prune|move)"|reset", "--hard")/;
/** The call runs it through `moveRefs`: directly, by a helper made on it, or as `must`'s runner. */
const THROUGH = /\b(moveRefs|move|mustMove)\(|, move\)/;

describe("Featra's own branch and worktree moves", () => {
  it("all go through moveRefs", () => {
    const missed: string[] = [];
    for (const name of readdirSync(SRC).filter((n) => n.endsWith(".ts"))) {
      const lines = readFileSync(join(SRC, name), "utf8").split(/\r?\n/);
      lines.forEach((line, i) => {
        if (!MOVES.test(line)) return;
        // The call and its arguments: this line and the two before, where a long call breaks.
        const call = lines.slice(Math.max(0, i - 2), i + 1).join("\n");
        if (!THROUGH.test(call)) missed.push(`${name}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(missed).toEqual([]);
  });
});
