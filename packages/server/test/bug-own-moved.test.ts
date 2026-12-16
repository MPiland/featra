/**
 * BUG-78 review: when a newer run of a bug replaces the one in flight. Only another own commit, or the bug's card gone,
 * stops it; a project that couldn't be read for a moment, or a commit git couldn't give, leaves it running. The real
 * rule (check-evidence.ts), on what bug-checks.ts reads.
 */
import { describe, expect, it } from "vitest";
import { ownMovedFrom } from "../src/check-evidence.ts";

const OWN = "a".repeat(40);
const NEXT = "b".repeat(40);

describe("a bug's run, as its own commit is read again (BUG-78 review)", () => {
  it("is replaced by another own commit, or its card gone", () => {
    expect(ownMovedFrom(OWN, { commit: NEXT })).toBe(true);
    expect(ownMovedFrom(OWN, "gone")).toBe(true);
  });

  it("goes on while its commit is still the own one, or the read failed for a moment", () => {
    expect(ownMovedFrom(OWN, { commit: OWN })).toBe(false);
    expect(ownMovedFrom(OWN, "unread")).toBe(false);
    expect(ownMovedFrom(OWN, { commit: null })).toBe(false);
  });
});
