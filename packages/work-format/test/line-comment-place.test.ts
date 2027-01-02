/**
 * STORY-101 (ADR 0079): where commented lines are once the file changed. A comment follows its code only where that is
 * certain; where the same code is elsewhere too, it says that the code changed.
 */
import { describe, expect, it } from "vitest";
import { findLines, placeLines, SEARCHED, takeLines } from "../src/index.ts";
import { added, hunksOf, part } from "./patch-lines.ts";

const rows = (n: number) => part(1, ...Array.from({ length: n }, () => "+  0,"));
/** How many lines `act` looks at. */
const looks = (act: () => void) => {
  const start = SEARCHED.lines;
  act();
  return SEARCHED.lines - start;
};
/** New functions of that name, a blank line between them. */
const functions = (...names: string[]) =>
  names.flatMap((n, i) => (i ? ["+"] : []).concat(`+function ${n}() {`, `+  return ${n}0;`, "+}"));

/** Two parts far from each other; the second ends with `end`. */
const parts = (end: string) => [...part(1, " a", "+x", "+}"), ...part(40, " b", "+y", `+${end}`)];

const functionOf = (name: string) => [
  `+async function ${name}(id: string) {`,
  "+  const url = urlOf(id);",
  "+  const res = await fetch(url);",
  "+  if (!res.ok) return null;",
  "+  return res.json();",
  "+}",
];

/** Two guards with the same code in them, of which the second one's is `second`. */
const guards = (second: string) =>
  part(1, "+if (a) {", "+  return null;", "+}", "+", "+if (b) {", `+${second}`, "+}", "+", "+go();");

describe("finding the lines again", () => {
  const before = part(1, " top", "+const a = 1;", "+}", " end");
  const mine = takeLines(before, 1, 1);

  it("keeps them where they are while nothing changed there", () => {
    expect(placeLines(mine.lines, mine.near, before)).toEqual(mine);
    expect(findLines(mine.lines, mine.near, before).end).toBe(1);
  });

  it("follows lines that moved but are the same, and gives their numbers of now", () => {
    const after = part(1, " top", "+new", "+new", "+const a = 1;", "+}", " end");
    const { placed, end } = findLines(mine.lines, mine.near, after);
    expect(placed.now).toBeUndefined();
    expect(placed.lines).toEqual([added("const a = 1;", 4)]);
    expect(end).toBe(3);
  });

  it("keeps the old code and says it changed when other code is at the lines", () => {
    const after = part(1, " top", "+const a = 2;", "+}", " end");
    expect(placeLines(mine.lines, mine.near, after)).toEqual({ ...mine, now: "changed" });
  });

  it("says the lines are no longer there when the file has no changes, or none near", () => {
    expect(placeLines(mine.lines, mine.near, [])).toEqual({ ...mine, now: "away" });
    expect(placeLines(mine.lines, mine.near, part(90, "+other")).now).toBe("away");
  });

  it("doesn't take the same words somewhere else, or on the other side, for the commented ones", () => {
    const brace = takeLines(before, 2, 2);
    expect(placeLines(brace.lines, brace.near, part(40, " if (b) {", "+}", " done")).now).toBe("away");
    expect(placeLines(mine.lines, mine.near, part(1, " top", "-const a = 1;", " end")).now).toBe("changed");
  });

  it("knows an added line that isn't new any more, and one whose line end changed", () => {
    const after = part(1, " top", " const a = 1;\r", "+}", " end");
    expect(placeLines(mine.lines, mine.near, after).now).toBeUndefined();
  });

  it("doesn't jump to the same code elsewhere when its own is changed, and is back once it is put back", () => {
    const first = guards("  return null;");
    const on = takeLines(first, 5, 5);
    expect(on.lines).toEqual([added("  return null;", 6)]);
    const lost = placeLines(on.lines, on.near, guards("  return team0;"));
    expect(lost).toEqual({ ...on, now: "changed" });
    expect(placeLines(lost.lines, lost.near, first)).toEqual(on);
  });

  it("doesn't take another function's end for its own", () => {
    const first = part(1, ...functions("a", "b", "c"));
    const on = takeLines(first, 6, 6);
    const changed = functions("a", "b", "c").with(6, "+} // end b");
    expect(placeLines(on.lines, on.near, part(1, ...changed))).toEqual({ ...on, now: "changed" });
    // The same with a new function right after it, whose end has the same lines below it.
    const more = [
      ...changed.slice(0, 7),
      ...functions("d").flatMap((r, i) => (i ? [r] : ["+", r])),
      ...changed.slice(7),
    ];
    expect(placeLines(on.lines, on.near, part(1, ...more))).toEqual({ ...on, now: "changed" });
  });

  it("doesn't stay at its number when a new function there has that line, and its own moved on", () => {
    const first = part(1, "+function a() {", "+  if (x) {", "+    return a0;", "+  }", "+  return 1;", "+}");
    const on = takeLines(first, 3, 3);
    const after = part(
      1,
      "+function b() {",
      "+  if (x) {",
      "+    return b0;",
      "+  }",
      "+  return 1;",
      "+}",
      "+",
      "+function a() {",
      "+  if (x) {",
      "+    return a0;",
      "+  } // end if",
      "+  return 1;",
      "+}",
    );
    expect(placeLines(on.lines, on.near, after)).toEqual({ ...on, now: "changed" });
  });

  it("doesn't take the end of another part for the end of its own", () => {
    const on = takeLines(parts("}"), 5, 5);
    expect(placeLines(on.lines, on.near, parts("} // b"))).toEqual({ ...on, now: "changed" });
  });

  it("doesn't stay at its number when its function went and another's end is there now", () => {
    const first = part(1, ...functions("a", "b", "c"));
    for (const gone of [part(1, ...functions("a", "c")), part(1, ...functions("a", "c"), "+", "+go();")]) {
      const on = takeLines(first, 6, 6);
      expect(placeLines(on.lines, on.near, gone)).toEqual({ ...on, now: "changed" });
    }
    // Nor when all that differs between the two is their names.
    const like = (...names: string[]) => functions(...names).map((r) => r.replace(/return \w+/, "return 1"));
    const on = takeLines(part(1, ...like("a", "b", "c")), 6, 6);
    expect(placeLines(on.lines, on.near, part(1, ...like("a", "c"), "+", "+go();")).now).toBe("changed");
    const last = takeLines(part(1, ...like("a", "b", "c"), "+", "+go();"), 10, 10);
    expect(placeLines(last.lines, last.near, part(1, ...like("a", "b"), "+", "+go();")).now).toBeDefined();
    // Another function's comment stays, as that one is where it was.
    const other = takeLines(first, 2, 2);
    expect(placeLines(other.lines, other.near, part(1, ...functions("a", "c"))).lines).toEqual(other.lines);
  });

  it("follows one of several that are the same when what is beside it moved along", () => {
    const first = guards("  return null;");
    const on = takeLines(first, 5, 5);
    const after = part(1, "+import x;", "+", ...first[0]!.lines.map((l) => `+${l.text}`));
    const { placed, end } = findLines(on.lines, on.near, after);
    expect([placed.lines, placed.now, end]).toEqual([[added("  return null;", 8)], undefined, 7]);
  });

  it("takes the place with the most beside it that is the same, not the nearest", () => {
    const first = part(1, "+open();", "+setUp();", "+save(x);", "+done();", "+close();");
    const on = takeLines(first, 2, 2);
    // A copy at the comment's own number has the lines above it; its own place has those below it too.
    const copied = part(
      1,
      "+open();",
      "+setUp();",
      "+save(x);",
      "+other();",
      "+open();",
      "+setUp();",
      "+save(x);",
      "+done();",
      "+close();",
    );
    const { placed, end } = findLines(on.lines, on.near, copied);
    expect([placed.lines, placed.now, end]).toEqual([[added("save(x);", 7)], undefined, 6]);
  });

  it("says it changed when two places have as good a claim", () => {
    const first = part(1, "+open();", "+setUp();", "+save(x);", "+done();", "+close();");
    const on = takeLines(first, 2, 2);
    const twice = part(
      1,
      "+",
      "+open();",
      "+setUp();",
      "+save(x);",
      "+done();",
      "+",
      "+setUp();",
      "+save(x);",
      "+done();",
      "+close();",
    );
    expect(placeLines(on.lines, on.near, twice)).toEqual({ ...on, now: "changed" });
  });

  describe("when its function is copied with its line changed", () => {
    const user = functionOf("getUser");
    const first = part(1, "+import x;", "+", ...user, "+", "+export default getUser;");
    const on = takeLines(first, 4, 4);
    const edited = user.with(2, "+  const res = await fetch(url, { signal });");
    const deleted = user.toSpliced(2, 1);
    const now = (own: string[], copies: { above?: boolean; below?: boolean }) =>
      part(
        1,
        "+import x;",
        "+",
        ...(copies.above ? functionOf("getTeam").concat("+") : []),
        ...own,
        ...(copies.below ? ["+"].concat(functionOf("getTeam")) : []),
        "+",
        "+export default getUser;",
      );

    it.each([
      ["edited, copy below", edited, { below: true }],
      ["edited, copy above", edited, { above: true }],
      ["deleted, copy below", deleted, { below: true }],
      ["deleted, copy above", deleted, { above: true }],
      ["edited with the line above it, copy below", edited.with(1, "+  const url = of(id);"), { below: true }],
      ["edited with the line above it, copy above", edited.with(1, "+  const url = of(id);"), { above: true }],
    ])("stays out of the copy: %s", (_what, own, copies) => {
      expect(on.lines[0]?.text).toBe("  const res = await fetch(url);");
      const changed = { ...on, now: "changed" };
      expect(placeLines(on.lines, on.near, now(own, copies))).toEqual(changed);
      // The line first, then the copy; and the copy first, then the line.
      const line = placeLines(on.lines, on.near, now(own, {}));
      expect(line).toEqual(changed);
      expect(placeLines(line.lines, line.near, now(own, copies))).toEqual(changed);
      const copy = placeLines(on.lines, on.near, now(user, copies));
      expect(copy.lines[0]?.text).toBe("  const res = await fetch(url);");
      expect(placeLines(copy.lines, copy.near, now(own, copies)).now).toBe("changed");
      // And it is back once the line is.
      expect(placeLines(line.lines, line.near, now(user, {}))).toEqual(on);
    });

    it("stays at its own line when only a copy is added above it", () => {
      const { placed } = findLines(on.lines, on.near, now(user, { above: true }));
      expect([placed.now, placed.lines[0]?.new]).toEqual([undefined, 12]);
    });
  });

  it("looks at each line a few times at most, also when thousands are the same", () => {
    const on = takeLines(rows(5000), 2500, 2500);
    // The same changes, read again: nothing is searched.
    expect(looks(() => expect(placeLines(on.lines, on.near, rows(5000))).toEqual(on))).toBe(0);
    for (const edited of [rows(4999), part(1, "+first", ...Array.from({ length: 5000 }, () => "+  0,"))]) {
      const count = looks(() => expect(placeLines(on.lines, on.near, edited).now).toBe("changed"));
      expect(count).toBeGreaterThan(5000);
      expect(count).toBeLessThan(40 * 5000);
    }
  });

  it("knows a line that isn't new by its old number", () => {
    const first = part(10, " b {", " x", "-old", " }", " end");
    const on = takeLines(first, 1, 1);
    const shifted = hunksOf("@@ -10,5 +12,5 @@", " b {", " x", "-old", "+new", " }", " end");
    expect(placeLines(on.lines, on.near, shifted).lines).toEqual([{ kind: "same", text: "x", old: 11, new: 13 }]);
    const elsewhere = hunksOf("@@ -50,5 +12,5 @@", " b {", " x", "-old", "+new", " }", " end");
    expect(placeLines(on.lines, on.near, elsewhere).now).toBeDefined();
  });

  it("finds a comment that came back", () => {
    const lost = placeLines(mine.lines, mine.near, []);
    expect(placeLines(lost.lines, lost.near, before)).toEqual(mine);
  });
});
