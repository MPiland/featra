/** Finding commented lines again when their file changes (STORY-101, ADR 0079). Pure. */
import type { PatchHunk } from "./folder-changes.ts";
import type { CommentLine, CommentNow } from "./line-comments.ts";

/** A part's lines, as `codeOf` has each. */
type Codes = readonly string[];

/**
 * What tells the commented lines from the same code elsewhere: the file's changes as they were when the lines were last
 * found for sure, and where in them the lines are.
 */
export interface Near {
  parts: readonly Codes[];
  part: number;
  at: number;
}

export interface Placed {
  lines: CommentLine[];
  near: Near;
  now?: CommentNow;
}

/** What makes two lines the same code: the side and the text, whether an added line is still new or not. */
const codeOf = (line: CommentLine) => `${line.kind === "removed" ? "-" : "+"}${line.text.replace(/\r$/, "")}`;
const numberOf = (line: CommentLine | undefined) => (line?.kind === "removed" ? line.old : line?.new) ?? 0;
const hasWords = (codes: Codes) => codes.some((code) => /[\p{L}\p{N}]/u.test(code));

/** How many lines were looked at so far: a test holds that it grows with the lines only, however alike they are. */
export const SEARCHED = { lines: 0 };

/** `make` of a file's changes, made once: the comments of a file share them. */
function once<K extends object, V>(make: (of: K) => V): (of: K) => V {
  const made = new WeakMap<K, V>();
  return (of) => {
    const value = made.get(of) ?? make(of);
    made.set(of, value);
    return value;
  };
}
const partsOf = once((hunks: readonly PatchHunk[]): readonly Codes[] => hunks.map((h) => h.lines.map(codeOf)));
/** How often each code is there. */
const countsOf = once((parts: readonly Codes[]) => {
  const counts = new Map<string, number>();
  for (const code of parts.flat()) counts.set(code, (counts.get(code) ?? 0) + 1);
  return counts;
});
const sameParts = (a: readonly Codes[], b: readonly Codes[]): boolean =>
  a === b ||
  (a.length === b.length &&
    a.every((codes, i) => codes.length === b[i]?.length && codes.every((code, n) => code === b[i]?.[n])));

/** Whether both know their lines by the same. */
export const sameNear = (a: Near, b: Near): boolean =>
  a.part === b.part && a.at === b.at && sameParts(a.parts, b.parts);
const taken = (hunks: readonly PatchHunk[], part: number, from: number, to: number): Placed => ({
  lines: (hunks[part]?.lines ?? [])
    .slice(from, to + 1)
    .map(({ kind, text, old, new: n }) => ({ kind, text, old, new: n })),
  near: { parts: partsOf(hunks), part, at: from },
});

/** Lines `from` to `to` among all the lines of `hunks`, which are in one part, as a comment on them keeps them. */
export function takeLines(hunks: readonly PatchHunk[], from: number, to: number): Placed {
  let start = 0;
  for (const [i, { lines }] of hunks.entries()) {
    if (from < start + lines.length) return taken(hunks, i, from - start, to - start);
    start += lines.length;
  }
  return taken(hunks, 0, 0, -1);
}

/** A place in a part: after how many of its lines. */
interface Spot {
  part: number;
  at: number;
}

/** What is the same around some lines: how many right before them, and how many right after. */
interface Claim {
  before: number;
  after: number;
}
const better = (a: Claim, b: Claim) =>
  a.before >= b.before && a.after >= b.after && (a.before > b.before || a.after > b.after);

/** For each place in `codes`, how many codes from there on are as `like` has them (the Z algorithm). */
function runs(like: Codes, codes: Codes): number[] {
  const all: (string | null)[] = [...like, null, ...codes];
  const same = all.map(() => 0);
  let [left, right] = [0, 0];
  for (let i = 1; i < all.length; i++) {
    let n = i < right ? Math.min(right - i, same[i - left] ?? 0) : 0;
    while (all[n] !== null && all[n] === all[i + n]) n += 1;
    same[i] = n;
    SEARCHED.lines += 1 + Math.max(0, i + n - right);
    if (i + n > right) [left, right] = [i, i + n];
  }
  return [...same.slice(like.length + 1), 0];
}

/** Everywhere `codes` is in `parts`. */
const spotsOf = (codes: Codes, parts: readonly Codes[]): Spot[] =>
  parts.flatMap((all, part) =>
    runs(codes, all).flatMap((n, at) => (n === codes.length && at < all.length ? [{ part, at }] : [])),
  );

/** For each place in `parts`, how many lines right before it, and from it on, are as those around `size` lines at `at`. */
const aroundOf = (codes: Codes, at: number, size: number, parts: readonly Codes[]) =>
  parts.map((part) => ({
    before: runs(codes.slice(0, at).toReversed(), part.toReversed()).toReversed(),
    after: runs(codes.slice(at + size), part),
  }));
type Around = ReturnType<typeof aroundOf>;
const claimAt = (around: Around, { part, at }: Spot, size: number): Claim => ({
  before: around[part]?.before[at] ?? 0,
  after: around[part]?.after[at + size] ?? 0,
});

/** How many lines may have come in the place of the comment's. */
const REPLACED = 20;

/**
 * Whether what was around the comment still stands somewhere with other code in it, or none, and is as good there as at
 * `best`. That is the comment's own place, and what is at `best` a copy.
 */
function standsElsewhere(
  around: Around,
  best: Spot,
  claim: Claim,
  was: Codes,
  { at, size }: { at: number; size: number },
) {
  return around.some(({ before, after }, part) => {
    const end = after.length - 1;
    return before.some((b, from) => {
      // At the start or the end of a part, nothing was there and nothing is.
      if (b === 0 && (from > 0 || at > 0)) return false;
      for (let to = from; to <= Math.min(end, from + size + REPLACED); to++) {
        SEARCHED.lines += 1;
        if (part === best.part && from < best.at + size && to > best.at) return false;
        const a = after[to] ?? 0;
        if (a === 0 && (to < end || at + size < was.length)) continue;
        if (!better(claim, { before: b, after: a })) return true;
      }
      return false;
    });
  });
}

/**
 * Whether lines close to the comment were copied: of the nearest three on a side that say something and were in the
 * changes once, one is there more often now. When the comment's own line wasn't, it may be only the copy's that is left.
 */
function wasCopied({ parts, part, at }: Near, size: number, now: readonly Codes[]): boolean {
  const [before, after] = [countsOf(parts), countsOf(now)];
  const copied = (codes: Codes) =>
    codes
      .filter((code) => before.get(code) === 1 && hasWords([code]))
      .slice(0, 3)
      .some((code) => (after.get(code) ?? 0) > 1);
  const was = parts[part] ?? [];
  return copied(was.slice(0, at).toReversed()) || copied(was.slice(at + size));
}

/** Where the lines are for sure; null when that can't be told. */
function spotOf(lines: readonly CommentLine[], near: Near, hunks: readonly PatchHunk[]): Spot | null {
  const [codes, size, parts] = [lines.map(codeOf), lines.length, partsOf(hunks)];
  const was = near.parts[near.part] ?? [];
  const around = aroundOf(was, near.at, size, parts);
  const spots = spotsOf(codes, parts);
  let [spot, claim]: [Spot | undefined, Claim] = [undefined, { before: 0, after: 0 }];
  for (const s of spots) {
    const c = claimAt(around, s, size);
    if (!spot || c.before > claim.before || (c.before === claim.before && c.after > claim.after))
      [spot, claim] = [s, c];
  }
  if (!spot || !hasWords(was.slice(near.at - claim.before, near.at + size + claim.after))) return null;

  const here = (hunks[spot.part]?.lines ?? []).slice(spot.at, spot.at + size);
  const sides = Number(claim.before > 0) + Number(claim.after > 0);
  const kept = lines.every((line, i) => line.kind === here[i]?.kind);
  const twins = spotsOf(codes, near.parts).filter((s) => s.part !== near.part || s.at !== near.at);
  if (numberOf(here[0]) === numberOf(lines[0])) {
    // A commit turns added lines into old ones, and leaves what is beside them.
    if (sides < (kept ? 1 : 2)) return null;
  } else {
    // A line that isn't new keeps its old number wherever it goes.
    if (!kept || lines.some((line, i) => line.kind !== "added" && line.old !== here[i]?.old)) return null;
    // With new lines right beside it, only code that is there once, and says something, is known again.
    if (sides < 2 && !(sides === 1 && twins.length === 0 && spots.length === 1 && hasWords(codes))) return null;
  }
  if (standsElsewhere(around, spot, claim, was, { at: near.at, size })) return null;
  if ((twins.length > 0 || spots.length === 1) && wasCopied(near, size, parts)) return null;
  // The same code from elsewhere may be here now: it is, when it has as much around it as the commented lines do.
  const theirs = aroundOf(parts[spot.part] ?? [], spot.at, size, near.parts);
  return twins.every((twin) => better(claim, claimAt(theirs, twin, size))) ? spot : null;
}

/**
 * Where the commented lines are in `hunks`, the file's changes now: where they were, or moved. The same code isn't enough,
 * as a "}" or "return null;" is in many places, so only a place that is theirs for sure counts. Found, they have their
 * numbers and what is beside them of now; else all stays as it was, with what became of them, so they are found again
 * once their code is back.
 */
export const placeLines = (lines: readonly CommentLine[], near: Near, hunks: readonly PatchHunk[]): Placed =>
  findLines(lines, near, hunks).placed;

/** `placeLines`, with where the last of them is among all the lines of `hunks`; null when they aren't there. */
export function findLines(
  lines: readonly CommentLine[],
  near: Near,
  hunks: readonly PatchHunk[],
): { placed: Placed; end: number | null } {
  const parts = partsOf(hunks);
  const spot = sameParts(near.parts, parts) ? near : spotOf(lines, near, hunks);
  if (spot && lines.length) {
    const end = spot.at + lines.length - 1;
    const start = parts.slice(0, spot.part).reduce((n, part) => n + part.length, 0);
    return { placed: taken(hunks, spot.part, spot.at, end), end: start + end };
  }
  const number = numberOf(lines[0]);
  const removed = lines[0]?.kind === "removed";
  const there = hunks.some((h) => h.lines.some((l) => (l.kind === "removed") === removed && numberOf(l) === number));
  return { placed: { lines: [...lines], near, now: there ? "changed" : "away" }, end: null };
}
