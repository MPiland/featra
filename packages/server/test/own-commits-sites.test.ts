/**
 * BUG-61: the git the server runs that moves a branch, a worktree or what a scan reads of the remote goes through
 * `moveRefs` (ADR 0066), so the Work list's watches hear each of Featra's own moves and none reads stale git after it.
 * The server's sources, every folder of them, are parsed by TypeScript itself: an argument list written as an array
 * whose git command (after any `-C <dir>`) is a move, given to a call after the folder it runs in (every git runner
 * takes the folder first; a list of words given to anything else isn't git) directly, through a `?:`, or by a `const`
 * the call is given, must be given to `moveRefs`, `mustMove` or a `move` made on it. A new site that runs such a git
 * another way fails here. It can't see an argument list built any other way (pushed onto, spread into, returned by a
 * function): those stay for review. Pushes are left out: they move only another repository's refs and Featra's
 * remote-tracking refs, which a scan never reads; a push to `.`, this repository, is a move.
 */
import { readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  getTokenPosOfNode,
  isArrayLiteralExpression,
  isAsExpression,
  isCallExpression,
  isConditionalExpression,
  isIdentifier,
  isNoSubstitutionTemplateLiteral,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isSatisfiesExpression,
  isStringLiteral,
  isVariableDeclaration,
  type ArrayLiteralExpression,
  type CallExpression,
  type Expression,
  type Node,
  type SourceFile,
} from "typescript/unstable/ast";
import { API } from "typescript/unstable/sync";

const ROOT = join(import.meta.dirname, "..");
const SRC = join(ROOT, "src");
/** What a call that runs a move through `moveRefs` is named: itself, or a helper made on it. */
const THROUGH = new Set(["moveRefs", "mustMove", "move"]);

const flag = (a: string | null) => a !== null && a.startsWith("-");
const has = (rest: (string | null)[], ...flags: string[]) => rest.some((a) => a !== null && flags.includes(a));
/** The git commands that move something, each with whether these arguments (after the command; null: not a literal) do. */
const MOVES: Record<string, (rest: (string | null)[]) => boolean> = {
  "update-ref": () => true,
  commit: () => true,
  merge: () => true,
  rebase: () => true,
  "cherry-pick": () => true,
  pull: () => true,
  fetch: () => true,
  // Resetting paths only resets the index.
  reset: (rest) => !has(rest, "--"),
  branch: (rest) =>
    (rest.length > 0 && !flag(rest[0] ?? null)) ||
    has(rest, "-d", "-D", "-f", "-m", "-M", "-c", "-C", "--delete", "--force", "--move", "--copy"),
  checkout: (rest) => has(rest, "-b", "-B", "--orphan"),
  switch: (rest) => has(rest, "-c", "-C", "--create", "--force-create", "--orphan"),
  tag: (rest) => rest.length > 0 && !has(rest, "-l", "--list", "-v", "--verify"),
  // With a target it writes; with a name alone it reads.
  "symbolic-ref": (rest) => rest.filter((a) => !flag(a)).length > 1 || has(rest, "-d", "--delete"),
  worktree: (rest) => has(rest.slice(0, 1), "add", "remove", "prune", "move", "repair"),
  push: (rest) => has(rest, "."),
};

const literal = (n: Node): string | null => (isStringLiteral(n) || isNoSubstitutionTemplateLiteral(n) ? n.text : null);

/** Whether the array literal `array` is git arguments that move something. */
function moves(array: ArrayLiteralExpression): boolean {
  let args = [...array.elements].map(literal);
  while (args[0] === "-C") args = args.slice(2);
  const [command, ...rest] = args;
  const rule = command ? MOVES[command] : undefined;
  return rule !== undefined && Object.hasOwn(MOVES, command ?? "") && rule(rest);
}

const nameOf = (callee: Node): string | null => {
  if (isIdentifier(callee)) return callee.text;
  if (isPropertyAccessExpression(callee) && isIdentifier(callee.name)) return callee.name.text;
  return null;
};

/** A node a value goes on through: parentheses, a `?:`'s branches, a type assertion. */
const through = (n: Node) =>
  isParenthesizedExpression(n) || isConditionalExpression(n) || isAsExpression(n) || isSatisfiesExpression(n);

/** Where `node` goes: up through parentheses, a `?:`'s branches, and type assertions. */
function used(node: Node): Node {
  let at = node;
  while (at.parent && through(at.parent)) at = at.parent;
  return at;
}

/** Every node of `sf`. */
function nodesOf(sf: SourceFile): Node[] {
  const all: Node[] = [];
  const visit = (n: Node) => {
    all.push(n);
    n.forEachChild(visit);
  };
  sf.forEachChild(visit);
  return all;
}

/** `at`'s call when `at` is one of its arguments after the first, as a git runner takes the arguments after the folder. */
function callTaking(at: Node): CallExpression[] {
  const call = at.parent;
  return call && isCallExpression(call) && [...call.arguments].indexOf(at as Expression) > 0 ? [call] : [];
}

/** The calls `node` is given to as an argument after the first: directly, or through the `const` it initializes. */
function callsOf(node: Node, all: Node[]): CallExpression[] {
  const at = used(node);
  const declared = at.parent;
  if (!declared || !isVariableDeclaration(declared)) return callTaking(at);
  const name = declared.name;
  if (!isIdentifier(name)) return [];
  return all.filter((n) => isIdentifier(n) && n !== name && n.text === name.text).flatMap((n) => callTaking(used(n)));
}
/** The moves in `sf` given to a call that doesn't run them through `moveRefs`, as `file:line: code`. */
function movesOutside(sf: SourceFile, file: string): string[] {
  const all = nodesOf(sf);
  const text = sf.text;
  return all
    .filter((n): n is ArrayLiteralExpression => isArrayLiteralExpression(n) && moves(n))
    .filter((n) => callsOf(n, all).some((call) => !THROUGH.has(nameOf(call.expression) ?? "")))
    .map((n) => {
      const start = getTokenPosOfNode(n, sf);
      const line = text.slice(0, start).split("\n").length;
      return `${file}:${line}: ${text.slice(start, n.end).replace(/\s+/g, " ")}`;
    });
}

const api = new API({ cwd: ROOT });

afterAll(() => {
  api.close();
});

describe("Featra's own moves", () => {
  it("all go through moveRefs", () => {
    const project = api.updateSnapshot({ openProject: join(ROOT, "tsconfig.json") }).getProjects()[0];
    const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    const missed: string[] = [];
    for (const file of files) {
      const sf = project?.program.getSourceFile(resolve(SRC, file).replaceAll("\\", "/"));
      if (!sf) missed.push(`${file}: not in the server's TypeScript project, so not checked`);
      else missed.push(...movesOutside(sf, relative(SRC, resolve(SRC, file)).replaceAll("\\", "/")));
    }
    expect(missed).toEqual([]);
  });
});
